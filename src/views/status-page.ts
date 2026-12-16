import { escapeHtml } from '../security';
import type { IncidentRow, MonitorRow, StatusPageRow } from '../types';
import type { MonitorStats } from '../monitor-engine';
import { renderPageShell } from './layout';

export interface StatusPageMonitorView {
  monitor: MonitorRow;
  stats: MonitorStats;
}

export function renderPublicStatusPage(
  page: StatusPageRow,
  monitors: StatusPageMonitorView[],
  incidents: Array<IncidentRow & { monitor_name: string }>
): string {
  const downCount = monitors.filter((m) => m.monitor.status === 'down').length;
  const overallClass = downCount === 0 ? 'pill-up' : 'pill-down';
  const overallText =
    monitors.length === 0
      ? 'No Monitors Configured Yet'
      : downCount === 0
        ? 'All Systems Operational'
        : `${downCount} Service${downCount > 1 ? 's' : ''} Experiencing Issues`;

  const monitorCards =
    monitors.length === 0
      ? `<div class="card"><p class="muted" style="margin:0;">No monitors have been attached to this status page yet.</p></div>`
      : monitors
          .map(({ monitor, stats }) => {
            const stClass =
              monitor.status === 'up'
                ? 'pill-up'
                : monitor.status === 'down'
                  ? 'pill-down'
                  : 'pill-paused';
            const uptimeStr = stats.uptime30d !== null ? `${stats.uptime30d.toFixed(2)}%` : '—';
            const latStr = stats.avgLatencyMs !== null ? `${stats.avgLatencyMs}ms avg` : '—';
            const barsHtml = stats.dailyBars
              .map((b) => {
                const cls =
                  b.status === 'up'
                    ? 'bar-up'
                    : b.status === 'degraded'
                      ? 'bar-degraded'
                      : b.status === 'down'
                        ? 'bar-down'
                        : '';
                const tip =
                  b.uptime !== null ? `${b.date}: ${b.uptime}% (${b.checks} checks)` : `${b.date}: no data`;
                return `<div class="bar ${cls}" title="${escapeHtml(tip)}"></div>`;
              })
              .join('');

            return `
            <div class="card" style="padding:18px 20px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
                <div>
                  <strong style="font-size:1.03rem;">${escapeHtml(monitor.name)}</strong>
                  <div class="muted mono" style="font-size:0.8rem;">${escapeHtml(monitor.url)}</div>
                </div>
                <div style="display:flex;align-items:center;gap:12px;">
                  <span class="muted mono" style="font-size:0.84rem;">${latStr}</span>
                  <span class="mono" style="font-weight:700;font-size:0.9rem;">${uptimeStr}</span>
                  <span class="pill ${stClass}"><span class="dot"></span> ${escapeHtml(monitor.status.toUpperCase())}</span>
                </div>
              </div>
              <div class="bars">${barsHtml}</div>
              <div style="display:flex;justify-content:space-between;font-size:0.76rem;margin-top:6px;" class="muted">
                <span>30 days ago</span>
                <span>30-day uptime: ${uptimeStr}</span>
                <span>Today</span>
              </div>
            </div>`;
          })
          .join('');

  const incidentsHtml =
    incidents.length === 0
      ? `<p class="muted" style="margin:0;">No incidents recorded in the last 30 days.</p>`
      : `<div style="display:grid;gap:12px;">${incidents
          .map((inc) => {
            const started = new Date(inc.started_at * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
            const dur =
              inc.duration_seconds !== null
                ? `${Math.max(1, Math.round(inc.duration_seconds / 60))}m`
                : 'Ongoing';
            return `
            <div style="padding:12px 14px;border:1px solid var(--border);border-radius:10px;background:var(--bg-subtle);">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <strong>${escapeHtml(inc.monitor_name)}</strong>
                <span class="pill ${inc.status === 'open' ? 'pill-down' : 'pill-up'}">${escapeHtml(inc.status.toUpperCase())} • ${dur}</span>
              </div>
              <div class="muted" style="font-size:0.86rem;margin-top:4px;">${escapeHtml(inc.cause)}</div>
              <div class="muted mono" style="font-size:0.78rem;margin-top:4px;">Started: ${started}</div>
            </div>`;
          })
          .join('')}</div>`;

  const body = `
  <section style="padding:44px 0;">
    <div class="container" style="max-width:860px;">
      <div class="card" style="margin-bottom:22px;display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;">
        <div>
          <h1 style="margin:0 0 6px;font-size:1.75rem;">${escapeHtml(page.title)}</h1>
          ${page.description ? `<p class="muted" style="margin:0;">${escapeHtml(page.description)}</p>` : ''}
        </div>
        <span class="pill ${overallClass}" style="font-size:0.9rem;padding:7px 14px;">
          <span class="dot"></span> ${escapeHtml(overallText)}
        </span>
      </div>

      <div style="display:grid;gap:14px;margin-bottom:28px;">
        ${monitorCards}
      </div>

      <div class="card">
        <h2 style="margin:0 0 14px;font-size:1.15rem;">Recent Incidents</h2>
        ${incidentsHtml}
      </div>

      <div class="muted" style="text-align:center;font-size:0.84rem;margin-top:26px;">
        Monitoring powered by <a href="https://codepocket.dev/?ref=status&amp;utm_source=status&amp;utm_medium=referral#ping" style="color:var(--accent);font-weight:700;">CodePocket</a>
        ${
          downCount === 0
            ? ` · <a href="https://codepocket.dev/?ref=status&amp;utm_source=status&amp;utm_medium=referral#ping" style="color:var(--text);text-decoration:underline;">Create a free status page →</a>`
            : ''
        }
      </div>
    </div>
  </section>`;

  return renderPageShell({
    title: `${page.title} — Status`,
    description: page.description || `Live uptime status for ${page.title}`,
    noindex: true,
    user: null,
    body,
    hideFooter: true,
  });
}
