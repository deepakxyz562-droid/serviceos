import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Linking,
  Pressable,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Screen, Card, Action, Badge, colors } from '../src/components/ui';
import { useResource } from '../src/hooks/use-resource';
import { apiRequest } from '../src/lib/api';
import { getMobileHandoffTicket } from '../src/lib/handoff';
import { useAuthStore } from '../src/stores/auth-store';
import { PAYMENT_WEB_URL, WEB_URL } from '../src/lib/constants';
import { detectDeviceCountryAndTimezone } from '../src/lib/country-codes';
import { WorkspaceSwitcherSection } from '../src/components/navigation/workspace-switcher-section';
import * as WebBrowser from 'expo-web-browser';

interface BgosEntitlement {
  entitled: boolean;
  isTrial: boolean;
  isPaid: boolean;
  trialExpired: boolean;
  trialDaysLeft: number;
  status: string;
  plan: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
}

interface BillingResponse {
  subscription: {
    plan: string;
    status: string;
    trialEndsAt?: string | null;
    currentPeriodEnd?: string | null;
    billingCycle?: 'monthly' | 'yearly';
    autoPayEnabled?: boolean;
    autoPayCancelled?: boolean;
  };
  entitlement?: BgosEntitlement;
  defaultRegion?: 'india' | 'international';
  gateways?: {
    razorpay: boolean;
    creem: boolean;
  };
  customer?: {
    name?: string | null;
    email?: string | null;
    phone?: string | null;
  };
  usage: {
    contacts: number;
    forms: number;
    usedLeadCredits: number;
    leadCreditLimit: number;
  };
  portalEnabled: boolean;
  launchOffer?: {
    enabled: boolean;
    isActiveNow: boolean;
    introActiveNow: boolean;
    introEligible: boolean;
    badgeText: string;
    headline: string;
    subheadline: string;
    regularPriceInr: number;
    regularPriceUsd: number;
    trialDays: number;
    introPriceInr: number;
    introPriceUsd: number;
    introMonths: number;
    introLabel: string;
    ongoingPriceInr: number;
    ongoingPriceUsd: number;
    savingsPercentInr: number;
  };
  plans: {
    code: string;
    name: string;
    priceInr: number;
    regularPriceInr?: number;
    priceUsd?: number;
    regularPriceUsd?: number;
    introOffer?: {
      priceInr: number;
      priceUsd: number;
      months: number;
      label: string;
    };
    features: string[];
    checkoutEnabled: boolean;
  }[];
}

const BGOS_DEFAULT_PLANS = [
  {
    code: 'starter',
    name: 'Starter',
    priceInr: 499,
    priceUsd: 16,
    badge: 'Popular for solo shops',
    features: [
      'AI chatbot & shared customer inbox',
      'Google Business posts, SEO audit & 3×3 grid',
      'Unlimited forms & appointment booking',
      '200 AI Studio images/month · 1,000 contacts',
    ],
  },
  {
    code: 'growth',
    name: 'Growth',
    priceInr: 1499,
    priceUsd: 29,
    badge: 'Most Popular · Recommended',
    highlight: true,
    features: [
      'Everything in Starter',
      '1-Tap WhatsApp Business reviews & chat',
      'AI review autopilot & quiet-chat nudges',
      'Printable QR standees, Citations & Suspension Shield',
      '600 AI Studio images/month · 10,000 contacts',
    ],
  },
  {
    code: 'business',
    name: 'Business',
    priceInr: 3999,
    priceUsd: 79,
    badge: 'Multi-location & growth teams',
    features: [
      'Everything in Growth',
      'WhatsApp Repeat Campaigns & 60d comeback blasts',
      '5×5 Live Geo-Grid rank tracker',
      '2,000 AI Studio images/month',
      'Team management (up to 25 seats)',
      'Executive 4-tier growth analytics & 100,000 contacts',
    ],
  },
];

