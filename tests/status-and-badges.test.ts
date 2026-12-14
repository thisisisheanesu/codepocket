import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestEnv, req, signupUser } from './helpers/d1-mock';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Public Pages, Live Ping, Status Pages & SVG Badges', () => {
  it('serves landing page, health, terms, and privacy cleanly', async () => {
    const env = createTestEnv();

    const health = await req(env, '/health');
    expect(health.status).toBe(200);
    expect(((await health.json()) as { ok: boolean }).ok).toBe(true);

    const landing = await req(env, '/');
    expect(landing.status).toBe(200);
    const html = await landing.text();
    expect(html).toContain('CodePocket');
    expect(html).toContain('Test any URL right now');
    expect(html).toContain('UptimeRobot');
    expect(html).toContain('BetterStack');

    expect((await req(env, '/terms')).status).toBe(200);
    expect((await req(env, '/privacy')).status).toBe(200);
  });

  it('runs /api/public/ping on public URLs and blocks SSRF targets', async () => {
    const env = createTestEnv();

    const blocked = await req(env, '/api/public/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:8787' }),
    });
    expect(blocked.status).toBe(400);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Hello', { status: 200 }));
    const ok = await req(env, '/api/public/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com' }),
    });
    expect(ok.status).toBe(200);
    const data = (await ok.json()) as { status: string; status_code: number; ssl_ok: number };
    expect(data.status).toBe('up');
    expect(data.status_code).toBe(200);
    expect(data.ssl_ok).toBe(1);
  });

  it('enforces status page limits, renders public /status/:slug, and serves dynamic SVG badges', async () => {
    const env = createTestEnv();
    const { cookie } = await signupUser(env, { plan: 'free' });

    const monRes = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'Core API', url: 'https://core.example.com' }),
    });
    const { monitor } = (await monRes.json()) as { monitor: { id: string } };

    // Perform one UP check so badge shows up | 100.00%
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('ok', { status: 200 }));
    await req(env, `/api/monitors/${monitor.id}/check`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });

    // Create 1st status page (allowed on Free)
    const sp1 = await req(env, '/api/status-pages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Acme Status',
        slug: 'acme-status',
        description: 'Live status for Acme',
        monitor_ids: [monitor.id],
      }),
    });
    expect(sp1.status).toBe(201);

    // 2nd status page blocked on Free
    const sp2 = await req(env, '/api/status-pages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ title: 'Second', slug: 'acme-second', monitor_ids: [] }),
    });
    expect(sp2.status).toBe(403);

    // Public status page renders cleanly
    const publicPage = await req(env, '/status/acme-status');
    expect(publicPage.status).toBe(200);
    const spHtml = await publicPage.text();
    expect(spHtml).toContain('Acme Status');
    expect(spHtml).toContain('All Systems Operational');
    expect(spHtml).toContain('Core API');

    // Unknown slug returns 404
    const missing = await req(env, '/status/does-not-exist');
    expect(missing.status).toBe(404);

    // Dynamic SVG badge for UP monitor
    const badgeUp = await req(env, `/badge/${monitor.id}.svg`);
    expect(badgeUp.status).toBe(200);
    expect(badgeUp.headers.get('content-type')).toContain('image/svg+xml');
    const svgUp = await badgeUp.text();
    expect(svgUp).toContain('<svg');
    expect(svgUp).toContain('up | 100.00%');

    // Pause monitor and check paused badge
    await req(env, `/api/monitors/${monitor.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ is_active: false }),
    });
    const badgePaused = await req(env, `/badge/${monitor.id}.svg`);
    expect(await badgePaused.text()).toContain('paused');

    // Missing monitor returns 404 SVG badge
    const badgeMissing = await req(env, '/badge/mon_nonexistent.svg');
    expect(badgeMissing.status).toBe(404);
    expect(await badgeMissing.text()).toContain('not found');
  });

  it('renders DOWN status page banner, incident history, and DOWN SVG badge with custom label', async () => {
    const env = createTestEnv();
    const { cookie } = await signupUser(env, { plan: 'pocket' });

    const monRes = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        name: 'Payments API',
        url: 'https://pay.example.com/health',
        failure_threshold: 1,
      }),
    });
    const { monitor } = (await monRes.json()) as { monitor: { id: string } };

    // Trigger failure (threshold=1 opens incident immediately)
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
      .mockResolvedValueOnce(new Response('{"id":"em_1"}', { status: 200 })); // email alert

    await req(env, `/api/monitors/${monitor.id}/check`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });

    await req(env, '/api/status-pages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Pay Status',
        slug: 'pay-status',
        monitor_ids: [monitor.id],
      }),
    });

    const pageRes = await req(env, '/status/pay-status');
    expect(pageRes.status).toBe(200);
    const html = await pageRes.text();
    expect(html).toContain('Experiencing Issues');
    expect(html).toContain('Expected HTTP 200, got 502');

    const badgeDown = await req(env, `/badge/${monitor.id}.svg?label=payments`);
    expect(badgeDown.status).toBe(200);
    const svg = await badgeDown.text();
    expect(svg).toContain('payments');
    expect(svg).toContain('down');
    expect(svg).toContain('#ef4444');
  });
});
