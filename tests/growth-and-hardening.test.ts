import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestEnv, req, signupUser } from './helpers/d1-mock';
import { app } from '../src/index';
import { hmacSha256Hex } from '../src/security';
import { runScheduledChecks } from '../src/monitor-engine';
import {
  buildUnsubscribeUrl,
  runLifecycleEmailChecks,
  sendLifecycleEmail,
} from '../src/lifecycle';
import type { MonitorRow } from '../src/types';

afterEach(() => {
  vi.restoreAllMocks();
});

function getSetCookies(headers: Headers): string[] {
  const h = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === 'function') {
    return h.getSetCookie();
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

async function sendSignedStripeEvent(
  env: ReturnType<typeof createTestEnv>,
  event: Record<string, unknown>
): Promise<Response> {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify(event);
  const sig = await hmacSha256Hex(env.STRIPE_WEBHOOK_SECRET!, `${ts}.${body}`);
  return req(env, '/api/webhooks/stripe', {
    method: 'POST',
    headers: { 'stripe-signature': `t=${ts},v1=${sig}` },
    body,
  });
}

describe('P0 Stripe Hardening: Retryable Webhooks, Unpaid Gating, Modern Invoices, Out-of-Order & Downgrade', () => {
  it('makes webhook deduplication retry-safe after transient D1 failure', async () => {
    const env = createTestEnv({ BILLING_PROVIDER: 'stripe' });
    const { cookie, user } = await signupUser(env);

    // Inject transient D1 failure on the first UPDATE users call
    const origPrepare = env.DB.prepare.bind(env.DB);
    let failOnce = true;
    vi.spyOn(env.DB, 'prepare').mockImplementation((sql: string) => {
      if (failOnce && sql.includes('UPDATE users SET plan =')) {
        failOnce = false;
        return {
          bind: () => ({
            run: async () => {
              throw new Error('Simulated transient D1 write failure');
            },
          }),
        } as unknown as D1PreparedStatement;
      }
      return origPrepare(sql);
    });

    const event = {
      id: 'evt_retry_001',
      type: 'checkout.session.completed',
      created: 1_750_000_100,
      data: {
        object: {
          id: 'cs_retry_1',
          payment_status: 'paid',
          subscription: 'sub_retry_1',
          customer: 'cus_retry_1',
          client_reference_id: user.id,
          metadata: { user_id: user.id, plan: 'pocket', billing_cycle: 'monthly' },
        },
      },
    };

    // 1st attempt fails transiently -> returns 500, marks webhook_events status='failed'
    const first = await sendSignedStripeEvent(env, event);
    expect(first.status).toBe(500);

    const whRowAfterFail = await origPrepare(
      `SELECT status, error_message FROM webhook_events WHERE event_id = ?`
    )
      .bind('evt_retry_001')
      .first<{ status: string; error_message: string | null }>();
    expect(whRowAfterFail?.status).toBe('failed');
    expect(whRowAfterFail?.error_message).toContain('Simulated transient D1 write failure');

    // User is still free
    const me1 = (await (await req(env, '/api/auth/me', { headers: { Cookie: cookie } })).json()) as {
      user: { plan: string };
    };
    expect(me1.user.plan).toBe('free');

    // 2nd attempt (Stripe retry with same event_id) succeeds and fulfills plan!
    const retry = await sendSignedStripeEvent(env, event);
    expect(retry.status).toBe(200);
    const retryData = (await retry.json()) as { ok: boolean; duplicate: boolean };
    expect(retryData.ok).toBe(true);
    expect(retryData.duplicate).toBe(false);

    const me2 = (await (await req(env, '/api/auth/me', { headers: { Cookie: cookie } })).json()) as {
      user: { plan: string };
    };
    expect(me2.user.plan).toBe('pocket');

    // 3rd attempt is now properly ignored as a processed duplicate
    const dup = await sendSignedStripeEvent(env, event);
    expect(dup.status).toBe(200);
    expect(((await dup.json()) as { duplicate: boolean }).duplicate).toBe(true);
  });

  it('never grants paid entitlements for incomplete, incomplete_expired, paused, unpaid, or failed first async checkout', async () => {
    const env = createTestEnv({ BILLING_PROVIDER: 'stripe' });
    const { cookie, user } = await signupUser(env);

    for (const badStatus of ['incomplete', 'incomplete_expired', 'paused', 'unpaid']) {
      const res = await sendSignedStripeEvent(env, {
        id: `evt_bad_${badStatus}`,
        type: 'customer.subscription.created',
        created: 1_750_000_200,
        data: {
          object: {
            id: `sub_${badStatus}`,
            customer: 'cus_unpaid_1',
            status: badStatus,
            metadata: { user_id: user.id, plan: 'team', billing_cycle: 'monthly' },
          },
        },
      });
      expect(res.status).toBe(200);

      const me = (await (await req(env, '/api/auth/me', { headers: { Cookie: cookie } })).json()) as {
        user: { plan: string };
      };
      expect(me.user.plan, `Status ${badStatus} must not grant paid plan`).toBe('free');
    }

    // Async payment failed on first checkout MUST NOT upgrade Free user
    const asyncFail = await sendSignedStripeEvent(env, {
      id: 'evt_async_fail_first',
      type: 'checkout.session.async_payment_failed',
      created: 1_750_000_250,
      data: {
        object: {
          id: 'cs_async_fail',
          subscription: 'sub_async_fail',
          customer: 'cus_unpaid_1',
          client_reference_id: user.id,
          metadata: { user_id: user.id, plan: 'team', billing_cycle: 'monthly' },
        },
      },
    });
    expect(asyncFail.status).toBe(200);
    const meAfterFail = (await (await req(env, '/api/auth/me', { headers: { Cookie: cookie } })).json()) as {
      user: { plan: string };
    };
    expect(meAfterFail.user.plan).toBe('free');
  });

  it('handles modern invoice.parent.subscription_details.subscription, invoice.payment_succeeded, and rejects stale resurrection events', async () => {
    const env = createTestEnv({ BILLING_PROVIDER: 'stripe' });
    const { cookie, user } = await signupUser(env);

    // Activate subscription via modern Basil invoice.payment_succeeded
    const invRes = await sendSignedStripeEvent(env, {
      id: 'evt_modern_inv_1',
      type: 'invoice.payment_succeeded',
      created: 1_750_001_000,
      data: {
        object: {
          id: 'in_modern_1',
          customer: 'cus_modern_1',
          parent: {
            subscription_details: {
              subscription: 'sub_modern_1',
              metadata: { user_id: user.id, plan: 'pocket', billing_cycle: 'yearly' },
            },
          },
          lines: {
            data: [
              {
                period: { end: 1_780_000_000 },
                pricing: { price_details: { price: env.STRIPE_PRICE_POCKET_YEARLY } },
              },
            ],
          },
        },
      },
    });
    expect(invRes.status).toBe(200);

    const subRow = await env.DB.prepare(
      'SELECT external_subscription_id, plan, billing_cycle, status FROM subscriptions WHERE user_id = ?'
    )
      .bind(user.id)
      .first<{ external_subscription_id: string; plan: string; billing_cycle: string; status: string }>();
    expect(subRow?.external_subscription_id).toBe('sub_modern_1');
    expect(subRow?.plan).toBe('pocket');
    expect(subRow?.billing_cycle).toBe('yearly');
    expect(subRow?.status).toBe('active');

    // Cancel subscription
    await sendSignedStripeEvent(env, {
      id: 'evt_modern_del_1',
      type: 'customer.subscription.deleted',
      created: 1_750_002_000,
      data: {
        object: {
          id: 'sub_modern_1',
          customer: 'cus_modern_1',
          status: 'canceled',
        },
      },
    });

    const meCanceled = (await (await req(env, '/api/auth/me', { headers: { Cookie: cookie } })).json()) as {
      user: { plan: string };
    };
    expect(meCanceled.user.plan).toBe('free');

    // Stale/out-of-order active event for the SAME canceled subscription MUST NOT resurrect paid access
    const staleRes = await sendSignedStripeEvent(env, {
      id: 'evt_stale_resurrect_1',
      type: 'customer.subscription.updated',
      created: 1_750_001_500,
      data: {
        object: {
          id: 'sub_modern_1',
          customer: 'cus_modern_1',
          status: 'active',
          metadata: { user_id: user.id, plan: 'pocket', billing_cycle: 'yearly' },
        },
      },
    });
    expect(staleRes.status).toBe(200);
    expect(((await staleRes.json()) as { message: string }).message).toContain('Stale');

    const meStillFree = (await (await req(env, '/api/auth/me', { headers: { Cookie: cookie } })).json()) as {
      user: { plan: string };
    };
    expect(meStillFree.user.plan).toBe('free');
  });

  it('routes active paid Stripe subscribers to Customer Portal instead of creating duplicate Checkout sessions', async () => {
    const env = createTestEnv({ BILLING_PROVIDER: 'stripe' });
    const { cookie, user } = await signupUser(env);

    // Activate Pocket via webhook so customer ID + active subscription exist
    await sendSignedStripeEvent(env, {
      id: 'evt_active_portal_1',
      type: 'checkout.session.completed',
      created: 1_750_003_000,
      data: {
        object: {
          id: 'cs_act_1',
          payment_status: 'paid',
          subscription: 'sub_act_1',
          customer: 'cus_act_1',
          client_reference_id: user.id,
          metadata: { user_id: user.id, plan: 'pocket', billing_cycle: 'monthly' },
        },
      },
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ url: 'https://billing.stripe.com/p/session/portal_switch' }), {
        status: 200,
      })
    );

    const res = await req(env, '/api/billing/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ plan: 'team', cycle: 'monthly' }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { url: string; redirectedToPortal?: boolean };
    expect(data.redirectedToPortal).toBe(true);
    expect(data.url).toContain('billing.stripe.com');
    // Confirmed it called billing_portal/sessions, NOT checkout/sessions
    expect(String(fetchSpy.mock.calls[0][0])).toContain('/v1/billing_portal/sessions');
  });

  it('reconciles downgrade to Free by pausing monitors over 3 and normalizing intervals to 300s without deleting configs', async () => {
    const env = createTestEnv({ BILLING_PROVIDER: 'stripe' });
    const { cookie, user } = await signupUser(env, { plan: 'pocket' });

    // Create 5 active 60-second monitors on Pocket
    const createdIds: string[] = [];
    for (let i = 1; i <= 5; i++) {
      const r = await req(env, '/api/monitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          name: `Mon ${i}`,
          url: `https://mon${i}.example.com/health`,
          interval_seconds: 60,
          json_path: 'ok',
          json_expected: 'true',
        }),
      });
      expect(r.status).toBe(201);
      const body = (await r.json()) as { monitor: { id: string } };
      createdIds.push(body.monitor.id);
    }

    // Downgrade to Free via subscription deletion webhook
    await sendSignedStripeEvent(env, {
      id: 'evt_downgrade_1',
      type: 'customer.subscription.deleted',
      created: 1_750_004_000,
      data: {
        object: {
          id: 'sub_down_1',
          customer: 'cus_down_1',
          metadata: { user_id: user.id, plan: 'pocket', billing_cycle: 'monthly' },
        },
      },
    });

    const mons = (
      await env.DB.prepare('SELECT * FROM monitors WHERE user_id = ? ORDER BY created_at ASC, id ASC')
        .bind(user.id)
        .all<MonitorRow>()
    ).results;

    // All 5 configs preserved (nothing deleted)
    expect(mons).toHaveLength(5);
    // Every monitor interval normalized to 300s
    for (const m of mons) {
      expect(m.interval_seconds).toBe(300);
      expect(m.json_path).toBe('ok'); // config preserved
    }
    // Exactly 3 active, 2 paused
    const activeCount = mons.filter((m) => m.is_active === 1).length;
    const pausedMons = mons.filter((m) => m.is_active === 0 && m.status === 'paused');
    expect(activeCount).toBe(3);
    expect(pausedMons).toHaveLength(2);

    // Attempting to resume a 4th paused monitor while on Free is blocked (403)
    const resumeBlocked = await req(env, `/api/monitors/${pausedMons[0].id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ is_active: true }),
    });
    expect(resumeBlocked.status).toBe(403);
  });
});

describe('P0 Cron Drift Grace Window & Capacity', () => {
  it('honors 5-second cron grace window and handles >50 due monitors per tick', async () => {
    const env = createTestEnv();
    const { user } = await signupUser(env, { plan: 'team' });

    const nowSec = 1_760_000_000;
    // Insert 55 monitors: 54 due now, 1 due in +4s (inside grace), and 1 due in +20s (outside grace)
    for (let i = 0; i < 54; i++) {
      await env.DB.prepare(
        `INSERT INTO monitors (id, user_id, name, url, method, expected_status, headers_json, interval_seconds, timeout_ms, check_ssl, failure_threshold, cooldown_seconds, is_active, status, consecutive_failures, next_check_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'GET', 200, '{}', 60, 10000, 0, 2, 300, 1, 'pending', 0, ?, ?, ?)`
      )
        .bind(`mon_cap_${i}`, user.id, `Cap ${i}`, `https://cap${i}.example.com`, nowSec - 1, nowSec, nowSec)
        .run();
    }
    // Inside 5s grace window (+4s)
    await env.DB.prepare(
      `INSERT INTO monitors (id, user_id, name, url, method, expected_status, headers_json, interval_seconds, timeout_ms, check_ssl, failure_threshold, cooldown_seconds, is_active, status, consecutive_failures, next_check_at, created_at, updated_at)
       VALUES (?, ?, 'Grace Monitor', 'https://grace.example.com', 'GET', 200, '{}', 60, 10000, 0, 2, 300, 1, 'pending', 0, ?, ?, ?)`
    )
      .bind('mon_grace', user.id, nowSec + 4, nowSec, nowSec)
      .run();
    // Outside 5s grace window (+20s)
    await env.DB.prepare(
      `INSERT INTO monitors (id, user_id, name, url, method, expected_status, headers_json, interval_seconds, timeout_ms, check_ssl, failure_threshold, cooldown_seconds, is_active, status, consecutive_failures, next_check_at, created_at, updated_at)
       VALUES (?, ?, 'Future Monitor', 'https://future.example.com', 'GET', 200, '{}', 60, 10000, 0, 2, 300, 1, 'pending', 0, ?, ?, ?)`
    )
      .bind('mon_future', user.id, nowSec + 20, nowSec, nowSec)
      .run();

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response('ok', { status: 200 })
    );

    const summary = await runScheduledChecks(env, nowSec);
    // 54 due + 1 in 5s grace window = 55 (> old 50 cap), future monitor skipped
    expect(summary.checked).toBe(55);
    expect(summary.up).toBe(55);

    const futureRow = await env.DB.prepare('SELECT status FROM monitors WHERE id = ?')
      .bind('mon_future')
      .first<{ status: string }>();
    expect(futureRow?.status).toBe('pending');
  });
});

