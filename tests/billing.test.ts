import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestEnv, req, signupUser } from './helpers/d1-mock';
import { hmacSha256Base64, hmacSha256Hex } from '../src/security';

afterEach(() => {
  vi.restoreAllMocks();
});

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

describe('Dual Billing Engine (Dodo Payments, Stripe & Demo Mode)', () => {
  it('verifies Dodo Payments webhook signatures, enforces idempotency, and updates user plan', async () => {
    const env = createTestEnv({ BILLING_PROVIDER: 'dodo' });
    const { cookie, user } = await signupUser(env);

    const payload = JSON.stringify({
      type: 'subscription.active',
      data: {
        subscription_id: 'dodo_sub_101',
        customer: { customer_id: 'dodo_cus_101', email: user.email },
        metadata: { user_id: user.id, plan: 'pocket', billing_cycle: 'yearly' },
      },
    });
    const whId = 'msg_dodo_001';
    const ts = String(Math.floor(Date.now() / 1000));
    const secretBytes = decodeBase64(env.DODO_WEBHOOK_SECRET!.slice('whsec_'.length));
    const sigB64 = await hmacSha256Base64(secretBytes, `${whId}.${ts}.${payload}`);

    // Invalid signature rejected
    const badRes = await req(env, '/api/webhooks/dodo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'webhook-id': whId,
        'webhook-timestamp': ts,
        'webhook-signature': 'v1,invalidSignature==',
      },
      body: payload,
    });
    expect(badRes.status).toBe(400);

    // Valid signature activates Pocket plan
    const okRes = await req(env, '/api/webhooks/dodo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'webhook-id': whId,
        'webhook-timestamp': ts,
        'webhook-signature': `v1,${sigB64}`,
      },
      body: payload,
    });
    expect(okRes.status).toBe(200);
    expect(((await okRes.json()) as { duplicate: boolean }).duplicate).toBe(false);

    const me = (await (await req(env, '/api/auth/me', { headers: { Cookie: cookie } })).json()) as {
      user: { plan: string };
    };
    expect(me.user.plan).toBe('pocket');

    // Duplicate webhook event ID ignored idempotently
    const dupRes = await req(env, '/api/webhooks/dodo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'webhook-id': whId,
        'webhook-timestamp': ts,
        'webhook-signature': `v1,${sigB64}`,
      },
      body: payload,
    });
    expect(dupRes.status).toBe(200);
    expect(((await dupRes.json()) as { duplicate: boolean }).duplicate).toBe(true);

    // Cancellation downgrades user back to Free
    const cancelPayload = JSON.stringify({
      type: 'subscription.cancelled',
      data: {
        subscription_id: 'dodo_sub_101',
        customer: { customer_id: 'dodo_cus_101', email: user.email },
        metadata: { user_id: user.id, plan: 'pocket', billing_cycle: 'yearly' },
      },
    });
    const whId2 = 'msg_dodo_002';
    const sig2 = await hmacSha256Base64(secretBytes, `${whId2}.${ts}.${cancelPayload}`);
    const cancelRes = await req(env, '/api/webhooks/dodo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'webhook-id': whId2,
        'webhook-timestamp': ts,
        'webhook-signature': `v1,${sig2}`,
      },
      body: cancelPayload,
    });
    expect(cancelRes.status).toBe(200);

    const meAfter = (await (
      await req(env, '/api/auth/me', { headers: { Cookie: cookie } })
    ).json()) as { user: { plan: string } };
    expect(meAfter.user.plan).toBe('free');
  });

  it('verifies Stripe webhook signatures, enforces idempotency, and handles upgrade + downgrade', async () => {
    const env = createTestEnv({ BILLING_PROVIDER: 'stripe' });
    const { cookie, user } = await signupUser(env);

    const ts = String(Math.floor(Date.now() / 1000));
    const eventBody = JSON.stringify({
      id: 'evt_stripe_001',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_1',
          subscription: 'sub_stripe_1',
          customer: 'cus_stripe_1',
          client_reference_id: user.id,
          metadata: { user_id: user.id, plan: 'team', billing_cycle: 'monthly' },
        },
      },
    });
    const sigHex = await hmacSha256Hex(env.STRIPE_WEBHOOK_SECRET!, `${ts}.${eventBody}`);

    // Reject bad signature
    const bad = await req(env, '/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': `t=${ts},v1=deadbeef` },
      body: eventBody,
    });
    expect(bad.status).toBe(400);

    // Accept valid signature
    const ok = await req(env, '/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': `t=${ts},v1=${sigHex}` },
      body: eventBody,
    });
    expect(ok.status).toBe(200);

    const me = (await (await req(env, '/api/auth/me', { headers: { Cookie: cookie } })).json()) as {
      user: { plan: string };
    };
    expect(me.user.plan).toBe('team');

    // Duplicate ignored
    const dup = await req(env, '/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': `t=${ts},v1=${sigHex}` },
      body: eventBody,
    });
    expect(((await dup.json()) as { duplicate: boolean }).duplicate).toBe(true);

    // Subscription deleted -> downgrade to free
    const delBody = JSON.stringify({
      id: 'evt_stripe_002',
      type: 'customer.subscription.deleted',
      data: {
        object: {
          id: 'sub_stripe_1',
          customer: 'cus_stripe_1',
          metadata: { user_id: user.id, plan: 'team', billing_cycle: 'monthly' },
        },
      },
    });
    const delSig = await hmacSha256Hex(env.STRIPE_WEBHOOK_SECRET!, `${ts}.${delBody}`);
    await req(env, '/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': `t=${ts},v1=${delSig}` },
      body: delBody,
    });
    const meDown = (await (
      await req(env, '/api/auth/me', { headers: { Cookie: cookie } })
    ).json()) as { user: { plan: string } };
    expect(meDown.user.plan).toBe('free');
  });

  it('creates checkout sessions for Dodo & Stripe and strictly gates Demo mode', async () => {
    // Production Dodo checkout
    const dodoEnv = createTestEnv({ BILLING_PROVIDER: 'dodo' });
    const dodoUser = await signupUser(dodoEnv);

    // Demo switch MUST be forbidden when BILLING_PROVIDER=dodo
    const forbiddenDemo = await req(dodoEnv, '/api/billing/demo-switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dodoUser.cookie },
      body: JSON.stringify({ plan: 'team' }),
    });
    expect(forbiddenDemo.status).toBe(403);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ checkout_url: 'https://checkout.dodopayments.com/sess_1' }), {
        status: 200,
      })
    );
    const dodoCheckout = await req(dodoEnv, '/api/billing/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: dodoUser.cookie },
      body: JSON.stringify({ plan: 'pocket', cycle: 'yearly' }),
    });
    expect(dodoCheckout.status).toBe(200);
    expect(((await dodoCheckout.json()) as { url: string }).url).toContain('dodopayments.com');

    // Production Stripe checkout
    const stripeEnv = createTestEnv({ BILLING_PROVIDER: 'stripe' });
    const stripeUser = await signupUser(stripeEnv);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ url: 'https://checkout.stripe.com/c/pay/cs_123' }), {
        status: 200,
      })
    );
    const stripeCheckout = await req(stripeEnv, '/api/billing/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: stripeUser.cookie },
      body: JSON.stringify({ plan: 'team', cycle: 'monthly' }),
    });
    expect(stripeCheckout.status).toBe(200);
    expect(((await stripeCheckout.json()) as { url: string }).url).toContain('checkout.stripe.com');

    // Demo mode checkout works locally
    const demoEnv = createTestEnv({ BILLING_PROVIDER: 'demo' });
    const demoUser = await signupUser(demoEnv);
    const demoUp = await req(demoEnv, '/api/billing/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: demoUser.cookie },
      body: JSON.stringify({ plan: 'pocket', cycle: 'monthly' }),
    });
    expect(demoUp.status).toBe(200);
    const meDemo = (await (
      await req(demoEnv, '/api/auth/me', { headers: { Cookie: demoUser.cookie } })
    ).json()) as { user: { plan: string } };
    expect(meDemo.user.plan).toBe('pocket');
  });

  it('rejects replayed/expired Dodo & Stripe webhook timestamps and reports billing usage accurately', async () => {
    const env = createTestEnv({ BILLING_PROVIDER: 'dodo' });
    const { cookie } = await signupUser(env);

    // Billing usage endpoint returns accurate counts
    await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'M1', url: 'https://m1.example.com' }),
    });
    const billRes = await req(env, '/api/billing', { headers: { Cookie: cookie } });
    expect(billRes.status).toBe(200);
    const bill = (await billRes.json()) as {
      plan: string;
      usage: { monitors: number; statusPages: number };
      limits: { maxMonitors: number };
    };
    expect(bill.plan).toBe('free');
    expect(bill.usage.monitors).toBe(1);
    expect(bill.limits.maxMonitors).toBe(3);

    // Expired timestamp (> 5 min old) rejected for both Dodo and Stripe
    const staleTs = String(Math.floor(Date.now() / 1000) - 600);
    const body = JSON.stringify({ id: 'evt_old', type: 'payment.succeeded', data: {} });

    const dodoSecretBytes = decodeBase64(env.DODO_WEBHOOK_SECRET!.slice('whsec_'.length));
    const dodoSig = await hmacSha256Base64(dodoSecretBytes, `msg_old.${staleTs}.${body}`);
    const staleDodo = await req(env, '/api/webhooks/dodo', {
      method: 'POST',
      headers: {
        'webhook-id': 'msg_old',
        'webhook-timestamp': staleTs,
        'webhook-signature': `v1,${dodoSig}`,
      },
      body,
    });
    expect(staleDodo.status).toBe(400);

    const stripeSig = await hmacSha256Hex(env.STRIPE_WEBHOOK_SECRET!, `${staleTs}.${body}`);
    const staleStripe = await req(env, '/api/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': `t=${staleTs},v1=${stripeSig}` },
      body,
    });
    expect(staleStripe.status).toBe(400);
  });

  it('enforces Stripe best practices: unpaid gate, async payment, invoice lifecycle, risk events & Customer Portal', async () => {
    const env = createTestEnv({ BILLING_PROVIDER: 'stripe' });
    const { cookie, user } = await signupUser(env);
    const ts = String(Math.floor(Date.now() / 1000));

    async function sendStripeEvent(event: Record<string, unknown>) {
      const body = JSON.stringify(event);
      const sig = await hmacSha256Hex(env.STRIPE_WEBHOOK_SECRET!, `${ts}.${body}`);
      return req(env, '/api/webhooks/stripe', {
        method: 'POST',
        headers: { 'stripe-signature': `t=${ts},v1=${sig}` },
        body,
      });
    }

    // 1. Unpaid checkout.session.completed MUST NOT grant access
    const unpaidRes = await sendStripeEvent({
      id: 'evt_unpaid_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_async_1',
          payment_status: 'unpaid',
          subscription: 'sub_async_1',
          customer: 'cus_async_1',
          client_reference_id: user.id,
          metadata: { user_id: user.id, plan: 'pocket', billing_cycle: 'monthly' },
        },
      },
    });
    expect(unpaidRes.status).toBe(200);
    const meStillFree = (await (
      await req(env, '/api/auth/me', { headers: { Cookie: cookie } })
    ).json()) as { user: { plan: string } };
    expect(meStillFree.user.plan).toBe('free');

    // 2. Async payment succeeded grants Pocket access & stores customer ID
    const asyncOk = await sendStripeEvent({
      id: 'evt_async_ok_1',
      type: 'checkout.session.async_payment_succeeded',
      data: {
        object: {
          id: 'cs_async_1',
          payment_status: 'paid',
          subscription: 'sub_async_1',
          customer: 'cus_async_1',
          client_reference_id: user.id,
          metadata: { user_id: user.id, plan: 'pocket', billing_cycle: 'monthly' },
        },
      },
    });
    expect(asyncOk.status).toBe(200);
    const mePocket = (await (
      await req(env, '/api/auth/me', { headers: { Cookie: cookie } })
    ).json()) as { user: { plan: string } };
    expect(mePocket.user.plan).toBe('pocket');

    // 3. Customer Portal endpoint uses stored Stripe customer ID
    const billRes = await req(env, '/api/billing', { headers: { Cookie: cookie } });
    const billData = (await billRes.json()) as { hasCustomerPortal: boolean };
    expect(billData.hasCustomerPortal).toBe(true);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ url: 'https://billing.stripe.com/p/session/test_123' }), {
        status: 200,
      })
    );
    const portalRes = await req(env, '/api/billing/portal', {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(portalRes.status).toBe(200);
    expect(((await portalRes.json()) as { url: string }).url).toContain('billing.stripe.com');

    // 4. invoice.payment_failed resolves by subscription ID (no metadata) -> past_due
    const failRes = await sendStripeEvent({
      id: 'evt_inv_fail_1',
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: 'in_1',
          subscription: 'sub_async_1',
          customer: 'cus_async_1',
        },
      },
    });
    expect(failRes.status).toBe(200);
    const billAfterFail = (await (
      await req(env, '/api/billing', { headers: { Cookie: cookie } })
    ).json()) as { subscriptionStatus: string };
    expect(billAfterFail.subscriptionStatus).toBe('past_due');

    // 5. invoice.paid restores active status
    await sendStripeEvent({
      id: 'evt_inv_paid_1',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_2',
          subscription: 'sub_async_1',
          customer: 'cus_async_1',
        },
      },
    });
    const billAfterPaid = (await (
      await req(env, '/api/billing', { headers: { Cookie: cookie } })
    ).json()) as { subscriptionStatus: string };
    expect(billAfterPaid.subscriptionStatus).toBe('active');

    // 6. Full refund downgrades subscription to canceled/free
    await sendStripeEvent({
      id: 'evt_refund_1',
      type: 'charge.refunded',
      data: {
        object: {
          id: 'ch_1',
          customer: 'cus_async_1',
          refunded: true,
        },
      },
    });
    const meRefunded = (await (
      await req(env, '/api/auth/me', { headers: { Cookie: cookie } })
    ).json()) as { user: { plan: string } };
    expect(meRefunded.user.plan).toBe('free');
  });
});
