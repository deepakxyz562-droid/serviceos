/**
 * AI client — multi-provider fallback chain with DB-stored encrypted keys.
 *
 * Providers are tried in order: OpenRouter → OpenAI → Anthropic → Gemini.
 * Within each provider, keys are rotated (429/401/403 → next key). Across
 * providers, switching happens on 5xx / network errors (or 529 for Anthropic).
 *
 * DB-stored keys (AiProviderKey table) are AES-256-GCM encrypted at rest
 * (see src/lib/ai-key-crypto.ts). If the DB has zero active keys for a
 * provider, the corresponding env var is used as a back-compat fallback.
 *
 * Resilience strategy:
 *   - Try multiple models per provider (preferred model first, then defaults).
 *   - 60s timeout per attempt.
 *   - All DB writes (lastUsedAt / requestCount / lastError) are fire-and-forget
 *     — they never block the response or crash the AI call.
 *   - DB read errors fall back to env vars only.
 *
 * Back-compat: `callOpenRouter()` and `generateHubContent()` keep their
 * original signatures so the existing consumer routes work unchanged.
 *
 * Used by:
 *   - src/lib/seed-public-business.ts (auto-seed per-tenant AI content)
 *   - src/app/api/ai/generate-hub-content/route.ts (manual "Regenerate" button)
 *   - 6 AI consumer routes (template-assist, chat-suggested-reply,
 *     sms-suggested-reply, compose-message, form-generator, generate-hub-content)
 */

import { db } from '@/lib/db'
import { decryptKey } from '@/lib/ai-key-crypto'
import { trackAiUsage } from '@/lib/ai-usage-tracker'

// ─── Shared types ───────────────────────────────────────────────────────────

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface HubContentInput {
  businessName: string
  industry: string
  city?: string | null
  state?: string | null
  phone?: string | null
  /** Service names the tenant offers (drives service-specific copy). */
  services: string[]
}

export interface HubContentFaq {
  question: string
  answer: string
}

export interface HubContentService {
  name: string
  description: string
  longDescription: string
}

export interface HubContent {
  tagline: string
  description: string
  faqs: HubContentFaq[]
  services: HubContentService[]
}

// ─── Provider config ────────────────────────────────────────────────────────

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions'
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages'
const GEMINI_BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta/models'
const NVIDIA_URL = 'https://integrate.api.nvidia.com/v1/chat/completions'
const CLOUDFLARE_AI_BASE = 'https://api.cloudflare.com/client/v4/accounts'

/**
 * Free-tier OpenRouter models to try in order.
 */
const OPENROUTER_MODELS = [
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
]

/** Per-attempt timeout (15s) for fast failover before hitting reverse proxy limits. */
const REQUEST_TIMEOUT_MS = 15_000

/** Total end-to-end callAI waterfall budget (45s). */
const DEFAULT_CALL_AI_BUDGET_MS = 45_000

/** Provider order — Fast Gemini is tried first when configured, followed by
 *  Cloudflare Workers AI, NVIDIA, OpenRouter, OpenAI, and Anthropic. */
const PROVIDER_ORDER = ['gemini', 'cloudflare', 'nvidia', 'openrouter', 'openai', 'anthropic'] as const
type ProviderName = (typeof PROVIDER_ORDER)[number]

function isProviderName(s: string): s is ProviderName {
  return (
    s === 'nvidia' ||
    s === 'cloudflare' ||
    s === 'openrouter' ||
    s === 'openai' ||
    s === 'anthropic' ||
    s === 'gemini'
  )
}

