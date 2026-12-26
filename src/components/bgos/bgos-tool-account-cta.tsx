'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sparkles, ArrowRight, CheckCircle2 } from 'lucide-react';

export function BgosToolAccountCta({ toolName }: { toolName: string }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [saved, setSaved] = useState(false);

  const registerHref = `/app?product=bgos&auth=register&utm_source=tool_${encodeURIComponent(
    toolName.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
  )}${email.trim() ? `&email=${encodeURIComponent(email.trim())}` : ''}`;

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return;
    setSaved(true);
    router.push(registerHref);
  }

  return (
    <div className="mt-10 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50 p-6 sm:p-8">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="max-w-xl space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
            <Sparkles className="size-3.5" /> Free AI Employee for Local Businesses
          </div>
          <h2 className="text-xl font-extrabold text-slate-900">
            Save your {toolName} results &amp; automate Google + WhatsApp
          </h2>
          <p className="text-sm text-slate-600">
            Activate your free BGOS AI Employee to reply to Google reviews in 12 seconds, track Maps rankings, and turn chats into bookings.
          </p>
        </div>

        {!saved ? (
          <div className="space-y-2 shrink-0">
            <form onSubmit={handleSave} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter work email..."
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-600"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
              >
                Save &amp; Activate Free <ArrowRight className="size-4" />
              </button>
            </form>
            <div className="text-xs text-slate-600 sm:text-right">
              Already ready?{' '}
              <a href={registerHref} className="font-semibold text-emerald-700 underline hover:text-emerald-800">
                Create free BGOS account directly →
              </a>
            </div>
          </div>
        ) : (
          <a
            href={registerHref}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors shrink-0"
          >
            <CheckCircle2 className="size-4" />
            Continue to Free BGOS Account <ArrowRight className="size-4" />
          </a>
        )}
      </div>
    </div>
  );
}
