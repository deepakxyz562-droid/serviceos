import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Screen, Card, ErrorNotice, Loading, colors } from '../src/components/ui';
import { useResource } from '../src/hooks/use-resource';
import { apiRequest } from '../src/lib/api';
import { connectSocialPlatform } from '../src/lib/social-connect';
import { withProtectedRoute } from '../src/components/navigation/protected-route';

interface WhatsAppAgentSummary {
  connected: boolean;
  pendingActivation: boolean;
  paused: boolean;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  coexistenceMode: boolean;
  messagingLimitTier: string | null;
  waMeUrl: string | null;
  qrCodeDataUrl: string | null;
  abilities: {
    automatedMessageEnabled: boolean;
    mode: 'ai' | 'scripted';
    scriptedMessage: string;
    respectBusinessHours: boolean;
  };
  agent: {
    id: string | null;
    slug: string;
    name: string;
    embedScript: string;
    embedIframe: string;
    hostedChatUrl: string;
  };
  summary: {
    contactsEngaged: number;
    messagesSent: number;
    messagesDelivered: number;
    messagesRead: number;
    messageReadRate: number;
  };
}

interface OwnedWhatsAppNumber {
  id: string;
  number: string;
  countryCode?: string | null;
  monthlyCost?: number;
  status: string;
  latestOtp?: {
    code: string;
    formattedCode: string;
    body: string;
    from: string;
    receivedAt: string;
  } | null;
}

interface SearchAvailableNumber {
  phoneNumber: string;
  friendlyName: string;
  locality: string | null;
  region: string | null;
  isoCountry: string;
  monthlyCostUsd: number;
}

interface WhatsappGrowthControls {
  qualification: {
    enabled: boolean;
    askRequirement: boolean;
    requirementPrompt: string;
    requirementOptions: string[];
    askBudget: boolean;
    budgetPrompt: string;
    budgetOptions: string[];
  };
  locationButtonEnabled: boolean;
  locationUrl: string | null;
  address: string | null;
  leadAutoWelcome: {
    enabled: boolean;
    sendBrochure: boolean;
  };
  brochureUrl: string | null;
  followUpEnabled: boolean;
}

