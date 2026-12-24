'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Send,
  Plus,
  RefreshCw,
  FileText,
  Workflow,
  BarChart3,
  MousePointerClick,
  CheckCircle2,
  Loader2,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { authFetch } from '@/lib/api';
import { BgosMetaTemplatesWorkstation } from '@/components/bgos/meta-templates-workstation';

interface WhatsappCampaignRow {
  id: string;
  name: string;
  status: string;
  templateId?: string | null;
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  clickedCount: number;
  repliedCount: number;
  convertedCount: number;
  failedCount: number;
  createdAt: string;
  automation?: {
    mode?: string;
    autoRetry?: { enabled?: boolean; maxRetries?: number };
    fallback?: { enabled?: boolean; channel?: string };
    trackClicks?: boolean;
    conversionEventName?: string;
    postReplyFlow?: { action?: string };
  };
}

interface MetaFlowRow {
  id: string;
  name: string;
  status: string;
  categories: string[];
}

export function BgosWhatsappCampaignsWorkstation() {
  const [activeTab, setActiveTab] = useState<'campaigns' | 'templates' | 'flows'>('campaigns');

  // Campaigns state
  const [campaigns, setCampaigns] = useState<WhatsappCampaignRow[]>([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Campaign form state
  const [campName, setCampName] = useState('');
  const [campMode, setCampMode] = useState<'one_time' | 'ongoing' | 'triggered'>('one_time');
  const [templateName, setTemplateName] = useState('');
  const [templateLanguage, setTemplateLanguage] = useState('en_US');
  const [approvedTemplates, setApprovedTemplates] = useState<
    Array<{ id: string; name: string; content?: string; language?: string }>
  >([]);
  const [syncingTemplates, setSyncingTemplates] = useState(false);
  const [audienceType, setAudienceType] = useState('all');
  const [ctaUrl, setCtaUrl] = useState('');
  const [trackClicks, setTrackClicks] = useState(true);
  const [autoRetry, setAutoRetry] = useState(true);
  const [fallbackEmail, setFallbackEmail] = useState(false);
  const [conversionEvent, setConversionEvent] = useState('booking_completed');
  const [postReplyAction, setPostReplyAction] = useState<string>('none');
  const [postReplyText, setPostReplyText] = useState('');

  // Flows state
  const [flows, setFlows] = useState<MetaFlowRow[]>([]);
  const [loadingFlows, setLoadingFlows] = useState(false);
  const [flowName, setFlowName] = useState('');
  const [creatingFlow, setCreatingFlow] = useState(false);
  const [sendFlowId, setSendFlowId] = useState('');
  const [sendFlowPhone, setSendFlowPhone] = useState('+91');
  const [sendingFlow, setSendingFlow] = useState(false);

  const loadCampaigns = useCallback(async () => {
    setLoadingCampaigns(true);
    try {
      const res = await authFetch('/api/bgos/whatsapp-campaigns');
      if (res.ok) {
        const json = await res.json();
        setCampaigns(Array.isArray(json.campaigns) ? json.campaigns : []);
      }
    } catch {
      /* ignore */
    } finally {
      setLoadingCampaigns(false);
    }
  }, []);

  const loadFlows = useCallback(async () => {
    setLoadingFlows(true);
    try {
      const res = await authFetch('/api/whatsapp/flows');
      if (res.ok) {
        const json = await res.json();
        setFlows(Array.isArray(json.flows) ? json.flows : []);
      }
    } catch {
      /* ignore */
    } finally {
      setLoadingFlows(false);
    }
  }, []);

  const loadTemplates = useCallback(async (syncFromMeta = false) => {
    if (syncFromMeta) setSyncingTemplates(true);
    try {
      if (syncFromMeta) {
        await authFetch('/api/whatsapp/templates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sync_status' }),
        }).catch(() => null);
      }
      const res = await authFetch('/api/whatsapp/templates');
      if (res.ok) {
        const json = await res.json();
        const rows = Array.isArray(json?.data) ? json.data : [];
        const approved = rows.filter(
          (t: any) => Boolean(t?.isApproved) || String(t?.status || '').toLowerCase() === 'approved',
        );
        setApprovedTemplates(approved);
        if (approved.length > 0) {
          setTemplateName((prev) => {
            const matched = approved.find((t: any) => t.name === prev);
            if (matched) {
              setTemplateLanguage(matched.language || 'en_US');
              return prev;
            }
            setTemplateLanguage(approved[0].language || 'en_US');
            return approved[0].name;
          });
        } else {
          setTemplateName('');
        }
      }
    } catch {
      /* ignore */
    } finally {
      if (syncFromMeta) setSyncingTemplates(false);
    }
  }, []);

  useEffect(() => {
    void loadCampaigns();
    void loadFlows();
    void loadTemplates(false);
  }, [loadCampaigns, loadFlows, loadTemplates]);

  const hasApprovedSelection = approvedTemplates.some((t) => t.name === templateName.trim());

  const handleLaunchCampaign = async () => {
    if (!campName.trim()) {
      toast.error('Campaign name is required');
      return;
    }
    if (!templateName.trim() || !hasApprovedSelection) {
      toast.error('Please select an approved Meta WhatsApp template before launching.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await authFetch('/api/bgos/whatsapp-campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: campName.trim(),
          mode: campMode,
          templateName: templateName.trim(),
          templateLanguage,
          audienceType,
          ctaUrl: ctaUrl.trim() || undefined,
          trackClicks,
          autoRetry: { enabled: autoRetry, maxRetries: autoRetry ? 2 : 0 },
          fallback: { enabled: fallbackEmail, channel: fallbackEmail ? 'email' : 'none' },
          conversionEventName: conversionEvent.trim() || undefined,
          postReplyFlow: {
            action: postReplyAction,
            ...(postReplyAction === 'send_custom_reply' ? { customReplyText: postReplyText } : {}),
          },
          sendNow: campMode !== 'triggered',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Failed to launch WhatsApp campaign');
        return;
      }
      toast.success(`Campaign "${campName}" created (${json.campaign?.sentCount ?? 0} sent)`);
      setCreateOpen(false);
      setCampName('');
      setCtaUrl('');
      void loadCampaigns();
    } catch {
      toast.error('Network error creating campaign');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateFlow = async () => {
    if (!flowName.trim()) {
      toast.error('Flow name is required');
      return;
    }
    setCreatingFlow(true);
    try {
      const res = await authFetch('/api/whatsapp/flows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          name: flowName.trim(),
          categories: ['LEAD_GENERATION'],
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Failed to create Meta Flow');
        return;
      }
      toast.success(json.metaSynced ? 'Meta Flow created on WhatsApp Cloud API' : 'Flow draft saved locally');
      setFlowName('');
      void loadFlows();
    } catch {
      toast.error('Failed to create Flow');
    } finally {
      setCreatingFlow(false);
    }
  };

  const handlePublishFlow = async (flowId: string) => {
    try {
      const res = await authFetch('/api/whatsapp/flows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'publish', flowId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Failed to publish flow');
        return;
      }
      toast.success('Meta Flow published');
      void loadFlows();
    } catch {
      toast.error('Failed to publish flow');
    }
  };

  const handleSendFlowTest = async () => {
    if (!sendFlowId || sendFlowPhone.length < 10) {
      toast.error('Select a flow and enter recipient phone with country code');
      return;
    }
    setSendingFlow(true);
    try {
      const res = await authFetch('/api/whatsapp/flows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send',
          flowId: sendFlowId,
          to: sendFlowPhone,
          bodyText: 'Please fill out this quick WhatsApp form:',
          flowCta: 'Open Form',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(json?.error || 'Failed to send Meta Flow');
        return;
      }
      toast.success(`Meta Flow sent to ${sendFlowPhone}`);
      setSendFlowId('');
    } catch {
      toast.error('Network error sending Meta Flow');
    } finally {
      setSendingFlow(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            WhatsApp Marketing, Templates &amp; Meta Flows
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Run one-time, ongoing &amp; triggered WhatsApp campaigns with auto-retries, fallbacks, click/conversion tracking, rich 10-button/LTO/Carousel templates, and native WhatsApp Forms.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadCampaigns()} className="rounded-xl text-xs gap-1.5">
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)} className="rounded-xl text-xs gap-1.5">
            <Plus className="size-3.5" /> New WhatsApp Campaign
          </Button>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)}>
        <TabsList className="rounded-xl">
          <TabsTrigger value="campaigns" className="text-xs gap-1.5">
            <BarChart3 className="size-3.5" /> Campaigns ({campaigns.length})
          </TabsTrigger>
          <TabsTrigger value="templates" className="text-xs gap-1.5">
            <FileText className="size-3.5" /> Meta Templates (10 Buttons / LTO / Carousel)
          </TabsTrigger>
          <TabsTrigger value="flows" className="text-xs gap-1.5">
            <Workflow className="size-3.5" /> WhatsApp Forms (Meta Flows) ({flows.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="campaigns" className="mt-4 space-y-4">
          {loadingCampaigns ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-500 gap-2">
              <Loader2 className="size-4 animate-spin" /> Loading WhatsApp campaigns...
            </div>
          ) : campaigns.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
              <Send className="size-7 mx-auto text-emerald-600" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">No WhatsApp campaigns yet</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Launch one-time broadcasts, ongoing drips, or trigger-based campaigns with click tracking, custom event conversions, and automated post-reply flows.
              </p>
              <Button size="sm" onClick={() => setCreateOpen(true)} className="rounded-xl text-xs">
                <Plus className="size-3.5 mr-1" /> Launch First Campaign
              </Button>
            </div>
          ) : (
            <div className="grid gap-3">
              {campaigns.map((c) => (
                <div
                  key={c.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">{c.name}</span>
                      <Badge variant="outline" className="text-[10px] uppercase">{c.status}</Badge>
                      <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">
                        {c.automation?.mode || 'one_time'}
                      </Badge>
                      {c.automation?.autoRetry?.enabled && (
                        <Badge variant="secondary" className="text-[10px]">Auto-Retry</Badge>
                      )}
                      {c.automation?.fallback?.enabled && (
                        <Badge variant="secondary" className="text-[10px]">Email Fallback</Badge>
                      )}
                      {c.automation?.postReplyFlow?.action && c.automation.postReplyFlow.action !== 'none' && (
                        <Badge variant="secondary" className="text-[10px]">
                          Post-Reply: {c.automation.postReplyFlow.action}
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Template: <span className="font-mono">{c.templateId || '—'}</span>
                      {c.automation?.conversionEventName ? ` · Goal: ${c.automation.conversionEventName}` : ''}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center shrink-0">
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800 px-3 py-1.5">
                      <div className="text-[10px] text-slate-400">Sent</div>
                      <div className="text-xs font-bold">{c.sentCount}/{c.totalRecipients}</div>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800 px-3 py-1.5">
                      <div className="text-[10px] text-slate-400">Delivered</div>
                      <div className="text-xs font-bold text-emerald-600">{c.deliveredCount}</div>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800 px-3 py-1.5">
                      <div className="text-[10px] text-slate-400">Read</div>
                      <div className="text-xs font-bold">{c.readCount}</div>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800 px-3 py-1.5">
                      <div className="text-[10px] text-slate-400 flex items-center justify-center gap-0.5">
                        <MousePointerClick className="size-2.5" /> Clicks
                      </div>
                      <div className="text-xs font-bold text-blue-600">{c.clickedCount}</div>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800 px-3 py-1.5">
                      <div className="text-[10px] text-slate-400">Replies</div>
                      <div className="text-xs font-bold">{c.repliedCount}</div>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800 px-3 py-1.5">
                      <div className="text-[10px] text-slate-400">Converted</div>
                      <div className="text-xs font-bold text-purple-600">{c.convertedCount}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="templates" className="mt-4">
          <BgosMetaTemplatesWorkstation />
        </TabsContent>

        <TabsContent value="flows" className="mt-4 space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <Label className="text-xs font-semibold">Create New WhatsApp Form (Meta Flow)</Label>
                <Input
                  value={flowName}
                  onChange={(e) => setFlowName(e.target.value)}
                  placeholder="e.g. Service Booking Intake Flow"
                  className="mt-1 h-9 rounded-xl text-xs"
                />
              </div>
              <Button size="sm" onClick={() => void handleCreateFlow()} disabled={creatingFlow} className="h-9 rounded-xl text-xs gap-1.5">
                {creatingFlow ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                Create &amp; Sync to Meta
              </Button>
            </div>

            {loadingFlows ? (
              <p className="text-xs text-slate-500">Loading Meta Flows...</p>
            ) : flows.length === 0 ? (
              <p className="text-xs text-slate-500">No Meta Flows yet. Create your first native in-WhatsApp form above.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {flows.map((f) => (
                  <div key={f.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold">{f.name}</span>
                        <Badge variant="outline" className="text-[10px]">{f.status}</Badge>
                      </div>
                      <p className="text-[11px] font-mono text-slate-400">Flow ID: {f.id}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {f.status !== 'PUBLISHED' && !f.id.startsWith('flow_local_') && (
                        <Button size="sm" variant="outline" onClick={() => void handlePublishFlow(f.id)} className="h-8 rounded-xl text-xs">
                          Publish
                        </Button>
                      )}
                      <Button size="sm" onClick={() => setSendFlowId(f.id)} className="h-8 rounded-xl text-xs gap-1">
                        <ExternalLink className="size-3" /> Send in WhatsApp
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Create Campaign Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="rounded-2xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">New WhatsApp Campaign</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Configure schedule, approved template, click/conversion tracking, retries, fallback, and post-reply automation.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs max-h-[65vh] overflow-y-auto pr-1">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2">
              <span className="text-[11px] font-medium text-amber-900">
                Bring back counter QR guests on slow weekdays
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setCampName('Slow Weekday Comeback Offer');
                  setAudienceType('qr_lapsed_14d');
                  setCampMode('ongoing');
                }}
                className="h-7 rounded-lg border-amber-300 bg-white px-2.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
              >
                <Sparkles className="mr-1 size-3" />
                Prefill Weekday Offer
              </Button>
            </div>

            <div>
              <Label className="text-xs font-semibold">Campaign Name *</Label>
              <Input value={campName} onChange={(e) => setCampName(e.target.value)} placeholder="e.g. Weekend Offer" className="mt-1 h-9 rounded-xl text-xs" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold">Campaign Type</Label>
                <Select value={campMode} onValueChange={(v: any) => setCampMode(v)}>
                  <SelectTrigger className="mt-1 h-9 rounded-xl text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent className="text-xs">
                    <SelectItem value="one_time">One-Time Broadcast</SelectItem>
                    <SelectItem value="ongoing">Ongoing / Drip</SelectItem>
                    <SelectItem value="triggered">Event-Triggered</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs font-semibold">Audience</Label>
                <Select value={audienceType} onValueChange={setAudienceType}>
                  <SelectTrigger className="mt-1 h-9 rounded-xl text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent className="text-xs">
                    <SelectItem value="all">All Opted-In Contacts &amp; Leads</SelectItem>
                    <SelectItem value="qr_checkin">Counter QR Visitors (All)</SelectItem>
                    <SelectItem value="qr_regulars">QR Regulars (3+ Visits)</SelectItem>
                    <SelectItem value="qr_lapsed_14d">QR Not Returned (14+ Days)</SelectItem>
                    <SelectItem value="leads">Leads Only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-semibold">Approved Meta Template *</Label>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={syncingTemplates}
                    onClick={() => void loadTemplates(true)}
                    className="h-6 px-2 text-[10px] rounded-lg gap-1"
                  >
                    <RefreshCw className={`size-2.5 ${syncingTemplates ? 'animate-spin' : ''}`} />
                    Sync Meta
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setCreateOpen(false);
                      setActiveTab('templates');
                    }}
                    className="h-6 px-2 text-[10px] rounded-lg gap-1 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                  >
                    <Plus className="size-2.5" />
                    New Template
                  </Button>
                </div>
              </div>

              {approvedTemplates.length > 0 ? (
                <div className="space-y-1.5">
                  <Select
                    value={templateName}
                    onValueChange={(val) => {
                      setTemplateName(val);
                      const chosen = approvedTemplates.find((t) => t.name === val);
                      if (chosen?.language) setTemplateLanguage(chosen.language);
                    }}
                  >
                    <SelectTrigger className="h-9 rounded-xl text-xs font-mono">
                      <SelectValue placeholder="Choose an approved Meta template" />
                    </SelectTrigger>
                    <SelectContent className="text-xs">
                      {approvedTemplates.map((tpl) => (
                        <SelectItem key={tpl.id} value={tpl.name} className="font-mono text-xs">
                          {tpl.name} ({tpl.language || 'en_US'})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {(() => {
                    const chosen = approvedTemplates.find((t) => t.name === templateName);
                    if (!chosen?.content) return null;
                    return (
                      <p className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2 text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                        {chosen.content}
                      </p>
                    );
                  })()}
                </div>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-[11px] text-amber-900 space-y-2">
                  <p>
                    An approved Meta WhatsApp template is strictly required before launching an API broadcast.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setCreateOpen(false);
                      setActiveTab('templates');
                    }}
                    className="h-7 px-3 text-[11px] font-semibold rounded-lg bg-[#009F50] hover:bg-[#008A45] text-white"
                  >
                    Create &amp; Submit Template in Templates Tab
                  </Button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold">CTA Destination URL (for Click Tracking)</Label>
                <Input value={ctaUrl} onChange={(e) => setCtaUrl(e.target.value)} placeholder="https://bgos.site/..." className="mt-1 h-9 rounded-xl text-xs" />
              </div>
              <div>
                <Label className="text-xs font-semibold">Conversion Custom Event</Label>
                <Input value={conversionEvent} onChange={(e) => setConversionEvent(e.target.value)} placeholder="booking_completed" className="mt-1 h-9 rounded-xl text-xs font-mono" />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Click Tracking on Template URL</span>
                <Switch checked={trackClicks} onCheckedChange={setTrackClicks} />
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold">Auto-Retry Failed Sends (up to 2x)</span>
                <Switch checked={autoRetry} onCheckedChange={setAutoRetry} />
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold">Email Fallback if WhatsApp Fails</span>
                <Switch checked={fallbackEmail} onCheckedChange={setFallbackEmail} />
              </div>
            </div>

            <div>
              <Label className="text-xs font-semibold">Post-Reply Flow (when recipient replies)</Label>
              <Select value={postReplyAction} onValueChange={setPostReplyAction}>
                <SelectTrigger className="mt-1 h-9 rounded-xl text-xs"><SelectValue /></SelectTrigger>
                <SelectContent className="text-xs">
                  <SelectItem value="none">Default AI / Inbox</SelectItem>
                  <SelectItem value="send_products">Send Products / Catalog</SelectItem>
                  <SelectItem value="send_interactive_list">Send Interactive List</SelectItem>
                  <SelectItem value="send_custom_reply">Send Custom Reply</SelectItem>
                  <SelectItem value="trigger_workflow">Trigger Workflow</SelectItem>
                  <SelectItem value="opt_out">Opt-Out Flow (STOP automatic)</SelectItem>
                </SelectContent>
              </Select>
              {postReplyAction === 'send_custom_reply' && (
                <Textarea
                  rows={2}
                  value={postReplyText}
                  onChange={(e) => setPostReplyText(e.target.value)}
                  placeholder="Thanks for replying! Here are our booking details..."
                  className="mt-2 rounded-xl text-xs"
                />
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)} className="rounded-xl text-xs">Cancel</Button>
            <Button
              size="sm"
              onClick={() => void handleLaunchCampaign()}
              disabled={submitting || !hasApprovedSelection}
              className="rounded-xl text-xs gap-1.5"
            >
              {submitting ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
              Launch Campaign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Send Flow Dialog */}
      <Dialog open={Boolean(sendFlowId)} onOpenChange={(open) => !open && setSendFlowId('')}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Send WhatsApp Form (Meta Flow)</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">Send native in-chat form to a WhatsApp user.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <Label className="text-xs font-semibold">Recipient Phone Number</Label>
            <Input value={sendFlowPhone} onChange={(e) => setSendFlowPhone(e.target.value)} placeholder="+919876543210" className="h-9 rounded-xl text-xs font-mono" />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setSendFlowId('')} className="rounded-xl text-xs">Cancel</Button>
            <Button size="sm" onClick={() => void handleSendFlowTest()} disabled={sendingFlow} className="rounded-xl text-xs">
              {sendingFlow ? 'Sending...' : 'Send Flow'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
