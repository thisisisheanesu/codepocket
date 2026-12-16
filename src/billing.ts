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
): Promise<
  | { ok: true; url: string; provider: BillingProvider; redirectedToPortal?: boolean }
  | { ok: false; error: string }
> {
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

  // Stripe Checkout
  if (!env.STRIPE_SECRET_KEY) {
    return { ok: false, error: 'Stripe is not configured yet (missing STRIPE_SECRET_KEY)' };
  }

  // Prevent duplicate concurrent Stripe subscriptions for active paid subscribers:
  // route them to Stripe Customer Portal for plan switches / billing management.
  const latestStripeSub = await env.DB.prepare(
    `SELECT external_customer_id, external_subscription_id, status
     FROM subscriptions
     WHERE user_id = ? AND provider = 'stripe'
     ORDER BY updated_at DESC LIMIT 1`
  )
    .bind(user.id)
    .first<{
      external_customer_id: string | null;
      external_subscription_id: string | null;
      status: string;
    }>();

  if (
    latestStripeSub?.external_customer_id &&
    user.plan !== 'free' &&
    (latestStripeSub.status === 'active' || latestStripeSub.status === 'trialing')
  ) {
    const portal = await createBillingPortalSession(env, user);
    if (!portal.ok) return portal;
    return {
      ok: true,
      url: portal.url,
      provider: 'stripe',
      redirectedToPortal: true,
    };
  }

  const priceId = getStripePriceId(env, plan, cycle);
  const planMeta = PLANS[plan];
  const unitAmountCents = Math.round(
    (cycle === 'yearly' ? planMeta.yearlyPriceUsd : planMeta.monthlyPriceUsd) * 100
  );

  const existingCustomerId =
    latestStripeSub?.external_customer_id ||
    (
      await env.DB.prepare(
        `SELECT external_customer_id FROM subscriptions
         WHERE user_id = ? AND provider = 'stripe' AND external_customer_id IS NOT NULL
         ORDER BY updated_at DESC LIMIT 1`
      )
        .bind(user.id)
        .first<{ external_customer_id: string }>()
    )?.external_customer_id;

  const form = new URLSearchParams();
  form.set('mode', 'subscription');
  if (existingCustomerId) {
    form.set('customer', existingCustomerId);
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
  form.set('cancel_url', `${appUrl}/app?billing=canceled&plan=${plan}&period=${cycle}`);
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

// Retry-safe webhook event tracking:
// Records 'pending' before fulfillment, transitions to 'processed' on success,
// or marks 'failed' on exception so provider retries re-execute cleanly.
async function beginWebhookEvent(
  env: Env,
  provider: 'dodo' | 'stripe',
  eventId: string,
  eventType: string,
  rawBody: string
): Promise<{ shouldProcess: false } | { shouldProcess: true; rowId: string }> {
  const existing = await env.DB.prepare(
    `SELECT id, status FROM webhook_events WHERE provider = ? AND event_id = ?`
  )
    .bind(provider, eventId)
    .first<{ id: string; status: string }>();

  const now = Math.floor(Date.now() / 1000);

  if (existing) {
    if (existing.status === 'processed') {
      return { shouldProcess: false };
    }
    // Previously failed or interrupted while pending -> allow retry
    await env.DB.prepare(
      `UPDATE webhook_events
       SET status = 'pending', error_message = NULL, processed_at = ?
       WHERE id = ?`
    )
      .bind(now, existing.id)
      .run();
    return { shouldProcess: true, rowId: existing.id };
  }

  const rowId = randomId('whe');
  await env.DB.prepare(
    `INSERT INTO webhook_events (id, provider, event_id, event_type, payload_json, processed_at, status, error_message)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL)`
  )
    .bind(rowId, provider, eventId, eventType, rawBody, now)
    .run();

  return { shouldProcess: true, rowId };
}

async function markWebhookProcessed(env: Env, rowId: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `UPDATE webhook_events SET status = 'processed', error_message = NULL, processed_at = ? WHERE id = ?`
  )
    .bind(now, rowId)
    .run();
}

async function markWebhookFailed(env: Env, rowId: string, err: unknown): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const msg = (err instanceof Error ? err.message : String(err)).slice(0, 300);
  try {
    await env.DB.prepare(
      `UPDATE webhook_events SET status = 'failed', error_message = ?, processed_at = ? WHERE id = ?`
    )
      .bind(msg, now, rowId)
      .run();
  } catch {
    // Ignore secondary write failure so caller still returns 500 for retry
  }
}

