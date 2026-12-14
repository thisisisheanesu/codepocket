import type { BillingCycle, BillingProvider, Env, PlanId, SafeUser } from './types';
import { PLANS } from './plans';
import { hmacSha256Base64, hmacSha256Hex, randomId, timingSafeEqual } from './security';

export function getBillingProvider(env: Env): BillingProvider {
  const raw = (env.BILLING_PROVIDER || 'dodo').toLowerCase();
  if (raw === 'stripe') return 'stripe';
  if (raw === 'demo') return 'demo';
  return 'dodo';
}

function getDodoProductId(env: Env, plan: PlanId, cycle: BillingCycle): string | undefined {
  if (plan === 'pocket') {
    return cycle === 'yearly' ? env.DODO_PRODUCT_POCKET_YEARLY : env.DODO_PRODUCT_POCKET_MONTHLY;
  }
  if (plan === 'team') {
    return cycle === 'yearly' ? env.DODO_PRODUCT_TEAM_YEARLY : env.DODO_PRODUCT_TEAM_MONTHLY;
  }
  return undefined;
}

function getStripePriceId(env: Env, plan: PlanId, cycle: BillingCycle): string | undefined {
  if (plan === 'pocket') {
    return cycle === 'yearly' ? env.STRIPE_PRICE_POCKET_YEARLY : env.STRIPE_PRICE_POCKET_MONTHLY;
  }
  if (plan === 'team') {
    return cycle === 'yearly' ? env.STRIPE_PRICE_TEAM_YEARLY : env.STRIPE_PRICE_TEAM_MONTHLY;
  }
  return undefined;
}