function WhatsAppAgentScreen() {
  const router = useRouter();
  const agentRes = useResource<WhatsAppAgentSummary>('/api/whatsapp/agent-summary');
  const numbersRes = useResource<{ primaryNumber?: OwnedWhatsAppNumber | null }>(
    '/api/whatsapp/numbers',
  );
  const growthRes = useResource<WhatsappGrowthControls>('/api/bgos/whatsapp-growth');
  const billingUsageRes = useResource<{
    billingMode: 'customer_direct' | 'bgos_managed' | 'provider_managed';
    wabaConnected: boolean;
    metaBillingUrl: string;
    bgosMetaChargesCollected: number;
    totalDelivered: number;
    breakdown: { marketing: number; utility: number; authentication: number; service: number };
  }>('/api/whatsapp/billing-usage');
  const recipesRes = useResource<{
    templates: Array<{
      id: string;
      name: string;
      description: string;
      category: string;
      installed: boolean;
      installedActive: boolean;
    }>;
  }>('/api/whatsapp/workflows');
  const [installingRecipeId, setInstallingRecipeId] = useState<string | null>(null);
  const dripsRes = useResource<{
    campaigns: Array<{
      id: string;
      name: string;
      trigger: string;
      enabled: boolean;
      steps: Array<{ dayOffset: number; title: string }>;
    }>;
    enrollmentsCount: number;
  }>('/api/whatsapp/drips');
  const [savingDripId, setSavingDripId] = useState<string | null>(null);
  const flowsRes = useResource<{
    flows: Array<{ id: string; name: string; status: string; categories: string[] }>;
  }>('/api/whatsapp/flows');
  const [creatingFlow, setCreatingFlow] = useState(false);
  const referralsRes = useResource<{
    enabled: boolean;
    rewardText: string;
    inviteMessage: string;
    referralUrl: string | null;
    referralsCount: number;
  }>('/api/whatsapp/referrals');
  const [savingReferral, setSavingReferral] = useState(false);
  const data = agentRes.data;
  const ownedNumber = numbersRes.data?.primaryNumber || null;
  const growth = growthRes.data;
  const billingUsage = billingUsageRes.data;
  const recipes = recipesRes.data?.templates || [];
  const dripCampaigns = dripsRes.data?.campaigns || [];
  const waFlows = flowsRes.data?.flows || [];
  const referralCfg = referralsRes.data;

  const [connecting, setConnecting] = useState(false);
  const [setupMode, setSetupMode] = useState<'cloud_api' | 'coexistence'>('cloud_api');
  const [onboardingChoice, setOnboardingChoice] = useState<'buy_number' | 'existing_account'>('buy_number');
  const [onboardingStep, setOnboardingStep] = useState<'choose' | 'buy_number' | 'connect_existing'>('choose');
  const [buyCountry, setBuyCountry] = useState<'US' | 'CA' | 'GB' | 'AU'>('US');
  const [buyAreaCode, setBuyAreaCode] = useState('');
  const [searchingNumbers, setSearchingNumbers] = useState(false);
  const [availableNumbers, setAvailableNumbers] = useState<SearchAvailableNumber[]>([]);
  const [selectedBuyNumber, setSelectedBuyNumber] = useState<string | null>(null);
  const [buyingNumber, setBuyingNumber] = useState(false);
  const [releasingNumber, setReleasingNumber] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [savingToggle, setSavingToggle] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [verifyingRegister, setVerifyingRegister] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [abilitiesModalOpen, setAbilitiesModalOpen] = useState(false);
  const [embedModalOpen, setEmbedModalOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);
  const [manualPhone, setManualPhone] = useState('');
  const [manualPhoneId, setManualPhoneId] = useState('');
  const [manualWabaId, setManualWabaId] = useState('');
  const [manualToken, setManualToken] = useState('');

  const [draftMode, setDraftMode] = useState<'ai' | 'scripted'>('ai');
  const [draftScripted, setDraftScripted] = useState('');
  const [draftRespectHours, setDraftRespectHours] = useState(false);

  const [savingGrowth, setSavingGrowth] = useState(false);
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [draftReqPrompt, setDraftReqPrompt] = useState('');
  const [draftReqOpts, setDraftReqOpts] = useState('');
  const [draftBudgetPrompt, setDraftBudgetPrompt] = useState('');
  const [draftBudgetOpts, setDraftBudgetOpts] = useState('');
  const [draftLocationAddr, setDraftLocationAddr] = useState('');
  const [draftLocationUrl, setDraftLocationUrl] = useState('');

  const handlePatchGrowth = async (patch: Record<string, unknown>) => {
    setSavingGrowth(true);
    try {
      await apiRequest('/api/bgos/whatsapp-growth', {
        method: 'PATCH',
        body: patch,
      });
      await growthRes.refresh();
    } catch (err) {
      Alert.alert(
        'Update failed',
        err instanceof Error ? err.message : 'Could not update WhatsApp growth setting.',
      );
    } finally {
      setSavingGrowth(false);
    }
  };

  const openFilterModal = () => {
    setDraftReqPrompt(growth?.qualification.requirementPrompt || 'What are you looking for today?');
    setDraftReqOpts(
      (growth?.qualification.requirementOptions || ['Demo / Consultation', 'Pricing & Packages', 'Book Service']).join(', '),
    );
    setDraftBudgetPrompt(growth?.qualification.budgetPrompt || 'What is your approximate budget range?');
    setDraftBudgetOpts(
      (growth?.qualification.budgetOptions || ['Under ₹10k', '₹10k – ₹50k', '₹50k+']).join(', '),
    );
    setDraftLocationAddr(growth?.address || '');
    setDraftLocationUrl(growth?.locationUrl || '');
    setFilterModalOpen(true);
  };

  const handleSaveFilterModal = async () => {
    const reqOptions = draftReqOpts
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3);
    const budgetOptions = draftBudgetOpts
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3);
    await handlePatchGrowth({
      qualification: {
        enabled: true,
        askRequirement: true,
        requirementPrompt: draftReqPrompt.trim() || undefined,
        requirementOptions: reqOptions.length ? reqOptions : undefined,
        askBudget: true,
        budgetPrompt: draftBudgetPrompt.trim() || undefined,
        budgetOptions: budgetOptions.length ? budgetOptions : undefined,
      },
      address: draftLocationAddr.trim() || null,
      locationUrl: draftLocationUrl.trim() || null,
    });
    setFilterModalOpen(false);
  };

  const openAbilitiesModal = () => {
    setDraftMode(data?.abilities.mode || 'ai');
    setDraftScripted(data?.abilities.scriptedMessage || '');
    setDraftRespectHours(Boolean(data?.abilities.respectBusinessHours));
    setAbilitiesModalOpen(true);
  };

  useEffect(() => {
    if (!ownedNumber || data?.connected || onboardingStep !== 'buy_number') return;
    const timer = setInterval(() => {
      void numbersRes.refresh();
    }, 3500);
    return () => clearInterval(timer);
  }, [ownedNumber, data?.connected, onboardingStep, numbersRes.refresh]);

  const handleSearchNumbers = async (
    overrideCountry?: 'US' | 'CA' | 'GB' | 'AU',
    overrideAreaCode?: string,
  ) => {
    setSearchingNumbers(true);
    setBuyError(null);
    const country = overrideCountry ?? buyCountry;
    const area = (overrideAreaCode ?? buyAreaCode).replace(/\D/g, '');
    try {
      const qs = new URLSearchParams({ countryCode: country, limit: '10' });
      if (area) qs.set('areaCode', area);
      const res = await apiRequest<{ numbers?: SearchAvailableNumber[] }>(
        `/api/whatsapp/numbers/search?${qs.toString()}`,
      );
      const list = Array.isArray(res?.numbers) ? res.numbers : [];
      setAvailableNumbers(list);
      setSelectedBuyNumber(list[0]?.phoneNumber || null);
      if (list.length === 0) {
        setBuyError(`No numbers found${area ? ` for area code ${area}` : ''}. Try another area code.`);
      }
    } catch (e: any) {
      setAvailableNumbers([]);
      setSelectedBuyNumber(null);
      setBuyError(e?.message || 'Could not search available numbers.');
    } finally {
      setSearchingNumbers(false);
    }
  };

  const handleBuyNumber = async () => {
    if (!selectedBuyNumber || buyingNumber) return;
    setBuyingNumber(true);
    setBuyError(null);
    try {
      await apiRequest('/api/whatsapp/numbers/buy', {
        method: 'POST',
        body: {
          phoneNumber: selectedBuyNumber,
          countryCode: buyCountry,
        },
      });
      setAvailableNumbers([]);
      setSelectedBuyNumber(null);
      await numbersRes.refresh();
      Alert.alert(
        'Phone Number Ready',
        `${selectedBuyNumber} is now assigned to your workspace. Tap "Link on WhatsApp" to activate AI replies!`,
      );
    } catch (e: any) {
      const msg = e?.message || 'Could not purchase phone number.';
      setBuyError(msg);
      Alert.alert('Purchase Notice', msg);
    } finally {
      setBuyingNumber(false);
    }
  };

  const handleReleaseNumber = () => {
    if (!ownedNumber || releasingNumber) return;
    Alert.alert(
      'Release Phone Number?',
      `Release ${ownedNumber.number} from this workspace so you can choose a different number?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Release',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setReleasingNumber(true);
              try {
                await apiRequest(`/api/whatsapp/numbers?id=${encodeURIComponent(ownedNumber.id)}`, {
                  method: 'DELETE',
                });
                await numbersRes.refresh();
                void handleSearchNumbers(buyCountry, buyAreaCode);
              } catch (e: any) {
                Alert.alert('Release Failed', e?.message || 'Could not release number.');
              } finally {
                setReleasingNumber(false);
              }
            })();
          },
        },
      ],
    );
  };

  const handleQuickConnect = async (overrideMode?: 'cloud_api' | 'coexistence') => {
    if (connecting) return;
    setConnecting(true);
    setConnectError(null);
    try {
      const outcome = await connectSocialPlatform('whatsapp', {
        returnView: 'growth',
        next: '/whatsapp-agent',
        whatsappMode: overrideMode ?? setupMode,
        whatsappFlow: 'embedded',
      });
      await agentRes.refresh();
      if (outcome.error) {
        setConnectError(outcome.error);
        Alert.alert('WhatsApp Setup Notice', outcome.error);
      } else if (outcome.status === 'connected') {
        Alert.alert('WhatsApp Connected', 'Your WhatsApp AI Agent is active and ready for customer chats!');
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleVerifyMetaConnection = async () => {
    setMenuOpen(false);
    if (verifyingRegister) return;
    setVerifyingRegister(true);
    try {
      const res = await apiRequest<{
        ok?: boolean;
        message?: string;
        needsOtpVerification?: boolean;
        routingBlocked131070?: boolean;
      }>('/api/whatsapp/agent-summary', {
        method: 'POST',
        body: { action: 'verify_register' },
      });
      await agentRes.refresh();
      Alert.alert(
        res?.routingBlocked131070
          ? 'Conversation Routing Needed (#131070)'
          : res?.needsOtpVerification
            ? 'OTP Verification Required'
            : 'Meta Connection Verified',
        res?.message || 'WhatsApp number registration and webhooks verified.',
      );
    } catch (e: any) {
      Alert.alert('Verification Failed', e?.message || 'Could not verify Meta WhatsApp registration.');
    } finally {
      setVerifyingRegister(false);
    }
  };

  const handleSaveManualCloudApi = async () => {
    const phoneNumber = manualPhone.trim();
    const phoneNumberId = manualPhoneId.trim();
    const wabaId = manualWabaId.trim();
    const accessToken = manualToken.trim();
    if (!phoneNumber || !phoneNumberId || !wabaId || !accessToken) {
      Alert.alert('Missing Fields', 'Phone Number, Phone Number ID, WABA ID, and Access Token are required.');
      return;
    }
    setManualSaving(true);
    try {
      await apiRequest('/api/whatsapp/manual-config', {
        method: 'POST',
        body: { phoneNumber, phoneNumberId, wabaId, accessToken },
      });
      setManualModalOpen(false);
      setManualToken('');
      setConnectError(null);
      await agentRes.refresh();
      Alert.alert('WhatsApp Connected', 'Your WhatsApp Business number is now connected.');
    } catch (e: any) {
      Alert.alert('Connection Failed', e?.message || 'Could not save WhatsApp Cloud API credentials.');
    } finally {
      setManualSaving(false);
    }
  };

  const handleToggleAutomated = async (nextEnabled: boolean) => {
    setSavingToggle(true);
    try {
      await apiRequest('/api/whatsapp/agent-summary', {
        method: 'PATCH',
        body: { automatedMessageEnabled: nextEnabled },
      });
      await agentRes.refresh();
    } catch (e: any) {
      Alert.alert('Update Failed', e?.message || 'Could not update Automated Message status.');
    } finally {
      setSavingToggle(false);
    }
  };

  const handleSaveAbilities = async () => {
    setSavingToggle(true);
    try {
      await apiRequest('/api/whatsapp/agent-summary', {
        method: 'PATCH',
        body: {
          mode: draftMode,
          scriptedMessage: draftScripted,
          respectBusinessHours: draftRespectHours,
        },
      });
      await agentRes.refresh();
      setAbilitiesModalOpen(false);
    } catch (e: any) {
      Alert.alert('Save Failed', e?.message || 'Could not save settings.');
    } finally {
      setSavingToggle(false);
    }
  };

  const handleDisconnect = () => {
    setMenuOpen(false);
    Alert.alert(
      'Disconnect Business Number?',
      `Your AI Agent will stop replying on ${data?.displayPhoneNumber || 'this number'} until you connect again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setDisconnecting(true);
              try {
                await apiRequest('/api/whatsapp/config?scope=all', { method: 'DELETE' });
                await agentRes.refresh();
              } catch (e: any) {
                Alert.alert('Disconnect Failed', e?.message || 'Could not disconnect number.');
              } finally {
                setDisconnecting(false);
              }
            })();
          },
        },
      ],
    );
  };

  const handleShareUrl = async (url?: string | null, label = 'WhatsApp Agent Link') => {
    if (!url) return;
    await Share.share({
      title: label,
      message: url,
      url,
    }).catch(() => {});
  };

  const isActive = Boolean(data?.connected && !data?.paused);

  return (
    <Screen
      title="WHATSAPP AGENT"
      subtitle="Enable your AI Agent to respond to messages sent to your WhatsApp account"
      showBack
      onRefresh={agentRes.refresh}
    >
      <ErrorNotice message={agentRes.error} retry={agentRes.refresh} />

      {agentRes.loading && !data ? (
        <Loading />
      ) : !data?.connected && data?.pendingActivation ? (
        <Card style={{ gap: 12 }}>
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={styles.cardHeading}>WhatsApp Setup Pending</Text>
              <View style={[styles.statusPill, { backgroundColor: '#FEF3C7' }]}>
                <Text style={[styles.statusPillText, { color: '#92400E' }]}>Setup Needed</Text>
              </View>
            </View>
          </View>
          <View style={styles.numberRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <View style={styles.avatarCircle}>
                <MaterialIcons name="person" size={20} color="#64748B" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.numberText} numberOfLines={1}>
                  {data.displayPhoneNumber || 'Pending Business Number'}
                </Text>
                <Text style={{ fontSize: 11.5, color: colors.muted }}>
                  Finish linking in Meta or disconnect to switch numbers (including Meta&apos;s free Virtual Number).
                </Text>
              </View>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              disabled={connecting}
              onPress={() => void handleQuickConnect()}
              style={[styles.primaryConnectBtn, { flex: 1, opacity: connecting ? 0.65 : 1 }]}
            >
              {connecting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <MaterialIcons name="add-link" size={18} color="#FFFFFF" />
              )}
              <Text style={styles.primaryConnectBtnText}>Finish Connection</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={disconnecting}
              onPress={handleDisconnect}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                borderWidth: 1,
                borderColor: '#FECACA',
                backgroundColor: '#FEF2F2',
                borderRadius: 12,
                paddingHorizontal: 14,
              }}
            >
              <MaterialIcons name="link-off" size={16} color="#DC2626" />
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#DC2626' }}>Disconnect</Text>
            </Pressable>
          </View>
        </Card>
      ) : !data?.connected ? (
        <Card style={{ gap: 12 }}>
          {/* Hero Banner matching Jotform Screenshot */}
          <View style={styles.waHeroBanner}>
            <View style={{ flex: 1, paddingRight: 8, justifyContent: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={styles.waBadgeIcon}>
                  <MaterialIcons name="chat" size={16} color="#FFFFFF" />
                </View>
                <Text style={{ fontSize: 18, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.2 }}>
                  WhatsApp
                </Text>
              </View>
              <Text style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.95)', lineHeight: 17.5, marginTop: 10, fontWeight: '500' }}>
                Provide 24/7 support by connecting your WhatsApp account.
              </Text>
            </View>

            {/* Right Phone Chat Mockup */}
            <View style={styles.phoneMockup}>
              <View style={styles.phoneMockupHeader}>
                <View style={{ width: 9, height: 9, borderRadius: 4.5, backgroundColor: '#25D366' }} />
                <Text style={{ fontSize: 7.5, fontWeight: '800', color: '#0F172A' }} numberOfLines={1}>
                  Support
                </Text>
              </View>
              <View style={{ padding: 5, gap: 4 }}>
                <View style={styles.mockBubbleOut}>
                  <Text style={styles.mockBubbleText}>Hi! I&apos;d like to book.</Text>
                </View>
                <View style={styles.mockBubbleIn}>
                  <Text style={styles.mockBubbleText}>Happy to help! Which day?</Text>
                </View>
                <View style={styles.mockBubbleOut}>
                  <Text style={styles.mockBubbleText}>Tomorrow at 11 AM</Text>
                </View>
              </View>
            </View>
          </View>

          {onboardingStep === 'choose' ? (
            <View style={{ gap: 10 }}>
              {(
                [
                  {
                    key: 'buy_number' as const,
                    title: 'Buy a Phone Number',
                    badge: ownedNumber ? ownedNumber.number : null,
                  },
                  {
                    key: 'existing_account' as const,
                    title: 'Connect Your Existing WhatsApp Account',
                    badge: null,
                  },
                ] as const
              ).map((opt) => {
                const active = onboardingChoice === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    onPress={() => setOnboardingChoice(opt.key)}
                    style={[styles.radioOptionCard, active ? styles.radioOptionCardActive : null]}
                  >
                    <View style={[styles.radioOuter, active ? styles.radioOuterActive : null]}>
                      {active ? <View style={styles.radioInner} /> : null}
                    </View>
                    <Text style={{ flex: 1, fontSize: 13.5, fontWeight: '600', color: '#1D2452' }}>
                      {opt.title}
                    </Text>
                    {opt.badge ? (
                      <View style={{ backgroundColor: '#ECFDF5', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 }}>
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#009F50' }}>{opt.badge}</Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  if (onboardingChoice === 'buy_number') {
                    setOnboardingStep('buy_number');
                    if (!ownedNumber && availableNumbers.length === 0) {
                      void handleSearchNumbers('US', '');
                    }
                  } else {
                    setOnboardingStep('connect_existing');
                  }
                }}
                style={styles.primaryConnectBtn}
              >
                <Text style={styles.primaryConnectBtnText}>Continue</Text>
              </Pressable>
            </View>
          ) : onboardingStep === 'buy_number' ? (
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <Pressable
                  onPress={() => setOnboardingStep('choose')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                >
                  <MaterialIcons name="arrow-back" size={16} color="#64748B" />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#64748B' }}>Back</Text>
                </Pressable>
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#1D2452' }}>
                  Buy a Phone Number
                </Text>
              </View>

              {ownedNumber ? (
                <View style={{ gap: 10 }}>
                  <View style={{ borderRadius: 10, borderWidth: 1, borderColor: '#BBF7D0', backgroundColor: '#F0FDF4', padding: 12, gap: 6 }}>
                    <View style={styles.rowBetween}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                        <MaterialIcons name="phone" size={16} color="#009F50" />
                        <Text selectable style={{ fontSize: 14, fontWeight: '800', color: '#0F172A' }}>
                          {ownedNumber.number}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <Pressable
                          onPress={() => void Share.share({ message: ownedNumber.number })}
                          style={styles.qrBtn}
                        >
                          <MaterialIcons name="share" size={13} color="#334155" />
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>Share</Text>
                        </Pressable>
                        <Pressable
                          disabled={releasingNumber}
                          onPress={handleReleaseNumber}
                          style={[styles.qrBtn, { borderColor: '#FECACA' }]}
                        >
                          <MaterialIcons name="delete-outline" size={14} color="#DC2626" />
                        </Pressable>
                      </View>
                    </View>
                    <Text style={{ fontSize: 11.5, color: '#475569', lineHeight: 16 }}>
                      Tap Link on WhatsApp below, choose Add a new phone number, enter {ownedNumber.number}, and pick Text message.
                    </Text>
                  </View>

                  <View style={{ borderRadius: 10, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#F8FAFC', padding: 12, gap: 6 }}>
                    <View style={styles.rowBetween}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1D2452' }}>
                        Incoming Meta SMS Code
                      </Text>
                      <Pressable onPress={() => void numbersRes.refresh()}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#2465D8' }}>Refresh SMS</Text>
                      </Pressable>
                    </View>
                    {ownedNumber.latestOtp ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FFFFFF', borderRadius: 8, borderWidth: 1, borderColor: '#BBF7D0', paddingHorizontal: 12, paddingVertical: 8 }}>
                        <View>
                          <Text selectable style={{ fontSize: 18, fontWeight: '900', letterSpacing: 2, color: '#009F50' }}>
                            {ownedNumber.latestOtp.formattedCode}
                          </Text>
                          <Text style={{ fontSize: 10, color: '#64748B' }}>
                            From {ownedNumber.latestOtp.from}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => void Share.share({ message: ownedNumber.latestOtp!.code })}
                          style={{ backgroundColor: '#009F50', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>Copy Code</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <Text style={{ fontSize: 11, color: '#64748B' }}>
                        Listening for incoming SMS on {ownedNumber.number}…
                      </Text>
                    )}
                  </View>

                  {connectError ? (
                    <View style={styles.errorBanner}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#991B1B' }}>{connectError}</Text>
                    </View>
                  ) : null}

                  <Pressable
                    accessibilityRole="button"
                    disabled={connecting}
                    onPress={() => void handleQuickConnect('cloud_api')}
                    style={[styles.primaryConnectBtn, connecting ? { opacity: 0.65 } : null]}
                  >
                    {connecting ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                    <Text style={styles.primaryConnectBtnText}>
                      {connecting ? 'Opening Meta Setup…' : 'Link on WhatsApp'}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(['US', 'CA', 'GB', 'AU'] as const).map((c) => {
                      const active = buyCountry === c;
                      return (
                        <Pressable
                          key={c}
                          onPress={() => {
                            setBuyCountry(c);
                            setBuyAreaCode('');
                            void handleSearchNumbers(c, '');
                          }}
                          style={{
                            flex: 1,
                            paddingVertical: 7,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: active ? '#2465D8' : '#E2E8F0',
                            backgroundColor: active ? '#EFF6FF' : '#FFFFFF',
                            alignItems: 'center',
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? '#2465D8' : '#475569' }}>
                            {c === 'US' ? 'US +1' : c === 'CA' ? 'CA +1' : c === 'GB' ? 'UK +44' : 'AU +61'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TextInput
                      value={buyAreaCode}
                      onChangeText={(t) => setBuyAreaCode(t.replace(/\D/g, ''))}
                      keyboardType="number-pad"
                      maxLength={5}
                      placeholder="Area code (e.g. 312)"
                      placeholderTextColor="#94A3B8"
                      style={[styles.textInputSingle, { flex: 1, backgroundColor: '#FFFFFF' }]}
                    />
                    <Pressable
                      disabled={searchingNumbers}
                      onPress={() => void handleSearchNumbers()}
                      style={{
                        paddingHorizontal: 14,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: '#CBD5E1',
                        backgroundColor: '#F8FAFC',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {searchingNumbers ? (
                        <ActivityIndicator size="small" color="#2465D8" />
                      ) : (
                        <MaterialIcons name="search" size={18} color="#334155" />
                      )}
                    </Pressable>
                  </View>

                  {buyError ? (
                    <View style={styles.errorBanner}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#991B1B' }}>{buyError}</Text>
                    </View>
                  ) : null}

                  {searchingNumbers ? (
                    <View style={{ paddingVertical: 16, alignItems: 'center', gap: 6 }}>
                      <ActivityIndicator size="small" color="#2465D8" />
                      <Text style={{ fontSize: 12, color: '#64748B' }}>Searching available numbers…</Text>
                    </View>
                  ) : availableNumbers.length > 0 ? (
                    <ScrollView style={{ maxHeight: 190 }} nestedScrollEnabled contentContainerStyle={{ gap: 6 }}>
                      {availableNumbers.map((item) => {
                        const active = selectedBuyNumber === item.phoneNumber;
                        const loc = [item.locality, item.region].filter(Boolean).join(', ') || item.isoCountry;
                        return (
                          <Pressable
                            key={item.phoneNumber}
                            onPress={() => setSelectedBuyNumber(item.phoneNumber)}
                            style={[styles.radioOptionCard, active ? styles.radioOptionCardActive : null, { paddingVertical: 9 }]}
                          >
                            <View style={[styles.radioOuter, active ? styles.radioOuterActive : null]}>
                              {active ? <View style={styles.radioInner} /> : null}
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={{ fontSize: 13, fontWeight: '700', color: '#1D2452' }}>
                                {item.phoneNumber}
                              </Text>
                              <Text style={{ fontSize: 10.5, color: '#64748B' }}>
                                {loc} · SMS &amp; Voice
                              </Text>
                            </View>
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#475569' }}>
                              ${item.monthlyCostUsd}/mo
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  ) : null}

                  <Pressable
                    accessibilityRole="button"
                    disabled={buyingNumber || !selectedBuyNumber}
                    onPress={() => void handleBuyNumber()}
                    style={[
                      styles.primaryConnectBtn,
                      buyingNumber || !selectedBuyNumber ? { opacity: 0.55 } : null,
                    ]}
                  >
                    {buyingNumber ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                    <Text style={styles.primaryConnectBtnText}>
                      {buyingNumber
                        ? 'Activating Number…'
                        : selectedBuyNumber
                          ? `Buy ${selectedBuyNumber}`
                          : 'Select a Number to Buy'}
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <Pressable
                  onPress={() => setOnboardingStep('choose')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                >
                  <MaterialIcons name="arrow-back" size={16} color="#64748B" />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#64748B' }}>Back</Text>
                </Pressable>
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#1D2452' }}>
                  Existing WhatsApp Account
                </Text>
              </View>

              {(
                [
                  {
                    key: 'cloud_api' as const,
                    title: 'Virtual / New Number (~60s)',
                    sub: 'Get a free Meta Virtual Number or connect an unlinked business number.',
                  },
                  {
                    key: 'coexistence' as const,
                    title: 'WhatsApp Business App',
                    sub: 'Keep using your mobile WhatsApp Business app alongside BGOS AI.',
                  },
                ] as const
              ).map((opt) => {
                const active = setupMode === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSetupMode(opt.key)}
                    style={[styles.radioOptionCard, active ? styles.radioOptionCardActive : null]}
                  >
                    <View style={[styles.radioOuter, active ? styles.radioOuterActive : null]}>
                      {active ? <View style={styles.radioInner} /> : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.ink }}>
                        {opt.title}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                        {opt.sub}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}

              {connectError ? (
                <View style={styles.errorBanner}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#991B1B' }}>{connectError}</Text>
                  {/(3441067|3441072|portfolio|business app)/i.test(connectError) ? (
                    <View style={{ gap: 6, marginTop: 4 }}>
                      <Text style={{ fontSize: 11, color: '#7F1D1D', lineHeight: 16 }}>
                        Release that number in Meta WhatsApp Manager, or go back and choose Buy a Phone Number for instant activation.
                      </Text>
                      <Pressable
                        onPress={() => void Linking.openURL('https://business.facebook.com/wa/manage/phone-numbers/')}
                        style={{ alignSelf: 'flex-start' }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#2465D8', textDecorationLine: 'underline' }}>
                          Open Meta WhatsApp Manager ↗
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ) : null}

              <Pressable
                accessibilityRole="button"
                disabled={connecting}
                onPress={() => void handleQuickConnect()}
                style={[styles.primaryConnectBtn, connecting ? { opacity: 0.65 } : null]}
              >
                {connecting ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                <Text style={styles.primaryConnectBtnText}>
                  {connecting ? 'Opening Meta Setup…' : 'Continue'}
                </Text>
              </Pressable>

              <View style={{ alignItems: 'center', paddingTop: 2 }}>
                <Pressable onPress={() => setManualModalOpen(true)}>
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.muted, textDecorationLine: 'underline' }}>
                    Manual Cloud API Setup
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
        </Card>
      ) : (
        <View style={{ gap: 14 }}>
          {/* Card 1: Connected Business Number (Jotform Style) */}
          <Card style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardHeading}>Connected Business Number</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="WhatsApp agent menu"
                onPress={() => setMenuOpen(true)}
                style={styles.iconSquareBtn}
              >
                <MaterialIcons name="more-vert" size={18} color="#475569" />
              </Pressable>
            </View>

            <View style={styles.numberRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={styles.avatarCircle}>
                  <MaterialIcons name="person" size={20} color="#64748B" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.numberText} numberOfLines={1}>
                    {data.displayPhoneNumber || 'Connected Number'}
                  </Text>
                  {data.verifiedName ? (
                    <Text style={{ fontSize: 11, color: colors.muted }} numberOfLines={1}>
                      {data.verifiedName} · {data.coexistenceMode ? 'App Coexistence' : 'Cloud API'}
                    </Text>
                  ) : null}
                </View>
              </View>

              <View
                style={[
                  styles.connectedPill,
                  { backgroundColor: isActive ? '#D9F99D' : '#FEF3C7' },
                ]}
              >
                <MaterialIcons
                  name={isActive ? 'check' : 'pause'}
                  size={13}
                  color={isActive ? '#1A2E05' : '#92400E'}
                />
                <Text
                  style={[
                    styles.connectedPillText,
                    { color: isActive ? '#1A2E05' : '#92400E' },
                  ]}
                >
                  {isActive ? 'Successfully Connected' : 'Paused'}
                </Text>
              </View>
            </View>
          </Card>

          {/* Card 2: Unified WhatsApp AI & 5-Pillar Growth */}
          <Card style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={styles.cardHeading}>WhatsApp AI &amp; Growth</Text>
                  <View
                    style={[
                      styles.activeTag,
                      {
                        backgroundColor: data.abilities.automatedMessageEnabled
                          ? '#DCFCE7'
                          : '#F1F5F9',
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: '800',
                        color: data.abilities.automatedMessageEnabled ? '#15803D' : '#475569',
                      }}
                    >
                      {[
                        data.abilities.automatedMessageEnabled,
                        growth?.locationButtonEnabled ?? true,
                        Boolean(growth?.qualification.enabled),
                        Boolean(growth?.leadAutoWelcome.enabled),
                        growth?.followUpEnabled ?? true,
                      ].filter(Boolean).length}{' '}
                      / 5 Active
                    </Text>
                  </View>
                </View>
                <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                  24×7 AI replies, location pin, lead filter, booking &amp; follow-ups
                </Text>
              </View>
              <Switch
                value={data.abilities.automatedMessageEnabled}
                disabled={savingToggle}
                onValueChange={(val) => void handleToggleAutomated(val)}
                trackColor={{ false: '#CBD5E1', true: '#16A34A' }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={{ height: 1, backgroundColor: colors.line }} />

            {/* Pillar 1: 24x7 Instant Reply */}
            <Pressable onPress={openAbilitiesModal} style={styles.pillarRow}>
              <View style={[styles.pillarIconBox, { backgroundColor: '#F0FDF4' }]}>
                <MaterialIcons name="bolt" size={19} color="#16A34A" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.pillarTitle}>24×7 Instant Reply</Text>
                <Text style={styles.pillarSub}>
                  {data.abilities.automatedMessageEnabled && !data.abilities.respectBusinessHours
                    ? 'Active 24×7 · Replies in ~2s'
                    : data.abilities.respectBusinessHours
                      ? 'Business hours only · Tap to set 24×7'
                      : 'Paused · Turn on switch above'}
                </Text>
              </View>
              <Text style={styles.pillarActionText}>Edit ›</Text>
            </Pressable>

            {/* Pillar 2: Exact Location Pin Button */}
            <View style={styles.pillarRow}>
              <View style={[styles.pillarIconBox, { backgroundColor: '#F0F9FF' }]}>
                <MaterialIcons name="location-on" size={19} color="#0284C7" />
              </View>
              <Pressable onPress={openFilterModal} style={{ flex: 1 }}>
                <Text style={styles.pillarTitle}>Location Pin &amp; Maps</Text>
                <Text style={styles.pillarSub} numberOfLines={1}>
                  {growth?.address || growth?.locationUrl
                    ? growth.address || 'Google Maps link set'
                    : 'Tap to add address & Maps link'}
                </Text>
              </Pressable>
              <Switch
                value={growth?.locationButtonEnabled ?? true}
                disabled={savingGrowth}
                onValueChange={(val) => void handlePatchGrowth({ locationButtonEnabled: val })}
                trackColor={{ false: '#CBD5E1', true: '#16A34A' }}
                thumbColor="#FFFFFF"
              />
            </View>

            {/* Pillar 3: Smart Lead Filter Questions */}
            <View style={styles.pillarRow}>
              <View style={[styles.pillarIconBox, { backgroundColor: '#F5F3FF' }]}>
                <MaterialIcons name="filter-alt" size={19} color="#7C3AED" />
              </View>
              <Pressable onPress={openFilterModal} style={{ flex: 1 }}>
                <Text style={styles.pillarTitle}>Smart Lead Filter</Text>
                <Text style={styles.pillarSub}>
                  Asks Requirement &amp; Budget · Tap to edit
                </Text>
              </Pressable>
              <Switch
                value={Boolean(growth?.qualification.enabled)}
                disabled={savingGrowth}
                onValueChange={(val) =>
                  void handlePatchGrowth({ qualification: { enabled: val } })
                }
                trackColor={{ false: '#CBD5E1', true: '#16A34A' }}
                thumbColor="#FFFFFF"
              />
            </View>

            {/* Pillar 4: Direct Catalog, Brochure & Slot Booking */}
            <Pressable
              onPress={() => router.push('/whatsapp-playbook' as any)}
              style={styles.pillarRow}
            >
              <View style={[styles.pillarIconBox, { backgroundColor: '#FFFBEB' }]}>
                <MaterialIcons name="event-available" size={19} color="#D97706" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.pillarTitle}>Catalog, Brochure &amp; Slots</Text>
                <Text style={styles.pillarSub}>
                  Menu, services &amp; WhatsApp slot booking
                </Text>
              </View>
              <Text style={styles.pillarActionText}>Manage ›</Text>
            </Pressable>

            {/* Pillar 4B: Train AI Persona & Knowledge Base */}
            <Pressable
              onPress={() => router.push('/agent-studio' as any)}
              style={styles.pillarRow}
            >
              <View style={[styles.pillarIconBox, { backgroundColor: '#EEF2FF' }]}>
                <MaterialIcons name="psychology" size={19} color="#4F46E5" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.pillarTitle}>Train AI Persona &amp; Knowledge</Text>
                <Text style={styles.pillarSub}>
                  Name, tone, guidelines, files, links &amp; Q&amp;A
                </Text>
              </View>
              <Text style={styles.pillarActionText}>Train ›</Text>
            </Pressable>

            {/* Pillar 5: Auto-Save & Follow-Ups */}
            <View style={styles.pillarRow}>
              <View style={[styles.pillarIconBox, { backgroundColor: '#ECFDF5' }]}>
                <MaterialIcons name="autorenew" size={19} color="#059669" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.pillarTitle}>Auto-Welcome &amp; Follow-Ups</Text>
                <Text style={styles.pillarSub}>
                  Auto-greet new leads &amp; nudge inactive chats
                </Text>
              </View>
              <Switch
                value={Boolean(growth?.leadAutoWelcome.enabled) && (growth?.followUpEnabled ?? true)}
                disabled={savingGrowth}
                onValueChange={(val) =>
                  void handlePatchGrowth({
                    leadAutoWelcome: { enabled: val, sendBrochure: true },
                    followUpEnabled: val,
                  })
                }
                trackColor={{ false: '#CBD5E1', true: '#16A34A' }}
                thumbColor="#FFFFFF"
              />
            </View>
          </Card>

          {/* Card 3: Share Agent & Embed Agent */}
          <Card style={{ gap: 14 }}>
            <View style={{ gap: 8 }}>
              <View>
                <Text style={styles.cardHeading}>Share Agent</Text>
                <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                  Share your agent via WhatsApp link
                </Text>
              </View>

              {data.waMeUrl ? (
                <>
                  <Pressable
                    onPress={() => void Linking.openURL(data.waMeUrl!)}
                    style={styles.linkInputBox}
                  >
                    <MaterialIcons name="link" size={16} color="#64748B" />
                    <Text style={{ fontSize: 12.5, color: '#334155', flex: 1 }} numberOfLines={1}>
                      {data.waMeUrl}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void handleShareUrl(data.waMeUrl, 'WhatsApp Agent Link')}
                    style={styles.copyGreenBtn}
                  >
                    <Text style={styles.copyGreenBtnText}>COPY &amp; SHARE LINK</Text>
                  </Pressable>
                </>
              ) : (
                <Text style={{ fontSize: 12, color: colors.muted }}>
                  WhatsApp share link will appear once your number finishes syncing.
                </Text>
              )}
            </View>

            <View style={{ height: 1, backgroundColor: colors.line }} />

            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/whatsapp-playbook' as any)}
              style={styles.rowBetween}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.cardHeading}>Sales & Booking Playbook</Text>
                <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                  Train Restaurant Menu, Salon Slots & Shopify/Woo Cart Flows
                </Text>
              </View>
              <View style={styles.iconSquareBtn}>
                <MaterialIcons name="chevron-right" size={20} color="#334155" />
              </View>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => setEmbedModalOpen(true)}
              style={styles.rowBetween}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.cardHeading}>Embed Agent</Text>
                <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                  Embed WhatsApp Agent in your website
                </Text>
              </View>
              <View style={styles.iconSquareBtn}>
                <MaterialIcons name="chevron-right" size={20} color="#334155" />
              </View>
            </Pressable>
          </Card>

          {/* Card 4: Agent Summary + View Conversations */}
          <Card style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardHeading}>Agent Summary</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/inbox?channel=whatsapp' as any)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#2563EB' }}>
                  View Conversations
                </Text>
                <MaterialIcons name="open-in-new" size={14} color="#2563EB" />
              </Pressable>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={styles.metricTile}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricValue}>{data.summary.contactsEngaged}</Text>
                </View>
                <Text style={styles.metricLabel}>Contacts Engaged</Text>
              </View>
              <View style={styles.metricTile}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricValue}>{data.summary.messagesSent}</Text>
                </View>
                <Text style={styles.metricLabel}>Messages Sent</Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={styles.metricTile}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricValue}>{data.summary.messagesDelivered}</Text>
                </View>
                <Text style={styles.metricLabel}>Messages Delivered</Text>
              </View>
              <View style={styles.metricTile}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricValue}>{data.summary.messageReadRate}%</Text>
                </View>
                <Text style={styles.metricLabel}>Message Read Rate</Text>
              </View>
            </View>
          </Card>

          {/* Card 5: WhatsApp Billing & Usage (Option A Customer-Direct) */}
          <Card style={{ gap: 12 }}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardHeading}>WhatsApp Billing &amp; Usage</Text>
                <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                  {billingUsage?.billingMode === 'bgos_managed'
                    ? 'BGOS Managed Credits'
                    : 'Customer-Owned WABA (Meta bills your card directly)'}
                </Text>
              </View>
              <View style={[styles.activeTag, { backgroundColor: '#DCFCE7' }]}>
                <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#15803D' }}>
                  ₹{billingUsage?.bgosMetaChargesCollected ?? 0} BGOS Fee
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={styles.metricTile}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricValue}>{billingUsage?.totalDelivered ?? 0}</Text>
                </View>
                <Text style={styles.metricLabel}>30d Delivered</Text>
              </View>
              <View style={styles.metricTile}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricValue}>{billingUsage?.breakdown.marketing ?? 0}</Text>
                </View>
                <Text style={styles.metricLabel}>Marketing</Text>
              </View>
              <View style={styles.metricTile}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricValue}>{billingUsage?.breakdown.service ?? 0}</Text>
                </View>
                <Text style={styles.metricLabel}>Service</Text>
              </View>
            </View>

            <Pressable
              onPress={() =>
                void Linking.openURL(
                  billingUsage?.metaBillingUrl ||
                    'https://business.facebook.com/billing_hub/payment_settings',
                )
              }
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                paddingVertical: 10,
                borderRadius: 10,
                backgroundColor: '#EFF6FF',
                borderWidth: 1,
                borderColor: '#BFDBFE',
              }}
            >
              <MaterialIcons name="credit-card" size={16} color="#1D4ED8" />
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#1D4ED8' }}>
                Add Payment Method in Meta Billing ↗
              </Text>
            </Pressable>
          </Card>

          {/* Card 6: 1-Click Automation Marketplace */}
          {recipes.length > 0 ? (
            <Card style={{ gap: 10 }}>
              <View>
                <Text style={styles.cardHeading}>1-Click Automation Marketplace</Text>
                <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                  Activate ready-made WhatsApp workflows for your business
                </Text>
              </View>
              {recipes.slice(0, 5).map((rec) => (
                <View key={rec.id} style={styles.pillarRow}>
                  <View style={[styles.pillarIconBox, { backgroundColor: '#F0FDF4' }]}>
                    <MaterialIcons name="auto-awesome" size={18} color="#16A34A" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pillarTitle}>{rec.name}</Text>
                    <Text style={styles.pillarSub} numberOfLines={2}>
                      {rec.description}
                    </Text>
                  </View>
                  {rec.installed ? (
                    <View style={[styles.activeTag, { backgroundColor: '#DCFCE7' }]}>
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#15803D' }}>
                        Active
                      </Text>
                    </View>
                  ) : (
                    <Pressable
                      disabled={installingRecipeId === rec.id}
                      onPress={async () => {
                        setInstallingRecipeId(rec.id);
                        try {
                          await apiRequest('/api/whatsapp/workflows', {
                            method: 'POST',
                            body: { templateId: rec.id, active: true },
                          });
                          await recipesRes.refresh();
                          Alert.alert('Activated', `${rec.name} is now active.`);
                        } catch (err) {
                          Alert.alert(
                            'Could not activate',
                            err instanceof Error ? err.message : 'Try again shortly.',
                          );
                        } finally {
                          setInstallingRecipeId(null);
                        }
                      }}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 8,
                        backgroundColor: '#16A34A',
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' }}>
                        {installingRecipeId === rec.id ? '…' : 'Activate'}
                      </Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </Card>
          ) : null}

          {/* Card 7: Multi-Step Drip & Win-Back Sequences */}
          {dripCampaigns.length > 0 ? (
            <Card style={{ gap: 10 }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardHeading}>Drip &amp; Win-Back Sequences</Text>
                  <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                    Auto-stops as soon as customer replies · {dripsRes.data?.enrollmentsCount ?? 0} active
                  </Text>
                </View>
              </View>
              {dripCampaigns.map((drip) => (
                <View key={drip.id} style={styles.pillarRow}>
                  <View style={[styles.pillarIconBox, { backgroundColor: '#FAF5FF' }]}>
                    <MaterialIcons name="schedule-send" size={18} color="#7C3AED" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pillarTitle}>{drip.name}</Text>
                    <Text style={styles.pillarSub}>
                      {drip.steps.map((s) => `Day ${s.dayOffset}`).join(' → ')}
                    </Text>
                  </View>
                  <Switch
                    value={drip.enabled}
                    disabled={savingDripId === drip.id}
                    onValueChange={async (val) => {
                      setSavingDripId(drip.id);
                      try {
                        await apiRequest('/api/whatsapp/drips', {
                          method: 'POST',
                          body: {
                            id: drip.id,
                            name: drip.name,
                            trigger: drip.trigger,
                            enabled: val,
                            steps: drip.steps,
                          },
                        });
                        await dripsRes.refresh();
                      } finally {
                        setSavingDripId(null);
                      }
                    }}
                    trackColor={{ false: '#CBD5E1', true: '#16A34A' }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              ))}
            </Card>
          ) : null}

          {/* Card 8: Meta WhatsApp Flows (Native Forms) */}
          <Card style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardHeading}>WhatsApp Flows (Native Forms)</Text>
                <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                  Collect leads &amp; bookings inside WhatsApp without leaving chat
                </Text>
              </View>
              <Pressable
                disabled={creatingFlow}
                onPress={async () => {
                  setCreatingFlow(true);
                  try {
                    await apiRequest('/api/whatsapp/flows', {
                      method: 'POST',
                      body: { name: 'Quick Inquiry Flow', categories: ['LEAD_GENERATION'] },
                    });
                    await flowsRes.refresh();
                    Alert.alert('Flow Created', 'Quick Inquiry Flow is ready on your WABA.');
                  } catch (err) {
                    Alert.alert('Error', err instanceof Error ? err.message : 'Could not create Flow.');
                  } finally {
                    setCreatingFlow(false);
                  }
                }}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 8,
                  backgroundColor: '#16A34A',
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' }}>
                  {creatingFlow ? '…' : '+ New Flow'}
                </Text>
              </Pressable>
            </View>
            {waFlows.length === 0 ? (
              <Text style={{ fontSize: 12, color: colors.muted }}>
                No Meta Flows yet. Tap + New Flow to create a native WhatsApp inquiry form.
              </Text>
            ) : (
              waFlows.slice(0, 4).map((fl) => (
                <View key={fl.id} style={styles.pillarRow}>
                  <View style={[styles.pillarIconBox, { backgroundColor: '#EFF6FF' }]}>
                    <MaterialIcons name="dynamic-form" size={18} color="#2563EB" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pillarTitle}>{fl.name}</Text>
                    <Text style={styles.pillarSub}>{fl.status}</Text>
                  </View>
                </View>
              ))
            )}
          </Card>

          {/* Card 9: Customer Referral Rewards */}
          <Card style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.cardHeading}>Referral Rewards</Text>
                <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                  {referralCfg?.rewardText || 'Customers invite friends via bgos.site link & earn rewards'}
                </Text>
              </View>
              <Switch
                value={Boolean(referralCfg?.enabled)}
                disabled={savingReferral}
                onValueChange={async (val) => {
                  setSavingReferral(true);
                  try {
                    await apiRequest('/api/whatsapp/referrals', {
                      method: 'PATCH',
                      body: { enabled: val },
                    });
                    await referralsRes.refresh();
                  } finally {
                    setSavingReferral(false);
                  }
                }}
                trackColor={{ false: '#CBD5E1', true: '#16A34A' }}
                thumbColor="#FFFFFF"
              />
            </View>
            {referralCfg?.referralUrl ? (
              <Pressable
                onPress={() =>
                  void Share.share({
                    message: referralCfg.inviteMessage,
                    url: referralCfg.referralUrl!,
                  })
                }
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: '#F0FDF4',
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  borderWidth: 1,
                  borderColor: '#BBF7D0',
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#15803D', flex: 1 }} numberOfLines={1}>
                  {referralCfg.referralUrl} ({referralCfg.referralsCount} clicks)
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#15803D', marginLeft: 8 }}>
                  Share ↗
                </Text>
              </Pressable>
            ) : null}
          </Card>
        </View>
      )}

      {!data?.connected ? (
        <Card style={{ gap: 10 }}>
          <Text style={styles.cardHeading}>Included with WhatsApp AI</Text>
          <Text style={{ fontSize: 12, color: colors.muted }}>
            Connect your number above to activate all 5 growth automations:
          </Text>
          {[
            { icon: 'bolt' as const, color: '#16A34A', bg: '#F0FDF4', title: '24×7 Instant Reply', sub: 'Replies in ~2 seconds day & night' },
            { icon: 'location-on' as const, color: '#0284C7', bg: '#F0F9FF', title: 'Catalog, Brochure & Location', sub: 'Clickable buttons with rates & Maps pin' },
            { icon: 'filter-alt' as const, color: '#7C3AED', bg: '#F5F3FF', title: 'Smart Lead Filter Questions', sub: 'Qualifies requirement & budget automatically' },
            { icon: 'event-available' as const, color: '#D97706', bg: '#FFFBEB', title: 'Direct Slot Booking', sub: 'Customers book appointments on WhatsApp' },
            { icon: 'autorenew' as const, color: '#059669', bg: '#ECFDF5', title: 'Auto-Save & Follow-Ups', sub: 'Saves contacts & re-engages old leads' },
          ].map((item) => (
            <View key={item.title} style={styles.pillarRow}>
              <View style={[styles.pillarIconBox, { backgroundColor: item.bg }]}>
                <MaterialIcons name={item.icon} size={18} color={item.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>{item.title}</Text>
                <Text style={{ fontSize: 11.5, color: colors.muted }}>{item.sub}</Text>
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      {/* Overflow ⋮ Actions Sheet */}
      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setMenuOpen(false)}>
          <View style={styles.actionSheet}>
            <Pressable
              style={styles.actionRow}
              onPress={() => {
                setMenuOpen(false);
                void handleToggleAutomated(Boolean(data?.paused));
              }}
            >
              <MaterialIcons name={data?.paused ? 'play-arrow' : 'pause'} size={20} color="#F8FAFC" />
              <Text style={styles.actionText}>{data?.paused ? 'Resume Agent' : 'Pause'}</Text>
            </Pressable>
            <Pressable
              style={styles.actionRow}
              onPress={() => {
                setMenuOpen(false);
                router.push('/agents?tab=train&section=knowledge' as any);
              }}
            >
              <MaterialIcons name="chat-bubble-outline" size={20} color="#F8FAFC" />
              <Text style={styles.actionText}>Knowledge Base</Text>
            </Pressable>
            <Pressable
              style={styles.actionRow}
              onPress={() => {
                setMenuOpen(false);
                router.push('/agents?tab=train&section=persona' as any);
              }}
            >
              <MaterialIcons name="person-outline" size={20} color="#F8FAFC" />
              <Text style={styles.actionText}>Agent Persona</Text>
            </Pressable>
            {data?.qrCodeDataUrl ? (
              <Pressable
                style={styles.actionRow}
                onPress={() => {
                  setMenuOpen(false);
                  setQrModalOpen(true);
                }}
              >
                <MaterialIcons name="qr-code-2" size={20} color="#F8FAFC" />
                <Text style={styles.actionText}>View QR Code</Text>
              </Pressable>
            ) : null}
            <Pressable
              style={styles.actionRow}
              onPress={() => void handleVerifyMetaConnection()}
            >
              <MaterialIcons name="verified-user" size={20} color="#F8FAFC" />
              <Text style={styles.actionText}>
                {verifyingRegister ? 'Verifying Meta…' : 'Verify & Register Number'}
              </Text>
            </Pressable>
            <Pressable
              disabled={disconnecting}
              style={[styles.actionRow, { borderTopWidth: 1, borderTopColor: '#334155' }]}
              onPress={handleDisconnect}
            >
              <MaterialIcons name="link-off" size={20} color="#FCA5A5" />
              <Text style={[styles.actionText, { color: '#FCA5A5' }]}>
                Disconnect Business Number
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* Automated Message Settings Modal */}
      <Modal
        visible={abilitiesModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAbilitiesModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.lightModal}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink }}>
              Automated Message Settings
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['ai', 'scripted'] as const).map((m) => (
                <Pressable
                  key={m}
                  onPress={() => setDraftMode(m)}
                  style={[
                    styles.modeChip,
                    draftMode === m ? { borderColor: '#009F50', backgroundColor: '#ECFDF5' } : null,
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: draftMode === m ? '#047857' : colors.muted,
                    }}
                  >
                    {m === 'ai' ? 'AI Replies' : 'Fixed Welcome'}
                  </Text>
                </Pressable>
              ))}
            </View>
            {draftMode === 'scripted' ? (
              <TextInput
                value={draftScripted}
                onChangeText={setDraftScripted}
                multiline
                numberOfLines={3}
                placeholder="Enter custom welcome message…"
                style={styles.textarea}
              />
            ) : null}
            <View style={styles.rowBetween}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.ink }}>
                Respect Business Hours
              </Text>
              <Switch value={draftRespectHours} onValueChange={setDraftRespectHours} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <Pressable onPress={() => setAbilitiesModalOpen(false)} style={styles.cancelBtn}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted }}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={savingToggle}
                onPress={() => void handleSaveAbilities()}
                style={styles.saveBtn}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#FFFFFF' }}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Smart Lead Filter & Location Customize Modal */}
      <Modal
        visible={filterModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFilterModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.lightModal}>
            <View style={styles.rowBetween}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink }}>
                Lead Filter &amp; Location
              </Text>
              <Pressable onPress={() => setFilterModalOpen(false)}>
                <MaterialIcons name="close" size={20} color="#64748B" />
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 10 }}>
              <Text style={styles.fieldLabel}>Q1: Requirement Question</Text>
              <TextInput
                value={draftReqPrompt}
                onChangeText={setDraftReqPrompt}
                placeholder="What are you looking for today?"
                style={styles.modalInput}
              />
              <Text style={styles.fieldLabel}>Requirement Buttons (comma-separated, max 3)</Text>
              <TextInput
                value={draftReqOpts}
                onChangeText={setDraftReqOpts}
                placeholder="Demo / Consultation, Pricing & Packages, Book Service"
                style={styles.modalInput}
              />

              <Text style={styles.fieldLabel}>Q2: Budget Filter Question</Text>
              <TextInput
                value={draftBudgetPrompt}
                onChangeText={setDraftBudgetPrompt}
                placeholder="What is your approximate budget range?"
                style={styles.modalInput}
              />
              <Text style={styles.fieldLabel}>Budget Buttons (comma-separated, max 3)</Text>
              <TextInput
                value={draftBudgetOpts}
                onChangeText={setDraftBudgetOpts}
                placeholder="Under ₹10k, ₹10k – ₹50k, ₹50k+"
                style={styles.modalInput}
              />

              <Text style={styles.fieldLabel}>Business Address (for Location Button)</Text>
              <TextInput
                value={draftLocationAddr}
                onChangeText={setDraftLocationAddr}
                placeholder="Shop 12, MG Road, Pune"
                style={styles.modalInput}
              />
              <Text style={styles.fieldLabel}>Google Maps URL (optional)</Text>
              <TextInput
                value={draftLocationUrl}
                onChangeText={setDraftLocationUrl}
                placeholder="https://maps.google.com/?q=..."
                autoCapitalize="none"
                style={styles.modalInput}
              />
            </ScrollView>

            <Pressable
              onPress={() => void handleSaveFilterModal()}
              disabled={savingGrowth}
              style={[styles.copyGreenBtn, savingGrowth && { opacity: 0.6 }]}
            >
              {savingGrowth ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.copyGreenBtnText}>SAVE &amp; ENABLE FILTER</Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Embed Agent Modal */}
      <Modal
        visible={embedModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setEmbedModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.lightModal}>
            <View style={styles.rowBetween}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink }}>
                Embed Agent in Website
              </Text>
              <Pressable onPress={() => setEmbedModalOpen(false)}>
                <MaterialIcons name="close" size={20} color="#64748B" />
              </Pressable>
            </View>
            <Text style={{ fontSize: 12, color: colors.muted }}>
              Paste this script before &lt;/body&gt; on your website to enable your AI &amp; WhatsApp widget:
            </Text>
            <View style={styles.codeBlock}>
              <Text style={styles.codeText}>{data?.agent.embedScript || ''}</Text>
            </View>
            <Pressable
              onPress={() => void handleShareUrl(data?.agent.embedScript, 'BGOS Website Embed Script')}
              style={styles.copyGreenBtn}
            >
              <Text style={styles.copyGreenBtnText}>SHARE / COPY EMBED CODE</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* QR Code Modal */}
      <Modal
        visible={qrModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setQrModalOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setQrModalOpen(false)}>
          <View style={[styles.lightModal, { alignItems: 'center' }]}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: colors.ink }}>
              WhatsApp Agent QR
            </Text>
            {data?.qrCodeDataUrl ? (
              <Image
                source={{ uri: data.qrCodeDataUrl }}
                style={{ width: 200, height: 200, borderRadius: 12 }}
              />
            ) : null}
            <Pressable
              onPress={() => void handleShareUrl(data?.waMeUrl, 'WhatsApp Link')}
              style={[styles.copyGreenBtn, { width: '100%' }]}
            >
              <Text style={styles.copyGreenBtnText}>SHARE WHATSAPP LINK</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
      {/* Manual Cloud API Modal */}
      <Modal
        visible={manualModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setManualModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.lightModal}>
            <View style={styles.rowBetween}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink }}>
                Manual Cloud API Setup
              </Text>
              <Pressable onPress={() => setManualModalOpen(false)}>
                <MaterialIcons name="close" size={20} color="#64748B" />
              </Pressable>
            </View>
            <TextInput
              value={manualPhone}
              onChangeText={setManualPhone}
              placeholder="Phone Number (e.g. +91 9876543210)"
              style={styles.textInputSingle}
            />
            <TextInput
              value={manualPhoneId}
              onChangeText={setManualPhoneId}
              placeholder="Meta Phone Number ID"
              style={styles.textInputSingle}
            />
            <TextInput
              value={manualWabaId}
              onChangeText={setManualWabaId}
              placeholder="WhatsApp Business Account (WABA) ID"
              style={styles.textInputSingle}
            />
            <TextInput
              value={manualToken}
              onChangeText={setManualToken}
              placeholder="Permanent Meta Access Token"
              secureTextEntry
              style={styles.textInputSingle}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <Pressable onPress={() => setManualModalOpen(false)} style={styles.cancelBtn}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted }}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={manualSaving}
                onPress={() => void handleSaveManualCloudApi()}
                style={styles.saveBtn}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#FFFFFF' }}>
                  {manualSaving ? 'Saving…' : 'Connect Number'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  waHeroBanner: {
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 0,
    backgroundColor: '#158A4F',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    overflow: 'hidden',
    minHeight: 132,
  },
  waBadgeIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  phoneMockup: {
    width: 112,
    height: 110,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderWidth: 2.5,
    borderBottomWidth: 0,
    borderColor: '#0F172A',
    backgroundColor: '#EFEAE2',
    overflow: 'hidden',
    alignSelf: 'flex-end',
  },
  phoneMockupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  mockBubbleOut: {
    alignSelf: 'flex-end',
    backgroundColor: '#D9FDD3',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 3,
    maxWidth: '88%',
  },
  mockBubbleIn: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 3,
    maxWidth: '90%',
  },
  mockBubbleText: {
    fontSize: 7,
    color: '#0F172A',
    lineHeight: 9.5,
  },
  radioOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  radioOptionCardActive: {
    borderColor: '#2465D8',
    backgroundColor: '#F8FAFF',
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterActive: {
    borderColor: '#2465D8',
  },
  radioInner: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#2465D8',
  },
  errorBanner: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    padding: 12,
  },
  connectedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  connectedPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  textInputSingle: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0F172A',
  },
  primaryConnectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#2465D8',
    paddingVertical: 13,
    borderRadius: 10,
  },
  primaryConnectBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardHeading: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.ink,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  iconSquareBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  avatarCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  qrBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  abilityIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeTag: {
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  linkInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  copyGreenBtn: {
    backgroundColor: '#6CC24A',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyGreenBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  metricTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
  },
  metricBox: {
    minWidth: 38,
    height: 38,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  metricValue: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  metricLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#334155',
    flex: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  actionSheet: {
    backgroundColor: '#1E293B',
    borderRadius: 14,
    overflow: 'hidden',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  actionText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '600',
  },
  lightModal: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    gap: 12,
  },
  modeChip: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  textarea: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    padding: 10,
    fontSize: 13,
    minHeight: 76,
    textAlignVertical: 'top',
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  saveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#009F50',
  },
  codeBlock: {
    backgroundColor: '#0F172A',
    borderRadius: 10,
    padding: 12,
  },
  codeText: {
    color: '#E2E8F0',
    fontSize: 11.5,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 13,
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
  },
  managePillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
  },
  pillarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
  },
  pillarIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillarTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  pillarSub: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 1,
  },
  pillarActionText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#16A34A',
    paddingHorizontal: 4,
  },
});

export default withProtectedRoute(WhatsAppAgentScreen);
