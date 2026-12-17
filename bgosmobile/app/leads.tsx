import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import {
  Screen,
  Card,
  Field,
  Action,
  Avatar,
  Badge,
  Chip,
  Empty,
  ErrorNotice,
  Loading,
  SearchPill,
  ui,
  colors,
} from '../src/components/ui';
import { useResource } from '../src/hooks/use-resource';
import * as DocumentPicker from 'expo-document-picker';
import { apiRequest } from '../src/lib/api';
import { API_BASE_URL, WEB_URL } from '../src/lib/constants';
import { GroupPicker } from '../src/components/crm/group-picker';
import {
  formatLeadSourceLabel,
  leadLabels,
  leadStage,
  leadStages,
  matchesSmartLeadQueue,
  SMART_LEAD_QUEUE_LABELS,
  type SmartLeadQueue,
} from '../src/lib/leads';
import { withProtectedRoute } from '../src/components/navigation/protected-route';
import {
  COUNTRIES,
  CountryItem,
  buildMobileWaMeUrl,
  detectDeviceCountryAndTimezone,
  getCountryByCode,
} from '../src/lib/country-codes';
import type { BgosWorkspace } from '../src/types/bgos-contracts';

const LEAD_SOURCE_OPTIONS = [
  { id: 'Phone Call', label: 'Phone Call' },
  { id: 'WhatsApp', label: 'WhatsApp' },
  { id: 'Google Business', label: 'Google' },
  { id: 'Walk-in', label: 'Walk-in' },
  { id: 'Website', label: 'Website' },
  { id: 'Referral', label: 'Referral' },
] as const;

const PRIORITY_OPTIONS = [
  { id: 'low', label: 'Low', activeBg: '#F1F5F9', activeText: '#334155', border: '#CBD5E1' },
  { id: 'medium', label: 'Medium', activeBg: '#E8F8EF', activeText: '#009F50', border: '#86EFAC' },
  { id: 'high', label: 'High', activeBg: '#FFF1F0', activeText: '#BA3547', border: '#FDA4AF' },
] as const;

type Lead = {
  id: string;
  name: string;
  phone: string;
  email?: string;
  status: string;
  title?: string;
  serviceType?: string;
  source?: string;
  notesJson?: string;
  createdAt?: string;
};

type ServiceOption = {
  id: string;
  name: string;
  basePrice?: number | null;
};