export async function createCheckoutSession(
  env: Env,
  user: SafeUser,
  plan: Exclude<PlanId, 'free'>,
  cycle: BillingCycle
): Promise<{ ok: true; url: string; provider: BillingProvider } | { ok: false; error: string }> {
  const provider = getBillingProvider(env);
  const appUrl = (env.APP_URL || 'https://codepocket.dev').replace(/\/$/, '');

  if (provider === 'demo') {
    await applyPlanChange(env, {
      userId: user.id,
      provider: 'demo',
      plan,
      cycle,
      status: 'active',
      externalCustomerId: `demo_cus_${user.id}`,
      externalSubscriptionId: `demo_sub_${user.id}_${plan}`,
      currentPeriodEnd: Math.floor(Date.now() / 1000) + (cycle === 'yearly' ? 365 : 30) * 86400,
    });
    return {
      ok: true,
      url: `${appUrl}/app?billing=upgraded&plan=${plan}`,
      provider: 'demo',
    };
  }

  if (provider === 'dodo') {
    if (!env.DODO_API_KEY) {
      return { ok: false, error: 'Dodo Payments is not configured yet (missing DODO_API_KEY)' };
    }
    const productId = getDodoProductId(env, plan, cycle);
    if (!productId) {
      return { ok: false, error: `Missing Dodo product ID for ${plan} (${cycle})` };
    }
    const apiBase = (env.DODO_API_BASE || 'https://live.dodopayments.com').replace(/\/$/, '');
    const res = await fetch(`${apiBase}/checkouts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.DODO_API_KEY}`,
      },
      body: JSON.stringify({
        product_cart: [{ product_id: productId, quantity: 1 }],
        customer: { email: user.email, name: user.name },
        return_url: `${appUrl}/app?billing=success`,
        metadata: {
          user_id: user.id,
          plan,
          billing_cycle: cycle,
        },
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, error: `Dodo checkout failed (${res.status}): ${text.slice(0, 140)}` };
    }
    const data = (await res.json()) as { checkout_url?: string; url?: string };
    const checkoutUrl = data.checkout_url || data.url;
    if (!checkoutUrl) {
      return { ok: false, error: 'Dodo API did not return a checkout URL' };
    }
    return { ok: true, url: checkoutUrl, provider: 'dodo' };
  }

  // Stripe Checkout (uses configured STRIPE_PRICE_* if set, otherwise falls back to inline price_data)
  // Best practices: omit payment_method_types (dynamic payment methods), reuse existing customer ID,
  // allow promo codes, include {CHECKOUT_SESSION_ID} on success_url, and tag integration_identifier.
  if (!env.STRIPE_SECRET_KEY) {
    return { ok: false, error: 'Stripe is not configured yet (missing STRIPE_SECRET_KEY)' };
  }
  const priceId = getStripePriceId(env, plan, cycle);
  const planMeta = PLANS[plan];
  const unitAmountCents = Math.round(
    (cycle === 'yearly' ? planMeta.yearlyPriceUsd : planMeta.monthlyPriceUsd) * 100
  );

  const existingCustomer = await env.DB.prepare(
    `SELECT external_customer_id FROM subscriptions
     WHERE user_id = ? AND provider = 'stripe' AND external_customer_id IS NOT NULL
     ORDER BY updated_at DESC LIMIT 1`
  )
    .bind(user.id)
    .first<{ external_customer_id: string }>();

  const form = new URLSearchParams();
  form.set('mode', 'subscription');
  if (existingCustomer?.external_customer_id) {
    form.set('customer', existingCustomer.external_customer_id);
    form.set('customer_update[address]', 'auto');
    form.set('customer_update[name]', 'auto');
  } else {
    form.set('customer_email', user.email);
  }
  form.set('client_reference_id', user.id);
  form.set('allow_promotion_codes', 'true');
  form.set('automatic_tax[enabled]', 'true');
  form.set('tax_id_collection[enabled]', 'true');
  form.set('success_url', `${appUrl}/app?billing=success&session_id={CHECKOUT_SESSION_ID}`);
  form.set('cancel_url', `${appUrl}/app?billing=canceled`);
  if (priceId) {
    form.set('line_items[0][price]', priceId);
  } else {
    form.set('line_items[0][price_data][currency]', 'usd');
    form.set('line_items[0][price_data][unit_amount]', String(unitAmountCents));
    form.set('line_items[0][price_data][tax_behavior]', 'inclusive');
    form.set(
      'line_items[0][price_data][recurring][interval]',
      cycle === 'yearly' ? 'year' : 'month'
    );
    form.set(
      'line_items[0][price_data][product_data][name]',
      `CodePocket ${planMeta.name} (${cycle === 'yearly' ? 'Yearly' : 'Monthly'})`
    );
    form.set('line_items[0][price_data][product_data][description]', planMeta.tagline);
    form.set('line_items[0][price_data][product_data][tax_code]', 'txcd_10103001');
  }
  form.set('line_items[0][quantity]', '1');
  form.set('metadata[user_id]', user.id);
  form.set('metadata[plan]', plan);
  form.set('metadata[billing_cycle]', cycle);
  form.set('subscription_data[metadata][user_id]', user.id);
  form.set('subscription_data[metadata][plan]', plan);
  form.set('subscription_data[metadata][billing_cycle]', cycle);

  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    return { ok: false, error: `Stripe checkout failed (${res.status}): ${text.slice(0, 140)}` };
  }
  const data = (await res.json()) as { url?: string };
  if (!data.url) {
    return { ok: false, error: 'Stripe did not return a checkout URL' };
  }
  return { ok: true, url: data.url, provider: 'stripe' };
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

// Dodo Payments uses Standard Webhooks specification:
// Headers: webhook-id, webhook-timestamp, webhook-signature ("v1,<base64>")
// Signed payload: `${webhookId}.${webhookTimestamp}.${rawBody}`
export async function verifyDodoSignature(
  rawBody: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  secret: string
): Promise<boolean> {
  if (!headers.id || !headers.timestamp || !headers.signature || !secret) {
    return false;
  }

  const tsNum = Number(headers.timestamp);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > 300) {
    return false; // Replay protection (5 min tolerance)
  }

  let keyBytes: Uint8Array;
  if (secret.startsWith('whsec_')) {
    try {
      keyBytes = decodeBase64(secret.slice('whsec_'.length));
    } catch {
      keyBytes = new TextEncoder().encode(secret);
    }
  } else {
    keyBytes = new TextEncoder().encode(secret);
  }

  const signedContent = `${headers.id}.${headers.timestamp}.${rawBody}`;
  const expectedB64 = await hmacSha256Base64(keyBytes, signedContent);

  // Header may contain multiple space-separated signatures like "v1,abc v1,def"
  const parts = headers.signature.split(/\s+/);
  for (const part of parts) {
    const [version, sig] = part.split(',');
    if (version === 'v1' && sig && timingSafeEqual(sig, expectedB64)) {
      return true;
    }
  }
  return false;
}

