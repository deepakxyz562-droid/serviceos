import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import { Brand, colors } from '../ui';
import { useResource } from '../../hooks/use-resource';
import { apiRequest } from '../../lib/api';
import { getMobileHandoffTicket } from '../../lib/handoff';
import { useAuthStore } from '../../stores/auth-store';
import { PAYMENT_WEB_URL, WEB_URL } from '../../lib/constants';
import { detectDeviceCountryAndTimezone } from '../../lib/country-codes';
import { loadJson, removeItem, saveJson } from '../../lib/device-storage';
import { WorkspaceSwitcherSection } from '../navigation/workspace-switcher-section';

interface BillingResponse {
  subscription?: {
    plan?: string;
    status?: string;
    trialEndsAt?: string | null;
    currentPeriodEnd?: string | null;
  };
  entitlement?: {
    entitled: boolean;
    isTrial: boolean;
    isPaid: boolean;
    trialExpired: boolean;
    trialDaysLeft: number;
    status: string;
    plan: string;
  };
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
  };
  plans?: Array<{
    code: string;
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
  }>;
}

const PLANS = [
  {
    code: 'starter',
    name: 'Starter Plan',
    priceInr: 499,
    priceUsd: 16,
    badge: 'Solo Business',
    highlight: false,
    features: [
      'Unlimited intake & booking forms',
      'AI chatbot & shared customer inbox',
      'Appointment calendar & booking',
      'Up to 1,000 active contacts',
    ],
  },
  {
    code: 'growth',
    name: 'Growth Plan',
    priceInr: 1499,
    priceUsd: 29,
    badge: '⭐ Most Popular',
    highlight: true,
    features: [
      'Everything in Starter',
      'Google SEO Maps rank boost & local audit',
      '1-Tap WhatsApp Business reviews & chat',
      'Printable Countertop QR Standees',
      'AI Marketing Studio & Autopilot',
      'Up to 10,000 active contacts',
    ],
  },
  {
    code: 'business',
    name: 'Business Plan',
    priceInr: 3999,
    priceUsd: 79,
    badge: 'Multi-Location',
    highlight: false,
    features: [
      'Everything in Growth',
      'WhatsApp Repeat Campaigns & 60d comeback blasts',
      '5×5 Live Geo-Grid rank tracker',
      'Multi-team staff permissions & routing',
      'Executive 4-tier growth analytics & 100,000 contacts',
    ],
  },
];

interface PaywallGateProps {
  children: React.ReactNode;
}

interface CachedBillingSnapshot extends BillingResponse {
  cachedAt: number;
}

const BILLING_CACHE_PREFIX = 'bgos_entitlement_v1_';
const BILLING_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const inMemoryBillingCache = new Map<string, CachedBillingSnapshot>();

