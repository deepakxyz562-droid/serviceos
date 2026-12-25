import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { FormAgentData } from '@/features/forms/types/agent-types';

export const dynamic = 'force-dynamic';

function parseConfigJson(raw: unknown): Partial<FormAgentData> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Partial<FormAgentData>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function resolvePublicOrigin(request: NextRequest): string {
  const queryOrigin = request.nextUrl.searchParams.get('origin');
  if (queryOrigin && queryOrigin.startsWith('http')) {
    return queryOrigin.replace(/\/+$/, '');
  }

  const forwardedHost = request.headers.get('x-forwarded-host');
  const hostHeader = request.headers.get('host') || '';
  const effectiveHost = (forwardedHost || hostHeader).trim();

  const forwardedProto = request.headers.get('x-forwarded-proto');
  const proto = forwardedProto || (effectiveHost.includes('localhost') ? 'http' : 'https');

  if (effectiveHost && !effectiveHost.includes('0.0.0.0') && !effectiveHost.startsWith('127.0.0.1')) {
    return `${proto}://${effectiveHost}`;
  }

  if (process.env.NEXT_PUBLIC_APP_URL) {
    try {
      const parsed = new URL(process.env.NEXT_PUBLIC_APP_URL);
      if (!parsed.hostname.includes('0.0.0.0') && !parsed.hostname.startsWith('127.0.0.1')) {
        return process.env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, '');
      }
    } catch {}
  }

  if (effectiveHost.includes('localhost')) {
    return `http://${effectiveHost}`;
  }

  return 'https://fieseros.com';
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slugOrId: string }> }
) {
  const { slugOrId } = await params;
  const identifier = slugOrId || 'demo';

  let agentName = 'AI Concierge';
  let roleTitle = '24/7 Intake Assistant';
  let brandColor = '#059669';
  let greetingBubble = '👋 Have questions or want a quote? Chat with us!';
  let position: 'bottom-right' | 'bottom-left' | 'bottom-center' = 'bottom-right';
  let avatarUrl = '';
  let proactiveTrigger = 'none';
  let triggerDelaySeconds = 5;
  let triggerScrollPercent = 50;

  try {
    const trimmed = identifier.replace(/^-+|-+$/g, '');
    const agent = await db.formAgent.findFirst({
      where: {
        OR: [
          { slug: identifier },
          { slug: trimmed },
          { id: identifier },
          { id: trimmed },
        ],
      },
    });

    if (agent) {
      const config = parseConfigJson(agent.configJson);
      agentName = agent.name || config.name || agentName;
      roleTitle = agent.roleTitle || config.roleTitle || roleTitle;
      brandColor = config.brandColor || agent.brandColor || brandColor;
      avatarUrl = config.avatarUrl || agent.avatarUrl || '';

      const chatbot = config.channels?.chatbot || {};
      const rawPos = String(chatbot.position || '').toLowerCase();
      if (rawPos.includes('left')) position = 'bottom-left';
      if (rawPos.includes('center')) position = 'bottom-center';

      if (chatbot.greetingBubble) {
        greetingBubble = chatbot.greetingBubble;
      }
      if (chatbot.proactiveTrigger && request.nextUrl.searchParams.get('noAutoOpen') !== '1') {
        proactiveTrigger = chatbot.proactiveTrigger;
        triggerDelaySeconds = chatbot.triggerDelaySeconds || 5;
        triggerScrollPercent = chatbot.triggerScrollPercent || 50;
      }
    }
  } catch (err) {
    console.error('[embed-js] Failed to query agent:', err);
  }

  const hostOrigin = resolvePublicOrigin(request);
  const iframeSrc = `${hostOrigin}/intake/${encodeURIComponent(identifier)}?embed=1`;

  const script = `(function() {
  'use strict';
  if (window.__FIESEROS_AI_INTAKE_LOADED__) return;
  window.__FIESEROS_AI_INTAKE_LOADED__ = true;

  var config = {
    agentId: ${JSON.stringify(identifier)},
    name: ${JSON.stringify(agentName)},
    roleTitle: ${JSON.stringify(roleTitle)},
    brandColor: ${JSON.stringify(brandColor)},
    greeting: ${JSON.stringify(greetingBubble)},
    position: ${JSON.stringify(position)},
    avatarUrl: ${JSON.stringify(avatarUrl)},
    iframeSrc: ${JSON.stringify(iframeSrc)},
    proactiveTrigger: ${JSON.stringify(proactiveTrigger)},
    triggerDelaySeconds: ${triggerDelaySeconds},
    triggerScrollPercent: ${triggerScrollPercent}
  };

  var style = document.createElement('style');
  style.id = 'fieseros-intake-styles';
  style.textContent = \`
    .fieseros-widget-container {
      position: fixed;
      bottom: calc(var(--fieseros-widget-bottom, 24px) + env(safe-area-inset-bottom, 0px));
      \${config.position === 'bottom-left' ? 'left: 24px;' : config.position === 'bottom-center' ? 'left: 50%; transform: translateX(-50%);' : 'right: 24px;'}
      z-index: 2147483640;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: \${config.position === 'bottom-left' ? 'flex-start' : config.position === 'bottom-center' ? 'center' : 'flex-end'};
      gap: 12px;
      pointer-events: none;
      transition: bottom 0.2s ease, opacity 0.2s ease;
    }
    .fieseros-bubble-prompt {
      background: #ffffff;
      color: #0f172a;
      padding: 10px 14px;
      border-radius: 16px;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1);
      font-size: 13px;
      line-height: 1.4;
      font-weight: 500;
      max-width: 280px;
      pointer-events: auto;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 8px;
      border: 1px solid rgba(0, 0, 0, 0.08);
      transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease;
      animation: fieseros-slide-up 0.3s ease-out;
    }
    .fieseros-bubble-prompt:hover {
      transform: translateY(-2px);
    }
    .fieseros-launcher-btn {
      width: 60px;
      height: 60px;
      border-radius: 50%;
      background: \${config.brandColor || '#059669'};
      color: #ffffff;
      border: none;
      box-shadow: 0 10px 25px -3px rgba(0, 0, 0, 0.25), 0 4px 6px -4px rgba(0, 0, 0, 0.1);
      cursor: pointer;
      pointer-events: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
      transition: transform 0.2s ease, box-shadow 0.2s ease;
      outline: none;
    }
    .fieseros-launcher-btn:hover {
      transform: scale(1.05);
      box-shadow: 0 14px 28px -4px rgba(0, 0, 0, 0.3);
    }
    .fieseros-launcher-btn:active {
      transform: scale(0.96);
    }
    .fieseros-online-dot {
      position: absolute;
      top: 2px;
      right: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #10b981;
      border: 2.5px solid #ffffff;
    }
    .fieseros-iframe-modal {
      position: fixed;
      bottom: calc(var(--fieseros-widget-bottom, 24px) + 72px + env(safe-area-inset-bottom, 0px));
      \${config.position === 'bottom-left' ? 'left: 24px;' : config.position === 'bottom-center' ? 'left: 50%; transform: translateX(-50%);' : 'right: 24px;'}
      width: 420px;
      max-width: calc(100vw - 32px);
      height: min(620px, calc(100dvh - 180px));
      max-height: calc(100dvh - 180px);
      border-radius: 24px;
      box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25), 0 0 0 1px rgba(0, 0, 0, 0.08);
      z-index: 2147483645;
      overflow: hidden;
      border: none;
      background: #ffffff;
      display: none;
      transition: opacity 0.25s ease, transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      transform-origin: \${config.position === 'bottom-left' ? 'bottom left' : config.position === 'bottom-center' ? 'bottom center' : 'bottom right'};
    }
    .fieseros-iframe-modal.open {
      display: block;
      animation: fieseros-modal-in 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    .fieseros-mobile-close-fallback {
      position: fixed;
      top: calc(12px + env(safe-area-inset-top, 0px));
      right: 12px;
      z-index: 2147483646;
      width: 36px;
      height: 36px;
      border-radius: 9999px;
      border: 1px solid rgba(15, 23, 42, 0.14);
      background: rgba(255, 255, 255, 0.94);
      color: #0f172a;
      display: none;
      align-items: center;
      justify-content: center;
      box-shadow: 0 6px 18px rgba(15, 23, 42, 0.18);
      cursor: pointer;
    }
    @keyframes fieseros-slide-up {
      from { opacity: 0; transform: translateY(10px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes fieseros-modal-in {
      from { opacity: 0; transform: scale(0.92) translateY(16px); }
      to { opacity: 1; transform: scale(1) translateY(0); }
    }
    @media (max-width: 640px) {
      .fieseros-widget-container {
        \${config.position === 'bottom-left' ? 'left: 16px;' : config.position === 'bottom-center' ? 'left: 50%; transform: translateX(-50%);' : 'right: 16px;'}
      }
      .fieseros-launcher-btn {
        width: 54px;
        height: 54px;
      }
      .fieseros-bubble-prompt {
        max-width: min(250px, calc(100vw - 32px));
        font-size: 12.5px;
      }
      .fieseros-iframe-modal {
        top: 0 !important;
        left: 0 !important;
        right: 0 !important;
        bottom: 0 !important;
        width: 100vw !important;
        max-width: 100vw !important;
        height: 100vh !important;
        height: 100dvh !important;
        max-height: 100vh !important;
        max-height: 100dvh !important;
        border-radius: 0 !important;
        transform: none !important;
      }
      .fieseros-mobile-close-fallback.visible {
        display: flex;
      }
    }
  \`;
  document.head.appendChild(style);

  var container = document.createElement('div');
  container.className = 'fieseros-widget-container';

  var promptBubble = null;
  if (config.greeting) {
    promptBubble = document.createElement('div');
    promptBubble.className = 'fieseros-bubble-prompt';
    promptBubble.innerHTML = '<span>' + config.greeting + '</span><span style="opacity:0.5;font-size:16px;">×</span>';
    var closePrompt = promptBubble.querySelector('span:last-child');
    if (closePrompt) {
      closePrompt.onclick = function(e) {
        e.stopPropagation();
        promptBubble.style.display = 'none';
      };
    }
    container.appendChild(promptBubble);
  }

  var launcher = document.createElement('button');
  launcher.className = 'fieseros-launcher-btn';
  launcher.setAttribute('aria-label', 'Open AI Intake Concierge');
  var fallbackSvg = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="fieseros-chat-icon"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>';
  var chatBadgeHtml = config.avatarUrl
    ? '<img src="' + String(config.avatarUrl).replace(/"/g, '&quot;') + '" alt="' + String(config.name || 'AI').replace(/"/g, '&quot;') + '" class="fieseros-chat-icon" style="width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;" />'
    : fallbackSvg;
  launcher.innerHTML = chatBadgeHtml +
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="fieseros-close-icon" style="display:none;"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>' +
    '<div class="fieseros-online-dot"></div>';
  var avatarImg = launcher.querySelector('img.fieseros-chat-icon');
  if (avatarImg) {
    avatarImg.onerror = function() {
      var wrap = document.createElement('span');
      wrap.innerHTML = fallbackSvg;
      if (avatarImg.parentNode && wrap.firstChild) {
        avatarImg.parentNode.replaceChild(wrap.firstChild, avatarImg);
      }
    };
  }
  container.appendChild(launcher);
  document.body.appendChild(container);

  var modal = document.createElement('iframe');
  modal.className = 'fieseros-iframe-modal';
  modal.src = config.iframeSrc;
  modal.setAttribute('title', config.name + ' - AI Concierge');
  modal.setAttribute('allow', 'camera; microphone; clipboard-write;');
  modal.setAttribute('loading', 'lazy');
  document.body.appendChild(modal);

  var closeFallback = document.createElement('button');
  closeFallback.type = 'button';
  closeFallback.className = 'fieseros-mobile-close-fallback';
  closeFallback.setAttribute('aria-label', 'Close chat');
  closeFallback.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
  document.body.appendChild(closeFallback);

  var isOpen = false;
  var iframeReady = false;
  var savedBodyOverflow = '';
  var savedHtmlOverflow = '';

  function lockMobileScroll() {
    if (window.innerWidth > 640) return;
    savedBodyOverflow = document.body.style.overflow;
    savedHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
  }

  function unlockMobileScroll() {
    document.body.style.overflow = savedBodyOverflow;
    document.documentElement.style.overflow = savedHtmlOverflow;
  }

  function syncFallbackClose() {
    if (isOpen && !iframeReady) {
      closeFallback.classList.add('visible');
    } else {
      closeFallback.classList.remove('visible');
    }
  }

  function openWidget() {
    if (isOpen) return;
    isOpen = true;
    modal.classList.add('open');
    document.documentElement.setAttribute('data-fieseros-chat-open', 'true');
    window.dispatchEvent(new CustomEvent('fieseros-chat-state', { detail: { open: true } }));
    lockMobileScroll();
    syncFallbackClose();
    var chatIcon = launcher.querySelector('.fieseros-chat-icon');
    var closeIcon = launcher.querySelector('.fieseros-close-icon');
    if (chatIcon) chatIcon.style.display = 'none';
    if (closeIcon) closeIcon.style.display = 'block';
    if (promptBubble) promptBubble.style.display = 'none';
  }

  function closeWidget() {
    if (!isOpen) return;
    isOpen = false;
    modal.classList.remove('open');
    closeFallback.classList.remove('visible');
    document.documentElement.removeAttribute('data-fieseros-chat-open');
    window.dispatchEvent(new CustomEvent('fieseros-chat-state', { detail: { open: false } }));
    unlockMobileScroll();
    var chatIcon = launcher.querySelector('.fieseros-chat-icon');
    var closeIcon = launcher.querySelector('.fieseros-close-icon');
    if (chatIcon) chatIcon.style.display = 'block';
    if (closeIcon) closeIcon.style.display = 'none';
  }

  function toggleWidget() {
    if (isOpen) {
      closeWidget();
    } else {
      openWidget();
    }
  }

  closeFallback.onclick = closeWidget;
  launcher.onclick = toggleWidget;
  if (promptBubble) {
    promptBubble.onclick = toggleWidget;
  }

  window.addEventListener('message', function(e) {
    if (!e.data || typeof e.data !== 'object') return;
    if (e.data.type === 'FIESEROS_IFRAME_READY') {
      iframeReady = true;
      syncFallbackClose();
    } else if (e.data.type === 'FIESEROS_CLOSE_INTAKE' || e.data.type === 'FIESEROS_AGENT_COLLAPSE') {
      closeWidget();
    } else if (e.data.type === 'FIESEROS_AGENT_EXPAND') {
      openWidget();
    }
  });

  // Proactive Triggers
  if (config.proactiveTrigger === 'delay') {
    setTimeout(openWidget, config.triggerDelaySeconds * 1000);
  } else if (config.proactiveTrigger === 'scroll') {
    var scrollTriggered = false;
    window.addEventListener('scroll', function() {
      if (scrollTriggered) return;
      var h = document.documentElement, b = document.body;
      var st = 'scrollTop', sh = 'scrollHeight';
      var percent = ((h[st] || b[st]) / ((h[sh] || b[sh]) - h.clientHeight)) * 100;
      if (percent >= config.triggerScrollPercent) {
        scrollTriggered = true;
        openWidget();
      }
    });
  } else if (config.proactiveTrigger === 'exit_intent') {
    var exitTriggered = false;
    document.addEventListener('mouseleave', function(e) {
      if (exitTriggered) return;
      if (e.clientY <= 0) {
        exitTriggered = true;
        openWidget();
      }
    });
  }
})();`;

  return new NextResponse(script, {
    status: 200,
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store, must-revalidate',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
