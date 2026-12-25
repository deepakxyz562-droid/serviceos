'use client';

import { useEffect } from 'react';

interface NativeAgentChatEmbedProps {
  agentSlug: string;
  disableAutoOpen?: boolean;
}

/**
 * NativeAgentChatEmbed
 * Mounts the platform's native AI Chatbot Widget using the built-in embed script:
 * /api/public/agents/[agentSlug]/embed.js
 * Automatically cleans up DOM nodes when navigating away from the public page.
 */
export function NativeAgentChatEmbed({
  agentSlug,
  disableAutoOpen = false,
}: NativeAgentChatEmbedProps) {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Reset flag in case page was re-visited
    (window as any).__FIESEROS_AI_INTAKE_LOADED__ = false;

    const script = document.createElement('script');
    script.src = `/api/public/agents/${encodeURIComponent(agentSlug)}/embed.js${
      disableAutoOpen ? '?noAutoOpen=1' : ''
    }`;
    script.async = true;
    document.body.appendChild(script);

    return () => {
      document.querySelector('.fieseros-widget-container')?.remove();
      document.querySelector('.fieseros-iframe-modal')?.remove();
      document.querySelector('.fieseros-mobile-close-fallback')?.remove();
      document.getElementById('fieseros-intake-styles')?.remove();
      document.documentElement.removeAttribute('data-fieseros-chat-open');
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      (window as any).__FIESEROS_AI_INTAKE_LOADED__ = false;
      script.remove();
    };
  }, [agentSlug, disableAutoOpen]);

  return null;
}
