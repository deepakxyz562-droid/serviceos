import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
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

function WhatsAppAgentScreen() {
  const router = useRouter();
  const agentRes = useResource<WhatsAppAgentSummary>('/api/whatsapp/agent-summary');
  const data = agentRes.data;

  const [connecting, setConnecting] = useState(false);
  const [setupMode, setSetupMode] = useState<'cloud_api' | 'coexistence'>('cloud_api');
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

  const openAbilitiesModal = () => {
    setDraftMode(data?.abilities.mode || 'ai');
    setDraftScripted(data?.abilities.scriptedMessage || '');
    setDraftRespectHours(Boolean(data?.abilities.respectBusinessHours));
    setAbilitiesModalOpen(true);
  };

  const handleQuickConnect = async () => {
    if (connecting) return;
    setConnecting(true);
    setConnectError(null);
    try {
      const outcome = await connectSocialPlatform('whatsapp', {
        returnView: 'growth',
        next: '/whatsapp-agent',
        whatsappMode: setupMode,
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
        <Card style={{ gap: 14 }}>
          <View style={styles.waHeroBanner}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={styles.waBadgeIcon}>
                <MaterialIcons name="chat" size={24} color="#FFFFFF" />
              </View>
              <Text style={{ fontSize: 22, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.3 }}>
                WhatsApp
              </Text>
            </View>
            <Text style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.92)', lineHeight: 19, marginTop: 10 }}>
              Provide 24/7 customer support &amp; bookings by connecting your WhatsApp account.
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
                title: 'Connect Existing WhatsApp Business App',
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
                    Release that number in Meta WhatsApp Manager (or on the WhatsApp Business mobile app under Settings → Account → Business Platform), or choose a Meta Virtual Number.
                  </Text>
                  <Pressable
                    onPress={() => void Linking.openURL('https://business.facebook.com/wa/manage/phone-numbers/')}
                    style={{ alignSelf: 'flex-start' }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1D4ED8', textDecorationLine: 'underline' }}>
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
            {connecting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <MaterialIcons name="arrow-forward" size={18} color="#FFFFFF" />
            )}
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

          {/* Card 2: Agent Abilities */}
          <Card style={{ gap: 12 }}>
            <Text style={styles.cardHeading}>Agent Abilities</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={styles.abilityIconBox}>
                  <MaterialIcons name="smart-toy" size={20} color="#475569" />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.ink }}>
                      Automated Message
                    </Text>
                    <View
                      style={[
                        styles.activeTag,
                        {
                          backgroundColor: data.abilities.automatedMessageEnabled
                            ? '#6CC24A'
                            : '#CBD5E1',
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 10.5,
                          fontWeight: '800',
                          color: data.abilities.automatedMessageEnabled ? '#FFFFFF' : '#334155',
                        }}
                      >
                        {data.abilities.automatedMessageEnabled ? 'Active' : 'Paused'}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 11.5, color: colors.muted, marginTop: 2 }}>
                    Send automated messages when you receive a message
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={openAbilitiesModal}
                  style={styles.iconSquareBtn}
                >
                  <MaterialIcons name="settings" size={17} color="#475569" />
                </Pressable>
                <Switch
                  value={data.abilities.automatedMessageEnabled}
                  disabled={savingToggle}
                  onValueChange={(val) => void handleToggleAutomated(val)}
                  trackColor={{ false: '#CBD5E1', true: '#2563EB' }}
                  thumbColor="#FFFFFF"
                />
              </View>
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
        </View>
      )}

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
    borderRadius: 14,
    padding: 18,
    backgroundColor: '#3D8266',
  },
  waBadgeIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#25D366',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOptionCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
  },
  radioOptionCardActive: {
    borderColor: '#009F50',
    backgroundColor: '#ECFDF5',
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  radioOuterActive: {
    borderColor: '#009F50',
  },
  radioInner: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#009F50',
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
    backgroundColor: '#009F50',
    paddingVertical: 12,
    borderRadius: 12,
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
});

export default withProtectedRoute(WhatsAppAgentScreen);
