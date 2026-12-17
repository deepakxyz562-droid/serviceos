'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Megaphone,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch } from '@/lib/client-auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface WhatsAppTemplateOption {
  id: string;
  name: string;
  language?: string;
  status?: string;
  isApproved?: boolean;
  content?: string;
}

interface WhatsAppCampaignItem {
  id: string;
  name: string;
  status: string;
  audienceType: string;
  templateId?: string | null;
  messageContent: string;
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  clickedCount: number;
  repliedCount: number;
  failedCount: number;
  createdAt: string;
  automation?: {
    mode?: 'one_time' | 'ongoing' | 'triggered';
    triggerEvent?: string;
    trackClicks?: boolean;
    autoRetry?: { enabled?: boolean; maxRetries?: number };
    fallback?: { enabled?: boolean; channel?: string };
    postReplyFlow?: { action?: string };
  };
}

export function WhatsAppCampaignsTab() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [campaigns, setCampaigns] = useState<WhatsAppCampaignItem[]>([]);
  const [templates, setTemplates] = useState<WhatsAppTemplateOption[]>([]);

  const [name, setName] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [messageContent, setMessageContent] = useState('');
  const [audienceType, setAudienceType] = useState('all');
  const [mode, setMode] = useState<'one_time' | 'ongoing' | 'triggered'>('one_time');
  const [ctaUrl, setCtaUrl] = useState('');
  const [trackClicks, setTrackClicks] = useState(true);
  const [autoRetry, setAutoRetry] = useState(true);
  const [emailFallback, setEmailFallback] = useState(false);
  const [postReplyAction, setPostReplyAction] = useState('send_interactive_list');

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [campRes, tplRes] = await Promise.all([
        authFetch('/api/bgos/whatsapp-campaigns'),
        authFetch('/api/whatsapp/templates?limit=100'),
      ]);
      const campData = await campRes.json().catch(() => ({}));
      const tplData = await tplRes.json().catch(() => ({}));

      if (campRes.ok && Array.isArray(campData.campaigns)) {
        setCampaigns(campData.campaigns);
      }
      const rawTemplates = Array.isArray(tplData.data) ? tplData.data : [];
      const approved = rawTemplates.filter(
        (t: WhatsAppTemplateOption) =>
          Boolean(t.isApproved) || String(t.status || '').toLowerCase() === 'approved',
      );
      setTemplates(approved);
      if (!templateName && approved[0]?.name) {
        setTemplateName(approved[0].name);
        setMessageContent(approved[0].content || approved[0].name);
      }
    } catch {
      toast.error('Failed to load WhatsApp campaigns');
    } finally {
      setLoading(false);
    }
  }, [templateName]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLaunch = async () => {
    if (!name.trim()) {
      toast.error('Enter a campaign name');
      return;
    }
    if (!templateName.trim()) {
      toast.error('Select an approved Meta template first');
      return;
    }
    setSubmitting(true);
    try {
      const selectedTpl = templates.find((t) => t.name === templateName);
      const res = await authFetch('/api/bgos/whatsapp-campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          templateName: templateName.trim(),
          templateLanguage: selectedTpl?.language || 'en_US',
          messageContent: messageContent.trim() || selectedTpl?.content || templateName,
          audienceType,
          mode,
          ctaUrl: ctaUrl.trim() || undefined,
          trackClicks,
          autoRetry: { enabled: autoRetry, maxRetries: autoRetry ? 2 : 0 },
          fallback: { enabled: emailFallback, channel: emailFallback ? 'email' : 'none' },
          postReplyFlow: { action: postReplyAction },
          sendNow: mode !== 'triggered',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Could not launch WhatsApp broadcast');
        return;
      }
      toast.success(
        `Broadcast "${data.campaign?.name || name}" created (${data.campaign?.sentCount || 0} sent)`,
      );
      setName('');
      await loadData();
    } catch {
      toast.error('Network error launching WhatsApp broadcast');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Megaphone className="size-4 text-emerald-600" />
                WhatsApp Broadcasts & Post-Reply Automation
              </CardTitle>
              <CardDescription>
                Send Meta-approved template broadcasts with click tracking, auto-retry, email fallback, and instant catalog/reply automation.
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={loadData} disabled={loading}>
              <RefreshCw className={`mr-1.5 size-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {templates.length === 0 && !loading && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              No approved Meta WhatsApp templates found yet. Open the <strong>Templates</strong> tab to sync or submit a template for approval before sending broadcasts.
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Campaign Name</Label>
              <Input
                placeholder="e.g. Weekend Offer Broadcast"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Approved Meta Template</Label>
              <Select
                value={templateName}
                onValueChange={(val) => {
                  setTemplateName(val);
                  const found = templates.find((t) => t.name === val);
                  if (found?.content) setMessageContent(found.content);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder={templates.length ? 'Select template' : 'No approved templates'} />
                </SelectTrigger>
                <SelectContent>
                  {templates.map((t) => (
                    <SelectItem key={t.id} value={t.name}>
                      {t.name} ({t.language || 'en_US'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Audience Segment</Label>
              <Select value={audienceType} onValueChange={setAudienceType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Contacts & Leads</SelectItem>
                  <SelectItem value="customers">Contacts Only</SelectItem>
                  <SelectItem value="leads">Leads Only</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Automation Mode</Label>
              <Select value={mode} onValueChange={(v) => setMode(v as 'one_time' | 'ongoing' | 'triggered')}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="one_time">One-Time Broadcast</SelectItem>
                  <SelectItem value="ongoing">Ongoing Nurture / Drip</SelectItem>
                  <SelectItem value="triggered">Event Triggered</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">CTA / Offer URL (optional, tracked)</Label>
              <Input
                placeholder="https://bgos.site/your-business"
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">When Customer Replies</Label>
              <Select value={postReplyAction} onValueChange={setPostReplyAction}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="send_interactive_list">Send Interactive Catalog / Menu</SelectItem>
                  <SelectItem value="send_products">Send Featured Products</SelectItem>
                  <SelectItem value="send_custom_reply">Send Custom Follow-Up</SelectItem>
                  <SelectItem value="trigger_workflow">Trigger CRM Workflow</SelectItem>
                  <SelectItem value="none">Let AI Agent Handle Reply</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Message Preview / Fallback Text</Label>
            <Textarea
              rows={2}
              value={messageContent}
              onChange={(e) => setMessageContent(e.target.value)}
              placeholder="Hi {{name}}, check out our latest offer..."
            />
          </div>

          <div className="flex flex-wrap items-center gap-6 rounded-lg border bg-muted/20 p-3">
            <label className="flex items-center gap-2 text-xs font-medium">
              <Switch checked={trackClicks} onCheckedChange={setTrackClicks} />
              Track CTA Clicks
            </label>
            <label className="flex items-center gap-2 text-xs font-medium">
              <Switch checked={autoRetry} onCheckedChange={setAutoRetry} />
              Auto-Retry Failed Sends
            </label>
            <label className="flex items-center gap-2 text-xs font-medium">
              <Switch checked={emailFallback} onCheckedChange={setEmailFallback} />
              Email Fallback if Undelivered
            </label>

            <Button
              className="ml-auto bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={handleLaunch}
              disabled={submitting || templates.length === 0}
            >
              {submitting ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              ) : (
                <Send className="mr-1.5 size-4" />
              )}
              {mode === 'triggered' ? 'Save Triggered Rule' : 'Launch Broadcast'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="size-4 text-emerald-600" />
            Broadcast History ({campaigns.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" /> Loading broadcasts...
            </div>
          ) : campaigns.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No WhatsApp broadcasts launched yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {campaigns.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm">{c.name}</span>
                      <Badge variant="outline" className="text-[10px]">
                        {c.status}
                      </Badge>
                      {c.automation?.mode && (
                        <Badge variant="secondary" className="text-[10px]">
                          {c.automation.mode}
                        </Badge>
                      )}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      Template: {c.templateId || '—'} · Audience: {c.audienceType} · Post-reply: {c.automation?.postReplyFlow?.action || 'none'}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-muted-foreground">
                    <span><strong className="text-foreground">{c.sentCount}</strong>/{c.totalRecipients} sent</span>
                    <span><strong className="text-emerald-600">{c.readCount}</strong> read</span>
                    <span><strong className="text-sky-600">{c.clickedCount}</strong> clicks</span>
                    {c.failedCount > 0 && (
                      <span className="text-red-500"><strong>{c.failedCount}</strong> failed</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
