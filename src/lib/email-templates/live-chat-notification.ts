/**
 * BGOS New Conversation Notification Email Template
 *
 * Clean, Jotform-inspired conversation notification email shared across:
 *   - WhatsApp AI Agent new inbound threads
 *   - Standalone AI Agent Web Chat sessions
 *   - BGOS Mini-Site Business Chatbot sessions
 *   - Website Live Chat widget sessions
 */

import {
  DEFAULT_BGOS_IOS_APP_STORE_URL,
  DEFAULT_BGOS_PLAY_STORE_URL,
} from '@/lib/bgos/open-handoff';
import { escapeHtml, resolveBgosBaseUrl } from '@/lib/emails/bgos/templates';

export interface ConversationPreviewMessage {
  sender: 'visitor' | 'ai' | 'system';
  text: string;
}

export interface ChatNotificationEmailData {
  visitorName: string | null;
  visitorEmail: string | null;
  visitorPhone: string | null;
  firstMessage: string | null;
  tenantName: string;
  sessionId: string;
  dashboardUrl: string;
  formName?: string | null;
  // Enhanced Jotform-style agent & channel metadata
  agentName?: string | null;
  agentRole?: string | null;
  agentAvatarUrl?: string | null;
  accentColor?: string | null;
  channel?: 'whatsapp' | 'ai_agent' | 'mini_site' | 'live_chat' | string | null;
  ownerName?: string | null;
  messages?: ConversationPreviewMessage[];
  conversationsUrl?: string | null;
  downloadUrl?: string | null;
  unsubscribeUrl?: string | null;
  supportUrl?: string | null;
  playStoreUrl?: string | null;
  appStoreUrl?: string | null;
  companyAddress?: string | null;
  appUrl?: string | null;
}

function sanitizeSafeHexColor(raw?: string | null): string {
  if (raw && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim();
  }
  return '#00665D';
}

function sanitizeHttpImageUrl(raw?: string | null, appUrl?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && appUrl) {
    return `${appUrl.replace(/\/+$/, '')}${trimmed}`;
  }
  return null;
}

function channelDisplayLabel(channel?: string | null): string | null {
  switch ((channel || '').toLowerCase()) {
    case 'whatsapp':
      return 'WhatsApp';
    case 'ai_agent':
      return 'AI Web Agent';
    case 'mini_site':
      return 'Mini-Site Chat';
    case 'live_chat':
      return 'Live Chat';
    default:
      return null;
  }
}