// Stripe Webhook signature: Stripe-Signature: t=<ts>,v1=<hex>
export async function verifyStripeSignature(
  rawBody: string,
  sigHeader: string | null,
  secret: string
): Promise<boolean> {
  if (!sigHeader || !secret) return false;

  let timestamp = '';
  const signatures: string[] = [];
  for (const item of sigHeader.split(',')) {
    const [k, v] = item.split('=');
    if (k === 't' && v) timestamp = v;
    if (k === 'v1' && v) signatures.push(v);
  }
  if (!timestamp || signatures.length === 0) return false;

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > 300) return false;

  const expected = await hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
  return signatures.some((sig) => timingSafeEqual(sig, expected));
}

async function recordWebhookEventIdempotent(
  env: Env,
  provider: 'dodo' | 'stripe',
  eventId: string,
  eventType: string,
  rawBody: string
): Promise<boolean> {
  const existing = await env.DB.prepare(
    `SELECT id FROM webhook_events WHERE provider = ? AND event_id = ?`
  )
    .bind(provider, eventId)
    .first<{ id: string }>();

  if (existing) {
    return false; // Already processed
  }

  await env.DB.prepare(
    `INSERT INTO webhook_events (id, provider, event_id, event_type, payload_json, processed_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(randomId('whe'), provider, eventId, eventType, rawBody, Math.floor(Date.now() / 1000))
    .run();

  return true;
}

export async function applyPlanChange(
  env: Env,
  input: {
    userId: string;
    provider: BillingProvider;
    plan: PlanId;
    cycle: BillingCycle;
    status: 'active' | 'past_due' | 'canceled' | 'trialing';
    externalCustomerId?: string | null;
    externalSubscriptionId?: string | null;
    currentPeriodEnd?: number | null;
  }
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const effectivePlan: PlanId =
    input.status === 'canceled' ? 'free' : input.plan;

  await env.DB.prepare(`UPDATE users SET plan = ?, updated_at = ? WHERE id = ?`)
    .bind(effectivePlan, now, input.userId)
    .run();

  if (input.externalSubscriptionId) {
    const existing = await env.DB.prepare(
      `SELECT id FROM subscriptions WHERE external_subscription_id = ?`
    )
      .bind(input.externalSubscriptionId)
      .first<{ id: string }>();

    if (existing) {
      await env.DB.prepare(
        `UPDATE subscriptions
         SET plan = ?, billing_cycle = ?, status = ?, current_period_end = ?, updated_at = ?
         WHERE id = ?`
      )
        .bind(input.plan, input.cycle, input.status, input.currentPeriodEnd ?? null, now, existing.id)
        .run();
      return;
    }
  }

  await env.DB.prepare(
    `INSERT INTO subscriptions (id, user_id, provider, external_customer_id, external_subscription_id, plan, billing_cycle, status, current_period_end, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      randomId('sub'),
      input.userId,
      input.provider,
      input.externalCustomerId ?? null,
      input.externalSubscriptionId ?? null,
      input.plan,
      input.cycle,
      input.status,
      input.currentPeriodEnd ?? null,
      now,
      now
    )
    .run();
}

function normalizePlan(val: unknown): PlanId {
  if (val === 'pocket' || val === 'team') return val;
  return 'pocket';
}

function normalizeCycle(val: unknown): BillingCycle {
  return val === 'yearly' ? 'yearly' : 'monthly';
}

export async function processDodoWebhook(
  env: Env,
  rawBody: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null }
): Promise<{ ok: boolean; status: number; message: string; duplicate?: boolean }> {
  if (!env.DODO_WEBHOOK_SECRET) {
    return { ok: false, status: 500, message: 'DODO_WEBHOOK_SECRET not configured' };
  }

  const valid = await verifyDodoSignature(rawBody, headers, env.DODO_WEBHOOK_SECRET);
  if (!valid) {
    return { ok: false, status: 400, message: 'Invalid Dodo webhook signature' };
  }

  let event: Record<string, unknown>;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400, message: 'Invalid JSON body' };
  }

  const eventId = headers.id || String(event.id || '');
  const eventType = String(event.type || 'unknown');
  if (!eventId) {
    return { ok: false, status: 400, message: 'Missing event ID' };
  }

  const isNew = await recordWebhookEventIdempotent(env, 'dodo', eventId, eventType, rawBody);
  if (!isNew) {
    return { ok: true, status: 200, message: 'Duplicate event ignored', duplicate: true };
  }

  const data = (event.data || {}) as Record<string, unknown>;
  const metadata = (data.metadata || {}) as Record<string, unknown>;
  const customer = (data.customer || {}) as Record<string, unknown>;
  const userId =
    String(metadata.user_id || '') ||
    (customer.email
      ? (
          await env.DB.prepare('SELECT id FROM users WHERE email = ?')
            .bind(String(customer.email).toLowerCase())
            .first<{ id: string }>()
        )?.id || ''
      : '');

  if (!userId) {
    return { ok: true, status: 200, message: 'No matching user found; event recorded' };
  }

  const plan = normalizePlan(metadata.plan);
  const cycle = normalizeCycle(metadata.billing_cycle);
  const subId = data.subscription_id ? String(data.subscription_id) : undefined;
  const cusId = customer.customer_id ? String(customer.customer_id) : undefined;

  if (
    eventType === 'subscription.active' ||
    eventType === 'subscription.renewed' ||
    eventType === 'payment.succeeded'
  ) {
    await applyPlanChange(env, {
      userId,
      provider: 'dodo',
      plan,
      cycle,
      status: 'active',
      externalCustomerId: cusId,
      externalSubscriptionId: subId,
    });
  } else if (
    eventType === 'subscription.cancelled' ||
    eventType === 'subscription.canceled' ||
    eventType === 'subscription.expired'
  ) {
    await applyPlanChange(env, {
      userId,
      provider: 'dodo',
      plan,
      cycle,
      status: 'canceled',
      externalCustomerId: cusId,
      externalSubscriptionId: subId,
    });
  } else if (eventType === 'subscription.on_hold' || eventType === 'payment.failed') {
    await applyPlanChange(env, {
      userId,
      provider: 'dodo',
      plan,
      cycle,
      status: 'past_due',
      externalCustomerId: cusId,
      externalSubscriptionId: subId,
    });
  }

  return { ok: true, status: 200, message: `Processed ${eventType}` };
}

