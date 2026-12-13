import { Alert, Linking } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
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
 * Uses a short-lived single-use mobile handoff ticket (`?ticket=`) + `originHost`
 * + mobile deep-link callback so long-lived bearer JWTs never touch browser URLs.
 */
export async function connectSocialPlatform(
  platform: SocialConnectPlatform,
  options?: { returnView?: string; oauthPath?: string; next?: string; reputationScopes?: boolean },
): Promise<SocialConnectOutcome> {
  const ticket = await getMobileHandoffTicket();
  if (platform === 'whatsapp' && !ticket) {
    return {
      error: 'Could not verify your BGOS mobile session. Please sign in to BGOS again or check your internet connection, then retry.',
    };
  }
  const returnUrl = 'bgos://gbp-callback';
  const authQuery = ticket ? `&ticket=${encodeURIComponent(ticket)}` : '';
  const returnView = options?.returnView || 'growth';
  const basePath = options?.oauthPath || `/api/oauth/${platform}`;

  const targetUrl =
    platform === 'whatsapp'
      ? `${WEB_URL}/whatsapp-connect?product=bgos&client=mobile` +
        `&sdk=1` +
        `&returnUrl=${encodeURIComponent(returnUrl)}` +
        `&next=${encodeURIComponent(options?.next || '/integrations')}` +
        authQuery
      : platform === 'googlebusiness'
        ? `${WEB_URL}/api/oauth/googlebusiness/connect?product=bgos&client=mobile&returnView=${encodeURIComponent(returnView)}` +
          `&redirectUri=${encodeURIComponent(returnUrl)}` +
          `&originHost=${encodeURIComponent(WEB_URL)}` +
          authQuery
        : `${WEB_URL}${basePath}${basePath.includes('?') ? '&' : '?'}product=bgos&originHost=${encodeURIComponent(WEB_URL)}` +
          `${options?.reputationScopes ? '&reputationScopes=1' : ''}` +
          `&returnUrl=${encodeURIComponent(returnUrl)}` +
          authQuery;

  try {
    // WhatsApp Embedded Signup relies on Facebook JS SDK (`FB.login`) popup + `window.opener`
    // `WA_EMBEDDED_SIGNUP` postMessage (Meta's "Continue to feature setup" leaves redirect URLs).
    // `openBrowserAsync` (SFSafariViewController / Chrome Custom Tabs) stays inside the app, shares
    // Safari Facebook login cookies, and keeps `/whatsapp-connect?sdk=1` alive as `window.opener`.
    if (platform === 'whatsapp') {
      const browserRes = await WebBrowser.openBrowserAsync(targetUrl, {
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
        enableBarCollapsing: true,
      });
      if (browserRes.type === 'cancel' || browserRes.type === 'dismiss') {
        return { status: 'cancelled' };
      }
      return {};
    }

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
