'use client';

import { useCallback, useEffect, useState } from 'react';
import { Code, Key, Webhook, Plus, Trash2, Copy, CheckCircle2, Play, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';

interface ApiKeyRow {
  id: string;
  name: string;
  scopes: string[];
  lastUsed?: string | null;
  createdAt: string;
}

interface EventWebhookRow {
  id: string;
  name: string;
  event: string;
  url: string;
  active: boolean;
}

interface EventTypeOption {
  value: string;
  label: string;
  description: string;
}

const DEFAULT_SCOPES = [
  'whatsapp:send',
  'campaigns:write',
  'events:read',
  'events:write',
  'forms:read',
  'forms:write',
];

export function DeveloperSettings() {
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [webhooks, setWebhooks] = useState<EventWebhookRow[]>([]);
  const [eventTypes, setEventTypes] = useState<EventTypeOption[]>([]);
  const [loading, setLoading] = useState(true);

  // API key creation
  const [newKeyName, setNewKeyName] = useState('');
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  // Webhook creation
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [whEvent, setWhEvent] = useState('job.created');
  const [creatingWh, setCreatingWh] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [keysRes, whRes] = await Promise.all([
        fetch('/api/api-keys'),
        fetch('/api/event-webhooks'),
      ]);
      if (keysRes.ok) {
        const kj = await keysRes.json();
        setKeys(Array.isArray(kj.keys) ? kj.keys : []);
      }
      if (whRes.ok) {
        const wj = await whRes.json();
        setWebhooks(Array.isArray(wj.webhooks) ? wj.webhooks : []);
        setEventTypes(Array.isArray(wj.eventTypes) ? wj.eventTypes : []);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateKey = async () => {
    if (!newKeyName.trim()) {
      toast.error('Key name is required');
      return;
    }
    setCreatingKey(true);
    try {
      const res = await fetch('/api/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newKeyName.trim(),
          scopes: DEFAULT_SCOPES,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Failed to create API key');
        return;
      }
      setRevealedKey(json.apiKey || null);
      setNewKeyName('');
      toast.success('API key issued — copy it now');
      void loadAll();
    } catch {
      toast.error('Network error creating API key');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeKey = async (id: string) => {
    try {
      const res = await fetch(`/api/api-keys/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        toast.error('Failed to revoke key');
        return;
      }
      setKeys((prev) => prev.filter((k) => k.id !== id));
      toast.success('API key revoked');
    } catch {
      toast.error('Network error revoking key');
    }
  };

  const handleCreateWebhook = async () => {
    if (!whName.trim() || !whUrl.trim()) {
      toast.error('Webhook name and URL are required');
      return;
    }
    setCreatingWh(true);
    try {
      const res = await fetch('/api/event-webhooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: whName.trim(),
          url: whUrl.trim(),
          event: whEvent,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Failed to create webhook');
        return;
      }
      setWhName('');
      setWhUrl('');
      toast.success('Webhook endpoint added');
      void loadAll();
    } catch {
      toast.error('Failed to add webhook');
    } finally {
      setCreatingWh(false);
    }
  };

  const handleDeleteWebhook = async (id: string) => {
    try {
      const res = await fetch(`/api/event-webhooks/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setWebhooks((prev) => prev.filter((w) => w.id !== id));
        toast.success('Webhook removed');
      }
    } catch {
      toast.error('Failed to remove webhook');
    }
  };

  const handleTestWebhook = async (webhookId: string) => {
    try {
      const res = await fetch('/api/event-webhooks/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookId }),
      });
      if (res.ok) {
        toast.success('Test payload dispatched');
      } else {
        toast.error('Webhook test failed');
      }
    } catch {
      toast.error('Failed to test webhook');
    }
  };

  return (
    <div className="space-y-6">
      {/* Public API Keys Section */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Key className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Public API Keys</h2>
              <p className="text-xs text-slate-500">
                Issue scoped <code className="font-mono">x-api-key</code> credentials for <code className="font-mono">/api/v1/whatsapp/send</code>, <code className="font-mono">/api/v1/campaigns/trigger</code>, <code className="font-mono">/api/v1/events</code>, and <code className="font-mono">/api/v1/forms</code>.
              </p>
            </div>
          </div>
          <Badge variant="outline" className="text-xs">{keys.length} active</Badge>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <Input
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            placeholder="e.g. CRM / n8n Production Key"
            className="h-9 rounded-xl text-xs"
          />
          <Button size="sm" onClick={() => void handleCreateKey()} disabled={creatingKey} className="h-9 rounded-xl text-xs gap-1.5 shrink-0">
            {creatingKey ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            Generate API Key
          </Button>
        </div>

        {revealedKey && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-emerald-800 flex items-center gap-1">
                <CheckCircle2 className="size-3.5" /> Save this key now — it will not be shown again:
              </p>
              <code className="text-xs font-mono text-emerald-950 break-all">{revealedKey}</code>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                navigator.clipboard?.writeText(revealedKey);
                toast.success('Copied API key');
              }}
              className="h-8 rounded-lg text-xs shrink-0 gap-1"
            >
              <Copy className="size-3" /> Copy
            </Button>
          </div>
        )}

        {loading ? (
          <p className="text-xs text-slate-400">Loading keys...</p>
        ) : keys.length === 0 ? (
          <p className="text-xs text-slate-400">No API keys issued yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {keys.map((k) => (
              <div key={k.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800">{k.name}</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Scopes: {k.scopes.join(', ')}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void handleRevokeKey(k.id)}
                  className="h-8 rounded-lg text-xs text-red-600 hover:bg-red-50 gap-1"
                >
                  <Trash2 className="size-3.5" /> Revoke
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Outbound Webhooks Section */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Webhook className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Outbound Event Webhooks</h2>
              <p className="text-xs text-slate-500">
                Receive signed POST notifications when workspace events trigger.
              </p>
            </div>
          </div>
          <Badge variant="outline" className="text-xs">{webhooks.length} endpoints</Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-3">
            <Label className="text-[11px] font-semibold">Name</Label>
            <Input value={whName} onChange={(e) => setWhName(e.target.value)} placeholder="CRM Sync" className="mt-1 h-9 rounded-xl text-xs" />
          </div>
          <div className="sm:col-span-3">
            <Label className="text-[11px] font-semibold">Event</Label>
            <Select value={whEvent} onValueChange={setWhEvent}>
              <SelectTrigger className="mt-1 h-9 rounded-xl text-xs"><SelectValue /></SelectTrigger>
              <SelectContent className="text-xs">
                {(eventTypes.length > 0 ? eventTypes : [{ value: 'job.created', label: 'Job Created', description: '' }]).map((et) => (
                  <SelectItem key={et.value} value={et.value}>{et.label} ({et.value})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-4">
            <Label className="text-[11px] font-semibold">Endpoint URL</Label>
            <Input value={whUrl} onChange={(e) => setWhUrl(e.target.value)} placeholder="https://example.com/webhook" className="mt-1 h-9 rounded-xl text-xs" />
          </div>
          <div className="sm:col-span-2 flex items-end">
            <Button size="sm" onClick={() => void handleCreateWebhook()} disabled={creatingWh} className="w-full h-9 rounded-xl text-xs">
              {creatingWh ? 'Adding...' : 'Add Webhook'}
            </Button>
          </div>
        </div>

        {webhooks.length > 0 && (
          <div className="divide-y divide-slate-100">
            {webhooks.map((wh) => (
              <div key={wh.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-800">{wh.name}</span>
                    <Badge variant="secondary" className="text-[10px] font-mono">{wh.event}</Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">{wh.url}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button size="sm" variant="outline" onClick={() => void handleTestWebhook(wh.id)} className="h-8 rounded-lg text-xs gap-1">
                    <Play className="size-3" /> Test
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void handleDeleteWebhook(wh.id)} className="h-8 rounded-lg text-xs text-red-600 hover:bg-red-50">
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Quick API Examples */}
      <div className="rounded-2xl border border-slate-200 bg-slate-900 text-slate-100 p-5 space-y-2">
        <div className="flex items-center gap-2 text-xs font-bold">
          <Code className="size-4 text-emerald-400" /> Quick cURL Example (WhatsApp Template Send)
        </div>
        <pre className="text-[11px] font-mono text-emerald-200 overflow-x-auto leading-relaxed">
{`curl -X POST https://bgos.site/api/v1/whatsapp/send \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: fieseros_your_key_here" \\
  -d '{"to":"+919876543210","type":"template","templateName":"utility_booking_confirmation","message":"Booking confirmed"}'`}
        </pre>
      </div>
    </div>
  );
}
