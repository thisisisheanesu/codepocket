import type { CheckRunRow, Env, IncidentRow, MonitorRow, PlanId } from './types';
import { dispatchMonitorAlert, type DispatchResult } from './alerts';
import { randomId, validateExternalUrl } from './security';

export interface CheckExecutionOutcome {
  checkRun: CheckRunRow;
  incidentOpened?: IncidentRow;
  incidentResolved?: IncidentRow;
  alertsSent: DispatchResult[];
}

export interface MonitorStats {
  uptime24h: number | null;
  uptime7d: number | null;
  uptime30d: number | null;
  avgLatencyMs: number | null;
  totalChecks24h: number;
  dailyBars: Array<{ date: string; status: 'up' | 'degraded' | 'down' | 'empty'; uptime: number | null; checks: number }>;
}

export function extractJsonPath(data: unknown, path: string): unknown {
  const segments = path.split('.').filter(Boolean);
  let current: unknown = data;
  for (const seg of segments) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) return undefined;
      current = current[idx];
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[seg];
    } else {
      return undefined;
    }
  }
  return current;
}

export async function executeProbe(opts: {
  url: string;
  method?: string;
  expectedStatus?: number;
  keyword?: string | null;
  jsonPath?: string | null;
  jsonExpected?: string | null;
  headers?: Record<string, string>;
  timeoutMs?: number;
  checkSsl?: boolean;
}): Promise<{
  status: 'up' | 'down';
  statusCode: number | null;
  latencyMs: number;
  sslOk: number | null;
  errorMessage: string | null;
}> {
  const validation = validateExternalUrl(opts.url);
  if (!validation.ok) {
    return {
      status: 'down',
      statusCode: null,
      latencyMs: 0,
      sslOk: opts.checkSsl ? 0 : null,
      errorMessage: validation.error || 'Blocked URL',
    };
  }

  const targetUrl = validation.normalizedUrl!;
  const isHttps = targetUrl.startsWith('https://');
  if (opts.checkSsl && !isHttps) {
    return {
      status: 'down',
      statusCode: null,
      latencyMs: 0,
      sslOk: 0,
      errorMessage: 'SSL check enabled but URL does not use HTTPS',
    };
  }

  const timeoutMs = Math.min(Math.max(opts.timeoutMs ?? 10000, 1000), 30000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();

  try {
    const headers: Record<string, string> = {
      'User-Agent': 'CodePocket-Monitor/1.0 (+https://codepocket.dev)',
      ...(opts.headers || {}),
    };

    const res = await fetch(targetUrl, {
      method: opts.method || 'GET',
      headers,
      redirect: 'follow',
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - started);
    const expectedStatus = opts.expectedStatus ?? 200;

    if (res.status !== expectedStatus) {
      return {
        status: 'down',
        statusCode: res.status,
        latencyMs,
        sslOk: opts.checkSsl ? (isHttps ? 1 : 0) : null,
        errorMessage: `Expected HTTP ${expectedStatus}, got ${res.status}`,
      };
    }

    const needBody = Boolean(opts.keyword || opts.jsonPath);
    if (needBody && (opts.method || 'GET') !== 'HEAD') {
      const bodyText = await res.text();
      if (opts.keyword && !bodyText.includes(opts.keyword)) {
        return {
          status: 'down',
          statusCode: res.status,
          latencyMs,
          sslOk: opts.checkSsl ? 1 : null,
          errorMessage: `Keyword "${opts.keyword}" not found in response`,
        };
      }
      if (opts.jsonPath) {
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(bodyText);
        } catch {
          return {
            status: 'down',
            statusCode: res.status,
            latencyMs,
            sslOk: opts.checkSsl ? 1 : null,
            errorMessage: 'Response is not valid JSON for JSON path assertion',
          };
        }
        const actual = extractJsonPath(parsedJson, opts.jsonPath);
        if (actual === undefined) {
          return {
            status: 'down',
            statusCode: res.status,
            latencyMs,
            sslOk: opts.checkSsl ? 1 : null,
            errorMessage: `JSON path "${opts.jsonPath}" missing in response`,
          };
        }
        if (opts.jsonExpected !== null && opts.jsonExpected !== undefined && opts.jsonExpected !== '') {
          const actualStr = typeof actual === 'string' ? actual : JSON.stringify(actual);
          if (actualStr !== opts.jsonExpected) {
            return {
              status: 'down',
              statusCode: res.status,
              latencyMs,
              sslOk: opts.checkSsl ? 1 : null,
              errorMessage: `JSON "${opts.jsonPath}" expected "${opts.jsonExpected}", got "${actualStr}"`,
            };
          }
        }
      }
    }

    return {
      status: 'up',
      statusCode: res.status,
      latencyMs,
      sslOk: opts.checkSsl ? (isHttps ? 1 : 0) : null,
      errorMessage: null,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - started);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      status: 'down',
      statusCode: null,
      latencyMs,
      sslOk: opts.checkSsl ? 0 : null,
      errorMessage: isAbort
        ? `Request timed out after ${timeoutMs}ms`
        : err instanceof Error
          ? err.message
          : 'Network error',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runCheckForMonitor(
  env: Env,
  monitor: MonitorRow,
  userPlan: PlanId,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<CheckExecutionOutcome> {
  let headers: Record<string, string> = {};
  try {
    headers = JSON.parse(monitor.headers_json || '{}');
  } catch {
    headers = {};
  }

  const probe = await executeProbe({
    url: monitor.url,
    method: monitor.method,
    expectedStatus: monitor.expected_status,
    keyword: monitor.keyword,
    jsonPath: monitor.json_path,
    jsonExpected: monitor.json_expected,
    headers,
    timeoutMs: monitor.timeout_ms,
    checkSsl: monitor.check_ssl === 1,
  });

  const checkRun: CheckRunRow = {
    id: randomId('chk'),
    monitor_id: monitor.id,
    status: probe.status,
    status_code: probe.statusCode,
    latency_ms: probe.latencyMs,
    ssl_ok: probe.sslOk,
    error_message: probe.errorMessage,
    checked_at: nowSec,
  };

  await env.DB.prepare(
    `INSERT INTO check_runs (id, monitor_id, status, status_code, latency_ms, ssl_ok, error_message, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      checkRun.id,
      checkRun.monitor_id,
      checkRun.status,
      checkRun.status_code,
      checkRun.latency_ms,
      checkRun.ssl_ok,
      checkRun.error_message,
      checkRun.checked_at
    )
    .run();

  const nextCheckAt = nowSec + monitor.interval_seconds;
  let incidentOpened: IncidentRow | undefined;
  let incidentResolved: IncidentRow | undefined;
  let alertsSent: DispatchResult[] = [];
  let lastAlertedAt = monitor.last_alerted_at;

  const openIncident = await env.DB.prepare(
    `SELECT * FROM incidents WHERE monitor_id = ? AND status = 'open' ORDER BY started_at DESC LIMIT 1`
  )
    .bind(monitor.id)
    .first<IncidentRow>();

  if (probe.status === 'down') {
    const consecutiveFailures = (monitor.consecutive_failures || 0) + 1;
    const threshold = Math.max(1, monitor.failure_threshold || 2);
    const shouldBeDown = consecutiveFailures >= threshold;
    const newStatus = shouldBeDown ? 'down' : monitor.status === 'pending' ? 'down' : monitor.status;

    if (shouldBeDown && !openIncident) {
      const incident: IncidentRow = {
        id: randomId('inc'),
        monitor_id: monitor.id,
        user_id: monitor.user_id,
        status: 'open',
        cause: probe.errorMessage || 'Monitor check failed',
        started_at: nowSec,
        resolved_at: null,
        duration_seconds: null,
      };
      await env.DB.prepare(
        `INSERT INTO incidents (id, monitor_id, user_id, status, cause, started_at, resolved_at, duration_seconds)
         VALUES (?, ?, ?, 'open', ?, ?, NULL, NULL)`
      )
        .bind(incident.id, incident.monitor_id, incident.user_id, incident.cause, incident.started_at)
        .run();
      incidentOpened = incident;

      const cooldown = Math.max(0, monitor.cooldown_seconds ?? 300);
      const canAlert = !lastAlertedAt || nowSec - lastAlertedAt >= cooldown;
      if (canAlert) {
        alertsSent = await dispatchMonitorAlert(env, monitor, userPlan, {
          event: 'incident.opened',
          monitor: {
            id: monitor.id,
            name: monitor.name,
            url: monitor.url,
            status: 'down',
          },
          incident: {
            id: incident.id,
            cause: incident.cause,
            started_at: incident.started_at,
          },
          timestamp: new Date(nowSec * 1000).toISOString(),
        });
        lastAlertedAt = nowSec;
      }
    }

    await env.DB.prepare(
      `UPDATE monitors
       SET status = ?, consecutive_failures = ?, last_checked_at = ?, next_check_at = ?,
           last_status_code = ?, last_latency_ms = ?, last_error = ?, last_alerted_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        newStatus,
        consecutiveFailures,
        nowSec,
        nextCheckAt,
        probe.statusCode,
        probe.latencyMs,
        probe.errorMessage,
        lastAlertedAt,
        nowSec,
        monitor.id
      )
      .run();
  } else {
    // UP
    if (openIncident) {
      const duration = Math.max(0, nowSec - openIncident.started_at);
      await env.DB.prepare(
        `UPDATE incidents SET status = 'resolved', resolved_at = ?, duration_seconds = ? WHERE id = ?`
      )
        .bind(nowSec, duration, openIncident.id)
        .run();
      incidentResolved = {
        ...openIncident,
        status: 'resolved',
        resolved_at: nowSec,
        duration_seconds: duration,
      };

      alertsSent = await dispatchMonitorAlert(env, monitor, userPlan, {
        event: 'incident.resolved',
        monitor: {
          id: monitor.id,
          name: monitor.name,
          url: monitor.url,
          status: 'up',
        },
        incident: {
          id: openIncident.id,
          cause: openIncident.cause,
          started_at: openIncident.started_at,
          resolved_at: nowSec,
          duration_seconds: duration,
        },
        timestamp: new Date(nowSec * 1000).toISOString(),
      });
    }

    await env.DB.prepare(
      `UPDATE monitors
       SET status = 'up', consecutive_failures = 0, last_checked_at = ?, next_check_at = ?,
           last_status_code = ?, last_latency_ms = ?, last_error = NULL, updated_at = ?
       WHERE id = ?`
    )
      .bind(nowSec, nextCheckAt, probe.statusCode, probe.latencyMs, nowSec, monitor.id)
      .run();
  }

  return { checkRun, incidentOpened, incidentResolved, alertsSent };
}

export const CRON_GRACE_SECONDS = 5;

export async function runScheduledChecks(
  env: Env,
  nowSec = Math.floor(Date.now() / 1000),
  limit = 100
): Promise<{ checked: number; up: number; down: number; incidentsOpened: number; incidentsResolved: number }> {
  const dueThreshold = nowSec + CRON_GRACE_SECONDS;
  const due = await env.DB.prepare(
    `SELECT m.*, u.plan AS user_plan
     FROM monitors m
     INNER JOIN users u ON u.id = m.user_id
     WHERE m.is_active = 1 AND m.next_check_at <= ?
     ORDER BY m.next_check_at ASC
     LIMIT ?`
  )
    .bind(dueThreshold, limit)
    .all<MonitorRow & { user_plan: PlanId }>();

  const monitors = due.results || [];
  let up = 0;
  let down = 0;
  let incidentsOpened = 0;
  let incidentsResolved = 0;

  // Bounded concurrency (batch size 10)
  const batchSize = 10;
  for (let i = 0; i < monitors.length; i += batchSize) {
    const batch = monitors.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map((m) => runCheckForMonitor(env, m, m.user_plan || 'free', nowSec))
    );
    for (const r of results) {
      if (r.checkRun.status === 'up') up++;
      else down++;
      if (r.incidentOpened) incidentsOpened++;
      if (r.incidentResolved) incidentsResolved++;
    }
  }

  return {
    checked: monitors.length,
    up,
    down,
    incidentsOpened,
    incidentsResolved,
  };
}

export async function getMonitorStats(
  env: Env,
  monitorId: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<MonitorStats> {
  const since30d = nowSec - 30 * 86400;
  const since7d = nowSec - 7 * 86400;
  const since24h = nowSec - 86400;

  const runsResult = await env.DB.prepare(
    `SELECT status, latency_ms, checked_at
     FROM check_runs
     WHERE monitor_id = ? AND checked_at >= ?
     ORDER BY checked_at ASC`
  )
    .bind(monitorId, since30d)
    .all<{ status: 'up' | 'down'; latency_ms: number; checked_at: number }>();

  const runs = runsResult.results || [];

  let c24 = 0, u24 = 0, latSum = 0;
  let c7 = 0, u7 = 0;
  let c30 = 0, u30 = 0;

  const dayMap = new Map<string, { up: number; total: number }>();

  for (const r of runs) {
    c30++;
    if (r.status === 'up') u30++;
    if (r.checked_at >= since7d) {
      c7++;
      if (r.status === 'up') u7++;
    }
    if (r.checked_at >= since24h) {
      c24++;
      if (r.status === 'up') u24++;
      latSum += r.latency_ms;
    }

    const dayKey = new Date(r.checked_at * 1000).toISOString().slice(0, 10);
    const bucket = dayMap.get(dayKey) || { up: 0, total: 0 };
    bucket.total++;
    if (r.status === 'up') bucket.up++;
    dayMap.set(dayKey, bucket);
  }

  const pct = (u: number, c: number) => (c > 0 ? Math.round((u / c) * 10000) / 100 : null);

  const dailyBars: MonitorStats['dailyBars'] = [];
  for (let i = 29; i >= 0; i--) {
    const dayDate = new Date((nowSec - i * 86400) * 1000).toISOString().slice(0, 10);
    const b = dayMap.get(dayDate);
    if (!b || b.total === 0) {
      dailyBars.push({ date: dayDate, status: 'empty', uptime: null, checks: 0 });
    } else {
      const upPct = Math.round((b.up / b.total) * 10000) / 100;
      const status = upPct >= 99.5 ? 'up' : upPct >= 90 ? 'degraded' : 'down';
      dailyBars.push({ date: dayDate, status, uptime: upPct, checks: b.total });
    }
  }

  return {
    uptime24h: pct(u24, c24),
    uptime7d: pct(u7, c7),
    uptime30d: pct(u30, c30),
    avgLatencyMs: c24 > 0 ? Math.round(latSum / c24) : null,
    totalChecks24h: c24,
    dailyBars,
  };
}
