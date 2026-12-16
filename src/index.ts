import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type {
  AlertChannelRow,
  AppVariables,
  BillingCycle,
  ChannelType,
  CheckRunRow,
  Env,
  IncidentRow,
  MonitorMethod,
  MonitorRow,
  PlanId,
  StatusPageRow,
} from './types';
import { getPlanLimits, PLANS } from './plans';
import {
  randomId,
  randomToken,
  sanitizeSlug,
  timingSafeEqual,
  validateExternalUrl,
} from './security';
import {
  authenticateUser,
  createSession,
  destroySession,
  optionalAuth,
  registerUser,
  requireAuth,
  upsertGoogleUser,
} from './auth';
import {
  executeProbe,
  extractJsonPath,
  getMonitorStats,
  runCheckForMonitor,
  runScheduledChecks,
} from './monitor-engine';
import { maskChannelConfig, sendTestAlert, validateChannelConfig } from './alerts';
import { buildMonitorBadgeSvg } from './badges';
import {
  applyPlanChange,
  createBillingPortalSession,
  createCheckoutSession,
  getBillingProvider,
  processDodoWebhook,
  processStripeWebhook,
} from './billing';
import { renderLandingPage } from './views/landing';
import {
  buildAppNextUrl,
  parseAuthIntent,
  renderAuthPage,
  sanitizeInternalNextPath,
} from './views/auth';
import { renderPrivacyPage, renderTermsPage } from './views/legal';
import { renderPublicStatusPage, type StatusPageMonitorView } from './views/status-page';
import { renderDashboardPage } from './views/dashboard';
import {
  buildOgCardSvg,
  renderApiLatencyTestPage,
  renderSslCheckerPage,
  renderVsBetterStackPage,
  renderVsUptimeRobotPage,
} from './views/seo';
import {
  runLifecycleEmailChecks,
  sendLifecycleEmail,
  verifyUnsubscribeSignature,
} from './lifecycle';

function waitUntilSafe(
  c: { executionCtx: { waitUntil(promise: Promise<unknown>): void } },
  fn: () => Promise<unknown>
): void {
  let ctx: { waitUntil(promise: Promise<unknown>): void } | undefined;
  try {
    ctx = c.executionCtx;
  } catch {
    ctx = undefined;
  }
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(fn().catch(() => {}));
  }
}

export const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// Baseline security headers
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!c.req.path.startsWith('/badge/')) {
    c.header('X-Frame-Options', 'SAMEORIGIN');
  }
});

// Health check
app.get('/health', (c) => {
  return c.json({
    ok: true,
    service: 'codepocket',
    billing_provider: getBillingProvider(c.env),
    timestamp: new Date().toISOString(),
  });
});

// ========================
// SEO CRAWL, OG ASSET & PUBLIC HTML PAGES
// ========================

app.get('/robots.txt', (c) => {
  const origin = (c.env.APP_URL || 'https://codepocket.dev').replace(/\/$/, '');
  const body = `User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`;
  c.header('Content-Type', 'text/plain; charset=utf-8');
  c.header('Cache-Control', 'public, max-age=3600');
  return c.body(body, 200);
});

app.get('/sitemap.xml', (c) => {
  const origin = (c.env.APP_URL || 'https://codepocket.dev').replace(/\/$/, '');
  const paths = [
    '/',
    '/vs/uptimerobot',
    '/vs/betterstack',
    '/tools/ssl-checker',
    '/tools/api-latency-test',
    '/terms',
    '/privacy',
  ];
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    paths.map((p) => `  <url>\n    <loc>${origin}${p}</loc>\n  </url>`).join('\n') +
    `\n</urlset>\n`;
  c.header('Content-Type', 'application/xml; charset=utf-8');
  c.header('Cache-Control', 'public, max-age=3600');
  return c.body(xml, 200);
});

app.get('/og.svg', (c) => {
  c.header('Content-Type', 'image/svg+xml; charset=utf-8');
  c.header('Cache-Control', 'public, max-age=86400');
  return c.body(buildOgCardSvg(), 200);
});

app.get('/', optionalAuth, (c) => {
  return c.html(renderLandingPage(c.get('user')));
});

app.get('/vs/uptimerobot', optionalAuth, (c) => {
  return c.html(renderVsUptimeRobotPage(c.get('user')));
});

app.get('/vs/betterstack', optionalAuth, (c) => {
  return c.html(renderVsBetterStackPage(c.get('user')));
});

app.get('/tools/ssl-checker', optionalAuth, (c) => {
  return c.html(renderSslCheckerPage(c.get('user')));
});

app.get('/tools/api-latency-test', optionalAuth, (c) => {
  return c.html(renderApiLatencyTestPage(c.get('user')));
});

app.get('/login', optionalAuth, (c) => {
  const intent = parseAuthIntent({
    plan: c.req.query('plan'),
    period: c.req.query('period'),
    cycle: c.req.query('cycle'),
    prefill_url: c.req.query('prefill_url'),
    prefill_status: c.req.query('prefill_status'),
  });
  if (c.get('user')) return c.redirect(buildAppNextUrl(intent));
  const googleEnabled = Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET);
  return c.html(
    renderAuthPage('login', intent.plan, {
      googleEnabled,
      errorMessage: c.req.query('error'),
      intent,
    })
  );
});

app.get('/signup', optionalAuth, (c) => {
  const intent = parseAuthIntent({
    plan: c.req.query('plan'),
    period: c.req.query('period'),
    cycle: c.req.query('cycle'),
    prefill_url: c.req.query('prefill_url'),
    prefill_status: c.req.query('prefill_status'),
  });
  if (c.get('user')) return c.redirect(buildAppNextUrl(intent));
  const googleEnabled = Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET);
  return c.html(
    renderAuthPage('signup', intent.plan, {
      googleEnabled,
      errorMessage: c.req.query('error'),
      intent,
    })
  );
});

