'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, KeyRound, Plus, Sparkles, Terminal, Trash2 } from 'lucide-react';
import { authFetch } from '@/lib/auth-fetch';

interface ApiKeyRow {
  id: string;
  name: string;
  scopes: string[];
  lastUsed: string | null;
  createdAt: string;
}

type ClientId = 'claude' | 'chatgpt' | 'cursor' | 'hermes' | 'muse' | 'grok';

const CLIENTS: Array<{ id: ClientId; label: string; hint: string }> = [
  { id: 'claude', label: 'Claude', hint: 'Claude Desktop / Claude.ai MCP connector' },
  { id: 'chatgpt', label: 'ChatGPT', hint: 'ChatGPT MCP / Custom GPT Actions' },
  { id: 'cursor', label: 'Cursor', hint: '~/.cursor/mcp.json' },
  { id: 'hermes', label: 'Hermes', hint: 'Hermes agent MCP server config' },
  { id: 'muse', label: 'Muse', hint: 'Muse remote MCP integration' },
  { id: 'grok', label: 'Grok', hint: 'Grok tool / MCP connector' },
];

const EXAMPLE_PROMPTS = [
  'Check my connected social accounts and schedule 5 posts for next week across Instagram, Facebook, LinkedIn, Threads, and Google Business.',
  'Generate a promotional post for our weekend offer and publish it to LinkedIn and Threads right now.',
  'Show me my last 30 days of social media analytics and recommend the best performing platform.',
];

