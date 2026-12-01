// @vitest-environment node
import { beforeEach, afterEach, it, expect, vi } from 'vitest';

const m = vi.hoisted(() => ({ findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn(), fetch: vi.fn() }));
vi.mock('@/lib/db', () => ({
  db: { aiProviderKey: { findFirst: m.findFirst, findMany: m.findMany, update: m.update } },
}));
vi.mock('@/lib/ai-key-crypto', () => ({
  decryptKey: (val: string) => (val.startsWith('{') ? val : 'private-key'),
}));

import {
  generateDesignImage,
  buildHighQualityImagePrompt,
  invalidateImageProviderCache,
} from '@/lib/designs/image-provider';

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

beforeEach(() => {
  vi.resetAllMocks();
  for (const key of CF_ENV_KEYS) {
    delete process.env[key];
  }
  invalidateImageProviderCache();
  m.findFirst.mockResolvedValue({
    id: 'cf-key',
    encryptedKey: JSON.stringify({ accountId: 'acc-123', authKey: 'cfk_test', email: 'user@example.com' }),
  });
  m.findMany.mockImplementation(async () => {
    const one = await m.findFirst();
    return one ? [one] : [];
  });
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

it('uses Cloudflare Workers AI FLUX.1 schnell (steps=4) by default and decodes the image', async () => {
  m.fetch.mockResolvedValue(
    new Response(JSON.stringify({ result: { image: Buffer.from('cf-image').toString('base64') } }), {
      headers: { 'content-type': 'application/json' },
    }),
  );

  const result = await generateDesignImage('A dashboard', 'cloudflare', new AbortController().signal, true);
  expect(result.bytes.toString()).toBe('cf-image');
  expect(result.model).toBe('@cf/black-forest-labs/flux-1-schnell');
  expect(m.fetch.mock.calls[0][0]).toContain('acc-123/ai/run/@cf/black-forest-labs/flux-1-schnell');
  expect(m.fetch.mock.calls[0][1].headers['X-Auth-Key']).toBe('cfk_test');
  expect(m.fetch.mock.calls[0][1].headers['X-Auth-Email']).toBe('user@example.com');
  const sentBody = JSON.parse(String(m.fetch.mock.calls[0][1].body));
  expect(sentBody.steps).toBe(4);
  expect(sentBody.prompt).toContain('A dashboard');
});

it('routes legacy provider choices through Cloudflare cleanly', async () => {
  m.fetch.mockResolvedValue(
    new Response(JSON.stringify({ result: { image: Buffer.from('cf-routed').toString('base64') } }), {
      headers: { 'content-type': 'application/json' },
    }),
  );

  const result = await generateDesignImage('Minimalist espresso bar', 'openrouter', new AbortController().signal);
  expect(result.bytes.toString()).toBe('cf-routed');
  expect(result.model).toBe('@cf/black-forest-labs/flux-1-schnell');
  expect(m.fetch.mock.calls[0][0]).toContain('acc-123/ai/run/@cf/black-forest-labs/flux-1-schnell');
});

it('falls back within Cloudflare from FLUX.1 schnell to FLUX.2 klein 4b', async () => {
  m.fetch
    .mockResolvedValueOnce(new Response('upstream error', { status: 500 }))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ result: { image: Buffer.from('cf-fallback').toString('base64') } }), {
        headers: { 'content-type': 'application/json' },
      }),
    );

  const result = await generateDesignImage('Minimalist pottery studio', 'cloudflare', new AbortController().signal);
  expect(result.bytes.toString()).toBe('cf-fallback');
  expect(result.model).toBe('@cf/black-forest-labs/flux-2-klein-4b');
  expect(m.fetch.mock.calls[0][0]).toContain('@cf/black-forest-labs/flux-1-schnell');
  expect(m.fetch.mock.calls[1][0]).toContain('@cf/black-forest-labs/flux-2-klein-4b');
});