const DEFAULT_MODELS: Record<ProviderName, string[]> = {
  cloudflare: [
    '@cf/meta/llama-3.1-8b-instruct-fast',
    '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  ],
  nvidia: [
    'nvidia/nemotron-3.5-bolt-e4b',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  ],
  openrouter: OPENROUTER_MODELS,
  openai: ['gpt-4o-mini'],
  anthropic: ['claude-3-5-haiku-20241022'],
  gemini: [
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-1.5-flash',
    'gemini-3.1-flash-lite',
  ],
}

const textProviderCooldowns = new Map<string, number>();
const textKeyCooldowns = new Map<string, number>();
const TEXT_COOLDOWN_MS = 180_000;

function isTextKeyInCooldown(key: { id: string; plaintext: string }): boolean {
  if (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test') return false;
  const until = textKeyCooldowns.get(key.id) ?? textKeyCooldowns.get(key.plaintext);
  if (!until) return false;
  if (Date.now() >= until) {
    textKeyCooldowns.delete(key.id);
    textKeyCooldowns.delete(key.plaintext);
    return false;
  }
  return true;
}

function recordTextKeyCooldown(key: { id: string; plaintext: string }): void {
  if (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test') return;
  const until = Date.now() + TEXT_COOLDOWN_MS;
  textKeyCooldowns.set(key.id, until);
  textKeyCooldowns.set(key.plaintext, until);
}

function isTextProviderInCooldown(provider: ProviderName): boolean {
  if (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test') return false;
  const until = textProviderCooldowns.get(provider);
  if (!until) return false;
  if (Date.now() >= until) {
    textProviderCooldowns.delete(provider);
    return false;
  }
  return true;
}

function recordTextProviderCooldown(provider: ProviderName, status: number, errMsg: string): void {
  if (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test') return;
  if (
    status === 401 ||
    status === 402 ||
    status === 403 ||
    status === 404 ||
    (status === 0 && /eof|timeout|abort|network|fetch failed/i.test(errMsg)) ||
    (status === 429 && /quota|daily|limit|credit|exceeded|provider returned error/i.test(errMsg))
  ) {
    textProviderCooldowns.set(provider, Date.now() + TEXT_COOLDOWN_MS);
  }
}

const ENV_VAR_FOR_PROVIDER: Record<ProviderName, string> = {
  cloudflare: 'CLOUDFLARE_AUTH_KEY',
  nvidia: 'NVIDIA_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  gemini: 'GEMINI_API_KEY',
}

// ─── Key chain loader ───────────────────────────────────────────────────────

interface LoadedKey {
  /** DB row id (cuid) or `env:<provider>` for env-var fallback keys. */
  id: string
  provider: ProviderName
  plaintext: string
  priority: number
  /** 'db' = decrypted from AiProviderKey row, 'env' = from process.env,
   *  'sdk' = ZAI SDK auto-configured (no key needed, adapter uses SDK). */
  source: 'db' | 'env' | 'sdk'
}

type KeyChain = Record<ProviderName, LoadedKey[]>

let keyChainCache: { data: KeyChain; expiresAt: number } | null = null
const KEY_CHAIN_CACHE_MS = 60_000

/**
 * Load all active AI keys (decrypted) from the DB, grouped by provider.
 * Falls back to the env var for any provider with zero DB keys. Cached
 * in-memory for 60s to avoid hitting the DB on every AI call.
 *
 * DB read errors are caught + logged — the function still returns whatever
 * env-var fallback keys are available, so a DB outage never crashes the AI call.
 */
function collectEnvCloudflareKeys(): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const idx of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const suffix = idx === 1 ? '' : `_${idx}`
    const accountId = process.env[`CLOUDFLARE_ACCOUNT_ID${suffix}`]?.trim()
    const authKey = (
      process.env[`CLOUDFLARE_AUTH_KEY${suffix}`] || process.env[`CLOUDFLARE_API_TOKEN${suffix}`]
    )?.trim()
    const email = process.env[`CLOUDFLARE_AUTH_EMAIL${suffix}`]?.trim() || undefined
    if (!accountId || !authKey) continue
    const dedupeKey = `${accountId}:${authKey}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    out.push(JSON.stringify({ accountId, authKey, ...(email ? { email } : {}) }))
  }
  return out
}

function collectEnvKeysForProvider(provider: ProviderName): string[] {
  if (provider === 'cloudflare') {
    return collectEnvCloudflareKeys()
  }
  const baseEnv = ENV_VAR_FOR_PROVIDER[provider]
  const rawList: Array<string | undefined> = [
    process.env[`${baseEnv}S`],
    process.env[baseEnv],
  ]
  for (let i = 2; i <= 10; i++) {
    rawList.push(process.env[`${baseEnv}_${i}`])
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'string') continue
    for (const part of raw.split(/[\n,;]+/)) {
      const cleaned = part.trim()
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned)
        out.push(cleaned)
      }
    }
  }
  return out
}

function isDbKeyRecentlyExhausted(row: { lastError?: string | null; lastErrorAt?: Date | string | null }): boolean {
  if (!row?.lastError) return false
  const isQuota = /\b402\b|4006|neuron|allocation|prepayment credits|credits are depleted|insufficient.*balance|free-models-per-day|daily.*limit/i.test(
    row.lastError,
  )
  if (!isQuota) return false
  if (!row.lastErrorAt) return true
  const ts = Date.parse(String(row.lastErrorAt))
  if (!Number.isFinite(ts)) return true
  return Date.now() - ts < 6 * 60 * 60 * 1000
}

export async function loadAiKeyChain(): Promise<KeyChain> {
  if (keyChainCache && keyChainCache.expiresAt > Date.now()) {
    return keyChainCache.data
  }

  const chain: KeyChain = {
    cloudflare: [],
    nvidia: [],
    openrouter: [],
    openai: [],
    anthropic: [],
    gemini: [],
  }
  const exhaustedKeys: KeyChain = {
    cloudflare: [],
    nvidia: [],
    openrouter: [],
    openai: [],
    anthropic: [],
    gemini: [],
  }

  try {
    const rows = await db.aiProviderKey.findMany({
      where: { isActive: true },
      orderBy: [
        { provider: 'asc' },
        { priority: 'asc' },
        { createdAt: 'asc' },
      ],
    })

    for (const row of rows) {
      if (!isProviderName(row.provider)) continue
      let plaintext: string
      try {
        plaintext = decryptKey(row.encryptedKey)
      } catch (err) {
        // Decryption fails if ENCRYPTION_KEY rotated or row was tampered with.
        console.warn(
          `[ai-client] Failed to decrypt key ${row.id} (${row.provider}): ` +
            (err instanceof Error ? err.message : String(err)),
        )
        continue
      }
      const loaded: LoadedKey = {
        id: row.id,
        provider: row.provider,
        plaintext,
        priority: row.priority,
        source: 'db',
      }
      if (isDbKeyRecentlyExhausted(row)) {
        exhaustedKeys[row.provider].push(loaded)
      } else {
        chain[row.provider].push(loaded)
      }
    }
  } catch (err) {
    // DB unreachable / table missing / connection refused — fall back to env.
    console.warn(
      '[ai-client] DB load failed, using env-var fallback only: ' +
        (err instanceof Error ? err.message : String(err)),
    )
  }

  // Merge unique env keys per provider (supporting OPENROUTER_API_KEYS + OPENROUTER_API_KEY_2..10),
  // appending any recently quota-exhausted DB keys at the tail of the rotation pool.
  for (const provider of PROVIDER_ORDER) {
    const seenPlaintext = new Set(chain[provider].map((k) => k.plaintext))
    const envKeys = collectEnvKeysForProvider(provider)
    envKeys.forEach((envVal, idx) => {
      if (seenPlaintext.has(envVal)) return
      seenPlaintext.add(envVal)
      chain[provider].push({
        id: idx === 0 && chain[provider].length === 0 ? `env:${provider}` : `env:${provider}:${idx + 1}`,
        provider,
        plaintext: envVal,
        priority: 100 + idx,
        source: 'env',
      })
    })
    for (const ex of exhaustedKeys[provider]) {
      if (!seenPlaintext.has(ex.plaintext)) {
        seenPlaintext.add(ex.plaintext)
        chain[provider].push(ex)
      }
    }
  }


  keyChainCache = {
    data: chain,
    expiresAt: Date.now() + KEY_CHAIN_CACHE_MS,
  }
  return chain
}

/**
 * Invalidate the in-memory key-chain cache. Call this after a key is added,
 * rotated, or deactivated via the admin UI so the next call sees fresh state.
 */
export function invalidateAiKeyChainCache(): void {
  keyChainCache = null
  const hook = (globalThis as Record<string, unknown>).__bgosInvalidateImageProviderCache
  if (typeof hook === 'function') {
    try {
      (hook as () => void)()
    } catch {}
  }
}

// ─── Provider adapters ──────────────────────────────────────────────────────

interface ProviderRequestParams {
  apiKey: string
  model: string
  messages: ChatMessage[]
  temperature?: number
  maxTokens?: number
  json?: boolean
  responseSchema?: Record<string, unknown>
  signal: AbortSignal
}

type ProviderResult =
  | {
      ok: true
      content: string
      usage?: { promptTokens?: number; completionTokens?: number }
    }
  | {
      ok: false
      status: number
      error: string
      shouldRotateKey: boolean
      shouldSwitchProvider: boolean
    }

interface AiProviderAdapter {
  name: ProviderName
  /** Make a single chat-completion request. Never throws — errors are
   *  returned as `{ ok: false, ... }` with rotate/switch hints. */
  request(params: ProviderRequestParams): Promise<ProviderResult>
}

/**
 * Classify an HTTP error into a `ProviderResult` failure variant.
 *
 *   429 → rate-limited, try next key / next model.
 *   401/403 → bad key, try next key (same provider).
 *   404/400 → model not found / bad model ID, try NEXT MODEL (do not abandon provider).
 *   5xx / 529 (Anthropic overloaded) → provider down, switch provider.
 */
function classifyHttpError(
  provider: ProviderName,
  status: number,
  body: string,
): Extract<ProviderResult, { ok: false }> {
  const error = `${provider} HTTP ${status}: ${body.slice(0, 250)}`
  if (status === 401 || status === 402 || status === 403) {
    // 401/403 = bad key; 402 = insufficient credits/balance on this key — do not walk more models on it
    return {
      ok: false,
      status,
      error,
      shouldRotateKey: true,
      shouldSwitchProvider: false,
    }
  }
  if (status === 429) {
    const lowerBody = body.toLowerCase()
    const isAccountQuotaLimit =
      /free-models-per-day|rate limit exceeded|quota|credit|balance|daily|exceeded/i.test(lowerBody)
    // Account-wide quota/daily limits cannot be solved by trying another model on the same key:
    // rotate immediately to another key or fall through to the next healthy provider.
    const isModelSpecific =
      !isAccountQuotaLimit &&
      (provider === 'openrouter' ||
        provider === 'nvidia' ||
        lowerBody.includes('model') ||
        lowerBody.includes('upstream') ||
        lowerBody.includes('provider returned error'))
    return {
      ok: false,
      status,
      error,
      shouldRotateKey: !isModelSpecific,
      shouldSwitchProvider: false,
    }
  }
  if (status === 404 || status === 400) {
    // Model not found or bad model parameters — try next model with same key
    return {
      ok: false,
      status,
      error,
      shouldRotateKey: false,
      shouldSwitchProvider: false,
    }
  }
  if (status >= 500 || status === 529) {
    return {
      ok: false,
      status,
      error,
      shouldRotateKey: false,
      shouldSwitchProvider: true,
    }
  }
  return {
    ok: false,
    status,
    error,
    shouldRotateKey: false,
    shouldSwitchProvider: false,
  }
}

// ── OpenRouter adapter ──────────────────────────────────────────────────────

const openRouterAdapter: AiProviderAdapter = {
  name: 'openrouter',
  async request({
    apiKey,
    model,
    messages,
    temperature,
    maxTokens,
    json,
    responseSchema,
    signal,
  }): Promise<ProviderResult> {
    try {
      const isNvidia = model.toLowerCase().includes('nvidia');
      const res = await fetch(OPENROUTER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'X-Title': 'Fieseros AI',
          'HTTP-Referer': 'https://fieseros.app',
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: temperature ?? 0.7,
          max_tokens: maxTokens ?? 4096,
          ...(isNvidia ? { provider: { only: ['nvidia'], allow_fallbacks: false } } : {}),
          // Encourage JSON output — silently ignored by models that lack it.
          ...(json ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal,
      })

      const text = await res.text().catch(() => '')
      if (!res.ok) return classifyHttpError('openrouter', res.status, text)

      const data = JSON.parse(text) as {
        choices?: { message?: { content?: string }; finish_reason?: string }[]
        error?: { message?: string }
      }

      // OpenRouter sometimes returns 200 with an error body (upstream failure).
      if (data.error?.message) {
        return {
          ok: false,
          status: res.status,
          error: `OpenRouter: ${data.error.message}`,
          shouldRotateKey: false,
          shouldSwitchProvider: false,
        }
      }

      const msg = data.choices?.[0]?.message
      const content =
        msg?.content ||
        (msg as { reasoning_content?: string } | undefined)?.reasoning_content ||
        ''
      if (!content || content.trim().length < 1) {
        const fr = data.choices?.[0]?.finish_reason
        return {
          ok: false,
          status: res.status,
          error: `Empty content (finish_reason=${fr || 'unknown'})`,
          shouldRotateKey: false,
          shouldSwitchProvider: false,
        }
      }
      return { ok: true, content }
    } catch (err) {
      // Network error / abort → switch provider.
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        status: 0,
        error: msg,
        shouldRotateKey: false,
        shouldSwitchProvider: true,
      }
    }
  },
}

// ── OpenAI adapter ──────────────────────────────────────────────────────────

const openAiAdapter: AiProviderAdapter = {
  name: 'openai',
  async request({
    apiKey,
    model,
    messages,
    temperature,
    maxTokens,
    json,
    responseSchema,
    signal,
  }): Promise<ProviderResult> {
    try {
      const res = await fetch(OPENAI_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: temperature ?? 0.7,
          ...(maxTokens ? { max_tokens: maxTokens } : {}),
          ...(json ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal,
      })

      const text = await res.text().catch(() => '')
      if (!res.ok) return classifyHttpError('openai', res.status, text)

      const data = JSON.parse(text) as {
        choices?: { message?: { content?: string }; finish_reason?: string }[]
        error?: { message?: string }
      }

      if (data.error?.message) {
        return {
          ok: false,
          status: res.status,
          error: `OpenAI: ${data.error.message}`,
          shouldRotateKey: false,
          shouldSwitchProvider: true,
        }
      }

      const msg = data.choices?.[0]?.message
      const content =
        msg?.content ||
        (msg as { reasoning_content?: string } | undefined)?.reasoning_content ||
        ''
      if (!content || content.trim().length < 1) {
        const fr = data.choices?.[0]?.finish_reason
        return {
          ok: false,
          status: res.status,
          error: `Empty content (finish_reason=${fr || 'unknown'})`,
          shouldRotateKey: false,
          shouldSwitchProvider: true,
        }
      }
      return { ok: true, content }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        status: 0,
        error: msg,
        shouldRotateKey: false,
        shouldSwitchProvider: false,
      }
    }
  },
}

// ── Anthropic adapter ───────────────────────────────────────────────────────

const anthropicAdapter: AiProviderAdapter = {
  name: 'anthropic',
  async request({
    apiKey,
    model,
    messages,
    temperature,
    maxTokens,
    json,
    responseSchema,
    signal,
  }): Promise<ProviderResult> {
    // Anthropic separates the `system` message from the `messages` array.
    const systemMsgs = messages.filter((m) => m.role === 'system')
    const system = systemMsgs.map((m) => m.content).join('\n\n')
    const nonSystem = messages.filter((m) => m.role !== 'system')

    try {
      const res = await fetch(ANTHROPIC_URL, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model,
          // Anthropic requires `max_tokens`. Default to a generous budget.
          max_tokens: maxTokens ?? 4096,
          messages: nonSystem.map((m) => ({ role: m.role, content: m.content })),
          ...(system ? { system } : {}),
          ...(temperature !== undefined ? { temperature } : {}),
        }),
        signal,
      })

      const text = await res.text().catch(() => '')
      if (!res.ok) return classifyHttpError('anthropic', res.status, text)

      const data = JSON.parse(text) as {
        content?: { type: string; text?: string }[]
        error?: { message?: string }
      }

      if (data.error?.message) {
        return {
          ok: false,
          status: res.status,
          error: `Anthropic: ${data.error.message}`,
          shouldRotateKey: false,
          shouldSwitchProvider: true,
        }
      }

      // Anthropic returns content as an array of typed blocks. Concatenate
      // all `text` blocks (the response may be split across multiple).
      const content = (data.content || [])
        .filter((b) => b.type === 'text' && b.text)
        .map((b) => b.text!)
        .join('')

      if (!content || content.trim().length < 1) {
        return {
          ok: false,
          status: res.status,
          error: 'Empty content',
          shouldRotateKey: false,
          shouldSwitchProvider: true,
        }
      }
      return { ok: true, content }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        status: 0,
        error: msg,
        shouldRotateKey: false,
        shouldSwitchProvider: false,
      }
    }
  },
}

// ── Gemini adapter ──────────────────────────────────────────────────────────

const geminiAdapter: AiProviderAdapter = {
  name: 'gemini',
  async request({
    apiKey,
    model,
    messages,
    temperature,
    maxTokens,
    json,
    responseSchema,
    signal,
  }): Promise<ProviderResult> {
    // Gemini maps `system` → `systemInstruction`, and `assistant` → `model`.
    const systemMsgs = messages.filter((m) => m.role === 'system')
    const systemText = systemMsgs.map((m) => m.content).join('\n\n')
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }))

    const url = `${GEMINI_BASE_URL}/${model}:generateContent?key=${encodeURIComponent(apiKey)}`

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents,
          ...(systemText
            ? { systemInstruction: { parts: [{ text: systemText }] } }
            : {}),
          generationConfig: {
            temperature: temperature ?? 0.7,
            maxOutputTokens: maxTokens ?? 4096,
            ...(json ? { responseMimeType: 'application/json' } : {}),
            ...(json && responseSchema ? { responseSchema } : {}),
          },
        }),
        signal,
      })

      const text = await res.text().catch(() => '')
      if (!res.ok) return classifyHttpError('gemini', res.status, text)

      const data = JSON.parse(text) as {
        candidates?: {
          content?: { parts?: { text?: string }[] }
          finishReason?: string
        }[]
        error?: { message?: string }
        promptFeedback?: { blockReason?: string }
      }

      if (data.error?.message) {
        return {
          ok: false,
          status: res.status,
          error: `Gemini: ${data.error.message}`,
          shouldRotateKey: false,
          shouldSwitchProvider: true,
        }
      }

      // Concatenate all text parts of the first candidate.
      const content =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || '')
          .join('') || ''

      if (!content || content.trim().length < 1) {
        const blockReason = data.promptFeedback?.blockReason
        const fr = data.candidates?.[0]?.finishReason
        return {
          ok: false,
          status: res.status,
          error: `Empty content${
            blockReason ? ` (blocked: ${blockReason})` : fr ? ` (${fr})` : ''
          }`,
          shouldRotateKey: false,
          shouldSwitchProvider: true,
        }
      }
      return { ok: true, content }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        status: 0,
        error: msg,
        shouldRotateKey: false,
        shouldSwitchProvider: false,
      }
    }
  },
}

// ── NVIDIA adapter ──────────────────────────────────────────────────────────

const nvidiaAdapter: AiProviderAdapter = {
  name: 'nvidia',
  async request({
    apiKey,
    model,
    messages,
    temperature,
    maxTokens,
    json,
    responseSchema,
    signal,
  }): Promise<ProviderResult> {
    try {
      const res = await fetch(NVIDIA_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: temperature ?? 0.7,
          ...(maxTokens ? { max_tokens: maxTokens } : {}),
          ...(json ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal,
      })

      const text = await res.text().catch(() => '')
      if (!res.ok) return classifyHttpError('nvidia', res.status, text)

      const data = JSON.parse(text) as {
        choices?: { message?: { content?: string }; finish_reason?: string }[]
        error?: { message?: string }
      }

      if (data.error?.message) {
        return {
          ok: false,
          status: res.status,
          error: `NVIDIA: ${data.error.message}`,
          shouldRotateKey: false,
          shouldSwitchProvider: true,
        }
      }

      const msg = data.choices?.[0]?.message
      const content =
        msg?.content ||
        (msg as { reasoning_content?: string } | undefined)?.reasoning_content ||
        ''
      if (!content || content.trim().length < 1) {
        const fr = data.choices?.[0]?.finish_reason
        return {
          ok: false,
          status: res.status,
          error: `Empty content (finish_reason=${fr || 'unknown'})`,
          shouldRotateKey: false,
          shouldSwitchProvider: true,
        }
      }
      return { ok: true, content }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        status: 0,
        error: msg,
        shouldRotateKey: false,
        shouldSwitchProvider: false,
      }
    }
  },
}

// ── Cloudflare Workers AI adapter ───────────────────────────────────────────

function parseCloudflareTextConfig(plaintext: string): { accountId: string; authKey: string; email?: string } | null {
  try {
    const parsed = JSON.parse(plaintext) as Record<string, unknown>
    const accountId = typeof parsed.accountId === 'string' ? parsed.accountId.trim() : ''
    const authKey =
      typeof parsed.authKey === 'string'
        ? parsed.authKey.trim()
        : typeof parsed.apiToken === 'string'
          ? parsed.apiToken.trim()
          : ''
    const email = typeof parsed.email === 'string' ? parsed.email.trim() || undefined : undefined
    if (accountId && authKey) return { accountId, authKey, email }
  } catch {}
  return null
}

const cloudflareAdapter: AiProviderAdapter = {
  name: 'cloudflare',
  async request({
    apiKey,
    model,
    messages,
    temperature,
    maxTokens,
    json,
    signal,
  }): Promise<ProviderResult> {
    const cfg = parseCloudflareTextConfig(apiKey)
    if (!cfg) {
      return {
        ok: false,
        status: 400,
        error: 'cloudflare invalid credential JSON',
        shouldRotateKey: true,
        shouldSwitchProvider: false,
      }
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (cfg.email && cfg.authKey.startsWith('cfk_')) {
      headers['X-Auth-Key'] = cfg.authKey
      headers['X-Auth-Email'] = cfg.email
    } else {
      headers['Authorization'] = `Bearer ${cfg.authKey}`
    }

    try {
      const res = await fetch(
        `${CLOUDFLARE_AI_BASE}/${encodeURIComponent(cfg.accountId)}/ai/run/${model}`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            messages,
            temperature: temperature ?? 0.65,
            max_tokens: maxTokens ?? 1800,
            ...(json ? { response_format: { type: 'json_object' } } : {}),
          }),
          signal,
        },
      )
      const text = await res.text().catch(() => '')
      if (!res.ok) return classifyHttpError('cloudflare', res.status, text)

      const data = JSON.parse(text) as {
        success?: boolean
        result?: { response?: unknown }
        errors?: Array<{ message?: string }>
      }
      if (data.success === false) {
        return {
          ok: false,
          status: res.status || 500,
          error: `cloudflare: ${data.errors?.[0]?.message || 'request failed'}`,
          shouldRotateKey: false,
          shouldSwitchProvider: true,
        }
      }
      const rawResp = data.result?.response
      const content =
        typeof rawResp === 'string'
          ? rawResp
          : rawResp && typeof rawResp === 'object'
            ? JSON.stringify(rawResp)
            : ''
      if (!content || content.trim().length < 1) {
        return {
          ok: false,
          status: res.status,
          error: 'cloudflare returned empty content',
          shouldRotateKey: false,
          shouldSwitchProvider: false,
        }
      }
      return { ok: true, content }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        ok: false,
        status: 0,
        error: msg,
        shouldRotateKey: false,
        shouldSwitchProvider: /timeout|abort/i.test(msg),
      }
    }
  },
}

const ADAPTERS: Record<ProviderName, AiProviderAdapter> = {
  cloudflare: cloudflareAdapter,
  nvidia: nvidiaAdapter,
  openrouter: openRouterAdapter,
  openai: openAiAdapter,
  anthropic: anthropicAdapter,
  gemini: geminiAdapter,
}

// ─── DB update helpers (fire-and-forget) ────────────────────────────────────

/**
 * Record a successful use of a DB-stored key: bump requestCount, clear any
 * prior error, update lastUsedAt. Fire-and-forget — never awaited by the
 * caller, never crashes on DB error. No-op for env-var keys.
 */
function recordKeySuccess(key: LoadedKey): void {
  if (key.source !== 'db') return
  db.aiProviderKey
    .update({
      where: { id: key.id },
      data: {
        lastUsedAt: new Date(),
        lastErrorAt: null,
        lastError: null,
        requestCount: { increment: 1 },
      },
    })
    .catch((err: unknown) => {
      console.warn(
        `[ai-client] DB success-update failed for key ${key.id}: ` +
          (err instanceof Error ? err.message : String(err)),
      )
    })
}

/**
 * Record a failure on a DB-stored key: stamp lastErrorAt + lastError.
 * Fire-and-forget. No-op for env-var keys.
 */
function recordKeyError(key: LoadedKey, errorMsg: string): void {
  if (key.source !== 'db') return
  db.aiProviderKey
    .update({
      where: { id: key.id },
      data: {
        lastErrorAt: new Date(),
        lastError: errorMsg.slice(0, 500),
      },
    })
    .catch((err: unknown) => {
      console.warn(
        `[ai-client] DB error-update failed for key ${key.id}: ` +
          (err instanceof Error ? err.message : String(err)),
      )
    })
}

// ─── callAI (unified entry point) ───────────────────────────────────────────

export interface CallAIResult {
  content: string
  /** Provider that produced the content (e.g. 'openai'). */
  provider: string
  /** Model that produced the content (e.g. 'gpt-4o-mini'). */
  model: string
  /** DB row id of the key that succeeded (undefined for env-var keys). */
  keyId?: string
}

/**
 * Unified AI entry point — tries the configured providers in order, rotating
 * keys on 429/401/403 and switching providers on 5xx / network errors.
 *
 * Algorithm:
 *   1. Load the key chain (DB + env fallback).
 *   2. For each provider in [openrouter, openai, anthropic, gemini]:
 *      - If no keys for this provider, skip.
 *      - For each key (priority order):
 *        - For each model (preferred first, then provider defaults):
 *          - Make the request via the adapter.
 *          - Success → record + return.
 *          - shouldRotateKey → record + break to next key.
 *          - shouldSwitchProvider → record + break to next provider.
 *          - Other failure → record + try next model.
 *   3. If all providers exhausted → throw Error('All AI providers exhausted').
 *
 * `preferredModel` (if set) is prepended to each provider's default model list
 * (deduped). This means a caller passing `gpt-4o-mini` will try it first on
 * every provider — OpenRouter/OpenAI will recognize it, others will 404 and
 * fall back to their own defaults.
 */
export async function callAI(
  options:
    | {
        messages: ChatMessage[]
        temperature?: number
        maxTokens?: number
        json?: boolean
        responseSchema?: Record<string, unknown>
        preferredModel?: string
        timeoutMs?: number
        usageContext?: { tenantId: string; feature: string }
      }
    | ChatMessage[],
): Promise<CallAIResult> {
  const opts = Array.isArray(options) ? { messages: options } : options
  const { messages, temperature, maxTokens, json, responseSchema, preferredModel, timeoutMs, usageContext } = opts

  const chain = await loadAiKeyChain()
  let lastErrorMsg = ''
  const totalBudgetMs = Math.max(3_000, Math.min(timeoutMs ?? DEFAULT_CALL_AI_BUDGET_MS, 120_000))
  const deadline = Date.now() + totalBudgetMs

  // Dynamically order providers by their highest-priority (lowest priority number) active key,
  // falling back to PROVIDER_ORDER for ties.
  const activeProviders = (Object.keys(chain) as ProviderName[])
    .filter((p) => chain[p].length > 0)
    .sort((a, b) => {
      const minPriA = Math.min(...chain[a].map((k) => k.priority));
      const minPriB = Math.min(...chain[b].map((k) => k.priority));
      if (minPriA !== minPriB) return minPriA - minPriB;
      return PROVIDER_ORDER.indexOf(a) - PROVIDER_ORDER.indexOf(b);
    });

  for (const provider of activeProviders) {
    if (Date.now() >= deadline) break
    if (isTextProviderInCooldown(provider)) continue
    const keys = chain[provider].slice().sort((a, b) => a.priority - b.priority);
    if (keys.length === 0) continue;
    const adapter = ADAPTERS[provider];

    // Build the model list: preferred first (if set), then defaults (deduped).
    const defaults = DEFAULT_MODELS[provider]
    const models = preferredModel
      ? Array.from(new Set([preferredModel, ...defaults]))
      : defaults

    const hasFallbackProviders = activeProviders.indexOf(provider) < activeProviders.length - 1
    let switchProvider = false
    for (const key of keys) {
      if (switchProvider || Date.now() >= deadline) break
      if (isTextKeyInCooldown(key)) continue

      let modelFailuresForKey = 0
      for (const model of models) {
        const remainingMs = deadline - Date.now()
        if (remainingMs <= 400) break
        const providerAttemptCapMs = hasFallbackProviders
          ? provider === 'openrouter'
            ? 5_000
            : 10_000
          : REQUEST_TIMEOUT_MS
        const attemptTimeoutMs = Math.min(providerAttemptCapMs, remainingMs)
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), attemptTimeoutMs)

        // Use `const` + `.catch().finally()` so TypeScript can narrow the
        // discriminated union after the `result.ok` check (a `let` assigned
        // across try/catch defeats CFA narrowing).
        const result: ProviderResult = await adapter
          .request({
            apiKey: key.plaintext,
            model,
            messages,
            temperature,
            maxTokens,
            json,
            responseSchema,
            signal: controller.signal,
          })
          .catch((err: unknown): ProviderResult => {
            const msg = err instanceof Error ? err.message : String(err)
            return {
              ok: false,
              status: 0,
              error: msg,
              shouldRotateKey: false,
              shouldSwitchProvider: false,
            }
          })
          .finally(() => {
            clearTimeout(timeoutId)
          })

        if (result.ok) {
          recordKeySuccess(key)
          // Tier 4: write UsageLedger TEXT_LLM row + increment tenant counter.
          if (usageContext) {
            await trackAiUsage(usageContext.tenantId, {
              feature: usageContext.feature,
              model,
              promptTokens: result.usage?.promptTokens,
              completionTokens: result.usage?.completionTokens,
              totalTokens:
                (result.usage?.promptTokens ?? 0) + (result.usage?.completionTokens ?? 0) || undefined,
            }).catch(() => undefined)
          }
          return {
            content: result.content,
            provider,
            model,
            keyId: key.source === 'db' ? key.id : undefined,
          }
        }

        // Failure — record + decide what to do next.
        lastErrorMsg = result.error
        recordKeyError(key, result.error)
        const keysLeftOnProvider = keys.indexOf(key) < keys.length - 1
        const isSharedFreePoolFailure =
          provider === 'openrouter' &&
          model.endsWith(':free') &&
          (result.status === 429 || result.status === 404)

        if (!keysLeftOnProvider || result.status === 402 || result.status === 404) {
          recordTextProviderCooldown(provider, result.status, result.error)
        }

        if (result.shouldSwitchProvider) {
          console.warn(
            `[ai-client] ${provider}/${model} (key ${key.id}): ` +
              `"${result.error.slice(0, 120)}" → switching provider`,
          )
          switchProvider = true
          break // break model loop; outer key loop will exit via switchProvider flag.
        }

        if (result.shouldRotateKey) {
          recordTextKeyCooldown(key)
          console.warn(
            `[ai-client] ${provider}/${model} (key ${key.id}): ` +
              `"${result.error.slice(0, 120)}" → rotating key`,
          )
          break // break model loop; continue to next key.
        }

        // Neither rotate nor switch — model-specific failure, try up to 2 models per key so fallback stays fast.
        modelFailuresForKey += 1
        const maxModelsPerKey = provider === 'openrouter' ? 2 : 3
        if (modelFailuresForKey >= maxModelsPerKey) {
          if (isSharedFreePoolFailure) {
            recordTextProviderCooldown(provider, result.status, result.error)
            console.warn(
              `[ai-client] ${provider}/${model} (key ${key.id}): ` +
                `"${result.error.slice(0, 120)}" → switching provider`,
            )
            switchProvider = true
          } else {
            console.warn(
              `[ai-client] ${provider}/${model} (key ${key.id}): ` +
                `"${result.error.slice(0, 120)}" → moving to next key/provider`,
            )
          }
          break
        }
        console.warn(
          `[ai-client] ${provider}/${model} (key ${key.id}): ` +
            `"${result.error.slice(0, 120)}" → trying next model`,
        )
      }
    }
  }

  throw new Error(`All AI providers exhausted${lastErrorMsg ? ` (${lastErrorMsg})` : ''}`)
}

// ─── callAIStream — streaming version (Phase 1: Agent Core) ────────────────
//
// Returns an async generator that yields content chunks as they arrive.
// The widget can render tokens incrementally instead of showing a spinner.
// Falls back to non-streaming if the provider doesn't support streaming.

export async function* callAIStream(options: {
  messages: ChatMessage[]
  temperature?: number
  maxTokens?: number
  preferredModel?: string
}): AsyncGenerator<string, void, unknown> {
  const { messages, temperature, maxTokens, preferredModel } = options;
  const chain = await loadAiKeyChain();

  for (const provider of PROVIDER_ORDER) {
    const keys = chain[provider];
    if (keys.length === 0) continue;

    const defaults = DEFAULT_MODELS[provider];
    const models = preferredModel
      ? Array.from(new Set([preferredModel, ...defaults]))
      : defaults;

    for (const key of keys) {
      for (const model of models) {
        try {
          // Try streaming via fetch SSE
          const endpoint = provider === 'openrouter'
            ? 'https://openrouter.ai/api/v1/chat/completions'
            : provider === 'openai'
            ? 'https://api.openai.com/v1/chat/completions'
            : null;

          if (!endpoint) continue;

          const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${key.plaintext}`,
              ...(provider === 'openrouter' ? { 'HTTP-Referer': 'https://fieseros.com', 'X-Title': 'Fieseros' } : {}),
            },
            body: JSON.stringify({
              model,
              messages,
              temperature: temperature ?? 0.3,
              max_tokens: maxTokens ?? 500,
              stream: true,
            }),
            signal: AbortSignal.timeout(60_000),
          });

          if (!response.ok || !response.body) continue;

          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              if (line.startsWith('data: ')) {
                const data = line.slice(6).trim();
                if (data === '[DONE]') return;
                try {
                  const json = JSON.parse(data);
                  const chunk = json.choices?.[0]?.delta?.content;
                  if (chunk) yield chunk;
                } catch { /* skip malformed chunks */ }
              }
            }
          }
          return; // success — stop trying other providers
        } catch {
          // Fall through to next provider/model
          continue;
        }
      }
    }
  }

  // If all streaming attempts failed, fall back to non-streaming
  const result = await callAI({ messages, temperature, maxTokens, preferredModel });
  yield result.content;
}