describe('P0/P1 Purchase Intent, Live Ping Onboarding, SEO Routes, Tools & PLG Loops', () => {
  it('preserves ?plan=&period=&prefill_url= across /signup, /login, and Google OAuth', async () => {
    const env = createTestEnv({
      GOOGLE_CLIENT_ID: 'gid.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'gsecret',
    });

    // Signup page preserves plan, period, prefill_url on Google link, login link, and JS redirect
    const signupRes = await req(
      env,
      '/signup?plan=pocket&period=yearly&prefill_url=https://api.myapp.com/health'
    );
    expect(signupRes.status).toBe(200);
    const signupHtml = await signupRes.text();
    expect(signupHtml).toContain('Selected plan: POCKET ($48/year)');
    expect(signupHtml).toContain('https://api.myapp.com/health');
    expect(signupHtml).toContain('/api/auth/google?plan=pocket&amp;period=yearly');
    expect(signupHtml).toContain('/login?plan=pocket&amp;period=yearly');
    expect(signupHtml).toContain('/app?plan=pocket&period=yearly&prefill_url=https%3A%2F%2Fapi.myapp.com%2Fhealth#billing');

    // Google OAuth start stores cp_oauth_next cookie and callback redirects to it
    const startOauth = await req(
      env,
      '/api/auth/google?plan=team&period=yearly&prefill_url=https://status.myapp.com'
    );
    expect(startOauth.status).toBe(302);
    const loc = startOauth.headers.get('location') || '';
    const state = new URL(loc).searchParams.get('state')!;
    const setCookies = getSetCookies(startOauth.headers);
    const cookieHeader = setCookies.map((c: string) => c.split(';')[0]).join('; ');
    expect(cookieHeader).toContain('cp_oauth_state=');
    expect(cookieHeader).toContain('cp_oauth_next=');

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            sub: 'goog_intent_1',
            email: 'buyer@myapp.com',
            email_verified: true,
            name: 'Buyer',
          }),
          { status: 200 }
        )
      );

    const cb = await req(env, `/api/auth/google/callback?code=ok&state=${state}`, {
      headers: { Cookie: cookieHeader },
    });
    expect(cb.status).toBe(302);
    expect(cb.headers.get('location')).toBe(
      '/app?plan=team&period=yearly&prefill_url=https%3A%2F%2Fstatus.myapp.com%2F#billing'
    );

    // Open redirect attempt on next parameter is rejected (sanitized to /app)
    const evilStart = await req(env, '/api/auth/google?next=https://evil.com/phish');
    const evilCookies = getSetCookies(evilStart.headers).join('; ');
    expect(evilCookies).not.toContain('evil.com');
  });

  it('serves /robots.txt, /sitemap.xml, /og.svg, all 4 SEO/tool pages, and clickable PLG referrals', async () => {
    const env = createTestEnv();

    const robots = await req(env, '/robots.txt');
    expect(robots.status).toBe(200);
    expect(robots.headers.get('content-type')).toContain('text/plain');
    const robotsTxt = await robots.text();
    expect(robotsTxt).toContain('Sitemap: https://codepocket.dev/sitemap.xml');

    const sitemap = await req(env, '/sitemap.xml');
    expect(sitemap.status).toBe(200);
    expect(sitemap.headers.get('content-type')).toContain('application/xml');
    const xml = await sitemap.text();
    expect(xml).toContain('https://codepocket.dev/vs/uptimerobot');
    expect(xml).toContain('https://codepocket.dev/vs/betterstack');
    expect(xml).toContain('https://codepocket.dev/tools/ssl-checker');
    expect(xml).toContain('https://codepocket.dev/tools/api-latency-test');

    const og = await req(env, '/og.svg');
    expect(og.status).toBe(200);
    expect(og.headers.get('content-type')).toContain('image/svg+xml');
    expect(await og.text()).toContain('25 Uptime');

    for (const [path, expectedSnippet] of [
      ['/vs/uptimerobot', 'CodePocket vs UptimeRobot'],
      ['/vs/betterstack', 'Better Stack'],
      ['/tools/ssl-checker', 'Free HTTPS'],
      ['/tools/api-latency-test', 'API Latency'],
    ] as const) {
      const r = await req(env, path);
      expect(r.status, `Expected 200 on ${path}`).toBe(200);
      const html = await r.text();
      expect(html).toContain(expectedSnippet);
      expect(html).toContain(`rel="canonical" href="https://codepocket.dev${path}"`);
      expect(html).toContain('property="og:image" content="https://codepocket.dev/og.svg"');
    }

    // Dashboard uses clickable referral badge Markdown and no 30s option
    const { cookie } = await signupUser(env, { plan: 'pocket' });
    const dashHtml = await (await req(env, '/app', { headers: { Cookie: cookie } })).text();
    expect(dashHtml).toContain('https://codepocket.dev/?ref=badge');
    expect(dashHtml).not.toContain('30 sec (Team)');

    // Public status page includes tracked ?ref=status referral link
    await req(env, '/api/status-pages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ title: 'Demo Status', slug: 'demo-ref', monitor_ids: [] }),
    });
    const spHtml = await (await req(env, '/status/demo-ref')).text();
    expect(spHtml).toContain('?ref=status');
    expect(spHtml).toContain('noindex');
  });

  it('runs SSRF-safe /api/public/ssl-check and /api/public/api-test endpoints accurately', async () => {
    const env = createTestEnv();

    // SSRF blocked on both public tools
    expect(
      (
        await req(env, '/api/public/ssl-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: 'https://127.0.0.1/secret' }),
        })
      ).status
    ).toBe(400);
    expect(
      (
        await req(env, '/api/public/api-test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: 'http://169.254.169.254/latest' }),
        })
      ).status
    ).toBe(400);

    // Valid SSL check inspects security headers
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('ok', {
        status: 200,
        headers: {
          'strict-transport-security': 'max-age=31536000',
          'x-content-type-options': 'nosniff',
        },
      })
    );
    const sslRes = await req(env, '/api/public/ssl-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'example.com' }),
    });
    expect(sslRes.status).toBe(200);
    const sslData = (await sslRes.json()) as { https_ok: boolean; score: string; url: string };
    expect(sslData.https_ok).toBe(true);
    expect(sslData.url).toBe('https://example.com/');
    expect(sslData.score).toBe('2/5');

    // Valid API latency + JSON path assertion tester catches db.ok=false behind HTTP 200
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'ok', db: { ok: false } }), { status: 200 })
    );
    const apiRes = await req(env, '/api/public/api-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://api.example.com/health',
        expected_status: 200,
        json_path: 'db.ok',
        json_expected: 'true',
      }),
    });
    expect(apiRes.status).toBe(200);
    const apiData = (await apiRes.json()) as {
      status: string;
      status_code: number;
      json_extracted: string;
      error_message: string;
    };
    expect(apiData.status).toBe('down');
    expect(apiData.status_code).toBe(200);
    expect(apiData.json_extracted).toBe('false');
    expect(apiData.error_message).toContain('expected "true"');
  });
});

