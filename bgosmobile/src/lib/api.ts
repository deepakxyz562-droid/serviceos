import { API_BASE_URL, CLOUD_FALLBACK_API_URL } from './constants';
import { clearTokens, getToken, getRefreshToken, setTokens, sessionRevision } from './auth';
import { detectDeviceCountryAndTimezone } from './country-codes';

export class ApiError extends Error {
  statusCode: number;
  data: any;
  retryAfterMs?: number;

  constructor(message: string, statusCode: number, data?: any, retryAfterMs?: number) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.data = data;
    this.retryAfterMs = retryAfterMs;
  }
}

interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: any;
  params?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  retryAuth?: boolean;
  retryTransient?: number;
}

export function isTransientGatewayStatus(status: number): boolean {
  return status === 0 || status === 408 || status === 502 || status === 503 || status === 504;
}

let refreshing: Promise<void> | null = null;
export async function refreshSession() {
  if (!refreshing) {
    const revision = sessionRevision();
    refreshing = (async () => {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) { await clearTokens(); throw new ApiError('Please sign in again.', 401); }
      try {
        const session = await apiRequest<{ token: string; refreshToken: string }>('/api/auth/refresh', {
          method: 'POST', body: { refreshToken, product: 'bgos' }, skipAuth: true,
        });
        if (!session.token || !session.refreshToken) throw new ApiError('Invalid session response.', 502);
        await setTokens(session.token, session.refreshToken, revision);
      } catch (error) {
        if (error instanceof ApiError && error.statusCode === 401 && revision === sessionRevision()) await clearTokens();
        throw error;
      }
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

export function formatNetworkError(error: unknown, baseUrl = API_BASE_URL): ApiError | null {
  const rawMsg = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (
    /fetch failed|network request failed|could not connect|unexpectedexception|expomodulescore|econnrefused|enotfound|econnreset|etimedout|nsurlerrordomain/i.test(
      rawMsg,
    )
  ) {
    let hostLabel = baseUrl;
    try {
      hostLabel = new URL(baseUrl).host;
    } catch {}
    return new ApiError(
      `Could not reach BGOS server (${hostLabel}). Check your internet connection and tap Try again.`,
      0,
    );
  }
  return null;
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const defaultRetries = method === 'GET' ? 1 : 0;
  const maxTransientRetries = Math.max(0, Math.min(options.retryTransient ?? defaultRetries, 3));
  let attempt = 0;
  while (true) {
    try {
      return await performApiRequest<T>(path, options);
    } catch (err) {
      if (options.signal?.aborted) throw err;
      const status = err instanceof ApiError ? err.statusCode : -1;
      const isRetryable =
        isTransientGatewayStatus(status) ||
        (status === 429 && method === 'GET') ||
        (status === 0 && method === 'GET');
      if (attempt < maxTransientRetries && isRetryable) {
        const retryAfter = err instanceof ApiError && err.retryAfterMs ? Math.min(err.retryAfterMs, 3000) : 0;
        const backoffMs = status === 429 ? Math.max(retryAfter, 1200) : attempt === 0 ? 450 : 1000;
        attempt += 1;
        await new Promise((r) => setTimeout(r, backoffMs));
        if (options.signal?.aborted) throw err;
        continue;
      }
      throw err;
    }
  }
}

async function performApiRequest<T = any>(
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const { method = 'GET', body, params, headers = {}, skipAuth = false } = options;

  const currentBaseUrl = API_BASE_URL;
  const isLocalDevHost =
    typeof currentBaseUrl === 'string' &&
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.)/i.test(currentBaseUrl);

  let url = path.startsWith('http') ? path : `${currentBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;

  const allowedOrigins = new Set([
    new URL(API_BASE_URL).origin,
    new URL(CLOUD_FALLBACK_API_URL).origin,
  ]);
  if (!allowedOrigins.has(new URL(url).origin)) {
    throw new ApiError('Untrusted API destination.', 400);
  }

  const revision = sessionRevision();
  let requestToken: string | null = null;
  let queryString = '';
  if (params) {
    const searchParams = new URLSearchParams();
    for (const [key, val] of Object.entries(params)) {
      if (val !== undefined && val !== null) {
        searchParams.append(key, String(val));
      }
    }
    queryString = searchParams.toString();
    if (queryString) {
      url += (url.includes('?') ? '&' : '?') + queryString;
    }
  }

  let deviceLocaleHeaders: Record<string, string> = {};
  try {
    const detected = detectDeviceCountryAndTimezone();
    if (detected.country?.code) deviceLocaleHeaders['X-Device-Country'] = detected.country.code;
    if (detected.timeZone) deviceLocaleHeaders['X-Device-Timezone'] = detected.timeZone;
  } catch {
    // non-fatal
  }

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const hasJsonBody = body !== undefined && body !== null && !isFormData;
  const reqHeaders: Record<string, string> = {
    ...deviceLocaleHeaders,
    ...(hasJsonBody ? { 'Content-Type': 'application/json' } : {}),
    ...headers,
  };

  if (!skipAuth) {
    const token = await getToken();
    requestToken = token;
    if (token) {
      reqHeaders['Authorization'] = `Bearer ${token}`;
    }
  }

  const controller = new AbortController();
  const cancel=()=>controller.abort();
  if(options.signal?.aborted)controller.abort();
  options.signal?.addEventListener('abort',cancel,{once:true});
  const timeout = setTimeout(() => controller.abort(), Math.min(options.timeoutMs || 30000,180000));
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: reqHeaders,
      body: hasJsonBody ? (typeof body === 'string' ? body : JSON.stringify(body)) : isFormData ? body : undefined,
      signal: controller.signal,
    });
  } catch (error) {
    // If local dev host is unreachable (e.g. port 3000 is not started or device on cellular 5G), auto-failover to cloud
    if (isLocalDevHost && !controller.signal.aborted && currentBaseUrl !== CLOUD_FALLBACK_API_URL) {
      try {
        const fallbackUrl = `${CLOUD_FALLBACK_API_URL}${path.startsWith('/') ? path : `/${path}`}${queryString ? (path.includes('?') ? '&' : '?') + queryString : ''}`;
        response = await fetch(fallbackUrl, {
          method,
          headers: reqHeaders,
          body: hasJsonBody ? (typeof body === 'string' ? body : JSON.stringify(body)) : isFormData ? body : undefined,
          signal: controller.signal,
        });
      } catch (fallbackError) {
        if (controller.signal.aborted) throw new ApiError('The request timed out. Refresh to check whether changes were saved before trying again.', 408);
        const friendly = formatNetworkError(fallbackError, CLOUD_FALLBACK_API_URL);
        if (friendly) throw friendly;
        throw fallbackError;
      }
    } else {
      if (controller.signal.aborted) throw new ApiError('The request timed out. Refresh to check whether changes were saved before trying again.', 408);
      const friendly = formatNetworkError(error, currentBaseUrl);
      if (friendly) throw friendly;
      throw error;
    }
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort',cancel);
  }

  if (!skipAuth && revision !== sessionRevision()) throw new ApiError('Session ended.', 401);
  if (response.status === 401 && !skipAuth && options.retryAuth !== false) {
    const latest = await getToken();
    if (!latest || latest === requestToken) await refreshSession();
    return performApiRequest<T>(path, { ...options, retryAuth: false });
  }
  const contentType = response.headers?.get?.('content-type') || '';
  let rawText = '';
  let hasRawText = false;
  if (typeof response.text === 'function') {
    rawText = await response.text().catch(() => '');
    hasRawText = true;
  }

  if (!response.ok) {
    let errorData: any = null;
    if (hasRawText && rawText) {
      try {
        errorData = JSON.parse(rawText);
      } catch {
        errorData = null;
      }
    } else if (!hasRawText && typeof response.json === 'function') {
      try {
        errorData = await response.json();
      } catch {
        errorData = null;
      }
    }

    const isHtml =
      (hasRawText && /<html|<!doctype/i.test(rawText)) || contentType.includes('text/html');
    const fallbackMessage =
      response.status === 502 || response.status === 503 || response.status === 504
        ? `Server gateway error (HTTP ${response.status}). Please try again in a moment.`
        : response.status === 404
          ? 'API endpoint was not found on the server (HTTP 404). Update or retry shortly.'
          : isHtml
            ? `Server returned an unexpected HTML error page (HTTP ${response.status}).`
            : rawText.trim().slice(0, 180) || response.statusText || 'Request failed';
    const retryAfterSec = Number(response.headers?.get?.('retry-after') || '0');
    const retryAfterMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : undefined;
    throw new ApiError(
      errorData?.error || errorData?.message || fallbackMessage,
      response.status,
      errorData,
      retryAfterMs,
    );
  }

  if (response.status === 204) return undefined as T;
  if (hasRawText) {
    if (!rawText.trim()) {
      throw new ApiError('The server returned an invalid response (empty body). Refresh before retrying changes.', 502);
    }
    try {
      return JSON.parse(rawText) as T;
    } catch {
      const isHtml = /<html|<!doctype/i.test(rawText) || contentType.includes('text/html');
      throw new ApiError(
        isHtml
          ? 'The server returned an invalid response (HTML instead of JSON). Please deploy the latest server update or retry.'
          : 'The server returned an invalid response. Refresh before retrying changes.',
        502,
      );
    }
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError('The server returned an invalid response. Refresh before retrying changes.', 502);
  }
}