export async function reconcilePlanDowngrade(
  env: Env,
  userId: string,
  targetPlan: PlanId,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<{ pausedCount: number; normalizedIntervals: number }> {
  const limits = PLANS[targetPlan];

  // 1. Normalize any incompatible paid check intervals without deleting user configs
  const normRes = await env.DB.prepare(
    `UPDATE monitors
     SET interval_seconds = ?, updated_at = ?
     WHERE user_id = ? AND interval_seconds < ?`
  )
    .bind(limits.minIntervalSeconds, nowSec, userId, limits.minIntervalSeconds)
    .run();

  // 2. Keep top N active monitors (earliest created), pause any over the plan limit
  const activeRes = await env.DB.prepare(
    `SELECT id FROM monitors
     WHERE user_id = ? AND is_active = 1
     ORDER BY created_at ASC, id ASC`
  )
    .bind(userId)
    .all<{ id: string }>();

  const activeRows = activeRes.results || [];
  let pausedCount = 0;
  if (activeRows.length > limits.maxMonitors) {
    const toPause = activeRows.slice(limits.maxMonitors);
    for (const row of toPause) {
      await env.DB.prepare(
        `UPDATE monitors
         SET is_active = 0, status = 'paused', updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
        .bind(nowSec, row.id, userId)
        .run();
      pausedCount++;
    }
  }

  return {
    pausedCount,
    normalizedIntervals: Number(normRes.meta?.changes ?? 0),
  };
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
    eventCreated?: number | null;
  }
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const currentUser = await env.DB.prepare('SELECT plan FROM users WHERE id = ?')
    .bind(input.userId)
    .first<{ plan: PlanId }>();
  const currentPlan: PlanId = currentUser?.plan || 'free';

  // Never upgrade an unpaid 'free' user on a 'past_due' event (e.g., async checkout failure).
  // Existing paying customers keep their current plan during renewal past_due grace period.
  let effectivePlan: PlanId;
  if (input.status === 'canceled') {
    effectivePlan = 'free';
  } else if (input.status === 'past_due') {
    effectivePlan = currentPlan === 'free' ? 'free' : currentPlan;
  } else {
    effectivePlan = input.plan;
  }

  await env.DB.prepare(`UPDATE users SET plan = ?, updated_at = ? WHERE id = ?`)
    .bind(effectivePlan, now, input.userId)
    .run();

  if (input.externalSubscriptionId) {
    const existing = await env.DB.prepare(
      `SELECT id, external_customer_id, last_event_created FROM subscriptions WHERE external_subscription_id = ?`
    )
      .bind(input.externalSubscriptionId)
      .first<{ id: string; external_customer_id: string | null; last_event_created: number | null }>();

    if (existing) {
      const nextEventCreated =
        input.eventCreated != null
          ? Math.max(input.eventCreated, existing.last_event_created ?? 0)
          : existing.last_event_created;
      await env.DB.prepare(
        `UPDATE subscriptions
         SET external_customer_id = COALESCE(?, external_customer_id),
             plan = ?, billing_cycle = ?, status = ?, current_period_end = ?,
             last_event_created = ?, updated_at = ?
         WHERE id = ?`
      )
        .bind(
          input.externalCustomerId ?? null,
          input.plan,
          input.cycle,
          input.status,
          input.currentPeriodEnd ?? null,
          nextEventCreated,
          now,
          existing.id
        )
        .run();
    } else {
      await env.DB.prepare(
        `INSERT INTO subscriptions (id, user_id, provider, external_customer_id, external_subscription_id, plan, billing_cycle, status, current_period_end, last_event_created, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          randomId('sub'),
          input.userId,
          input.provider,
          input.externalCustomerId ?? null,
          input.externalSubscriptionId,
          input.plan,
          input.cycle,
          input.status,
          input.currentPeriodEnd ?? null,
          input.eventCreated ?? null,
          now,
          now
        )
        .run();
    }
  } else {
    await env.DB.prepare(
      `INSERT INTO subscriptions (id, user_id, provider, external_customer_id, external_subscription_id, plan, billing_cycle, status, current_period_end, last_event_created, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        randomId('sub'),
        input.userId,
        input.provider,
        input.externalCustomerId ?? null,
        input.plan,
        input.cycle,
        input.status,
        input.currentPeriodEnd ?? null,
        input.eventCreated ?? null,
        now,
        now
      )
      .run();
  }

  // Reconcile monitors if downgraded to Free (or Team -> Pocket) without deleting configs
  if (effectivePlan === 'free' || (effectivePlan === 'pocket' && currentPlan === 'team')) {
    await reconcilePlanDowngrade(env, input.userId, effectivePlan, now);
  }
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

  let beginRes: { shouldProcess: false } | { shouldProcess: true; rowId: string };
  try {
    beginRes = await beginWebhookEvent(env, 'dodo', eventId, eventType, rawBody);
  } catch (err) {
    return {
      ok: false,
      status: 500,
      message: `Failed to record webhook event: ${err instanceof Error ? err.message : 'DB error'}`,
    };
  }
  if (!beginRes.shouldProcess) {
    return { ok: true, status: 200, message: 'Duplicate event ignored', duplicate: true };
  }

  try {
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
      await markWebhookProcessed(env, beginRes.rowId);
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

    await markWebhookProcessed(env, beginRes.rowId);
    return { ok: true, status: 200, message: `Processed ${eventType}` };
  } catch (err) {
    await markWebhookFailed(env, beginRes.rowId, err);
    return {
      ok: false,
      status: 500,
      message: `Webhook fulfillment failed: ${err instanceof Error ? err.message : 'Internal error'}`,
    };
  }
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

function asStripeId(val: unknown): string {
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object' && 'id' in val && typeof (val as { id?: unknown }).id === 'string') {
    return (val as { id: string }).id;
  }
  return '';
}

function extractStripeSubscriptionId(eventType: string, obj: Record<string, unknown>): string {
  if (eventType.startsWith('customer.subscription.')) {
    return asStripeId(obj.id);
  }
  // Legacy invoice.subscription or checkout.session.subscription
  const direct = asStripeId(obj.subscription);
  if (direct) return direct;

  // Modern Stripe API (2025-03-31+ Basil): invoice.parent.subscription_details.subscription
  const parent = obj.parent as
    | { subscription_details?: { subscription?: unknown } }
    | undefined;
  const fromParent = asStripeId(parent?.subscription_details?.subscription);
  if (fromParent) return fromParent;

  // Fallback: invoice line item parent subscription_item_details or subscription
  const lines = obj.lines as
    | {
        data?: Array<{
          subscription?: unknown;
          parent?: { subscription_item_details?: { subscription?: unknown } };
        }>;
      }
    | undefined;
  const firstLine = lines?.data?.[0];
  const fromLineParent = asStripeId(firstLine?.parent?.subscription_item_details?.subscription);
  if (fromLineParent) return fromLineParent;
  const fromLine = asStripeId(firstLine?.subscription);
  if (fromLine) return fromLine;

  return '';
}

function extractStripePriceId(obj: Record<string, unknown>): string | undefined {
  const items = obj.items as { data?: Array<{ price?: { id?: string } }> } | undefined;
  const itemPrice = items?.data?.[0]?.price?.id;
  if (itemPrice) return String(itemPrice);

  const lines = obj.lines as
    | {
        data?: Array<{
          price?: { id?: string };
          pricing?: { price_details?: { price?: string } };
        }>;
      }
    | undefined;
  const firstLine = lines?.data?.[0];
  if (firstLine?.price?.id) return String(firstLine.price.id);
  if (firstLine?.pricing?.price_details?.price) {
    return String(firstLine.pricing.price_details.price);
  }
  return undefined;
}

function extractStripePeriodEnd(obj: Record<string, unknown>): number | null {
  if (typeof obj.current_period_end === 'number') return obj.current_period_end;
  const items = obj.items as { data?: Array<{ current_period_end?: number }> } | undefined;
  if (typeof items?.data?.[0]?.current_period_end === 'number') {
    return items.data[0].current_period_end;
  }
  const lines = obj.lines as { data?: Array<{ period?: { end?: number } }> } | undefined;
  if (typeof lines?.data?.[0]?.period?.end === 'number') {
    return lines.data[0].period.end;
  }
  return null;
}

function extractStripeMetadata(obj: Record<string, unknown>): Record<string, unknown> {
  const parentMeta = (
    (obj.parent as { subscription_details?: { metadata?: Record<string, unknown> } } | undefined)
      ?.subscription_details?.metadata || {}
  );
  const subDetailsMeta = (
    (obj.subscription_details as { metadata?: Record<string, unknown> } | undefined)?.metadata || {}
  );
  const objMeta = (obj.metadata || {}) as Record<string, unknown>;
  return { ...parentMeta, ...subDetailsMeta, ...objMeta };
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
  const eventCreated = typeof event.created === 'number' ? event.created : null;
  if (!eventId) {
    return { ok: false, status: 400, message: 'Missing Stripe event id' };
  }

  let beginRes: { shouldProcess: false } | { shouldProcess: true; rowId: string };
  try {
    beginRes = await beginWebhookEvent(env, 'stripe', eventId, eventType, rawBody);
  } catch (err) {
    return {
      ok: false,
      status: 500,
      message: `Failed to record webhook event: ${err instanceof Error ? err.message : 'DB error'}`,
    };
  }
  if (!beginRes.shouldProcess) {
    return { ok: true, status: 200, message: 'Duplicate event ignored', duplicate: true };
  }

  try {
    const dataWrapper = (event.data || {}) as Record<string, unknown>;
    const obj = (dataWrapper.object || {}) as Record<string, unknown>;
    const metadata = extractStripeMetadata(obj);

    const subId = extractStripeSubscriptionId(eventType, obj);
    const cusId = asStripeId(obj.customer) || undefined;

    // Prefer exact subscription ID lookup first, then fall back to customer ID
    type ExistingSubRow = {
      user_id: string;
      plan: PlanId;
      billing_cycle: BillingCycle;
      status: string;
      external_subscription_id: string | null;
      last_event_created: number | null;
    };

    let exactSub: ExistingSubRow | null = null;
    let existingSub: ExistingSubRow | null = null;
    if (subId) {
      exactSub = await env.DB.prepare(
        `SELECT user_id, plan, billing_cycle, status, external_subscription_id, last_event_created
         FROM subscriptions WHERE external_subscription_id = ? LIMIT 1`
      )
        .bind(subId)
        .first<ExistingSubRow>();
      existingSub = exactSub;
    }
    if (!existingSub && cusId) {
      existingSub = await env.DB.prepare(
        `SELECT user_id, plan, billing_cycle, status, external_subscription_id, last_event_created
         FROM subscriptions
         WHERE external_customer_id = ? AND provider = 'stripe'
         ORDER BY updated_at DESC LIMIT 1`
      )
        .bind(cusId)
        .first<ExistingSubRow>();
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
      await markWebhookProcessed(env, beginRes.rowId);
      return { ok: true, status: 200, message: 'No matching user found; event recorded' };
    }

    const fromPrice = resolvePlanFromPriceId(env, extractStripePriceId(obj));
    const plan: PlanId =
      fromPrice?.plan || (metadata.plan ? normalizePlan(metadata.plan) : existingSub?.plan || 'pocket');
    const cycle: BillingCycle =
      fromPrice?.cycle ||
      (metadata.billing_cycle ? normalizeCycle(metadata.billing_cycle) : existingSub?.billing_cycle || 'monthly');
    const periodEnd = extractStripePeriodEnd(obj);

    // Out-of-order / stale event protection for an existing subscription ID:
    // 1. A canceled Stripe subscription can never be resurrected by a late active/updated/paid event.
    // 2. Older event timestamps (event.created < last_event_created) for the same subscription are ignored.
    const isStaleForExactSub = (targetStatus: 'active' | 'past_due' | 'canceled' | 'trialing'): boolean => {
      if (!exactSub) return false;
      if (exactSub.status === 'canceled' && targetStatus !== 'canceled') {
        return true;
      }
      if (
        eventCreated !== null &&
        exactSub.last_event_created !== null &&
        eventCreated < exactSub.last_event_created
      ) {
        return true;
      }
      return false;
    };

    const effectiveSubId = subId || existingSub?.external_subscription_id || undefined;

    if (eventType === 'checkout.session.completed') {
      if (String(obj.payment_status || '') === 'unpaid') {
        await markWebhookProcessed(env, beginRes.rowId);
        return {
          ok: true,
          status: 200,
          message: 'Checkout session unpaid; awaiting async payment confirmation',
        };
      }
      if (isStaleForExactSub('active')) {
        await markWebhookProcessed(env, beginRes.rowId);
        return { ok: true, status: 200, message: 'Stale checkout event ignored for canceled subscription' };
      }
      await applyPlanChange(env, {
        userId,
        provider: 'stripe',
        plan,
        cycle,
        status: 'active',
        externalCustomerId: cusId,
        externalSubscriptionId: effectiveSubId,
        currentPeriodEnd: periodEnd,
        eventCreated,
      });
    } else if (eventType === 'checkout.session.async_payment_succeeded') {
      if (isStaleForExactSub('active')) {
        await markWebhookProcessed(env, beginRes.rowId);
        return { ok: true, status: 200, message: 'Stale async payment event ignored' };
      }
      await applyPlanChange(env, {
        userId,
        provider: 'stripe',
        plan,
        cycle,
        status: 'active',
        externalCustomerId: cusId,
        externalSubscriptionId: effectiveSubId,
        currentPeriodEnd: periodEnd,
        eventCreated,
      });
    } else if (eventType === 'checkout.session.async_payment_failed') {
      // Do NOT grant paid access if async checkout payment failed
      if (isStaleForExactSub('past_due')) {
        await markWebhookProcessed(env, beginRes.rowId);
        return { ok: true, status: 200, message: 'Stale async payment failed event ignored' };
      }
      await applyPlanChange(env, {
        userId,
        provider: 'stripe',
        plan,
        cycle,
        status: 'past_due',
        externalCustomerId: cusId,
        externalSubscriptionId: effectiveSubId,
        eventCreated,
      });
    } else if (
      eventType === 'customer.subscription.created' ||
      eventType === 'customer.subscription.updated'
    ) {
      const stripeStatus = String(obj.status || '');
      // Never grant paid entitlements for incomplete subscriptions awaiting initial payment
      if (stripeStatus === 'incomplete') {
        await markWebhookProcessed(env, beginRes.rowId);
        return {
          ok: true,
          status: 200,
          message: 'Subscription incomplete; awaiting payment confirmation',
        };
      }

      let mappedStatus: 'active' | 'past_due' | 'canceled' | 'trialing' | null = null;
      if (
        stripeStatus === 'canceled' ||
        stripeStatus === 'unpaid' ||
        stripeStatus === 'incomplete_expired' ||
        stripeStatus === 'paused'
      ) {
        mappedStatus = 'canceled';
      } else if (stripeStatus === 'past_due') {
        mappedStatus = 'past_due';
      } else if (stripeStatus === 'trialing') {
        mappedStatus = 'trialing';
      } else if (stripeStatus === 'active') {
        mappedStatus = 'active';
      }

      if (!mappedStatus) {
        await markWebhookProcessed(env, beginRes.rowId);
        return { ok: true, status: 200, message: `Ignored non-entitling subscription status: ${stripeStatus}` };
      }

      if (isStaleForExactSub(mappedStatus)) {
        await markWebhookProcessed(env, beginRes.rowId);
        return { ok: true, status: 200, message: 'Stale subscription event ignored' };
      }

      await applyPlanChange(env, {
        userId,
        provider: 'stripe',
        plan,
        cycle,
        status: mappedStatus,
        externalCustomerId: cusId,
        externalSubscriptionId: effectiveSubId,
        currentPeriodEnd: periodEnd,
        eventCreated,
      });
    } else if (eventType === 'customer.subscription.deleted') {
      await applyPlanChange(env, {
        userId,
        provider: 'stripe',
        plan,
        cycle,
        status: 'canceled',
        externalCustomerId: cusId,
        externalSubscriptionId: effectiveSubId,
        eventCreated,
      });
    } else if (eventType === 'invoice.paid' || eventType === 'invoice.payment_succeeded') {
      if (isStaleForExactSub('active')) {
        await markWebhookProcessed(env, beginRes.rowId);
        return { ok: true, status: 200, message: 'Stale invoice event ignored for canceled subscription' };
      }
      await applyPlanChange(env, {
        userId,
        provider: 'stripe',
        plan,
        cycle,
        status: 'active',
        externalCustomerId: cusId,
        externalSubscriptionId: effectiveSubId,
        currentPeriodEnd: periodEnd,
        eventCreated,
      });
    } else if (eventType === 'invoice.payment_failed') {
      if (isStaleForExactSub('past_due')) {
        await markWebhookProcessed(env, beginRes.rowId);
        return { ok: true, status: 200, message: 'Stale invoice failure ignored' };
      }
      await applyPlanChange(env, {
        userId,
        provider: 'stripe',
        plan,
        cycle,
        status: 'past_due',
        externalCustomerId: cusId,
        externalSubscriptionId: effectiveSubId,
        eventCreated,
      });
    } else if (
      eventType === 'charge.dispute.created' ||
      eventType === 'radar.early_fraud_warning.created'
    ) {
      await applyPlanChange(env, {
        userId,
        provider: 'stripe',
        plan,
        cycle,
        status: 'past_due',
        externalCustomerId: cusId,
        externalSubscriptionId: effectiveSubId,
        eventCreated,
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
          externalSubscriptionId: effectiveSubId,
          eventCreated,
        });
      }
    }

    await markWebhookProcessed(env, beginRes.rowId);
    return { ok: true, status: 200, message: `Processed ${eventType}` };
  } catch (err) {
    await markWebhookFailed(env, beginRes.rowId, err);
    return {
      ok: false,
      status: 500,
      message: `Webhook fulfillment failed: ${err instanceof Error ? err.message : 'Internal error'}`,
    };
  }
}
