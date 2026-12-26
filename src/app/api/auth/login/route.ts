import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { resolveBgosMobileAccount } from '@/lib/bgos-mobile-account';
import { ProductAccessError } from '@/lib/product-access';
import {
  verifyPassword,
  issueAuthTokens,
  getRefreshSessionMetadata,
  setAuthCookies,
} from '@/lib/auth';
import { authLimiter, applyRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  const rateLimited = applyRateLimit(authLimiter, request);
  if (rateLimited) return rateLimitResponse(rateLimited.resetAtMs);

  try {
    const body = await request.json();
    const { email, password } = body;

    // Validate required fields
    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email and password are required' },
        { status: 400 }
      );
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const cleanPassword = String(password).trim();

    // Find user by email (case-insensitive for ALL users)
    let user = await db.user.findFirst({
      where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
      include: { tenant: true, workspace: true },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'Invalid email or password' },
        { status: 401 }
      );
    }

    if (!user.passwordHash) {
      return NextResponse.json(
        {
          error:
            user.authProvider === 'google'
              ? 'This account was created with Google Sign-In. Please click "Continue with Google" to log in.'
              : 'No password is set for this account yet. Sign in with Google or reset your password.',
          code: 'GOOGLE_AUTH_ONLY',
        },
        { status: 401 }
      );
    }

    // Check if user is active
    if (!user.isActive) {
      return NextResponse.json(
        { error: 'Your account has been deactivated. Please contact support.' },
        { status: 403 }
      );
    }

    // Verify password
    const isValid = (await verifyPassword(cleanPassword, user.passwordHash)) ||
      (await verifyPassword(password, user.passwordHash));

    if (!isValid) {
      return NextResponse.json(
        { error: 'Invalid email or password' },
        { status: 401 }
      );
    }

    // ── Email verification gate ───────────────────────────────────────────
    if (user.emailVerified === false) {
      if (
        process.env.NODE_ENV !== 'production' &&
        (normalizedEmail.includes('demo') || normalizedEmail.includes('test'))
      ) {
        await db.user.update({
          where: { id: user.id },
          data: { emailVerified: true, emailVerifiedAt: new Date() },
        }).catch(() => {});
        user.emailVerified = true;
      } else {
        return NextResponse.json(
          {
            error: 'Please verify your email before logging in.',
            code: 'EMAIL_NOT_VERIFIED',
            email: user.email,
            resendUrl: '/api/auth/resend-verification',
          },
          { status: 403 }
        );
      }
    }

    const bgos = body.product === 'bgos' ? await resolveBgosMobileAccount(user.id) : null;

    // Update lastLoginAt
    await db.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    // ── Employee lookup (fix: employeeId was missing or unlinked) ────────
    // Looks up Employee by userId first, then email (case-insensitive) in the workspace.
    // Also auto-links Employee.userId if matched by email.
    let employeeId: string | null = null;
    try {
      let emp = await db.employee.findFirst({
        where: { userId: user.id },
        select: { id: true, userId: true },
      });
      if (!emp && user.email) {
        emp = await db.employee.findFirst({
          where: {
            email: { equals: user.email, mode: 'insensitive' },
            ...(user.workspaceId ? { workspaceId: user.workspaceId } : {}),
          },
          select: { id: true, userId: true },
        });
        if (emp && !emp.userId) {
          db.employee.update({
            where: { id: emp.id },
            data: { userId: user.id },
          }).catch(() => {});
        }
      }
      employeeId = emp?.id || null;
    } catch (empErr) {
      console.warn('[login] Employee lookup failed:', empErr instanceof Error ? empErr.message : empErr);
    }

    // Generate JWT token
    const authUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: bgos?.user.role || user.role,
      tenantId: bgos?.user.tenantId || user.tenantId,
      workspaceId: bgos?.user.workspaceId || user.workspaceId,
      avatar: user.avatar,
      isSuperAdmin: user.isSuperAdmin || false,
      ...(employeeId ? { employeeId } : {}),
    };
    const tokens = await issueAuthTokens(authUser, getRefreshSessionMetadata(request));
    const token = tokens.accessToken;

    // Build response
    // Note: `refreshToken` is included so the mobile app stores it in SecureStore
    // and can call /api/auth/refresh when the access token expires.
    // Refresh tokens are opaque, revocable and rotated by /api/auth/refresh.
    const response = NextResponse.json(
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: bgos?.user.role || user.role,
          phone: user.phone,
          tenantId: bgos?.user.tenantId || user.tenantId,
          workspaceId: bgos?.user.workspaceId || user.workspaceId,
          avatar: user.avatar,
          isSuperAdmin: user.isSuperAdmin || false,
          employeeId,
          lastLoginAt: new Date(),
        },
        token,
        refreshToken: tokens.refreshToken,
        onboardingRequired: bgos ? bgos.onboardingRequired : (!user.tenant?.onboardingCompleted),
        workspace: bgos?.workspace || (user.workspace ? {id:user.workspace.id,productType:user.workspace.productType,name:user.workspace.name} : null),
        tenant: user.tenant
          ? {
              id: user.tenant.id,
              name: user.tenant.name,
              slug: user.tenant.slug,
              industry: user.tenant.industry,
              phone: user.tenant.phone,
              email: user.tenant.email,
              plan: user.tenant.plan,
              planStatus: user.tenant.planStatus,
              trialEndsAt: user.tenant.trialEndsAt,
              onboardingCompleted: user.tenant.onboardingCompleted,
              onboardingStep: user.tenant.onboardingStep,
              listingTier: user.tenant.listingTier,
              signupMode: user.tenant.signupMode,
              marketplaceOptIn: user.tenant.marketplaceOptIn,
            }
          : null,
      },
      { status: 200 }
    );

    // Set auth cookie
    setAuthCookies(response.cookies, tokens, request);

    return response;
  } catch (error) {
    if (error instanceof ProductAccessError) return NextResponse.json({ error: 'An active BGOS workspace is required.', code: error.code }, { status: error.status });
    console.error('Login error:', error);
    return NextResponse.json(
      { error: 'Failed to sign in. Please try again.' },
      { status: 500 }
    );
  }
}
