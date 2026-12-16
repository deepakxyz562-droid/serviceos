'use client';

import React, { useState } from 'react';
import { CalendarClock, CheckCircle2, Plus, Send, Trash2, Upload } from 'lucide-react';
import { authFetch } from '@/lib/auth-fetch';

interface BulkRow {
  id: string;
  content: string;
  scheduledAt: string;
  platforms: string[];
  mediaUrl: string;
}

const ACTIVE_PLATFORM_OPTIONS = [
  { id: 'googlebusiness', label: 'Google Business' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'threads', label: 'Threads' },
  { id: 'linkedin', label: 'LinkedIn' },
];

function makeRow(): BulkRow {
  const tomorrow = new Date(Date.now() + 86_400_000);
  tomorrow.setMinutes(0, 0, 0);
  return {
    id: Math.random().toString(36).slice(2, 10),
    content: '',
    scheduledAt: tomorrow.toISOString().slice(0, 16),
    platforms: ['facebook', 'linkedin', 'threads'],
    mediaUrl: '',
  };
}

export function BulkSchedulerPanel() {
  const [rows, setRows] = useState<BulkRow[]>([makeRow()]);
  const [csvInput, setCsvInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [summary, setSummary] = useState<{
    total: number;
    succeeded: number;
    failed: number;
    results: Array<{ index: number; success: boolean; error?: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const togglePlatform = (rowId: string, platform: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const exists = r.platforms.includes(platform);
        return {
          ...r,
          platforms: exists
            ? r.platforms.filter((p) => p !== platform)
            : [...r.platforms, platform],
        };
      }),
    );
  };

  const handleImportCsv = () => {
    const lines = csvInput
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const imported: BulkRow[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (i === 0 && line.toLowerCase().startsWith('content,')) continue;
      const [content, scheduledAt, platformsRaw, mediaUrl] = line.split(',').map((s) => s?.trim() || '');
      if (!content) continue;
      const platforms = platformsRaw
        ? platformsRaw.split('|').map((p) => p.trim().toLowerCase()).filter(Boolean)
        : ['facebook', 'linkedin'];
      imported.push({
        id: Math.random().toString(36).slice(2, 10),
        content,
        scheduledAt: scheduledAt ? scheduledAt.slice(0, 16) : makeRow().scheduledAt,
        platforms,
        mediaUrl: mediaUrl || '',
      });
    }

    if (imported.length > 0) {
      setRows(imported.slice(0, 50));
      setCsvInput('');
    }
  };

  const handleSubmit = async () => {
    const validRows = rows.filter((r) => r.content.trim());
    if (validRows.length === 0) {
      setError('Add at least one post with content.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSummary(null);
    try {
      const res = await authFetch('/api/social/bulk-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          posts: validRows.map((r) => ({
            content: r.content.trim(),
            scheduledAt: r.scheduledAt ? new Date(r.scheduledAt).toISOString() : undefined,
            platforms: r.platforms,
            mediaUrls: r.mediaUrl.trim() ? [r.mediaUrl.trim()] : [],
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Bulk schedule failed');
        return;
      }
      setSummary(data);
    } catch {
      setError('Network error while bulk scheduling');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
              <CalendarClock className="size-5 text-primary" />
              Bulk Scheduler
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Queue up to 50 scheduled posts at once across Google Business, Facebook, Instagram, Threads, and LinkedIn.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRows((prev) => (prev.length < 50 ? [...prev, makeRow()] : prev))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold hover:bg-muted"
          >
            <Plus className="size-3.5" />
            Add Row
          </button>
        </div>

        {/* Optional CSV Quick Import */}
        <div className="rounded-xl border border-border bg-muted/40 p-3.5 space-y-2">
          <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <Upload className="size-3.5 text-primary" />
            Quick CSV Import (format: content, ISO_date, platform1|platform2, mediaUrl)
          </div>
          <textarea
            rows={2}
            value={csvInput}
            onChange={(e) => setCsvInput(e.target.value)}
            placeholder="Spring HVAC tune-up is 20% off this week!, 2026-12-20T10:00, facebook|linkedin|threads, https://..."
            className="w-full rounded-lg border border-border bg-background p-2 text-xs font-mono"
          />
          <button
            type="button"
            onClick={handleImportCsv}
            disabled={!csvInput.trim()}
            className="rounded-lg border border-border bg-background px-3 py-1 text-xs font-medium disabled:opacity-50"
          >
            Parse CSV into Rows
          </button>
        </div>

        {/* Rows */}
        <div className="space-y-3">
          {rows.map((row, idx) => (
            <div
              key={row.id}
              className="rounded-xl border border-border bg-background p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted-foreground">Post #{idx + 1}</span>
                {rows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>

              <textarea
                rows={2}
                value={row.content}
                onChange={(e) =>
                  setRows((prev) =>
                    prev.map((r) => (r.id === row.id ? { ...r, content: e.target.value } : r)),
                  )
                }
                placeholder="Write post caption..."
                className="w-full rounded-lg border border-border bg-card p-2 text-xs"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="datetime-local"
                  value={row.scheduledAt}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r) => (r.id === row.id ? { ...r, scheduledAt: e.target.value } : r)),
                    )
                  }
                  className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs"
                />
                <input
                  type="url"
                  value={row.mediaUrl}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r) => (r.id === row.id ? { ...r, mediaUrl: e.target.value } : r)),
                    )
                  }
                  placeholder="Optional image/video URL (required for IG)"
                  className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {ACTIVE_PLATFORM_OPTIONS.map((p) => {
                  const active = row.platforms.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => togglePlatform(row.id, p.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                        active
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-card text-muted-foreground border-border'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {error && <p className="text-xs text-destructive">{error}</p>}

        {summary && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs space-y-1">
            <div className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="size-4" />
              Scheduled {summary.succeeded} of {summary.total} posts ({summary.failed} failed)
            </div>
            {summary.results
              .filter((r) => !r.success)
              .map((r) => (
                <div key={r.index} className="text-destructive">
                  Post #{r.index + 1}: {r.error}
                </div>
              ))}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <Send className="size-3.5" />
            {submitting ? 'Scheduling...' : `Schedule ${rows.length} Post${rows.length > 1 ? 's' : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
}
