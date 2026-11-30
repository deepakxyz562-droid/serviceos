import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'crypto';
import { NextRequest } from 'next/server';

const mockDb = vi.hoisted(() => ({
  externalPaymentBridgeDelivery: {
    create: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  tenant: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  subscription: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  productSubscription: {
    findFirst: vi.fn(),
  },
  productWorkspace: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
  },
  invoice: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
}));

const mockActivateBgosSubscription = vi.hoisted(() => vi.fn());
const mockCreateRazorpaySubscription = vi.hoisted(() => vi.fn());
const mockGetAuthUser = vi.hoisted(() => vi.fn());

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    getAuthUser: mockGetAuthUser,
  };
});
vi.mock('@/lib/bgos-entitlement', () => ({
  activateBgosSubscription: mockActivateBgosSubscription,
}));
vi.mock('@/lib/razorpay-subscriptions', () => ({
  createRazorpaySubscription: mockCreateRazorpaySubscription,
}));

import { POST as createOrderHandler } from '@/app/api/create-order/route';
import { POST as verifyPaymentHandler } from '@/app/api/verify-payment/route';
import { POST as webhookHandler } from '@/app/api/payments/webhook/razorpay/route';
import {
  __resetExternalBridgeMemoryForTest,
  signExternalBridgeBody,
} from '@/lib/payments/external-bridge';
import {
  buildSafeExternalRedirectUrl,
  getExternalProductUiMeta,
} from '@/lib/payments/redirect-url';