export async function createBillingPortalSession(
  env: Env,
  user: SafeUser
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (getBillingProvider(env) !== 'stripe') {
    return { ok: false, error: 'Customer Portal is only available for Stripe subscriptions' };
  }
  if (!env.STRIPE_SECRET_KEY) {
    return { ok: false, error: 'Stripe is not configured yet (missing STRIPE_SECRET_KEY)' };
  }

  const sub = await env.DB.prepare(
    `SELECT external_customer_id FROM subscriptions
     WHERE user_id = ? AND provider = 'stripe' AND external_customer_id IS NOT NULL
     ORDER BY updated_at DESC LIMIT 1`
  )
    .bind(user.id)
    .first<{ external_customer_id: string }>();

  if (!sub?.external_customer_id) {
    return { ok: false, error: 'No Stripe customer found yet — upgrade to a paid plan first' };
  }

  const appUrl = (env.APP_URL || 'https://codepocket.dev').replace(/\/$/, '');
  const form = new URLSearchParams();
  form.set('customer', sub.external_customer_id);
  form.set('return_url', `${appUrl}/app#billing`);

  const res = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    return { ok: false, error: `Stripe portal failed (${res.status}): ${text.slice(0, 140)}` };
  }
  const data = (await res.json()) as { url?: string };
  if (!data.url) {
    return { ok: false, error: 'Stripe did not return a portal URL' };
  }
  return { ok: true, url: data.url };
}

