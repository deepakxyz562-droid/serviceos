import { Alert, Linking } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { apiRequest } from './api';
import { getMobileHandoffTicket } from './handoff';
import { WEB_URL } from './constants';

export type SocialConnectPlatform =
  | 'googlebusiness'
  | 'facebook'
  | 'instagram'
  | 'linkedin'
  | 'pinterest'
  | 'threads'
  | 'whatsapp';

export interface SocialConnectOutcome {
  error?: string;
  status?: 'pending' | 'connected' | 'cancelled' | 'launched_external';
  url?: string;
}

/**
 * Shared mobile OAuth launcher matching the Channels screen (`app/integrations.tsx`).
 * For WhatsApp, prefers `/api/whatsapp/mobile-launch` so the app opens Meta OAuth
 * directly with a 15-minute signed state proof (avoiding intermediate session-check
 * screens and premature "Sign In Required" errors across in-app redirects).
 */
export async function connectSocialPlatform(
  platform: SocialConnectPlatform,
  options?: {
    returnView?: string;
    oauthPath?: string;
    next?: string;
    reputationScopes?: boolean;
    whatsappMode?: 'cloud_api' | 'coexistence';
    whatsappFlow?: 'embedded' | 'oauth';
    forceLauncherPage?: boolean;
  },
): Promise<SocialConnectOutcome> {
  const returnUrl = 'bgos://gbp-callback';
  const returnView = options?.returnView || 'growth';
  const basePath = options?.oauthPath || `/api/oauth/${platform}`;

  let targetUrl: string;

  if (platform === 'whatsapp') {
    let directOAuthUrl: string | null = null;
    if (!options?.forceLauncherPage) {
      try {
        const launchRes = await apiRequest<{ ok?: boolean; oauthUrl?: string }>(
          '/api/whatsapp/mobile-launch',
          {
            method: 'POST',
            body: {
              mode: options?.whatsappMode || 'cloud_api',
              flow: options?.whatsappFlow || 'embedded',
              returnUrl,
              nextPath: options?.next || '/whatsapp-agent',
              origin: WEB_URL,
            },
          },
        );
        if (launchRes?.ok && typeof launchRes.oauthUrl === 'string' && launchRes.oauthUrl.startsWith('https://')) {
          directOAuthUrl = launchRes.oauthUrl;
        }
      } catch {
        // Fall back to web launcher page below if needed
      }
    }

    if (directOAuthUrl) {
      targetUrl = directOAuthUrl;
    } else {
      const ticket = await getMobileHandoffTicket();
      if (!ticket) {
        return {
          error: 'Could not verify your BGOS mobile session. Please sign in to BGOS again or check your internet connection, then retry.',
        };
      }
      targetUrl =
        `${WEB_URL}/whatsapp-connect?product=bgos&client=mobile` +
        `&flow=${options?.whatsappFlow === 'oauth' ? 'oauth' : 'embedded'}&redirect=1&autoLaunch=1` +
        `&returnUrl=${encodeURIComponent(returnUrl)}` +
        `&next=${encodeURIComponent(options?.next || '/whatsapp-agent')}` +
        `&ticket=${encodeURIComponent(ticket)}`;
    }
  } else {
    const ticket = await getMobileHandoffTicket();
    const authQuery = ticket ? `&ticket=${encodeURIComponent(ticket)}` : '';
    targetUrl =
      platform === 'googlebusiness'
        ? `${WEB_URL}/api/oauth/googlebusiness/connect?product=bgos&client=mobile&returnView=${encodeURIComponent(returnView)}` +
          `&redirectUri=${encodeURIComponent(returnUrl)}` +
          `&originHost=${encodeURIComponent(WEB_URL)}` +
          authQuery
        : `${WEB_URL}${basePath}${basePath.includes('?') ? '&' : '?'}product=bgos&originHost=${encodeURIComponent(WEB_URL)}` +
          `${options?.reputationScopes ? '&reputationScopes=1' : ''}` +
          `&returnUrl=${encodeURIComponent(returnUrl)}` +
          authQuery;
  }

  try {
    const result = await WebBrowser.openAuthSessionAsync(targetUrl, returnUrl);
    if (result.type === 'cancel' || result.type === 'dismiss') {
      return { status: 'cancelled' };
    }
    if (result.type === 'success' && result.url) {
      try {
        const parsed = new URL(result.url);
        const err = parsed.searchParams.get('error');
        if (err) return { error: decodeURIComponent(err), url: result.url };
        const waStatus = parsed.searchParams.get('whatsapp');
        if (waStatus === 'pending' || waStatus === 'connected') {
          return { status: waStatus, url: result.url };
        }
      } catch {}
      return { url: result.url };
    }
    return {};
  } catch {
    try {
      await Linking.openURL(targetUrl);
      return {};
    } catch {
      Alert.alert('Connection Link', `Please open ${targetUrl} in your browser to authorize.`);
      return { error: 'Could not open browser' };
    }
  }
}