export interface CallOpenRouterOptions {
  messages?: ChatMessage[]
  system?: string
  user?: string
  temperature?: number
  maxTokens?: number
  /** When true, sets response_format: { type: 'json_object' } where supported. */
  json?: boolean
  /** Preferred model name (provider-agnostic — adapter tries it first). */
  model?: string
}

export type CallOpenRouterResult = string & {
  content: string
  model: string
  provider: string
}

/**
 * Back-compat wrapper around `callAI()`. Preserves the original
 * `{ messages, temperature?, maxTokens?, json?, model? }` or `{ system, user, ... }`
 * contract so existing consumer routes work without changes.
 *
 * NOTE: Despite the name, this no longer only calls OpenRouter — it walks the
 * full fallback chain (OpenRouter → OpenAI → Anthropic → Gemini).
 */
export async function callOpenRouter(
  options: CallOpenRouterOptions,
): Promise<CallOpenRouterResult> {
  const messages: ChatMessage[] = options.messages ?? [
    ...(options.system ? [{ role: 'system' as const, content: options.system }] : []),
    ...(options.user ? [{ role: 'user' as const, content: options.user }] : []),
  ]

  const result = await callAI({
    messages,
    temperature: options.temperature,
    maxTokens: options.maxTokens,
    json: options.json,
    preferredModel: options.model,
  })

  const resStr = Object.assign(new String(result.content), {
    content: result.content,
    model: result.model,
    provider: result.provider,
  })

  return resStr as unknown as CallOpenRouterResult
}

