// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const m = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  update: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    aiProviderKey: {
      findFirst: m.findFirst,
      findMany: m.findMany,
      update: m.update,
    },
  },
}));

vi.mock('@/lib/ai-key-crypto', () => ({
  decryptKey: (val: string) => (val.startsWith('{') ? val : `decoded-${val}`),
}));

import { generateDesignImage, invalidateImageProviderCache } from '@/lib/designs/image-provider';

const CF_ENV_KEYS = [
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_AUTH_KEY',
  'CLOUDFLARE_AUTH_EMAIL',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACCOUNTS',
  'CLOUDFLARE_IMAGE_MODEL',
  ...[2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((i) => [
    `CLOUDFLARE_ACCOUNT_ID_${i}`,
    `CLOUDFLARE_AUTH_KEY_${i}`,
    `CLOUDFLARE_AUTH_EMAIL_${i}`,
    `CLOUDFLARE_API_TOKEN_${i}`,
  ]),
];

const ENV_BACKUP: Record<string, string | undefined> = Object.fromEntries(
  CF_ENV_KEYS.map((k) => [k, process.env[k]]),
);

describe('Cloudflare Multi-Account Rotation Resilience', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    for (const key of CF_ENV_KEYS) {
      delete process.env[key];
    }
    invalidateImageProviderCache();
    m.findMany.mockResolvedValue([
      {
        id: 'cf-key-1',
        encryptedKey: JSON.stringify({ accountId: 'acc-1', authKey: 'cfk_1', email: 'one@example.com' }),
      },
      {
        id: 'cf-key-2',
        encryptedKey: JSON.stringify({ accountId: 'acc-2', authKey: 'cfk_2', email: 'two@example.com' }),
      },
      {
        id: 'cf-key-3',
        encryptedKey: JSON.stringify({ accountId: 'acc-3', authKey: 'cfk_3', email: 'three@example.com' }),
      },
    ]);
    m.findFirst.mockImplementation(async () => (await m.findMany())[0] ?? null);
    vi.stubGlobal('fetch', m.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    for (const [k, v] of Object.entries(ENV_BACKUP)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    invalidateImageProviderCache();
  });

  it('rotates from Cloudflare account #1 (429 code 4006) directly to account #2 on FLUX.1 schnell', async () => {
    // 1. Account #1 returns 429 daily Neuron quota exhausted
    m.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errors: [{ code: 4006, message: 'daily limit reached' }] }), {
        status: 429,
        headers: { 'content-type': 'application/json' },
      }),
    );
    // 2. Account #2 succeeds on FLUX.1 schnell
    m.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ result: { image: Buffer.from('cf-acc-2-photo').toString('base64') } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const res = await generateDesignImage('Plumber fixing copper pipe', 'cloudflare', new AbortController().signal);
    expect(res.bytes.toString()).toBe('cf-acc-2-photo');
    expect(res.model).toBe('@cf/black-forest-labs/flux-1-schnell');
    expect(m.fetch).toHaveBeenCalledTimes(2);
    expect(String(m.fetch.mock.calls[0][0])).toContain('acc-1/ai/run/@cf/black-forest-labs/flux-1-schnell');
    expect(String(m.fetch.mock.calls[1][0])).toContain('acc-2/ai/run/@cf/black-forest-labs/flux-1-schnell');
    expect(m.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'cf-key-2' },
      }),
    );
  });

  it('rotates through multiple failed Cloudflare accounts (429 -> 401 -> 200 on account #3)', async () => {
    m.fetch
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errors: [{ code: 4006, message: 'quota exceeded' }] }), {
          status: 429,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ result: { image: Buffer.from('cf-acc-3-photo').toString('base64') } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );

    const res = await generateDesignImage('Plumber fixing copper pipe', 'cloudflare', new AbortController().signal);
    expect(res.bytes.toString()).toBe('cf-acc-3-photo');
    expect(m.fetch).toHaveBeenCalledTimes(3);
    expect(String(m.fetch.mock.calls[2][0])).toContain('acc-3/ai/run/@cf/black-forest-labs/flux-1-schnell');
  });

  it('rotates to next Cloudflare account when account #1 times out (504 / TimeoutError)', async () => {
    const timeoutErr = new DOMException('The operation timed out', 'TimeoutError');
    m.fetch
      .mockRejectedValueOnce(timeoutErr)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ result: { image: Buffer.from('cf-acc-2-after-timeout').toString('base64') } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );

    const res = await generateDesignImage('Plumber fixing copper pipe', 'cloudflare', new AbortController().signal);
    expect(res.bytes.toString()).toBe('cf-acc-2-after-timeout');
    expect(m.fetch).toHaveBeenCalledTimes(2);
    expect(String(m.fetch.mock.calls[0][0])).toContain('acc-1/ai/run/');
    expect(String(m.fetch.mock.calls[1][0])).toContain('acc-2/ai/run/');
  });
});