describe('WaiterX FieserOS Razorpay Bridge', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    __resetExternalBridgeMemoryForTest();
    process.env.RAZORPAY_KEY_ID = 'rzp_test_waiterx';
    process.env.RAZORPAY_KEY_SECRET = 'secret_waiterx_test_key';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'webhook_secret_waiterx';
    process.env.WAITERX_WEBHOOK_URL = 'https://api.saariv.com/webhooks/fieseros-payment';
    process.env.WAITERX_BRIDGE_SECRET = 'bridge_secret_saariv_123';
    mockGetAuthUser.mockResolvedValue(null);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.unstubAllGlobals();
  });

  it('builds safe WaiterX redirect URLs with orderId and status and blocks untrusted hosts', () => {
    expect(
      buildSafeExternalRedirectUrl({
        redirectUrl: 'waiterx://payment-result',
        product: 'waiterx',
        orderId: 'WX-42',
        status: 'success',
      }),
    ).toBe('waiterx://payment-result?orderId=WX-42&status=success');

    expect(
      buildSafeExternalRedirectUrl({
        redirectUrl: 'https://saariv.com/checkout/done?tab=orders',
        product: 'waiterx',
        orderId: 'WX-42',
        status: 'failed',
      }),
    ).toBe('https://saariv.com/checkout/done?tab=orders&orderId=WX-42&status=failed');

    expect(
      buildSafeExternalRedirectUrl({
        redirectUrl: 'https://evil.example.com/phish',
        product: 'waiterx',
        orderId: 'WX-42',
        status: 'success',
      }),
    ).toBeNull();

    expect(getExternalProductUiMeta('waiterx')?.checkoutTitle).toBe('WaiterX Secure Checkout');
  });

  it('creates a one-time Razorpay order (never subscription) for waiterx and preserves params in payment link callback', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/v1/orders')) {
        const body = JSON.parse(String(init?.body || '{}'));
        expect(body.amount).toBe(27227);
        expect(body.notes.product).toBe('waiterx');
        expect(body.notes.orderId).toBe('WX-42');
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: 'order_wx_42', amount: 27227, currency: 'INR', receipt: body.receipt }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/v1/payment_links')) {
        const body = JSON.parse(String(init?.body || '{}'));
        expect(body.description).toBe('WaiterX Order WX-42');
        expect(body.callback_url).toContain('https://fieseros.com/checkout/razorpay');
        expect(body.callback_url).toContain('product=waiterx');
        expect(body.callback_url).toContain('orderId=WX-42');
        expect(body.callback_url).toContain('amount=272.27');
        expect(body.callback_url).toContain('status=success');
        expect(body.callback_url).toContain('redirectUrl=');
        return Promise.resolve(
          new Response(JSON.stringify({ short_url: 'https://rzp.io/i/wx42' }), { status: 200 }),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    const req = new NextRequest('https://fieseros.com/api/create-order', {
      method: 'POST',
      headers: { host: 'fieseros.com', 'x-forwarded-proto': 'https' },
      body: JSON.stringify({
        amount: 27227,
        currency: 'INR',
        planCode: 'starter', // even if planCode matches a BGOS tier, product=waiterx must stay one-time
        product: 'waiterx',
        orderId: 'WX-42',
        redirectUrl: 'waiterx://payment-result',
        recurring: false,
      }),
    });

    const res = await createOrderHandler(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(mockCreateRazorpaySubscription).not.toHaveBeenCalled();
    expect(data.order_id).toBe('order_wx_42');
    expect(data.amount).toBe(27227);
    expect(data.payment_link_url).toBe('https://rzp.io/i/wx42');
  });

  it('verifies waiterx payment, posts signed payload once to api.saariv.com, and ignores duplicate verify/webhook calls', async () => {
    const rzpOrderId = 'order_wx_live_42';
    const rzpPaymentId = 'pay_wx_live_42';
    const validSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
      .update(`${rzpOrderId}|${rzpPaymentId}`)
      .digest('hex');

    const bridgeCalls: Array<{ rawBody: string; sig: string | null }> = [];
    let dbClaimed = false;

    mockDb.externalPaymentBridgeDelivery.create.mockImplementation(async () => {
      if (dbClaimed) {
        const err: any = new Error('Unique constraint');
        err.code = 'P2002';
        throw err;
      }
      dbClaimed = true;
      return { id: 'del_1' };
    });
    mockDb.externalPaymentBridgeDelivery.findUnique.mockResolvedValue({
      id: 'del_1',
      status: 'sent',
    });
    mockDb.externalPaymentBridgeDelivery.update.mockResolvedValue({});

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes(`/v1/payments/${rzpPaymentId}`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: rzpPaymentId,
              order_id: rzpOrderId,
              amount: 27227,
              currency: 'INR',
              notes: { product: 'waiterx', orderId: 'WX-42' },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes(`/v1/orders/${rzpOrderId}`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: rzpOrderId,
              amount: 27227,
              currency: 'INR',
              notes: { product: 'waiterx', orderId: 'WX-42' },
            }),
            { status: 200 },
          ),
        );
      }
      if (url === 'https://api.saariv.com/webhooks/fieseros-payment') {
        const headers = new Headers(init?.headers);
        bridgeCalls.push({
          rawBody: String(init?.body || ''),
          sig: headers.get('x-fieseros-signature'),
        });
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1. First immediate verification request
    const res1 = await verifyPaymentHandler(
      new NextRequest('https://fieseros.com/api/verify-payment', {
        method: 'POST',
        body: JSON.stringify({
          razorpay_order_id: rzpOrderId,
          razorpay_payment_id: rzpPaymentId,
          razorpay_signature: validSig,
          product: 'waiterx',
          orderId: 'WX-42',
          amount: 100, // tampered client amount must be ignored in favor of Razorpay's 27227
        }),
      }),
    );
    const data1 = await res1.json();

    expect(res1.status).toBe(200);
    expect(data1.success).toBe(true);
    expect(data1.webhookSent).toBe(true);
    expect(mockActivateBgosSubscription).not.toHaveBeenCalled();
    expect(bridgeCalls).toHaveLength(1);

    const parsedBody = JSON.parse(bridgeCalls[0].rawBody);
    expect(parsedBody).toEqual({
      event: 'payment.verified',
      status: 'paid',
      product: 'waiterx',
      orderId: 'WX-42',
      amount: 27227,
      currency: 'INR',
      razorpayOrderId: rzpOrderId,
      razorpayPaymentId: rzpPaymentId,
    });
    expect(bridgeCalls[0].sig).toBe(
      signExternalBridgeBody(bridgeCalls[0].rawBody, 'bridge_secret_saariv_123'),
    );

    // 2. Duplicate /api/verify-payment call — ignored safely
    const res2 = await verifyPaymentHandler(
      new NextRequest('https://fieseros.com/api/verify-payment', {
        method: 'POST',
        body: JSON.stringify({
          razorpay_order_id: rzpOrderId,
          razorpay_payment_id: rzpPaymentId,
          razorpay_signature: validSig,
          product: 'waiterx',
          orderId: 'WX-42',
        }),
      }),
    );
    const data2 = await res2.json();
    expect(res2.status).toBe(200);
    expect(data2.webhookAlreadySent).toBe(true);
    expect(bridgeCalls).toHaveLength(1);

    // 3. Subsequent Razorpay payment.captured webhook — also ignored safely & never activates BGOS
    const webhookPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: rzpPaymentId,
            order_id: rzpOrderId,
            amount: 27227,
            currency: 'INR',
            notes: { product: 'waiterx', orderId: 'WX-42', planCode: 'starter' },
          },
        },
      },
    });
    const webhookSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(webhookPayload)
      .digest('hex');

    const whRes = await webhookHandler(
      new NextRequest('https://fieseros.com/api/payments/webhook/razorpay', {
        method: 'POST',
        headers: { 'x-razorpay-signature': webhookSig },
        body: webhookPayload,
      }),
    );
    const whData = await whRes.json();

    expect(whRes.status).toBe(200);
    expect(whData.alreadySent).toBe(true);
    expect(mockActivateBgosSubscription).not.toHaveBeenCalled();
    expect(bridgeCalls).toHaveLength(1);
  });
});
