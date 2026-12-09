import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { isSuperAdminRequest } from '@/lib/admin-auth';
import {
  ensurePlatformSesEmailProvider,
  inspectOrRegisterSesDomain,
} from '@/lib/outreach/ses-domain';

export const dynamic = 'force-dynamic';

/**
 * GET /api/superadmin/outreach/ses-domain?domain=tryfieseros.io
 * Checks (or registers if missing) an AWS SES domain identity and returns
 * its DKIM/SPF/DMARC DNS records + live SES verification status.
 */
export async function GET(request: NextRequest) {
  const auth = await getAuthUser();
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await isSuperAdminRequest())) {
    return NextResponse.json({ error: 'Forbidden — SuperAdmin access required' }, { status: 403 });
  }

  try {
    const domain = request.nextUrl.searchParams.get('domain') || 'tryfieseros.io';
    const status = await inspectOrRegisterSesDomain(domain, { createIfMissing: true });
    return NextResponse.json({ status }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'SES domain lookup failed' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/superadmin/outreach/ses-domain
 * Registers a domain in AWS SES and optionally saves a platform SES EmailProvider.
 */
export async function POST(request: NextRequest) {
  const auth = await getAuthUser();
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await isSuperAdminRequest())) {
    return NextResponse.json({ error: 'Forbidden — SuperAdmin access required' }, { status: 403 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      domain?: string;
      fromEmail?: string;
      fromName?: string;
      replyTo?: string;
      createProvider?: boolean;
    };
    const domain = body.domain || 'tryfieseros.io';
    const status = await inspectOrRegisterSesDomain(domain, { createIfMissing: true });

    let provider: { id: string; name: string; fromEmail: string } | null = null;
    if (body.createProvider) {
      const saved = await ensurePlatformSesEmailProvider({
        domain: status.domain,
        fromEmail: body.fromEmail,
        fromName: body.fromName,
        replyTo: body.replyTo,
      });
      provider = { id: saved.id, name: saved.name, fromEmail: saved.fromEmail };
    }

    return NextResponse.json({ success: true, status, provider });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'SES domain setup failed' },
      { status: 500 },
    );
  }
}
