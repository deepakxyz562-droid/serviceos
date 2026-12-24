import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { evaluateBgosEntitlement } from '@/lib/bgos-entitlement';
import { recordBgosPublicPageEvent } from '@/lib/bgos-page-analytics';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';
import {
  generateLoyaltyCouponCode,
  normalizeLoyaltyPhoneDigits,
  parseLoyaltyMetadata,
  resolveBgosLoyaltyConfig,
  verifyRewardsQrToken,
  type LoyaltyCouponRecord,
} from '@/lib/bgos-loyalty';

export const runtime = 'nodejs';

const checkinBodySchema = z.object({
  phone: z.string().trim().min(5, 'Please enter your WhatsApp / mobile number').max(40),
  name: z.string().trim().max(160).optional().or(z.literal('')),
  qrToken: z.string().trim().min(4, 'Counter QR scan required').max(64),
});

function parseSettings(raw?: string | null): Record<string, any> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function resolveTenantBySlug(slug: string) {
  return db.tenant.findFirst({
    where: {
      OR: [{ publicSlug: slug }, { slug }, { id: slug }],
    },
    select: {
      id: true,
      name: true,
      slug: true,
      publicSlug: true,
      settingsJson: true,
      signupMode: true,
      planStatus: true,
      trialEndsAt: true,
      planEndsAt: true,
    },
  });
}

