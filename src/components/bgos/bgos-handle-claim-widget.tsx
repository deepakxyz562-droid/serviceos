'use client';

import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2 } from 'lucide-react';

interface BgosHandleClaimWidgetProps {
  compact?: boolean;
  className?: string;
}

export function BgosHandleClaimWidget({ compact = false, className = '' }: BgosHandleClaimWidgetProps) {
  const [handle, setHandle] = useState('');
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<{
    checked?: boolean;
    available?: boolean;
    slug?: string;
    message?: string;
    suggestions?: string[];
  }>({});

  const normalized = handle
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const claimHref = normalized
    ? `/app?product=bgos&auth=register&mode=link_bio&claimSlug=${encodeURIComponent(status.available && status.slug ? status.slug : normalized)}`
    : '/app?product=bgos&auth=register&mode=link_bio';

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!normalized) {
      window.location.href = claimHref;
      return;
    }
    setChecking(true);
    try {
      const res = await fetch(`/api/bgos/slug/check?slug=${encodeURIComponent(normalized)}`);
      const json = await res.json();
      if (json?.available) {
        setStatus({
          checked: true,
          available: true,
          slug: json.slug || normalized,
          message: `bgos.site/${json.slug || normalized} is available!`,
        });
      } else {
        setStatus({
          checked: true,
          available: false,
          slug: json?.slug || normalized,
          message: json?.error || `bgos.site/${normalized} is already claimed.`,
          suggestions: Array.isArray(json?.suggestions) ? json.suggestions : [],
        });
      }
    } catch {
      window.location.href = claimHref;
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className={className}>
      <form
        onSubmit={handleCheck}
        className={`flex flex-col gap-2 sm:flex-row sm:items-center ${
          compact ? 'max-w-lg' : 'mx-auto max-w-xl'
        }`}
      >
        <div className="flex flex-1 items-center overflow-hidden rounded-full border border-slate-300 bg-white px-4 py-2 shadow-sm focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/15">
          <span className="select-none font-mono text-sm font-bold text-slate-500">bgos.site/</span>
          <input
            type="text"
            value={handle}
            onChange={(e) => {
              setHandle(e.target.value);
              if (status.checked) setStatus({});
            }}
            placeholder="yourname"
            aria-label="Claim your bgos.site handle"
            className="w-full bg-transparent pl-0.5 font-mono text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
        </div>

        {status.checked && status.available ? (
          <a
            href={claimHref}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#009F50] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 transition"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>Claim Free</span>
            <ArrowRight className="h-4 w-4" />
          </a>
        ) : (
          <button
            type="submit"
            disabled={checking}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-slate-900 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-slate-800 transition disabled:opacity-60"
          >
            {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>{normalized ? 'Claim Free Link' : 'Get Free Link'}</span>
            {!checking && <ArrowRight className="h-4 w-4" />}
          </button>
        )}
      </form>

      {status.checked && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className={`font-semibold ${status.available ? 'text-emerald-700' : 'text-rose-600'}`}>
            {status.message}
          </span>
          {!status.available && status.suggestions && status.suggestions.length > 0 && (
            <>
              <span className="text-slate-500">Try:</span>
              {status.suggestions.slice(0, 3).map((sug) => (
                <a
                  key={sug}
                  href={`/app?product=bgos&auth=register&mode=link_bio&claimSlug=${encodeURIComponent(sug)}`}
                  className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  bgos.site/{sug}
                </a>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
