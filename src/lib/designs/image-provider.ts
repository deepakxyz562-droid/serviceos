import { db } from '@/lib/db';
import { decryptKey } from '@/lib/ai-key-crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { getCategoryVisualPool, getFestivalVisualPool } from './dynamic-visual-resolver';
import type { ImageGenerationSourceType } from '../../../shared/image-review';

export type ImageProvider = 'gemini' | 'openrouter' | 'cloudflare' | 'siliconflow' | 'nvidia' | 'kie';

export interface GeneratedImageResult {
  bytes: Buffer;
  model: string;
  cost: number | null;
  sourceType?: ImageGenerationSourceType;
  fallbackReason?: string;
}

const IS_TEST_ENV = process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';
const KEY_CACHE_TTL_MS = 30_000;
const QUOTA_COOLDOWN_MS = 120_000;
const DB_QUOTA_SKIP_WINDOW_MS = 6 * 60 * 60 * 1000;

export function isProviderKeyRowQuotaExhausted(row: {
  lastError?: string | null;
  lastErrorAt?: string | Date | null;
}): boolean {
  if (!row?.lastError) return false;
  const errLower = String(row.lastError).toLowerCase();
  const isHardQuotaError =
    /\b402\b|prepayment credits|credits are depleted|insufficient.*balance|free-models-per-day|daily.*limit/i.test(
      errLower,
    );
  if (!isHardQuotaError) return false;
  if (!row.lastErrorAt) return true;
  const ts = Date.parse(String(row.lastErrorAt));
  if (!Number.isFinite(ts)) return true;
  return Date.now() - ts < DB_QUOTA_SKIP_WINDOW_MS;
}

type ApiKeyProvider = 'gemini' | 'openrouter' | 'siliconflow' | 'nvidia' | 'kie';

interface ResolvedCredential {
  secret: string;
  keyRowId: string | null;
  baseUrl?: string;
  modelOverride?: string;
}

interface CachedCloudflareConfig {
  accountId?: string;
  authKey?: string;
  email?: string;
  keyRowId: string | null;
}

let warmKeyCacheExpiresAt = 0;
const providerCredCache = new Map<string, ResolvedCredential | null>();
const providerCredPoolCache = new Map<string, ResolvedCredential[]>();
const secretCooldowns = new Map<string, number>();
let cloudflareCredCache: CachedCloudflareConfig | null | undefined;
const providerCooldowns = new Map<ImageProvider, { until: number; reason: string }>();

export function invalidateImageProviderCache(): void {
  warmKeyCacheExpiresAt = 0;
  providerCredCache.clear();
  providerCredPoolCache.clear();
  secretCooldowns.clear();
  cloudflareCredCache = undefined;
  providerCooldowns.clear();
}

function isSecretInCooldown(secret: string): boolean {
  if (IS_TEST_ENV) return false;
  const until = secretCooldowns.get(secret);
  if (!until) return false;
  if (Date.now() >= until) {
    secretCooldowns.delete(secret);
    return false;
  }
  return true;
}

function recordSecretFailureCooldown(secret: string, status: number, keyRowId: string | null, errText: string): void {
  if (IS_TEST_ENV) return;
  if (status === 401 || status === 402 || status === 403 || status === 429) {
    secretCooldowns.set(secret, Date.now() + QUOTA_COOLDOWN_MS);
    if (keyRowId) {
      void (db.aiProviderKey as unknown as { update?: (args: any) => Promise<any> })
        ?.update?.({
          where: { id: keyRowId },
          data: {
            lastError: `HTTP ${status}: ${errText.slice(0, 300)}`,
            lastErrorAt: new Date(),
          },
        })
        ?.catch?.(() => {});
    }
  }
}

if (!IS_TEST_ENV) {
  (globalThis as Record<string, unknown>).__bgosInvalidateImageProviderCache = invalidateImageProviderCache;
}

class ProviderRequestError extends Error {
  status: number;
  accountQuotaExhausted: boolean;
  constructor(message: string, status: number, accountQuotaExhausted = false) {
    super(message);
    this.name = 'ProviderRequestError';
    this.status = status;
    this.accountQuotaExhausted = accountQuotaExhausted;
  }
}

function getActiveProviderCooldown(provider: ImageProvider): string | null {
  if (IS_TEST_ENV) return null;
  const entry = providerCooldowns.get(provider);
  if (!entry) return null;
  if (Date.now() >= entry.until) {
    providerCooldowns.delete(provider);
    return null;
  }
  return entry.reason;
}

function recordProviderFailureCooldown(provider: ImageProvider, err: unknown): void {
  if (IS_TEST_ENV) return;
  if (
    err instanceof ProviderRequestError &&
    (err.status === 401 ||
      err.status === 402 ||
      err.status === 403 ||
      err.status === 504 ||
      (err.status === 429 && err.accountQuotaExhausted))
  ) {
    const cooldownMs = err.status === 504 ? 60_000 : QUOTA_COOLDOWN_MS;
    providerCooldowns.set(provider, {
      until: Date.now() + cooldownMs,
      reason: err.message,
    });
  }
}

function parseCredentialValue(decrypted: string): {
  secret: string;
  baseUrl?: string;
  modelOverride?: string;
} {
  const trimmed = decrypted.trim();
  let secret = trimmed;
  let baseUrl: string | undefined;
  let modelOverride: string | undefined;
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed.apiKey === 'string' && parsed.apiKey.trim()) {
        secret = parsed.apiKey.trim();
      } else if (typeof parsed.key === 'string' && parsed.key.trim()) {
        secret = parsed.key.trim();
      }
      if (typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()) {
        baseUrl = parsed.baseUrl.trim().replace(/\/+$/, '');
      }
      if (typeof parsed.model === 'string' && parsed.model.trim()) {
        modelOverride = parsed.model.trim();
      }
    } catch {}
  }
  return { secret, baseUrl, modelOverride };
}

export function parseMultiEnvKeys(rawValues: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawValues) {
    if (!raw || typeof raw !== 'string') continue;
    for (const part of raw.split(/[\n,;]+/)) {
      const cleaned = part.trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        out.push(cleaned);
      }
    }
  }
  return out;
}

function envSecretsForProvider(provider: ApiKeyProvider): string[] {
  const prefix =
    provider === 'gemini'
      ? 'GEMINI'
      : provider === 'openrouter'
        ? 'OPENROUTER'
        : provider === 'siliconflow'
          ? 'SILICONFLOW'
          : provider === 'kie'
            ? 'KIE'
            : 'NVIDIA';

  const candidates: Array<string | undefined> = [
    process.env[`${prefix}_API_KEYS`],
    process.env[`${prefix}_API_KEY`],
  ];
  if (provider === 'nvidia') {
    candidates.push(process.env.NVAPI_KEY);
  }
  for (let i = 2; i <= 10; i++) {
    candidates.push(process.env[`${prefix}_API_KEY_${i}`]);
  }
  return parseMultiEnvKeys(candidates);
}

function envSecretForProvider(provider: ApiKeyProvider): string | undefined {
  return envSecretsForProvider(provider)[0];
}

async function warmImageKeyCache(): Promise<void> {
  if (IS_TEST_ENV) return;
  if (Date.now() < warmKeyCacheExpiresAt) return;
  const findMany = (db.aiProviderKey as unknown as { findMany?: (args: any) => Promise<any[]> })?.findMany;
  if (typeof findMany !== 'function') return;
  try {
    const rows = await findMany({
      where: {
        isActive: true,
        provider: { in: ['cloudflare', 'gemini', 'openrouter', 'siliconflow', 'nvidia', 'kie'] },
      },
      orderBy: { priority: 'asc' },
    });
    providerCredCache.clear();
    providerCredPoolCache.clear();
    let cfRow: any | null = null;
    for (const prov of ['gemini', 'openrouter', 'siliconflow', 'nvidia', 'kie'] as ApiKeyProvider[]) {
      const providerRows = (rows || []).filter((r: any) => r?.provider === prov && r?.encryptedKey);
      const pool: ResolvedCredential[] = [];
      const seenSecrets = new Set<string>();

      for (const row of providerRows) {
        if (isProviderKeyRowQuotaExhausted(row)) continue;
        try {
          const parsed = parseCredentialValue(decryptKey(row.encryptedKey));
          if (parsed.secret && !seenSecrets.has(parsed.secret)) {
            seenSecrets.add(parsed.secret);
            pool.push({
              secret: parsed.secret,
              keyRowId: row.id,
              baseUrl: parsed.baseUrl,
              modelOverride: parsed.modelOverride,
            });
          }
        } catch {}
      }

      for (const envSecret of envSecretsForProvider(prov)) {
        if (!seenSecrets.has(envSecret)) {
          seenSecrets.add(envSecret);
          pool.push({ secret: envSecret, keyRowId: null });
        }
      }

      providerCredPoolCache.set(prov, pool);
      providerCredCache.set(prov, pool[0] ?? null);
      if (pool.length === 0 && providerRows.some((r: any) => isProviderKeyRowQuotaExhausted(r))) {
        providerCooldowns.set(prov, {
          until: Date.now() + QUOTA_COOLDOWN_MS,
          reason: `${prov} key recently reported quota exhaustion`,
        });
      }
    }
    cfRow = (rows || []).find((r: any) => r?.provider === 'cloudflare' && r?.encryptedKey) || null;
    if (cfRow?.encryptedKey) {
      let accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
      let authKey = process.env.CLOUDFLARE_AUTH_KEY || process.env.CLOUDFLARE_API_TOKEN;
      let email = process.env.CLOUDFLARE_AUTH_EMAIL;
      try {
        const decrypted = decryptKey(cfRow.encryptedKey);
        const parsed = JSON.parse(decrypted);
        if (parsed.accountId) accountId = parsed.accountId;
        if (parsed.authKey) authKey = parsed.authKey;
        if (parsed.email) email = parsed.email;
      } catch {
        authKey = decryptKey(cfRow.encryptedKey);
      }
      cloudflareCredCache = { accountId, authKey, email, keyRowId: cfRow.id };
    } else {
      cloudflareCredCache = {
        accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
        authKey: process.env.CLOUDFLARE_AUTH_KEY || process.env.CLOUDFLARE_API_TOKEN,
        email: process.env.CLOUDFLARE_AUTH_EMAIL,
        keyRowId: null,
      };
    }
    warmKeyCacheExpiresAt = Date.now() + KEY_CACHE_TTL_MS;
  } catch {
    // Fallback cleanly to individual findFirst calls
  }
}

export interface GenerateDesignImageOptions {
  referenceImageUrls?: string[];
  autoFromBusiness?: boolean;
  aspectRatio?: '1:1' | '4:5' | '9:16' | '16:9';
}

const MAX_REFERENCE_IMAGES = 3;
const MAX_REFERENCE_IMAGE_BYTES = 8 * 1024 * 1024;