async function findCustomerByPhone(tenantId: string, rawPhone: string) {
  const digits = normalizeLoyaltyPhoneDigits(rawPhone);
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const exact = await db.customer
    .findFirst({
      where: { tenantId, phone: rawPhone.trim() },
      select: { id: true, name: true, phone: true },
    })
    .catch(() => null);
  if (exact) return exact;

  if (!last10) return null;
  const candidates = await db.customer
    .findMany({
      where: { tenantId },
      select: { id: true, name: true, phone: true },
      take: 250,
      orderBy: { createdAt: 'desc' },
    })
    .catch(() => []);
  return (
    candidates.find((c) => {
      const cDigits = normalizeLoyaltyPhoneDigits(c.phone);
      return cDigits === digits || (last10.length >= 7 && cDigits.endsWith(last10));
    }) || null
  );
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const phone = req.nextUrl.searchParams.get('phone') || '';
    const digits = normalizeLoyaltyPhoneDigits(phone);
    if (digits.length < 7 || digits.length > 15) {
      return NextResponse.json({ error: 'Enter a valid 7 to 15 digit mobile number' }, { status: 400 });
    }

    const tenant = await resolveTenantBySlug(slug);
    if (!tenant) {
      return NextResponse.json({ error: 'Business not found' }, { status: 404 });
    }

    const settings = parseSettings(tenant.settingsJson);
    const loyaltyConfig = resolveBgosLoyaltyConfig(settings?.bookingPageConfig?.loyaltyConfig);
    const customer = await findCustomerByPhone(tenant.id, phone);
    if (!customer) {
      return NextResponse.json({
        found: false,
        stamps: 0,
        stampsRequired: loyaltyConfig.stampsRequired,
        visitCount: 0,
        reviewPromptMinVisits: loyaltyConfig.reviewPromptMinVisits,
        rewardTitle: loyaltyConfig.rewardTitle,
        activeCoupons: [],
      });
    }

    const lp = await db.loyaltyPoint
      .findFirst({
        where: { tenantId: tenant.id, customerId: customer.id },
      })
      .catch(() => null);

    const meta = parseLoyaltyMetadata(lp?.metadataJson);
    const activeCoupons = (meta.activeCoupons || []).filter((c) => c.status === 'active');

    return NextResponse.json({
      found: true,
      customerName: customer.name,
      stamps: lp?.points ?? 0,
      stampsRequired: loyaltyConfig.stampsRequired,
      visitCount: meta.visitCount ?? lp?.totalEarned ?? 0,
      reviewPromptMinVisits: loyaltyConfig.reviewPromptMinVisits,
      lastCheckinAt: meta.lastCheckinAt || null,
      rewardTitle: loyaltyConfig.rewardTitle,
      activeCoupons,
    });
  } catch (error) {
    console.error('[public/checkin GET] failed:', error);
    return NextResponse.json({ error: 'Failed to load stamp card' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const rawBody = await req.json().catch(() => null);
    const parsed = checkinBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Please enter your mobile number' },
        { status: 400 },
      );
    }

    const cleanPhone = parsed.data.phone.trim();
    const digits = normalizeLoyaltyPhoneDigits(cleanPhone);
    if (digits.length < 7 || digits.length > 15) {
      return NextResponse.json(
        { error: 'Please enter a valid 7 to 15 digit WhatsApp / mobile number' },
        { status: 400 },
      );
    }

    const tenant = await resolveTenantBySlug(slug);
    if (!tenant) {
      return NextResponse.json({ error: 'Business not found' }, { status: 404 });
    }

    if (!verifyRewardsQrToken(tenant.id, parsed.data.qrToken)) {
      return NextResponse.json(
        { error: 'Please scan the in-store counter QR code to collect your visit stamp.' },
        { status: 403 },
      );
    }

    if (
      (tenant as any).signupMode === 'bgos' &&
      Boolean((tenant as any).planStatus || (tenant as any).trialEndsAt)
    ) {
      const ent = evaluateBgosEntitlement({ tenant: tenant as any });
      if (ent.trialExpired) {
        return NextResponse.json(
          { error: 'This business page is currently in basic link mode.' },
          { status: 402 },
        );
      }
    }

    const settings = parseSettings(tenant.settingsJson);
    const loyaltyConfig = resolveBgosLoyaltyConfig(settings?.bookingPageConfig?.loyaltyConfig);
    if (!loyaltyConfig.enabled) {
      return NextResponse.json(
        { error: 'Loyalty check-in is currently paused by this business.' },
        { status: 403 },
      );
    }

    const providedName = parsed.data.name?.trim() || '';
    let customer = await findCustomerByPhone(tenant.id, cleanPhone);
    if (!customer) {
      customer = await db.customer.create({
        data: {
          tenantId: tenant.id,
          name: providedName || `Guest ${digits.slice(-4)}`,
          phone: cleanPhone,
        },
        select: { id: true, name: true, phone: true },
      });
    } else if (providedName && /^Guest\s+\d+$/i.test(customer.name)) {
      customer = await db.customer.update({
        where: { id: customer.id },
        data: { name: providedName },
        select: { id: true, name: true, phone: true },
      });
    }

    const existingLp = await db.loyaltyPoint
      .findFirst({
        where: { tenantId: tenant.id, customerId: customer.id },
      })
      .catch(() => null);

    const now = new Date();
    const nowIso = now.toISOString();
    const prevMeta = parseLoyaltyMetadata(existingLp?.metadataJson);
    const prevCoupons: LoyaltyCouponRecord[] = Array.isArray(prevMeta.activeCoupons)
      ? prevMeta.activeCoupons
      : [];

    if (prevMeta.lastCheckinAt && loyaltyConfig.cooldownHours > 0) {
      const elapsedMs = now.getTime() - new Date(prevMeta.lastCheckinAt).getTime();
      const cooldownMs = loyaltyConfig.cooldownHours * 60 * 60 * 1000;
      if (Number.isFinite(elapsedMs) && elapsedMs < cooldownMs) {
        const nextAllowedIso = new Date(
          new Date(prevMeta.lastCheckinAt).getTime() + cooldownMs,
        ).toISOString();
        return NextResponse.json({
          success: true,
          alreadyCheckedIn: true,
          nextStampAt: nextAllowedIso,
          customerName: customer.name,
          stamps: existingLp?.points ?? 0,
          stampsRequired: loyaltyConfig.stampsRequired,
          visitCount: prevMeta.visitCount ?? existingLp?.totalEarned ?? 0,
          lastCheckinAt: prevMeta.lastCheckinAt,
          rewardTitle: loyaltyConfig.rewardTitle,
          justUnlockedCoupon: null,
          activeCoupons: prevCoupons.filter((c) => c.status === 'active'),
        });
      }
    }

    const nextVisitCount = (prevMeta.visitCount ?? existingLp?.totalEarned ?? 0) + 1;
    let nextStamps = (existingLp?.points ?? 0) + 1;
    let justUnlockedCoupon: LoyaltyCouponRecord | null = null;
    const nextCoupons = [...prevCoupons];

    if (nextStamps >= loyaltyConfig.stampsRequired) {
      const code = generateLoyaltyCouponCode(loyaltyConfig.rewardCodePrefix);
      justUnlockedCoupon = {
        code,
        rewardTitle: loyaltyConfig.rewardTitle,
        issuedAt: nowIso,
        status: 'active',
      };
      nextCoupons.unshift(justUnlockedCoupon);
      nextStamps = 0;

      await db.coupon
        .create({
          data: {
            tenantId: tenant.id,
            customerId: customer.id,
            code,
            discountType: 'reward',
            discountValue: 0,
            status: 'active',
          },
        })
        .catch(() => null);
    }

    const nextHistory = [nowIso, ...(Array.isArray(prevMeta.visitHistory) ? prevMeta.visitHistory : [])].slice(0, 30);
    const nextMeta = {
      lastCheckinAt: nowIso,
      visitCount: nextVisitCount,
      visitHistory: nextHistory,
      activeCoupons: nextCoupons.slice(0, 20),
    };

    if (existingLp) {
      await db.loyaltyPoint.update({
        where: { id: existingLp.id },
        data: {
          points: nextStamps,
          totalEarned: nextVisitCount,
          tier: nextVisitCount >= 10 ? 'gold' : nextVisitCount >= 5 ? 'silver' : 'bronze',
          metadataJson: JSON.stringify(nextMeta),
        },
      });
    } else {
      await db.loyaltyPoint.create({
        data: {
          tenantId: tenant.id,
          customerId: customer.id,
          points: nextStamps,
          totalEarned: nextVisitCount,
          totalRedeemed: 0,
          tier: 'bronze',
          metadataJson: JSON.stringify(nextMeta),
        },
      });
    }

    // Sync CRM Lead so counter QR visitors appear in Leads & WA Campaigns
    try {
      const existingLead = await db.lead.findFirst({
        where: {
          tenantId: tenant.id,
          customerId: customer.id,
          deletedAt: null,
        },
        select: { id: true, tagsJson: true, name: true },
      });

      const activeCouponCount = nextCoupons.filter((c) => c.status === 'active').length;
      const baseTags = new Set<string>(['qr_checkin']);
      if (existingLead?.tagsJson) {
        try {
          const parsedTags = JSON.parse(existingLead.tagsJson);
          if (Array.isArray(parsedTags)) {
            parsedTags.forEach((t) => typeof t === 'string' && baseTags.add(t));
          }
        } catch {
          // ignore malformed tags
        }
      }
      if (nextVisitCount >= 3) baseTags.add('repeat_visitor');
      if (activeCouponCount > 0) baseTags.add('reward_ready');
      else baseTags.delete('reward_ready');

      const summaryDesc = `Counter QR Check-in • ${nextVisitCount} visit${nextVisitCount === 1 ? '' : 's'} • ${nextStamps}/${loyaltyConfig.stampsRequired} stamps${activeCouponCount > 0 ? ` • ${activeCouponCount} active reward` : ''}`;

      if (existingLead) {
        await db.lead.update({
          where: { id: existingLead.id },
          data: {
            name: customer.name,
            tagsJson: JSON.stringify(Array.from(baseTags)),
            description: summaryDesc,
          },
        });
      } else {
        await db.lead.create({
          data: {
            tenantId: tenant.id,
            customerId: customer.id,
            name: customer.name,
            phone: customer.phone,
            source: 'counter_qr_checkin',
            status: 'qualified',
            priority: 'medium',
            title: `[Counter QR] ${customer.name}`,
            description: summaryDesc,
            tagsJson: JSON.stringify(Array.from(baseTags)),
          },
        });
      }
    } catch (leadErr) {
      console.warn('[public/checkin] Lead sync warning:', leadErr);
    }

    void recordBgosPublicPageEvent({
      tenantId: tenant.id,
      eventType: 'qr_checkin',
      source: 'qr',
      targetLabel: `visit_${nextVisitCount}`,
    }).catch(() => {});

    // Best-effort automatic WhatsApp stamp receipt (+ reward code / 3rd-visit review nudge)
    if (loyaltyConfig.sendWhatsappReceipt !== false && digits.length >= 10) {
      const publicSlug = tenant.publicSlug || tenant.slug || slug;
      const baseOrigin =
        process.env.NEXT_PUBLIC_APP_URL ||
        process.env.APP_URL ||
        'https://bgos.site';
      const cardUrl = `${baseOrigin.replace(/\/$/, '')}/b/${publicSlug}/rewards`;
      const reviewUrl = `${baseOrigin.replace(/\/$/, '')}/r/${publicSlug}`;
      const stampsLeft = Math.max(0, loyaltyConfig.stampsRequired - nextStamps);
      const shouldAskReview =
        loyaltyConfig.showGoogleReview !== false &&
        nextVisitCount >= loyaltyConfig.reviewPromptMinVisits;

      const msgLines = [
        `Hi *${customer.name}*! 👋 Thanks for visiting *${tenant.name}* (Visit #${nextVisitCount}).`,
        justUnlockedCoupon
          ? `🎉 *REWARD UNLOCKED!* Show code *${justUnlockedCoupon.code}* on your next bill for: *${justUnlockedCoupon.rewardTitle}*`
          : `✅ *Stamp Collected:* ${nextStamps}/${loyaltyConfig.stampsRequired} stamps (${stampsLeft} more visit${stampsLeft === 1 ? '' : 's'} for *${loyaltyConfig.rewardTitle}*).`,
      ];
      if (shouldAskReview) {
        msgLines.push(`⭐ Loving our service? Share a quick Google Review here: ${reviewUrl}`);
      }
      msgLines.push(`🎟️ View your digital stamp card anytime: ${cardUrl}`);

      void sendWhatsAppMessage(tenant.id, cleanPhone, msgLines.join('\n\n')).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      alreadyCheckedIn: false,
      customerName: customer.name,
      stamps: nextStamps,
      stampsRequired: loyaltyConfig.stampsRequired,
      visitCount: nextVisitCount,
      reviewPromptMinVisits: loyaltyConfig.reviewPromptMinVisits,
      shouldPromptReview:
        loyaltyConfig.showGoogleReview !== false &&
        nextVisitCount >= loyaltyConfig.reviewPromptMinVisits,
      lastCheckinAt: nowIso,
      rewardTitle: loyaltyConfig.rewardTitle,
      justUnlockedCoupon,
      activeCoupons: nextCoupons.filter((c) => c.status === 'active'),
    });
  } catch (error) {
    console.error('[public/checkin POST] failed:', error);
    return NextResponse.json({ error: 'Failed to record check-in' }, { status: 500 });
  }
}
