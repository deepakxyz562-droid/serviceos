import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen, ErrorNotice, Loading, colors } from '../src/components/ui';
import { useResource } from '../src/hooks/use-resource';
import { apiRequest } from '../src/lib/api';
import { connectSocialPlatform, type SocialConnectPlatform } from '../src/lib/social-connect';
import { withProtectedRoute } from '../src/components/navigation/protected-route';

interface Account {
  id: string;
  platform: string;
  accountName: string;
  isActive: boolean;
  tokenExpiry?: string;
  scopes?: string;
}

interface WhatsAppConfig {
  isConfigured: boolean;
  mode: string;
  activationStatus?: 'active' | 'pending' | 'none';
  pendingActivation?: boolean;
  needsTokenFinalization?: boolean;
  phoneNumberId: string;
  source?: 'platform' | 'tenant-own' | 'tenant' | 'custom' | 'env' | 'none' | string;
  displayPhoneNumber?: string | null;
  verifiedName?: string | null;
  nameStatus?: string | null;
  messagingLimitTier?: string | null;
  qualityRating?: string | null;
  phoneStatus?: string | null;
  accountReviewStatus?: string | null;
  coexistenceMode?: boolean;
  waMeUrl?: string | null;
  qrCodeDataUrl?: string | null;
  googleMapsWhatsappUrl?: string | null;
  googleMapsWhatsappSynced?: boolean;
  googleMapsWhatsappWarnings?: string[];
  chatLinkOnlyPhone?: string | null;
  webhookSubscribed?: boolean | null;
  webhookError?: string | null;
  lastOutboundError?: string | null;
}

function formatMetaTierLabel(tier?: string | null): string {
  if (!tier) return 'Starter Tier (250 outbound/day · Unlimited AI replies)';
  if (tier.includes('UNLIMITED')) return 'Verified Unlimited Tier';
  if (tier.includes('100K')) return 'Verified 100K/day Tier';
  if (tier.includes('10K')) return 'Verified 10K/day Tier';
  if (tier.includes('1K')) return 'Verified 1K/day Tier';
  if (tier.includes('250')) return 'Live Starter Tier (250/day · Unlimited AI replies)';
  return tier;
}

interface ChannelDef {
  key: string;
  name: string;
  badge: string;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
  iconColor: string;
  iconBg: string;
  desc: string;
  oauthPath: string;
  comingSoon?: boolean;
}

const SUPPORTED_CHANNELS: ChannelDef[] = [
  {
    key: 'googlebusiness',
    name: 'Google Business Profile',
    badge: 'Local 3-Pack & Reviews',
    icon: 'storefront',
    iconColor: '#1A73E8',
    iconBg: '#E8F0FE',
    desc: 'Sync 5-star Google reviews, AI auto-replies, and scheduled photo publishing directly to Google Maps.',
    oauthPath: '/api/oauth/googlebusiness',
  },
  {
    key: 'whatsapp',
    name: 'WhatsApp Agent',
    badge: 'AI Auto-Replies & Booking',
    icon: 'chat',
    iconColor: '#16A34A',
    iconBg: '#DCFCE7',
    desc: 'Enable your AI Agent to respond to WhatsApp messages, share booking links, and answer FAQs 24/7.',
    oauthPath: '/api/whatsapp/manual-config',
  },
  {
    key: 'facebook',
    name: 'Facebook Pages',
    badge: 'Official Page & Feed',
    icon: 'facebook',
    iconColor: '#1877F2',
    iconBg: '#EBF5FF',
    desc: 'Publish branded promotional posters, announcements, and local community updates.',
    oauthPath: '/api/oauth/facebook',
  },
  {
    key: 'instagram',
    name: 'Instagram Business',
    badge: 'Feed, Visuals & Reels',
    icon: 'camera-alt',
    iconColor: '#E1306C',
    iconBg: '#FDF2F8',
    desc: 'Share creative commercial posters, visual showcases, and engaging stories to followers.',
    oauthPath: '/api/oauth/instagram',
  },
  {
    key: 'threads',
    name: 'Meta Threads',
    badge: 'Conversations & Updates',
    icon: 'alternate-email',
    iconColor: '#0F172A',
    iconBg: '#F1F5F9',
    desc: 'Engage local customers and followers with text-first updates and community discussions.',
    oauthPath: '/api/oauth/threads',
  },
  {
    key: 'linkedin',
    name: 'LinkedIn Company & Profile',
    badge: 'B2B & Professional Network',
    icon: 'business',
    iconColor: '#0A66C2',
    iconBg: '#E8F4F9',
    desc: 'Build business credibility, announce corporate events, and connect with commercial clients.',
    oauthPath: '/api/oauth/linkedin',
  },
  {
    key: 'pinterest',
    name: 'Pinterest Boards',
    badge: 'Visual Pins · Coming Soon',
    icon: 'push-pin',
    iconColor: '#E60023',
    iconBg: '#FEE2E2',
    desc: 'Publish high-resolution photo pins to relevant boards for long-term organic search discovery.',
    oauthPath: '/api/oauth/pinterest',
    comingSoon: true,
  },
];

function IntegrationsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const routeParams = useLocalSearchParams<{ whatsapp?: string }>();
  const accountsRes = useResource<{ data: Account[] }>('/api/social/accounts?includeInactive=true');
  const waConfig = useResource<WhatsAppConfig>('/api/whatsapp/config', 0, true, 0);
  const billingRes = useResource<{
    subscription?: { plan?: string; status?: string };
    entitlement?: { plan?: string; entitled?: boolean; isPaid?: boolean };
  }>('/api/bgos/billing', 0, true, 30000);

  const currentPlan = (billingRes.data?.subscription?.plan || billingRes.data?.entitlement?.plan || '').toLowerCase();
  const isBusinessUser = currentPlan.includes('business') || currentPlan.includes('enterprise');

  const supportedChannels = React.useMemo(() => {
    return SUPPORTED_CHANNELS.filter((ch) => ch.key !== 'whatsapp' || isBusinessUser);
  }, [isBusinessUser]);

  const connectableChannels = React.useMemo(() => {
    return supportedChannels.filter((ch) => !ch.comingSoon);
  }, [supportedChannels]);

  const [filterTab, setFilterTab] = useState<'all' | 'connected' | 'available'>('all');
  const [manageChannelKey, setManageChannelKey] = useState<string | null>(null);
  const [disconnectingAccount, setDisconnectingAccount] = useState<Account | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waQrModalOpen, setWaQrModalOpen] = useState(false);
  const [showManualWaFields, setShowManualWaFields] = useState(false);
  const [waPhoneNumber, setWaPhoneNumber] = useState('');
  const [waPhoneNumberId, setWaPhoneNumberId] = useState('');
  const [waWabaId, setWaWabaId] = useState('');
  const [waAccessToken, setWaAccessToken] = useState('');
  const [waTesting, setWaTesting] = useState(false);
  const [waSaving, setWaSaving] = useState(false);
  const [waTestResult, setWaTestResult] = useState<string | null>(null);
  const [syncingGbpWa, setSyncingGbpWa] = useState(false);
  const [waConnecting, setWaConnecting] = useState(false);
  const [waCheckingActivation, setWaCheckingActivation] = useState(false);
  const [waOptimisticPending, setWaOptimisticPending] = useState(false);
  const [editingWaChatPhone, setEditingWaChatPhone] = useState(false);
  const [waChatPhoneDraft, setWaChatPhoneDraft] = useState('');
  const [savingWaChatPhone, setSavingWaChatPhone] = useState(false);
  const waAwaitingSafariReturnRef = React.useRef(false);
  const waWentBackgroundRef = React.useRef(false);
  const handledWaRouteParamRef = React.useRef<string | null>(null);

  const refreshWhatsAppConfigNow = async (preserveOptimisticPending = false): Promise<WhatsAppConfig | null> => {
    try {
      const fresh = await apiRequest<WhatsAppConfig>('/api/whatsapp/config?refresh=1');
      if (fresh) {
        waConfig.setData(fresh);
        if (fresh.isConfigured || (!preserveOptimisticPending && fresh.mode === 'not_connected')) {
          setWaOptimisticPending(false);
        }
      }
      return fresh;
    } catch {
      await waConfig.refresh().catch(() => {});
      return null;
    }
  };

  const refreshAll = async () => {
    await Promise.all([accountsRes.refresh(), refreshWhatsAppConfigNow()]).catch(() => {});
  };

  const accounts = accountsRes.data?.data || [];
  const activeAccounts = accounts.filter((a) => a.isActive);
  const waActive = Boolean(
    waConfig.data?.isConfigured &&
    waConfig.data?.source !== 'platform' &&
    waConfig.data?.source !== 'env',
  );
  const waPending = Boolean(
    !waActive &&
    (waOptimisticPending ||
      waConfig.data?.mode === 'pending_activation' ||
      waConfig.data?.pendingActivation ||
      waConfig.data?.activationStatus === 'pending'),
  );
  const waNeedsFinalization = Boolean(waPending && waConfig.data?.needsTokenFinalization);

  const totalConnected = React.useMemo(() => {
    return connectableChannels.filter((ch) => {
      if (ch.key === 'whatsapp') return waActive;
      return activeAccounts.some((a) => a.platform === ch.key);
    }).length;
  }, [connectableChannels, activeAccounts, waActive]);

  const connectionPct = connectableChannels.length > 0
    ? Math.min(100, Math.round((totalConnected / connectableChannels.length) * 100))
    : 0;

  const visibleChannels = React.useMemo(() => {
    return supportedChannels.filter((ch) => {
      const isConnected = ch.key === 'whatsapp'
        ? waActive
        : activeAccounts.some((a) => a.platform === ch.key);
      if (filterTab === 'connected') return isConnected;
      if (filterTab === 'available') return !isConnected && !ch.comingSoon;
      return true;
    });
  }, [supportedChannels, activeAccounts, waActive, filterTab]);

  const managedChannel = supportedChannels.find((c) => c.key === manageChannelKey) || null;
  const managedAccount = managedChannel && managedChannel.key !== 'whatsapp'
    ? activeAccounts.find((a) => a.platform === managedChannel.key) || null
    : null;

  const handleResetPendingWhatsApp = async () => {
    setWaCheckingActivation(true);
    try {
      await apiRequest('/api/whatsapp/config?scope=pending', { method: 'DELETE' });
      setWaOptimisticPending(false);
      setManageChannelKey(null);
      await refreshWhatsAppConfigNow();
    } catch (e: any) {
      Alert.alert('Reset Failed', e?.message || 'Could not reset pending WhatsApp state.');
    } finally {
      setWaCheckingActivation(false);
    }
  };

  const handleDisconnectWhatsApp = () => {
    Alert.alert(
      'Disconnect Business Number?',
      `Your AI Agent will stop replying on ${waConfig.data?.displayPhoneNumber || 'this WhatsApp number'} until you connect again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setWaCheckingActivation(true);
              try {
                await apiRequest('/api/whatsapp/config?scope=all', { method: 'DELETE' });
                setWaOptimisticPending(false);
                setManageChannelKey(null);
                await refreshWhatsAppConfigNow();
              } catch (e: any) {
                Alert.alert('Disconnect Failed', e?.message || 'Could not disconnect WhatsApp number.');
              } finally {
                setWaCheckingActivation(false);
              }
            })();
          },
        },
      ],
    );
  };

  const handleSaveTargetWhatsAppNumber = async () => {
    const trimmed = waChatPhoneDraft.trim();
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 8) {
      Alert.alert('Valid Number Required', 'Enter your WhatsApp Business number with country code, e.g. +91 8210883772.');
      return;
    }
    setSavingWaChatPhone(true);
    try {
      await apiRequest('/api/gbp/growth-actions', {
        method: 'POST',
        body: {
          action: 'update_whatsapp_chat',
          phone: trimmed,
        },
      });
      if (waPending) {
        await apiRequest('/api/whatsapp/config?scope=pending', { method: 'DELETE' }).catch(() => {});
        setWaOptimisticPending(false);
      }
      setEditingWaChatPhone(false);
      await refreshWhatsAppConfigNow();
      Alert.alert(
        'WhatsApp Number Updated',
        `Saved ${trimmed} for Google Maps & BGOS. Now tap Connect WhatsApp to link it with Meta.`,
      );
    } catch (e: any) {
      Alert.alert('Update Failed', e?.message || 'Could not update WhatsApp number.');
    } finally {
      setSavingWaChatPhone(false);
    }
  };

  const handleCheckWhatsAppActivation = async (silent = false) => {
    if (!silent) setWaCheckingActivation(true);
    try {
      const latest = await refreshWhatsAppConfigNow();
      if (!silent) {
        if (latest?.isConfigured) {
          Alert.alert('WhatsApp Activated', 'Your WhatsApp Business account is now active and connected!');
        } else if (latest?.needsTokenFinalization) {
          Alert.alert(
            'Waiting for Meta Confirmation',
            'Your WhatsApp onboarding paused before returning the final confirmation token. Tap Finish Connection to complete setup.',
            [
              { text: 'Keep Waiting', style: 'cancel' },
              {
                text: 'Finish Connection',
                onPress: () => void handleEmbeddedWhatsAppConnect(true),
              },
            ],
          );
        } else {
          Alert.alert(
            'Still Waiting for Activation',
            'Your submission is still being reviewed by Meta (up to 24 hours). This card will switch to Connected automatically.',
          );
        }
      }
    } catch {
      if (!silent) {
        Alert.alert('Status Check', 'Could not reach Meta status check right now. Please try again shortly.');
      }
    } finally {
      if (!silent) setWaCheckingActivation(false);
    }
  };

  React.useEffect(() => {
    if (!waPending || waNeedsFinalization) return;
    const timer = setInterval(() => {
      void handleCheckWhatsAppActivation(true);
    }, 6000);
    return () => clearInterval(timer);
  }, [waPending, waNeedsFinalization]);

  const openWhatsAppSetup = (forceManual = false) => {
    if (waPending && !waNeedsFinalization && !forceManual) {
      void handleCheckWhatsAppActivation(false);
      return;
    }
    setWaTestResult(null);
    setShowManualWaFields(forceManual);
    setWaModalOpen(true);
  };

  const reconcileWhatsAppReturnFromBrowser = async () => {
    setWaConnecting(false);
    if (handledWaRouteParamRef.current) return;
    const fresh = await refreshWhatsAppConfigNow();
    if (handledWaRouteParamRef.current) return;
    if (fresh?.isConfigured) {
      handledWaRouteParamRef.current = 'connected';
      Alert.alert('WhatsApp Connected', 'Your WhatsApp Business account is now active and connected!');
      return;
    }
    if (fresh?.needsTokenFinalization) {
      Alert.alert(
        'Finish Meta Connection',
        'Meta returned before sending your WhatsApp access token. Tap Finish Connection or use Manual API Tokens.',
      );
      return;
    }
    if (fresh?.pendingActivation || fresh?.mode === 'pending_activation') {
      handledWaRouteParamRef.current = 'pending';
      setWaOptimisticPending(true);
      Alert.alert(
        'Submitted — Waiting for Meta',
        'Your WhatsApp Business account has been submitted to Meta for review & activation (up to 24h).',
      );
      return;
    }
    Alert.alert(
      'Connection Not Completed',
      'Meta setup closed before finishing. Tap Connect to try again, or use Manual API Tokens.',
    );
  };

  React.useEffect(() => {
    const waParam = typeof routeParams.whatsapp === 'string' ? routeParams.whatsapp : '';
    if (!waParam || handledWaRouteParamRef.current === waParam) return;
    handledWaRouteParamRef.current = waParam;
    waAwaitingSafariReturnRef.current = false;
    waWentBackgroundRef.current = false;
    setWaConnecting(false);
    void WebBrowser.dismissBrowser().catch(() => {});

    if (waParam === 'pending') {
      setWaOptimisticPending(true);
      void refreshWhatsAppConfigNow(true);
      Alert.alert(
        'Submitted — Waiting for Meta',
        'Your WhatsApp Business account has been submitted to Meta for review & activation (up to 24h).',
      );
    } else if (waParam === 'connected') {
      setWaOptimisticPending(false);
      void refreshWhatsAppConfigNow();
      Alert.alert('WhatsApp Connected', 'Your WhatsApp Business account is now active and connected!');
    }
  }, [routeParams.whatsapp]);

  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (!waAwaitingSafariReturnRef.current) return;
      if (nextState === 'background' || nextState === 'inactive') {
        waWentBackgroundRef.current = true;
        return;
      }
      if (nextState === 'active' && waWentBackgroundRef.current) {
        waAwaitingSafariReturnRef.current = false;
        waWentBackgroundRef.current = false;
        void reconcileWhatsAppReturnFromBrowser();
      }
    });
    return () => sub.remove();
  }, []);

  const handleEmbeddedWhatsAppConnect = async (allowPendingResume = false) => {
    if (waConnecting || (waPending && !allowPendingResume)) return;
    handledWaRouteParamRef.current = null;
    setWaModalOpen(false);
    setWaConnecting(true);
    let launchedExternal = false;
    try {
      const outcome = await connectSocialPlatform('whatsapp', {
        returnView: 'growth',
        next: '/whatsapp-agent',
        whatsappMode: 'cloud_api',
        whatsappFlow: 'embedded',
      });
      if (outcome.error) {
        Alert.alert('WhatsApp Connection Notice', outcome.error);
      } else if (outcome.status === 'launched_external') {
        launchedExternal = true;
        waAwaitingSafariReturnRef.current = true;
        waWentBackgroundRef.current = false;
      } else if (outcome.status === 'pending') {
        setWaOptimisticPending(true);
        Alert.alert(
          'Submitted — Waiting for Meta',
          'Your WhatsApp Business account has been submitted to Meta for review & activation (up to 24h).',
        );
      } else if (outcome.status === 'connected') {
        setWaOptimisticPending(false);
        Alert.alert('WhatsApp Connected', 'Your WhatsApp Business account is now active and connected!');
      } else if (outcome.status === 'cancelled') {
        await reconcileWhatsAppReturnFromBrowser();
      }
    } finally {
      if (!launchedExternal) {
        setWaConnecting(false);
        await refreshAll();
      }
    }
  };

  const handleShareWhatsAppQrLink = async () => {
    const waUrl = waConfig.data?.waMeUrl;
    if (!waUrl) return;
    const bizName = waConfig.data?.verifiedName || 'our business';
    await Share.share({
      message: `Chat with ${bizName} on WhatsApp for instant answers & appointment booking: ${waUrl}`,
      url: waUrl,
    }).catch(() => {});
  };

  const handleSyncWhatsappToGoogle = async () => {
    setSyncingGbpWa(true);
    try {
      const res = await apiRequest<{
        success?: boolean;
        syncedToGoogle?: boolean;
        googleWarnings?: string[];
        message?: string;
      }>('/api/gbp/growth-actions', {
        method: 'POST',
        body: {
          action: 'update_whatsapp_chat',
          phone: waConfig.data?.displayPhoneNumber || '',
        },
      });
      await waConfig.refresh();
      if (res?.syncedToGoogle) {
        Alert.alert('Synced to Google Maps', res.message || 'Your WhatsApp chat button has been pushed to Google Business Profile.');
      } else {
        const warnText = res?.googleWarnings?.length ? `\n\nGoogle notice: ${res.googleWarnings[0]}` : '';
        Alert.alert(
          'Saved in BGOS',
          `${res?.message || 'WhatsApp link saved to BGOS & Booking Page.'}${warnText}`,
        );
      }
    } catch (e: any) {
      Alert.alert('Google Sync Notice', e?.message || 'Could not sync WhatsApp number to Google Business.');
    } finally {
      setSyncingGbpWa(false);
    }
  };

  const handleTestWhatsApp = async () => {
    const token = waAccessToken.trim();
    const phoneId = waPhoneNumberId.trim();
    if (!token || !phoneId) {
      Alert.alert('Missing Credentials', 'Enter Phone Number ID and Meta Access Token to test.');
      return;
    }
    setWaTesting(true);
    setWaTestResult(null);
    try {
      const res = await apiRequest<{ success?: boolean; verifiedName?: string; displayPhoneNumber?: string; error?: string }>(
        '/api/whatsapp/config',
        {
          method: 'PUT',
          body: JSON.stringify({ accessToken: token, phoneNumberId: phoneId }),
        },
      );
      setWaTestResult(
        `Verified: ${res.verifiedName || 'WhatsApp Business'} (${res.displayPhoneNumber || phoneId})`,
      );
    } catch (e: any) {
      setWaTestResult(`Test failed: ${e?.message || 'Invalid credentials'}`);
    } finally {
      setWaTesting(false);
    }
  };

  const handleSaveWhatsApp = async () => {
    const phoneNumber = waPhoneNumber.trim();
    const phoneNumberId = waPhoneNumberId.trim();
    const wabaId = waWabaId.trim();
    const accessToken = waAccessToken.trim();
    if (!phoneNumber || !phoneNumberId || !wabaId || !accessToken) {
      Alert.alert(
        'Missing Fields',
        'Phone Number, Phone Number ID, WABA ID, and Permanent Access Token are required.',
      );
      return;
    }
    setWaSaving(true);
    try {
      await apiRequest('/api/whatsapp/manual-config', {
        method: 'POST',
        body: JSON.stringify({ phoneNumber, phoneNumberId, wabaId, accessToken }),
      });
      await waConfig.refresh();
      setWaModalOpen(false);
      setWaAccessToken('');
      Alert.alert('WhatsApp Connected', 'Your WhatsApp Business Cloud number is now live.');
    } catch (e: any) {
      Alert.alert('Connection Failed', e?.message || 'Could not save WhatsApp Cloud credentials.');
    } finally {
      setWaSaving(false);
    }
  };

  const handleConnect = async (channel: ChannelDef, options?: { reputationScopes?: boolean }) => {
    if (channel.key === 'whatsapp') {
      await handleEmbeddedWhatsAppConnect();
      return;
    }

    try {
      const outcome = await connectSocialPlatform(channel.key as SocialConnectPlatform, {
        returnView: 'growth',
        oauthPath: channel.oauthPath,
        reputationScopes: options?.reputationScopes,
      });
      if (outcome.error) {
        Alert.alert('Connection Notice', outcome.error);
      }
    } finally {
      await refreshAll();
    }
  };

  const handleConfirmDisconnect = async () => {
    if (!disconnectingAccount) return;
    setActionLoading(true);
    try {
      await apiRequest(`/api/social/accounts?id=${disconnectingAccount.id}`, {
        method: 'DELETE',
      });
      await accountsRes.refresh();
      setManageChannelKey(null);
      Alert.alert('Channel Disconnected', `Successfully disconnected ${disconnectingAccount.accountName}.`);
      setDisconnectingAccount(null);
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not disconnect account. Please try again.');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <Screen
      title="Channels &amp; Integrations"
      subtitle="Connect marketing &amp; AI messaging channels."
      showBack={true}
      onRefresh={refreshAll}
    >
      <ErrorNotice message={accountsRes.error || waConfig.error} retry={refreshAll} />

      {/* ── Clean Light Summary Card ── */}
      <View style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={styles.livePulseDot} />
              <Text style={styles.summaryTitle}>
                {totalConnected} of {connectableChannels.length} Channels Active
              </Text>
            </View>
            <Text style={styles.summarySubtitle}>
              Auto-publishing, review sync &amp; AI replies
            </Text>
          </View>
          <View style={styles.summaryProgressBadge}>
            <Text style={styles.summaryProgressText}>{connectionPct}%</Text>
          </View>
        </View>

        <View style={styles.progressBarBg}>
          <View
            style={[
              styles.progressBarFill,
              { width: `${connectionPct}%` },
            ]}
          />
        </View>
      </View>

      {/* ── Jotform-Style Filter Segmented Pills ── */}
      <View style={styles.filterTrack}>
        {(
          [
            { key: 'all', label: `All (${supportedChannels.length})` },
            { key: 'connected', label: `Connected (${totalConnected})` },
            { key: 'available', label: `Available (${Math.max(0, connectableChannels.length - totalConnected)})` },
          ] as const
        ).map((tab) => {
          const active = filterTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setFilterTab(tab.key)}
              style={[styles.filterPillBtn, active && styles.filterPillBtnActive]}
            >
              <Text
                numberOfLines={1}
                style={[styles.filterPillText, active && styles.filterPillTextActive]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* ── Compact Jotform-Style Channel List ── */}
      {accountsRes.loading && !accountsRes.data ? (
        <Loading />
      ) : (
        <View style={styles.listCard}>
          {visibleChannels.map((ch, idx) => {
            const isWa = ch.key === 'whatsapp';
            const matchedAccount = isWa ? null : activeAccounts.find((a) => a.platform === ch.key);
            const isConnected = isWa ? waActive : Boolean(matchedAccount);
            const isPendingWa = isWa && waPending;
            const isLast = idx === visibleChannels.length - 1;

            let subtitleText = ch.badge;
            if (matchedAccount) {
              subtitleText = matchedAccount.accountName;
            } else if (isWa && waActive) {
              subtitleText = waConfig.data?.displayPhoneNumber
                ? `${waConfig.data.verifiedName ? `${waConfig.data.verifiedName} · ` : ''}${waConfig.data.displayPhoneNumber}`
                : 'Connected · Cloud Gateway';
            } else if (isPendingWa) {
              subtitleText = waNeedsFinalization ? 'Action needed to finish Meta link' : 'Waiting for Meta activation';
            }

            const hasWaNotice =
              isWa &&
              waActive &&
              (waConfig.data?.webhookSubscribed === false || Boolean(waConfig.data?.lastOutboundError));

            return (
              <View
                key={ch.key}
                style={[styles.rowWrap, isLast && { borderBottomWidth: 0 }]}
              >
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    if (ch.comingSoon) {
                      Alert.alert(
                        'Coming Soon',
                        'Pinterest Board auto-publishing is coming soon so you can pin your posters and designs automatically.',
                      );
                      return;
                    }
                    if (isConnected || isPendingWa || (isWa && waConfig.data?.chatLinkOnlyPhone)) {
                      setManageChannelKey(ch.key);
                      return;
                    }
                    void handleConnect(ch);
                  }}
                  style={({ pressed }) => [
                    styles.channelRow,
                    pressed && { backgroundColor: '#F8FAFC' },
                  ]}
                >
                  <View style={[styles.channelIconTile, { backgroundColor: ch.iconBg }]}>
                    <MaterialIcons name={ch.icon} size={21} color={ch.iconColor} />
                  </View>

                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={styles.channelName} numberOfLines={1}>
                      {ch.name}
                    </Text>
                    <Text
                      style={[
                        styles.channelSub,
                        isConnected && { color: '#0F172A', fontWeight: '600' },
                        isPendingWa && { color: '#B45309', fontWeight: '600' },
                      ]}
                      numberOfLines={1}
                    >
                      {subtitleText}
                    </Text>
                  </View>

                  {/* Right Status / Action Pill */}
                  {ch.comingSoon ? (
                    <View style={styles.soonPill}>
                      <Text style={styles.soonPillText}>Soon</Text>
                    </View>
                  ) : isConnected ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <View style={styles.connectedPill}>
                        <View style={styles.greenDot} />
                        <Text style={styles.connectedPillText}>Connected</Text>
                      </View>
                      <MaterialIcons name="chevron-right" size={18} color="#94A3B8" />
                    </View>
                  ) : isPendingWa ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <View style={styles.pendingPill}>
                        <Text style={styles.pendingPillText}>
                          {waNeedsFinalization ? 'Resume' : 'Pending'}
                        </Text>
                      </View>
                      <MaterialIcons name="chevron-right" size={18} color="#D97706" />
                    </View>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      disabled={isWa && waConnecting}
                      onPress={() => void handleConnect(ch)}
                      style={[styles.connectSmallBtn, isWa && waConnecting && { opacity: 0.65 }]}
                    >
                      {isWa && waConnecting ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={styles.connectSmallBtnText}>Connect</Text>
                      )}
                    </Pressable>
                  )}
                </Pressable>

                {/* Inline compact notice only if WhatsApp has a warning or pending state */}
                {hasWaNotice ? (
                  <Pressable
                    onPress={() => setManageChannelKey('whatsapp')}
                    style={styles.inlineAlertBar}
                  >
                    <MaterialIcons name="error-outline" size={14} color="#DC2626" />
                    <Text numberOfLines={1} style={styles.inlineAlertText}>
                      {waConfig.data?.webhookError || waConfig.data?.lastOutboundError || 'Webhook sync needed — tap to manage'}
                    </Text>
                  </Pressable>
                ) : isWa && !waActive && !waPending && waConfig.data?.chatLinkOnlyPhone ? (
                  <Pressable
                    onPress={() => setManageChannelKey('whatsapp')}
                    style={styles.inlineWarnBar}
                  >
                    <MaterialIcons name="info-outline" size={14} color="#D97706" />
                    <Text numberOfLines={1} style={styles.inlineWarnText}>
                      Click-to-chat only ({waConfig.data.chatLinkOnlyPhone}) · Tap to link AI or edit
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}

          {/* Platform & Data Connectors Card */}
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/connectors' as any)}
            style={({ pressed }) => [
              styles.summaryCard,
              { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, padding: 14 },
              pressed && { backgroundColor: '#F8FAFC' },
            ]}
          >
            <View style={[styles.channelIconTile, { backgroundColor: '#CCFBF1' }]}>
              <MaterialIcons name="hub" size={20} color="#0F766E" />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={styles.channelName}>Platform &amp; Data Connectors</Text>
              <Text style={styles.channelSub} numberOfLines={1}>
                WordPress, WooCommerce, Calendly, Shopify, CRM &amp; Zapier
              </Text>
            </View>
            <View style={[styles.connectedPill, { backgroundColor: '#F0FDFA' }]}>
              <Text style={[styles.connectedPillText, { color: '#0F766E' }]}>5 Connectors</Text>
            </View>
            <MaterialIcons name="chevron-right" size={18} color="#64748B" />
          </Pressable>
        </View>
      )}

      {/* ── Jotform-Style Channel Management Bottom Sheet ── */}
      <Modal
        visible={Boolean(managedChannel)}
        transparent
        animationType="slide"
        onRequestClose={() => setManageChannelKey(null)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setManageChannelKey(null)}>
          <Pressable
            style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 20) }]}
            onPress={() => {}}
          >
            <View style={styles.sheetHandle} />

            {managedChannel ? (() => {
              const isWaSheet = managedChannel.key === 'whatsapp';
              const isSheetConnected = isWaSheet ? waActive : Boolean(managedAccount);
              const needsReputationScopes =
                !isWaSheet &&
                Boolean(managedAccount) &&
                (managedChannel.key === 'facebook' || managedChannel.key === 'instagram') &&
                !/pages_manage_engagement|pages_read_user_content|instagram_manage_comments/.test(
                  managedAccount?.scopes || '',
                );

              return (
                <View style={{ gap: 14 }}>
                  {/* Header */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={[styles.channelIconTile, { backgroundColor: managedChannel.iconBg }]}>
                      <MaterialIcons name={managedChannel.icon} size={22} color={managedChannel.iconColor} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 16, fontWeight: '800', color: '#0F172A' }}>
                        {managedChannel.name}
                      </Text>
                      <Text style={{ fontSize: 12, color: '#64748B' }} numberOfLines={1}>
                        {managedAccount
                          ? managedAccount.accountName
                          : isWaSheet && waActive
                            ? `${waConfig.data?.verifiedName ? `${waConfig.data.verifiedName} · ` : ''}${waConfig.data?.displayPhoneNumber || 'Connected'}`
                            : managedChannel.badge}
                      </Text>
                    </View>
                    <Pressable onPress={() => setManageChannelKey(null)} hitSlop={10}>
                      <MaterialIcons name="close" size={22} color="#64748B" />
                    </Pressable>
                  </View>

                  <Text style={{ fontSize: 12.5, color: '#475569', lineHeight: 18 }}>
                    {managedChannel.desc}
                  </Text>

                  {/* WhatsApp Connected Status Details */}
                  {isWaSheet && waActive ? (
                    <View style={styles.sheetMetaBox}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#047857' }}>
                        {formatMetaTierLabel(waConfig.data?.messagingLimitTier)}
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {waConfig.data?.coexistenceMode ? (
                          <View style={[styles.connectedPill, { backgroundColor: '#EFF6FF' }]}>
                            <Text style={[styles.connectedPillText, { color: '#1D4ED8' }]}>App Coexistence</Text>
                          </View>
                        ) : null}
                        {waConfig.data?.googleMapsWhatsappSynced ? (
                          <View style={styles.connectedPill}>
                            <Text style={styles.connectedPillText}>Google Maps Linked</Text>
                          </View>
                        ) : null}
                      </View>
                      {waConfig.data?.webhookSubscribed === false || waConfig.data?.lastOutboundError ? (
                        <Text style={{ fontSize: 11.5, color: '#B91C1C', lineHeight: 16 }}>
                          {waConfig.data?.webhookError ||
                            waConfig.data?.lastOutboundError ||
                            'Meta webhook is not subscribed yet — tap Sync Now.'}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}

                  {/* WhatsApp Pending Details */}
                  {isWaSheet && waPending ? (
                    <View style={[styles.sheetMetaBox, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: '#92400E' }}>
                        {waNeedsFinalization ? 'Finish WhatsApp Connection' : 'Waiting for Meta Activation'}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: '#B45309', lineHeight: 16 }}>
                        {waNeedsFinalization
                          ? 'Meta closed before returning the final token. Tap Finish Connection or use Manual API Tokens.'
                          : waConfig.data?.displayPhoneNumber
                            ? `${waConfig.data.displayPhoneNumber} is awaiting Meta webhook verification.`
                            : 'Setup is incomplete. Tap Sync Status or Disconnect to start fresh.'}
                      </Text>
                    </View>
                  ) : null}

                  {/* Click-to-Chat Number Editor */}
                  {isWaSheet && !waActive && !waPending && waConfig.data?.chatLinkOnlyPhone ? (
                    <View style={[styles.sheetMetaBox, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Text style={{ fontSize: 12, fontWeight: '800', color: '#92400E', flex: 1 }}>
                          Google Maps Chat Link: {waConfig.data.chatLinkOnlyPhone}
                        </Text>
                        <Pressable
                          onPress={() => {
                            setWaChatPhoneDraft(waConfig.data?.chatLinkOnlyPhone || '');
                            setEditingWaChatPhone((prev) => !prev);
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '800', color: '#1D4ED8' }}>
                            {editingWaChatPhone ? 'Cancel' : 'Edit'}
                          </Text>
                        </Pressable>
                      </View>
                      {editingWaChatPhone ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <TextInput
                            value={waChatPhoneDraft}
                            onChangeText={setWaChatPhoneDraft}
                            placeholder="+91 8210883772"
                            keyboardType="phone-pad"
                            style={[styles.waInput, { flex: 1, paddingVertical: 8, backgroundColor: '#FFFFFF' }]}
                          />
                          <Pressable
                            disabled={savingWaChatPhone}
                            onPress={() => void handleSaveTargetWhatsAppNumber()}
                            style={[styles.connectSmallBtn, { paddingVertical: 9 }]}
                          >
                            <Text style={styles.connectSmallBtnText}>
                              {savingWaChatPhone ? 'Saving…' : 'Save'}
                            </Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  {/* Clean Full-Width / 2-Col Action Buttons (Zero Squeezing) */}
                  <View style={{ gap: 8 }}>
                    {isSheetConnected && isWaSheet ? (
                      <>
                        <Pressable
                          onPress={() => {
                            setManageChannelKey(null);
                            router.push('/whatsapp-agent');
                          }}
                          style={styles.sheetPrimaryBtn}
                        >
                          <MaterialIcons name="smart-toy" size={18} color="#FFFFFF" />
                          <Text style={styles.sheetPrimaryBtnText}>Open WhatsApp Agent</Text>
                        </Pressable>

                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <Pressable onPress={() => void refreshAll()} style={[styles.sheetSecondaryBtn, { flex: 1 }]}>
                            <MaterialIcons name="sync" size={16} color={colors.brand} />
                            <Text style={styles.sheetSecondaryBtnText}>Sync Now</Text>
                          </Pressable>
                          <Pressable
                            disabled={syncingGbpWa}
                            onPress={() => void handleSyncWhatsappToGoogle()}
                            style={[styles.sheetSecondaryBtn, { flex: 1 }]}
                          >
                            <MaterialIcons name="storefront" size={16} color="#1D4ED8" />
                            <Text style={[styles.sheetSecondaryBtnText, { color: '#1D4ED8' }]}>
                              {syncingGbpWa ? 'Syncing…' : 'Google Maps Sync'}
                            </Text>
                          </Pressable>
                        </View>

                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          {waConfig.data?.qrCodeDataUrl ? (
                            <Pressable
                              onPress={() => {
                                setManageChannelKey(null);
                                setWaQrModalOpen(true);
                              }}
                              style={[styles.sheetSecondaryBtn, { flex: 1 }]}
                            >
                              <MaterialIcons name="qr-code-2" size={16} color="#0F172A" />
                              <Text style={[styles.sheetSecondaryBtnText, { color: '#0F172A' }]}>QR &amp; Link</Text>
                            </Pressable>
                          ) : null}
                          <Pressable
                            onPress={() => {
                              setManageChannelKey(null);
                              openWhatsAppSetup(false);
                            }}
                            style={[styles.sheetSecondaryBtn, { flex: 1 }]}
                          >
                            <MaterialIcons name="settings" size={16} color="#475569" />
                            <Text style={[styles.sheetSecondaryBtnText, { color: '#475569' }]}>API Settings</Text>
                          </Pressable>
                        </View>

                        <Pressable
                          disabled={waCheckingActivation}
                          onPress={handleDisconnectWhatsApp}
                          style={styles.sheetDangerBtn}
                        >
                          <MaterialIcons name="link-off" size={16} color="#DC2626" />
                          <Text style={styles.sheetDangerBtnText}>Disconnect Number</Text>
                        </Pressable>
                      </>
                    ) : isSheetConnected && managedAccount ? (
                      <>
                        <Pressable onPress={() => void refreshAll()} style={styles.sheetPrimaryBtn}>
                          <MaterialIcons name="sync" size={18} color="#FFFFFF" />
                          <Text style={styles.sheetPrimaryBtnText}>Sync Account</Text>
                        </Pressable>

                        {needsReputationScopes ? (
                          <Pressable
                            onPress={() => {
                              setManageChannelKey(null);
                              void handleConnect(managedChannel, { reputationScopes: true });
                            }}
                            style={[styles.sheetSecondaryBtn, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}
                          >
                            <MaterialIcons name="reviews" size={17} color="#1D4ED8" />
                            <Text style={[styles.sheetSecondaryBtnText, { color: '#1D4ED8' }]}>
                              Enable Reviews &amp; Comments
                            </Text>
                          </Pressable>
                        ) : null}

                        <Pressable
                          onPress={() => {
                            const target = managedAccount;
                            setManageChannelKey(null);
                            setDisconnectingAccount(target);
                          }}
                          style={styles.sheetDangerBtn}
                        >
                          <MaterialIcons name="link-off" size={16} color="#DC2626" />
                          <Text style={styles.sheetDangerBtnText}>Disconnect Channel</Text>
                        </Pressable>
                      </>
                    ) : isWaSheet && waPending ? (
                      <>
                        <Pressable
                          disabled={waConnecting || waCheckingActivation}
                          onPress={() => {
                            setManageChannelKey(null);
                            if (waNeedsFinalization) void handleEmbeddedWhatsAppConnect(true);
                            else void handleCheckWhatsAppActivation(false);
                          }}
                          style={styles.sheetPrimaryBtn}
                        >
                          <MaterialIcons name={waNeedsFinalization ? 'add-link' : 'refresh'} size={18} color="#FFFFFF" />
                          <Text style={styles.sheetPrimaryBtnText}>
                            {waNeedsFinalization ? 'Finish Connection' : 'Sync Status'}
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            setManageChannelKey(null);
                            openWhatsAppSetup(true);
                          }}
                          style={styles.sheetSecondaryBtn}
                        >
                          <MaterialIcons name="key" size={16} color="#475569" />
                          <Text style={[styles.sheetSecondaryBtnText, { color: '#475569' }]}>
                            Manual API Tokens
                          </Text>
                        </Pressable>
                        <Pressable
                          disabled={waCheckingActivation}
                          onPress={() => void handleResetPendingWhatsApp()}
                          style={styles.sheetDangerBtn}
                        >
                          <MaterialIcons name="link-off" size={16} color="#DC2626" />
                          <Text style={styles.sheetDangerBtnText}>Reset / Disconnect</Text>
                        </Pressable>
                      </>
                    ) : (
                      <>
                        <Pressable
                          onPress={() => {
                            const targetCh = managedChannel;
                            setManageChannelKey(null);
                            void handleConnect(targetCh);
                          }}
                          style={styles.sheetPrimaryBtn}
                        >
                          <MaterialIcons name="add-link" size={18} color="#FFFFFF" />
                          <Text style={styles.sheetPrimaryBtnText}>
                            {isWaSheet ? 'Connect WhatsApp (~60s)' : `Connect ${managedChannel.name}`}
                          </Text>
                        </Pressable>
                        {isWaSheet ? (
                          <Pressable
                            onPress={() => {
                              setManageChannelKey(null);
                              openWhatsAppSetup(true);
                            }}
                            style={styles.sheetSecondaryBtn}
                          >
                            <MaterialIcons name="key" size={16} color="#475569" />
                            <Text style={[styles.sheetSecondaryBtnText, { color: '#475569' }]}>
                              Manual API Tokens
                            </Text>
                          </Pressable>
                        ) : null}
                      </>
                    )}
                  </View>
                </View>
              );
            })() : null}
          </Pressable>
        </Pressable>
      </Modal>

      {/* ── WhatsApp Setup Modal (1-Tap Embedded Signup + Advanced Manual Fallback) ── */}
      <Modal
        visible={waModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setWaModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { maxWidth: 400, alignItems: 'stretch' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[styles.modalHeading, { textAlign: 'left' }]}>
                WhatsApp Business Connection
              </Text>
              <Pressable onPress={() => setWaModalOpen(false)} hitSlop={8}>
                <MaterialIcons name="close" size={20} color="#64748B" />
              </Pressable>
            </View>
            <Text style={[styles.modalSubheading, { textAlign: 'left' }]}>
              Keep your existing SIM / mobile number in 2 minutes: Meta Coexistence links the free WhatsApp Business app without losing chats.
            </Text>

            <Pressable
              accessibilityRole="button"
              disabled={(waPending && !waNeedsFinalization) || waConnecting}
              onPress={() => void handleEmbeddedWhatsAppConnect(waNeedsFinalization)}
              style={[
                styles.sheetPrimaryBtn,
                (waPending && !waNeedsFinalization) || waConnecting ? { opacity: 0.6 } : null,
              ]}
            >
              <MaterialIcons name="verified-user" size={18} color="#FFFFFF" />
              <Text style={styles.sheetPrimaryBtnText}>
                {waActive ? 'Reconnect / Switch Number via Meta' : 'Connect via Meta Popup (Recommended)'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setShowManualWaFields((prev) => !prev)}
              style={{
                paddingVertical: 6,
                borderTopWidth: 1,
                borderTopColor: '#F1F5F9',
                alignItems: 'center',
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#475569' }}>
                {showManualWaFields ? 'Hide Advanced Manual API Credentials ▲' : 'Advanced: Manual Cloud API Credentials ▼'}
              </Text>
            </Pressable>

            {showManualWaFields ? (
              <>
                <View style={{ gap: 8 }}>
                  <TextInput
                    value={waPhoneNumber}
                    onChangeText={setWaPhoneNumber}
                    placeholder="Business Phone (e.g. +919876543210)"
                    placeholderTextColor="#94A3B8"
                    keyboardType="phone-pad"
                    style={styles.waInput}
                  />
                  <TextInput
                    value={waPhoneNumberId}
                    onChangeText={setWaPhoneNumberId}
                    placeholder="Meta Phone Number ID"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                    style={styles.waInput}
                  />
                  <TextInput
                    value={waWabaId}
                    onChangeText={setWaWabaId}
                    placeholder="WhatsApp Business Account (WABA) ID"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                    style={styles.waInput}
                  />
                  <TextInput
                    value={waAccessToken}
                    onChangeText={setWaAccessToken}
                    placeholder="Permanent System User Access Token"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                    secureTextEntry
                    style={styles.waInput}
                  />
                </View>

                {waTestResult ? (
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: waTestResult.startsWith('Verified') ? '#059669' : '#DC2626',
                    }}
                  >
                    {waTestResult}
                  </Text>
                ) : null}

                <View style={styles.modalButtonsRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={handleTestWhatsApp}
                    disabled={waTesting || waSaving}
                    style={styles.modalCancelBtn}
                  >
                    {waTesting ? (
                      <ActivityIndicator size="small" color="#334155" />
                    ) : (
                      <Text style={styles.modalCancelText}>Test Token</Text>
                    )}
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    onPress={handleSaveWhatsApp}
                    disabled={waTesting || waSaving}
                    style={[styles.modalConfirmBtn, { backgroundColor: '#009F50' }]}
                  >
                    {waSaving ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.modalConfirmText}>Save &amp; Connect</Text>
                    )}
                  </Pressable>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* ── WhatsApp AI Chat QR Standee Modal ── */}
      <Modal
        visible={waQrModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setWaQrModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalHeading}>WhatsApp AI Chat QR</Text>
            <Text style={styles.modalSubheading}>
              Scan with your phone to chat with your AI booking assistant on {waConfig.data?.displayPhoneNumber || 'WhatsApp'}.
            </Text>
            {waConfig.data?.qrCodeDataUrl ? (
              <Image
                source={{ uri: waConfig.data.qrCodeDataUrl }}
                style={{ width: 210, height: 210, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0' }}
                resizeMode="contain"
              />
            ) : null}
            {waConfig.data?.waMeUrl ? (
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#047857' }} selectable>
                {waConfig.data.waMeUrl}
              </Text>
            ) : null}
            <View style={styles.modalButtonsRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setWaQrModalOpen(false)}
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelText}>Close</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={handleShareWhatsAppQrLink}
                style={[styles.modalConfirmBtn, { backgroundColor: '#009F50' }]}
              >
                <Text style={styles.modalConfirmText}>Share Link</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Disconnect Confirmation Modal ── */}
      <Modal
        visible={Boolean(disconnectingAccount)}
        transparent
        animationType="fade"
        onRequestClose={() => setDisconnectingAccount(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalAlertIcon}>
              <MaterialIcons name="warning" size={28} color="#EF4444" />
            </View>

            <Text style={styles.modalHeading}>Disconnect Channel?</Text>
            <Text style={styles.modalSubheading}>
              Are you sure you want to disconnect{' '}
              <Text style={{ fontWeight: '800', color: '#0F172A' }}>
                {disconnectingAccount?.accountName}
              </Text>
              ? Scheduled posts and automatic AI publishing to this channel will pause.
            </Text>

            <View style={styles.modalButtonsRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setDisconnectingAccount(null)}
                disabled={actionLoading}
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={handleConfirmDisconnect}
                disabled={actionLoading}
                style={styles.modalConfirmBtn}
              >
                {actionLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalConfirmText}>Disconnect</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  livePulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10B981',
  },
  summaryTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  summarySubtitle: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  summaryProgressBadge: {
    backgroundColor: '#E8F8EF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  summaryProgressText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#009F50',
  },
  progressBarBg: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#F1F5F9',
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#009F50',
    borderRadius: 3,
  },
  filterTrack: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 4,
    gap: 4,
  },
  filterPillBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 9,
  },
  filterPillBtnActive: {
    backgroundColor: '#E8F8EF',
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  filterPillTextActive: {
    color: '#009F50',
    fontWeight: '800',
  },
  listCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    marginBottom: 40,
  },
  rowWrap: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  channelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  channelIconTile: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  channelName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  channelSub: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '500',
  },
  connectedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  greenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  connectedPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#047857',
  },
  pendingPill: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pendingPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#92400E',
  },
  soonPill: {
    backgroundColor: '#F3E8FF',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  soonPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#7E22CE',
  },
  connectSmallBtn: {
    backgroundColor: '#009F50',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectSmallBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  inlineAlertBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 14,
    marginBottom: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  inlineAlertText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: '#991B1B',
  },
  inlineWarnBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 14,
    marginBottom: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  inlineWarnText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: '#92400E',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetMetaBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  sheetPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#009F50',
    borderRadius: 12,
    height: 44,
    paddingHorizontal: 14,
  },
  sheetPrimaryBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  sheetSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    height: 42,
    paddingHorizontal: 12,
  },
  sheetSecondaryBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#009F50',
  },
  sheetDangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    height: 42,
    paddingHorizontal: 14,
  },
  sheetDangerBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#DC2626',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    gap: 12,
  },
  modalAlertIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalHeading: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
  },
  modalSubheading: {
    fontSize: 12.5,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
  },
  modalButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 8,
  },
  modalCancelBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  modalConfirmBtn: {
    flex: 1,
    backgroundColor: '#EF4444',
    borderRadius: 12,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalConfirmText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  waInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
});

export default withProtectedRoute(IntegrationsScreen);
