import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('@/lib/auth', () => ({ getAppUrl: () => 'https://fieseros.com' }));
import { challengeFor, randomVerifier, readMobileState, sealMobileState } from '@/lib/bgos-mobile-auth';
import { isBgosIdentity } from '../shared/bgos-identity';
import { notificationDestination } from '../bgosmobile/src/lib/notification-routing';
beforeEach(() => {
  vi.stubEnv('GOOGLE_CLIENT_ID', 'test-client'); vi.stubEnv('GOOGLE_CLIENT_SECRET', 'test-secret'); vi.stubEnv('SOCIAL_CRYPTO_KEY', 'test-encryption-key');
});
it('authenticates encrypted handoffs and rejects tampering and expiry', () => {
  const state = { nonce: randomVerifier(), challenge: challengeFor('a'.repeat(64)), verifier: randomVerifier(), expires: Date.now() + 60000, code: 'single-use-google-code' };
  const ticket = sealMobileState(state);
  expect(ticket).not.toContain(state.code);
  expect(readMobileState(ticket)).toMatchObject(state);
  expect(readMobileState('AAAA' + ticket.slice(4))).toBeNull();
  expect(readMobileState(sealMobileState({ ...state, expires: Date.now() - 1 }))).toBeNull();
  expect(challengeFor('b'.repeat(64))).not.toBe(state.challenge);
});
it('requires configured encryption and Google credentials', () => {
  vi.stubEnv('GOOGLE_CLIENT_SECRET', '');
  expect(readMobileState('anything')).toBeNull();
  expect(() => sealMobileState({ nonce: '', challenge: '', verifier: '', expires: 0 })).toThrow('not configured');
});
it('allows BGOS aliases and business workspaces, but rejects customer and administrator identities', () => {
  for (const productType of ['bgos', 'chatbotly', 'forms', 'bos', 'crm', 'serviceos', 'business', '']) {
    expect(isBgosIdentity({ user: { role: 'owner' }, workspace: { productType } })).toBe(true);
  }
  expect(isBgosIdentity({ user: { role: 'customer' }, workspace: { productType: 'bgos' } })).toBe(false);
  expect(isBgosIdentity({ user: { role: 'superadmin', isSuperAdmin: true }, workspace: { productType: 'bgos' } })).toBe(false);
});
it('routes notification taps only to supported BGOS screens', () => {
  expect(notificationDestination({ url: '/?view=messages&conversation=123' })).toBe('/inbox');
  for (const url of ['https://attacker.example', '//attacker.example', '/?view=jobs', '/?view=store']) expect(notificationDestination({ url })).toBeNull();
});

it('launches WhatsApp Embedded Signup in external Safari via Linking.openURL and uses openAuthSessionAsync for other platforms', async () => {
  const openURL = vi.fn().mockResolvedValue(undefined);
  const openAuthSessionAsync = vi.fn()
    .mockResolvedValueOnce({
      type: 'success',
      url: 'bgos://gbp-callback?whatsapp=pending&next=%2Fintegrations',
    })
    .mockResolvedValueOnce({
      type: 'success',
      url: 'bgos://gbp-callback?whatsapp=connected&next=%2Fintegrations',
    })
    .mockResolvedValueOnce({
      type: 'dismiss',
    });

  vi.doMock('react-native', () => ({
    Alert: { alert: vi.fn() },
    Linking: { openURL },
  }));
  vi.doMock('expo-web-browser', () => ({
    openAuthSessionAsync,
  }));
  vi.doMock('../bgosmobile/src/lib/handoff', () => ({
    getMobileHandoffTicket: vi.fn().mockResolvedValue('tkt_mob_wa_1'),
  }));

  const { connectSocialPlatform } = await import('../bgosmobile/src/lib/social-connect');

  const waOutcome = await connectSocialPlatform('whatsapp', {
    returnView: 'growth',
    next: '/integrations',
  });
  expect(waOutcome.status).toBe('launched_external');
  expect(waOutcome.url).toContain('/whatsapp-connect?');
  expect(waOutcome.url).toContain('client=mobile');
  expect(waOutcome.url).toContain('ticket=tkt_mob_wa_1');
  expect(openURL).toHaveBeenCalledTimes(1);
  expect(openURL).toHaveBeenCalledWith(waOutcome.url);
  expect(openAuthSessionAsync).not.toHaveBeenCalled();

  await expect(
    connectSocialPlatform('facebook', { returnView: 'growth', next: '/integrations' }),
  ).resolves.toMatchObject({ status: 'pending' });
  await expect(
    connectSocialPlatform('facebook', { returnView: 'growth', next: '/integrations' }),
  ).resolves.toMatchObject({ status: 'connected' });
  await expect(
    connectSocialPlatform('facebook', { returnView: 'growth', next: '/integrations' }),
  ).resolves.toMatchObject({ status: 'cancelled' });
});