// ─── isAiConfigured helpers ─────────────────────────────────────────────────

/**
 * Sync check — returns true if any AI provider env var is set.
 * Use this when you need a fast, blocking check (e.g. inside a render path).
 * For a comprehensive check that also queries the DB, use `isAiConfiguredAsync()`.
 */
export function isAiConfigured(): boolean {
  if (
    process.env.OPENROUTER_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.ANTHROPIC_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.NVIDIA_API_KEY ||
    (process.env.CLOUDFLARE_ACCOUNT_ID &&
      (process.env.CLOUDFLARE_AUTH_KEY || process.env.CLOUDFLARE_API_TOKEN)) ||
    process.env.ZAI_API_KEY
  ) {
    return true
  }
  // DB check is async — see isAiConfiguredAsync().
  return false
}

/**
 * Async check — returns true if either (a) any AI provider env var is set,
 * (b) the DB has at least one active AiProviderKey row, or (c) the ZAI SDK
 * is available (it auto-configures from a built-in sandbox key, so it always
 * provides a last-resort fallback). DB errors are caught + logged.
 */
export async function isAiConfiguredAsync(): Promise<boolean> {
  if (isAiConfigured()) return true
  try {
    const count = await db.aiProviderKey.count({ where: { isActive: true } })
    if (count > 0) return true
  } catch (err) {
    console.warn(
      '[ai-client] DB count failed in isAiConfiguredAsync: ' +
        (err instanceof Error ? err.message : String(err)),
    )
  }
  // ZAI SDK auto-configures — always available as a fallback.
  return true
}