function getBillingCacheKey(tenantId?: string): string | null {
  if (!tenantId) return null;
  return `${BILLING_CACHE_PREFIX}${tenantId.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
}

function isBillingSnapshotEntitled(data?: BillingResponse | null): boolean {
  if (!data) return false;
  const sub = data.subscription;
  const ent = data.entitlement;
  if (ent) {
    if (!ent.entitled) return false;
    if (ent.isTrial && sub?.trialEndsAt) {
      const endsMs = new Date(sub.trialEndsAt).getTime();
      if (Number.isFinite(endsMs) && endsMs <= Date.now()) return false;
    }
    return true;
  }
  const status = String(sub?.status || '').toLowerCase();
  const plan = String(sub?.plan || '').toLowerCase();
  const isActivePaid = status === 'active' && plan !== 'free';
  const trialEndsMs = sub?.trialEndsAt ? new Date(sub.trialEndsAt).getTime() : 0;
  const isValidTrial = status === 'trial' && Number.isFinite(trialEndsMs) && trialEndsMs > Date.now();
  return isActivePaid || isValidTrial;
}

function isCachedBillingFresh(snap?: CachedBillingSnapshot | null): snap is CachedBillingSnapshot {
  if (!snap || typeof snap.cachedAt !== 'number') return false;
  if (Date.now() - snap.cachedAt > BILLING_CACHE_MAX_AGE_MS) return false;
  return isBillingSnapshotEntitled(snap);
}

export function PaywallGate({ children }: PaywallGateProps) {
  const billingRes = useResource<BillingResponse>('/api/bgos/billing', 0, true, 15000);
  const workspaceRes = useResource<{ name?: string }>('/api/bgos/workspace', 0, true, 15000);
  const [activatingPlan, setActivatingPlan] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [region, setRegion] = useState<'india' | 'international'>(() => {
    try {
      return detectDeviceCountryAndTimezone().country.code === 'IN' ? 'india' : 'international';
    } catch {
      return 'india';
    }
  });
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const cacheKey = getBillingCacheKey(user?.tenantId);
  const [cachedBilling, setCachedBilling] = useState<CachedBillingSnapshot | null>(() => {
    if (!cacheKey) return null;
    const hit = inMemoryBillingCache.get(cacheKey);
    return isCachedBillingFresh(hit) ? hit : null;
  });
  const [cacheHydrated, setCacheHydrated] = useState<boolean>(() => !cacheKey || Boolean(cachedBilling));

  useEffect(() => {
    if (!cacheKey) {
      setCachedBilling(null);
      setCacheHydrated(true);
      return;
    }
    const memHit = inMemoryBillingCache.get(cacheKey);
    if (isCachedBillingFresh(memHit)) {
      setCachedBilling(memHit);
      setCacheHydrated(true);
      return;
    }
    let cancelled = false;
    setCacheHydrated(false);
    void loadJson<CachedBillingSnapshot>(cacheKey).then((stored) => {
      if (cancelled) return;
      if (isCachedBillingFresh(stored)) {
        inMemoryBillingCache.set(cacheKey, stored);
        setCachedBilling(stored);
      } else {
        setCachedBilling(null);
      }
      setCacheHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, [cacheKey]);

  useEffect(() => {
    if (!cacheKey || !billingRes.data) return;
    if (isBillingSnapshotEntitled(billingRes.data)) {
      const snap: CachedBillingSnapshot = {
        subscription: billingRes.data.subscription,
        entitlement: billingRes.data.entitlement,
        defaultRegion: billingRes.data.defaultRegion,
        gateways: billingRes.data.gateways,
        cachedAt: Date.now(),
      };
      inMemoryBillingCache.set(cacheKey, snap);
      setCachedBilling(snap);
      void saveJson(cacheKey, snap);
    } else {
      inMemoryBillingCache.delete(cacheKey);
      setCachedBilling(null);
      void removeItem(cacheKey);
    }
  }, [cacheKey, billingRes.data]);

  const effectiveBilling =
    billingRes.data ??
    (billingRes.loading && isCachedBillingFresh(cachedBilling) ? cachedBilling : null);

  useEffect(() => {
    if (effectiveBilling?.defaultRegion) {
      setRegion(effectiveBilling.defaultRegion);
    }
  }, [effectiveBilling?.defaultRegion]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void billingRes.refresh();
      }
    });
    return () => sub.remove();
  }, [billingRes.refresh]);

  const sub = effectiveBilling?.subscription;
  const ent = effectiveBilling?.entitlement;

  // Allow instant render from local SecureStore entitlement snapshot while background check runs
  if (!effectiveBilling) {
    if (!cacheHydrated && !billingRes.error) {
      return <View style={{ flex: 1, backgroundColor: '#F7FAF8' }} />;
    }
    if (billingRes.loading) {
      return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7FAF8', gap: 10 }}>
          <ActivityIndicator size="large" color={colors.brand} />
          <Text style={{ fontSize: 13, fontWeight: '600', color: '#64748B' }}>Loading workspace...</Text>
        </View>
      );
    }
  }

  // Never show "Complete Payment to Continue" when billing could not be fetched/verified
  if (!effectiveBilling) {
    return (
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <Brand large />
            <View style={styles.badgeRow}>
              <View style={styles.errorBadge}>
                <MaterialIcons name="wifi-off" size={14} color="#92400E" />
                <Text style={styles.errorBadgeText}>Subscription Check Failed</Text>
              </View>
            </View>
            <Text style={styles.title}>Could not verify subscription</Text>
            <Text style={styles.subtitle}>
              {billingRes.error || 'Unable to verify your subscription status right now. Please try again.'}
            </Text>
            {user?.email ? (
              <Text style={styles.accountBadge}>Signed in as: {user.email}</Text>
            ) : null}
          </View>

          <View style={styles.errorActions}>
            <Pressable
              style={[styles.payButton, styles.payButtonHighlight]}
              onPress={() => void billingRes.refresh()}
            >
              <View style={styles.buttonInner}>
                <MaterialIcons name="refresh" size={18} color="#FFFFFF" />
                <Text style={styles.payButtonText}>Retry Verification</Text>
              </View>
            </Pressable>

            <View style={styles.switcherCard}>
              <WorkspaceSwitcherSection
                title="SWITCH BUSINESS WORKSPACE"
                showAddBusiness={false}
                navigateHomeOnSwitch={false}
                onSwitched={() => {
                  void billingRes.refresh();
                  void workspaceRes.refresh();
                }}
              />
            </View>

            <Pressable
              style={styles.signOutButton}
              onPress={() => void logout()}
            >
              <Text style={styles.signOutText}>Sign Out / Switch Account</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    );
  }

  // Strictly obey backend entitlement when present
  if (ent) {
    if (ent.entitled) {
      return <>{children}</>;
    }
  } else {
    // Fallback strict check: active non-free subscription OR active trial with valid future trialEndsAt
    const status = String(sub?.status || '').toLowerCase();
    const plan = String(sub?.plan || '').toLowerCase();
    const isActivePaid = status === 'active' && plan !== 'free';
    const trialEndsMs = sub?.trialEndsAt ? new Date(sub.trialEndsAt).getTime() : 0;
    const isValidTrial = status === 'trial' && Number.isFinite(trialEndsMs) && trialEndsMs > Date.now();
    if (isActivePaid || isValidTrial) {
      return <>{children}</>;
    }
  }

  async function handleCheckout(
    planCode: string,
    opts?: { introOffer?: boolean; introMonths?: number },
  ) {
    setActivatingPlan(planCode);
    const useIntro = Boolean(opts?.introOffer);
    try {
      if (region === 'international') {
        const res = await apiRequest<{ url?: string; error?: string }>('/api/bgos/billing', {
          method: 'POST',
          body: { plan: planCode, billingCycle, ...(useIntro ? { introOffer: true } : {}) },
        });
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
          // fall through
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
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Brand & Badge */}
        <View style={styles.header}>
          <Brand large />
          <View style={styles.badgeRow}>
            <View style={styles.expiredBadge}>
              <MaterialIcons name="lock" size={14} color="#BA3547" />
              <Text style={styles.expiredBadgeText}>
                {workspaceRes.data?.name
                  ? `7-Day Free Trial Ended · ${workspaceRes.data.name}`
                  : '7-Day Free Trial Ended'}
              </Text>
            </View>
          </View>
          <Text style={styles.title}>Complete Payment to Continue</Text>
          <Text style={styles.subtitle}>
            This business workspace requires an active plan. Subscribe below or switch to another active business workspace.
          </Text>
          {user?.email ? (
            <Text style={styles.accountBadge}>Signed in as: {user.email}</Text>
          ) : null}
        </View>

        {/* Switch to another Business Workspace or Add Business without signing out */}
        <View style={styles.switcherCard}>
          <WorkspaceSwitcherSection
            title="SWITCH TO ANOTHER BUSINESS WORKSPACE"
            showAddBusiness={true}
            navigateHomeOnSwitch={true}
            onSwitched={() => {
              void billingRes.refresh();
              void workspaceRes.refresh();
            }}
          />
        </View>

        {/* Billing Cycle Toggle */}
        <View style={{ flexDirection: 'row', backgroundColor: '#F1F5F9', borderRadius: 12, padding: 4, gap: 4 }}>
          {(['monthly', 'yearly'] as const).map((cycle) => {
            const active = billingCycle === cycle;
            return (
              <Pressable
                key={cycle}
                onPress={() => setBillingCycle(cycle)}
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  borderRadius: 9,
                  alignItems: 'center',
                  backgroundColor: active ? '#FFFFFF' : 'transparent',
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: active ? '#0F172A' : '#64748B' }}>
                  {cycle === 'monthly' ? 'Monthly Billing' : 'Yearly · Save 2 Months'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Pricing Cards */}
        <View style={styles.cardsContainer}>
          {billingRes.data?.launchOffer?.isActiveNow ? (
            <View
              style={{
                backgroundColor: '#FFFBEB',
                borderColor: '#FDE68A',
                borderWidth: 1,
                borderRadius: 14,
                padding: 13,
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: '900', color: '#D97706' }}>
                {billingRes.data.launchOffer.badgeText}
                {region === 'india'
                  ? ` · REG. ₹${billingRes.data.launchOffer.regularPriceInr}/MO`
                  : ` · REG. $${billingRes.data.launchOffer.regularPriceUsd}/MO`}
              </Text>
              <Text style={{ fontSize: 14.5, fontWeight: '900', color: '#92400E' }}>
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

          {PLANS.map((plan) => {
            const apiPlan = billingRes.data?.plans?.find((p) => p.code === plan.code);
            const isBusy = activatingPlan === plan.code;
            const baseInr = apiPlan?.priceInr ?? plan.priceInr;
            const regularInr = apiPlan?.regularPriceInr ?? plan.priceInr;
            const baseUsd = apiPlan?.priceUsd ?? plan.priceUsd;
            const regularUsd = apiPlan?.regularPriceUsd ?? plan.priceUsd;
            const hasIntroOffer =
              region === 'india' &&
              billingCycle === 'monthly' &&
              Boolean(apiPlan?.introOffer);
            const amount = hasIntroOffer && apiPlan?.introOffer
              ? apiPlan.introOffer.priceInr
              : region === 'india'
                ? billingCycle === 'yearly'
                  ? baseInr * 10
                  : baseInr
                : billingCycle === 'yearly'
                  ? baseUsd * 10
                  : baseUsd;
            const regularAmount =
              region === 'india'
                ? billingCycle === 'yearly'
                  ? regularInr * 10
                  : regularInr
                : billingCycle === 'yearly'
                  ? regularUsd * 10
                  : regularUsd;
            const showAnchor =
              region === 'india'
                ? regularAmount > (billingCycle === 'yearly' ? baseInr * 10 : baseInr)
                : regularAmount > amount;
            const priceText =
              region === 'india' ? `₹${amount.toLocaleString('en-IN')}` : `$${amount}`;
            const regularText =
              region === 'india' ? `₹${regularAmount.toLocaleString('en-IN')}` : `$${regularAmount}`;
            const gatewayReady =
              region === 'india'
                ? billingRes.data?.gateways?.razorpay !== false
                : billingRes.data?.gateways?.creem !== false;

            return (
              <View
                key={plan.code}
                style={[
                  styles.planCard,
                  (plan.highlight || hasIntroOffer) && styles.planCardHighlight,
                ]}
              >
                {plan.highlight && (
                  <View style={styles.highlightBanner}>
                    <Text style={styles.highlightBannerText}>RECOMMENDED FOR GROWTH</Text>
                  </View>
                )}

                <View style={styles.planHeader}>
                  <View>
                    <Text style={styles.planName}>{plan.name}</Text>
                    <Text style={styles.planBadge}>
                      {hasIntroOffer && apiPlan?.introOffer ? apiPlan.introOffer.label : plan.badge}
                    </Text>
                  </View>
                  <View style={styles.priceContainer}>
                    {showAnchor ? (
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: '700',
                          color: '#94A3B8',
                          textDecorationLine: 'line-through',
                        }}
                      >
                        {regularText}/{billingCycle === 'yearly' ? 'yr' : 'mo'}
                      </Text>
                    ) : null}
                    <Text style={styles.priceText}>{priceText}</Text>
                    <Text style={styles.periodText}>
                      {hasIntroOffer && apiPlan?.introOffer
                        ? `for ${apiPlan.introOffer.months} mo · then ₹${baseInr}/mo`
                        : billingCycle === 'yearly'
                          ? region === 'india'
                            ? '/ year'
                            : 'USD / year'
                          : region === 'india'
                            ? '/ month'
                            : 'USD / month'}
                    </Text>
                  </View>
                </View>

                {/* Features */}
                <View style={styles.featuresList}>
                  {plan.features.map((feat) => (
                    <View key={feat} style={styles.featureItem}>
                      <MaterialIcons name="check-circle" size={16} color={colors.brand} />
                      <Text style={styles.featureText}>{feat}</Text>
                    </View>
                  ))}
                </View>

                <Pressable
                  style={[
                    styles.payButton,
                    (plan.highlight || hasIntroOffer) && styles.payButtonHighlight,
                    (isBusy || !gatewayReady) && styles.payButtonDisabled,
                  ]}
                  disabled={isBusy || !gatewayReady}
                  onPress={() =>
                    void handleCheckout(
                      plan.code,
                      hasIntroOffer && apiPlan?.introOffer
                        ? { introOffer: true, introMonths: apiPlan.introOffer.months }
                        : undefined,
                    )
                  }
                >
                  {isBusy ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <View style={styles.buttonInner}>
                      <MaterialIcons name="payment" size={18} color="#FFFFFF" />
                      <Text style={styles.payButtonText}>
                        {!gatewayReady
                          ? 'Checkout Unavailable'
                          : hasIntroOffer && apiPlan?.introOffer
                            ? `Claim Intro Offer — ${priceText} (${apiPlan.introOffer.months} Mo)`
                            : `Subscribe for ${priceText}/${billingCycle === 'yearly' ? 'yr' : 'mo'}`}
                      </Text>
                    </View>
                  )}
                </Pressable>
              </View>
            );
          })}
        </View>

        {/* Security & Actions Footer */}
        <View style={styles.footer}>
          <Pressable
            style={styles.refreshButton}
            onPress={() => void billingRes.refresh()}
          >
            <Text style={styles.refreshText}>Already paid? Refresh subscription status</Text>
          </Pressable>
          <View style={styles.trustBadge}>
            <MaterialIcons name="security" size={16} color={colors.muted} />
            <Text style={styles.trustText}>
              {region === 'india'
                ? 'Secured 256-bit encrypted checkout · UPI, QR, Netbanking & Cards'
                : 'Secured 256-bit encrypted checkout · Global Cards, Apple Pay & Google Pay'}
            </Text>
          </View>
          <Pressable
            style={styles.signOutButton}
            onPress={() => void logout()}
          >
            <Text style={styles.signOutText}>Sign Out / Switch Account</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
    paddingBottom: 48,
  },
  header: {
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
  },
  switcherCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginTop: 18,
    width: '100%',
  },
  refreshButton: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  refreshText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#047857',
  },
  badgeRow: {
    marginTop: 8,
  },
  expiredBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEE2E2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  expiredBadgeText: {
    color: '#991B1B',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  errorBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  errorBadgeText: {
    color: '#92400E',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  accountBadge: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    overflow: 'hidden',
  },
  errorActions: {
    alignItems: 'center',
    gap: 14,
    marginTop: 12,
  },
  title: {
    fontSize: 22,
    fontWeight: '900',
    color: '#0F172A',
    textAlign: 'center',
    marginTop: 4,
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: '#475569',
    textAlign: 'center',
    maxWidth: 320,
  },
  cardsContainer: {
    gap: 16,
  },
  planCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    padding: 18,
    gap: 14,
    shadowColor: '#000000',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 8,
    elevation: 2,
  },
  planCardHighlight: {
    borderColor: '#009F50',
    borderWidth: 2,
    backgroundColor: '#FAFDFB',
  },
  highlightBanner: {
    alignSelf: 'flex-start',
    backgroundColor: '#009F50',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    marginBottom: -4,
  },
  highlightBannerText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  planHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  planName: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0F172A',
  },
  planBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#009F50',
    marginTop: 2,
  },
  priceContainer: {
    alignItems: 'flex-end',
  },
  priceText: {
    fontSize: 22,
    fontWeight: '900',
    color: '#0F172A',
  },
  periodText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#64748B',
  },
  featuresList: {
    gap: 8,
    paddingVertical: 4,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  featureText: {
    fontSize: 12.5,
    color: '#334155',
    flex: 1,
    lineHeight: 17,
  },
  payButton: {
    backgroundColor: '#0F172A',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  payButtonHighlight: {
    backgroundColor: '#009F50',
  },
  payButtonDisabled: {
    opacity: 0.6,
  },
  buttonInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  payButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  footer: {
    alignItems: 'center',
    gap: 16,
    marginTop: 28,
  },
  trustBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  trustText: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '600',
  },
  signOutButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  signOutText: {
    fontSize: 13,
    color: '#BA3547',
    fontWeight: '700',
  },
});