function isPrivateIpAddress(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  if (!cleaned) return true;
  if (cleaned === '::1' || cleaned === '0:0:0:0:0:0:0:1' || cleaned.startsWith('fe80:') || cleaned.startsWith('fc') || cleaned.startsWith('fd')) {
    return true;
  }
  const v4 = cleaned.startsWith('::ffff:') ? cleaned.slice(7) : cleaned;
  const parts = v4.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return net.isIP(v4) !== 0;
  }
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isTrustedStorageHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  const s3Bucket = process.env.AWS_S3_BUCKET?.toLowerCase();
  if (host.endsWith('.amazonaws.com')) return true;
  if (s3Bucket && host.includes(s3Bucket)) return true;

  // Whitelist our own domain / Supabase storage domain (which may resolve to docker container IP)
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  if (supabaseUrl) {
    try {
      const parsedSupa = new URL(supabaseUrl);
      if (host === parsedSupa.hostname.toLowerCase()) return true;
    } catch {}
  }

  // Whitelist app domain
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL;
  if (appUrl) {
    try {
      const parsedApp = new URL(appUrl);
      if (host === parsedApp.hostname.toLowerCase()) return true;
    } catch {}
  }

  // Whitelist known public photo CDN hosts
  if (
    host.endsWith('unsplash.com') ||
    host.endsWith('pexels.com') ||
    host.endsWith('pixabay.com') ||
    host.endsWith('cloudinary.com') ||
    host.endsWith('pinterest.com') ||
    host.endsWith('pinimg.com') ||
    host.endsWith('behance.net') ||
    host.endsWith('aiquickdraw.com') ||
    host.endsWith('kie.ai') ||
    (IS_TEST_ENV && (host.endsWith('example.com') || host.endsWith('test.local')))
  ) {
    return true;
  }
  return false;
}

export function isUnsafeReferenceHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (isTrustedStorageHost(host)) {
    return false;
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }
  if (net.isIP(host) !== 0) {
    return isPrivateIpAddress(host);
  }
  return false;
}

async function assertSafeRemoteUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported reference image protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials are not allowed in reference image URLs');
  }
  if (isTrustedStorageHost(parsed.hostname)) {
    return parsed;
  }
  if (isUnsafeReferenceHostname(parsed.hostname)) {
    throw new Error('Blocked private or loopback reference image host');
  }
  try {
    const records = await dns.lookup(parsed.hostname, { all: true });
    if (records.some((r) => isPrivateIpAddress(r.address))) {
      throw new Error('Blocked private network IP for reference image URL');
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Blocked private')) {
      throw err;
    }
    // Non-blocking if DNS lookup isn't resolved locally (e.g., mocked fetch environments)
  }
  return parsed;
}

function detectImageMime(
  headerType: string | null | undefined,
  urlOrPath: string,
  bytes?: Buffer,
): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  const ct = (headerType || '').split(';')[0].trim().toLowerCase();
  if (ct === 'image/png') return 'image/png';
  if (ct === 'image/jpeg' || ct === 'image/jpg') return 'image/jpeg';
  if (ct === 'image/webp') return 'image/webp';
  if (bytes && bytes.length >= 12) {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  }
  const lower = urlOrPath.split('?')[0].toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return null;
}

export async function fetchReferenceImages(
  urls: string[],
  signal?: AbortSignal,
): Promise<Array<{ url: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; base64: string }>> {
  const cleaned = Array.from(
    new Set(
      (Array.isArray(urls) ? urls : [])
        .filter((u): u is string => typeof u === 'string')
        .map((u) => u.trim())
        .filter(Boolean),
    ),
  ).slice(0, MAX_REFERENCE_IMAGES);

  const publicUploadsRoot = path.resolve(process.cwd(), 'public', 'uploads');

  const loaded = await Promise.all(
    cleaned.map(async (refUrl) => {
      let localUploadSubPath: string | null = null;
      if (refUrl.startsWith('/uploads/')) {
        localUploadSubPath = refUrl.replace(/^\/uploads\//, '');
      } else {
        try {
          const parsed = new URL(refUrl);
          if (parsed.pathname.startsWith('/uploads/')) {
            localUploadSubPath = parsed.pathname.replace(/^\/uploads\//, '');
          }
        } catch {}
      }

      if (localUploadSubPath !== null) {
        let decodedSubPath = localUploadSubPath;
        try {
          decodedSubPath = decodeURIComponent(localUploadSubPath);
        } catch {}
        const resolvedPath = path.resolve(publicUploadsRoot, decodedSubPath);
        if (resolvedPath !== publicUploadsRoot && !resolvedPath.startsWith(publicUploadsRoot + path.sep)) {
          throw new Error('Blocked path traversal in reference image path');
        }
        try {
          const bytes = await fs.readFile(resolvedPath);
          if (bytes.length > 0 && bytes.length <= MAX_REFERENCE_IMAGE_BYTES) {
            const mime = detectImageMime(null, resolvedPath, bytes);
            if (mime) {
              return { url: refUrl, mimeType: mime, base64: bytes.toString('base64') };
            }
          }
        } catch (err) {
          console.warn('[image-provider] Failed reading local reference image:', refUrl, err instanceof Error ? err.message : err);
        }
        return null;
      }

      const safeUrl = await assertSafeRemoteUrl(refUrl);
      try {
        const fetchSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000);
        const res = await fetch(safeUrl.toString(), { signal: fetchSignal, redirect: 'follow' });
        if (!res.ok) return null;
        if (res.url) {
          await assertSafeRemoteUrl(res.url);
        }
        const cl = Number(res.headers.get('content-length') || 0);
        if (cl > MAX_REFERENCE_IMAGE_BYTES) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length === 0 || buf.length > MAX_REFERENCE_IMAGE_BYTES) return null;
        const mime = detectImageMime(res.headers.get('content-type'), refUrl, buf);
        if (!mime) return null;
        return { url: refUrl, mimeType: mime, base64: buf.toString('base64') };
      } catch (err) {
        if (err instanceof Error && (err.message.includes('Blocked') || err.message.includes('Credentials') || err.message.includes('Unsupported'))) {
          throw err;
        }
        console.warn('[image-provider] Skipping unreachable reference image:', refUrl, err instanceof Error ? err.message : err);
        return null;
      }
    }),
  );

  return loaded.filter(
    (item): item is { url: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; base64: string } =>
      item !== null,
  );
}

interface ImageDimensions {
  width: number;
  height: number;
  nvidiaWidth: number;
  nvidiaHeight: number;
  siliconflowSize: string;
}

function resolveDimensionsForAspectRatio(
  aspectRatio?: '1:1' | '4:5' | '9:16' | '16:9',
  isPoster?: boolean,
): ImageDimensions {
  if (aspectRatio === '1:1') {
    return {
      width: 1024,
      height: 1024,
      nvidiaWidth: 1024,
      nvidiaHeight: 1024,
      siliconflowSize: '1024x1024',
    };
  }
  if (aspectRatio === '9:16') {
    return {
      width: 768,
      height: 1344,
      nvidiaWidth: 768,
      nvidiaHeight: 1344,
      siliconflowSize: '768x1344',
    };
  }
  if (aspectRatio === '16:9') {
    return {
      width: 1344,
      height: 768,
      nvidiaWidth: 1344,
      nvidiaHeight: 768,
      siliconflowSize: '1344x768',
    };
  }
  if (aspectRatio === '4:5' || isPoster) {
    return {
      width: 896,
      height: 1120,
      nvidiaWidth: 832,
      nvidiaHeight: 1024,
      siliconflowSize: '896x1152',
    };
  }
  return {
    width: 1024,
    height: 1024,
    nvidiaWidth: 1024,
    nvidiaHeight: 1024,
    siliconflowSize: '1024x1024',
  };
}

function combineSignals(parent: AbortSignal, timeoutMs: number): AbortSignal {
  try {
    return AbortSignal.any([parent, AbortSignal.timeout(timeoutMs)]);
  } catch {
    return parent;
  }
}

async function recordProviderKeyUsage(keyRowId: string | null): Promise<void> {
  if (!keyRowId) return;
  try {
    await db.aiProviderKey.update({
      where: { id: keyRowId },
      data: { lastUsedAt: new Date(), requestCount: { increment: 1 } },
    });
  } catch {}
}

function buildCloudflareModelChain(): string[] {
  const configured = process.env.CLOUDFLARE_IMAGE_MODEL?.trim();
  const candidates = [
    configured || '@cf/black-forest-labs/flux-2-klein-9b',
    '@cf/black-forest-labs/flux-2-klein-9b',
    '@cf/leonardo/lucid-origin',
    '@cf/black-forest-labs/flux-1-schnell',
  ];
  return Array.from(new Set(candidates.filter(Boolean)));
}