// ─── Prompt builder (unchanged) ─────────────────────────────────────────────

function buildPrompts(input: HubContentInput): { system: string; user: string } {
  const servicesList = input.services.length > 0
    ? input.services.join(', ')
    : 'general services'

  const locationParts = [input.city, input.state].filter(Boolean).join(', ')
  const location = locationParts || 'the local area'

  const system = `You are a professional local-business copywriter. Generate unique, compelling marketing copy for the business described in the user message. The copy must be tailored to the business's name, industry, location, and services — NOT generic.

Output ONLY a valid JSON object with EXACTLY this shape (no markdown, no prose, no code fences):
{
  "tagline": "8-15 word marketing tagline",
  "description": "100-160 word business description (2 short paragraphs)",
  "faqs": [
    {"question": "...", "answer": "..."},
    {"question": "...", "answer": "..."},
    {"question": "...", "answer": "..."},
    {"question": "...", "answer": "..."},
    {"question": "...", "answer": "..."}
  ],
  "services": [
    {
      "name": "<exactly the input service name>",
      "description": "1 sentence marketing description (under 120 chars)",
      "longDescription": "2-3 sentence detailed description"
    }
  ]
}

Rules:
- Generate exactly 5 FAQs relevant to this business's industry and location.
- Generate exactly ONE service entry for EACH service name provided in the user message. Use the exact service name verbatim as the "name" field.
- Mention the city/location naturally in the tagline or description.
- Do not include any text outside the JSON object.`

  const user = `Business name: ${input.businessName}
Industry: ${input.industry}
Location: ${location}${input.phone ? `\nPhone: ${input.phone}` : ''}
Services: ${servicesList}

Generate the JSON marketing copy now.`

  return { system, user }
}