export function renderLiveChatNotificationEmail(data: ChatNotificationEmailData): {
  subject: string;
  html: string;
  text: string;
} {
  const {
    visitorName,
    visitorEmail,
    visitorPhone,
    firstMessage,
    tenantName,
    dashboardUrl,
    formName,
  } = data;

  const appUrl = resolveBgosBaseUrl(data.appUrl);
  const logoUrl = `${appUrl}/bgos/icon-192.png?v=20261130`;
  const resolvedAgentName = (data.agentName || '').trim() || tenantName || 'BGOS AI Assistant';
  const resolvedRole = (data.agentRole || '').trim() || 'Customer Support Agent';
  const channelLabel = channelDisplayLabel(data.channel);
  const bannerRoleLine = channelLabel
    ? `${resolvedRole} · ${channelLabel}`
    : resolvedRole;

  const visitorHeadingName =
    visitorName && !/^chat visitor$/i.test(visitorName.trim())
      ? visitorName.trim()
      : visitorPhone || visitorEmail || 'Visitor';

  const ownerGreeting = data.ownerName && data.ownerName.trim()
    ? `Hi ${data.ownerName.trim()},`
    : 'Hi,';

  const subject = `${resolvedAgentName}: New Conversation`;

  const conversationsHref =
    (data.conversationsUrl || '').trim() || `${appUrl}/open?view=omnichannel`;
  const downloadHref = (data.downloadUrl || '').trim() || null;
  const supportHref = (data.supportUrl || '').trim() || `${appUrl}/open?view=helpCenter`;
  const unsubHref =
    (data.unsubscribeUrl || '').trim() || `${appUrl}/open?view=settings`;
  const playStoreHref =
    (data.playStoreUrl || '').trim() || DEFAULT_BGOS_PLAY_STORE_URL;
  const appStoreHref =
    (data.appStoreUrl || '').trim() || DEFAULT_BGOS_IOS_APP_STORE_URL;

  const previewMessages: ConversationPreviewMessage[] = (
    Array.isArray(data.messages) && data.messages.length > 0
      ? data.messages
      : firstMessage
        ? [{ sender: 'visitor' as const, text: firstMessage }]
        : []
  )
    .filter((m) => typeof m?.text === 'string' && m.text.trim().length > 0)
    .slice(0, 4)
    .map((m) => ({
      sender: m.sender,
      text: m.text.trim().slice(0, 320),
    }));

  const textLines = [
    subject,
    '',
    ownerGreeting,
    `You have a new conversation with ${resolvedAgentName}${channelLabel ? ` (${channelLabel})` : ''}.`,
    `Visitor: ${visitorHeadingName}`,
    ...(visitorEmail ? [`Email: ${visitorEmail}`] : []),
    ...(visitorPhone ? [`Phone: ${visitorPhone}`] : []),
    ...(formName ? [`Source: ${formName}`] : []),
    '',
    ...previewMessages.map((m) =>
      m.sender === 'ai' ? `${resolvedAgentName}: ${m.text}` : `Visitor: ${m.text}`,
    ),
    '',
    `View Full Conversation: ${dashboardUrl}`,
    `All Conversations: ${conversationsHref}`,
    ...(downloadHref ? [`Download Transcript: ${downloadHref}`] : []),
    '',
    `— BGOS Team (${tenantName})`,
    ...(unsubHref ? [`Unsubscribe from conversation emails: ${unsubHref}`] : []),
  ];
  const text = textLines.join('\n');

  const bannerAccent = sanitizeSafeHexColor(data.accentColor);
  const avatarUrl = sanitizeHttpImageUrl(data.agentAvatarUrl, appUrl);
  const agentInitials = resolvedAgentName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'AI';

  const avatarHtml = avatarUrl
    ? `<img src="${escapeHtml(avatarUrl)}" width="56" height="56" alt="${escapeHtml(resolvedAgentName)}" style="display:block;width:56px;height:56px;border-radius:12px;object-fit:cover;border:2px solid rgba(255,255,255,0.35);background:#ffffff;" />`
    : `<div style="width:56px;height:56px;border-radius:12px;background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.35);color:#ffffff;font-size:20px;font-weight:800;line-height:56px;text-align:center;">${escapeHtml(agentInitials)}</div>`;

  const visitorMetaParts = [
    visitorPhone ? `Phone: ${escapeHtml(visitorPhone)}` : null,
    visitorEmail ? `Email: ${escapeHtml(visitorEmail)}` : null,
    formName ? `Source: ${escapeHtml(formName)}` : null,
  ].filter(Boolean);

  const visitorMetaHtml =
    visitorMetaParts.length > 0
      ? `<p style="margin:6px 0 0;font-size:12px;line-height:1.5;color:#64748b;">${visitorMetaParts.join(' &nbsp;&middot;&nbsp; ')}</p>`
      : '';

  const bubblesHtml =
    previewMessages.length > 0
      ? previewMessages
          .map((m) => {
            if (m.sender === 'ai') {
              return `<tr>
                <td align="left" style="padding-bottom:10px;">
                  <div style="display:inline-block;max-width:85%;background:#ffffff;border:1px solid #dbe3f3;border-radius:12px 12px 12px 4px;padding:10px 14px;font-size:14px;line-height:1.45;color:#1e293b;text-align:left;">
                    ${escapeHtml(m.text)}
                  </div>
                </td>
              </tr>`;
            }
            return `<tr>
              <td align="right" style="padding-bottom:10px;">
                <div style="display:inline-block;max-width:85%;background:#dbe4fa;border-radius:12px 12px 4px 12px;padding:10px 14px;font-size:14px;line-height:1.45;color:#1e293b;text-align:left;">
                  ${escapeHtml(m.text)}
                </div>
              </td>
            </tr>`;
          })
          .join('')
      : `<tr>
          <td align="right" style="padding-bottom:10px;">
            <div style="display:inline-block;max-width:85%;background:#dbe4fa;border-radius:12px 12px 4px 12px;padding:10px 14px;font-size:14px;line-height:1.45;color:#1e293b;text-align:left;">
              Started a new conversation
            </div>
          </td>
        </tr>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;width:100%;background-color:#eef1fb;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#eef1fb;">
    ${escapeHtml(resolvedAgentName)}: New conversation from ${escapeHtml(visitorHeadingName)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#eef1fb;padding:28px 14px 36px;">
    <tr>
      <td align="center">
        <!-- Brand Header -->
        <table role="presentation" width="580" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;width:100%;margin-bottom:18px;">
          <tr>
            <td align="center">
              <a href="${escapeHtml(conversationsHref)}" style="text-decoration:none;display:inline-block;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="vertical-align:middle;padding-right:10px;">
                      <img src="${escapeHtml(logoUrl)}" width="34" height="34" alt="BGOS" style="display:block;width:34px;height:34px;border-radius:9px;border:1px solid #cbd5e1;background:#ffffff;" />
                    </td>
                    <td style="vertical-align:middle;text-align:left;">
                      <span style="font-size:21px;font-weight:800;color:#0f172a;letter-spacing:-0.03em;">BGOS</span>
                    </td>
                  </tr>
                </table>
              </a>
            </td>
          </tr>
        </table>

        <!-- Main Card -->
        <table role="presentation" width="580" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;width:100%;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 20px rgba(15,23,42,0.06);">
          <!-- Colored AI Agent Banner -->
          <tr>
            <td style="background:${bannerAccent};background-image:linear-gradient(135deg,${bannerAccent} 0%,#009F50 100%);padding:18px 26px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="56" style="vertical-align:middle;padding-right:14px;">
                    ${avatarHtml}
                  </td>
                  <td style="vertical-align:middle;">
                    <div style="font-size:18px;line-height:24px;font-weight:700;color:#ffffff;">
                      ${escapeHtml(resolvedAgentName)}
                      <span style="display:inline-block;vertical-align:middle;margin-left:6px;padding:1px 6px;border-radius:5px;background:rgba(255,255,255,0.24);font-size:10px;line-height:15px;font-weight:800;letter-spacing:0.04em;color:#ffffff;">AI</span>
                    </div>
                    <div style="margin-top:3px;font-size:13px;line-height:18px;color:rgba(255,255,255,0.92);font-weight:500;">
                      ${escapeHtml(bannerRoleLine)}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Greeting & Conversation Box -->
          <tr>
            <td style="padding:26px 28px 30px;">
              <p style="margin:0 0 8px;font-size:18px;line-height:24px;font-weight:700;color:#0f172a;">
                ${escapeHtml(ownerGreeting)}
              </p>
              <p style="margin:0 0 22px;font-size:14px;line-height:21px;color:#334155;">
                You have a new conversation. You can view all your conversations from <a href="${escapeHtml(conversationsHref)}" style="color:#00665D;font-weight:600;text-decoration:underline;">Conversations</a>.
              </p>

              <p style="margin:0 0 4px;font-size:14px;line-height:20px;font-weight:700;color:#0f172a;">
                Conversation with ${escapeHtml(visitorHeadingName)}:
              </p>
              ${visitorMetaHtml}

              <!-- Rounded Chat Preview Container -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;background-color:#f3f5fc;border-radius:12px;border:1px solid #e6eaf6;">
                <tr>
                  <td style="padding:18px 18px 16px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      ${bubblesHtml}
                      <tr>
                        <td align="center" style="padding-top:6px;">
                          <span style="display:inline-block;padding:2px 12px;border-radius:999px;background:#ffffff;border:1px solid #e2e8f0;font-size:13px;line-height:16px;font-weight:700;color:#64748b;letter-spacing:0.08em;">&bull;&bull;&bull;</span>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Primary Action CTA -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;">
                <tr>
                  <td align="center">
                    <p style="margin:0 0 14px;font-size:13px;line-height:19px;color:#334155;">
                      You can view and download the entire conversation.
                    </p>
                    <a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;background-color:#009F50;color:#ffffff;font-size:14px;line-height:20px;font-weight:700;text-decoration:none;padding:12px 28px;border-radius:8px;">
                      View Full Conversation
                    </a>
                    ${downloadHref ? `<p style="margin:12px 0 0;font-size:12px;line-height:16px;"><a href="${escapeHtml(downloadHref)}" style="color:#475569;text-decoration:underline;">Download full transcript (.txt)</a></p>` : ''}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        <!-- Brand Footer -->
        <table role="presentation" width="580" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;width:100%;margin-top:22px;">
          <tr>
            <td align="center">
              <p style="margin:0 0 8px;font-size:20px;line-height:26px;font-weight:800;color:#0f172a;letter-spacing:-0.02em;">
                ${escapeHtml(tenantName)}
              </p>
              <p style="margin:0 0 16px;font-size:12px;line-height:18px;color:#475569;">
                ${escapeHtml(data.companyAddress?.trim() || `${tenantName} · Powered by BGOS`)}
              </p>

              <!-- App Store Badges -->
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 14px;">
                <tr>
                  <td style="padding-right:8px;">
                    <a href="${escapeHtml(playStoreHref)}" style="display:inline-block;background-color:#0f172a;color:#ffffff;text-decoration:none;border-radius:7px;padding:7px 14px;border:1px solid #1e293b;">
                      <span style="display:block;font-size:9px;line-height:11px;color:#cbd5e1;text-transform:uppercase;letter-spacing:0.05em;">Get it on</span>
                      <span style="display:block;font-size:13px;line-height:16px;font-weight:700;color:#ffffff;">&#9654; Google Play</span>
                    </a>
                  </td>
                  <td style="padding-left:8px;">
                    <a href="${escapeHtml(appStoreHref)}" style="display:inline-block;background-color:#0f172a;color:#ffffff;text-decoration:none;border-radius:7px;padding:7px 14px;border:1px solid #1e293b;">
                      <span style="display:block;font-size:9px;line-height:11px;color:#cbd5e1;letter-spacing:0.02em;">Download on the</span>
                      <span style="display:block;font-size:13px;line-height:16px;font-weight:700;color:#ffffff;">App Store</span>
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:0;font-size:12px;line-height:18px;color:#475569;">
                <a href="${escapeHtml(supportHref)}" style="color:#00665D;text-decoration:none;font-weight:500;">24/7 Support</a>
                &nbsp;&nbsp;|&nbsp;&nbsp;
                <a href="${escapeHtml(unsubHref)}" style="color:#00665D;text-decoration:none;font-weight:500;">Unsubscribe</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}
