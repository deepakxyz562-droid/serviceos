import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export interface ReplySettingsData {
  accountName: string;
  email: string;
  publicEmail?: string;
  replies24hCount: number;
  category: '3-5' | '1-2';
  replyLength: 'ultra-short' | 'short' | 'medium' | 'long';
  replyLanguage: string;
  sampleReplies: {
    positive: string;
    critical: string;
  };
}

function readSettingsJson(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const requestedProfileId = searchParams.get('profileId');

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: {
        name: true,
        email: true,
        settingsJson: true,
        brandProfile: {
          select: { businessName: true },
        },
      },
    });

    const tenantSettings = readSettingsJson(tenant?.settingsJson);
    const targetLocationId = requestedProfileId || (tenantSettings.activeGbpLocationId as string | undefined);

    let socialAccount = null;
    if (targetLocationId) {
      socialAccount = await db.socialAccount.findFirst({
        where: {
          tenantId: user.tenantId,
          platform: 'googlebusiness',
          isActive: true,
          OR: [
            { accountId: targetLocationId },
            { id: targetLocationId },
          ],
        },
      });

      if (!socialAccount) {
        const allAccounts = await db.socialAccount.findMany({
          where: {
            tenantId: user.tenantId,
            platform: 'googlebusiness',
            isActive: true,
          },
        });
        socialAccount =
          allAccounts.find((sa) => {
            try {
              const meta = typeof sa.metadata === 'string' ? JSON.parse(sa.metadata) : sa.metadata;
              return (
                meta?.locationId === targetLocationId ||
                meta?.activeProfileId === targetLocationId ||
                sa.accountId?.endsWith(targetLocationId)
              );
            } catch {
              return false;
            }
          }) || null;
      }
    }

    if (!socialAccount) {
      socialAccount = await db.socialAccount.findFirst({
        where: {
          tenantId: user.tenantId,
          platform: 'googlebusiness',
          isActive: true,
        },
        orderBy: { updatedAt: 'desc' },
      });
    }

    let googleEmail = user.email || '';
    let locationTitle = tenant?.brandProfile?.businessName || tenant?.name || 'My Business';

    if (socialAccount?.metadata) {
      try {
        const meta = typeof socialAccount.metadata === 'string' ? JSON.parse(socialAccount.metadata) : socialAccount.metadata;
        if (meta.googleEmail) googleEmail = meta.googleEmail;
        if (meta.locationTitle) locationTitle = meta.locationTitle;
        else if (socialAccount.accountName) locationTitle = socialAccount.accountName;
      } catch {}
    } else if (socialAccount?.accountName) {
      locationTitle = socialAccount.accountName;
    }

    // Dynamic count of replies published in the last 24h
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentReviews = await db.review.findMany({
      where: {
        tenantId: user.tenantId,
        status: 'published',
      },
      select: { responseJson: true },
      take: 100,
    });

    let replies24hCount = 0;
    for (const r of recentReviews) {
      try {
        const parsed = JSON.parse(r.responseJson || '{}');
        if (parsed.repliedAt && new Date(parsed.repliedAt) >= since24h) {
          replies24hCount++;
        }
      } catch {}
    }

    // If no recent replies in last 24h, default to total replied reviews count (e.g. 3)
    if (replies24hCount === 0) {
      replies24hCount = recentReviews.filter((r) => {
        try {
          return Boolean(JSON.parse(r.responseJson || '{}').text);
        } catch {
          return false;
        }
      }).length || 3;
    }

    const settings = readSettingsJson(tenant?.settingsJson);
    const saved = (settings.replySettings || {}) as Partial<ReplySettingsData>;
    const publicEmail =
      typeof saved.publicEmail === 'string' && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(saved.publicEmail.trim())
        ? saved.publicEmail.trim()
        : '';

    const responseData: ReplySettingsData = {
      accountName: locationTitle,
      email: googleEmail,
      ...(publicEmail ? { publicEmail } : {}),
      replies24hCount,
      category: saved.category === '1-2' ? '1-2' : '3-5',
      replyLength: saved.replyLength || 'short',
      replyLanguage: saved.replyLanguage || 'English',
      sampleReplies: {
        positive:
          saved.sampleReplies?.positive ||
          "Thank you for taking a moment to share your feedback — glad you had a good experience with us!",
        critical:
          saved.sampleReplies?.critical ||
          `We're sorry your experience fell short. Please contact us ${publicEmail ? `at ${publicEmail} ` : 'directly '}so we can understand what happened.`,
      },
    };

    return NextResponse.json(responseData);
  } catch (err: unknown) {
    console.error('[api/gbp/reply-settings] GET error:', err);
    return NextResponse.json({ error: 'Failed to load reply settings' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const category = body.category === '1-2' ? '1-2' : '3-5';
    const replyLength = ['ultra-short', 'short', 'medium', 'long'].includes(body.replyLength)
      ? body.replyLength
      : 'short';
    const replyLanguage = String(body.replyLanguage || 'English').slice(0, 50);
    const rawPublicEmail = typeof body.publicEmail === 'string' ? body.publicEmail.trim() : undefined;
    const publicEmail =
      rawPublicEmail && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(rawPublicEmail)
        ? rawPublicEmail.slice(0, 160)
        : rawPublicEmail === ''
          ? ''
          : undefined;

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: { settingsJson: true },
    });

    const settings = readSettingsJson(tenant?.settingsJson);
    const existing = (settings.replySettings || {}) as Record<string, unknown>;

    settings.replySettings = {
      ...existing,
      category,
      replyLength,
      replyLanguage,
      ...(publicEmail !== undefined ? { publicEmail } : {}),
      updatedAt: new Date().toISOString(),
    };

    await db.tenant.update({
      where: { id: user.tenantId },
      data: { settingsJson: JSON.stringify(settings) },
    });

    return NextResponse.json({
      success: true,
      category,
      replyLength,
      replyLanguage,
      message: 'Reply settings saved successfully.',
    });
  } catch (err: unknown) {
    console.error('[api/gbp/reply-settings] POST error:', err);
    return NextResponse.json({ error: 'Failed to save reply settings' }, { status: 500 });
  }
}
