'use client';

import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export function CopyTemplateSnippetButton({
  text,
  packSlug,
}: {
  text: string;
  packSlug: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      void fetch('/api/bgos/public-track', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'free_tool_used', toolSlug: `template_${packSlug}` }),
      }).catch(() => {});
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
      <span>{copied ? 'Copied!' : 'Copy Template'}</span>
    </button>
  );
}