export function SocialMcpPanel() {
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [keyName, setKeyName] = useState('BGOS Social MCP');
  const [newPlainKey, setNewPlainKey] = useState<string | null>(null);
  const [selectedClient, setSelectedClient] = useState<ClientId>('claude');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPaidSubscriber, setIsPaidSubscriber] = useState<boolean | null>(null);

  const origin = useMemo(() => {
    if (typeof window !== 'undefined') return window.location.origin;
    return 'https://bgos.site';
  }, []);

  const mcpUrl = `${origin}/api/mcp/social`;

  const loadKeys = useCallback(async () => {
    setLoading(true);
    try {
      const [keysRes, billingRes] = await Promise.all([
        authFetch('/api/api-keys'),
        authFetch('/api/bgos/billing'),
      ]);
      if (keysRes.ok) {
        const data = (await keysRes.json()) as { keys?: ApiKeyRow[] };
        setKeys(Array.isArray(data.keys) ? data.keys : []);
      }
      if (billingRes.ok) {
        const bData = (await billingRes.json()) as { entitlement?: { isPaid?: boolean } };
        setIsPaidSubscriber(Boolean(bData?.entitlement?.isPaid));
      } else {
        setIsPaidSubscriber(false);
      }
    } catch {
      setIsPaidSubscriber(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const handleCreateKey = async () => {
    if (!keyName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await authFetch('/api/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: keyName.trim(),
          scopes: ['social:read', 'social:write', 'social:publish', 'social:analytics'],
        }),
      });
      const data = (await res.json()) as { apiKey?: string; error?: string };
      if (!res.ok || !data.apiKey) {
        setError(data.error || 'Failed to create API key');
        return;
      }
      setNewPlainKey(data.apiKey);
      await loadKeys();
    } catch {
      setError('Network error creating API key');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      const res = await authFetch(`/api/api-keys/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setKeys((prev) => prev.filter((k) => k.id !== id));
      }
    } catch {
      // ignore
    }
  };

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      // ignore
    }
  };

  const tokenPlaceholder = newPlainKey || 'YOUR_BGOS_API_KEY';

  const clientSnippet = useMemo(() => {
    if (selectedClient === 'chatgpt') {
      return JSON.stringify(
        {
          mcp_server_url: mcpUrl,
          authentication: {
            type: 'bearer',
            token: tokenPlaceholder,
          },
        },
        null,
        2,
      );
    }
    return JSON.stringify(
      {
        mcpServers: {
          'bgos-social': {
            url: mcpUrl,
            headers: {
              Authorization: `Bearer ${tokenPlaceholder}`,
            },
          },
        },
      },
      null,
      2,
    );
  }, [mcpUrl, selectedClient, tokenPlaceholder]);

  return (
    <div className="space-y-6">
      {/* Header & Platform Status */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
              <Terminal className="size-5 text-primary" />
              Social Media MCP &amp; API Access
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Connect Claude, ChatGPT, Cursor, Hermes, Muse, or Grok directly to your BGOS social accounts to draft, schedule, bulk-plan, and publish posts.
            </p>
          </div>
          <div className="text-xs font-mono bg-muted px-3 py-1.5 rounded-lg border border-border break-all">
            {mcpUrl}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {[
            { name: 'Google Business', active: true },
            { name: 'Facebook', active: true },
            { name: 'Instagram', active: true },
            { name: 'Threads', active: true },
            { name: 'LinkedIn', active: true },
            { name: 'TikTok', active: false },
            { name: 'X (Twitter)', active: false },
            { name: 'Pinterest', active: false },
          ].map((p) => (
            <span
              key={p.name}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                p.active
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                  : 'bg-muted text-muted-foreground border-border'
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${p.active ? 'bg-emerald-500' : 'bg-amber-500'}`}
              />
              {p.name}
              {!p.active && <span className="text-[10px] opacity-80">· Coming soon</span>}
            </span>
          ))}
        </div>
      </div>

      {/* API Key Management */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <KeyRound className="size-4 text-primary" />
            MCP &amp; REST API Keys
          </h3>
        </div>

        {isPaidSubscriber === false ? (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-1.5">
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
              Paid Subscription Required
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-300/90">
              Social Media MCP &amp; API key generation is available exclusively for paid BGOS subscribers. Upgrade your plan in Settings → Billing to generate keys and connect Claude, ChatGPT, Cursor, Hermes, Muse, or Grok.
            </p>
          </div>
        ) : (
        <>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="Key label (e.g. Claude Desktop)"
            className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={handleCreateKey}
            disabled={creating || !keyName.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <Plus className="size-4" />
            {creating ? 'Generating...' : 'Generate Social MCP Key'}
          </button>
        </div>

        {error && <p className="text-xs text-destructive">{error}</p>}

        {newPlainKey && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-2">
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              Save this key now — it will not be shown again:
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-background/80 px-2.5 py-1.5 rounded border border-border break-all">
                {newPlainKey}
              </code>
              <button
                type="button"
                onClick={() => copyText('new-key', newPlainKey)}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium"
              >
                {copiedId === 'new-key' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                Copy
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          {loading ? (
            <p className="text-xs text-muted-foreground">Loading keys...</p>
          ) : keys.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No API keys yet. Generate one above to connect your AI assistant.
            </p>
          ) : (
            keys.map((k) => (
              <div
                key={k.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="font-semibold text-foreground">{k.name}</div>
                  <div className="text-muted-foreground mt-0.5">
                    Scopes: {k.scopes.join(', ') || 'default'}
                    {k.lastUsed ? ` · Last used ${new Date(k.lastUsed).toLocaleDateString()}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevoke(k.id)}
                  className="text-muted-foreground hover:text-destructive p-1.5 rounded-lg"
                  title="Revoke key"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))
          )}
        </div>
        </>
        )}
      </div>

      {/* Client Setup Snippets */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">Connect AI Clients</h3>
          <div className="flex flex-wrap gap-1.5">
            {CLIENTS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedClient(c.id)}
                className={`px-3 py-1 rounded-lg text-xs font-medium border transition ${
                  selectedClient === c.id
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          {CLIENTS.find((c) => c.id === selectedClient)?.hint}
        </p>

        <div className="relative">
          <pre className="rounded-xl border border-border bg-muted/60 p-3.5 text-xs font-mono overflow-x-auto">
            {clientSnippet}
          </pre>
          <button
            type="button"
            onClick={() => copyText('snippet', clientSnippet)}
            className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium"
          >
            {copiedId === 'snippet' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            Copy
          </button>
        </div>
      </div>

      {/* Copy-Paste Prompts */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Sparkles className="size-4 text-primary" />
          Copy-Paste Agent Prompts
        </h3>
        <div className="space-y-2">
          {EXAMPLE_PROMPTS.map((prompt, idx) => (
            <div
              key={idx}
              className="flex items-start justify-between gap-3 rounded-xl border border-border bg-background p-3 text-xs"
            >
              <span className="text-foreground leading-relaxed">{prompt}</span>
              <button
                type="button"
                onClick={() => copyText(`prompt-${idx}`, prompt)}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs"
              >
                {copiedId === `prompt-${idx}` ? (
                  <Check className="size-3.5" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                Copy
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
