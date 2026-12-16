import { db } from '@/lib/db';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';
import {
  BGOS_CONCIERGE_CHANNEL,
  parseConciergeState,
  saveConciergeSessionState,
  type BgosConciergeSessionState,
} from './whatsapp-concierge-state';

const DRIP_DELAYS_MINUTES = [5, 15, 30, 60] as const;
const SESSION_WINDOW_MS = 23 * 60 * 60 * 1000; // Stay safely inside Meta's 24h free-form window

export interface BgosConciergeDripResult {
  checkedCount: number;
  sentCount: number;
  skippedCount: number;
}

function buildDripMessage(
  stepIndex: number,
  firstName: string,
  state: BgosConciergeSessionState,
): string {
  const gaps =
    state.auditSummary?.missingGaps?.slice(0, 3).join(', ') ||
    'phone number, photos, logo aur keywords';
  const competitors = state.auditSummary?.topCompetitors || [];
  const compText =
    competitors.length > 0
      ? competitors.join(' & ')
      : state.language === 'english'
        ? 'nearby top-ranked competitors'
        : 'aapke nearby top competitors';
  const planUrl = state.planUrl || 'https://bgos.site/pricing';
  const isEn = state.language === 'english';

  switch (stepIndex) {
    case 0: // +5 min
      return isEn
        ? `Hi ${firstName} — quick check! I can explain your missing Google Profile points (${gaps}) in simple steps so you start getting more calls.\n\nWould you like me to walk you through them?`
        : `Theek hai ${firstName} ji —\n• Aap apna report/plan link check kar lijiye.\n• Agar koi confusion ho, main help kar dunga.\n\nKya main aapke Google Profile ke missing points (${gaps}) simple language mein bataun?`;
    case 1: // +15 min
      return isEn
        ? `${firstName}, your profile is currently missing ${gaps}. This impacts both Google Maps ranking and customer trust.\n\nReply *"update"* and I'll share the next step.`
        : `${firstName} ji,\n• Aapke profile mein ${gaps} missing hain.\n• Isse Maps par visibility aur trust dono affect hote hain.\n• Main in gaps ko update karne mein help kar sakta hoon.\n\nNext step ke liye *"update"* reply kijiye.`;
    case 2: // +30 min
      return isEn
        ? `${firstName}, competitors like *${compText}* are capturing local customers by keeping these profile signals complete.\n\nBGOS AI Agent can fix these automatically so you rank ahead of them:\n👉 ${planUrl}`
        : `${firstName} ji, aapke competitors jaise *${compText}* in gaps ko fill karke zyada customers le ja rahe hain.\n\nBGOS ka AI Agent ye saare issues automatically fix kar sakta hai taaki aap unse aage nikal sakein:\n👉 ${planUrl}`;
    default: // +60 min
      return isEn
        ? `${firstName}, imagine your Google Profile reviews, weekly posts, and updates running automatically with BGOS AI while you focus on your business.\n\nYour 7-day free Pro trial is waiting here: ${planUrl}\n\nWant me to check a launch offer for you?`
        : `${firstName} ji, BGOS AI bina kisi extra mehnat ke aapke Google reviews, posts aur profile updates automate kar deta hai taaki aap sirf apne business par focus karein.\n\nAapka special growth plan wait kar raha hai: ${planUrl}\n\nKya main aapke liye koi launch offer check karoon?`;
  }
}

/**
 * Timed drip follow-up worker for BGOS WhatsApp Growth Concierge prospects.
 * Sends stage-aware nudges at +5m, +15m, +30m, and +60m within Meta's 24h window.
 */
export async function processBgosConciergeDrips(
  now = new Date(),
): Promise<BgosConciergeDripResult> {
  const conversations = await db.conversation
    .findMany({
      where: {
        channel: BGOS_CONCIERGE_CHANNEL,
        status: 'active',
        aiPaused: false,
      },
      orderBy: { lastMessageAt: 'asc' },
      take: 100,
      select: {
        id: true,
        tenantId: true,
        customerPhone: true,
        customerName: true,
        metadataJson: true,
      },
    })
    .catch(() => []);

  let sentCount = 0;
  let skippedCount = 0;
  const nowMs = now.getTime();

  for (const conv of conversations) {
    if (!conv.tenantId || !conv.customerPhone) {
      skippedCount++;
      continue;
    }

    const state = parseConciergeState(conv.metadataJson);
    if (
      state.optedOut ||
      state.subscribed ||
      state.stage === 'greeting' ||
      state.stage === 'completed' ||
      state.dripStep >= DRIP_DELAYS_MINUTES.length
    ) {
      skippedCount++;
      continue;
    }

    const lastInboundMs = state.lastInboundAt ? Date.parse(state.lastInboundAt) : 0;
    const lastOutboundMs = state.lastOutboundAt ? Date.parse(state.lastOutboundAt) : 0;
    if (!lastInboundMs || nowMs - lastInboundMs > SESSION_WINDOW_MS) {
      skippedCount++;
      continue;
    }

    const referenceMs = Math.max(lastInboundMs, lastOutboundMs);
    const requiredDelayMs = DRIP_DELAYS_MINUTES[state.dripStep] * 60 * 1000;
    if (nowMs - referenceMs < requiredDelayMs) {
      skippedCount++;
      continue;
    }

    const firstName =
      (conv.customerName || 'Business Owner').trim().split(/\s+/)[0] || 'Business Owner';
    const dripText = buildDripMessage(state.dripStep, firstName, state);

    const res = await sendWhatsAppMessage({
      tenantId: conv.tenantId,
      to: conv.customerPhone,
      type: 'text',
      message: dripText,
    });

    if (res.success) {
      sentCount++;
      const nextState: BgosConciergeSessionState = {
        ...state,
        dripStep: state.dripStep + 1,
        lastOutboundAt: now.toISOString(),
      };
      await saveConciergeSessionState({
        conversationDbId: conv.id,
        state: nextState,
        lastDirection: 'outbound',
        lastMessageBody: dripText,
      });
    } else {
      skippedCount++;
    }
  }

  return {
    checkedCount: conversations.length,
    sentCount,
    skippedCount,
  };
}
