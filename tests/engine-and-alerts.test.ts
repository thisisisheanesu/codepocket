import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestEnv, req, signupUser } from './helpers/d1-mock';
import { executeProbe, runCheckForMonitor } from '../src/monitor-engine';
import { dispatchToChannel } from '../src/alerts';
import { hmacSha256Hex } from '../src/security';
import type { AlertChannelRow, MonitorRow } from '../src/types';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Monitoring Engine, Incident State Machine & Alert Channels', () => {
  it('validates status code, keyword, JSON path, and SSL assertions accurately', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ service: { healthy: true }, note: 'all-good' }), {
        status: 200,
      })
    );
    const ok = await executeProbe({
      url: 'https://api.example.com/health',
      expectedStatus: 200,
      keyword: 'all-good',
      jsonPath: 'service.healthy',
      jsonExpected: 'true',
      checkSsl: true,
    });
    expect(ok.status).toBe('up');
    expect(ok.sslOk).toBe(1);

    // Keyword mismatch fails probe
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('maintenance mode', { status: 200 })
    );
    const kwFail = await executeProbe({
      url: 'https://api.example.com/health',
      keyword: 'all-good',
    });
    expect(kwFail.status).toBe('down');
    expect(kwFail.errorMessage).toContain('Keyword');

    // SSL enabled on plain HTTP fails immediately
    const sslFail = await executeProbe({
      url: 'http://insecure.example.com/',
      checkSsl: true,
    });
    expect(sslFail.status).toBe('down');
    expect(sslFail.sslOk).toBe(0);
  });

  it('opens incident at failure threshold, avoids duplicate alerts, and resolves on recovery', async () => {
    const env = createTestEnv();
    const { cookie, user } = await signupUser(env, { plan: 'pocket' });

    // Remove default email channel and add a Slack channel
    const listCh = (await (
      await req(env, '/api/channels', { headers: { Cookie: cookie } })
    ).json()) as { channels: Array<{ id: string }> };
    for (const ch of listCh.channels) {
      await req(env, `/api/channels/${ch.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
    }

    const slackRes = await req(env, '/api/channels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        type: 'slack',
        name: 'Ops Slack',
        config: { webhook_url: 'https://hooks.slack.com/services/T00/B00/XXXX' },
      }),
    });
    expect(slackRes.status).toBe(201);

    const monRes = await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        name: 'Checkout API',
        url: 'https://checkout.example.com/health',
        interval_seconds: 60,
        failure_threshold: 2,
      }),
    });
    const { monitor } = (await monRes.json()) as { monitor: MonitorRow };

    const fetchMock = vi.spyOn(globalThis, 'fetch');

    // Failure #1 -> below threshold 2 -> no incident, no alert
    fetchMock.mockResolvedValueOnce(new Response('Internal Error', { status: 500 }));
    const r1 = await runCheckForMonitor(env, monitor, user.plan, 1_700_000_000);
    expect(r1.checkRun.status).toBe('down');
    expect(r1.incidentOpened).toBeUndefined();
    expect(r1.alertsSent).toHaveLength(0);

    // Reload monitor row
    const mAfter1 = (await env.DB.prepare('SELECT * FROM monitors WHERE id = ?')
      .bind(monitor.id)
      .first<MonitorRow>())!;
    expect(mAfter1.consecutive_failures).toBe(1);

    // Failure #2 -> hits threshold 2 -> opens incident + sends Slack alert
    fetchMock
      .mockResolvedValueOnce(new Response('Internal Error', { status: 500 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 })); // Slack webhook call
    const r2 = await runCheckForMonitor(env, mAfter1, user.plan, 1_700_000_060);
    expect(r2.incidentOpened).toBeDefined();
    expect(r2.alertsSent).toHaveLength(1);
    expect(r2.alertsSent[0].channelType).toBe('slack');
    expect(r2.alertsSent[0].ok).toBe(true);

    // Failure #3 -> incident already open -> no duplicate incident, no spam alert
    const mAfter2 = (await env.DB.prepare('SELECT * FROM monitors WHERE id = ?')
      .bind(monitor.id)
      .first<MonitorRow>())!;
    fetchMock.mockResolvedValueOnce(new Response('Internal Error', { status: 503 }));
    const r3 = await runCheckForMonitor(env, mAfter2, user.plan, 1_700_000_120);
    expect(r3.incidentOpened).toBeUndefined();
    expect(r3.alertsSent).toHaveLength(0);

    // Recovery -> UP -> resolves incident & dispatches recovery alert
    const mAfter3 = (await env.DB.prepare('SELECT * FROM monitors WHERE id = ?')
      .bind(monitor.id)
      .first<MonitorRow>())!;
    fetchMock
      .mockResolvedValueOnce(new Response('OK', { status: 200 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 })); // Slack recovery alert
    const r4 = await runCheckForMonitor(env, mAfter3, user.plan, 1_700_000_240);
    expect(r4.incidentResolved).toBeDefined();
    expect(r4.incidentResolved?.duration_seconds).toBe(180);
    expect(r4.alertsSent).toHaveLength(1);
    expect(r4.alertsSent[0].ok).toBe(true);
  });

  it('dispatches Telegram, Discord, Slack, Resend Email, and HMAC-signed Webhook with Team retries', async () => {
    const env = createTestEnv();
    const calls: Array<{ url: string; init?: RequestInit }> = [];

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push({ url, init });
      // Simulate 2 transient failures on webhook before succeeding on 3rd attempt (Team priority retry)
      if (url === 'https://hooks.customer.dev/cp' && calls.filter((c) => c.url === url).length < 3) {
        return new Response('rate limited', { status: 503 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const payload = {
      event: 'incident.opened' as const,
      monitor: { id: 'mon_1', name: 'API', url: 'https://api.example.com', status: 'down' },
      incident: { id: 'inc_1', cause: 'HTTP 500', started_at: 1_700_000_000 },
      timestamp: '2026-12-14T12:00:00.000Z',
    };

    const mkCh = (type: AlertChannelRow['type'], config: Record<string, string>): AlertChannelRow => ({
      id: `chn_${type}`,
      user_id: 'usr_1',
      type,
      name: type,
      config_json: JSON.stringify(config),
      is_active: 1,
      created_at: 0,
      updated_at: 0,
    });

    const tg = await dispatchToChannel(
      env,
      mkCh('telegram', { bot_token: '123:ABC', chat_id: '-100999' }),
      payload,
      'pocket'
    );
    expect(tg.ok).toBe(true);

    const dc = await dispatchToChannel(
      env,
      mkCh('discord', { webhook_url: 'https://discord.com/api/webhooks/1/abc' }),
      payload,
      'pocket'
    );
    expect(dc.ok).toBe(true);

    const em = await dispatchToChannel(env, mkCh('email', { to: 'ops@example.com' }), payload, 'free');
    expect(em.ok).toBe(true);

    const whSecret = 'whsec_test_signing_key';
    const wh = await dispatchToChannel(
      env,
      mkCh('webhook', { url: 'https://hooks.customer.dev/cp', secret: whSecret }),
      payload,
      'team'
    );
    expect(wh.ok).toBe(true);
    expect(wh.attempts).toBe(3);

    // Verify HMAC-SHA256 signature on webhook call
    const whCall = calls.find((c) => c.url === 'https://hooks.customer.dev/cp')!;
    const headers = whCall.init?.headers as Record<string, string>;
    const ts = headers['X-CodePocket-Timestamp'];
    const body = String(whCall.init?.body);
    const expectedSig = `sha256=${await hmacSha256Hex(whSecret, `${ts}.${body}`)}`;
    expect(headers['X-CodePocket-Signature']).toBe(expectedSig);
    expect(headers['X-CodePocket-Event']).toBe('incident.opened');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('protects /api/cron/run with CRON_SECRET and enforces plan gates on channels & Incident API', async () => {
    const env = createTestEnv();

    // Unauthenticated cron rejected
    const noAuth = await req(env, '/api/cron/run', { method: 'POST' });
    expect(noAuth.status).toBe(401);

    const wrongAuth = await req(env, '/api/cron/run', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong' },
    });
    expect(wrongAuth.status).toBe(401);

    // Free user cannot add Telegram or use Bearer Incident API
    const free = await signupUser(env, { plan: 'free' });
    const freeTg = await req(env, '/api/channels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: free.cookie },
      body: JSON.stringify({
        type: 'telegram',
        name: 'TG',
        config: { bot_token: '123:abc', chat_id: '123' },
      }),
    });
    expect(freeTg.status).toBe(403);

    const freeIncApi = await req(env, '/api/incidents', {
      headers: { Authorization: `Bearer ${free.user.api_key}` },
    });
    expect(freeIncApi.status).toBe(403);

    // Team user CAN use Bearer Incident API and send test alerts
    const team = await signupUser(env, { plan: 'team' });
    const teamIncApi = await req(env, '/api/incidents', {
      headers: { Authorization: `Bearer ${team.user.api_key}` },
    });
    expect(teamIncApi.status).toBe(200);

    // Create a due monitor & trigger cron with valid secret
    await req(env, '/api/monitors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: team.cookie },
      body: JSON.stringify({ name: 'Cron Target', url: 'https://cron.example.com', interval_seconds: 60 }),
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('ok', { status: 200 }));
    const cronOk = await req(env, '/api/cron/run', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
    });
    expect(cronOk.status).toBe(200);
    const cronData = (await cronOk.json()) as { checked: number; up: number };
    expect(cronData.checked).toBe(1);
    expect(cronData.up).toBe(1);

    // Test alert endpoint works for channel
    const channels = (await (
      await req(env, '/api/channels', { headers: { Cookie: team.cookie } })
    ).json()) as { channels: Array<{ id: string }> };
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{"id":"email_1"}', { status: 200 }));
    const testAlert = await req(env, `/api/channels/${channels.channels[0].id}/test`, {
      method: 'POST',
      headers: { Cookie: team.cookie },
    });
    expect(testAlert.status).toBe(200);
  });

  it('handles JSON path mismatch, invalid JSON, and network errors cleanly in probes', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'degraded' }), { status: 200 })
    );
    const mismatch = await executeProbe({
      url: 'https://api.example.com/health',
      jsonPath: 'status',
      jsonExpected: 'ok',
    });
    expect(mismatch.status).toBe('down');
    expect(mismatch.errorMessage).toContain('expected "ok"');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('not-json', { status: 200 }));
    const badJson = await executeProbe({
      url: 'https://api.example.com/health',
      jsonPath: 'status',
    });
    expect(badJson.status).toBe('down');
    expect(badJson.errorMessage).toContain('not valid JSON');

    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr);
    const timedOut = await executeProbe({
      url: 'https://slow.example.com/',
      timeoutMs: 2000,
    });
    expect(timedOut.status).toBe('down');
    expect(timedOut.errorMessage).toContain('timed out');
  });

  it('validates alert channel configs, blocks SSRF webhook URLs, and masks secrets in API responses', async () => {
    const env = createTestEnv();
    const { cookie } = await signupUser(env, { plan: 'pocket' });

    // Invalid Discord domain rejected
    const badDiscord = await req(env, '/api/channels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        type: 'discord',
        name: 'Fake Discord',
        config: { webhook_url: 'https://evil.example.com/hook' },
      }),
    });
    expect(badDiscord.status).toBe(400);

    // SSRF webhook target rejected
    const ssrfWebhook = await req(env, '/api/channels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        type: 'webhook',
        name: 'Local Hook',
        config: { url: 'http://127.0.0.1:9000/hook' },
      }),
    });
    expect(ssrfWebhook.status).toBe(400);

    // Valid Telegram channel masks bot_token when listed
    const tgRes = await req(env, '/api/channels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        type: 'telegram',
        name: 'Founder TG',
        config: { bot_token: '123456789:AAHsuperSecretToken9999', chat_id: '-100123' },
      }),
    });
    expect(tgRes.status).toBe(201);
    const body = (await tgRes.json()) as {
      channel: { config: { bot_token?: string; bot_token_masked?: string } };
    };
    expect(body.channel.config.bot_token).toBeUndefined();
    expect(body.channel.config.bot_token_masked).toContain('...');
  });

  it('skips paused monitors during scheduled cron checks', async () => {
    const env = createTestEnv();
    const { cookie } = await signupUser(env, { plan: 'pocket' });

    const created = (await (
      await req(env, '/api/monitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ name: 'Paused API', url: 'https://paused.example.com' }),
      })
    ).json()) as { monitor: { id: string } };

    await req(env, `/api/monitors/${created.monitor.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ is_active: false }),
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const cronRes = await req(env, '/api/cron/run', {
      method: 'POST',
      headers: { 'X-Cron-Secret': env.CRON_SECRET! },
    });
    expect(cronRes.status).toBe(200);
    expect(((await cronRes.json()) as { checked: number }).checked).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