// ─── JSON extraction (unchanged) ────────────────────────────────────────────

/**
 * Extract a JSON object from an LLM text response.
 *
 * Handles:
 *   - Plain JSON
 *   - ```json ... ``` fenced code blocks
 *   - Leading/trailing prose around the JSON
 *   - Trailing commas (naive cleanup for common LLM mistakes)
 *
 * Returns parsed object or throws on failure.
 */
export function extractJson<T = Record<string, unknown>>(raw: string): T {
  let jsonStr = raw.trim()

  // Strip markdown code fences.
  const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fenceMatch) {
    jsonStr = fenceMatch[1].trim()
  }

  // Find the first { and last } — handles prose-wrapped JSON.
  const firstBrace = jsonStr.indexOf('{')
  const lastBrace = jsonStr.lastIndexOf('}')
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    jsonStr = jsonStr.substring(firstBrace, lastBrace + 1)
  }

  // Naive trailing-comma cleanup (LLMs sometimes add them).
  jsonStr = jsonStr.replace(/,(\s*[}\]])/g, '$1')

  try {
    return JSON.parse(jsonStr) as T
  } catch (err) {
    // Attempt best-effort recovery for truncated JSON (e.g. unclosed string or unclosed braces)
    try {
      let repaired = jsonStr.trim();
      const quotes = (repaired.match(/"/g) || []).length;
      if (quotes % 2 !== 0) {
        repaired += '"';
      }
      let openBraces = 0;
      let openBrackets = 0;
      for (const char of repaired) {
        if (char === '{') openBraces++;
        if (char === '}') openBraces--;
        if (char === '[') openBrackets++;
        if (char === ']') openBrackets--;
      }
      while (openBrackets > 0) {
        repaired += ']';
        openBrackets--;
      }
      while (openBraces > 0) {
        repaired += '}';
        openBraces--;
      }
      return JSON.parse(repaired) as T;
    } catch {}
    throw err;
  }
}

// ─── Hub content validation ─────────────────────────────────────────────────

/**
 * Validate that parsed AI content has the required shape.
 */
function isValidHubContent(parsed: unknown): parsed is HubContent {
  if (!parsed || typeof parsed !== 'object') return false
  const p = parsed as Record<string, unknown>
  return (
    typeof p.tagline === 'string' && p.tagline.length > 0 &&
    typeof p.description === 'string' && p.description.length > 0 &&
    Array.isArray(p.faqs) &&
    Array.isArray(p.services)
  )
}

// ─── High-level: hub content generation ────────────────────────────────────

/**
 * Generate per-tenant hub content via the AI fallback chain.
 *
 * Iterates OPENROUTER_MODELS as the preferred model hint; for each, calls
 * `callOpenRouter()` which walks all 4 providers/keys/models. Returns null
 * only if ALL attempts fail, so callers can fall back to hardcoded
 * INDUSTRY_DUMMIES — onboarding must NEVER block on AI being down.
 *
 * Logs which preferred model succeeded (and which provider actually answered)
 * for observability.
 */
export async function generateHubContent(
  input: HubContentInput,
): Promise<HubContent | null> {
  if (!(await isAiConfiguredAsync())) {
    console.error('[ai-client] No AI providers configured — skipping AI generation')
    return null
  }

  const { system, user } = buildPrompts(input)

  for (const model of OPENROUTER_MODELS) {
    try {
      const raw = await callOpenRouter({
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        json: true,
        model,
      })
      const parsed = extractJson<unknown>(raw)

      if (isValidHubContent(parsed)) {
        console.log(
          `[ai-client] Hub content generated (preferred model: ${model})`,
        )
        return parsed
      }
      console.warn(
        `[ai-client] ${model}: response missing required fields, trying next model`,
      )
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      console.warn(`[ai-client] ${model} failed: ${msg}`)
    }
  }

  console.error('[ai-client] All AI providers/models failed')
  return null
}
