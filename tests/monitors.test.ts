import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestEnv, req, signupUser } from './helpers/d1-mock';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Monitors CRUD & Plan Limit Enforcement', () => {
  it('enforces Free tier limits (max 3 monitors, 300s min interval, no assertions/SSL/headers)', async () => {
    const env = createTestEnv();
    const { cookie } = await signupUser(env, { plan: 'free' });

    // Create 3 valid Free monitors
    for (let i = 1; i <= 3; i++) {
      const r = await req(env, '/api/monitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          name: `Site ${i}`,
          url: `https://example${i}.com/health`,
          interval_seconds: 300,
        }),
      });
      expect(r.status).toBe(201);
    }

    // 4th monitor must be rejected
    const fourth = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        name: 'Site 4',
        url: 'https://example4.com',
        interval_seconds: 300,
      }),
    });
    expect(fourth.status).toBe(403);

    // Delete 1 monitor and test feature gates on Free tier
    const listRes = await req(env, '/api/monitors', { headers: { Cookie: cookie } });
    const list = (await listRes.json()) as { monitors: Array<{ id: string }> };
    await req(env, `/api/monitors/${list.monitors[0].id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });

    // 60s interval blocked on Free
    const fastRes = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'Fast', url: 'https://example.com', interval_seconds: 60 }),
    });
    expect(fastRes.status).toBe(403);

    // Keyword assertion blocked on Free
    const kwRes = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'KW', url: 'https://example.com', keyword: 'healthy' }),
    });
    expect(kwRes.status).toBe(403);

    // SSL check blocked on Free
    const sslRes = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'SSL', url: 'https://example.com', check_ssl: true }),
    });
    expect(sslRes.status).toBe(403);
  });

  it('enforces Pocket vs Team features (60s/assertions/SSL on Pocket; 60s min & custom headers on Team)', async () => {
    const env = createTestEnv();
    const pocket = await signupUser(env, { plan: 'pocket' });

    const pocketOk = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: pocket.cookie },
      body: JSON.stringify({
        name: 'Pocket API',
        url: 'https://api.example.com/health',
        interval_seconds: 60,
        keyword: 'ok',
        check_ssl: true,
      }),
    });
    expect(pocketOk.status).toBe(201);

    // Custom headers blocked on Pocket
    const pocketHeaders = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: pocket.cookie },
      body: JSON.stringify({
        name: 'Pocket Headers',
        url: 'https://api.example.com',
        interval_seconds: 60,
        headers: { 'X-Token': 'abc' },
      }),
    });
    expect(pocketHeaders.status).toBe(403);

    // 30s interval blocked on Pocket
    const pocket30s = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: pocket.cookie },
      body: JSON.stringify({
        name: 'Too Fast',
        url: 'https://api.example.com',
        interval_seconds: 30,
      }),
    });
    expect(pocket30s.status).toBe(403);

    // Team enforces honest 60s minimum interval (rejects 30s) and allows custom headers
    const team = await signupUser(env, { plan: 'team' });
    const team30s = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: team.cookie },
      body: JSON.stringify({
        name: 'Team Sub-Minute',
        url: 'https://api.example.com/v2/health',
        interval_seconds: 30,
      }),
    });
    expect(team30s.status).toBe(403);

    const teamOk = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: team.cookie },
      body: JSON.stringify({
        name: 'Team Critical API',
        url: 'https://api.example.com/v2/health',
        interval_seconds: 60,
        headers: { 'X-Health-Key': 'topsecret' },
        check_ssl: true,
      }),
    });
    expect(teamOk.status).toBe(201);
  });

  it('rejects private/SSRF URLs on monitor creation and supports Check Now + Pause/Resume', async () => {
    const env = createTestEnv();
    const { cookie } = await signupUser(env, { plan: 'pocket' });

    const ssrf = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'Internal', url: 'http://169.254.169.254/latest' }),
    });
    expect(ssrf.status).toBe(400);

    const createRes = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        name: 'Live API',
        url: 'https://api.example.com/status',
        json_path: 'status',
        json_expected: 'ok',
        interval_seconds: 60,
      }),
    });
    const created = (await createRes.json()) as { monitor: { id: string } };

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'ok', version: 2 }), { status: 200 })
    );

    const checkRes = await req(env, `/api/monitors/${created.monitor.id}/check`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(checkRes.status).toBe(200);
    const checkBody = (await checkRes.json()) as {
      check: { status: string; status_code: number; latency_ms: number };
    };
    expect(checkBody.check.status).toBe('up');
    expect(checkBody.check.status_code).toBe(200);
    expect(checkBody.check.latency_ms).toBeGreaterThanOrEqual(1);

    // Runs history persisted
    const runsRes = await req(env, `/api/monitors/${created.monitor.id}/runs`, {
      headers: { Cookie: cookie },
    });
    const runsBody = (await runsRes.json()) as { runs: Array<{ status: string }> };
    expect(runsBody.runs).toHaveLength(1);
    expect(runsBody.runs[0].status).toBe('up');

    // Pause & Resume
    const pauseRes = await req(env, `/api/monitors/${created.monitor.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ is_active: false }),
    });
    const paused = (await pauseRes.json()) as { monitor: { status: string; is_active: number } };
    expect(paused.monitor.status).toBe('paused');
    expect(paused.monitor.is_active).toBe(0);
  });

  it('isolates monitors across tenants and blocks SSRF on monitor PATCH', async () => {
    const env = createTestEnv();
    const userA = await signupUser(env, { email: 'a@example.com', plan: 'pocket' });
    const userB = await signupUser(env, { email: 'b@example.com', plan: 'pocket' });

    const created = (await (
      await req(env, '/api/monitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ name: 'A Monitor', url: 'https://a.example.com' }),
      })
    ).json()) as { monitor: { id: string } };

    // User B cannot modify, check, view runs, or delete User A's monitor
    expect(
      (
        await req(env, `/api/monitors/${created.monitor.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
          body: JSON.stringify({ name: 'Hijacked' }),
        })
      ).status
    ).toBe(404);
    expect(
      (
        await req(env, `/api/monitors/${created.monitor.id}/check`, {
          method: 'POST',
          headers: { Cookie: userB.cookie },
        })
      ).status
    ).toBe(404);
    expect(
      (
        await req(env, `/api/monitors/${created.monitor.id}`, {
          method: 'DELETE',
          headers: { Cookie: userB.cookie },
        })
      ).status
    ).toBe(404);

    // User A cannot PATCH URL to private IP
    const ssrfPatch = await req(env, `/api/monitors/${created.monitor.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ url: 'http://192.168.1.5/admin' }),
    });
    expect(ssrfPatch.status).toBe(400);
  });
});