function resolvePlanFromPriceId(
  env: Env,
  priceId: string | undefined
): { plan: PlanId; cycle: BillingCycle } | null {
  if (!priceId) return null;
  if (priceId === env.STRIPE_PRICE_POCKET_MONTHLY) return { plan: 'pocket', cycle: 'monthly' };
  if (priceId === env.STRIPE_PRICE_POCKET_YEARLY) return { plan: 'pocket', cycle: 'yearly' };
  if (priceId === env.STRIPE_PRICE_TEAM_MONTHLY) return { plan: 'team', cycle: 'monthly' };
  if (priceId === env.STRIPE_PRICE_TEAM_YEARLY) return { plan: 'team', cycle: 'yearly' };
  return null;
}

function extractStripePriceId(obj: Record<string, unknown>): string | undefined {
  const items = obj.items as { data?: Array<{ price?: { id?: string } }> } | undefined;
  const itemPrice = items?.data?.[0]?.price?.id;
  if (itemPrice) return String(itemPrice);
  const lines = obj.lines as { data?: Array<{ price?: { id?: string } }> } | undefined;
  const linePrice = lines?.data?.[0]?.price?.id;
  if (linePrice) return String(linePrice);
  return undefined;
}

export async function processStripeWebhook(
  env: Env,
  rawBody: string,
  sigHeader: string | null
): Promise<{ ok: boolean; status: number; message: string; duplicate?: boolean }> {
  if (!env.STRIPE_WEBHOOK_SECRET) {
    return { ok: false, status: 500, message: 'STRIPE_WEBHOOK_SECRET not configured' };
  }

  const valid = await verifyStripeSignature(rawBody, sigHeader, env.STRIPE_WEBHOOK_SECRET);
  if (!valid) {
    return { ok: false, status: 400, message: 'Invalid Stripe webhook signature' };
  }

  let event: Record<string, unknown>;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400, message: 'Invalid JSON body' };
  }

  const eventId = String(event.id || '');
  const eventType = String(event.type || 'unknown');
  if (!eventId) {
    return { ok: false, status: 400, message: 'Missing Stripe event id' };
  }

  const isNew = await recordWebhookEventIdempotent(env, 'stripe', eventId, eventType, rawBody);
  if (!isNew) {
    return { ok: true, status: 200, message: 'Duplicate event ignored', duplicate: true };
  }

  const dataWrapper = (event.data || {}) as Record<string, unknown>;
  const obj = (dataWrapper.object || {}) as Record<string, unknown>;
  const metadata = (obj.metadata || {}) as Record<string, unknown>;

  const isSubObject = eventType.startsWith('customer.subscription.');
  const subId = isSubObject
    ? String(obj.id || '')
    : obj.subscription
      ? String(obj.subscription)
      : '';
  const cusId = obj.customer ? String(obj.customer) : undefined;

  // Prefer first-class Stripe resource IDs over metadata (Stripe best practice)
  let existingSub: { user_id: string; plan: PlanId; billing_cycle: BillingCycle } | null = null;
  if (subId) {
    existingSub = await env.DB.prepare(
      'SELECT user_id, plan, billing_cycle FROM subscriptions WHERE external_subscription_id = ? LIMIT 1'
    )
      .bind(subId)
      .first<{ user_id: string; plan: PlanId; billing_cycle: BillingCycle }>();
  }
  if (!existingSub && cusId) {
    existingSub = await env.DB.prepare(
      `SELECT user_id, plan, billing_cycle FROM subscriptions
       WHERE external_customer_id = ? AND provider = 'stripe'
       ORDER BY updated_at DESC LIMIT 1`
    )
      .bind(cusId)
      .first<{ user_id: string; plan: PlanId; billing_cycle: BillingCycle }>();
  }

  let userId =
    existingSub?.user_id || String(obj.client_reference_id || metadata.user_id || '');
  if (!userId && (obj.customer_email || (obj.customer_details as Record<string, unknown>)?.email)) {
    const email = String(
      obj.customer_email || (obj.customer_details as Record<string, unknown>)?.email
    ).toLowerCase();
    const row = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
      .bind(email)
      .first<{ id: string }>();
    userId = row?.id || '';
  }

  if (!userId) {
    return { ok: true, status: 200, message: 'No matching user found; event recorded' };
  }

  const fromPrice = resolvePlanFromPriceId(env, extractStripePriceId(obj));
  const plan: PlanId = fromPrice?.plan || (metadata.plan ? normalizePlan(metadata.plan) : existingSub?.plan || 'pocket');
  const cycle: BillingCycle = fromPrice?.cycle || (metadata.billing_cycle ? normalizeCycle(metadata.billing_cycle) : existingSub?.billing_cycle || 'monthly');
  const periodEnd = typeof obj.current_period_end === 'number' ? obj.current_period_end : null;

  if (eventType === 'checkout.session.completed') {
    // Gate fulfillment on payment_status !== 'unpaid' for async payment methods
    if (String(obj.payment_status || '') === 'unpaid') {
      return { ok: true, status: 200, message: 'Checkout session unpaid; awaiting async payment confirmation' };
    }
    await applyPlanChange(env, {
      userId,
      provider: 'stripe',
      plan,
      cycle,
      status: 'active',
      externalCustomerId: cusId,
      externalSubscriptionId: subId || undefined,
      currentPeriodEnd: periodEnd,
    });
  } else if (eventType === 'checkout.session.async_payment_succeeded') {
    await applyPlanChange(env, {
      userId,
      provider: 'stripe',
      plan,
      cycle,
      status: 'active',
      externalCustomerId: cusId,
      externalSubscriptionId: subId || undefined,
      currentPeriodEnd: periodEnd,
    });
  } else if (eventType === 'checkout.session.async_payment_failed') {
    await applyPlanChange(env, {
      userId,
      provider: 'stripe',
      plan,
      cycle,
      status: 'past_due',
      externalCustomerId: cusId,
      externalSubscriptionId: subId || undefined,
    });
  } else if (
    eventType === 'customer.subscription.created' ||
    eventType === 'customer.subscription.updated'
  ) {
    const stripeStatus = String(obj.status || 'active');
    const mappedStatus =
      stripeStatus === 'canceled' || stripeStatus === 'unpaid' || stripeStatus === 'incomplete_expired'
        ? 'canceled'
        : stripeStatus === 'past_due'
          ? 'past_due'
          : stripeStatus === 'trialing'
            ? 'trialing'
            : 'active';
    await applyPlanChange(env, {
      userId,
      provider: 'stripe',
      plan,
      cycle,
      status: mappedStatus,
      externalCustomerId: cusId,
      externalSubscriptionId: subId || undefined,
      currentPeriodEnd: periodEnd,
    });
  } else if (eventType === 'customer.subscription.deleted') {
    await applyPlanChange(env, {
      userId,
      provider: 'stripe',
      plan,
      cycle,
      status: 'canceled',
      externalCustomerId: cusId,
      externalSubscriptionId: subId || undefined,
    });
  } else if (eventType === 'invoice.paid') {
    await applyPlanChange(env, {
      userId,
      provider: 'stripe',
      plan,
      cycle,
      status: 'active',
      externalCustomerId: cusId,
      externalSubscriptionId: subId || undefined,
      currentPeriodEnd: periodEnd,
    });
  } else if (eventType === 'invoice.payment_failed') {
    await applyPlanChange(env, {
      userId,
      provider: 'stripe',
      plan,
      cycle,
      status: 'past_due',
      externalCustomerId: cusId,
      externalSubscriptionId: subId || undefined,
    });
  } else if (
    eventType === 'charge.dispute.created' ||
    eventType === 'radar.early_fraud_warning.created'
  ) {
    // Flag subscription as past_due immediately on dispute or fraud signal
    await applyPlanChange(env, {
      userId,
      provider: 'stripe',
      plan,
      cycle,
      status: 'past_due',
      externalCustomerId: cusId,
      externalSubscriptionId: subId || undefined,
    });
  } else if (eventType === 'charge.refunded') {
    const refundedFully = Boolean(obj.refunded);
    if (refundedFully) {
      await applyPlanChange(env, {
        userId,
        provider: 'stripe',
        plan,
        cycle,
        status: 'canceled',
        externalCustomerId: cusId,
        externalSubscriptionId: subId || undefined,
      });
    }
  }

  return { ok: true, status: 200, message: `Processed ${eventType}` };
}
