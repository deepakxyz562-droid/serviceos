'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export type GbpProtectionField =
  | 'title'
  | 'phone'
  | 'website'
  | 'address'
  | 'category'
  | 'regularHours';

export interface GbpProtectionDriftItem {
  field: GbpProtectionField;
  label: string;
  expectedValue: string;
  liveValue: string;
  detectedAt: string;
  severity: 'high' | 'medium';
  autoRevertible: boolean;
}

export interface GbpProtectionSnapshot {
  title: string;
  phone: string;
  website: string;
  address: string;
  category: string;
  capturedAt: string;
}

export interface GbpProfileProtectionState {
  enabled: boolean;
  status: 'unconfigured' | 'protected' | 'drift_detected';
  baseline: GbpProtectionSnapshot | null;
  liveSnapshot?: GbpProtectionSnapshot | null;
  drifts: GbpProtectionDriftItem[];
  lastCheckedAt: string | null;
  lastAlertedAt: string | null;
  lastRevertedAt: string | null;
  lastError?: string | null;
}

interface Props {
  compact?: boolean;
  onOpenSettings?: () => void;
  onChanged?: () => void;
}

export function GbpProtectionCard({ compact = false, onOpenSettings, onChanged }: Props) {
  const [state, setState] = useState<GbpProfileProtectionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadProtection = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/gbp/protection', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not load profile protection status');
      }
      setState(data.protection || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load protection status');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProtection();
  }, [loadProtection]);

  const runAction = async (
    action: 'enable_lock' | 'disable' | 'check_now' | 'accept_live' | 'revert_drift',
    fields?: GbpProtectionField[],
  ) => {
    setBusyAction(action);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/gbp/protection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...(fields ? { fields } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Profile protection action failed');
      }
      setState(data.protection || null);
      if (data.message) setNotice(String(data.message));
      if (Array.isArray(data.warnings) && data.warnings.length > 0) {
        setError(String(data.warnings[0]));
      }
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile protection');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !state) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs text-slate-500">
        Checking Google Profile Protection Lock...
      </div>
    );
  }

  const hasDrift = Boolean(state?.enabled && state.drifts.length > 0);
  const isProtected = Boolean(state?.enabled && state.drifts.length === 0);

  if (compact && !hasDrift) {
    return (
      <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={cn(
              'size-9 rounded-xl flex items-center justify-center shrink-0',
              isProtected
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
            )}
          >
            {isProtected ? <ShieldCheck className="size-4.5" /> : <Shield className="size-4.5" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Google Profile Protection Lock
              </span>
              <Badge
                variant="outline"
                className={cn(
                  'text-[10px] font-semibold',
                  isProtected
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-slate-50 text-slate-600',
                )}
              >
                {isProtected ? 'Protected' : 'Not Armed'}
              </Badge>
            </div>
            <p className="text-[11px] text-slate-500 truncate">
              {isProtected && state?.lastCheckedAt
                ? `Baseline verified (${new Date(state.lastCheckedAt).toLocaleDateString()}). Daily drift monitor active.`
                : 'Lock your business name, phone, website, category & hours against competitor or Google auto-edits.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!state?.enabled ? (
            <Button
              size="sm"
              onClick={() => void runAction('enable_lock')}
              disabled={busyAction !== null}
              className="h-8 rounded-xl bg-[#009F50] hover:bg-[#008A45] text-white text-xs gap-1.5"
            >
              <Lock className="size-3.5" />
              <span>{busyAction === 'enable_lock' ? 'Locking...' : 'Enable Protection'}</span>
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void runAction('check_now')}
                disabled={busyAction !== null}
                className="h-8 rounded-xl text-xs gap-1"
              >
                <RefreshCw className={cn('size-3.5', busyAction === 'check_now' && 'animate-spin')} />
                <span>Check Now</span>
              </Button>
              {onOpenSettings && (
                <Button variant="ghost" size="sm" onClick={onOpenSettings} className="h-8 rounded-xl text-xs">
                  Manage
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'rounded-2xl border p-5 space-y-4 shadow-xs',
        hasDrift
          ? 'border-rose-300 bg-rose-50/60 dark:border-rose-900 dark:bg-rose-950/20'
          : isProtected
            ? 'border-emerald-200/80 bg-white dark:border-emerald-900/50 dark:bg-slate-900'
            : 'border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900',
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            className={cn(
              'size-10 rounded-xl flex items-center justify-center shrink-0',
              hasDrift
                ? 'bg-rose-600 text-white'
                : isProtected
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-900 text-white',
            )}
          >
            {hasDrift ? (
              <ShieldAlert className="size-5" />
            ) : isProtected ? (
              <ShieldCheck className="size-5" />
            ) : (
              <Shield className="size-5" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Google Profile Protection Monitor
              </h3>
              <Badge
                variant="outline"
                className={cn(
                  'text-[11px] font-semibold',
                  hasDrift
                    ? 'border-rose-300 bg-rose-100 text-rose-800'
                    : isProtected
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-slate-100 text-slate-700',
                )}
              >
                {hasDrift
                  ? `${state?.drifts.length} Unapproved Edit(s)`
                  : isProtected
                    ? 'Locked & Protected'
                    : 'Not Armed'}
              </Badge>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              {hasDrift
                ? 'Live Google Business Profile values differ from your locked owner baseline. Review and revert with 1 click.'
                : isProtected
                  ? 'Compares live Google Business Profile name, phone, website, category, address & hours daily against your saved baseline.'
                  : 'Capture your verified Google Business Profile details as a locked baseline to detect third-party or AI-suggested edits.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!state?.enabled ? (
            <Button
              size="sm"
              onClick={() => void runAction('enable_lock')}
              disabled={busyAction !== null}
              className="rounded-xl bg-[#009F50] hover:bg-[#008A45] text-white text-xs gap-1.5"
            >
              <Lock className="size-3.5" />
              <span>{busyAction === 'enable_lock' ? 'Locking Baseline...' : 'Enable Protection Lock'}</span>
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void runAction('check_now')}
                disabled={busyAction !== null}
                className="rounded-xl text-xs gap-1.5"
              >
                <RefreshCw className={cn('size-3.5', busyAction === 'check_now' && 'animate-spin')} />
                <span>{busyAction === 'check_now' ? 'Checking...' : 'Check Live Now'}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void runAction('disable')}
                disabled={busyAction !== null}
                className="rounded-xl text-xs gap-1.5 text-slate-600"
              >
                <Unlock className="size-3.5" />
                <span>Pause Lock</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {(error || state?.lastError) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 flex items-center gap-2">
          <AlertTriangle className="size-4 shrink-0" />
          <span>{error || state?.lastError}</span>
        </div>
      )}

      {hasDrift && state && (
        <div className="space-y-3">
          <div className="space-y-2">
            {state.drifts.map((drift) => (
              <div
                key={drift.field}
                className="rounded-xl border border-rose-200 bg-white dark:bg-slate-900 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 text-xs min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">{drift.label}</span>
                    <Badge
                      variant="outline"
                      className={cn(
                        'text-[10px]',
                        drift.severity === 'high'
                          ? 'border-rose-200 bg-rose-50 text-rose-700'
                          : 'border-amber-200 bg-amber-50 text-amber-700',
                      )}
                    >
                      {drift.severity.toUpperCase()}
                    </Badge>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 break-words">
                    <span className="font-semibold text-emerald-700">Saved:</span> {drift.expectedValue}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300 break-words">
                    <span className="font-semibold text-rose-700">Live on Google:</span> {drift.liveValue}
                  </p>
                </div>

                {drift.autoRevertible && (
                  <Button
                    size="sm"
                    onClick={() => void runAction('revert_drift', [drift.field])}
                    disabled={busyAction !== null}
                    className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs gap-1.5 shrink-0"
                  >
                    <RotateCcw className="size-3.5" />
                    <span>Revert Field</span>
                  </Button>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => void runAction('revert_drift')}
              disabled={busyAction !== null}
              className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs gap-1.5"
            >
              <RotateCcw className="size-3.5" />
              <span>{busyAction === 'revert_drift' ? 'Reverting...' : '1-Click Revert All to Baseline'}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void runAction('accept_live')}
              disabled={busyAction !== null}
              className="rounded-xl text-xs"
            >
              Accept Live Changes as New Baseline
            </Button>
          </div>
        </div>
      )}

      {isProtected && state?.baseline && (
        <div className="grid gap-2 sm:grid-cols-3 text-xs pt-1">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2 border border-slate-200/70 dark:border-slate-700">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Locked Title & Category</p>
            <p className="font-semibold text-slate-900 dark:text-white truncate mt-0.5">
              {state.baseline.title || '—'}
            </p>
            <p className="text-[11px] text-slate-500 truncate">{state.baseline.category || '—'}</p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2 border border-slate-200/70 dark:border-slate-700">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Locked Phone & Website</p>
            <p className="font-semibold text-slate-900 dark:text-white truncate mt-0.5">
              {state.baseline.phone || '—'}
            </p>
            <p className="text-[11px] text-slate-500 truncate">{state.baseline.website || '—'}</p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2 border border-slate-200/70 dark:border-slate-700">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Last Verified</p>
            <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
              {state.lastCheckedAt ? new Date(state.lastCheckedAt).toLocaleString() : 'Just now'}
            </p>
            <p className="text-[11px] text-emerald-700">Auto-checked daily</p>
          </div>
        </div>
      )}
    </div>
  );
}