export default function MyPlanScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const billingRes = useResource<BillingResponse>('/api/bgos/billing');
  const [activatingPlan, setActivatingPlan] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [cancellingAutoPay, setCancellingAutoPay] = useState(false);
  const [region, setRegion] = useState<'india' | 'international'>(() => {
    try {
      return detectDeviceCountryAndTimezone().country.code === 'IN' ? 'india' : 'international';
    } catch {
      return 'india';
    }
  });
  const regionInitRef = useRef(false);

  useEffect(() => {
    if (!regionInitRef.current && billingRes.data?.defaultRegion) {
      regionInitRef.current = true;
      setRegion(billingRes.data.defaultRegion);
    }
  }, [billingRes.data?.defaultRegion]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void billingRes.refresh();
      }
    });
    return () => sub.remove();
  }, [billingRes.refresh]);

  const sub = billingRes.data?.subscription;
  const ent = billingRes.data?.entitlement;
  const isTrial = ent ? ent.isTrial : sub?.status === 'trial';
  const trialExpired = ent ? ent.trialExpired : false;
  const isPaid = ent ? ent.isPaid : sub?.status === 'active' && sub?.plan !== 'free';
  const trialDaysLeft = ent
    ? ent.trialDaysLeft
    : sub?.trialEndsAt
      ? Math.max(0, Math.ceil((new Date(sub.trialEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
      : 0;

  async function handleCancelAutoPay() {
    Alert.alert(
      'Cancel Auto-Pay?',
      'Turn off automatic renewal? Your current plan stays active until the end of this billing period.',
      [
        { text: 'Keep Auto-Pay', style: 'cancel' },
        {
          text: 'Turn Off',
          style: 'destructive',
          onPress: async () => {
            setCancellingAutoPay(true);
            try {
              const res = await apiRequest<{ message?: string }>('/api/bgos/billing', {
                method: 'POST',
                body: { action: 'cancel_autopay' },
              });
              Alert.alert('Auto-Pay Disabled', res?.message || 'Automatic renewal has been turned off.');
              await billingRes.refresh();
            } catch (err: any) {
              Alert.alert('Notice', err?.message || 'Could not cancel auto-pay.');
            } finally {
              setCancellingAutoPay(false);
            }
          },
        },
      ],
    );
  }

  async function handleActivatePlan(
    planCode: string,
    opts?: { introOffer?: boolean; introMonths?: number },
  ) {
    setActivatingPlan(planCode);
    const useIntro = Boolean(opts?.introOffer);
    try {
      if (region === 'international') {
        const res = await apiRequest<{ url?: string; error?: string }>(
          '/api/bgos/billing',
          {
            method: 'POST',
            body: { plan: planCode, billingCycle, ...(useIntro ? { introOffer: true } : {}) },
          },
        );
        if (!res?.url) {
          throw new Error(res?.error || 'Could not start online checkout. Please try again.');
        }
        await WebBrowser.openBrowserAsync(res.url, {
          presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
          controlsColor: colors.brand,
        });
        await billingRes.refresh();
        return;
      }

      const ticket = await getMobileHandoffTicket();
      const params = new URLSearchParams();
      params.set('plan', planCode);
      params.set('billingCycle', billingCycle);
      params.set('product', 'bgos');
      if (useIntro) {
        params.set('introOffer', '1');
        if (opts?.introMonths) params.set('introMonths', String(opts.introMonths));
      }
      if (ticket) params.set('ticket', ticket);
      if (user?.email || billingRes.data?.customer?.email) {
        params.set('email', user?.email || billingRes.data?.customer?.email || '');
      }
      if (user?.name || billingRes.data?.customer?.name) {
        params.set('name', user?.name || billingRes.data?.customer?.name || '');
      }
      if (billingRes.data?.customer?.phone) {
        params.set('phone', billingRes.data.customer.phone);
      }
      const checkoutUrl = `${PAYMENT_WEB_URL}/checkout/razorpay?${params.toString()}`;

      await WebBrowser.openBrowserAsync(checkoutUrl, {
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
        controlsColor: colors.brand,
      });

      await billingRes.refresh();
    } catch (err: any) {
      if (region === 'india') {
        try {
          const fallbackParams = new URLSearchParams();
          fallbackParams.set('plan', planCode);
          fallbackParams.set('billingCycle', billingCycle);
          fallbackParams.set('product', 'bgos');
          if (useIntro) {
            fallbackParams.set('introOffer', '1');
            if (opts?.introMonths) fallbackParams.set('introMonths', String(opts.introMonths));
          }
          if (user?.email) fallbackParams.set('email', user.email);
          await Linking.openURL(`${PAYMENT_WEB_URL}/checkout/razorpay?${fallbackParams.toString()}`);
          return;
        } catch {
          // fall through to alert
        }
      }
      Alert.alert(
        'Checkout Notice',
        err?.message || 'Could not launch payment screen. Please check your internet connection.',
      );
    } finally {
      setActivatingPlan(null);
    }
  }

  return (
    <Screen
      title="My Plan & Billing"
      subtitle="Manage your BGOS subscription, 7-day trial, and business limits."
      showBack
      onBack={() => router.back()}
      onRefresh={billingRes.refresh}
    >
      {/* 1. Current Plan Status Card */}
      <Card style={{ padding: 18, gap: 12, backgroundColor: colors.surface }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Text style={{ fontSize: 11, fontWeight: '800', color: colors.muted, letterSpacing: 0.6 }}>
              CURRENT SUBSCRIPTION
            </Text>
            <Text style={{ fontSize: 20, fontWeight: '900', color: colors.ink, marginTop: 2 }}>
              {(sub?.plan || 'Starter').toUpperCase()} PLAN
            </Text>
          </View>
          <Badge
            label={
              isTrial
                ? `Trial · ${trialDaysLeft}d left`
                : isPaid
                  ? 'Active'
                  : trialExpired
                    ? 'Trial Expired'
                    : 'Payment Required'
            }
            success={isPaid}
            accent={isTrial}
            danger={trialExpired && !isPaid}
          />
        </View>

        {isTrial ? (
          <View
            style={{
              backgroundColor: '#FEF3C7',
              borderColor: '#FDE68A',
              borderWidth: 1,
              borderRadius: 12,
              padding: 12,
              gap: 4,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <MaterialIcons name="timer" size={18} color="#D97706" />
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#92400E' }}>
                7-Day Free Trial Active ({trialDaysLeft} day{trialDaysLeft === 1 ? '' : 's'} remaining)
              </Text>
            </View>
            <Text style={{ fontSize: 11.5, color: '#B45309', lineHeight: 16 }}>
              Enjoy full unrestricted access during your 7-day trial. Activate a paid plan anytime to continue uninterrupted.
            </Text>
          </View>
        ) : null}

        {trialExpired && !isPaid ? (
          <View
            style={{
              backgroundColor: '#FEE2E2',
              borderColor: '#FECACA',
              borderWidth: 1,
              borderRadius: 12,
              padding: 12,
              gap: 4,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <MaterialIcons name="lock" size={18} color="#B91C1C" />
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#991B1B' }}>
                7-Day Free Trial Expired — Payment Required
              </Text>
            </View>
            <Text style={{ fontSize: 11.5, color: '#991B1B', lineHeight: 16 }}>
              Your 7-day trial has ended. Choose a plan below to unlock all BGOS features.
            </Text>
          </View>
        ) : null}

        {/* Usage meters */}
        <View style={{ flexDirection: 'row', gap: 10, paddingTop: 4 }}>
          <View style={{ flex: 1, backgroundColor: colors.background, padding: 10, borderRadius: 10 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.muted }}>CONTACTS</Text>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink, marginTop: 2 }}>
              {billingRes.data?.usage?.contacts || 0}
            </Text>
          </View>
          <View style={{ flex: 1, backgroundColor: colors.background, padding: 10, borderRadius: 10 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.muted }}>ACTIVE FORMS</Text>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink, marginTop: 2 }}>
              {billingRes.data?.usage?.forms || 0}
            </Text>
          </View>
        </View>

        {isPaid && sub?.autoPayEnabled ? (
          <View style={{ paddingTop: 4 }}>
            <Action
              label={cancellingAutoPay ? 'Turning Off Auto-Pay…' : 'Cancel Auto-Pay Renewal'}
              secondary
              icon="cancel"
              disabled={cancellingAutoPay}
              onPress={() => void handleCancelAutoPay()}
            />
          </View>
        ) : null}
      </Card>

      {/* 2. Plans Section (currency & pricing automatically matched to installation region) */}
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 14, fontWeight: '800', color: colors.ink, letterSpacing: -0.2 }}>
            Upgrade or Activate Your Plan
          </Text>
        </View>

        <View
          style={{
            flexDirection: 'row',
            backgroundColor: '#E2E8F0',
            borderRadius: 10,
            padding: 3,
          }}
        >
          {(['monthly', 'yearly'] as const).map((cycle) => {
            const active = billingCycle === cycle;
            return (
              <Pressable
                key={cycle}
                onPress={() => setBillingCycle(cycle)}
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  borderRadius: 8,
                  backgroundColor: active ? '#FFFFFF' : 'transparent',
                  alignItems: 'center',
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: active ? '800' : '600',
                    color: active ? colors.ink : colors.muted,
                  }}
                >
                  {cycle === 'monthly' ? 'Monthly Auto-Pay' : 'Yearly (2 Mo Free)'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {billingRes.data?.launchOffer?.isActiveNow && !isPaid ? (
          <View
            style={{
              backgroundColor: '#FFFBEB',
              borderColor: '#FDE68A',
              borderWidth: 1,
              borderRadius: 14,
              padding: 14,
              gap: 6,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ backgroundColor: '#D97706', paddingHorizontal: 8, paddingVertical: 2.5, borderRadius: 999 }}>
                <Text style={{ fontSize: 9.5, fontWeight: '900', color: '#FFFFFF' }}>
                  {billingRes.data.launchOffer.badgeText}
                </Text>
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#94A3B8', textDecorationLine: 'line-through' }}>
                {region === 'india'
                  ? `Reg. ₹${billingRes.data.launchOffer.regularPriceInr}/mo`
                  : `Reg. $${billingRes.data.launchOffer.regularPriceUsd}/mo`}
              </Text>
            </View>
            <Text style={{ fontSize: 15, fontWeight: '900', color: '#92400E' }}>
              {region === 'india'
                ? billingRes.data.launchOffer.headline
                : (billingRes.data.launchOffer as any).usdHeadline ||
                  `${billingRes.data.launchOffer.trialDays} Days Free + $${billingRes.data.launchOffer.ongoingPriceUsd}/mo Launch Price`}
            </Text>
            <Text style={{ fontSize: 11.5, color: '#B45309', fontWeight: '600' }}>
              {region === 'india'
                ? billingRes.data.launchOffer.subheadline
                : (billingRes.data.launchOffer as any).usdSubheadline ||
                  `Regular $${billingRes.data.launchOffer.regularPriceUsd}/mo · Lock in $${billingRes.data.launchOffer.ongoingPriceUsd}/mo after trial`}
            </Text>
          </View>
        ) : null}

        {BGOS_DEFAULT_PLANS.map((plan) => {
          const apiPlan = billingRes.data?.plans?.find((p) => p.code === plan.code);
          const isCurrentPaid = isPaid && (ent?.plan || sub?.plan)?.toLowerCase() === plan.code;
          const isBusy = activatingPlan === plan.code;
          const baseInr = apiPlan?.priceInr ?? plan.priceInr;
          const regularInr = apiPlan?.regularPriceInr ?? plan.priceInr;
          const baseUsd = apiPlan?.priceUsd ?? plan.priceUsd;
          const regularUsd = apiPlan?.regularPriceUsd ?? plan.priceUsd;
          const amountInr = billingCycle === 'yearly' ? baseInr * 10 : baseInr;
          const regularAmountInr = billingCycle === 'yearly' ? regularInr * 10 : regularInr;
          const amountUsd = billingCycle === 'yearly' ? baseUsd * 10 : baseUsd;
          const regularAmountUsd = billingCycle === 'yearly' ? regularUsd * 10 : regularUsd;
          const hasIntroOffer =
            region === 'india' &&
            billingCycle === 'monthly' &&
            Boolean(apiPlan?.introOffer) &&
            !isCurrentPaid;
          const showAnchor =
            region === 'india' ? regularAmountInr > amountInr : regularAmountUsd > amountUsd;
          const priceDisplay = hasIntroOffer && apiPlan?.introOffer
            ? `₹${apiPlan.introOffer.priceInr.toLocaleString('en-IN')}`
            : region === 'india'
              ? `₹${amountInr.toLocaleString('en-IN')}`
              : `$${amountUsd}`;
          const regularDisplay =
            region === 'india'
              ? `₹${regularAmountInr.toLocaleString('en-IN')}`
              : `$${regularAmountUsd}`;
          const cycleShort = billingCycle === 'yearly' ? 'yr' : 'mo';
          const cycleLong = billingCycle === 'yearly' ? 'year' : 'month';
          const gatewayReady =
            region === 'india'
              ? billingRes.data?.gateways?.razorpay !== false
              : billingRes.data?.gateways?.creem !== false;

          return (
            <Card
              key={plan.code}
              style={{
                padding: 16,
                gap: 12,
                borderColor: plan.highlight || hasIntroOffer ? colors.brand : colors.line,
                borderWidth: plan.highlight || hasIntroOffer ? 2 : 1,
                backgroundColor: plan.highlight || hasIntroOffer ? '#F8FAFC' : colors.surface,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 18, fontWeight: '900', color: colors.ink }}>
                    {plan.name}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.brand, fontWeight: '700', marginTop: 2 }}>
                    {hasIntroOffer && apiPlan?.introOffer ? apiPlan.introOffer.label : plan.badge}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  {showAnchor ? (
                    <Text
                      style={{
                        fontSize: 12,
                        color: colors.muted,
                        fontWeight: '700',
                        textDecorationLine: 'line-through',
                      }}
                    >
                      {regularDisplay}/{cycleShort}
                    </Text>
                  ) : null}
                  <Text style={{ fontSize: 24, fontWeight: '900', color: hasIntroOffer ? colors.brand : colors.ink }}>
                    {priceDisplay}
                  </Text>
                  <Text style={{ fontSize: 10, color: colors.muted, fontWeight: '600' }}>
                    {hasIntroOffer && apiPlan?.introOffer
                      ? `for ${apiPlan.introOffer.months} mo · then ₹${amountInr}/mo`
                      : region === 'india'
                        ? `per ${cycleLong} · auto-pay`
                        : `USD / ${cycleLong}`}
                  </Text>
                </View>
              </View>

              {/* Feature Checklist */}
              <View style={{ gap: 6, paddingVertical: 4 }}>
                {plan.features.map((feature) => (
                  <View key={feature} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <MaterialIcons name="check-circle" size={16} color={colors.success} />
                    <Text style={{ fontSize: 12.5, color: colors.ink, flex: 1 }}>{feature}</Text>
                  </View>
                ))}
              </View>

              <Action
                label={
                  isBusy
                    ? 'Opening Secure Checkout…'
                    : isCurrentPaid
                      ? 'Current Active Plan'
                      : !gatewayReady
                        ? 'Checkout Unavailable'
                        : hasIntroOffer && apiPlan?.introOffer
                          ? `Claim Intro Offer — ${priceDisplay} (${apiPlan.introOffer.months} Mo)`
                          : `Subscribe ${priceDisplay}/${cycleShort}`
                }
                disabled={isBusy || isCurrentPaid || !gatewayReady}
                icon={plan.highlight || hasIntroOffer ? 'flash-on' : 'check'}
                onPress={() =>
                  handleActivatePlan(
                    plan.code,
                    hasIntroOffer && apiPlan?.introOffer
                      ? { introOffer: true, introMonths: apiPlan.introOffer.months }
                      : undefined,
                  )
                }
              />
            </Card>
          );
        })}
      </View>

      <Card style={{ padding: 16, marginTop: 4 }}>
        <WorkspaceSwitcherSection
          title="MANAGE OTHER BUSINESS WORKSPACES"
          navigateHomeOnSwitch={false}
          onSwitched={() => {
            void billingRes.refresh();
          }}
        />
      </Card>
    </Screen>
  );
}