app.get('/terms', optionalAuth, (c) => {
  return c.html(renderTermsPage(c.get('user')));
});

app.get('/privacy', optionalAuth, (c) => {
  return c.html(renderPrivacyPage(c.get('user')));
});

app.get('/app', optionalAuth, (c) => {
  const user = c.get('user');
  if (!user) return c.redirect('/login');
  return c.html(renderDashboardPage(user, getBillingProvider(c.env)));
});

// ========================
// PUBLIC STATUS PAGE & SVG BADGES
// ========================

app.get('/status/:slug', async (c) => {
  const slug = sanitizeSlug(c.req.param('slug') || '');
  if (!slug) return c.text('Status page not found', 404);

  const page = await c.env.DB.prepare(
    `SELECT * FROM status_pages WHERE slug = ? AND is_public = 1`
  )
    .bind(slug)
    .first<StatusPageRow>();

  if (!page) {
    return c.html(
      `<!doctype html><html><body style="font-family:sans-serif;padding:48px;text-align:center;"><h1>404 — Status page not found</h1><p><a href="/">Back to CodePocket</a></p></body></html>`,
      404
    );
  }

  let monitorIds: string[] = [];
  try {
    monitorIds = JSON.parse(page.monitor_ids_json || '[]');
  } catch {
    monitorIds = [];
  }

  const views: StatusPageMonitorView[] = [];
  const validMonitorIds: string[] = [];

  for (const id of monitorIds) {
    const mon = await c.env.DB.prepare(
      `SELECT * FROM monitors WHERE id = ? AND user_id = ?`
    )
      .bind(id, page.user_id)
      .first<MonitorRow>();
    if (mon) {
      validMonitorIds.push(mon.id);
      const stats = await getMonitorStats(c.env, mon.id);
      views.push({ monitor: mon, stats });
    }
  }

  let incidents: Array<IncidentRow & { monitor_name: string }> = [];
  if (validMonitorIds.length > 0) {
    const placeholders = validMonitorIds.map(() => '?').join(',');
    const incRes = await c.env.DB.prepare(
      `SELECT i.*, m.name AS monitor_name
       FROM incidents i
       INNER JOIN monitors m ON m.id = i.monitor_id
       WHERE i.monitor_id IN (${placeholders})
       ORDER BY i.started_at DESC
       LIMIT 20`
    )
      .bind(...validMonitorIds)
      .all<IncidentRow & { monitor_name: string }>();
    incidents = incRes.results || [];
  }

  return c.html(renderPublicStatusPage(page, views, incidents));
});

app.get('/badge/:file', async (c) => {
  const file = c.req.param('file') || '';
  if (!file.endsWith('.svg')) {
    return c.text('Not found', 404);
  }
  const monitorId = file.slice(0, -4);
  const customLabel = c.req.query('label')?.slice(0, 32);

  const mon = await c.env.DB.prepare(
    `SELECT m.*, u.plan AS user_plan
     FROM monitors m
     INNER JOIN users u ON u.id = m.user_id
     WHERE m.id = ?`
  )
    .bind(monitorId)
    .first<MonitorRow & { user_plan: PlanId }>();

  c.header('Content-Type', 'image/svg+xml; charset=utf-8');
  c.header('Cache-Control', 'public, max-age=60');

  if (!mon) {
    return c.body(buildMonitorBadgeSvg('unknown', null, customLabel), 404);
  }

  const stats = await getMonitorStats(c.env, mon.id);
  const label = customLabel || mon.name.slice(0, 24) || 'uptime';
  const svg = buildMonitorBadgeSvg(mon.status, stats.uptime30d, label);
  return c.body(svg, 200);
});

// ========================
// PUBLIC LIVE PING ENDPOINT
// ========================

app.post('/api/public/ping', async (c) => {
  let body: { url?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const validation = validateExternalUrl(body.url || '');
  if (!validation.ok) {
    return c.json({ error: validation.error }, 400);
  }

  const targetUrl = validation.normalizedUrl!;
  const isHttps = targetUrl.startsWith('https://');
  const result = await executeProbe({
    url: targetUrl,
    method: 'GET',
    expectedStatus: 200,
    timeoutMs: 8000,
    checkSsl: isHttps,
  });

  // For public ping, any 2xx/3xx is considered reachable "up"
  const reachable =
    result.statusCode !== null && result.statusCode >= 200 && result.statusCode < 400;

  return c.json({
    url: targetUrl,
    status: reachable ? 'up' : 'down',
    status_code: result.statusCode,
    latency_ms: result.latencyMs,
    ssl_ok: result.sslOk,
    error_message: reachable ? null : result.errorMessage,
  });
});

app.post('/api/public/ssl-check', async (c) => {
  let body: { url?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  let rawUrl = String(body.url || '').trim();
  if (!rawUrl) {
    return c.json({ error: 'URL is required' }, 400);
  }
  if (!/^https?:\/\//i.test(rawUrl)) {
    rawUrl = `https://${rawUrl}`;
  } else if (rawUrl.toLowerCase().startsWith('http://')) {
    rawUrl = 'https://' + rawUrl.slice('http://'.length);
  }

  const validation = validateExternalUrl(rawUrl);
  if (!validation.ok) {
    return c.json({ error: validation.error }, 400);
  }
  const targetUrl = validation.normalizedUrl!;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const started = Date.now();
  const checkedHeaders = [
    'strict-transport-security',
    'content-security-policy',
    'x-content-type-options',
    'x-frame-options',
    'referrer-policy',
  ];

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: { 'User-Agent': 'CodePocket-SSL-Checker/1.0 (+https://codepocket.dev)' },
      redirect: 'follow',
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - started);
    const securityHeaders = checkedHeaders.map((name) => {
      const value = res.headers.get(name);
      return { name, present: Boolean(value), value: value ? value.slice(0, 180) : null };
    });
    const presentCount = securityHeaders.filter((h) => h.present).length;

    return c.json({
      url: targetUrl,
      https_ok: true,
      status_code: res.status,
      latency_ms: latencyMs,
      security_headers: securityHeaders,
      score: `${presentCount}/${checkedHeaders.length}`,
      error_message: null,
      checked_at: new Date().toISOString(),
    });
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - started);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return c.json({
      url: targetUrl,
      https_ok: false,
      status_code: null,
      latency_ms: latencyMs,
      security_headers: checkedHeaders.map((name) => ({ name, present: false, value: null })),
      score: `0/${checkedHeaders.length}`,
      error_message: isAbort
        ? 'HTTPS connection timed out after 8000ms'
        : err instanceof Error
          ? err.message
          : 'HTTPS/TLS connection failed',
      checked_at: new Date().toISOString(),
    });
  } finally {
    clearTimeout(timer);
  }
});