async function callCloudflareSingleModel(params: {
  accountId: string;
  authKey: string;
  email?: string;
  model: string;
  promptText: string;
  dims: ImageDimensions;
  signal: AbortSignal;
}): Promise<Buffer> {
  const { accountId, authKey, email, model, promptText, dims, signal } = params;
  const headers: Record<string, string> = {};
  if (email && authKey.startsWith('cfk_')) {
    headers['X-Auth-Key'] = authKey;
    headers['X-Auth-Email'] = email;
  } else {
    headers['Authorization'] = `Bearer ${authKey}`;
  }

  let body: BodyInit;
  if (/flux-2-/i.test(model)) {
    const formData = new FormData();
    formData.append('prompt', promptText);
    formData.append('width', String(dims.width));
    formData.append('height', String(dims.height));
    if (/flux-2-dev/i.test(model)) {
      formData.append('steps', '20');
    }
    body = formData;
  } else if (/lucid-origin|phoenix|leonardo/i.test(model)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({
      prompt: promptText,
      width: dims.width,
      height: dims.height,
      num_steps: 20,
      guidance: 4.5,
    });
  } else if (/flux-1-schnell/i.test(model)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({ prompt: promptText, steps: 8 });
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({
      prompt: promptText,
      width: dims.width,
      height: dims.height,
    });
  }

  let response: Response;
  try {
    response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`,
      {
        method: 'POST',
        signal: combineSignals(signal, 18000),
        headers,
        body,
      },
    );
  } catch (fetchErr) {
    if (!signal.aborted && fetchErr instanceof Error && /timeout|aborted/i.test(fetchErr.name + ' ' + fetchErr.message)) {
      throw new ProviderRequestError(`Cloudflare model ${model} timed out (504)`, 504);
    }
    throw fetchErr;
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const accountQuotaExhausted =
      response.status === 401 ||
      response.status === 402 ||
      response.status === 403 ||
      (response.status === 429 && /neuron|daily|allocation|quota|exceeded|limit\s+reached|3036|4006/i.test(errText));
    throw new ProviderRequestError(
      `Cloudflare image generation failed (${response.status})`,
      response.status,
      accountQuotaExhausted,
    );
  }

  const contentType = response.headers.get('content-type') || '';
  let bytes: Buffer;
  if (contentType.includes('application/json')) {
    const data = await response.json();
    const base64Img = data.result?.image || data.image;
    if (typeof base64Img === 'string' && base64Img.length > 0) {
      bytes = Buffer.from(base64Img, 'base64');
    } else {
      throw new Error('Cloudflare did not return a supported image');
    }
  } else {
    bytes = Buffer.from(await response.arrayBuffer());
  }

  if (bytes.length === 0 || bytes.length > 11_000_000) {
    throw new Error('Cloudflare returned an invalid image size');
  }

  return bytes;
}

async function callCloudflareImage(
  text: string,
  signal: AbortSignal,
  dims: ImageDimensions = {
    width: 1024,
    height: 1024,
    nvidiaWidth: 1024,
    nvidiaHeight: 1024,
    siliconflowSize: '1024x1024',
  },
): Promise<{ bytes: Buffer; model: string; cost: number | null }> {
  let accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  let authKey = process.env.CLOUDFLARE_AUTH_KEY || process.env.CLOUDFLARE_API_TOKEN;
  let email = process.env.CLOUDFLARE_AUTH_EMAIL;
  let keyRowId: string | null = null;

  await warmImageKeyCache();
  if (!IS_TEST_ENV && Date.now() < warmKeyCacheExpiresAt && cloudflareCredCache) {
    accountId = cloudflareCredCache.accountId || accountId;
    authKey = cloudflareCredCache.authKey || authKey;
    email = cloudflareCredCache.email || email;
    keyRowId = cloudflareCredCache.keyRowId;
  } else {
    const key = await db.aiProviderKey.findFirst({
      where: { provider: 'cloudflare', isActive: true },
      orderBy: { priority: 'asc' },
    }).catch(() => null);

    if (key) {
      keyRowId = key.id;
      try {
        const decrypted = decryptKey(key.encryptedKey);
        const parsed = JSON.parse(decrypted);
        if (parsed.accountId) accountId = parsed.accountId;
        if (parsed.authKey) authKey = parsed.authKey;
        if (parsed.email) email = parsed.email;
      } catch {
        authKey = decryptKey(key.encryptedKey);
      }
    }
  }

  if (!accountId || !authKey) {
    throw new Error('Configure an active Cloudflare key in Superadmin or CLOUDFLARE_ACCOUNT_ID/AUTH_KEY in .env');
  }

  const models = buildCloudflareModelChain();
  let lastError: unknown = null;

  for (const model of models) {
    if (signal.aborted) break;
    try {
      const bytes = await callCloudflareSingleModel({
        accountId,
        authKey,
        email,
        model,
        promptText: text,
        dims,
        signal,
      });
      await recordProviderKeyUsage(keyRowId);
      return { bytes, model, cost: 0 };
    } catch (err) {
      lastError = err;
      if (err instanceof ProviderRequestError && (err.accountQuotaExhausted || err.status === 504)) {
        break;
      }
    }
  }

  if (lastError instanceof Error) {
    throw lastError;
  }
  throw new Error('Cloudflare image generation failed');
}

export interface BusinessVisualContext {
  category?: string;
  businessName?: string;
  products?: string[] | string;
  services?: string[] | string;
  website?: string;
  referenceImageUrls?: string[];
  autoFromBusiness?: boolean;
  aspectRatio?: '1:1' | '4:5' | '9:16' | '16:9';
  stylePreset?: string;
  isGbpPhoto?: boolean;
  city?: string | null;
  searchTerms?: string[];
  seoSlug?: string;
}

function cleanMarketingTopic(raw: string): string {
  return raw
    .replace(/^\[POSTER\]\s*/i, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\b(call|order|book|visit|contact)\s+(now|today|us|online)?\b/gi, '')
    .replace(/\b\d{7,}\b/g, '')
    .trim();
}

const hasWord = (text: string, words: string[]): boolean => {
  return words.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
};

/**
 * Deterministic Semantic Scene Composer
 * Zero-latency fallback with dynamic archetype weighting (no rigid static domain traps).
 */
export function buildHighQualityImagePrompt(
  rawPrompt: string,
  isPosterOrContext?: boolean | BusinessVisualContext,
  contextArg?: BusinessVisualContext
): string {
  const isPoster = typeof isPosterOrContext === 'boolean' ? isPosterOrContext : undefined;
  const context =
    typeof isPosterOrContext === 'object' && isPosterOrContext !== null
      ? isPosterOrContext
      : contextArg;
  const isPosterMode = isPoster || rawPrompt.startsWith('[POSTER]');
  const cleanPrompt = cleanMarketingTopic(rawPrompt);
  const pickScene = (arr: string[]): string => arr[Math.floor(Math.random() * arr.length)];
  const lightingPool = [
    'crisp natural morning daylight with soft shadows and authentic clarity',
    'cinematic golden hour warmth with radiant amber architectural highlights',
    'bright high-key commercial studio lighting with clean soft reflections',
    'warm atmospheric evening ambient with elegant decorative string lights',
    'sun-drenched afternoon brightness with rich photographic depth of field',
    'clean architectural lighting with sharp focal clarity and balanced exposure',
  ];
  const cameraAngles = [
    'wide-angle hero perspective capturing the entire welcoming environment',
    'eye-level dynamic medium shot focusing on authentic craftsmanship and quality',
    'crisp commercial angle highlighting clean premium offerings',
    'detailed macro close-up showcasing rich textures and immaculate finish',
    'spacious architectural perspective capturing pristine ambiance',
  ];
  const chosenLighting = pickScene(lightingPool);
  const chosenAngle = pickScene(cameraAngles);

  // The editor already supplies explicit composition, occasion and style. A generic
  // business-domain fallback must not replace that art direction when copy AI fails.
  if (cleanPrompt.includes('Art direction:') && cleanPrompt.includes('Canvas ratio:')) {
    return `${cleanPrompt} Preserve the specified occasion, visual subject, art style and canvas composition, captured in ${chosenLighting} with ${chosenAngle}. Clean high-resolution commercial artwork with clear space for editable overlays. No rendered text, logos or watermarks.`;
  }

  const productsList = Array.isArray(context?.products)
    ? context.products
    : typeof context?.products === 'string'
    ? [context.products]
    : [];
  const servicesList = Array.isArray(context?.services)
    ? context.services
    : typeof context?.services === 'string'
    ? [context.services]
    : [];

  const category = (context?.category || '').trim();
  const businessName = (context?.businessName || '').trim();
  const offerings = [...productsList, ...servicesList].filter(Boolean).join(', ');
  const pLower = cleanPrompt.toLowerCase();

  // Festive & Occasion Detection (High priority signal that overrides generic industry archetypes)
  const isDiwali = hasWord(pLower, ['diwali', 'deepavali', 'diya', 'diyas', 'rangoli', 'festival of lights', 'pataka', 'mithai']);
  const isEid = hasWord(pLower, ['eid', 'ramadan', 'crescent', 'iftar', 'eid mubarak']);
  const isChristmas = hasWord(pLower, ['christmas', 'xmas', 'holiday sale', 'santa', 'winter carnival', 'new year', 'year end']);
  const isRakhi = hasWord(pLower, ['rakhi', 'raksha bandhan', 'sibling']);
  const isHoli = hasWord(pLower, ['holi', 'gulal', 'colors festival', 'festival of colors']);
  const isFestive = isDiwali || isEid || isChristmas || isRakhi || isHoli || hasWord(pLower, ['festival', 'festive', 'celebration']);

  // Compute dynamic domain scores based on category (weight 10), offerings (weight 4), and prompt (weight 2)
  const catLower = category.toLowerCase();
  const offLower = offerings.toLowerCase();
  const nameLower = businessName.toLowerCase();

  const scores = { tech: 0, food: 0, fashion: 0, jewellery: 0, trades: 0, hospitality: 0, paint: 0, hardware: 0, market: 0 };

  const isTechBrand = hasWord(nameLower, [
    'fieseros', 'serviceos', 'bgos', 'bos', 'saas', 'crm', 'software'
  ]);

  const hasProduceOfferings = hasWord(offLower, [
    'fresh produce', 'produce', 'groceries', 'grocery', 'vegetables', 'fruits', 'daily needs', 'spices'
  ]);

  const isPhysicalRetailOrTrade = !isTechBrand && (
    hasProduceOfferings ||
    hasWord(nameLower, [
      'market', 'grocery', 'supermarket', 'mart', 'kirana', 'bazaar', 'paint', 'cake', 'pool', 'hardware', 'bakery', 'farmhouse', 'resort', 'clinic', 'sweet shop'
    ])
  );

  // Tech brand high priority boost
  if (isTechBrand) scores.tech += 15;

  // Category matching (primary signal)
  if (hasWord(catLower, ['jewel', 'jewelry', 'jewellery', 'jeweller', 'jewellers', 'diamond', 'diamonds', 'gold ornament', 'solitaire', 'gemstone', 'gemstones'])) scores.jewellery += 10;
  if (hasWord(catLower, ['sweet', 'sweets', 'mithai', 'bakery', 'confectionery', 'cake', 'cakes', 'restaurant', 'cafe', 'food', 'dessert', 'desserts'])) scores.food += 10;
  if (hasWord(catLower, ['saree', 'sarees', 'ethnic wear', 'bridal lehenga', 'boutique', 'apparel', 'clothing', 'fashion', 'garment', 'garments', 'textile', 'textiles'])) scores.fashion += 10;
  if (!isPhysicalRetailOrTrade && hasWord(catLower, ['software', 'saas', 'tech', 'technology', 'it ', 'cloud', 'app', 'apps', 'telemetry', 'gps', 'developer', 'workforce', 'crm', 'field service', 'automation', 'platform', 'dispatch'])) scores.tech += 10;
  if (hasWord(catLower, ['paint', 'paints', 'wall finish', 'coating', 'coatings', 'texture', 'primer', 'asian paints', 'berger', 'nerolac', 'wall decor'])) scores.paint += 10;
  if (hasWord(catLower, ['hardware', 'tool', 'tools', 'fastener', 'fasteners', 'plywood', 'sanitary', 'pipe', 'pipes', 'machinery', 'building supply'])) scores.hardware += 10;
  if (hasWord(catLower, ['hvac', 'plumb', 'plumbing', 'electric', 'repair', 'repairs', 'contractor', 'trade', 'clean', 'cleaning', 'heating', 'cooling', 'air conditioning'])) scores.trades += 10;
  if (hasWord(catLower, ['farmhouse', 'farm house', 'resort', 'villa', 'cottage', 'homestay', 'retreat', 'banquet', 'staycation', 'glamping', 'hotel', 'hospitality', 'venue', 'pool', 'swimming'])) scores.hospitality += 10;
  if (!isTechBrand && hasWord(catLower, ['grocery', 'supermarket', 'kirana', 'provision store', 'provisions store', 'sabzi mandi', 'vegetable store', 'fruit store', 'fresh produce', 'hypermarket', 'fmcg', 'daily needs'])) scores.market += 10;

  // Name matching (strong physical identity signal)
  if (hasWord(nameLower, ['fieseros', 'serviceos', 'bgos', 'saas', 'crm', 'software'])) scores.tech += 15;
  if (!isTechBrand && (hasWord(nameLower, ['grocery', 'supermarket', 'kirana', 'provision store', 'sabzi mandi', 'vegetable store', 'fruit market']) || (hasWord(nameLower, ['market', 'mart', 'bazaar']) && hasProduceOfferings))) scores.market += 10;
  if (hasWord(nameLower, ['bakery', 'cake', 'mithai', 'sweets', 'cafe', 'restaurant'])) scores.food += 10;
  if (hasWord(nameLower, ['farmhouse', 'resort', 'villa', 'homestay', 'pool'])) scores.hospitality += 10;
  if (hasWord(nameLower, ['hardware', 'tools', 'fasteners'])) scores.hardware += 10;
  if (hasWord(nameLower, ['paint', 'paints', 'colors'])) scores.paint += 10;

  // Offerings matching (secondary signal)
  if (hasWord(offLower, ['jewel', 'jewelry', 'jewellery', 'diamond', 'diamonds', 'necklace', 'necklaces', 'gold necklace', 'bangles', 'solitaire', 'earrings', 'chokers'])) scores.jewellery += 4;
  if (hasWord(offLower, ['mithai', 'kaju katli', 'gulab jamun', 'ladoo', 'pastry', 'croissant', 'rasgulla', 'sweets'])) scores.food += 4;
  if (hasWord(offLower, ['saree', 'sarees', 'lehenga', 'lehengas', 'dupatta', 'banarasi', 'suit', 'dress'])) scores.fashion += 4;
  if (!isPhysicalRetailOrTrade && hasWord(offLower, ['employee tracking', 'tracking app', 'gps', 'telemetry', 'route map', 'punch in', 'attendance', 'mobile app', 'cloud migration', 'software', 'crm', 'saas', 'dispatch', 'workflow automation'])) scores.tech += 6;
  if (hasWord(offLower, ['paint', 'emulsion', 'distemper', 'primer', 'enamel', 'texture finish', 'wall painting'])) scores.paint += 4;
  if (hasWord(offLower, ['power tools', 'drill', 'grinder', 'fasteners', 'plumbing pipe', 'sanitary fittings'])) scores.hardware += 4;
  if (hasWord(offLower, ['ac repair', 'furnace', 'duct cleaning', 'plumbing', 'technician', 'boiler'])) scores.trades += 4;
  if (hasWord(offLower, ['farmhouse', 'villa', 'swimming pool', 'lawn', 'staycation', 'weekend stay', 'banquet', 'garden venue', 'private pool'])) scores.hospitality += 4;
  if (!isTechBrand && hasProduceOfferings) scores.market += 10;
  if (!isTechBrand && hasWord(offLower, ['grocery', 'groceries', 'fresh produce', 'vegetables', 'fruits', 'packaged food', 'spices', 'pulses', 'household', 'dairy', 'provisions', 'snacks', 'fmcg', 'daily needs'])) scores.market += 6;

  // Prompt contextual matching (tertiary signal)
  if (!isPhysicalRetailOrTrade && hasWord(pLower, ['gps', 'attendance', 'punch', 'workforce', 'telemetry', 'route map', 'software', 'mobile app', 'saas', 'crm', 'dashboard', 'analytics'])) scores.tech += 4;
  if (hasWord(pLower, ['mithai', 'sweets', 'dessert', 'kaju katli', 'cake', 'pastry'])) scores.food += 2;
  if (hasWord(pLower, ['saree', 'lehenga', 'ethnic wear', 'bridal collection', 'couture'])) scores.fashion += 2;
  if (hasWord(pLower, ['diamond', 'solitaires', 'gold necklace', 'jewellery', 'jewels', 'hallmark'])) scores.jewellery += 2;
  if (hasWord(pLower, ['paint', 'color shade', 'wall coating', 'interior painting'])) scores.paint += 2;
  if (hasWord(pLower, ['power tool', 'drill', 'screws', 'hardware tools', 'plumbing fixture'])) scores.hardware += 2;
  if (hasWord(pLower, ['repair', 'hvac', 'plumbing', 'technician', 'air conditioning'])) scores.trades += 2;
  if (hasWord(pLower, ['farmhouse', 'villa', 'resort', 'pool', 'lawn', 'garden', 'cottage', 'patio', 'retreat'])) scores.hospitality += 3;
  if (!isTechBrand && hasWord(pLower, ['grocery', 'supermarket', 'fresh produce', 'fruits', 'vegetables', 'daily needs', 'kirana'])) scores.market += 3;

  let maxScore = 0;
  let winningArchetype: 'tech' | 'food' | 'fashion' | 'jewellery' | 'trades' | 'hospitality' | 'paint' | 'hardware' | 'market' | 'custom' = 'custom';
  for (const [key, score] of Object.entries(scores) as [keyof typeof scores, number][]) {
    if (score > maxScore) {
      maxScore = score;
      winningArchetype = key;
    }
  }

  // Guarantees tech/software businesses (like Fieseros / ServiceOS) resolve to the tech archetype
  if (isTechBrand && (winningArchetype === 'custom' || winningArchetype === 'market')) {
    winningArchetype = 'tech';
  }

  let domainSubject = '';
  let styleDescriptor = 'Award-winning commercial promotional advertising photography';
  let settingDescriptor =
    `clean modern commercial setting bathed in ${chosenLighting}, with generous negative copy space for digital typography overlay`;

  // Festive art direction takes precedence over generic category archetypes
  if (isDiwali) {
    styleDescriptor =
      'Award-winning commercial festive advertising photography, warm golden ambient glow, Diwali celebration aesthetic';
    settingDescriptor =
      'warm cinematic festive atmosphere, glowing traditional clay diya oil lamps, delicate marigold flower garlands, golden bokeh sparkles, elegant brass tableware, generous negative space for typography overlay';
    domainSubject =
      'Warm glowing traditional clay diya oil lamps arranged artfully with fresh orange and yellow marigold flower garlands, subtle golden fairy light bokeh, celebratory festive warmth, pristine commercial presentation';
    if (winningArchetype === 'jewellery') {
      domainSubject += ', accompanied by luxurious sparkling gold ornament reflections';
    } else if (winningArchetype === 'food') {
      domainSubject += ', artfully styled with fresh festive Kaju Katli and sweets on royal brass';
    }
  } else if (isEid) {
    styleDescriptor =
      'Award-winning royal festive celebration advertising photography, Eid Mubarak aesthetic, emerald and gold elegance';
    settingDescriptor =
      'royal emerald and gold ornate lanterns, glowing crescent moon motif, opulent ambient celebration lighting, clean negative copy space';
    domainSubject =
      'Ornate golden and brass Moroccan lanterns with soft warm candle glow, delicate date palm and dry fruit arrangement on a silver platter, elegant celebratory Eid atmosphere';
  } else if (isChristmas) {
    styleDescriptor =
      'Award-winning winter holiday commercial advertising photography, Christmas celebration aesthetic';
    settingDescriptor =
      'cozy holiday ambient lighting, pine needles, subtle golden baubles, warm fairy lights, soft snow dust texture, generous negative copy space';
    domainSubject =
      'Festive winter holiday celebration scene with natural pine cones, frosted evergreen branches, warm golden fairy lights, red ribbon accents, welcoming festive glow';
  } else if (winningArchetype === 'tech') {
    styleDescriptor =
      'Award-winning commercial tech product advertising photography, sleek contemporary device mockups, modern cloud interface visuals';
    settingDescriptor =
      `minimalist high-tech studio environment with soft rim lighting and generous negative space for typography`;
    domainSubject = pickScene([
      'Modern software engineering workstation with dual high-resolution monitors displaying elegant cloud dashboards and application code, clean ergonomic desk with ambient cyan lighting',
      'Collaborative tech team analyzing interactive digital roadmaps and mobile UX prototypes on a smart glass wall in a bright contemporary tech studio',
      'Sleek floating contemporary smartphone mockup showing an intuitive business mobile application with live GPS navigation, route telemetry, and clean status widgets in a minimalist studio',
      'High-end laptop open on a modern oak desk with clean web application graphs, wireless accessories, and natural morning daylight',
      'Futuristic cloud computing network visualization with glowing abstract fiber-optic data nodes and modern enterprise server architecture in a sleek command center',
    ]);
  } else if (winningArchetype === 'food') {
    styleDescriptor =
      'Award-winning commercial gourmet food photography, mouthwatering artisanal confections, rich appetizing textures';
    settingDescriptor =
      `warm gourmet food studio lighting, shallow depth of field, artful festive food styling with negative space`;
    const isMithaiOrTraditional = hasWord(`${catLower} ${offLower} ${pLower}`, [
      'mithai', 'sweet', 'sweets', 'ladoo', 'katli', 'rasgulla', 'gulab jamun', 'halwa', 'barfi', 'jalebi',
    ]);
    if (isMithaiOrTraditional) {
      domainSubject =
        'Delicate handcrafted artisanal mithai and traditional royal sweets with silver vark, cardamom, saffron, and crushed pistachio garnishes, styled on an authentic antique brass platter with festive ambient warmth';
    } else {
      domainSubject = pickScene([
        'Artisanal celebration cakes and gourmet pastries with fresh berry toppings and rich cream layers, styled on a modern marble counter with warm patisserie ambient lighting',
        'Delicate handcrafted confectionery and traditional sweets with silver vark and pistachio garnishes, styled on an authentic royal brass platter',
        'Mouthwatering fresh bakery display with artisanal sourdough loaves, flaky croissants, and golden baked pastries in a rustic chic cafe setting',
        'Close-up culinary composition of a decadent celebration cake slice with luscious filling and edible gold accents, editorial dessert photography',
        'Artfully composed dessert table with assorted handcrafted confections, macarons, and warm celebration tea settings',
      ]);
    }
  } else if (winningArchetype === 'paint') {
    styleDescriptor =
      'Award-winning commercial architectural paint and luxury wall finish photography, rich color vibrancy and immaculate surface textures';
    settingDescriptor =
      `designer paint studio showroom with modern swatch walls and clean commercial lighting with negative space`;
    domainSubject = pickScene([
      'Vibrant luxury paint studio showroom featuring designer wall color swatch palettes, premium paint cans neatly displayed, and textured wall samples with natural studio lighting',
      'Stunning modern living room accent wall showcasing rich velvety matte wall finish, designer interior styling with elegant furniture, bright natural daylight',
      'Artistic display of colorful designer paint swatches, wooden brushes with rich color drips, and high-gloss architectural coatings, high-resolution photography',
      'Professional paint color consultation desk with fan decks, color matching cards, and premium interior paint buckets, inviting commercial interior',
    ]);
  } else if (winningArchetype === 'hardware') {
    styleDescriptor =
      'Award-winning commercial hardware and industrial precision tool photography, crisp chrome reflections and heavy-duty craftsmanship';
    settingDescriptor =
      `bright and spacious modern hardware showroom aisle with organized tool racks and clean industrial lighting`;
    domainSubject = pickScene([
      'Modern, meticulously organized hardware superstore aisle showcasing premium power tools, heavy-duty hand tools, and brass fixtures arranged neatly with crisp commercial lighting',
      'Professional craftsman workspace featuring high-grade precision tools, calipers, wrenches, and hardware accessories, clean industrial aesthetic, crisp sharpness',
      'Bright and spacious hardware storefront display featuring branded drill sets, durable construction equipment, and professional safety gear',
      'Organized wall rack of polished chrome hand tools and industrial fasteners with sharp commercial product composition and crisp reflections',
    ]);
  } else if (winningArchetype === 'fashion') {
    styleDescriptor =
      'High-end editorial fashion photography, luxurious designer textiles, elegant showroom mannequins, rich embroidery and fabric drape';
    settingDescriptor =
      `designer boutique studio lighting, soft natural shadows, minimalist aesthetic background with negative copy space`;
    domainSubject = pickScene([
      'Vibrant Banarasi silk sarees with rich golden zari borders and elegant pleating, displayed against minimalist boutique arches in an upscale showroom',
      'Haute couture bridal lehenga with intricate handcrafted zardozi embroidery and delicate dupatta drape, editorial studio lighting',
      'Modern designer ethnic apparel collection neatly arranged on wooden boutique racks with warm atmospheric interior lighting',
      'Close-up textile macro photography showcasing rich silk weave, metallic threads, and immaculate handcrafted embroidery detail',
      'Elegant fashion mannequin styled in premium designer festive attire within a sunlit contemporary fashion studio',
    ]);
  } else if (winningArchetype === 'jewellery') {
    styleDescriptor =
      'Ultra-luxury commercial high-jewelry advertising photography, sparkling 22K hallmark gold and certified diamond solitaires, macro lens, glittering faceted light refractions';
    settingDescriptor =
      `black velvet pedestal display, dramatic jewelry spotlighting, pristine premium composition with generous negative space`;
    domainSubject = pickScene([
      'Brilliant-cut certified diamond solitaire rings and necklace resting on black velvet, dramatic sparkling refractions and macro lens detail',
      'Traditional 22K hallmark gold bridal choker necklace and matching jhumka earrings arranged on a royal crimson silk cushion',
      'Contemporary minimalist diamond jewelry collection on sculptural ceramic pedestals with soft diffused studio lighting',
      'Macro lens photography of handcrafted gemstone pendant catching golden light with brilliant prismatic reflections',
      'Luxury jewelry showcase featuring certified solitaire engagement rings inside an elegant velvet display case',
    ]);
  } else if (winningArchetype === 'trades') {
    styleDescriptor =
      'Award-winning commercial trade & home service photography, professional certified technician, clean modern tools, welcoming atmosphere';
    settingDescriptor =
      `bright natural studio lighting, ultra-sharp focus, shallow depth of field with copy space`;
    domainSubject = pickScene([
      'Certified professional service technician in clean modern uniform inspecting equipment with advanced digital diagnostic tools, friendly trustworthy atmosphere',
      'Meticulously organized professional service toolkit with precision instruments, calipers, and brass fittings on an immaculate workspace',
      'Modern industrial equipment installation showcasing clean plumbing, polished copper piping, and high-efficiency valves in a spotless commercial facility',
      'Friendly service specialist consulting with a client, holding diagnostic tablet, bright natural daylight and professional setting',
      'Detailed shot of skilled craftsman hands performing precision maintenance with modern insulated tools and safety gear',
    ]);
  } else if (winningArchetype === 'hospitality') {
    styleDescriptor =
      'Editorial luxury boutique property and outdoor venue photography, golden-hour warmth, architectural greenery, inviting resort ambiance';
    settingDescriptor =
      `natural sunlit garden courtyard and outdoor property setting with clean depth of field and balanced composition`;
    domainSubject = pickScene([
      `Authentic scenic showcase of ${businessName || 'the boutique farmhouse or villa retreat'}, manicured green lawns, warm ambient string lighting, relaxing outdoor seating, serene architectural details`,
      'Crystal-clear luxury swimming pool with turquoise water ripples, premium poolside loungers, and lush green tropical palm trees, golden-hour sunlight',
      'Spacious scenic farmhouse estate with sprawling manicured green lawn, private pavilion gazebo, and serene open sky at sunset',
      'Enchanting evening celebration setup poolside, illuminated with warm fairy string lights, elegant outdoor seating, and calm water reflections',
      'Private villa poolside patio with refreshing shaded daybeds, clean architectural stone deck, and tranquil garden backdrop',
    ]);
  } else if (winningArchetype === 'market') {
    styleDescriptor =
      'Award-winning commercial grocery & retail supermarket photography, vibrant fresh produce, pristine aisles, authentic bountiful market atmosphere';
    settingDescriptor =
      `modern, spotless supermarket and grocery market interior bathed in ${chosenLighting}, with pristine displays and generous negative copy space`;
    domainSubject = pickScene([
      `Vibrant and bountiful fresh produce market aisle at ${businessName || 'the supermarket'}, colorful rows of crisp apples, oranges, leafy greens, and farm-fresh vegetables neatly arranged under ${chosenLighting}`,
      `Modern, spotless supermarket grocery store interior at ${businessName || 'the retail mart'}, fully stocked wooden and chrome shelves with premium packaged foods, organic spices, and daily essentials, warm inviting shopping ambiance`,
      `Pristine gourmet market display counter at ${businessName || 'the store'}, featuring freshly packed dry fruits, organic grains, artisanal goods, and vibrant harvest displays in rustic wicker baskets`,
      `Welcoming modern retail grocery storefront and entrance display at ${businessName || 'the market'}, sparkling clean glass entrance, polished floors, and bountiful seasonal merchandise displays`,
      `Artful close-up commercial display of fresh farm produce, colorful exotic fruits, and premium packaged grocery essentials arranged on an authentic wooden market counter`,
    ]);
  } else {
    // 100% Dynamic Custom Domain for ANY industry (Solar, Legal, Dental, Gym, Logistics, Agriculture, etc.)
    const primaryOfferings = offerings || category || 'professional business solutions';
    styleDescriptor = `Award-winning commercial promotional advertising photography representing ${primaryOfferings}`;
    settingDescriptor = `clean modern architectural setting tailored for ${category || 'contemporary business'}, bathed in ${chosenLighting} with generous negative copy space for text overlays`;
    domainSubject = pickScene([
      `Professional commercial showcase for ${businessName || category || 'business'}, highlighting ${primaryOfferings}, modern state-of-the-art facilities, authentic equipment, clean aspirational presentation`,
      `Modern pristine storefront and customer service area for ${businessName || category || 'business'}, spotless commercial presentation with bright inviting ambiance`,
      `Professional behind-the-scenes showcase of team delivering expert ${primaryOfferings} with highest standards, crisp clarity and warm depth of field`,
      `Signature product and service feature display for ${businessName || category || 'business'}, styled for high-converting commercial advertising with sharp detail and natural studio lighting`,
    ]);
  }

  // Check if cleanPrompt describes a physical visual scene rather than a marketing angle / slogan
  const isPhysicalSceneDescription =
    cleanPrompt &&
    cleanPrompt.length >= 20 &&
    hasWord(cleanPrompt.toLowerCase(), [
      'shot of',
      'close up',
      'macro',
      'view of',
      'photo of',
      'desk',
      'studio',
      'laptop',
      'counter',
      'background',
      'interior',
      'exterior',
      'man',
      'woman',
      'person',
      'hands',
      'holding',
      'displaying',
      'showing',
      'arranged',
      'table',
      'room',
      'lighting',
      'render',
      'illustration',
      'photograph',
      'composition',
    ]);

  const finalSubject = isPhysicalSceneDescription
    ? `${cleanPrompt} (context: ${domainSubject})`
    : cleanPrompt && cleanPrompt.length > 5
    ? `${domainSubject}, themed around "${cleanPrompt}"`
    : domainSubject;

  if (isPosterMode) {
    return `${styleDescriptor}, promotional poster graphic (1080x1350 portrait format). Subject: ${finalSubject}. Shot on 35mm f/1.8 lens, ${chosenLighting}, ${chosenAngle}, ultra-sharp focus, shallow depth of field, 8k UHD resolution, hyper-realistic textures. Perfectly composed in ${settingDescriptor}. High-end commercial aesthetic, perfectly exposed, vivid realistic colors. ABSOLUTELY NO TEXT, NO WORDS, NO LETTERS, NO NUMBERS, NO TYPOGRAPHY, NO FONTS, NO WATERMARKS, NO LOGOS, pure visual photography only.`;
  }

  return `${styleDescriptor}. Brief: ${finalSubject}. Shot on 35mm f/1.8 lens, ${chosenLighting}, ${chosenAngle}, ultra-sharp focus, shallow depth of field, 8k UHD resolution, hyper-realistic textures. Perfectly composed in ${settingDescriptor}. Authentic, trustworthy, and welcoming atmosphere. Perfectly exposed, vivid realistic colors. ABSOLUTELY NO TEXT, NO WORDS, NO LETTERS, NO NUMBERS, NO TYPOGRAPHY, NO FONTS, NO WATERMARKS, NO LOGOS, pure visual photography only.`;
}

/**
 * Dynamic LLM Visual Art Director
 * Asynchronously generates tailored photorealistic prompts for any business domain via callAI.
 */
export async function synthesizeDynamicVisualPrompt(
  rawPrompt: string,
  isPosterMode: boolean,
  context?: BusinessVisualContext,
  signal?: AbortSignal
): Promise<string> {
  const cleanPrompt = cleanMarketingTopic(rawPrompt);

  if (signal?.aborted) {
    return buildHighQualityImagePrompt(rawPrompt, isPosterMode, context);
  }

  try {
    const { callAI } = await import('@/lib/ai-client');
    const systemPrompt = `You are an expert commercial advertising art director and photorealistic visual prompt engineer.
Given a business profile and a marketing brief, write a 60–80 word art-directed commercial visual prompt for an image diffusion generator (Flux.1).
Rules:
- Deeply understand the visual domain of the specific business from its actual category, products, services, and brief.
- Preserve the named occasion and requested style (including illustration, collage or festive artwork). Do not replace a festival brief with generic business imagery. When photography is requested, describe authentic, premium commercial photography: realistic physical subjects, professional studio/ambient lighting, authentic setting, shallow depth of field.
- If it is a digital product, software, or SaaS: describe a sleek floating smartphone or modern device mockup showcasing a clean interface with relevant map pins, route telemetry, or minimal status cards in a minimalist high-tech studio environment.
- If it is a trade or physical service: describe certified professionals with modern diagnostic gear or tools in an authentic, spotless setting.
- If it is a product, retail, food, or luxury business: describe an authentic high-end commercial showcase with rich textures and dramatic studio lighting.
- Composition: Compose with generous clean negative copy space ${isPosterMode ? 'in the center and upper thirds for digital typography overlay' : 'for clean commercial presentation'}.
- CRITICAL: Describe visual physical elements ONLY. ABSOLUTELY NO TEXT, NO WORDS, NO LETTERS, NO NUMBERS, NO TYPOGRAPHY, NO FONTS, NO WATERMARKS, NO LOGOS.
- Output ONLY the raw descriptive prompt string with no commentary or quotes.`;

    const userPayload = JSON.stringify({
      businessName: context?.businessName || '',
      category: context?.category || '',
      city: context?.city || '',
      searchKeywords: context?.searchTerms || [],
      stylePreset: context?.stylePreset || '',
      products: context?.products || [],
      services: context?.services || [],
      website: context?.website || '',
      campaignBrief: cleanPrompt,
      format: isPosterMode ? 'poster' : 'photo',
    });

    const aiPromise = callAI({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPayload },
      ],
      temperature: 0.3,
      timeoutMs: 1_500,
    });
    let synthTimer: ReturnType<typeof setTimeout> | null = null;
    const budgetPromise = new Promise<never>((_, reject) => {
      synthTimer = setTimeout(() => reject(new Error('Prompt synthesis budget exceeded (1.5s)')), 1_500);
    });
    const aiRes = await Promise.race([aiPromise, budgetPromise]).finally(() => {
      if (synthTimer !== null) clearTimeout(synthTimer);
    });

    let synthesized = (aiRes.content || '').trim().replace(/^["']|["']$/g, '');
    if (synthesized.length > 30) {
      if (!synthesized.includes('ABSOLUTELY NO TEXT')) {
        synthesized += ' Shot on 35mm f/1.8 lens, natural studio lighting, ultra-sharp focus, shallow depth of field, 8k UHD resolution, hyper-realistic textures. High-end commercial aesthetic, perfectly exposed, vivid realistic colors. ABSOLUTELY NO TEXT, NO WORDS, NO LETTERS, NO NUMBERS, NO TYPOGRAPHY, NO FONTS, NO WATERMARKS, NO LOGOS, pure visual photography only.';
      }
      return synthesized;
    }
  } catch (err) {
    console.warn('[image-provider] Dynamic visual prompt AI synthesis fallback:', err instanceof Error ? err.message : err);
  }

  // Graceful deterministic fallback
  return buildHighQualityImagePrompt(rawPrompt, isPosterMode, context);
}

async function resolveProviderCredentials(provider: ApiKeyProvider): Promise<ResolvedCredential[]> {
  await warmImageKeyCache();
  if (!IS_TEST_ENV && Date.now() < warmKeyCacheExpiresAt && providerCredPoolCache.has(provider)) {
    return (providerCredPoolCache.get(provider) || []).filter((c) => !isSecretInCooldown(c.secret));
  }

  const pool: ResolvedCredential[] = [];
  const seen = new Set<string>();
  const findMany = (db.aiProviderKey as unknown as { findMany?: (args: any) => Promise<any[]> })?.findMany;
  if (typeof findMany === 'function') {
    const rows = await findMany({
      where: { provider, isActive: true },
      orderBy: { priority: 'asc' },
    }).catch(() => []);
    for (const row of rows || []) {
      if (!row?.encryptedKey || isProviderKeyRowQuotaExhausted(row)) continue;
      try {
        const parsed = parseCredentialValue(decryptKey(row.encryptedKey));
        if (parsed.secret && !seen.has(parsed.secret) && !isSecretInCooldown(parsed.secret)) {
          seen.add(parsed.secret);
          pool.push({
            secret: parsed.secret,
            keyRowId: row.id,
            baseUrl: parsed.baseUrl,
            modelOverride: parsed.modelOverride,
          });
        }
      } catch {}
    }
  } else {
    const key = await db.aiProviderKey
      .findFirst({
        where: { provider, isActive: true },
        orderBy: { priority: 'asc' },
      })
      .catch(() => null);
    if (key?.encryptedKey) {
      try {
        const parsed = parseCredentialValue(decryptKey(key.encryptedKey));
        if (parsed.secret && !seen.has(parsed.secret) && !isSecretInCooldown(parsed.secret)) {
          seen.add(parsed.secret);
          pool.push({
            secret: parsed.secret,
            keyRowId: key.id,
            baseUrl: parsed.baseUrl,
            modelOverride: parsed.modelOverride,
          });
        }
      } catch {}
    }
  }

  for (const envSecret of envSecretsForProvider(provider)) {
    if (!seen.has(envSecret) && !isSecretInCooldown(envSecret)) {
      seen.add(envSecret);
      pool.push({ secret: envSecret, keyRowId: null });
    }
  }
  return pool;
}

async function resolveProviderCredential(provider: ApiKeyProvider): Promise<ResolvedCredential | null> {
  const pool = await resolveProviderCredentials(provider);
  return pool[0] ?? null;
}

function parseProviderImageResponse(
  provider: 'gemini' | 'openrouter',
  data: any,
): string | null {
  if (provider === 'gemini') {
    // 1. Imagen 3 predict response format
    if (Array.isArray(data?.predictions) && typeof data.predictions[0]?.bytesBase64Encoded === 'string') {
      return data.predictions[0].bytesBase64Encoded;
    }
    // 2. Gemini generateContent responseModalities inlineData format
    const inline = data.candidates?.[0]?.content?.parts?.find((part: any) => part.inlineData)?.inlineData;
    const inlineMime = typeof inline?.mimeType === 'string' ? inline.mimeType.toLowerCase() : '';
    if (
      ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(inlineMime) &&
      typeof inline?.data === 'string' &&
      inline.data.length <= 11_000_000
    ) {
      return inline.data;
    }
    return null;
  }

  // 1. OpenRouter dedicated /api/v1/images format: { data: [{ b64_json: "..." }] }
  if (Array.isArray(data?.data) && typeof data.data[0]?.b64_json === 'string' && data.data[0].b64_json.length <= 11_000_000) {
    return data.data[0].b64_json;
  }

  // 2. Chat completions format with data URI: choices[0].message.images[0].image_url.url
  const uri = data?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
  const match =
    typeof uri === 'string'
      ? /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(uri)
      : null;
  const encoded = match?.[2];
  return typeof encoded === 'string' && encoded.length <= 11_000_000 ? encoded : null;
}

class UnsupportedImagePayloadError extends Error {}

async function callOpenRouterImage(params: {
  promptText: string;
  dims?: ImageDimensions;
  signal: AbortSignal;
}): Promise<GeneratedImageResult> {
  const creds = await resolveProviderCredentials('openrouter');
  if (creds.length === 0) {
    throw new Error('Configure an active openrouter key in Superadmin or OPENROUTER_API_KEY in .env');
  }

  let lastErr: Error | null = null;
  const maxAttempts = Math.min(creds.length, 2);
  for (let idx = 0; idx < maxAttempts; idx++) {
    if (params.signal.aborted) break;
    const cred = creds[idx];
    const configuredModel =
      cred.modelOverride ||
      process.env.BGOS_OPENROUTER_IMAGE_MODEL?.trim() ||
      'recraft/recraft-v4.1-flash-v2:free';

    const isDedicatedImagesEndpoint =
      !configuredModel.includes('chat') && !configuredModel.includes('completions');

    const requestUrl = isDedicatedImagesEndpoint
      ? 'https://openrouter.ai/api/v1/images'
      : 'https://openrouter.ai/api/v1/chat/completions';

    const requestBody: Record<string, any> = isDedicatedImagesEndpoint
      ? {
          model: configuredModel,
          prompt: params.promptText,
        }
      : {
          model: configuredModel,
          messages: [{ role: 'user', content: params.promptText }],
          modalities: ['image', 'text'],
        };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cred.secret}`,
      'HTTP-Referer': 'https://bgos.site',
      'X-Title': 'BGOS Marketing',
    };

    let response: Response;
    try {
      response = await fetch(requestUrl, {
        method: 'POST',
        signal: combineSignals(params.signal, 15_000),
        headers,
        body: JSON.stringify(requestBody),
      });
    } catch (err) {
      if (!params.signal.aborted && err instanceof Error && /timeout|aborted/i.test(err.name + ' ' + err.message)) {
        // Upstream latency timeout affects the OpenRouter endpoint across keys; fail fast to NVIDIA/Cloudflare fallback.
        throw new ProviderRequestError('openrouter image generation failed (504)', 504);
      }
      throw err;
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const accountQuotaExhausted =
        response.status === 401 ||
        response.status === 402 ||
        response.status === 403 ||
        (response.status === 429 && /quota|exceeded|credit|balance|limit|rate/i.test(errText));
      if (accountQuotaExhausted) {
        recordSecretFailureCooldown(cred.secret, response.status, cred.keyRowId, errText);
      }
      lastErr = new ProviderRequestError(
        `openrouter image generation failed (${response.status})`,
        response.status,
        accountQuotaExhausted,
      );
      if (idx < maxAttempts - 1 && [401, 402, 403, 429].includes(response.status)) {
        console.warn(`[image-provider] openrouter key #${idx + 1} returned ${response.status}; rotating to next key`);
        continue;
      }
      throw lastErr;
    }

    const data = await response.json();
    const encoded = parseProviderImageResponse('openrouter', data);
    if (!encoded) {
      throw new UnsupportedImagePayloadError('The provider did not return a supported image');
    }

    await recordProviderKeyUsage(cred.keyRowId);

    return {
      bytes: Buffer.from(encoded, 'base64'),
      model: configuredModel,
      cost: typeof data.usage?.cost === 'number' ? data.usage.cost : 0,
    };
  }

  throw lastErr || new ProviderRequestError('openrouter image generation failed (429)', 429, true);
}

