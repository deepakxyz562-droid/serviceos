import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Screen, Card, ErrorNotice, Loading, colors } from '../src/components/ui';
import { apiRequest } from '../src/lib/api';
import { API_BASE_URL } from '../src/lib/constants';
import { withProtectedRoute } from '../src/components/navigation/protected-route';

interface CrmConnRow {
  id: string;
  provider: string;
  status: string;
  storeUrl?: string | null;
}

function ConnectorsScreen() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agent, setAgent] = useState<any>(null);
  const [crmConns, setCrmConns] = useState<CrmConnRow[]>([]);
  const [activeKey, setActiveKey] = useState<string>(section || 'wordpress');

  // WordPress & WooCommerce state
  const [wpUrl, setWpUrl] = useState('');
  const [verifyingWp, setVerifyingWp] = useState(false);
  const [wooUrl, setWooUrl] = useState('');
  const [wooKey, setWooKey] = useState('');
  const [wooSecret, setWooSecret] = useState('');
  const [syncingWoo, setSyncingWoo] = useState(false);

  // Shopify state
  const [shopDomain, setShopDomain] = useState('');
  const [shopToken, setShopToken] = useState('');
  const [syncingShop, setSyncingShop] = useState(false);

  // Calendly / Booking state
  const [verifyingBooking, setVerifyingBooking] = useState(false);

  // CRM token state
  const [crmToken, setCrmToken] = useState('');
  const [crmInstanceUrl, setCrmInstanceUrl] = useState('');
  const [connectingCrm, setConnectingCrm] = useState(false);

  // Webhook & REST API test state
  const [testingWebhook, setTestingWebhook] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [agentsRes, connRes] = await Promise.all([
        apiRequest<{ agents?: any[] }>('/api/forms/agents'),
        apiRequest<{ connections?: CrmConnRow[] }>('/api/integrations/hubspot/action').catch(() => ({
          connections: [],
        })),
      ]);
      const primary = Array.isArray(agentsRes?.agents) ? agentsRes.agents[0] : null;
      if (primary) {
        setAgent(primary);
        setShopDomain(primary?.channels?.shopify?.shopDomain || '');
      }
      setCrmConns(Array.isArray(connRes?.connections) ? connRes.connections : []);
    } catch (err: any) {
      setError(err?.message || 'Could not load connectors');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const saveAgentPatch = async (nextAgent: any, successMsg = 'Connector settings saved.') => {
    if (!nextAgent?.id) {
      Alert.alert('Setup Needed', 'Create or open your AI Assistant first before saving connectors.');
      return;
    }
    try {
      setSaving(true);
      const res = await apiRequest<{ agent: any }>('/api/forms/agents', {
        method: 'POST',
        body: {
          id: nextAgent.id,
          name: nextAgent.name || 'AI Assistant',
          channels: nextAgent.channels,
          skillsConfig: nextAgent.skillsConfig,
        },
      });
      if (res?.agent) setAgent(res.agent);
      Alert.alert('Saved', successMsg);
    } catch (err: any) {
      Alert.alert('Save Failed', err?.message || 'Could not save connector settings');
    } finally {
      setSaving(false);
    }
  };

  const bookingCfg = agent?.skillsConfig?.appointmentBooking || { enabled: true, provider: 'bgos' };
  const extSyncCfg = agent?.skillsConfig?.externalDataSync || { enabled: false };
  const crmCfg = agent?.channels?.crm || { enabled: true, provider: 'fieseros', autoCreateLead: true, syncNotes: true };
  const crmProvider = String(crmCfg.provider || 'fieseros').toLowerCase();
  const crmBadgeLabel = crmProvider === 'fieseros' ? 'BGOS' : crmProvider.toUpperCase();
  const embedOrigin = API_BASE_URL.replace(/\/+$/, '');
  const slugOrId = agent?.slug || agent?.id || 'your-agent';
  const wpSnippet = `add_action('wp_footer', function () {\n    ?>\n    <script src="${embedOrigin}/api/public/agents/${slugOrId}/embed.js" async></script>\n    <?php\n});`;

  const connectors = [
    {
      key: 'wordpress',
      title: 'WordPress & WooCommerce',
      subtitle: 'PHP/WPCode snippet & store catalog sync',
      badge: 'Ready',
      icon: 'public' as const,
      bg: '#E0F2FE',
      color: '#0369A1',
    },
    {
      key: 'calendly',
      title: 'Calendly & Google Calendar',
      subtitle: 'Live appointment booking & slot picker',
      badge: bookingCfg.provider === 'calendly' ? 'Calendly' : bookingCfg.provider === 'calcom' ? 'Cal.com' : 'Built-in',
      icon: 'event' as const,
      bg: '#DBEAFE',
      color: '#1D4ED8',
    },
    {
      key: 'shopify',
      title: 'Shopify Store & Catalog',
      subtitle: 'Sync products, pricing & inventory',
      badge: agent?.channels?.shopify?.shopDomain ? 'Synced' : 'Connect',
      icon: 'shopping-bag' as const,
      bg: '#D1FAE5',
      color: '#047857',
    },
    {
      key: 'crm',
      title: 'CRM (BGOS, HubSpot, Salesforce)',
      subtitle: 'Auto-create leads & sync transcripts',
      badge: crmBadgeLabel,
      icon: 'layers' as const,
      bg: '#E0E7FF',
      color: '#4338CA',
    },
    {
      key: 'api_webhook',
      title: 'Custom API, Webhook & Zapier',
      subtitle: 'Safe backend & external data bridge',
      badge: extSyncCfg.enabled ? 'Connected' : 'Configure',
      icon: 'tune' as const,
      bg: '#FEF3C7',
      color: '#B45309',
    },
  ];

  const hubspotConnected = crmConns.some((c) => c.provider === 'hubspot' && c.status === 'connected');
  const salesforceConnected = crmConns.some((c) => c.provider === 'salesforce' && c.status === 'connected');

  return (
    <Screen
      title="PLATFORM & DATA CONNECTORS"
      subtitle="Sync your website, calendar, store catalog & CRM"
      showBack
      onRefresh={loadAll}
    >
      <ErrorNotice message={error} retry={loadAll} />
      {loading ? (
        <Loading />
      ) : (
        <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
          <Card style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.heading}>5 Connectors</Text>
              <Text style={styles.muted}>Tap any connector below to configure</Text>
            </View>
            {connectors.map((c) => {
              const selected = activeKey === c.key;
              return (
                <Pressable
                  key={c.key}
                  onPress={() => setActiveKey(c.key)}
                  style={[styles.connRow, selected && styles.connRowActive]}
                >
                  <View style={[styles.iconBox, { backgroundColor: c.bg }]}>
                    <MaterialIcons name={c.icon} size={18} color={c.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.connTitle}>{c.title}</Text>
                    <Text style={styles.connSub}>{c.subtitle}</Text>
                  </View>
                  <View style={styles.badgePill}>
                    <Text style={styles.badgeText}>{c.badge}</Text>
                  </View>
                  <MaterialIcons name="chevron-right" size={18} color="#64748B" />
                </Pressable>
              );
            })}
          </Card>

          {activeKey === 'wordpress' && (
            <Card style={styles.card}>
              <Text style={styles.heading}>WordPress & WooCommerce</Text>
              <Text style={styles.label}>1-Click WPCode / functions.php Snippet</Text>
              <TextInput style={[styles.input, styles.codeInput]} multiline editable={false} value={wpSnippet} />
              <Pressable
                onPress={() => void Share.share({ message: wpSnippet, title: 'WordPress AI Widget Snippet' })}
                style={styles.secondaryBtn}
              >
                <Text style={styles.secondaryBtnText}>Share / Copy WordPress Snippet</Text>
              </Pressable>

              <Text style={[styles.label, { marginTop: 6 }]}>Verify Live WordPress Embed</Text>
              <TextInput
                style={styles.input}
                placeholder="https://your-wordpress-site.com"
                value={wpUrl}
                onChangeText={setWpUrl}
                autoCapitalize="none"
              />
              <Pressable
                disabled={verifyingWp}
                onPress={async () => {
                  if (!wpUrl.trim()) {
                    Alert.alert('Required', 'Enter your WordPress site URL first');
                    return;
                  }
                  setVerifyingWp(true);
                  try {
                    const res = await apiRequest<{ ok: boolean; error?: string }>(
                      '/api/integrations/test-webhook',
                      {
                        method: 'POST',
                        body: { wordpressUrl: wpUrl.trim(), agentSlugOrId: slugOrId },
                      },
                    );
                    Alert.alert(
                      res.ok ? 'Embed Verified' : 'Not Detected',
                      res.ok ? 'BGOS widget script detected on your WordPress site!' : res.error || 'Not found',
                    );
                  } catch (e: any) {
                    Alert.alert('Check Failed', e?.message || 'Could not reach WordPress URL');
                  } finally {
                    setVerifyingWp(false);
                  }
                }}
                style={styles.primaryBtn}
              >
                {verifyingWp ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.primaryBtnText}>Verify WordPress Site</Text>}
              </Pressable>

              <Text style={[styles.label, { marginTop: 8 }]}>Sync WooCommerce Store Catalog</Text>
              <TextInput
                style={styles.input}
                placeholder="https://your-woostore.com"
                value={wooUrl}
                onChangeText={setWooUrl}
                autoCapitalize="none"
              />
              <TextInput
                style={styles.input}
                placeholder="Consumer Key (ck_... optional)"
                value={wooKey}
                onChangeText={setWooKey}
                autoCapitalize="none"
              />
              <TextInput
                style={styles.input}
                placeholder="Consumer Secret (cs_... optional)"
                value={wooSecret}
                onChangeText={setWooSecret}
                secureTextEntry
                autoCapitalize="none"
              />
              <Pressable
                disabled={syncingWoo}
                onPress={async () => {
                  if (!wooUrl.trim()) {
                    Alert.alert('Required', 'Enter WooCommerce Store URL');
                    return;
                  }
                  setSyncingWoo(true);
                  try {
                    const res = await apiRequest<{ syncedCount?: number; count?: number }>(
                      '/api/ecommerce/woocommerce/sync',
                      {
                        method: 'POST',
                        body: {
                          agentId: agent?.id,
                          siteUrl: wooUrl.trim(),
                          consumerKey: wooKey.trim() || undefined,
                          consumerSecret: wooSecret.trim() || undefined,
                        },
                      },
                    );
                    Alert.alert('Synced', `Synced ${res?.syncedCount || res?.count || 0} WooCommerce products!`);
                  } catch (e: any) {
                    Alert.alert('Sync Failed', e?.message || 'WooCommerce sync error');
                  } finally {
                    setSyncingWoo(false);
                  }
                }}
                style={styles.primaryBtn}
              >
                {syncingWoo ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.primaryBtnText}>Sync WooCommerce Products</Text>}
              </Pressable>
            </Card>
          )}

          {activeKey === 'calendly' && (
            <Card style={styles.card}>
              <Text style={styles.heading}>Calendly & Google Calendar</Text>
              <View style={styles.rowBetween}>
                <Text style={styles.label}>Enable Appointment Booking</Text>
                <Switch
                  value={Boolean(bookingCfg.enabled)}
                  onValueChange={(val) =>
                    setAgent((prev: any) => ({
                      ...prev,
                      skillsConfig: {
                        ...(prev?.skillsConfig || {}),
                        appointmentBooking: { ...bookingCfg, enabled: val },
                      },
                    }))
                  }
                  trackColor={{ false: '#CBD5E1', true: '#059669' }}
                />
              </View>

              <View style={styles.pillGrid}>
                {[
                  { id: 'bgos', label: 'BGOS Calendar' },
                  { id: 'calendly', label: 'Calendly' },
                  { id: 'calcom', label: 'Cal.com' },
                  { id: 'google_calendar', label: 'Google Calendar' },
                ].map((p) => {
                  const active = (bookingCfg.provider || 'bgos') === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      onPress={() =>
                        setAgent((prev: any) => ({
                          ...prev,
                          skillsConfig: {
                            ...(prev?.skillsConfig || {}),
                            appointmentBooking: { ...bookingCfg, provider: p.id },
                          },
                        }))
                      }
                      style={[styles.choiceBtn, active && styles.choiceBtnActive]}
                    >
                      <Text style={[styles.choiceText, active && { color: '#065F46' }]}>{p.label}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {(bookingCfg.provider || 'bgos') !== 'bgos' && (
                <>
                  <Text style={styles.label}>Booking Link URL</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="https://calendly.com/your-business/30min"
                    value={bookingCfg.bookingUrl || ''}
                    onChangeText={(txt) =>
                      setAgent((prev: any) => ({
                        ...prev,
                        skillsConfig: {
                          ...(prev?.skillsConfig || {}),
                          appointmentBooking: { ...bookingCfg, bookingUrl: txt },
                        },
                      }))
                    }
                    autoCapitalize="none"
                  />
                  <Pressable
                    disabled={verifyingBooking}
                    onPress={async () => {
                      const u = String(bookingCfg.bookingUrl || '').trim();
                      if (!u) {
                        Alert.alert('Required', 'Enter your booking URL first');
                        return;
                      }
                      setVerifyingBooking(true);
                      try {
                        const res = await apiRequest<{ ok: boolean; checks?: any[]; error?: string }>(
                          '/api/integrations/test-webhook',
                          { method: 'POST', body: { bookingUrl: u } },
                        );
                        Alert.alert(
                          res.ok ? 'Link Verified' : 'Link Unreachable',
                          res.ok ? `Booking URL reachable (${res.checks?.[0]?.latencyMs ?? 0}ms)` : res.error || 'Error',
                        );
                      } catch (e: any) {
                        Alert.alert('Verification Error', e?.message || 'Could not reach booking URL');
                      } finally {
                        setVerifyingBooking(false);
                      }
                    }}
                    style={styles.secondaryBtn}
                  >
                    {verifyingBooking ? <ActivityIndicator size="small" color="#0F766E" /> : <Text style={styles.secondaryBtnText}>Verify Booking Link</Text>}
                  </Pressable>
                </>
              )}

              <Pressable
                disabled={saving}
                onPress={() => void saveAgentPatch(agent, 'Calendar booking settings saved.')}
                style={styles.primaryBtn}
              >
                {saving ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.primaryBtnText}>Save Calendar Settings</Text>}
              </Pressable>
            </Card>
          )}

          {activeKey === 'shopify' && (
            <Card style={styles.card}>
              <Text style={styles.heading}>Shopify Store & Catalog</Text>
              <Text style={styles.label}>Shopify Domain</Text>
              <TextInput
                style={styles.input}
                placeholder="mystore.myshopify.com"
                value={shopDomain}
                onChangeText={setShopDomain}
                autoCapitalize="none"
              />
              <Text style={styles.label}>Admin Access Token (optional if public)</Text>
              <TextInput
                style={styles.input}
                placeholder="shpat_xxxxxxxxxxxxxxxxxxxxx"
                value={shopToken}
                onChangeText={setShopToken}
                secureTextEntry
                autoCapitalize="none"
              />
              <Pressable
                disabled={syncingShop}
                onPress={async () => {
                  if (!shopDomain.trim()) {
                    Alert.alert('Required', 'Enter your Shopify store domain first');
                    return;
                  }
                  setSyncingShop(true);
                  try {
                    const res = await apiRequest<{ count?: number; syncedCount?: number }>(
                      '/api/ecommerce/shopify/sync',
                      {
                        method: 'POST',
                        body: {
                          agentId: agent?.id,
                          storeUrl: shopDomain.trim(),
                          accessToken: shopToken.trim() || undefined,
                        },
                      },
                    );
                    const total = res?.syncedCount ?? res?.count ?? 0;
                    const updatedAgent = {
                      ...agent,
                      channels: {
                        ...(agent?.channels || {}),
                        shopify: {
                          ...(agent?.channels?.shopify || {}),
                          enabled: true,
                          shopDomain: shopDomain.trim(),
                          productCount: total,
                          lastSyncAt: new Date().toISOString(),
                        },
                      },
                    };
                    setAgent(updatedAgent);
                    Alert.alert('Synced', `Synced ${total} Shopify products!`);
                  } catch (e: any) {
                    Alert.alert('Sync Error', e?.message || 'Shopify sync failed');
                  } finally {
                    setSyncingShop(false);
                  }
                }}
                style={styles.primaryBtn}
              >
                {syncingShop ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.primaryBtnText}>Sync Shopify Catalog</Text>}
              </Pressable>
            </Card>
          )}

          {activeKey === 'crm' && (
            <Card style={styles.card}>
              <Text style={styles.heading}>CRM (BGOS, HubSpot, Salesforce)</Text>
              <View style={styles.pillGrid}>
                {[
                  { id: 'fieseros', label: 'BGOS CRM' },
                  { id: 'hubspot', label: hubspotConnected ? 'HubSpot ✓' : 'HubSpot' },
                  { id: 'salesforce', label: salesforceConnected ? 'Salesforce ✓' : 'Salesforce' },
                ].map((c) => {
                  const active = crmProvider === c.id;
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() =>
                        setAgent((prev: any) => ({
                          ...prev,
                          channels: {
                            ...(prev?.channels || {}),
                            crm: { ...crmCfg, enabled: true, provider: c.id },
                          },
                        }))
                      }
                      style={[styles.choiceBtn, active && styles.choiceBtnActive]}
                    >
                      <Text style={[styles.choiceText, active && { color: '#065F46' }]}>{c.label}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {(crmProvider === 'hubspot' || crmProvider === 'salesforce') && (
                <View style={{ gap: 8 }}>
                  {crmProvider === 'salesforce' && (
                    <TextInput
                      style={styles.input}
                      placeholder="https://yourorg.my.salesforce.com"
                      value={crmInstanceUrl}
                      onChangeText={setCrmInstanceUrl}
                      autoCapitalize="none"
                    />
                  )}
                  <TextInput
                    style={styles.input}
                    placeholder={crmProvider === 'hubspot' ? 'HubSpot Private App Token' : 'Salesforce Access Token'}
                    value={crmToken}
                    onChangeText={setCrmToken}
                    secureTextEntry
                    autoCapitalize="none"
                  />
                  <Pressable
                    disabled={connectingCrm}
                    onPress={async () => {
                      if (!crmToken.trim()) {
                        Alert.alert('Required', 'Enter your CRM access token');
                        return;
                      }
                      setConnectingCrm(true);
                      try {
                        await apiRequest('/api/integrations/hubspot/action', {
                          method: 'POST',
                          body: {
                            action: 'connect_crm',
                            provider: crmProvider,
                            accessToken: crmToken.trim(),
                            instanceUrl: crmInstanceUrl.trim() || undefined,
                          },
                        });
                        setCrmToken('');
                        Alert.alert('Connected', `${crmProvider} CRM connected!`);
                        await loadAll();
                      } catch (e: any) {
                        Alert.alert('Connect Failed', e?.message || 'Could not save CRM credentials');
                      } finally {
                        setConnectingCrm(false);
                      }
                    }}
                    style={styles.secondaryBtn}
                  >
                    {connectingCrm ? <ActivityIndicator size="small" color="#0F766E" /> : <Text style={styles.secondaryBtnText}>Save {crmProvider} Credentials</Text>}
                  </Pressable>
                </View>
              )}

              <View style={styles.rowBetween}>
                <Text style={styles.label}>Auto-Create Lead in CRM</Text>
                <Switch
                  value={crmCfg.autoCreateLead !== false}
                  onValueChange={(val) =>
                    setAgent((prev: any) => ({
                      ...prev,
                      channels: {
                        ...(prev?.channels || {}),
                        crm: { ...crmCfg, autoCreateLead: val },
                      },
                    }))
                  }
                  trackColor={{ false: '#CBD5E1', true: '#059669' }}
                />
              </View>
              <View style={styles.rowBetween}>
                <Text style={styles.label}>Sync Notes & Transcripts</Text>
                <Switch
                  value={crmCfg.syncNotes !== false}
                  onValueChange={(val) =>
                    setAgent((prev: any) => ({
                      ...prev,
                      channels: {
                        ...(prev?.channels || {}),
                        crm: { ...crmCfg, syncNotes: val },
                      },
                    }))
                  }
                  trackColor={{ false: '#CBD5E1', true: '#059669' }}
                />
              </View>

              <Pressable
                disabled={saving}
                onPress={() => void saveAgentPatch(agent, 'CRM settings saved.')}
                style={styles.primaryBtn}
              >
                {saving ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.primaryBtnText}>Save CRM Preferences</Text>}
              </Pressable>
            </Card>
          )}

          {activeKey === 'api_webhook' && (
            <Card style={styles.card}>
              <Text style={styles.heading}>Custom API, Webhook & Zapier</Text>
              <View style={styles.rowBetween}>
                <Text style={styles.label}>Enable External Data Bridge</Text>
                <Switch
                  value={Boolean(extSyncCfg.enabled)}
                  onValueChange={(val) =>
                    setAgent((prev: any) => ({
                      ...prev,
                      skillsConfig: {
                        ...(prev?.skillsConfig || {}),
                        externalDataSync: { ...extSyncCfg, enabled: val },
                      },
                    }))
                  }
                  trackColor={{ false: '#CBD5E1', true: '#059669' }}
                />
              </View>
              <Text style={styles.label}>Outbound Webhook URL (Zapier / Make / n8n)</Text>
              <TextInput
                style={styles.input}
                placeholder="https://hooks.zapier.com/hooks/catch/..."
                value={extSyncCfg.webhookUrl || ''}
                onChangeText={(txt) =>
                  setAgent((prev: any) => ({
                    ...prev,
                    skillsConfig: {
                      ...(prev?.skillsConfig || {}),
                      externalDataSync: { ...extSyncCfg, webhookUrl: txt },
                    },
                  }))
                }
                autoCapitalize="none"
              />
              <Text style={styles.label}>Custom REST Lookup Endpoint</Text>
              <TextInput
                style={styles.input}
                placeholder="https://api.yourbusiness.com/v1/lookup"
                value={extSyncCfg.lookupEndpointUrl || ''}
                onChangeText={(txt) =>
                  setAgent((prev: any) => ({
                    ...prev,
                    skillsConfig: {
                      ...(prev?.skillsConfig || {}),
                      externalDataSync: { ...extSyncCfg, lookupEndpointUrl: txt },
                    },
                  }))
                }
                autoCapitalize="none"
              />
              <Text style={styles.label}>Bearer API Key</Text>
              <TextInput
                style={styles.input}
                placeholder="sk_live_..."
                value={extSyncCfg.lookupApiKey || ''}
                onChangeText={(txt) =>
                  setAgent((prev: any) => ({
                    ...prev,
                    skillsConfig: {
                      ...(prev?.skillsConfig || {}),
                      externalDataSync: { ...extSyncCfg, lookupApiKey: txt },
                    },
                  }))
                }
                secureTextEntry
                autoCapitalize="none"
              />
              <Pressable
                disabled={testingWebhook}
                onPress={async () => {
                  const wh = String(extSyncCfg.webhookUrl || '').trim();
                  const lk = String(extSyncCfg.lookupEndpointUrl || '').trim();
                  if (!wh && !lk) {
                    Alert.alert('Required', 'Enter a Webhook URL or Lookup API URL first');
                    return;
                  }
                  setTestingWebhook(true);
                  try {
                    const res = await apiRequest<{ ok: boolean; checks?: any[]; error?: string }>(
                      '/api/integrations/test-webhook',
                      {
                        method: 'POST',
                        body: {
                          webhookUrl: wh || undefined,
                          lookupEndpointUrl: lk || undefined,
                          lookupApiKey: String(extSyncCfg.lookupApiKey || '').trim() || undefined,
                        },
                      },
                    );
                    Alert.alert(
                      res.ok ? 'Connection Verified' : 'Test Failed',
                      res.ok
                        ? (res.checks || []).map((c) => `${c.target}: HTTP ${c.status} (${c.latencyMs}ms)`).join('\n')
                        : res.error || 'Could not reach endpoint',
                    );
                  } catch (e: any) {
                    Alert.alert('Test Failed', e?.message || 'Endpoint verification failed');
                  } finally {
                    setTestingWebhook(false);
                  }
                }}
                style={styles.secondaryBtn}
              >
                {testingWebhook ? <ActivityIndicator size="small" color="#0F766E" /> : <Text style={styles.secondaryBtnText}>Test Live Connection</Text>}
              </Pressable>
              <Pressable
                disabled={saving}
                onPress={() => void saveAgentPatch(agent, 'External API & Webhook settings saved.')}
                style={styles.primaryBtn}
              >
                {saving ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.primaryBtnText}>Save API & Webhook Settings</Text>}
              </Pressable>
            </Card>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

export default withProtectedRoute(ConnectorsScreen);

const styles = StyleSheet.create({
  container: { gap: 14, paddingBottom: 32 },
  card: { gap: 10 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  label: { fontSize: 12, fontWeight: '700', color: '#334155' },
  muted: { fontSize: 11.5, color: colors.muted },
  connRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  connRowActive: { borderColor: '#0F766E', backgroundColor: '#F0FDFA' },
  iconBox: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  connTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  connSub: { fontSize: 11, color: colors.muted, marginTop: 1 },
  badgePill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: { fontSize: 10.5, fontWeight: '700', color: '#334155' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    backgroundColor: '#FFFFFF',
    color: '#0F172A',
  },
  codeInput: { minHeight: 86, fontSize: 11, backgroundColor: '#F8FAFC' },
  pillGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choiceBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
  },
  choiceBtnActive: { borderColor: '#059669', backgroundColor: '#ECFDF5' },
  choiceText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  primaryBtn: {
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFF', fontSize: 13, fontWeight: '700' },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: '#99F6E4',
    backgroundColor: '#F0FDFA',
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { color: '#0F766E', fontSize: 12.5, fontWeight: '700' },
});
