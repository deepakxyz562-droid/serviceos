'use client';

import React from 'react';

/**
 * Jotform-style emerald green hero banner with clean WhatsApp brand mark
 * and crisp mini phone chat illustration on the right.
 */
export function WhatsAppHeroBanner({
  compact = false,
  subtitle = 'Provide 24/7 support by connecting your WhatsApp account.',
}: {
  compact?: boolean;
  subtitle?: string;
}) {
  return (
    <div
      className={`relative overflow-hidden rounded-xl bg-gradient-to-br from-[#127C47] via-[#158B50] to-[#1A9959] text-white ${
        compact ? 'px-4 py-4' : 'px-5 py-5'
      }`}
    >
      {/* Subtle radial sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-10 size-44 rounded-full bg-white/10 blur-2xl"
      />

      <div className="relative flex items-center justify-between gap-3">
        {/* Left: WhatsApp Brand & Value Prop */}
        <div className="max-w-[58%] space-y-2.5">
          <div className="inline-flex items-center gap-2">
            <span className="inline-flex size-6 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/30">
              <svg viewBox="0 0 24 24" className="size-3.5 fill-white" aria-hidden="true">
                <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.6 14.1c-.2.6-1.3 1.2-1.8 1.3-.5.1-1.1.1-1.8-.1-.4-.1-1-.3-1.8-.7-3.1-1.3-5.1-4.5-5.3-4.7-.2-.2-1.3-1.7-1.3-3.2 0-1.5.8-2.3 1.1-2.6.3-.3.6-.4.8-.4h.6c.2 0 .5-.1.7.5.3.6.9 2.2 1 2.3.1.2.1.4 0 .6-.1.2-.2.3-.3.5l-.4.5c-.2.2-.3.4-.1.7.2.3.9 1.5 2 2.4 1.3 1.2 2.5 1.6 2.8 1.8.3.2.5.1.7-.1.2-.2.9-1 1.1-1.4.2-.3.5-.3.8-.2.3.1 2.1 1 2.4 1.1.3.2.6.3.7.4.1.2.1.8-.1 1.4Z" />
              </svg>
            </span>
            <span className="text-lg font-bold tracking-tight">WhatsApp</span>
          </div>

          <p className="text-[12.5px] leading-snug text-white/95 font-medium">
            {subtitle}
          </p>
        </div>

        {/* Right: Clean Phone Chat Mockup matching screenshot */}
        <div
          aria-hidden="true"
          className={`shrink-0 translate-y-2 rounded-t-2xl border-[3px] border-[#0F172A] bg-[#EFEAE2] shadow-lg overflow-hidden ${
            compact ? 'w-[126px] h-[112px]' : 'w-[144px] h-[126px]'
          }`}
        >
          {/* Mini phone header */}
          <div className="flex items-center justify-between bg-white px-2 py-1 border-b border-slate-200">
            <div className="flex items-center gap-1 min-w-0">
              <span className="size-3 rounded-full bg-emerald-500 shrink-0" />
              <span className="truncate text-[8px] font-bold text-slate-800">Business Support</span>
            </div>
            <div className="flex items-center gap-1 text-[7px] text-slate-400">
              <span>●</span>
              <span>●</span>
            </div>
          </div>

          {/* Mini chat bubbles */}
          <div className="p-1.5 space-y-1.5">
            <div className="ml-auto max-w-[85%] rounded-lg rounded-tr-xs bg-[#D9FDD3] px-1.5 py-1 text-[7.5px] leading-tight text-slate-800 shadow-2xs">
              Hi! I&apos;d like to book an appointment.
            </div>
            <div className="mr-auto max-w-[88%] rounded-lg rounded-tl-xs bg-white px-1.5 py-1 text-[7.5px] leading-tight text-slate-800 shadow-2xs">
              Hi! Happy to help — what day works best for you?
            </div>
            <div className="ml-auto max-w-[72%] rounded-lg rounded-tr-xs bg-[#D9FDD3] px-1.5 py-1 text-[7.5px] leading-tight text-slate-800 shadow-2xs">
              Tomorrow at 11 AM works!
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