async function callGeminiOrOpenRouterImage(params: {
  provider: 'gemini' | 'openrouter';
  promptText: string;
  referenceImages: Array<{ mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; base64: string }>;
  signal: AbortSignal;
}): Promise<GeneratedImageResult> {
  if (params.provider === 'openrouter' && params.referenceImages.length === 0) {
    return callOpenRouterImage({
      promptText: params.promptText,
      signal: params.signal,
    });
  }
  const cred = await resolveProviderCredential(params.provider);
  if (!cred) {
    throw new Error(`Configure an active ${params.provider} key in Superadmin`);
  }

  const explicitEnvModel =
    params.provider === 'gemini'
      ? process.env.BGOS_GEMINI_IMAGE_MODEL
      : process.env.BGOS_OPENROUTER_IMAGE_MODEL;
  const primaryModel =
    cred.modelOverride ||
    explicitEnvModel ||
    (params.provider === 'gemini'
      ? 'gemini-2.5-flash-image'
      : 'google/gemini-2.5-flash-image');

  const candidateModels =
    params.provider === 'gemini' &&
    !cred.modelOverride &&
    !explicitEnvModel
      ? ['gemini-2.5-flash-image', 'gemini-3.1-flash-image', 'imagen-3.0-generate-002']
      : [primaryModel];

  let lastError: unknown = null;
  for (let idx = 0; idx < candidateModels.length; idx += 1) {
    const model = candidateModels[idx];
    const hasFallbackModel = idx < candidateModels.length - 1;

    const isImagen = params.provider === 'gemini' && model.startsWith('imagen-');
    const requestUrl = isImagen
      ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:predict`
      : params.provider === 'gemini'
        ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
        : 'https://openrouter.ai/api/v1/chat/completions';

    const requestBody = isImagen
      ? {
          instances: [{ prompt: params.promptText }],
          parameters: {
            sampleCount: 1,
            outputMimeType: 'image/jpeg',
          },
        }
      : params.provider === 'gemini'
        ? {
            contents: [
              {
                parts: [
                  ...params.referenceImages.map((ref) => ({
                    inlineData: { mimeType: ref.mimeType, data: ref.base64 },
                  })),
                  { text: params.promptText },
                ],
              },
            ],
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
          }
        : {
            model,
            messages: [
              {
                role: 'user',
                content:
                  params.referenceImages.length > 0
                    ? [
                        { type: 'text', text: params.promptText },
                        ...params.referenceImages.map((ref) => ({
                          type: 'image_url',
                          image_url: { url: `data:${ref.mimeType};base64,${ref.base64}` },
                        })),
                      ]
                    : params.promptText,
              },
            ],
            modalities: ['image', 'text'],
          };

    let response: Response;
    try {
      response = await fetch(
        requestUrl,
        {
          method: 'POST',
          signal: combineSignals(params.signal, 10_000),
          headers: {
            'Content-Type': 'application/json',
            ...(params.provider === 'gemini'
              ? { 'x-goog-api-key': cred.secret }
              : { Authorization: `Bearer ${cred.secret}` }),
          },
          body: JSON.stringify(requestBody),
        },
      );
    } catch (err) {
      if (!params.signal.aborted && err instanceof Error && /timeout|aborted/i.test(err.name + ' ' + err.message)) {
        lastError = new ProviderRequestError(`${params.provider} image generation failed (504)`, 504);
      } else {
        lastError = err;
      }
      if (!hasFallbackModel) throw lastError;
      continue;
    }

    if (!response.ok) {
      const envSecret = envSecretForProvider(params.provider);
      if (cred.keyRowId && envSecret && envSecret !== cred.secret && (response.status === 429 || response.status === 401 || response.status === 403)) {
        console.warn(`[image-provider] DB key for ${params.provider} returned ${response.status}, retrying with environment secret`);
        try {
          const retryRes = await fetch(
            requestUrl,
            {
              method: 'POST',
              signal: combineSignals(params.signal, 10_000),
              headers: {
                'Content-Type': 'application/json',
                ...(params.provider === 'gemini'
                  ? { 'x-goog-api-key': envSecret }
                  : { Authorization: `Bearer ${envSecret}` }),
              },
              body: JSON.stringify(requestBody),
            },
          );
          if (retryRes.ok) {
            response = retryRes;
          }
        } catch {}
      }
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const accountQuotaExhausted =
        response.status === 401 ||
        response.status === 402 ||
        response.status === 403 ||
        (response.status === 429 && /quota|exceeded|RESOURCE_EXHAUSTED|exhausted|credit|balance|limit/i.test(errText));
      const modelError = new ProviderRequestError(
        `${params.provider} image generation failed (${response.status})`,
        response.status,
        accountQuotaExhausted,
      );
      if (hasFallbackModel && (response.status === 404 || response.status === 400)) {
        console.warn(`[image-provider] Gemini model ${model} returned ${response.status}, falling back to ${candidateModels[idx + 1]}`);
        lastError = modelError;
        continue;
      }
      throw modelError;
    }

    const data = await response.json();
    const encoded = parseProviderImageResponse(params.provider, data);
    if (!encoded) {
      throw new UnsupportedImagePayloadError('The provider did not return a supported image');
    }

    await recordProviderKeyUsage(cred.keyRowId);

    return {
      bytes: Buffer.from(encoded, 'base64'),
      model,
      cost: typeof data.usage?.cost === 'number' ? data.usage.cost : null,
    };
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`${params.provider} image generation failed`);
}

async function callSiliconFlowImage(params: {
  promptText: string;
  dims: ImageDimensions;
  signal: AbortSignal;
}): Promise<{ bytes: Buffer; model: string; cost: number | null }> {
  const cred = await resolveProviderCredential('siliconflow');
  if (!cred) {
    throw new Error('Configure an active siliconflow key in Superadmin or SILICONFLOW_API_KEY in .env');
  }

  const baseUrl = (
    cred.baseUrl ||
    process.env.BGOS_SILICONFLOW_BASE_URL ||
    'https://api.siliconflow.com/v1'
  )
    .trim()
    .replace(/\/+$/, '');
  await assertSafeRemoteUrl(baseUrl);

  const model =
    cred.modelOverride ||
    process.env.BGOS_SILICONFLOW_IMAGE_MODEL?.trim() ||
    'Tongyi-MAI/Z-Image-Turbo';

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/images/generations`, {
      method: 'POST',
      signal: combineSignals(params.signal, 20_000),
      headers: {
        Authorization: `Bearer ${cred.secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        prompt: params.promptText,
        image_size: params.dims.siliconflowSize,
        seed: Math.floor(Math.random() * 2_147_483_647),
      }),
    });
  } catch (err) {
    if (!params.signal.aborted && err instanceof Error && /timeout|aborted/i.test(err.name + ' ' + err.message)) {
      throw new ProviderRequestError('siliconflow image generation failed (504)', 504);
    }
    throw err;
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const accountQuotaExhausted =
      response.status === 401 ||
      response.status === 402 ||
      response.status === 403 ||
      (response.status === 429 && /quota|exceeded|insufficient|balance|credit|limit/i.test(errText));
    throw new ProviderRequestError(
      `siliconflow image generation failed (${response.status})`,
      response.status,
      accountQuotaExhausted,
    );
  }

  const data = await response.json();
  let bytes: Buffer | null = null;
  const b64 = data?.images?.[0]?.b64_json || data?.data?.[0]?.b64_json;
  if (typeof b64 === 'string' && b64.length > 0 && b64.length <= 15_000_000) {
    bytes = Buffer.from(b64, 'base64');
  } else {
    const imageUrl = data?.images?.[0]?.url || data?.data?.[0]?.url;
    if (typeof imageUrl === 'string' && imageUrl.trim()) {
      const dataUriMatch = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(
        imageUrl.trim(),
      );
      if (dataUriMatch) {
        bytes = Buffer.from(dataUriMatch[2], 'base64');
      } else {
        const safeImgUrl = await assertSafeRemoteUrl(imageUrl.trim());
        const imgRes = await fetch(safeImgUrl.toString(), {
          signal: combineSignals(params.signal, 12_000),
          redirect: 'follow',
        });
        if (!imgRes.ok) {
          throw new Error(`SiliconFlow image download failed (${imgRes.status})`);
        }
        if (imgRes.url) {
          await assertSafeRemoteUrl(imgRes.url);
        }
        const cl = Number(imgRes.headers.get('content-length') || 0);
        if (cl > 11_000_000) {
          throw new Error('SiliconFlow returned an oversized image');
        }
        const downloaded = Buffer.from(await imgRes.arrayBuffer());
        const mime = detectImageMime(
          imgRes.headers.get('content-type'),
          imgRes.url || imageUrl,
          downloaded,
        );
        if (!mime) {
          throw new Error('SiliconFlow returned an unsupported image content type');
        }
        bytes = downloaded;
      }
    }
  }

  if (!bytes || bytes.length === 0 || bytes.length > 11_000_000) {
    throw new Error('SiliconFlow did not return a supported image');
  }

  await recordProviderKeyUsage(cred.keyRowId);

  return {
    bytes,
    model,
    cost: null,
  };
}

async function callNvidiaImage(params: {
  promptText: string;
  dims: ImageDimensions;
  signal: AbortSignal;
}): Promise<{ bytes: Buffer; model: string; cost: number | null }> {
  const cred = await resolveProviderCredential('nvidia');
  if (!cred) {
    throw new Error('Configure an active nvidia key in Superadmin or NVIDIA_API_KEY in .env');
  }

  const baseUrl = (
    cred.baseUrl ||
    process.env.BGOS_NVIDIA_IMAGE_BASE_URL ||
    'https://ai.api.nvidia.com/v1/genai'
  )
    .trim()
    .replace(/\/+$/, '');
  await assertSafeRemoteUrl(baseUrl);

  const configuredModel =
    cred.modelOverride ||
    process.env.BGOS_NVIDIA_IMAGE_MODEL?.trim() ||
    'black-forest-labs/flux.1-schnell';

  const invokeNvidiaModel = async (targetModel: string): Promise<Response> => {
    const modelPath = targetModel
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/');

    const isSchnell = /schnell/i.test(targetModel);
    const requestBody = isSchnell
      ? {
          prompt: params.promptText,
          width: params.dims.nvidiaWidth,
          height: params.dims.nvidiaHeight,
          steps: 4,
        }
      : {
          prompt: params.promptText,
          width: params.dims.nvidiaWidth,
          height: params.dims.nvidiaHeight,
          steps: 25,
          cfg_scale: 3.5,
          mode: 'base',
        };

    return fetch(`${baseUrl}/${modelPath}`, {
      method: 'POST',
      signal: combineSignals(params.signal, isSchnell ? 18_000 : 8_000),
      headers: {
        Authorization: `Bearer ${cred.secret}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });
  };

  let model = configuredModel;
  let response: Response;
  try {
    response = await invokeNvidiaModel(model);
  } catch (err) {
    if (!params.signal.aborted && !/schnell/i.test(model)) {
      model = 'black-forest-labs/flux.1-schnell';
      try {
        response = await invokeNvidiaModel(model);
      } catch (retryErr) {
        if (!params.signal.aborted && retryErr instanceof Error && /timeout|aborted/i.test(retryErr.name + ' ' + retryErr.message)) {
          throw new ProviderRequestError('nvidia image generation failed (504)', 504);
        }
        throw retryErr;
      }
    } else {
      if (!params.signal.aborted && err instanceof Error && /timeout|aborted/i.test(err.name + ' ' + err.message)) {
        throw new ProviderRequestError('nvidia image generation failed (504)', 504);
      }
      throw err;
    }
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const accountQuotaExhausted =
      response.status === 401 ||
      response.status === 402 ||
      response.status === 403 ||
      (response.status === 429 && /quota|exceeded|credit|balance|limit/i.test(errText));
    throw new ProviderRequestError(
      `nvidia image generation failed (${response.status})`,
      response.status,
      accountQuotaExhausted,
    );
  }

  const data = await response.json();
  const encoded =
    data?.artifacts?.[0]?.base64 ||
    data?.data?.[0]?.b64_json ||
    (typeof data?.image === 'string' ? data.image : null);

  if (typeof encoded !== 'string' || encoded.length === 0 || encoded.length > 15_000_000) {
    throw new Error('NVIDIA did not return a supported image');
  }

  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length === 0 || bytes.length > 11_000_000) {
    throw new Error('NVIDIA returned an invalid image size');
  }

  await recordProviderKeyUsage(cred.keyRowId);

  return {
    bytes,
    model,
    cost: null,
  };
}