app.post('/api/public/api-test', async (c) => {
  let body: {
    url?: string;
    expected_status?: number;
    json_path?: string | null;
    json_expected?: string | null;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const validation = validateExternalUrl(String(body.url || ''));
  if (!validation.ok) {
    return c.json({ error: validation.error }, 400);
  }

  const targetUrl = validation.normalizedUrl!;
  const expectedStatus = Number(body.expected_status ?? 200);
  if (!Number.isInteger(expectedStatus) || expectedStatus < 100 || expectedStatus > 599) {
    return c.json({ error: 'expected_status must be an integer between 100 and 599' }, 400);
  }
  const jsonPath = body.json_path ? String(body.json_path).trim().slice(0, 120) : null;
  const jsonExpected =
    body.json_expected !== undefined && body.json_expected !== null && String(body.json_expected) !== ''
      ? String(body.json_expected).slice(0, 200)
      : null;

  const isHttps = targetUrl.startsWith('https://');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const started = Date.now();

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'CodePocket-API-Tester/1.0 (+https://codepocket.dev)',
        Accept: 'application/json, text/plain;q=0.9, */*;q=0.8',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - started);
    let jsonExtracted: string | null = null;
    let status: 'up' | 'down' = 'up';
    let errorMessage: string | null = null;

    if (res.status !== expectedStatus) {
      status = 'down';
      errorMessage = `Expected HTTP ${expectedStatus}, got ${res.status}`;
    } else if (jsonPath) {
      const text = (await res.text()).slice(0, 262144);
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        status = 'down';
        errorMessage = 'Response body is not valid JSON';
      }
      if (status === 'up') {
        const val = extractJsonPath(parsed, jsonPath);
        if (val === undefined) {
          status = 'down';
          errorMessage = `JSON path "${jsonPath}" not found in response`;
        } else {
          jsonExtracted = typeof val === 'string' ? val : JSON.stringify(val);
          if (jsonExpected !== null && jsonExtracted !== jsonExpected) {
            status = 'down';
            errorMessage = `JSON "${jsonPath}" expected "${jsonExpected}", got "${jsonExtracted}"`;
          }
        }
      }
    }

    return c.json({
      url: targetUrl,
      status,
      status_code: res.status,
      latency_ms: latencyMs,
      ssl_ok: isHttps ? 1 : 0,
      json_path: jsonPath,
      json_extracted: jsonExtracted,
      error_message: errorMessage,
      checked_at: new Date().toISOString(),
    });
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - started);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return c.json({
      url: targetUrl,
      status: 'down',
      status_code: null,
      latency_ms: latencyMs,
      ssl_ok: isHttps ? 0 : null,
      json_path: jsonPath,
      json_extracted: null,
      error_message: isAbort
        ? 'Request timed out after 8000ms'
        : err instanceof Error
          ? err.message
          : 'Network error',
      checked_at: new Date().toISOString(),
    });
  } finally {
    clearTimeout(timer);
  }
});

// Lifecycle email one-click unsubscribe (operational alerts stay active)
app.get('/api/lifecycle/unsubscribe', async (c) => {
  const uid = c.req.query('uid') || '';
  const sig = c.req.query('sig') || '';
  const valid = await verifyUnsubscribeSignature(c.env, uid, sig);
  if (!valid) {
    return c.text('Invalid unsubscribe link', 400);
  }
  await c.env.DB.prepare('UPDATE users SET lifecycle_opt_out = 1, updated_at = ? WHERE id = ?')
    .bind(Math.floor(Date.now() / 1000), uid)
    .run();
  return c.html(
    `<!doctype html><html lang="en"><body style="font-family:sans-serif;background:#0b0f17;color:#f1f5f9;padding:48px;text-align:center;"><h1>Unsubscribed from CodePocket tips</h1><p style="color:#94a3b8;">You will no longer receive onboarding or upgrade emails. Your downtime and recovery alerts remain active.</p><p><a href="/" style="color:#10b981;">Back to CodePocket</a></p></body></html>`
  );
});

// ========================
// AUTH API
// ========================

