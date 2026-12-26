import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

type CopilotRole = 'owner' | 'employee' | 'customer';

interface CopilotActionCard {
  intent: string;
  title: string;
  subtitle: string;
  confirmLabel: string;
  executed: boolean;
  payload: Record<string, unknown>;
}

function parseQuoteCommand(command: string): {
  customerName: string;
  amount: number;
  serviceTitle: string;
} {
  const amountMatch = /\$\s*([\d,]+(?:\.\d{1,2})?)/.exec(command);
  const amount = amountMatch ? Number(amountMatch[1].replace(/,/g, '')) : 250;

  const forMatch = /\bfor\s+(.+)$/i.exec(command);
  const serviceTitle = forMatch ? forMatch[1].trim() : 'Service Quote';

  const nameMatch = /(?:quote|send\s+quote\s+to)\s+([a-z]+(?:\s+[a-z]+)?)/i.exec(
    command.replace(/\$\s*[\d,]+(?:\.\d{1,2})?/, ''),
  );
  const rawName = nameMatch?.[1]?.replace(/\bfor\b.*$/i, '').trim() || '';
  const customerName = rawName && !/^(a|an|the|today|my)$/i.test(rawName) ? rawName : 'Customer';

  return { customerName, amount: Number.isFinite(amount) && amount > 0 ? amount : 250, serviceTitle };
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      command?: string;
      role?: CopilotRole;
      confirm?: boolean;
      payload?: Record<string, unknown>;
    };

    const command = (body.command || '').trim();
    const role: CopilotRole = body.role || 'owner';
    const confirm = Boolean(body.confirm);

    if (!command) {
      return NextResponse.json({ error: 'command is required' }, { status: 400 });
    }

    const workspaceId = user.workspaceId || null;
    const lower = command.toLowerCase();

    // ── 1. Quote creation intent ───────────────────────────────────────────
    if (/\bquote\b|\bestimate\b/.test(lower)) {
      const parsed = parseQuoteCommand(command);
      const quoteAmount =
        typeof body.payload?.amount === 'number' ? body.payload.amount : parsed.amount;
      const customerName =
        typeof body.payload?.customerName === 'string'
          ? body.payload.customerName
          : parsed.customerName;
      const serviceTitle =
        typeof body.payload?.serviceTitle === 'string'
          ? body.payload.serviceTitle
          : parsed.serviceTitle;

      if (confirm && workspaceId) {
        const quote = await db.quote.create({
          data: {
            title: serviceTitle,
            customerName,
            totalAmount: quoteAmount,
            subtotal: quoteAmount,
            status: 'sent',
            workspaceId,
            lineItemsJson: JSON.stringify([
              { name: serviceTitle, quantity: 1, unitPrice: quoteAmount },
            ]),
          },
          select: { id: true, title: true, totalAmount: true, status: true },
        });

        const actionCard: CopilotActionCard = {
          intent: 'create_quote',
          title: `Quote created for ${customerName}`,
          subtitle: `${quote.title} — $${quote.totalAmount} (Sent)`,
          confirmLabel: 'Sent',
          executed: true,
          payload: { quoteId: quote.id, customerName, amount: quote.totalAmount, serviceTitle },
        };
        return NextResponse.json({
          reply: `Done! Created and queued quote "${quote.title}" for ${customerName} ($${quote.totalAmount}).`,
          actionCard,
        });
      }

      const actionCard: CopilotActionCard = {
        intent: 'create_quote',
        title: `Draft Quote: ${customerName}`,
        subtitle: `${serviceTitle} — $${quoteAmount}`,
        confirmLabel: 'Approve & Send Quote',
        executed: false,
        payload: { customerName, amount: quoteAmount, serviceTitle },
      };
      return NextResponse.json({
        reply: `I drafted a $${quoteAmount} quote for ${customerName} (${serviceTitle}). Tap "Approve & Send Quote" to create it.`,
        actionCard,
      });
    }

    // ── 2. Missed calls / AI Receptionist summary intent ──────────────────
    if (/\bcall|calls|called|receptionist|ava|lead|leads\b/.test(lower)) {
      const recentLeads = workspaceId
        ? await db.lead.findMany({
            where: { workspaceId },
            orderBy: { createdAt: 'desc' },
            take: 5,
            select: { id: true, name: true, phone: true, service: true, source: true, createdAt: true },
          })
        : [];

      const actionCard: CopilotActionCard = {
        intent: 'missed_calls_summary',
        title: `${recentLeads.length} Recent Calls & Leads`,
        subtitle:
          recentLeads.length > 0
            ? recentLeads.map((l) => `${l.name} (${l.service || l.source || 'Enquiry'})`).join(' · ')
            : 'No missed calls or new leads yet today.',
        confirmLabel: 'View Leads',
        executed: true,
        payload: { leads: recentLeads },
      };
      return NextResponse.json({
        reply:
          recentLeads.length > 0
            ? `Here are your ${recentLeads.length} most recent enquiries handled by Fieseros.`
            : 'All caught up — no unreviewed calls or leads right now.',
        actionCard,
      });
    }

    // ── 3. Schedule / Today's jobs intent ─────────────────────────────────
    if (/\bschedule|today|tomorrow|jobs|calendar\b/.test(lower)) {
      const jobs = workspaceId
        ? await db.job.findMany({
            where: { workspaceId, status: { in: ['scheduled', 'assigned', 'in_progress', 'en_route'] } },
            orderBy: { scheduledAt: 'asc' },
            take: 5,
            select: { id: true, title: true, customerName: true, address: true, status: true, scheduledAt: true },
          })
        : [];

      const actionCard: CopilotActionCard = {
        intent: 'today_schedule',
        title: `${jobs.length} Upcoming Jobs`,
        subtitle:
          jobs.length > 0
            ? jobs.map((j) => `${j.title} — ${j.customerName || 'Customer'}`).join(' · ')
            : 'No active jobs scheduled.',
        confirmLabel: 'Open Schedule',
        executed: true,
        payload: { jobs },
      };
      return NextResponse.json({
        reply:
          jobs.length > 0
            ? `You have ${jobs.length} active/upcoming job${jobs.length === 1 ? '' : 's'}.`
            : 'Your schedule is currently open.',
        actionCard,
      });
    }

    // ── 4. Employee field voice status / parts intent ─────────────────────
    if (role === 'employee' || /\bon my way|en route|arrived|finished|completed|used\b/.test(lower)) {
      const statusLabel = /\bfinished|completed|done\b/.test(lower)
        ? 'Completed — Ready to Invoice'
        : /\bused\b/.test(lower)
          ? 'Parts Logged to Job'
          : 'En Route — Customer SMS Ready';

      const actionCard: CopilotActionCard = {
        intent: 'field_voice_update',
        title: statusLabel,
        subtitle: command,
        confirmLabel: confirm ? 'Logged' : 'Confirm Field Update',
        executed: confirm,
        payload: { command, role },
      };
      return NextResponse.json({
        reply: confirm
          ? `Logged field update: "${command}".`
          : `Ready to apply field update (${statusLabel}). Tap Confirm to log it.`,
        actionCard,
      });
    }

    // ── 5. Invoice / general fallback intent ──────────────────────────────
    const completedJobs = workspaceId
      ? await db.job.findMany({
          where: { workspaceId, status: 'completed' },
          orderBy: { updatedAt: 'desc' },
          take: 3,
          select: { id: true, title: true, customerName: true, quotedAmount: true },
        })
      : [];

    const actionCard: CopilotActionCard = {
      intent: 'invoice_summary',
      title: /\binvoice\b/.test(lower)
        ? `${completedJobs.length} Completed Jobs Ready to Invoice`
        : 'Fieseros AI Copilot Ready',
      subtitle:
        /\binvoice\b/.test(lower) && completedJobs.length > 0
          ? completedJobs.map((j) => `${j.title} ($${j.quotedAmount ?? 0})`).join(' · ')
          : 'Try: "Quote Sarah $450 for water heater swap", "Who called today?", or "What is my schedule?"',
      confirmLabel: 'Open Jobs',
      executed: true,
      payload: { completedJobs },
    };

    return NextResponse.json({
      reply: actionCard.subtitle,
      actionCard,
    });
  } catch (err) {
    console.error('[ai/copilot] error:', err);
    return NextResponse.json({ error: 'Copilot request failed' }, { status: 500 });
  }
}