async function callKieImage(params: {
  promptText: string;
  dims: ImageDimensions;
  signal: AbortSignal;
  aspectRatio?: string;
}): Promise<{ bytes: Buffer; model: string; cost: number | null }> {
  const cred = await resolveProviderCredential('kie');
  if (!cred) {
    throw new Error('Configure an active kie key in Superadmin or KIE_API_KEY in .env');
  }

  const baseUrl = (cred.baseUrl || process.env.BGOS_KIE_BASE_URL || 'https://api.kie.ai').trim().replace(/\/+$/, '');
  await assertSafeRemoteUrl(baseUrl);

  const model = cred.modelOverride || process.env.BGOS_KIE_IMAGE_MODEL?.trim() || 'z-image';

  // Map aspect ratio for KIE models
  let mappedAspect = '1:1';
  if (params.aspectRatio === '9:16') mappedAspect = '9:16';
  else if (params.aspectRatio === '16:9') mappedAspect = '16:9';
  else if (params.aspectRatio === '4:5') mappedAspect = '3:4';
  else if (params.dims.width > params.dims.height) mappedAspect = '16:9';
  else if (params.dims.height > params.dims.width) mappedAspect = '9:16';

  // 1. Submit task
  let createRes: Response;
  try {
    createRes = await fetch(`${baseUrl}/api/v1/jobs/createTask`, {
      method: 'POST',
      signal: combineSignals(params.signal, 15_000),
      headers: {
        Authorization: `Bearer ${cred.secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        input: {
          prompt: params.promptText,
          aspect_ratio: mappedAspect,
        },
      }),
    });
  } catch (err) {
    if (!params.signal.aborted && err instanceof Error && /timeout|aborted/i.test(err.name + ' ' + err.message)) {
      throw new ProviderRequestError('kie task submission timed out (504)', 504);
    }
    throw err;
  }

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    const accountQuotaExhausted =
      createRes.status === 401 ||
      createRes.status === 402 ||
      (createRes.status === 429 && /quota|exceeded|credit|balance/i.test(errText));
    throw new ProviderRequestError(
      `kie task submission failed (${createRes.status})`,
      createRes.status,
      accountQuotaExhausted,
    );
  }

  const createData = await createRes.json();
  if (createData.code !== 200 || !createData.data?.taskId) {
    const isQuota = createData.code === 402;
    throw new ProviderRequestError(
      `kie error (${createData.code}): ${createData.msg || 'Failed to create task'}`,
      createData.code || 500,
      isQuota,
    );
  }

  const taskId = createData.data.taskId;

  // 2. Poll for task completion
  const startTime = Date.now();
  let imageUrl: string | null = null;
  let creditsConsumed: number | null = null;

  while (Date.now() - startTime < 25_000) {
    if (params.signal.aborted) throw new Error('kie image generation aborted');
    await new Promise((resolve) => setTimeout(resolve, 2000));

    try {
      const pollRes = await fetch(`${baseUrl}/api/v1/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`, {
        method: 'GET',
        signal: combineSignals(params.signal, 10_000),
        headers: {
          Authorization: `Bearer ${cred.secret}`,
        },
      });

      if (!pollRes.ok) continue;
      const pollData = await pollRes.json();
      const taskRecord = pollData?.data;

      if (taskRecord?.state === 'success') {
        const urls =
          taskRecord.response?.resultUrls ||
          (taskRecord.resultJson ? JSON.parse(taskRecord.resultJson)?.resultUrls : null);
        if (Array.isArray(urls) && urls[0]) {
          imageUrl = urls[0];
          creditsConsumed = typeof taskRecord.creditsConsumed === 'number' ? taskRecord.creditsConsumed : null;
          break;
        }
      } else if (taskRecord?.state === 'fail') {
        throw new ProviderRequestError(
          `kie task failed: ${taskRecord.failMsg || taskRecord.failCode || 'unknown error'}`,
          500,
        );
      }
    } catch (pollErr) {
      if (pollErr instanceof ProviderRequestError) throw pollErr;
      // non-fatal polling network blip; continue loop
    }
  }

  if (!imageUrl) {
    throw new ProviderRequestError('kie task timed out waiting for generation result', 504);
  }

  // 3. Download image
  const safeImgUrl = await assertSafeRemoteUrl(imageUrl);
  const imgRes = await fetch(safeImgUrl.toString(), {
    signal: combineSignals(params.signal, 15_000),
    redirect: 'follow',
  });

  if (!imgRes.ok) {
    throw new Error(`kie image download failed (${imgRes.status})`);
  }

  const bytes = Buffer.from(await imgRes.arrayBuffer());
  if (bytes.length === 0 || bytes.length > 15_000_000) {
    throw new Error('kie returned an invalid image size');
  }

  await recordProviderKeyUsage(cred.keyRowId);

  return {
    bytes,
    model: `kie/${model}`,
    cost: creditsConsumed,
  };
}

const IMAGE_FALLBACK_ORDER: Record<ImageProvider, ImageProvider[]> = {
  nvidia: ['cloudflare', 'openrouter', 'kie', 'siliconflow', 'gemini'],
  cloudflare: ['nvidia', 'openrouter', 'kie', 'siliconflow', 'gemini'],
  openrouter: ['nvidia', 'cloudflare', 'kie', 'siliconflow', 'gemini'],
  gemini: ['nvidia', 'cloudflare', 'openrouter', 'kie', 'siliconflow'],
  kie: ['nvidia', 'cloudflare', 'openrouter', 'siliconflow', 'gemini'],
  siliconflow: ['nvidia', 'cloudflare', 'openrouter', 'kie', 'gemini'],
};

async function callSingleTextImageProvider(params: {
  provider: ImageProvider;
  promptText: string;
  dims: ImageDimensions;
  signal: AbortSignal;
  aspectRatio?: string;
}): Promise<{ bytes: Buffer; model: string; cost: number | null }> {
  if (params.provider === 'cloudflare') {
    return callCloudflareImage(params.promptText, params.signal, params.dims);
  }
  if (params.provider === 'openrouter') {
    return callOpenRouterImage({
      promptText: params.promptText,
      dims: params.dims,
      signal: params.signal,
    });
  }
  if (params.provider === 'siliconflow') {
    return callSiliconFlowImage(params);
  }
  if (params.provider === 'nvidia') {
    return callNvidiaImage(params);
  }
  if (params.provider === 'kie') {
    return callKieImage(params);
  }
  return callGeminiOrOpenRouterImage({
    provider: params.provider,
    promptText: params.promptText,
    referenceImages: [],
    signal: params.signal,
  });
}

export async function generateDesignImage(
  prompt: string,
  provider: ImageProvider,
  signal: AbortSignal,
  isPoster?: boolean,
  context?: BusinessVisualContext,
  options?: GenerateDesignImageOptions
): Promise<GeneratedImageResult> {
  const isPosterMode = isPoster || prompt.startsWith('[POSTER]');
  const isAlreadyArtDirected = prompt.length > 70 && (
    prompt.includes('NO TEXT') ||
    prompt.includes('commercial photography') ||
    prompt.includes('photorealistic')
  );
  const text = isAlreadyArtDirected
    ? prompt
    : await synthesizeDynamicVisualPrompt(prompt, isPosterMode, context, signal);
  const referenceUrls = options?.referenceImageUrls || context?.referenceImageUrls || [];
  const aspectRatio = options?.aspectRatio || context?.aspectRatio;
  const aspectHint = aspectRatio ? ` Frame for ${aspectRatio} aspect ratio.` : '';
  const dims = resolveDimensionsForAspectRatio(aspectRatio, isPosterMode);
  const promptWithAspect = `${text}${aspectHint}`;

  const loadedRefs =
    referenceUrls.length > 0 ? await fetchReferenceImages(referenceUrls, signal) : [];

  if (loadedRefs.length > 0) {
    const multimodalPrompt =
      `Using the attached real business reference photo(s), preserve the actual property, architecture, product appearance, and authentic character from the reference image(s), while composing this scene: ${promptWithAspect}`.trim();

    const multimodalOrder: Array<'gemini' | 'openrouter'> =
      provider === 'openrouter' ? ['openrouter', 'gemini'] : ['gemini', 'openrouter'];

    let lastMultimodalError: unknown = null;
    for (const mmProvider of multimodalOrder) {
      if (signal.aborted) break;
      if (getActiveProviderCooldown(mmProvider)) continue;
      try {
        const res = await callGeminiOrOpenRouterImage({
          provider: mmProvider,
          promptText: multimodalPrompt,
          referenceImages: loadedRefs,
          signal,
        });
        return {
          ...res,
          sourceType: 'ai_reference',
        };
      } catch (err) {
        recordProviderFailureCooldown(mmProvider, err);
        lastMultimodalError = err;
      }
    }

    // Fallback to text-to-image providers with descriptive prompt when Gemini & OpenRouter are unavailable
    const refFallbackReason =
      lastMultimodalError instanceof Error
        ? `Reference-aware multimodal generation was unavailable (${lastMultimodalError.message}); generated from visual prompt instead.`
        : 'Reference-aware multimodal generation was unavailable; generated from visual prompt instead.';
    for (const textFallback of ['cloudflare', 'nvidia', 'kie', 'siliconflow'] as const) {
      if (signal.aborted) break;
      if (getActiveProviderCooldown(textFallback)) continue;
      try {
        const res = await callSingleTextImageProvider({
          provider: textFallback,
          promptText: promptWithAspect,
          dims,
          signal,
          aspectRatio,
        });
        return {
          ...res,
          sourceType: 'ai_text',
          fallbackReason: refFallbackReason,
        };
      } catch (err) {
        recordProviderFailureCooldown(textFallback, err);
      }
    }

    if (lastMultimodalError instanceof Error) {
      throw lastMultimodalError;
    }
    throw new Error('Multimodal image generation failed across configured providers (or cooldown)');
  }

  let primaryErr: unknown = null;
  const cooldownReason = getActiveProviderCooldown(provider);
  if (cooldownReason) {
    primaryErr = new ProviderRequestError(`${provider} skipped during quota cooldown: ${cooldownReason}`, 429, true);
  } else {
    try {
      const res = await callSingleTextImageProvider({
        provider,
        promptText: promptWithAspect,
        dims,
        signal,
        aspectRatio,
      });
      return {
        ...res,
        sourceType: 'ai_text',
      };
    } catch (err) {
      recordProviderFailureCooldown(provider, err);
      primaryErr = err;
    }
  }

  if (primaryErr instanceof UnsupportedImagePayloadError || signal.aborted) {
    throw primaryErr;
  }

  const fallbackErrors: string[] = [];
  for (const fallbackProvider of IMAGE_FALLBACK_ORDER[provider] || []) {
    if (signal.aborted) break;
    if (getActiveProviderCooldown(fallbackProvider)) continue;
    try {
      const res = await callSingleTextImageProvider({
        provider: fallbackProvider,
        promptText: promptWithAspect,
        dims,
        signal,
        aspectRatio,
      });
      return {
        ...res,
        sourceType: 'ai_text',
        fallbackReason:
          primaryErr instanceof Error
            ? `Primary provider ${provider} unavailable (${primaryErr.message}); generated via ${fallbackProvider}.`
            : undefined,
      };
    } catch (fallbackErr) {
      recordProviderFailureCooldown(fallbackProvider, fallbackErr);
      fallbackErrors.push(
        `${fallbackProvider}: ${fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)}`,
      );
    }
  }

  if (primaryErr instanceof Error && fallbackErrors.length > 0) {
    throw new Error(`${primaryErr.message} | fallbacks -> ${fallbackErrors.join('; ')}`);
  }
  throw primaryErr;
}

export async function resolveCuratedImageFallback(
  prompt: string,
  context?: BusinessVisualContext
): Promise<GeneratedImageResult> {
  const cleanPrompt = prompt.replace(/^\[POSTER\]\s*/i, '').trim();
  const pLower = cleanPrompt.toLowerCase();
  const category = (context?.category || '').toLowerCase();
  const offerings = [
    ...(context?.products || []),
    ...(context?.services || []),
  ].join(' ').toLowerCase();

  const isDiwali = hasWord(pLower, ['diwali', 'deepavali', 'diya', 'diyas', 'rangoli', 'festival of lights', 'pataka', 'mithai']);
  const isEid = hasWord(pLower, ['eid', 'ramadan', 'crescent', 'iftar', 'eid mubarak']);
  const isChristmas = hasWord(pLower, ['christmas', 'xmas', 'holiday sale', 'santa', 'winter carnival', 'new year', 'year end']);
  const isFood = hasWord(category + ' ' + offerings + ' ' + pLower, ['food', 'restaurant', 'cafe', 'bakery', 'sweet', 'mithai', 'dining', 'culinary', 'coffee', 'cake']);
  const isJewellery = hasWord(category + ' ' + offerings + ' ' + pLower, ['jewellery', 'jewelry', 'gold', 'diamond', 'silver', 'ornament']);
  const isTech = hasWord(category + ' ' + offerings + ' ' + pLower, ['software', 'tech', 'saas', 'app', 'digital', 'cloud', 'developer', 'it ']);
  const isPaint = hasWord(category + ' ' + offerings + ' ' + pLower, ['paint', 'color', 'coating', 'wall finish', 'primer', 'decor']);
  const isHardware = hasWord(category + ' ' + offerings + ' ' + pLower, ['hardware', 'tool', 'tools', 'fastener', 'pipe', 'plumb']);
  const isPool = hasWord(category + ' ' + offerings + ' ' + pLower, ['pool', 'swimming', 'resort', 'farmhouse', 'villa', 'lawn']);

  const pickOne = (arr: string[]) => (arr.length > 0 ? arr[Math.floor(Math.random() * arr.length)] : '');

  let stockUrl = '';
  if (isDiwali) {
    stockUrl = pickOne(getFestivalVisualPool('diwali'));
  } else if (isEid) {
    stockUrl = pickOne(getFestivalVisualPool('eid'));
  } else if (isChristmas) {
    stockUrl = pickOne(getFestivalVisualPool('christmas'));
  }

  if (!stockUrl) {
    const dynamicFallbackPool = getCategoryVisualPool(`${category} ${offerings} ${pLower}`);
    stockUrl = pickOne(dynamicFallbackPool);
  }

  let fallbackFetchErr: unknown = null;
  try {
    if (stockUrl && stockUrl.startsWith('/')) {
      const { readFile } = await import('fs/promises');
      const pathMod = await import('path');
      const localPath = pathMod.join(process.cwd(), 'public', stockUrl.replace(/^\/+/, ''));
      const bytes = await readFile(localPath);
      if (bytes.length > 0) {
        return {
          bytes,
          model: 'curated-occasion-stock',
          cost: 0,
          sourceType: 'stock_fallback',
          fallbackReason:
            'AI image providers were temporarily at capacity; selected a curated royalty-free business photo fallback.',
        };
      }
    } else if (stockUrl) {
      const res = await fetch(stockUrl, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const arrayBuf = await res.arrayBuffer();
        const bytes = Buffer.from(arrayBuf);
        if (bytes.length > 0) {
          return {
            bytes,
            model: 'curated-occasion-stock',
            cost: 0,
            sourceType: 'stock_fallback',
            fallbackReason:
              'AI image providers were temporarily at capacity; selected a curated royalty-free business photo fallback.',
          };
        }
      } else {
        fallbackFetchErr = new Error(`Stock fallback returned HTTP ${res.status}`);
      }
    }
  } catch (err) {
    fallbackFetchErr = err;
    console.warn('[resolveCuratedImageFallback] fetch failed:', err);
  }

  throw new Error(
    fallbackFetchErr instanceof Error
      ? `AI image providers are temporarily busy and stock photo fallback failed (${fallbackFetchErr.message}). Please retry.`
      : 'AI image providers are temporarily busy and stock photo fallback failed. Please retry.',
  );
}