describe('P1 Lifecycle Emails & Deduplication', () => {
  it('no-ops gracefully without RESEND_API_KEY, deduplicates per user/template, and respects unsubscribe', async () => {
    // 1. No-op when RESEND_API_KEY is missing
    const noKeyEnv = createTestEnv({ RESEND_API_KEY: '' });
    const { user: u0 } = await signupUser(noKeyEnv);
    const noOp = await sendLifecycleEmail(noKeyEnv, u0, 'welcome');
    expect(noOp.sent).toBe(false);
    expect(noOp.reason).toBe('missing_api_key');

    // 2. Welcome email sent via ctx.waitUntil on signup and strictly deduplicated
    const env = createTestEnv({ RESEND_API_KEY: 're_live_mock' });
    const sentSubjects: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const parsed = JSON.parse(String(init?.body || '{}')) as { subject?: string };
      if (parsed.subject) sentSubjects.push(parsed.subject);
      return new Response(JSON.stringify({ id: 'em_lc_1' }), { status: 200 });
    });

    const waitPromises: Promise<unknown>[] = [];
    const mockCtx = {
      waitUntil: (p: Promise<unknown>) => {
        waitPromises.push(p);
      },
      passThroughOnException: () => {},
    } as unknown as ExecutionContext;

    const signupHttpRes = await app.fetch(
      new Request('https://codepocket.dev/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'lifecycle@example.com',
          password: 'SuperSecure123!',
          name: 'Lifecycle Founder',
        }),
      }),
      env,
      mockCtx
    );
    expect(signupHttpRes.status).toBe(201);
    const { user } = (await signupHttpRes.json()) as {
      user: { id: string; email: string; name: string };
    };
    await Promise.all(waitPromises);
    expect(sentSubjects).toHaveLength(1);
    expect(sentSubjects[0]).toContain('one URL to watch');

    // Second welcome email call for same user is strictly deduplicated
    const dupWelcome = await sendLifecycleEmail(env, user, 'welcome');
    expect(dupWelcome.sent).toBe(false);
    expect(dupWelcome.reason).toBe('already_sent');
    expect(sentSubjects).toHaveLength(1);

    // 3. Cron triggers 24h no-monitor nudge once for users >24h old with 0 monitors
    const nowSec = Math.floor(Date.now() / 1000);
    await env.DB.prepare('UPDATE users SET created_at = ? WHERE id = ?')
      .bind(nowSec - 90000, user.id)
      .run();

    const cron1 = await runLifecycleEmailChecks(env, nowSec);
    expect(cron1.noMonitorSent).toBe(1);
    expect(cron1.recoveryUpsellSent).toBe(0);

    // Running cron again MUST NOT spam the same user
    const cron2 = await runLifecycleEmailChecks(env, nowSec + 60);
    expect(cron2.noMonitorSent).toBe(0);

    // 4. Incident-recovered upsell triggers 24h after resolved incident on Free account
    await env.DB.prepare(
      `INSERT INTO monitors (id, user_id, name, url, method, expected_status, headers_json, interval_seconds, timeout_ms, check_ssl, failure_threshold, cooldown_seconds, is_active, status, consecutive_failures, next_check_at, created_at, updated_at)
       VALUES ('mon_lc_1', ?, 'App', 'https://app.example.com', 'GET', 200, '{}', 300, 10000, 0, 2, 300, 1, 'up', 0, ?, ?, ?)`
    )
      .bind(user.id, nowSec, nowSec, nowSec)
      .run();
    await env.DB.prepare(
      `INSERT INTO incidents (id, monitor_id, user_id, status, cause, started_at, resolved_at, duration_seconds)
       VALUES ('inc_lc_1', 'mon_lc_1', ?, 'resolved', 'HTTP 502', ?, ?, 300)`
    )
      .bind(user.id, nowSec - 90300, nowSec - 90000)
      .run();

    const cron3 = await runLifecycleEmailChecks(env, nowSec);
    expect(cron3.recoveryUpsellSent).toBe(1);

    // 5. Unsubscribe link opts user out and suppresses future lifecycle emails
    const unsubUrl = await buildUnsubscribeUrl(env, user.id);
    const unsubRes = await req(env, unsubUrl);
    expect(unsubRes.status).toBe(200);
    expect(await unsubRes.text()).toContain('Unsubscribed');

    const afterUnsub = await sendLifecycleEmail(env, user, 'monitor_limit_hit');
    expect(afterUnsub.sent).toBe(false);
    expect(afterUnsub.reason).toBe('opted_out');
  });
});