app.post('/api/auth/signup', async (c) => {
  let body: { email?: string; password?: string; name?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const res = await registerUser(c.env, {
    email: body.email || '',
    password: body.password || '',
    name: body.name,
  });
  if (!res.ok) {
    return c.json({ error: res.error }, res.status);
  }
  await createSession(c, res.user.id);
  waitUntilSafe(c, () => sendLifecycleEmail(c.env, res.user, 'welcome'));
  return c.json({ user: res.user }, 201);
});

app.post('/api/auth/login', async (c) => {
  let body: { email?: string; password?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const res = await authenticateUser(c.env, body.email || '', body.password || '');
  if (!res.ok) {
    return c.json({ error: res.error }, 401);
  }
  await createSession(c, res.user.id);
  return c.json({ user: res.user });
});

app.post('/api/auth/logout', async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (c) => {
  const user = c.get('user')!;
  return c.json({ user, limits: getPlanLimits(user.plan) });
});

// Google OAuth 2.0
const OAUTH_STATE_COOKIE = 'cp_oauth_state';
const OAUTH_NEXT_COOKIE = 'cp_oauth_next';

function getGoogleRedirectUri(c: { req: { url: string }; env: Env }): string {
  const origin = (c.env.APP_URL || new URL(c.req.url).origin).replace(/\/$/, '');
  return `${origin}/api/auth/google/callback`;
}

app.get('/api/auth/google', (c) => {
  if (!c.env.GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET) {
    return c.redirect('/login?error=' + encodeURIComponent('Google sign-in is not configured yet'));
  }

  const state = randomToken(24);
  const isHttps = c.req.url.startsWith('https://') || c.req.header('x-forwarded-proto') === 'https';
  setCookie(c, OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/',
    maxAge: 600,
  });

  const intent = parseAuthIntent({
    plan: c.req.query('plan'),
    period: c.req.query('period'),
    cycle: c.req.query('cycle'),
    prefill_url: c.req.query('prefill_url'),
    prefill_status: c.req.query('prefill_status'),
  });
  const nextPath = sanitizeInternalNextPath(c.req.query('next') || buildAppNextUrl(intent));
  if (nextPath !== '/app') {
    setCookie(c, OAUTH_NEXT_COOKIE, nextPath, {
      httpOnly: true,
      secure: isHttps,
      sameSite: 'Lax',
      path: '/',
      maxAge: 600,
    });
  } else {
    deleteCookie(c, OAUTH_NEXT_COOKIE, { path: '/' });
  }

  const params = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID,
    redirect_uri: getGoogleRedirectUri(c),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return c.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

app.get('/api/auth/google/callback', async (c) => {
  if (!c.env.GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET) {
    return c.redirect('/login?error=' + encodeURIComponent('Google sign-in is not configured yet'));
  }

  const savedNext = sanitizeInternalNextPath(getCookie(c, OAUTH_NEXT_COOKIE));
  deleteCookie(c, OAUTH_NEXT_COOKIE, { path: '/' });

  const oauthError = c.req.query('error');
  if (oauthError) {
    deleteCookie(c, OAUTH_STATE_COOKIE, { path: '/' });
    return c.redirect('/login?error=' + encodeURIComponent('Google sign-in was cancelled'));
  }

  const code = c.req.query('code') || '';
  const state = c.req.query('state') || '';
  const savedState = getCookie(c, OAUTH_STATE_COOKIE) || '';
  deleteCookie(c, OAUTH_STATE_COOKIE, { path: '/' });

  if (!code || !state || !savedState || !timingSafeEqual(state, savedState)) {
    return c.redirect('/login?error=' + encodeURIComponent('Invalid or expired OAuth state. Please try again.'));
  }

  const tokenBody = new URLSearchParams({
    code,
    client_id: c.env.GOOGLE_CLIENT_ID,
    client_secret: c.env.GOOGLE_CLIENT_SECRET,
    redirect_uri: getGoogleRedirectUri(c),
    grant_type: 'authorization_code',
  });

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenBody.toString(),
  });
  if (!tokenRes.ok) {
    return c.redirect('/login?error=' + encodeURIComponent('Failed to exchange Google authorization code'));
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    return c.redirect('/login?error=' + encodeURIComponent('Google did not return an access token'));
  }

  const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!userInfoRes.ok) {
    return c.redirect('/login?error=' + encodeURIComponent('Failed to fetch Google profile'));
  }

  const profile = (await userInfoRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  if (!profile.sub || !profile.email || profile.email_verified === false) {
    return c.redirect('/login?error=' + encodeURIComponent('A verified Google email address is required'));
  }

  const upserted = await upsertGoogleUser(c.env, {
    googleId: profile.sub,
    email: profile.email,
    name: profile.name,
  });
  if (!upserted.ok) {
    return c.redirect('/login?error=' + encodeURIComponent(upserted.error));
  }

  await createSession(c, upserted.user.id);
  if (upserted.created) {
    waitUntilSafe(c, () => sendLifecycleEmail(c.env, upserted.user, 'welcome'));
  }
  return c.redirect(savedNext);
});

// ========================
// MONITORS API
// ========================

const VALID_METHODS = new Set<MonitorMethod>(['GET', 'HEAD', 'POST']);

function validateMonitorFeaturesForPlan(
  plan: PlanId,
  input: {
    intervalSeconds: number;
    keyword: string | null;
    jsonPath: string | null;
    checkSsl: boolean;
    headers: Record<string, string>;
  }
): string | null {
  const limits = getPlanLimits(plan);
  if (input.intervalSeconds < limits.minIntervalSeconds) {
    return `Your ${limits.name} plan allows a minimum check interval of ${limits.minIntervalSeconds}s. Upgrade to unlock faster checks.`;
  }
  if ((input.keyword || input.jsonPath) && !limits.assertions) {
    return `Keyword & JSON assertions require the Pocket ($5/mo) or Team ($12/mo) plan.`;
  }
  if (input.checkSsl && !limits.sslCheck) {
    return `SSL/HTTPS checks require the Pocket ($5/mo) or Team ($12/mo) plan.`;
  }
  if (Object.keys(input.headers).length > 0 && !limits.customHeaders) {
    return `Custom request headers require the Team ($12/mo) plan.`;
  }
  return null;
}

app.get('/api/monitors', requireAuth, async (c) => {
  const user = c.get('user')!;
  const res = await c.env.DB.prepare(
    `SELECT * FROM monitors WHERE user_id = ? ORDER BY created_at DESC`
  )
    .bind(user.id)
    .all<MonitorRow>();

  const rows = res.results || [];
  const enriched = await Promise.all(
    rows.map(async (m) => ({
      ...m,
      stats: await getMonitorStats(c.env, m.id),
    }))
  );
  return c.json({ monitors: enriched });
});

app.post('/api/monitors', requireAuth, async (c) => {
  const user = c.get('user')!;
  const limits = getPlanLimits(user.plan);

  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const countRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM monitors WHERE user_id = ?`
  )
    .bind(user.id)
    .first<{ cnt: number }>();

  if ((countRow?.cnt || 0) >= limits.maxMonitors) {
    if (user.plan === 'free') {
      waitUntilSafe(c, () => sendLifecycleEmail(c.env, user, 'monitor_limit_hit'));
    }
    return c.json(
      {
        error: `Monitor limit reached (${limits.maxMonitors} on ${limits.name} plan). Upgrade your plan to add more monitors.`,
      },
      403
    );
  }

  const name = String(body.name || '').trim().slice(0, 80);
  if (!name) return c.json({ error: 'Monitor name is required' }, 400);

  const urlCheck = validateExternalUrl(String(body.url || ''));
  if (!urlCheck.ok) return c.json({ error: urlCheck.error }, 400);

  const method = String(body.method || 'GET').toUpperCase() as MonitorMethod;
  if (!VALID_METHODS.has(method)) {
    return c.json({ error: 'Method must be GET, HEAD, or POST' }, 400);
  }

  const expectedStatus = Number(body.expected_status ?? 200);
  if (!Number.isInteger(expectedStatus) || expectedStatus < 100 || expectedStatus > 599) {
    return c.json({ error: 'Expected status must be a valid HTTP code (100-599)' }, 400);
  }

  const intervalSeconds = Number(body.interval_seconds ?? limits.minIntervalSeconds);
  const timeoutMs = Math.min(Math.max(Number(body.timeout_ms ?? 10000), 1000), 30000);
  const failureThreshold = Math.min(Math.max(Number(body.failure_threshold ?? 2), 1), 5);
  const cooldownSeconds = Math.min(Math.max(Number(body.cooldown_seconds ?? 300), 0), 86400);
  const keyword = body.keyword ? String(body.keyword).trim().slice(0, 200) : null;
  const jsonPath = body.json_path ? String(body.json_path).trim().slice(0, 120) : null;
  const jsonExpected =
    body.json_expected !== undefined && body.json_expected !== null && String(body.json_expected) !== ''
      ? String(body.json_expected).slice(0, 200)
      : null;
  const checkSsl = Boolean(body.check_ssl);

  let headers: Record<string, string> = {};
  if (body.headers && typeof body.headers === 'object' && !Array.isArray(body.headers)) {
    for (const [k, v] of Object.entries(body.headers as Record<string, unknown>)) {
      if (k && typeof v === 'string') {
        headers[k.slice(0, 80)] = v.slice(0, 500);
      }
    }
  }

  const planError = validateMonitorFeaturesForPlan(user.plan, {
    intervalSeconds,
    keyword,
    jsonPath,
    checkSsl,
    headers,
  });
  if (planError) {
    return c.json({ error: planError }, 403);
  }

  const now = Math.floor(Date.now() / 1000);
  const id = randomId('mon');

  await c.env.DB.prepare(
    `INSERT INTO monitors (
       id, user_id, name, url, method, expected_status, keyword, json_path, json_expected,
       headers_json, interval_seconds, timeout_ms, check_ssl, failure_threshold, cooldown_seconds,
       is_active, status, consecutive_failures, next_check_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'pending', 0, ?, ?, ?)`
  )
    .bind(
      id,
      user.id,
      name,
      urlCheck.normalizedUrl!,
      method,
      expectedStatus,
      keyword,
      jsonPath,
      jsonExpected,
      JSON.stringify(headers),
      intervalSeconds,
      timeoutMs,
      checkSsl ? 1 : 0,
      failureThreshold,
      cooldownSeconds,
      now,
      now,
      now
    )
    .run();

  // Optional channel bindings
  if (Array.isArray(body.channel_ids)) {
    for (const chId of body.channel_ids) {
      if (typeof chId === 'string') {
        const owned = await c.env.DB.prepare(
          'SELECT id FROM alert_channels WHERE id = ? AND user_id = ?'
        )
          .bind(chId, user.id)
          .first<{ id: string }>();
        if (owned) {
          await c.env.DB.prepare(
            `INSERT OR IGNORE INTO monitor_channels (monitor_id, channel_id, created_at) VALUES (?, ?, ?)`
          )
            .bind(id, chId, now)
            .run();
        }
      }
    }
  }

  const created = await c.env.DB.prepare('SELECT * FROM monitors WHERE id = ?')
    .bind(id)
    .first<MonitorRow>();

  return c.json({ monitor: created }, 201);
});

app.patch('/api/monitors/:id', requireAuth, async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');

  const existing = await c.env.DB.prepare(
    'SELECT * FROM monitors WHERE id = ? AND user_id = ?'
  )
    .bind(id, user.id)
    .first<MonitorRow>();

  if (!existing) return c.json({ error: 'Monitor not found' }, 404);

  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const name = body.name !== undefined ? String(body.name).trim().slice(0, 80) : existing.name;
  if (!name) return c.json({ error: 'Monitor name is required' }, 400);

  let url = existing.url;
  if (body.url !== undefined) {
    const check = validateExternalUrl(String(body.url));
    if (!check.ok) return c.json({ error: check.error }, 400);
    url = check.normalizedUrl!;
  }

  const method = (
    body.method !== undefined ? String(body.method).toUpperCase() : existing.method
  ) as MonitorMethod;
  if (!VALID_METHODS.has(method)) {
    return c.json({ error: 'Method must be GET, HEAD, or POST' }, 400);
  }

  const expectedStatus =
    body.expected_status !== undefined ? Number(body.expected_status) : existing.expected_status;
  const intervalSeconds =
    body.interval_seconds !== undefined ? Number(body.interval_seconds) : existing.interval_seconds;
  const timeoutMs =
    body.timeout_ms !== undefined
      ? Math.min(Math.max(Number(body.timeout_ms), 1000), 30000)
      : existing.timeout_ms;
  const failureThreshold =
    body.failure_threshold !== undefined
      ? Math.min(Math.max(Number(body.failure_threshold), 1), 5)
      : existing.failure_threshold;
  const keyword =
    body.keyword !== undefined
      ? body.keyword
        ? String(body.keyword).trim().slice(0, 200)
        : null
      : existing.keyword;
  const jsonPath =
    body.json_path !== undefined
      ? body.json_path
        ? String(body.json_path).trim().slice(0, 120)
        : null
      : existing.json_path;
  const jsonExpected =
    body.json_expected !== undefined
      ? body.json_expected
        ? String(body.json_expected).slice(0, 200)
        : null
      : existing.json_expected;
  const checkSsl =
    body.check_ssl !== undefined ? Boolean(body.check_ssl) : existing.check_ssl === 1;

  let headers: Record<string, string> = {};
  if (body.headers !== undefined) {
    if (body.headers && typeof body.headers === 'object' && !Array.isArray(body.headers)) {
      for (const [k, v] of Object.entries(body.headers as Record<string, unknown>)) {
        if (k && typeof v === 'string') headers[k.slice(0, 80)] = v.slice(0, 500);
      }
    }
  } else {
    try {
      headers = JSON.parse(existing.headers_json || '{}');
    } catch {
      headers = {};
    }
  }

  const planError = validateMonitorFeaturesForPlan(user.plan, {
    intervalSeconds,
    keyword,
    jsonPath,
    checkSsl,
    headers,
  });
  if (planError) {
    return c.json({ error: planError }, 403);
  }

  const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;
  if (isActive === 1 && existing.is_active === 0) {
    const limits = getPlanLimits(user.plan);
    const activeCountRow = await c.env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM monitors WHERE user_id = ? AND is_active = 1`
    )
      .bind(user.id)
      .first<{ cnt: number }>();
    if ((activeCountRow?.cnt || 0) >= limits.maxMonitors) {
      return c.json(
        {
          error: `Active monitor limit reached (${limits.maxMonitors} on ${limits.name} plan). Upgrade to resume more monitors.`,
        },
        403
      );
    }
  }
  const status =
    isActive === 0 ? 'paused' : existing.status === 'paused' ? 'pending' : existing.status;
  const now = Math.floor(Date.now() / 1000);

  await c.env.DB.prepare(
    `UPDATE monitors
     SET name = ?, url = ?, method = ?, expected_status = ?, keyword = ?, json_path = ?, json_expected = ?,
         headers_json = ?, interval_seconds = ?, timeout_ms = ?, check_ssl = ?, failure_threshold = ?,
         is_active = ?, status = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  )
    .bind(
      name,
      url,
      method,
      expectedStatus,
      keyword,
      jsonPath,
      jsonExpected,
      JSON.stringify(headers),
      intervalSeconds,
      timeoutMs,
      checkSsl ? 1 : 0,
      failureThreshold,
      isActive,
      status,
      now,
      id,
      user.id
    )
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM monitors WHERE id = ?')
    .bind(id)
    .first<MonitorRow>();
  return c.json({ monitor: updated });
});

app.delete('/api/monitors/:id', requireAuth, async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare(
    'SELECT id FROM monitors WHERE id = ? AND user_id = ?'
  )
    .bind(id, user.id)
    .first<{ id: string }>();
  if (!existing) return c.json({ error: 'Monitor not found' }, 404);

  await c.env.DB.prepare('DELETE FROM monitors WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .run();
  return c.json({ ok: true });
});

app.post('/api/monitors/:id/check', requireAuth, async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const mon = await c.env.DB.prepare(
    'SELECT * FROM monitors WHERE id = ? AND user_id = ?'
  )
    .bind(id, user.id)
    .first<MonitorRow>();
  if (!mon) return c.json({ error: 'Monitor not found' }, 404);

  const outcome = await runCheckForMonitor(c.env, mon, user.plan);
  return c.json({
    check: outcome.checkRun,
    incident_opened: outcome.incidentOpened || null,
    incident_resolved: outcome.incidentResolved || null,
    alerts_sent: outcome.alertsSent,
  });
});

app.get('/api/monitors/:id/runs', requireAuth, async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const mon = await c.env.DB.prepare(
    'SELECT id FROM monitors WHERE id = ? AND user_id = ?'
  )
    .bind(id, user.id)
    .first<{ id: string }>();
  if (!mon) return c.json({ error: 'Monitor not found' }, 404);

  const runs = await c.env.DB.prepare(
    `SELECT * FROM check_runs WHERE monitor_id = ? ORDER BY checked_at DESC LIMIT 50`
  )
    .bind(id)
    .all<CheckRunRow>();

  return c.json({ runs: runs.results || [] });
});

// ========================
// ALERT CHANNELS API
// ========================

app.get('/api/channels', requireAuth, async (c) => {
  const user = c.get('user')!;
  const res = await c.env.DB.prepare(
    `SELECT * FROM alert_channels WHERE user_id = ? ORDER BY created_at DESC`
  )
    .bind(user.id)
    .all<AlertChannelRow>();

  const channels = (res.results || []).map((row) => ({
    id: row.id,
    type: row.type,
    name: row.name,
    is_active: row.is_active === 1,
    config: maskChannelConfig(row.type, row.config_json),
    created_at: row.created_at,
  }));
  return c.json({ channels });
});

app.post('/api/channels', requireAuth, async (c) => {
  const user = c.get('user')!;
  const limits = getPlanLimits(user.plan);

  let body: { type?: string; name?: string; config?: Record<string, unknown> };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const type = String(body.type || '').toLowerCase() as ChannelType;
  if (!['email', 'telegram', 'discord', 'slack', 'webhook'].includes(type)) {
    return c.json({ error: 'Unsupported channel type' }, 400);
  }

  if (!limits.allowedChannels.includes(type)) {
    return c.json(
      {
        error: `${type.toUpperCase()} alerts require the Pocket ($5/mo) or Team ($12/mo) plan.`,
      },
      403
    );
  }

  const name = String(body.name || '').trim().slice(0, 80);
  if (!name) return c.json({ error: 'Channel name is required' }, 400);

  const validated = validateChannelConfig(type, body.config || {});
  if (!validated.ok) {
    return c.json({ error: validated.error }, 400);
  }

  const id = randomId('chn');
  const now = Math.floor(Date.now() / 1000);
  await c.env.DB.prepare(
    `INSERT INTO alert_channels (id, user_id, type, name, config_json, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  )
    .bind(id, user.id, type, name, JSON.stringify(validated.config), now, now)
    .run();

  return c.json(
    {
      channel: {
        id,
        type,
        name,
        is_active: true,
        config: maskChannelConfig(type, JSON.stringify(validated.config)),
        created_at: now,
      },
    },
    201
  );
});

