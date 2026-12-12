'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Bot, Languages, RefreshCw, Send, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export type VirtualCmoActionKey =
  | 'open_geo_grid'
  | 'open_reviews'
  | 'open_protection'
  | 'open_food_menu'
  | 'open_posts'
  | 'open_settings';

interface VirtualCmoContext {
  business: {
    name: string;
    category: string;
    city: string;
    isRestaurant: boolean;
    foodMenuItemsCount: number;
    replyLanguage: string;
    protectionStatus: string;
    protectionDriftCount: number;
  };
  audit: {
    score: number;
    grade: string;
    missingCount: number;
    suspensionRiskLevel: string;
  };
  rankings: {
    trackedKeywordsCount: number;
    recentGridScans: Array<{ keyword: string; avgRank: number | null; top3Pct: number | null }>;
  };
  reviews: {
    sampleCount: number;
    avgRating: number | null;
    unrepliedCount: number;
  };
  performance30d: {
    totalViews: number;
    callClicks: number;
    directionRequests: number;
  } | null;
  suggestedPrompts: string[];
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: Array<{ key: VirtualCmoActionKey; label: string }>;
}

interface Props {
  onNavigateAction?: (actionKey: VirtualCmoActionKey) => void;
}

export function VirtualCmoPanel({ onNavigateAction }: Props) {
  const [context, setContext] = useState<VirtualCmoContext | null>(null);
  const [loadingContext, setLoadingContext] = useState(true);
  const [language, setLanguage] = useState<'English' | 'Hindi'>('English');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const loadContext = useCallback(async () => {
    setLoadingContext(true);
    setError(null);
    try {
      const res = await fetch('/api/bgos/virtual-cmo', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not load Virtual CMO context');
      }
      const ctx = data.context as VirtualCmoContext;
      setContext(ctx);
      if (String(ctx?.business?.replyLanguage || '').toLowerCase() === 'hindi') {
        setLanguage('Hindi');
      }
      setMessages((prev) =>
        prev.length > 0
          ? prev
          : [
              {
                id: 'welcome',
                role: 'assistant',
                content: `I’m your Virtual CMO for **${ctx.business.name}**. Ask me anything about your Google Maps rankings (${ctx.rankings.trackedKeywordsCount} tracked keywords), ${ctx.reviews.unrepliedCount} unreplied reviews, or your ${ctx.audit.score}/100 GBP health score.`,
                actions: [
                  ...(ctx.business.protectionDriftCount > 0
                    ? [{ key: 'open_protection' as const, label: 'Review Profile Protection' }]
                    : []),
                  { key: 'open_geo_grid' as const, label: 'Inspect Geo-Grid & Keywords' },
                  { key: 'open_reviews' as const, label: 'Reply to Customer Reviews' },
                ],
              },
            ],
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize Virtual CMO');
    } finally {
      setLoadingContext(false);
    }
  }, []);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const askVirtualCmo = async (questionText: string) => {
    const clean = questionText.trim();
    if (!clean || sending) return;
    setError(null);
    setInput('');

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: clean,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setSending(true);

    try {
      const res = await fetch('/api/bgos/virtual-cmo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: clean,
          language,
          history: messages
            .filter((m) => m.id !== 'welcome')
            .slice(-6)
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Virtual CMO request failed');
      }
      if (data.context) setContext(data.context);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: String(data.reply || ''),
          actions: Array.isArray(data.actions) ? data.actions : [],
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate strategy advice');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
      {/* Header */}
      <div className="p-4 sm:p-5 border-b border-slate-200/80 dark:border-slate-800 bg-gradient-to-r from-emerald-50/70 via-white to-slate-50 dark:from-emerald-950/30 dark:via-slate-900 dark:to-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="size-10 rounded-xl bg-[#009F50] text-white flex items-center justify-center shrink-0 shadow-xs">
            <Bot className="size-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Virtual CMO Growth Advisor
              </h2>
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700 text-[10px]">
                Live Data Grounded
              </Badge>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              Trained on your live GBP audit, Maps Geo-Grid scans, 30-day calls/views & customer reviews.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setLanguage((l) => (l === 'English' ? 'Hindi' : 'English'))}
            className="h-8 rounded-xl text-xs gap-1.5"
          >
            <Languages className="size-3.5" />
            <span>{language === 'Hindi' ? 'हिंदी' : 'English'}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadContext()}
            disabled={loadingContext}
            className="h-8 rounded-xl text-xs gap-1.5"
          >
            <RefreshCw className={cn('size-3.5', loadingContext && 'animate-spin')} />
            <span>Refresh Data</span>
          </Button>
        </div>
      </div>

      {/* Live Metric Pills */}
      {context && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-4 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200/70 dark:border-slate-800 text-xs">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
            <p className="text-[10px] text-slate-500 uppercase">GBP Health</p>
            <p className="font-bold text-slate-900 dark:text-white mt-0.5">
              {context.audit.score}/100 ({context.audit.grade})
            </p>
          </div>
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
            <p className="text-[10px] text-slate-500 uppercase">Reviews</p>
            <p className="font-bold text-slate-900 dark:text-white mt-0.5">
              {context.reviews.avgRating !== null ? `${context.reviews.avgRating}★ avg` : 'No ratings'} ·{' '}
              {context.reviews.unrepliedCount} unreplied
            </p>
          </div>
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
            <p className="text-[10px] text-slate-500 uppercase">Tracked Keywords</p>
            <p className="font-bold text-slate-900 dark:text-white mt-0.5">
              {context.rankings.trackedKeywordsCount} keywords · {context.rankings.recentGridScans.length} scans
            </p>
          </div>
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
            <p className="text-[10px] text-slate-500 uppercase">30d Views / Calls</p>
            <p className="font-bold text-slate-900 dark:text-white mt-0.5">
              {context.performance30d
                ? `${context.performance30d.totalViews} views · ${context.performance30d.callClicks} calls`
                : 'Connect GBP insights'}
            </p>
          </div>
        </div>
      )}

      {/* Quick Prompts */}
      {context?.suggestedPrompts && context.suggestedPrompts.length > 0 && (
        <div className="px-4 pt-3 pb-1 flex flex-wrap gap-2">
          {context.suggestedPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => void askVirtualCmo(prompt)}
              disabled={sending}
              className="text-left text-[11px] font-medium px-3 py-1.5 rounded-full border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-900 transition disabled:opacity-50 flex items-center gap-1"
            >
              <Sparkles className="size-3 shrink-0 text-[#009F50]" />
              <span>{prompt}</span>
            </button>
          ))}
        </div>
      )}

      {/* Chat Thread */}
      <div className="p-4 space-y-3 max-h-[420px] overflow-y-auto">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={cn(
              'flex flex-col gap-2 max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed',
              msg.role === 'user'
                ? 'ml-auto bg-slate-900 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100',
            )}
          >
            <div className="whitespace-pre-wrap">{msg.content}</div>
            {msg.role === 'assistant' && msg.actions && msg.actions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {msg.actions.map((act) => (
                  <Button
                    key={act.key}
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigateAction?.(act.key)}
                    className="h-7 rounded-lg bg-white dark:bg-slate-900 text-[11px] font-semibold gap-1 px-2.5"
                  >
                    <span>{act.label}</span>
                    <ArrowUpRight className="size-3" />
                  </Button>
                ))}
              </div>
            )}
          </div>
        ))}
        {sending && (
          <div className="rounded-2xl bg-slate-100 dark:bg-slate-800 px-4 py-2.5 text-xs text-slate-500 w-fit">
            Analyzing your rankings, reviews & GBP health...
          </div>
        )}
      </div>

      {error && (
        <div className="mx-4 mb-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* Input Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void askVirtualCmo(input);
        }}
        className="p-4 border-t border-slate-200/80 dark:border-slate-800 flex items-center gap-2 bg-slate-50/50 dark:bg-slate-950/30"
      >
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            language === 'Hindi'
              ? 'अपने Google रैंकिंग, रिव्यूज़ या कॉल्स बढ़ाने के लिए पूछें...'
              : 'Ask your Virtual CMO how to rank higher or convert more calls...'
          }
          className="rounded-xl text-xs h-10 bg-white dark:bg-slate-900"
          disabled={sending}
        />
        <Button
          type="submit"
          disabled={sending || !input.trim()}
          className="h-10 rounded-xl bg-[#009F50] hover:bg-[#008A45] text-white px-4 text-xs gap-1.5 shrink-0"
        >
          <Send className="size-3.5" />
          <span>Ask CMO</span>
        </Button>
      </form>
    </div>
  );
}
