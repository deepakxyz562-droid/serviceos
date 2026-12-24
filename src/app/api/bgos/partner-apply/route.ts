import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { RateLimiter, applyRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const partnerLimiter = new RateLimiter(15 * 60 * 1000, 20);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

type PartnerKind = 'affiliate' | 'agency' | 'freelancer';

function toReferralCode(raw: string, fallbackEmail: string): string {
  const base = (raw || fallbackEmail.split('@')[0] || 'partner')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  return base || 'partner';
}

export async function POST(request: NextRequest) {
  const blocked = applyRateLimit(partnerLimiter, request);
  if (blocked) {
    return rateLimitResponse(blocked.resetAtMs);
  }

  const body = (await request.json().catch(() => ({}))) as {
    kind?: PartnerKind;
    name?: string;
    email?: string;
    company?: string;
    clientsManaged?: string;
    preferredHandle?: string;
    notes?: string;
  };

  const kind: PartnerKind =
    body.kind === 'agency' || body.kind === 'freelancer' ? body.kind : 'affiliate';
  const email = (body.email || '').trim().toLowerCase().slice(0, 160);
  const name = (body.name || '').trim().slice(0, 100);
  const company = (body.company || '').trim().slice(0, 100);
  const clientsManaged = (body.clientsManaged || '').trim().slice(0, 40);
  const notes = (body.notes || '').trim().slice(0, 500);

  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: 'Please enter a valid work email address.' }, { status: 400 });
  }
  if (!name) {
    return NextResponse.json({ error: 'Please enter your name.' }, { status: 400 });
  }

  const refCode = toReferralCode(body.preferredHandle || company || name, email);
  const sourceValue =
    kind === 'agency'
      ? 'bgos_agency_apply'
      : kind === 'freelancer'
        ? 'bgos_freelancer_apply'
        : 'bgos_affiliate_apply';

  try {
    await db.lead.create({
      data: {
        name,
        phone: clientsManaged || 'partner',
        email,
        source: sourceValue,
        status: 'new',
        priority: 'high',
        title: `BGOS ${kind.toUpperCase()} Partner: ${company || name}`,
        description: [
          `Program: ${kind}`,
          company ? `Agency/Brand: ${company}` : null,
          clientsManaged ? `Clients/Audience: ${clientsManaged}` : null,
          `Referral Code: ${refCode}`,
          notes ? `Notes: ${notes}` : null,
        ]
          .filter(Boolean)
          .join(' | '),
        tagsJson: JSON.stringify(['bgos', 'partner', kind, refCode]),
      },
    });

    return NextResponse.json({
      success: true,
      refCode,
      referralUrl: `https://bgos.site/?ref=${encodeURIComponent(refCode)}`,
      auditReferralUrl: `https://bgos.site/tools/gbp-audit?ref=${encodeURIComponent(refCode)}`,
      message: `Registered! Your partner code "${refCode}" is ready to share.`,
    });
  } catch (err) {
    console.error('[bgos/partner-apply] failed to save partner lead:', err);
    return NextResponse.json({ error: 'Unable to submit right now. Please try again.' }, { status: 500 });
  }
}