app.delete('/api/channels/:id', requireAuth, async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(
    'SELECT id FROM alert_channels WHERE id = ? AND user_id = ?'
  )
    .bind(id, user.id)
    .first<{ id: string }>();
  if (!row) return c.json({ error: 'Channel not found' }, 404);

  await c.env.DB.prepare('DELETE FROM alert_channels WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .run();
  return c.json({ ok: true });
});

app.post('/api/channels/:id/test', requireAuth, async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const channel = await c.env.DB.prepare(
    'SELECT * FROM alert_channels WHERE id = ? AND user_id = ?'
  )
    .bind(id, user.id)
    .first<AlertChannelRow>();
  if (!channel) return c.json({ error: 'Channel not found' }, 404);

  const result = await sendTestAlert(c.env, channel, user.plan);
  return c.json({ result }, result.ok ? 200 : 502);
});

// ========================
// INCIDENTS API
// ========================

app.get('/api/incidents', requireAuth, async (c) => {
  const user = c.get('user')!;
  const isApiKeyAuth = (c.req.header('authorization') || '').startsWith('Bearer cp_live_');
  if (isApiKeyAuth && !getPlanLimits(user.plan).incidentApi) {
    return c.json(
      { error: 'Programmatic Incident History API access requires the Team ($12/mo) plan.' },
      403
    );
  }

  const res = await c.env.DB.prepare(
    `SELECT i.*, m.name AS monitor_name, m.url AS monitor_url
     FROM incidents i
     INNER JOIN monitors m ON m.id = i.monitor_id
     WHERE i.user_id = ?
     ORDER BY i.started_at DESC
     LIMIT 100`
  )
    .bind(user.id)
    .all<IncidentRow & { monitor_name: string; monitor_url: string }>();

  return c.json({ incidents: res.results || [] });
});