export function LeadsView({ embedded = false }: { embedded?: boolean }) {
  const router = useRouter();
  const handledCreateParamRef = useRef(false);
  const params = useLocalSearchParams<{ create?: string; phone?: string; name?: string; notes?: string; source?: string }>();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [stage, setStage] = useState('all');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(params.create === '1');
  const [selected, setSelected] = useState<Lead | null>(null);

  const defaultCountry = useMemo(() => detectDeviceCountryAndTimezone().country, []);
  const [selectedCountry, setSelectedCountry] = useState<CountryItem>(defaultCountry);
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);

  const [name, setName] = useState(params.name || '');
  const [phone, setPhone] = useState(params.phone || '');
  const [email, setEmail] = useState('');
  const [service, setService] = useState('');
  const [estimatedValue, setEstimatedValue] = useState('');
  const [leadSource, setLeadSource] = useState<string>(params.source || 'Phone Call');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState(params.notes || '');
  const [moreDetails, setMoreDetails] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [matchedCustomer, setMatchedCustomer] = useState<string | null>(null);
  const [askForReview, setAskForReview] = useState(true);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [detailGroupIds, setDetailGroupIds] = useState<string[]>([]);
  const [savingDetailGroups, setSavingDetailGroups] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const workspaceRes = useResource<BgosWorkspace>('/api/bgos/workspace');
  const servicesRes = useResource<{ services: ServiceOption[] }>('/api/services?active=true&limit=25', 0, open);
  const reviewQueue = useResource<{
    businessName?: string;
    reviewLink?: string;
    items?: Array<{
      id: string;
      channel: string;
      phone: string;
      customerName: string;
      message: string;
      dueAt: string;
      sentAt: string | null;
      status: string;
    }>;
  }>('/api/reviews/request', 0, Boolean(selected || open));
  const tenantCurrency = workspaceRes.data?.billing?.currency || 'USD';

  useEffect(() => {
    const code = workspaceRes.data?.locale?.country;
    if (code) {
      setSelectedCountry(getCountryByCode(code));
    }
  }, [workspaceRes.data?.locale?.country]);

  const rawPhoneDigits = phone.replace(/\D/g, '');
  const hasExplicitPlus = phone.trim().startsWith('+');
  const invalidName = !name.trim();
  const invalidPhone = hasExplicitPlus
    ? rawPhoneDigits.length < 7 || rawPhoneDigits.length > 15
    : rawPhoneDigits.length < 7 || rawPhoneDigits.length > 13;
  const invalidEmail = Boolean(email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));

  const resetAddForm = () => {
    setName('');
    setPhone('');
    setEmail('');
    setService('');
    setEstimatedValue('');
    setLeadSource('Phone Call');
    setPriority('medium');
    setAddress('');
    setNotes('');
    setMatchedCustomer(null);
    setAttempted(false);
    setError(null);
    setMoreDetails(false);
    setAskForReview(true);
    setSelectedGroupIds([]);
  };

  const handleCloseAddLead = () => {
    if (busy) return;
    setOpen(false);
    resetAddForm();
    if (params.create === '1') {
      if (router.canGoBack?.()) {
        router.back();
      } else {
        router.replace('/(tabs)');
      }
    }
  };

  useEffect(() => {
    if (open) {
      setAttempted(false);
      setError(null);
      if (email || address || notes) setMoreDetails(true);
      setSavedNotice('');
    }
    // Only reset transient notice/flags when opening modal
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (params.create === '1' && !handledCreateParamRef.current) {
      handledCreateParamRef.current = true;
      if (params.phone) setPhone(params.phone);
      if (params.name) setName(params.name);
      if (params.notes) setNotes(params.notes);
      if (params.source) setLeadSource(params.source);
      setOpen(true);
    }
  }, [params.create, params.phone, params.name, params.notes, params.source]);

  // Subtle duplicate customer check when phone reaches 7+ digits
  useEffect(() => {
    if (!open || rawPhoneDigits.length < 7) {
      setMatchedCustomer(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest<{ customers?: Array<{ name?: string; phone?: string }> }>(
          `/api/customers?search=${encodeURIComponent(rawPhoneDigits.slice(-8))}&limit=3`
        );
        const match = (res?.customers || []).find((c) =>
          (c.phone || '').replace(/\D/g, '').endsWith(rawPhoneDigits.slice(-7))
        );
        setMatchedCustomer(match?.name || null);
      } catch {
        setMatchedCustomer(null);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [open, rawPhoneDigits]);

  const resource = useResource<{
    leads: Lead[];
    pagination?: { totalPages: number; total: number };
  }>(
    `/api/leads?compact=1&limit=20&page=${page}&search=${encodeURIComponent(query)}${
      stage === 'all' ? '' : `&status=${stage}`
    }`
  );

  async function create() {
    if (busy) return;
    setAttempted(true);
    if (invalidEmail) setMoreDetails(true);
    if (invalidName || invalidPhone || invalidEmail) return;
    setBusy(true);
    setError(null);
    const trimmedPhone = phone.trim();
    const formattedPhone = trimmedPhone.startsWith('+')
      ? trimmedPhone
      : `+${selectedCountry.callingCode}${rawPhoneDigits}`;
    const parsedValue = Number.parseFloat(estimatedValue) || 0;

    try {
      await apiRequest('/api/leads', {
        method: 'POST',
        body: {
          name: name.trim(),
          phone: formattedPhone,
          email: email.trim() || undefined,
          title: service.trim() || `${name.trim()} Inquiry`,
          serviceType: service.trim() || undefined,
          value: parsedValue > 0 ? parsedValue : undefined,
          priority,
          address: address.trim() || undefined,
          status: 'new_lead',
          source: leadSource || 'mobile_app',
          description: notes.trim() || undefined,
          groupIds: selectedGroupIds,
        },
      });

      // If Ask for Google Review is enabled, trigger review invite + scheduled follow-up
      if (askForReview) {
        try {
          await apiRequest('/api/reviews/request', {
            method: 'POST',
            body: {
              recipients: [[formattedPhone, name.trim()]],
              channel: 'whatsapp',
              source: 'crm_lead',
              saveToCustomers: true,
              saveToLeads: true,
            },
          });
          await reviewQueue.refresh();
        } catch {}
      }

      setSavedNotice(`${name.trim()} added to leads${askForReview ? ' & review request queued.' : '.'}`);
      setOpen(false);
      resetAddForm();
      await resource.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!selected?.id) {
      setDetailGroupIds([]);
      return;
    }
    let cancelled = false;
    apiRequest<{ groups?: Array<{ id: string }> }>(`/api/leads/${selected.id}`)
      .then((res) => {
        if (!cancelled && Array.isArray(res?.groups)) {
          setDetailGroupIds(res.groups.map((g) => g.id));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selected?.id]);

  async function saveLeadGroups(nextGroupIds: string[]) {
    setDetailGroupIds(nextGroupIds);
    if (!selected?.id) return;
    setSavingDetailGroups(true);
    try {
      await apiRequest(`/api/leads/${selected.id}`, {
        method: 'PUT',
        body: { groupIds: nextGroupIds },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update customer groups');
    } finally {
      setSavingDetailGroups(false);
    }
  }

  const selectedNormalizedDigits = (selected?.phone || '').replace(/\D/g, '');
  const selectedScheduledMessages = useMemo(() => {
    if (!selectedNormalizedDigits) return [];
    const items = reviewQueue.data?.items || [];
    return items.filter((item) => {
      const itemDigits = (item.phone || '').replace(/\D/g, '');
      return (
        itemDigits.endsWith(selectedNormalizedDigits.slice(-8)) ||
        selectedNormalizedDigits.endsWith(itemDigits.slice(-8))
      );
    });
  }, [selectedNormalizedDigits, reviewQueue.data?.items]);

  async function handleDeleteScheduledMessage(id: string) {
    setDeletingMessageId(id);
    try {
      await apiRequest(`/api/reviews/request?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      await reviewQueue.refresh();
      Alert.alert('Deleted', 'Scheduled review follow-up reminder cancelled.');
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not delete scheduled message');
    } finally {
      setDeletingMessageId(null);
    }
  }

  async function handleScheduleLeadReview(lead: Lead) {
    setBusy(true);
    try {
      await apiRequest('/api/reviews/request', {
        method: 'POST',
        body: {
          recipients: [[lead.phone, lead.name]],
          channel: 'whatsapp',
          source: 'crm_lead_detail',
          saveToCustomers: true,
          saveToLeads: true,
        },
      });
      await reviewQueue.refresh();
      Alert.alert('Review Drip Queued', `WhatsApp review invite & automated reminder queued for ${lead.name}.`);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not schedule review request');
    } finally {
      setBusy(false);
    }
  }

  async function updateStage(status: string) {
    if (!selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/leads/${selected.id}`, { method: 'PUT', body: { status } });
      setSelected({ ...selected, status });
      await resource.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function callLead(phoneNum: string) {
    Linking.openURL(`tel:${phoneNum.replace(/[^\d+]/g, '')}`).catch(() => {
      setError('Could not open dialer.');
    });
  }

  function whatsAppLead(phoneNum: string, leadName: string, customBody?: string) {
    const msg = customBody || `Hi ${leadName}, thank you for contacting us!`;
    const url = buildMobileWaMeUrl(phoneNum, msg, workspaceRes.data?.locale?.country);
    if (!url) {
      setError('Invalid phone number for WhatsApp.');
      return;
    }
    Linking.openURL(url).catch(() => {
      setError('Could not open WhatsApp.');
    });
  }

  function resolveShareLink(raw?: string | null): string | null {
    if (!raw || !raw.trim()) return null;
    const trimmed = raw.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `${WEB_URL.replace(/\/$/, '')}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
  }

  // ── Lead Import (CSV + Paste + Template Download) ──
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const SAMPLE_TEMPLATE_CSV = [
    'Name,Phone,Email,Source,Notes',
    'Rahul Sharma,+919876543210,rahul@example.com,Walk-in,Interested in annual maintenance plan',
    'Priya Verma,+919811122333,priya@example.com,WhatsApp,Requested callback this week',
  ].join('\n');

  const parsedImportLeads = useMemo(() => {
    const lines = importText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const out: Array<{ name: string; phone: string; email?: string; source?: string; notes?: string }> = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (i === 0 && /^name\s*[,;\t]/i.test(line)) continue;
      const parts = line.split(/[,;\t]/).map((s) => s.trim().replace(/^"|"$/g, ''));
      if (parts.length === 1) {
        const val = parts[0];
        if (!val) continue;
        out.push({ name: val, phone: val });
      } else {
        const [name, phone, email, source, notes] = parts;
        if (!name && !phone && !email) continue;
        out.push({
          name: name || phone || email || 'Lead',
          phone: phone || '',
          email: email || undefined,
          source: source || 'import',
          notes: notes || undefined,
        });
      }
    }
    return out.slice(0, 200);
  }, [importText]);

  async function handlePickCsv() {
    setImportError(null);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/comma-separated-values', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]?.uri) return;
      const fileResp = await fetch(res.assets[0].uri);
      const text = await fileResp.text();
      setImportText(text);
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Could not read CSV file.');
    }
  }

  function handleDownloadTemplate() {
    const templateUrl = `${API_BASE_URL.replace(/\/$/, '')}/api/leads/import/template`;
    Linking.openURL(templateUrl).catch(() => {
      void Share.share({
        title: 'leads-import-template.csv',
        message: SAMPLE_TEMPLATE_CSV,
      });
    });
  }

  async function handleImportSubmit() {
    if (parsedImportLeads.length === 0) {
      setImportError('Paste at least one lead or upload a CSV file first.');
      return;
    }
    setImportBusy(true);
    setImportError(null);
    try {
      const res = await apiRequest<{
        success?: boolean;
        importedCount?: number;
        skippedDuplicates?: number;
        message?: string;
      }>('/api/leads/import', {
        method: 'POST',
        body: { leads: parsedImportLeads },
      });
      setImportOpen(false);
      setImportText('');
      await resource.refresh();
      Alert.alert('Import Complete', res?.message || `Imported ${res?.importedCount ?? 0} leads.`);
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Failed to import leads.');
    } finally {
      setImportBusy(false);
    }
  }

  function sendBrochureOnWhatsApp(lead: Lead, linkType: 'brochure' | 'booking') {
    const links = workspaceRes.data?.links;
    const url =
      linkType === 'booking'
        ? resolveShareLink(links?.booking) || resolveShareLink(links?.profile)
        : resolveShareLink(links?.brochure) || resolveShareLink(links?.profile) || resolveShareLink(links?.booking);
    if (!url) {
      Alert.alert(
        linkType === 'booking' ? 'Booking Link Not Set' : 'Brochure Page Not Published',
        'Upload your Brochure PDF or enable your Digital Business Page in Setup / Tools first.',
      );
      return;
    }
    const biz = workspaceRes.data?.name || 'our team';
    const text =
      linkType === 'booking'
        ? `Hi ${lead.name}! You can check available slots with ${biz} and book online here: ${url}`
        : `Hi ${lead.name}! Here is ${biz}'s service brochure, pricing & details: ${url}`;
    whatsAppLead(lead.phone, lead.name, text);
  }

  const [smartQueue, setSmartQueue] = useState<SmartLeadQueue>('none');
  const rawLeadRows = resource.data?.leads || [];
  const leadRows = useMemo(
    () =>
      smartQueue === 'none'
        ? rawLeadRows
        : rawLeadRows.filter((l) => matchesSmartLeadQueue(l, smartQueue)),
    [rawLeadRows, smartQueue],
  );

  return (
    <Screen
      title="Leads & CRM"
      subtitle="Pipeline stages, quick follow-up & customer history."
      showBack={!embedded}
      hideNavBar={embedded}
      scrollable={false}
      rightAction={
        <Action
          compact
          label="＋ Add"
          icon="add"
          onPress={() => {
            setError(null);
            setOpen(true);
          }}
        />
      }
    >
      <FlatList
        data={leadRows}
        keyExtractor={(l) => l.id}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={5}
        removeClippedSubviews
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 96 }}
        refreshControl={
          <RefreshControl
            refreshing={resource.loading}
            onRefresh={() => void resource.refresh()}
            tintColor={colors.brand}
          />
        }
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 4 }}>
            {embedded ? (
              <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: colors.ink }}>
                  Customer Pipeline ({leadRows.length})
                </Text>
                <View style={[ui.row, { gap: 8 }]}>
                  <Action
                    compact
                    secondary
                    label="Import"
                    icon="upload-file"
                    onPress={() => {
                      setImportError(null);
                      setImportOpen(true);
                    }}
                  />
                  <Action
                    compact
                    label="Add Lead"
                    icon="add"
                    onPress={() => {
                      setError(null);
                      setOpen(true);
                    }}
                  />
                </View>
              </View>
            ) : null}
            <SearchPill
              value={search}
              onChangeText={setSearch}
              placeholder="Search by name, phone, email or tag…"
            />

            {/* Pipeline Status Filter Chips */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={ui.row}>
                {['all', ...leadStages].map((s) => (
                  <Chip
                    key={s}
                    label={s === 'all' ? 'All Leads' : leadLabels[s]}
                    count={s === 'all' && typeof resource.data?.pagination?.total === 'number' ? resource.data.pagination.total : undefined}
                    selected={stage === s}
                    onPress={() => {
                      setStage(s);
                      setPage(1);
                    }}
                  />
                ))}
              </View>
            </ScrollView>

            {/* Smart Follow-Up Queue Chips (Callback / Confirmed / Missed Follow-Up) */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={ui.row}>
                {SMART_LEAD_QUEUE_LABELS.map((q) => {
                  const selected = smartQueue === q.id;
                  const count = rawLeadRows.filter((l) => matchesSmartLeadQueue(l, q.id)).length;
                  return (
                    <Chip
                      key={q.id}
                      label={q.label}
                      count={count > 0 ? count : undefined}
                      selected={selected}
                      onPress={() => setSmartQueue(selected ? 'none' : q.id)}
                    />
                  );
                })}
              </View>
            </ScrollView>

            {savedNotice ? <Text accessibilityLiveRegion="polite" style={{color:'#007840',fontWeight:'600'}}>{savedNotice}</Text> : null}
            <ErrorNotice message={error || resource.error} retry={resource.refresh} />
          </View>
        }
        ListEmptyComponent={
          resource.loading ? (
            <Loading />
          ) : !resource.error ? (
            <Empty
              title="No leads in this pipeline stage"
              detail="Capture inquiries automatically through Call Tracker and forms, or create leads manually."
              actionLabel="＋ Create First Lead"
              onAction={() => setOpen(true)}
            />
          ) : undefined
        }
        renderItem={({ item: l }) => (
          <View
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: 14,
              borderWidth: 1,
              borderColor: '#E2E8F0',
              marginBottom: 8,
              paddingHorizontal: 13,
              paddingVertical: 11,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setError(null);
                setSelected(l);
              }}
              style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 11, minWidth: 0 }}
            >
              <Avatar name={l.name} size={42} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text numberOfLines={1} style={{ fontSize: 14.5, fontWeight: '800', color: '#0F172A' }}>
                  {l.name}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: 12, color: '#64748B' }}>
                  {l.title || l.serviceType || 'Inquiry'} · {formatLeadSourceLabel(l.source)}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                  <Badge
                    label={leadLabels[leadStage(l.status)] || l.status}
                    success={l.status === 'won'}
                    accent={l.status === 'new_lead'}
                  />
                </View>
              </View>
            </Pressable>

            {/* Quick Actions (Call & WhatsApp) */}
            {l.phone ? (
              <View style={[ui.row, { gap: 7 }]}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => callLead(l.phone)}
                  style={[styles.quickActionIcon, { backgroundColor: '#F1F5F9' }]}
                >
                  <MaterialIcons name="call" size={17} color="#0F172A" />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => whatsAppLead(l.phone, l.name)}
                  style={[styles.quickActionIcon, { backgroundColor: '#E8F8EF' }]}
                >
                  <MaterialIcons name="chat" size={17} color="#009F50" />
                </Pressable>
              </View>
            ) : null}
          </View>
        )}
        ListFooterComponent={
          <View style={[ui.row, { justifyContent: 'space-between', marginTop: 6 }]}>
            <Action
              label="Previous"
              secondary
              disabled={page === 1 || resource.loading}
              onPress={() => setPage(page - 1)}
            />
            <Text style={ui.caption}>
              Page {page} of {resource.data?.pagination?.totalPages || 1}
            </Text>
            <Action
              label="Next"
              secondary
              disabled={resource.loading || page >= (resource.data?.pagination?.totalPages || 1)}
              onPress={() => setPage(page + 1)}
            />
          </View>
        }
      />

      {/* Import Leads Modal */}
      <Modal
        visible={importOpen}
        animationType="slide"
        presentationStyle="fullScreen"
        statusBarTranslucent
        onRequestClose={() => setImportOpen(false)}
      >
        <Screen
          title="Import Leads"
          subtitle="Download the CSV template, upload a CSV file, or paste your local leads."
          showBack
          onBack={() => setImportOpen(false)}
          extraTopPadding={12}
          floatingAction={
            <Action
              label={
                importBusy
                  ? 'Importing…'
                  : `Import ${parsedImportLeads.length} Lead${parsedImportLeads.length === 1 ? '' : 's'}`
              }
              disabled={importBusy || parsedImportLeads.length === 0}
              icon="upload-file"
              onPress={() => void handleImportSubmit()}
            />
          }
        >
          <ErrorNotice message={importError} />

          <Card style={{ gap: 10 }}>
            <Text style={ui.heading}>1. Get CSV Template</Text>
            <Text style={{ fontSize: 12, color: colors.muted, lineHeight: 18 }}>
              Format: <Text style={{ fontWeight: '700', color: colors.ink }}>Name,Phone,Email,Source,Notes</Text>
            </Text>
            <View style={[ui.row, { gap: 8 }]}>
              <Action
                compact
                secondary
                label="Download CSV Template"
                icon="download"
                onPress={handleDownloadTemplate}
              />
              <Action
                compact
                secondary
                label="Share Sample"
                icon="share"
                onPress={() =>
                  void Share.share({
                    title: 'leads-import-template.csv',
                    message: SAMPLE_TEMPLATE_CSV,
                  })
                }
              />
            </View>
          </Card>

          <Card style={{ gap: 10 }}>
            <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
              <Text style={ui.heading}>2. Upload CSV or Paste Leads</Text>
              <Action
                compact
                secondary
                label="Pick CSV File"
                icon="folder-open"
                onPress={() => void handlePickCsv()}
              />
            </View>
            <TextInput
              value={importText}
              onChangeText={setImportText}
              multiline
              numberOfLines={7}
              placeholder={SAMPLE_TEMPLATE_CSV}
              placeholderTextColor={colors.muted}
              style={{
                minHeight: 140,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 12,
                padding: 12,
                fontSize: 12,
                color: colors.ink,
                textAlignVertical: 'top',
                backgroundColor: '#FFFFFF',
              }}
            />
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.muted }}>
              {parsedImportLeads.length > 0
                ? `${parsedImportLeads.length} lead${parsedImportLeads.length === 1 ? '' : 's'} ready to import (duplicates skipped automatically).`
                : 'Paste rows or pick a CSV file (max 200 leads per batch).'}
            </Text>
          </Card>
        </Screen>
      </Modal>

      {/* Add Lead Modal */}
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="fullScreen"
        statusBarTranslucent
        onRequestClose={handleCloseAddLead}
      >
        <Screen
          title="Add New Lead"
          subtitle="Record customer contact, service interest & priority."
          showBack
          onBack={handleCloseAddLead}
          extraTopPadding={12}
          floatingAction={
            <Action
              label={busy ? 'Saving lead…' : 'Save Lead'}
              disabled={busy}
              icon="person-add"
              onPress={create}
            />
          }
        >
          <ErrorNotice message={error} />

          {/* Section 1: Contact Details */}
          <Card style={{ gap: 12 }}>
            <View style={[ui.row, { justifyContent: 'space-between' }]}>
              <Text style={ui.heading}>Contact Details</Text>
              <Text style={{ fontSize: 11, fontWeight: '600', color: colors.muted }}>* Required</Text>
            </View>

            <Field
              label="Full Name *"
              value={name}
              onChangeText={setName}
              autoComplete="name"
              maxLength={150}
              placeholder="e.g. Rohan Sharma"
            />
            {attempted && invalidName ? (
              <Text style={styles.fieldError}>Please enter the customer’s name.</Text>
            ) : null}

            <View style={{ gap: 6 }}>
              <Text style={ui.label}>Phone / WhatsApp *</Text>
              <View style={styles.phoneRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Select country dial code"
                  onPress={() => setCountryPickerOpen(true)}
                  style={styles.countryBtn}
                >
                  <Text style={{ fontSize: 16 }}>{selectedCountry.flag}</Text>
                  <Text style={styles.countryCodeText}>+{selectedCountry.callingCode}</Text>
                  <MaterialIcons name="arrow-drop-down" size={18} color={colors.muted} />
                </Pressable>
                <TextInput
                  accessibilityLabel="Phone Number"
                  value={phone}
                  onChangeText={setPhone}
                  autoComplete="tel"
                  keyboardType="phone-pad"
                  placeholder={selectedCountry.placeholder}
                  placeholderTextColor={colors.muted}
                  style={[ui.input, { flex: 1 }]}
                />
              </View>
            </View>

            {attempted && invalidPhone ? (
              <Text style={styles.fieldError}>Enter a valid 7–15 digit phone number.</Text>
            ) : null}

            {matchedCustomer ? (
              <View style={styles.duplicateHint}>
                <MaterialIcons name="person-pin" size={16} color={colors.brand} />
                <Text style={styles.duplicateHintText}>
                  Existing customer matched: <Text style={{ fontWeight: '800' }}>{matchedCustomer}</Text>
                </Text>
              </View>
            ) : null}
          </Card>

          {/* Section 2: Service & Opportunity */}
          <Card style={{ gap: 12 }}>
            <Text style={ui.heading}>Inquiry & Opportunity</Text>

            {Array.isArray(servicesRes.data?.services) && servicesRes.data.services.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={ui.label}>Quick Select Offering</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={[ui.row, { gap: 8 }]}>
                    {servicesRes.data.services.slice(0, 12).map((svc) => {
                      const active = service.trim().toLowerCase() === svc.name.trim().toLowerCase();
                      return (
                        <Chip
                          key={svc.id}
                          label={svc.name}
                          selected={active}
                          onPress={() => {
                            setService(svc.name);
                            if (!estimatedValue && svc.basePrice && svc.basePrice > 0) {
                              setEstimatedValue(String(Math.round(svc.basePrice)));
                            }
                          }}
                        />
                      );
                    })}
                  </View>
                </ScrollView>
              </View>
            ) : null}

            <Field
              label="Interested In (Service / Product)"
              value={service}
              onChangeText={setService}
              placeholder="e.g. Consultation, Deep Clean, Package..."
            />

            <Field
              label={`Estimated Deal Value (${tenantCurrency})`}
              value={estimatedValue}
              onChangeText={(txt) => setEstimatedValue(txt.replace(/[^0-9.]/g, ''))}
              keyboardType="numeric"
              placeholder={tenantCurrency === 'INR' ? 'e.g. 2500' : 'e.g. 250'}
            />

            <View style={{ gap: 6 }}>
              <Text style={ui.label}>Lead Source</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {LEAD_SOURCE_OPTIONS.map((opt) => (
                  <Chip
                    key={opt.id}
                    label={opt.label}
                    selected={leadSource === opt.id}
                    onPress={() => setLeadSource(opt.id)}
                  />
                ))}
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <Text style={ui.label}>Priority</Text>
              <View style={styles.priorityRow}>
                {PRIORITY_OPTIONS.map((p) => {
                  const isActive = priority === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      accessibilityRole="button"
                      onPress={() => setPriority(p.id)}
                      style={[
                        styles.priorityPill,
                        isActive && {
                          backgroundColor: p.activeBg,
                          borderColor: p.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.priorityText,
                          isActive && { color: p.activeText, fontWeight: '800' },
                        ]}
                      >
                        {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Ask for Google Review (Video 3 & 4 Benchmark) */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: '#F0FDF4',
                borderWidth: 1.5,
                borderColor: '#BBF7D0',
                borderRadius: 12,
                padding: 12,
                marginTop: 6,
              }}
            >
              <View style={{ flex: 1, gap: 2, paddingRight: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <MaterialIcons name="star" size={17} color="#F59E0B" />
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#15803D' }}>
                    Ask for Google Review
                  </Text>
                </View>
                <Text style={{ fontSize: 11.5, color: '#166534', lineHeight: 16 }}>
                  Automatically queue a WhatsApp review invite and gentle follow-up reminder.
                </Text>
              </View>
              <Switch
                value={askForReview}
                onValueChange={setAskForReview}
                trackColor={{ false: '#CBD5E1', true: '#BFDBFE' }}
                thumbColor={askForReview ? '#2563EB' : '#FFFFFF'}
              />
            </View>

            <GroupPicker
              selectedIds={selectedGroupIds}
              onChange={setSelectedGroupIds}
            />
          </Card>

          {/* Section 3: Optional Details */}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: moreDetails }}
            onPress={() => setMoreDetails(!moreDetails)}
            style={styles.moreToggle}
          >
            <View style={[ui.row, { gap: 8 }]}>
              <MaterialIcons name="tune" size={18} color={colors.brand} />
              <Text style={{ fontWeight: '700', color: colors.ink }}>
                More Details (Email, Location, Notes)
              </Text>
            </View>
            <MaterialIcons
              name={moreDetails ? 'expand-less' : 'expand-more'}
              size={22}
              color={colors.muted}
            />
          </Pressable>

          {moreDetails ? (
            <Card style={{ gap: 12 }}>
              <Field
                label="Email (optional)"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                placeholder="name@example.com"
              />
              {attempted && invalidEmail ? (
                <Text style={styles.fieldError}>Enter a valid email address or leave it blank.</Text>
              ) : null}
              <Field
                label="Location / Address (optional)"
                value={address}
                onChangeText={setAddress}
                placeholder="Area, street, or city"
              />
              <Field
                label="Inquiry Notes (optional)"
                value={notes}
                onChangeText={setNotes}
                multiline
                placeholder="Timing preferences, scope details, follow-up reminder..."
              />
            </Card>
          ) : null}
        </Screen>

        {/* Country Dial Code Picker */}
        <Modal
          visible={countryPickerOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setCountryPickerOpen(false)}
        >
          <Pressable
            style={styles.countryBackdrop}
            onPress={() => setCountryPickerOpen(false)}
          >
            <Pressable style={styles.countrySheet} onPress={() => {}}>
              <View style={[ui.row, { justifyContent: 'space-between', marginBottom: 10 }]}>
                <Text style={ui.heading}>Select Country Code</Text>
                <Pressable onPress={() => setCountryPickerOpen(false)} hitSlop={8}>
                  <MaterialIcons name="close" size={22} color={colors.muted} />
                </Pressable>
              </View>
              <ScrollView style={{ maxHeight: 340 }}>
                {COUNTRIES.map((c) => {
                  const active = c.code === selectedCountry.code;
                  return (
                    <Pressable
                      key={c.code}
                      onPress={() => {
                        setSelectedCountry(c);
                        setCountryPickerOpen(false);
                      }}
                      style={[
                        styles.countryRow,
                        active && { backgroundColor: colors.brandSoft },
                      ]}
                    >
                      <Text style={{ fontSize: 20 }}>{c.flag}</Text>
                      <Text style={[styles.countryName, active && { color: colors.brand, fontWeight: '700' }]}>
                        {c.name}
                      </Text>
                      <Text style={styles.countryDial}>+{c.callingCode}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>
      </Modal>

      {/* Lead Detail & Stage Switcher Modal */}
      <Modal
        visible={!!selected}
        animationType="slide"
        presentationStyle="fullScreen"
        statusBarTranslucent
        onRequestClose={() => { if (!busy) setSelected(null); }}
      >
        {selected && (
          <Screen
            title={selected.name}
            subtitle={selected.title || 'Lead Profile & History'}
            showBack={true}
            onBack={() => { if (!busy) setSelected(null); }}
            extraTopPadding={12}
          >
            <ErrorNotice message={error} />

            <Card style={{ gap: 12 }}>
              <View style={[ui.row, { justifyContent: 'space-between' }]}>
                <Avatar name={selected.name} size={54} />
                <Badge
                  label={leadLabels[leadStage(selected.status)] || selected.status}
                  success={selected.status === 'won'}
                  accent={selected.status === 'new_lead'}
                />
              </View>

              <Text style={[ui.heading, { fontSize: 18 }]}>{selected.name}</Text>
              <Text style={ui.body}>{selected.phone}</Text>
              {selected.email && <Text style={ui.body}>{selected.email}</Text>}

              <View style={[ui.row, { gap: 10, marginTop: 4 }]}>
                <View style={{ flex: 1 }}>
                  <Action
                    label="Call Now"
                    icon="call"
                    disabled={!selected.phone}
                    onPress={() => callLead(selected.phone)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Action
                    label="WhatsApp"
                    icon="chat"
                    secondary
                    disabled={!selected.phone}
                    onPress={() => whatsAppLead(selected.phone, selected.name)}
                  />
                </View>
              </View>

              <View style={[ui.row, { gap: 10 }]}>
                <View style={{ flex: 1 }}>
                  <Action
                    compact
                    secondary
                    label="Send Brochure"
                    icon="menu-book"
                    disabled={!selected.phone}
                    onPress={() => sendBrochureOnWhatsApp(selected, 'brochure')}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Action
                    compact
                    secondary
                    label="Booking Link"
                    icon="event"
                    disabled={!selected.phone}
                    onPress={() => sendBrochureOnWhatsApp(selected, 'booking')}
                  />
                </View>
              </View>
            </Card>

            {/* Pipeline Stage Buttons */}
            <Card style={{ gap: 10 }}>
              <Text style={ui.heading}>Update Pipeline Stage</Text>
              <Text style={ui.body}>Advance lead status according to your conversation.</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {leadStages.map((s) => (
                  <Chip
                    key={s}
                    label={leadLabels[s]}
                    selected={leadStage(selected.status) === s}
                    onPress={() => updateStage(s)}
                  />
                ))}
              </View>
            </Card>

            {/* Customer Groups Assignment */}
            <Card style={{ gap: 8 }}>
              <View style={[ui.row, { justifyContent: 'space-between' }]}>
                <Text style={ui.heading}>WhatsApp Campaign Groups</Text>
                {savingDetailGroups ? <ActivityIndicator size="small" color={colors.brand} /> : null}
              </View>
              <GroupPicker
                selectedIds={detailGroupIds}
                onChange={(nextIds) => void saveLeadGroups(nextIds)}
                title="Assigned Groups"
                subtitle="Tap a group to add/remove, or create a new group"
              />
            </Card>

            {/* Scheduled Campaign Messages (Video 3 & 4 Benchmark) */}
            <Card style={{ gap: 12 }}>
              <View style={[ui.row, { justifyContent: 'space-between' }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <MaterialIcons name="schedule-send" size={18} color="#2563EB" />
                  <Text style={ui.heading}>Scheduled Campaign Messages</Text>
                </View>
                <Badge
                  label={`${selectedScheduledMessages.length} Queued`}
                  accent={selectedScheduledMessages.length > 0}
                />
              </View>

              {selectedScheduledMessages.length > 0 ? (
                <View style={{ gap: 10 }}>
                  {selectedScheduledMessages.map((msg) => (
                    <View
                      key={msg.id}
                      style={{
                        backgroundColor: '#F8FAFC',
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: '#E2E8F0',
                        padding: 12,
                        gap: 8,
                      }}
                    >
                      <View style={[ui.row, { justifyContent: 'space-between' }]}>
                        <View style={{ backgroundColor: '#EFF6FF', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#1D4ED8' }}>
                            Google Review Generation
                          </Text>
                        </View>
                        <Text style={{ fontSize: 11, fontWeight: '600', color: '#64748B' }}>
                          {new Date(msg.dueAt).toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })} · {new Date(msg.dueAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </Text>
                      </View>

                      <Text style={{ fontSize: 12.5, color: '#334155', lineHeight: 18 }}>
                        {msg.message}
                      </Text>

                      <View style={[ui.row, { justifyContent: 'space-between', marginTop: 4 }]}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => whatsAppLead(msg.phone, selected.name)}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        >
                          <MaterialIcons name="chat" size={14} color="#009F50" />
                          <Text style={{ fontSize: 12, fontWeight: '700', color: '#009F50' }}>
                            Send Review Link Now
                          </Text>
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          onPress={() => handleDeleteScheduledMessage(msg.id)}
                          disabled={deletingMessageId === msg.id}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        >
                          {deletingMessageId === msg.id ? (
                            <ActivityIndicator size="small" color="#DC2626" />
                          ) : (
                            <>
                              <MaterialIcons name="delete-outline" size={15} color="#DC2626" />
                              <Text style={{ fontSize: 12, fontWeight: '700', color: '#DC2626' }}>
                                Delete Message
                              </Text>
                            </>
                          )}
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              ) : (
                <View style={{ gap: 8, paddingVertical: 4 }}>
                  <Text style={ui.body}>
                    No review follow-up messages scheduled for this contact yet.
                  </Text>
                  <Action
                    label="+ Schedule Google Review Drip (WhatsApp)"
                    icon="send"
                    onPress={() => handleScheduleLeadReview(selected)}
                    disabled={busy || !selected.phone}
                  />
                </View>
              )}
            </Card>

            <Action secondary label="← Back to Leads" disabled={busy} onPress={() => setSelected(null)} />
          </Screen>
        )}
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  leadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderBottomColor: colors.line,
  },
  quickActionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldError: {
    color: '#B42318',
    fontSize: 12,
    fontWeight: '600',
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  countryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  countryCodeText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  duplicateHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.brandSoft,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  duplicateHintText: {
    fontSize: 12,
    color: '#045B2F',
    flex: 1,
  },
  priorityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  priorityPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  priorityText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.muted,
  },
  moreToggle: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 14,
  },
  countryBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(7, 11, 45, 0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  countrySheet: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.line,
  },
  countryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  countryName: {
    flex: 1,
    fontSize: 14,
    color: colors.ink,
  },
  countryDial: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.muted,
  },
});

function LeadsScreenRoute() {
  return <LeadsView />;
}

export default withProtectedRoute(LeadsScreenRoute);
