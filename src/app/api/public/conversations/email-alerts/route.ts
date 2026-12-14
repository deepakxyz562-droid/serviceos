import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  parseConversationAlertPref,
  setConversationEmailAlertsPreference,
  verifyConversationActionToken,
} from '@/lib/emails/bgos/conversation-alert';
import { escapeHtml } from '@/lib/emails/bgos/templates';

export const runtime = 'nodejs';

function htmlPage(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escapeHtml(title)}</title>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#eef1fb;color:#0f172a;margin:0;padding:24px;display:flex;min-height:100vh;box-sizing:border-box;align-items:center;justify-content:center}
  .card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;max-width:480px;width:100%;padding:32px;box-shadow:0 4px 16px rgba(15,23,42,.06)}
  h1{font-size:20px;margin:0 0 10px;color:#0f172a}
  p{font-size:14px;line-height:1.6;color:#475569;margin:0 0 18px}
  .btn{display:inline-block;background:#009F50;color:#fff;text-decoration:none;padding:11px 22px;border-radius:8px;font-size:14px;font-weight:600;border:none;cursor:pointer}
  .btn-secondary{display:inline-block;background:#f1f5f9;color:#0f172a;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:13px;font-weight:600;border:1px solid #cbd5e1;cursor:pointer}
  .muted{font-size:12px;color:#64748b;margin-top:16px}
</style>
</head>
<body>
<div class="card">${bodyHtml}</div>
</body>
</html>`;
}

export async function GET(request: NextRequest) {
  const token = new URL(request.url).searchParams.get('t');
  const payload = verifyConversationActionToken(token, 'unsubscribe');
  if (!payload) {
    return new NextResponse(
      htmlPage(
        'Invalid Link',
        '<h1>Invalid or expired link</h1><p>Please use the Unsubscribe link from a recent New Conversation email, or update your notification settings inside BGOS.</p>',
      ),
      { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }

  let currentlyEnabled = true;
  if (payload.tenantId) {
    const tenant = await db.tenant
      .findUnique({ where: { id: payload.tenantId }, select: { settingsJson: true } })
      .catch(() => null);
    if (tenant) {
      currentlyEnabled = parseConversationAlertPref(tenant.settingsJson);
    }
  }

  const encodedToken = encodeURIComponent(token!);
  const emailLabel = payload.recipientEmail ? ` for <strong>${escapeHtml(payload.recipientEmail)}</strong>` : '';

  const body = !currentlyEnabled
    ? `<h1>Conversation alerts are already off</h1>
       <p>New Conversation email notifications are muted${emailLabel}. You will still receive security, billing, and account notifications.</p>
       <form method="POST" action="/api/public/conversations/email-alerts?t=${encodedToken}&action=enable">
         <button class="btn-secondary" type="submit">Turn Alerts Back On</button>
       </form>`
    : `<h1>Mute New Conversation emails?</h1>
       <p>Confirm to stop receiving instant email notifications whenever an AI agent or live chat starts a new conversation${emailLabel}. You can turn these back on anytime in BGOS Settings.</p>
       <form method="POST" action="/api/public/conversations/email-alerts?t=${encodedToken}&action=disable">
         <button class="btn" type="submit">Disable Conversation Emails</button>
       </form>
       <p class="muted">You will continue seeing all conversations inside the BGOS Inbox and mobile app.</p>`;

  return new NextResponse(htmlPage('BGOS Conversation Email Alerts', body), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export async function POST(request: NextRequest) {
  const url = new URL(request.url);
  const token = url.searchParams.get('t');
  const action = url.searchParams.get('action') === 'enable' ? 'enable' : 'disable';

  const payload = verifyConversationActionToken(token, 'unsubscribe');
  if (!payload) {
    return NextResponse.json({ ok: false, error: 'Invalid or expired token' }, { status: 400 });
  }

  const enabled = action === 'enable';
  await setConversationEmailAlertsPreference({
    tenantId: payload.tenantId,
    recipientEmail: payload.recipientEmail,
    enabled,
    source: enabled ? 'email_preference_reenable' : 'conversation_email_unsubscribe',
  });

  const accept = request.headers.get('accept') || '';
  if (accept.includes('application/json')) {
    return NextResponse.json({ ok: true, conversationAlerts: enabled });
  }

  const encodedToken = encodeURIComponent(token!);
  const body = enabled
    ? `<h1>Conversation alerts turned back on</h1>
       <p>You will now receive New Conversation emails when customers start a chat or message your WhatsApp AI Agent.</p>
       <p class="muted"><a href="/open?view=settings" style="color:#00665D;">Manage notification settings in BGOS</a></p>`
    : `<h1>New Conversation emails muted</h1>
       <p>You will no longer receive New Conversation alert emails for this workspace.</p>
       <form method="POST" action="/api/public/conversations/email-alerts?t=${encodedToken}&action=enable" style="margin-bottom:12px;">
         <button class="btn-secondary" type="submit">Undo — Turn Alerts Back On</button>
       </form>
       <p class="muted">All chats remain visible in BGOS Inbox.</p>`;

  return new NextResponse(htmlPage('BGOS Conversation Email Alerts', body), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