// ========================
// STATUS PAGES API
// ========================

app.get('/api/status-pages', requireAuth, async (c) => {
  const user = c.get('user')!;
  const res = await c.env.DB.prepare(
    `SELECT * FROM status_pages WHERE user_id = ? ORDER BY created_at DESC`
  )
    .bind(user.id)
    .all<StatusPageRow>();

  return c.json({
    status_pages: (res.results || []).map((p) => ({
      ...p,
      monitor_ids: JSON.parse(p.monitor_ids_json || '[]'),
    })),
  });
});

app.post('/api/status-pages', requireAuth, async (c) => {
  const user = c.get('user')!;
  const limits = getPlanLimits(user.plan);

  const countRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM status_pages WHERE user_id = ?`
  )
    .bind(user.id)
    .first<{ cnt: number }>();

  if ((countRow?.cnt || 0) >= limits.maxStatusPages) {
    return c.json(
      {
        error: `Status page limit reached (${limits.maxStatusPages} on ${limits.name} plan). Upgrade to create more status pages.`,
      },
      403
    );
  }

  let body: { title?: string; slug?: string; description?: string; monitor_ids?: string[] };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const title = String(body.title || '').trim().slice(0, 80);
  if (!title) return c.json({ error: 'Title is required' }, 400);

  const slug = sanitizeSlug(body.slug || title);
  if (!slug || slug.length < 2) {
    return c.json({ error: 'Slug must be at least 2 alphanumeric characters' }, 400);
  }

  const taken = await c.env.DB.prepare('SELECT id FROM status_pages WHERE slug = ?')
    .bind(slug)
    .first<{ id: string }>();
  if (taken) {
    return c.json({ error: 'That status page slug is already taken' }, 409);
  }

  const monitorIds = Array.isArray(body.monitor_ids)
    ? body.monitor_ids.filter((x): x is string => typeof x === 'string')
    : [];

  const id = randomId('stp');
  const now = Math.floor(Date.now() / 1000);
  const description = String(body.description || '').trim().slice(0, 240);

  await c.env.DB.prepare(
    `INSERT INTO status_pages (id, user_id, slug, title, description, monitor_ids_json, is_public, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
  )
    .bind(id, user.id, slug, title, description, JSON.stringify(monitorIds), now, now)
    .run();

  return c.json(
    {
      status_page: {
        id,
        slug,
        title,
        description,
        monitor_ids: monitorIds,
        is_public: 1,
        created_at: now,
      },
    },
    201
  );
});