it('loads multiple Cloudflare accounts from env when DB has no keys', async () => {
  m.findFirst.mockResolvedValue(null);
  m.findMany.mockResolvedValue([]);
  process.env.CLOUDFLARE_ACCOUNT_ID = 'env-acc-1';
  process.env.CLOUDFLARE_AUTH_KEY = 'cfk_env_1';
  process.env.CLOUDFLARE_AUTH_EMAIL = 'one@example.com';
  process.env.CLOUDFLARE_ACCOUNT_ID_2 = 'env-acc-2';
  process.env.CLOUDFLARE_AUTH_KEY_2 = 'cfk_env_2';
  process.env.CLOUDFLARE_AUTH_EMAIL_2 = 'two@example.com';

  m.fetch
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errors: [{ code: 4006, message: 'daily limit reached' }] }), {
        status: 429,
        headers: { 'content-type': 'application/json' },
      }),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ result: { image: Buffer.from('env-acc-2-img').toString('base64') } }), {
        headers: { 'content-type': 'application/json' },
      }),
    );

  const result = await generateDesignImage('Modern dentistry clinic', 'cloudflare', new AbortController().signal);
  expect(result.bytes.toString()).toBe('env-acc-2-img');
  expect(m.fetch.mock.calls[0][0]).toContain('env-acc-1/ai/run/@cf/black-forest-labs/flux-1-schnell');
  expect(m.fetch.mock.calls[1][0]).toContain('env-acc-2/ai/run/@cf/black-forest-labs/flux-1-schnell');
});

it('fails explicitly when no Cloudflare credentials are configured', async () => {
  m.findFirst.mockResolvedValue(null);
  m.findMany.mockResolvedValue([]);
  await expect(generateDesignImage('Test', 'cloudflare', new AbortController().signal)).rejects.toThrow(/Cloudflare/);
  expect(m.fetch).not.toHaveBeenCalled();
});

it('formats poster generation prompts with high-fidelity creative instructions', async () => {
  m.fetch.mockResolvedValue(
    new Response(JSON.stringify({ result: { image: Buffer.from('poster').toString('base64') } }), {
      headers: { 'content-type': 'application/json' },
    }),
  );
  await generateDesignImage('Fieseros AI Assistant', 'cloudflare', new AbortController().signal, true);
  const sentBody = JSON.parse(String(m.fetch.mock.calls[0][1].body));
  expect(sentBody.prompt).toContain('promotional poster graphic (1080x1350 portrait format)');
  expect(sentBody.prompt).toContain('Fieseros AI Assistant');
});

it('detects [POSTER] prefix in prompt text automatically', async () => {
  m.fetch.mockResolvedValue(
    new Response(JSON.stringify({ result: { image: Buffer.from('poster').toString('base64') } }), {
      headers: { 'content-type': 'application/json' },
    }),
  );
  await generateDesignImage('[POSTER] Plumbing Seasonal Offer', 'cloudflare', new AbortController().signal);
  const sentBody = JSON.parse(String(m.fetch.mock.calls[0][1].body));
  expect(sentBody.prompt).toContain('promotional poster graphic (1080x1350 portrait format)');
  expect(sentBody.prompt).toContain('Plumbing Seasonal Offer');
  expect(sentBody.prompt).not.toContain('[POSTER]');
});

it('prioritizes festive occasion over business category archetype', async () => {
  m.fetch.mockResolvedValue(
    new Response(JSON.stringify({ result: { image: Buffer.from('diwali-poster').toString('base64') } }), {
      headers: { 'content-type': 'application/json' },
    }),
  );
  await generateDesignImage(
    '[POSTER] Diwali Glow Special 20% OFF',
    'cloudflare',
    new AbortController().signal,
    true,
    { category: 'Software & IT Solutions', businessName: 'CloudTech Systems' },
  );
  const sentBody = JSON.parse(String(m.fetch.mock.calls[0][1].body));
  expect(sentBody.prompt).toContain('diya');
  expect(sentBody.prompt).toContain('marigold');
  expect(sentBody.prompt).not.toContain('smartphone mockup');
});

it('produces diverse scene subjects and lighting across consecutive calls for the same business', () => {
  const prompts = new Set<string>();
  const context = {
    category: 'Software & IT Solutions',
    businessName: 'CloudTech Systems',
    services: ['Cloud Hosting', 'Cybersecurity'],
  };
  for (let i = 0; i < 20; i++) {
    prompts.add(buildHighQualityImagePrompt('Boost your tech presence', false, context));
  }
  expect(prompts.size).toBeGreaterThanOrEqual(3);
});
