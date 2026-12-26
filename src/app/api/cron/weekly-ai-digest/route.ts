import { NextRequest, NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/cron-auth';
import { db } from '@/lib/db';
import { sendEmail } from '@/lib/email-send';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const authError = verifyCronAuth(request);
  if (authError) return authError;

  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const tenants = await db.tenant.findMany({
    where: {
      claimed: true,
      suspendedAt: null,
      email: { not: null },
    },
    take: 50,
    select: {
      id: true,
      name: true,
      email: true,
      currency: true,
    },
  });

  let sent = 0;
  let skipped = 0;
  const summaries: Array<{
    tenantId: string;
    leads: number;
    bookings: number;
    quotes: number;
    estimatedRevenue: number;
  }> = [];

  for (const t of tenants) {
    if (!t.email || !t.email.includes('@')) {
      skipped++;
      continue;
    }

    const ws = await db.workspace.findFirst({
      where: { tenantId: t.id },
      select: { id: true },
    });

    const [leads, bookings, quotes] = await Promise.all([
      ws ? db.lead.count({ where: { workspaceId: ws.id, createdAt: { gte: since } } }) : Promise.resolve(0),
      db.booking.count({ where: { tenantId: t.id, createdAt: { gte: since } } }),
      ws
        ? db.quote.findMany({
            where: { workspaceId: ws.id, createdAt: { gte: since } },
            select: { totalAmount: true },
          })
        : Promise.resolve([]),
    ]);

    const estimatedRevenue = quotes.reduce((sum, q) => sum + (Number(q.totalAmount) || 0), 0);
    summaries.push({
      tenantId: t.id,
      leads,
      bookings,
      quotes: quotes.length,
      estimatedRevenue,
    });

    if (leads === 0 && bookings === 0 && quotes.length === 0) {
      skipped++;
      continue;
    }

    const currency = t.currency || 'USD';
    const html = `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px">
      <h2 style="color:#0f172a;margin:0 0 8px">Weekly AI Outcome Digest — ${t.name}</h2>
      <p style="color:#475569;font-size:14px">Here is what your Fieseros AI Employee handled over the last 7 days:</p>
      <ul style="font-size:14px;color:#0f172a;line-height:1.8">
        <li><strong>New Calls &amp; Leads Captured:</strong> ${leads}</li>
        <li><strong>Bookings Confirmed:</strong> ${bookings}</li>
        <li><strong>Quotes Sent:</strong> ${quotes.length} (${currency} ${estimatedRevenue.toLocaleString()})</li>
      </ul>
      <p style="margin-top:20px"><a href="https://fieseros.com/" style="background:#059669;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Open Workspace</a></p>
    </div>`;

    const res = await sendEmail({
      to: t.email,
      subject: `Weekly AI Summary: ${bookings} bookings & ${leads} leads for ${t.name}`,
      html,
      text: `Weekly AI Summary for ${t.name}: ${leads} leads, ${bookings} bookings, ${quotes.length} quotes (${currency} ${estimatedRevenue}).`,
      usageType: 'transactional',
      tenantId: t.id,
    }).catch(() => ({ success: false }));

    if (res.success) sent++;
    else skipped++;
  }

  return NextResponse.json({
    success: true,
    processed: tenants.length,
    sent,
    skipped,
    summaries,
  });
}