app.delete('/api/status-pages/:id', requireAuth, async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare(
    'SELECT id FROM status_pages WHERE id = ? AND user_id = ?'
  )
    .bind(id, user.id)
    .first<{ id: string }>();
  if (!existing) return c.json({ error: 'Status page not found' }, 404);

  await c.env.DB.prepare('DELETE FROM status_pages WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .run();
  return c.json({ ok: true });
});

// ========================
// BILLING & WEBHOOKS
// ========================

app.get('/api/billing', requireAuth, async (c) => {
  const user = c.get('user')!;
  const [monCnt, spCnt, subRow] = await Promise.all([
    c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM monitors WHERE user_id = ?')
      .bind(user.id)
      .first<{ cnt: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM status_pages WHERE user_id = ?')
      .bind(user.id)
      .first<{ cnt: number }>(),
    c.env.DB.prepare(
      `SELECT external_customer_id, status FROM subscriptions
       WHERE user_id = ? AND provider = 'stripe'
       ORDER BY updated_at DESC LIMIT 1`
    )
      .bind(user.id)
      .first<{ external_customer_id: string | null; status: string }>(),
  ]);

  return c.json({
    plan: user.plan,
    provider: getBillingProvider(c.env),
    hasCustomerPortal: Boolean(subRow?.external_customer_id && getBillingProvider(c.env) === 'stripe'),
    subscriptionStatus: subRow?.status || null,
    limits: getPlanLimits(user.plan),
    plans: PLANS,
    usage: {
      monitors: monCnt?.cnt || 0,
      statusPages: spCnt?.cnt || 0,
    },
  });
});

app.post('/api/billing/portal', requireAuth, async (c) => {
  const user = c.get('user')!;
  const result = await createBillingPortalSession(c.env, user);
  if (!result.ok) {
    return c.json({ error: result.error }, 400);
  }
  return c.json(result);
});

app.post('/api/billing/checkout', requireAuth, async (c) => {
  const user = c.get('user')!;
  let body: { plan?: string; cycle?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  if (body.plan !== 'pocket' && body.plan !== 'team') {
    return c.json({ error: 'Plan must be pocket or team' }, 400);
  }
  const cycle: BillingCycle = body.cycle === 'yearly' ? 'yearly' : 'monthly';

  const result = await createCheckoutSession(c.env, user, body.plan, cycle);
  if (!result.ok) {
    return c.json({ error: result.error }, 400);
  }
  return c.json(result);
});

app.post('/api/billing/demo-switch', requireAuth, async (c) => {
  if (getBillingProvider(c.env) !== 'demo') {
    return c.json({ error: 'Demo plan switching is disabled in production' }, 403);
  }
  const user = c.get('user')!;
  let body: { plan?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }
  const plan = body.plan;
  if (plan !== 'free' && plan !== 'pocket' && plan !== 'team') {
    return c.json({ error: 'Invalid plan' }, 400);
  }
  await applyPlanChange(c.env, {
    userId: user.id,
    provider: 'demo',
    plan,
    cycle: 'monthly',
    status: plan === 'free' ? 'canceled' : 'active',
  });
  return c.json({ ok: true, plan });
});

app.post('/api/webhooks/dodo', async (c) => {
  const rawBody = await c.req.text();
  const res = await processDodoWebhook(c.env, rawBody, {
    id: c.req.header('webhook-id') ?? null,
    timestamp: c.req.header('webhook-timestamp') ?? null,
    signature: c.req.header('webhook-signature') ?? null,
  });
  return c.json(
    { ok: res.ok, message: res.message, duplicate: Boolean(res.duplicate) },
    res.status as 200 | 400 | 500
  );
});

app.post('/api/webhooks/stripe', async (c) => {
  const rawBody = await c.req.text();
  const res = await processStripeWebhook(
    c.env,
    rawBody,
    c.req.header('stripe-signature') ?? null
  );
  return c.json(
    { ok: res.ok, message: res.message, duplicate: Boolean(res.duplicate) },
    res.status as 200 | 400 | 500
  );
});

// ========================
// CRON TRIGGER ENDPOINT
// ========================

app.post('/api/cron/run', async (c) => {
  const secret = c.env.CRON_SECRET;
  if (!secret) {
    return c.json({ error: 'CRON_SECRET is not configured' }, 500);
  }
  const authHeader = c.req.header('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerSecret = c.req.header('x-cron-secret') || bearer;

  if (!headerSecret || !timingSafeEqual(headerSecret, secret)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const summary = await runScheduledChecks(c.env);
  return c.json({ ok: true, ...summary });
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      Promise.all([
        runScheduledChecks(env),
        runLifecycleEmailChecks(env).catch(() => undefined),
      ])
    );
  },
};
