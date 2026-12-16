import { escapeHtml } from '../security';
import type { BillingProvider, SafeUser } from '../types';
import { BASE_CSS, BRAND_LOGO_SVG, THEME_SCRIPT } from './layout';

export function renderDashboardPage(user: SafeUser, billingProvider: BillingProvider): string {
  const dashCss = `
    .dash-wrap { padding: 26px 0 60px; }
    .tabs {
      display: flex; gap: 6px; border-bottom: 1px solid var(--border);
      margin-bottom: 22px; overflow-x: auto; padding-bottom: 2px;
    }
    .tab-btn {
      padding: 10px 16px; border: 0; background: transparent; color: var(--text-muted);
      font-weight: 600; font-size: 0.92rem; cursor: pointer;
      border-bottom: 2px solid transparent; white-space: nowrap;
    }
    .tab-btn.active { color: var(--accent); border-bottom-color: var(--accent); }
    .kpi-val { font-size: 1.75rem; font-weight: 800; letter-spacing: -0.02em; margin-top: 6px; }
    .panel { display: none; }
    .panel.active { display: block; }
    .toast {
      position: fixed; right: 20px; bottom: 20px; z-index: 60;
      padding: 12px 16px; border-radius: 10px; background: var(--bg-elev);
      border: 1px solid var(--border); box-shadow: var(--shadow);
      font-size: 0.9rem; max-width: 380px; display: none;
    }
    .toast.ok { border-color: var(--accent); }
    .toast.err { border-color: var(--danger); color: var(--danger); }
    .modal-backdrop {
      position: fixed; inset: 0; background: rgba(2,6,23,0.72); z-index: 50;
      display: none; align-items: center; justify-content: center; padding: 16px;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: 100%; max-width: 600px; max-height: 90vh; overflow-y: auto;
      background: var(--bg-elev); border: 1px solid var(--border);
      border-radius: 14px; padding: 22px; box-shadow: var(--shadow);
    }
    .row-actions { display: flex; gap: 6px; flex-wrap: wrap; }
    .spark { display: flex; gap: 2px; height: 22px; align-items: flex-end; min-width: 90px; }
    .spark i { flex: 1; border-radius: 2px; display: block; min-width: 3px; }
  `;

  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Dashboard — CodePocket</title>
  <meta name="robots" content="noindex, nofollow" />
  <style>${BASE_CSS}${dashCss}</style>
  ${THEME_SCRIPT}
</head>
<body>
  <header class="nav">
    <div class="container nav-inner">
      <a class="brand" href="/">
        ${BRAND_LOGO_SVG}
        <span>CodePocket</span>
        <span id="plan-badge" class="brand-badge">${escapeHtml(user.plan.toUpperCase())}</span>
      </a>
      <div class="nav-actions">
        <span class="muted" style="font-size:0.86rem;">${escapeHtml(user.email)}</span>
        <button class="btn btn-sm btn-outline" type="button" onclick="window.__toggleTheme()">Theme</button>
        <button id="logout-btn" class="btn btn-sm btn-outline" type="button">Log out</button>
      </div>
    </div>
  </header>

  <main class="container dash-wrap">
    <div class="grid grid-4" style="margin-bottom:22px;">
      <div class="card" style="padding:16px 18px;">
        <div class="muted" style="font-size:0.8rem;">Monitors</div>
        <div id="kpi-monitors" class="kpi-val">—</div>
      </div>
      <div class="card" style="padding:16px 18px;">
        <div class="muted" style="font-size:0.8rem;">24h Avg Uptime</div>
        <div id="kpi-uptime" class="kpi-val">—</div>
      </div>
      <div class="card" style="padding:16px 18px;">
        <div class="muted" style="font-size:0.8rem;">24h Avg Latency</div>
        <div id="kpi-latency" class="kpi-val">—</div>
      </div>
      <div class="card" style="padding:16px 18px;">
        <div class="muted" style="font-size:0.8rem;">Open Incidents</div>
        <div id="kpi-incidents" class="kpi-val">—</div>
      </div>
    </div>

    <div class="tabs" role="tablist">
      <button class="tab-btn active" data-tab="monitors">Monitors</button>
      <button class="tab-btn" data-tab="channels">Alert Channels</button>
      <button class="tab-btn" data-tab="incidents">Incidents</button>
      <button class="tab-btn" data-tab="status-pages">Status Pages</button>
      <button class="tab-btn" data-tab="billing">Billing &amp; API</button>
    </div>

    <!-- MONITORS PANEL -->
    <section id="panel-monitors" class="panel active">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;gap:10px;flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;font-size:1.25rem;">Your Monitors</h2>
          <div id="monitor-quota" class="muted" style="font-size:0.84rem;">Loading...</div>
        </div>
        <div style="display:flex;gap:8px;">
          <button id="refresh-all-btn" class="btn btn-sm btn-outline" type="button">Refresh</button>
          <button id="open-monitor-modal" class="btn btn-sm btn-primary" type="button">+ New Monitor</button>
        </div>
      </div>
      <div id="monitors-list" style="display:grid;gap:14px;">
        <div class="card muted">Loading monitors...</div>
      </div>
    </section>

    <!-- ALERT CHANNELS PANEL -->
    <section id="panel-channels" class="panel">
      <div class="grid grid-2">
        <div class="card">
          <h3 style="margin-top:0;">Add Alert Channel</h3>
          <form id="channel-form" style="display:grid;gap:12px;">
            <div>
              <label class="label">Channel Type</label>
              <select id="ch-type" class="select">
                <option value="email">Email (Resend)</option>
                <option value="telegram">Telegram Bot (Pocket+)</option>
                <option value="discord">Discord Webhook (Pocket+)</option>
                <option value="slack">Slack Incoming Webhook (Pocket+)</option>
                <option value="webhook">Custom HMAC Webhook (Pocket+)</option>
              </select>
            </div>
            <div>
              <label class="label">Name</label>
              <input id="ch-name" class="input" required placeholder="Ops Telegram / Founder Email" />
            </div>
            <div id="ch-dynamic-fields" style="display:grid;gap:10px;"></div>
            <button class="btn btn-primary" type="submit">Save Channel</button>
          </form>
        </div>
        <div class="card">
          <h3 style="margin-top:0;">Configured Channels</h3>
          <div id="channels-list" style="display:grid;gap:10px;">
            <p class="muted">Loading channels...</p>
          </div>
        </div>
      </div>
    </section>

    <!-- INCIDENTS PANEL -->
    <section id="panel-incidents" class="panel">
      <div class="card table-wrap">
        <h3 style="margin-top:0;">Incident Log</h3>
        <table>
          <thead>
            <tr>
              <th>Monitor</th>
              <th>Status</th>
              <th>Cause</th>
              <th>Started (UTC)</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody id="incidents-tbody">
            <tr><td colspan="5" class="muted">Loading incidents...</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- STATUS PAGES PANEL -->
    <section id="panel-status-pages" class="panel">
      <div class="grid grid-2">
        <div class="card">
          <h3 style="margin-top:0;">Create Public Status Page</h3>
          <form id="sp-form" style="display:grid;gap:12px;">
            <div>
              <label class="label">Title</label>
              <input id="sp-title" class="input" required placeholder="Acme API Status" />
            </div>
            <div>
              <label class="label">URL Slug</label>
              <input id="sp-slug" class="input mono" required placeholder="acme-api" />
              <div class="muted" style="font-size:0.78rem;margin-top:4px;">Public URL: <code class="mono">/status/&lt;slug&gt;</code></div>
            </div>
            <div>
              <label class="label">Description (optional)</label>
              <input id="sp-desc" class="input" placeholder="Real-time availability for Acme services" />
            </div>
            <div>
              <label class="label">Select Monitors</label>
              <div id="sp-monitor-checks" style="display:grid;gap:6px;max-height:170px;overflow-y:auto;padding:8px;border:1px solid var(--border);border-radius:8px;">
                <span class="muted" style="font-size:0.84rem;">Create monitors first</span>
              </div>
            </div>
            <button class="btn btn-primary" type="submit">Publish Status Page</button>
          </form>
        </div>
        <div class="card">
          <h3 style="margin-top:0;">Your Status Pages</h3>
          <div id="sp-list" style="display:grid;gap:10px;">
            <p class="muted">Loading status pages...</p>
          </div>
        </div>
      </div>
    </section>

    <!-- BILLING & API PANEL -->
    <section id="panel-billing" class="panel">
      <div id="checkout-intent-banner" class="card" style="display:none;margin-bottom:18px;border-color:var(--accent);background:var(--accent-soft);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;">
          <div>
            <strong id="checkout-intent-title" style="font-size:1.05rem;">Complete your upgrade</strong>
            <div id="checkout-intent-sub" class="muted" style="font-size:0.86rem;margin-top:2px;"></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button id="checkout-intent-btn" class="btn btn-primary" type="button">Continue to Checkout →</button>
            <button id="checkout-intent-dismiss" class="btn btn-outline btn-sm" type="button">Stay on Free</button>
          </div>
        </div>
      </div>
      <div class="grid grid-2">
        <div class="card">
          <h3 style="margin-top:0;">Your Plan &amp; Upgrades</h3>
          <div id="billing-summary" style="margin-bottom:16px;">Loading billing...</div>
          <div style="display:flex;gap:8px;margin-bottom:14px;">
            <button type="button" class="btn btn-sm btn-primary" data-bill-cycle="monthly">Monthly</button>
            <button type="button" class="btn btn-sm btn-outline" data-bill-cycle="yearly">Yearly (Save 20%)</button>
          </div>
          <div style="display:grid;gap:10px;">
            <button class="btn btn-primary" type="button" onclick="window.__checkout('pocket')">
              Upgrade to Pocket — $5/mo ($48/yr)
            </button>
            <button class="btn btn-outline" type="button" onclick="window.__checkout('team')">
              Upgrade to Team — $12/mo ($115/yr)
            </button>
            <button id="btn-billing-portal" class="btn btn-outline" type="button" style="display:none;" onclick="window.__openPortal()">
              Manage Subscription &amp; Invoices (Stripe Portal)
            </button>
            ${
              billingProvider === 'demo'
                ? `<div style="padding:10px 12px;border-radius:8px;background:var(--warn-soft);color:var(--warn);font-size:0.83rem;">
                    Demo billing mode is active (<code>BILLING_PROVIDER=demo</code>). Clicking upgrade switches your plan instantly for local testing.
                    <div style="margin-top:8px;">
                      <button class="btn btn-sm btn-outline" type="button" onclick="window.__demoResetFree()">Reset to Free</button>
                    </div>
                   </div>`
                : `<div class="muted" style="font-size:0.82rem;">Checkout powered by <strong>${escapeHtml(billingProvider.toUpperCase())}</strong>. Plans activate automatically via verified webhooks.</div>`
            }
          </div>
        </div>
        <div class="card">
          <h3 style="margin-top:0;">Incident History REST API (Team)</h3>
          <p class="muted" style="font-size:0.88rem;">Use your personal API key to query incident history programmatically:</p>
          <pre class="mono" style="background:var(--bg);padding:12px;border-radius:8px;border:1px solid var(--border);overflow-x:auto;font-size:0.8rem;">curl -H "Authorization: Bearer ${escapeHtml(user.api_key)}" \\
  "https://codepocket.dev/api/incidents"</pre>
          <div style="margin-top:14px;">
            <div class="label">Your API Key</div>
            <input class="input mono" readonly value="${escapeHtml(user.api_key)}" onclick="this.select()" />
          </div>
        </div>
      </div>
    </section>
  </main>

  <!-- CREATE / EDIT MONITOR MODAL -->
  <div id="monitor-modal" class="modal-backdrop">
    <div class="modal">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <h3 id="modal-title" style="margin:0;">New Monitor</h3>
        <button id="close-monitor-modal" class="btn btn-sm btn-outline" type="button">Close</button>
      </div>
      <form id="monitor-form" style="display:grid;gap:12px;">
        <input type="hidden" id="m-id" />
        <div class="grid grid-2">
          <div>
            <label class="label">Name</label>
            <input id="m-name" class="input" required placeholder="Production API" />
          </div>
          <div>
            <label class="label">HTTP Method</label>
            <select id="m-method" class="select">
              <option value="GET">GET</option>
              <option value="HEAD">HEAD</option>
              <option value="POST">POST</option>
            </select>
          </div>
        </div>
        <div>
          <label class="label">Target URL</label>
          <input id="m-url" class="input mono" type="url" required placeholder="https://api.example.com/health" />
        </div>
        <div class="grid grid-3">
          <div>
            <label class="label">Expected Status</label>
            <input id="m-status" class="input mono" type="number" value="200" min="100" max="599" />
          </div>
          <div>
            <label class="label">Interval (sec)</label>
            <select id="m-interval" class="select">
              <option value="300">5 min (Free+)</option>
              <option value="60">1 min (Pocket &amp; Team)</option>
            </select>
          </div>
          <div>
            <label class="label">Timeout (ms)</label>
            <input id="m-timeout" class="input mono" type="number" value="10000" min="1000" max="30000" />
          </div>
        </div>
        <div class="grid grid-2">
          <div>
            <label class="label">Keyword Assertion (Pocket+)</label>
            <input id="m-keyword" class="input mono" placeholder="optional substring" />
          </div>
          <div>
            <label class="label">Failure Threshold</label>
            <input id="m-threshold" class="input mono" type="number" value="2" min="1" max="5" />
          </div>
        </div>
        <div class="grid grid-2">
          <div>
            <label class="label">JSON Path (Pocket+)</label>
            <input id="m-json-path" class="input mono" placeholder="e.g. status or db.ok" />
          </div>
          <div>
            <label class="label">Expected JSON Value</label>
            <input id="m-json-expected" class="input mono" placeholder="e.g. ok or true" />
          </div>
        </div>
        <div>
          <label class="label">Custom Headers JSON (Team)</label>
          <input id="m-headers" class="input mono" placeholder='{"X-Health-Token":"secret"}' />
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:0.88rem;cursor:pointer;">
          <input id="m-ssl" type="checkbox" /> Enforce HTTPS / SSL check (Pocket+)
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
          <button id="cancel-monitor-modal" class="btn btn-outline" type="button">Cancel</button>
          <button class="btn btn-primary" type="submit">Save Monitor</button>
        </div>
      </form>
    </div>
  </div>

  <div id="toast" class="toast"></div>

  <script>
  (function(){
    const initialPlan = ${JSON.stringify(user.plan)};
    const state = {
      billingCycle: 'monthly',
      monitors: [],
      channels: [],
      incidents: [],
      statusPages: [],
      billing: null,
    };

    function esc(s) {
      return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    let toastTimer;
    function toast(msg, isErr) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.className = 'toast ' + (isErr ? 'err' : 'ok');
      el.style.display = 'block';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { el.style.display = 'none'; }, 3800);
    }

    async function api(path, opts) {
      const res = await fetch(path, {
        headers: { 'Content-Type': 'application/json', ...(opts && opts.headers ? opts.headers : {}) },
        ...opts,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ('Request failed (' + res.status + ')'));
      return data;
    }

    // Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-tab');
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + tab));
      });
    });

    if (location.hash === '#billing') {
      const b = document.querySelector('[data-tab="billing"]');
      if (b) b.click();
    }

    document.getElementById('logout-btn').addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' });
      location.href = '/login';
    });

    // Dynamic Channel Fields
    function renderChannelFields() {
      const t = document.getElementById('ch-type').value;
      const box = document.getElementById('ch-dynamic-fields');
      if (t === 'email') {
        box.innerHTML = '<div><label class="label">Recipient Email</label><input id="cf-to" class="input" type="email" required placeholder="alerts@yourdomain.com" /></div>';
      } else if (t === 'telegram') {
        box.innerHTML =
          '<div><label class="label">Bot Token (from @BotFather)</label><input id="cf-bot" class="input mono" required placeholder="123456:ABC-DEF..." /></div>' +
          '<div><label class="label">Chat ID</label><input id="cf-chat" class="input mono" required placeholder="-1001234567890" /></div>';
      } else if (t === 'discord') {
        box.innerHTML = '<div><label class="label">Discord Webhook URL</label><input id="cf-url" class="input mono" type="url" required placeholder="https://discord.com/api/webhooks/..." /></div>';
      } else if (t === 'slack') {
        box.innerHTML = '<div><label class="label">Slack Incoming Webhook URL</label><input id="cf-url" class="input mono" type="url" required placeholder="https://hooks.slack.com/services/..." /></div>';
      } else {
        box.innerHTML =
          '<div><label class="label">Webhook URL</label><input id="cf-url" class="input mono" type="url" required placeholder="https://your-app.com/hooks/codepocket" /></div>' +
          '<div><label class="label">HMAC Signing Secret (optional, auto-generated if empty)</label><input id="cf-secret" class="input mono" placeholder="whsec_..." /></div>';
      }
    }
    document.getElementById('ch-type').addEventListener('change', renderChannelFields);
    renderChannelFields();

    // Renderers
    function renderKpis() {
      const total = state.monitors.length;
      const up = state.monitors.filter((m) => m.status === 'up').length;
      const down = state.monitors.filter((m) => m.status === 'down').length;
      document.getElementById('kpi-monitors').textContent = total + ' (' + up + ' up' + (down ? ', ' + down + ' down' : '') + ')';

      const uptimes = state.monitors.map((m) => m.stats?.uptime24h).filter((x) => typeof x === 'number');
      document.getElementById('kpi-uptime').textContent = uptimes.length
        ? (uptimes.reduce((a, b) => a + b, 0) / uptimes.length).toFixed(2) + '%'
        : '—';

      const lats = state.monitors.map((m) => m.stats?.avgLatencyMs).filter((x) => typeof x === 'number');
      document.getElementById('kpi-latency').textContent = lats.length
        ? Math.round(lats.reduce((a, b) => a + b, 0) / lats.length) + ' ms'
        : '—';

      const openInc = state.incidents.filter((i) => i.status === 'open').length;
      document.getElementById('kpi-incidents').textContent = String(openInc);
    }

    function renderMonitors() {
      const box = document.getElementById('monitors-list');
      const quota = document.getElementById('monitor-quota');
      if (state.billing) {
        quota.textContent = state.monitors.length + ' / ' + state.billing.limits.maxMonitors + ' monitors used on ' + state.billing.plan.toUpperCase() + ' plan';
      }
      if (!state.monitors.length) {
        box.innerHTML = '<div class="card"><p class="muted" style="margin:0;">No monitors yet. Click <strong>+ New Monitor</strong> to start checking your first URL.</p></div>';
        return;
      }
      box.innerHTML = state.monitors.map((m) => {
        const pillCls = m.status === 'up' ? 'pill-up' : m.status === 'down' ? 'pill-down' : m.status === 'paused' ? 'pill-paused' : 'pill-warn';
        const u24 = m.stats?.uptime24h != null ? m.stats.uptime24h.toFixed(2) + '%' : '—';
        const u7 = m.stats?.uptime7d != null ? m.stats.uptime7d.toFixed(2) + '%' : '—';
        const u30 = m.stats?.uptime30d != null ? m.stats.uptime30d.toFixed(2) + '%' : '—';
        const lat = m.last_latency_ms != null ? m.last_latency_ms + 'ms' : '—';
        const bars = (m.stats?.dailyBars || []).slice(-14).map((b) => {
          const c = b.status === 'up' ? 'var(--accent)' : b.status === 'degraded' ? 'var(--warn)' : b.status === 'down' ? 'var(--danger)' : 'var(--border)';
          return '<i style="height:100%;background:' + c + ';" title="' + esc(b.date + (b.uptime != null ? ': ' + b.uptime + '%' : ': no data')) + '"></i>';
        }).join('');
        const badgeMd = '[![Uptime](' + location.origin + '/badge/' + m.id + '.svg)](https://codepocket.dev/?ref=badge)';

        return '<div class="card" style="padding:18px;">' +
          '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;">' +
            '<div>' +
              '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
                '<strong style="font-size:1.05rem;">' + esc(m.name) + '</strong>' +
                '<span class="pill ' + pillCls + '"><span class="dot"></span> ' + esc(m.status.toUpperCase()) + '</span>' +
                '<span class="muted mono" style="font-size:0.78rem;">' + esc(m.method) + ' • every ' + m.interval_seconds + 's</span>' +
              '</div>' +
              '<div class="muted mono" style="font-size:0.82rem;margin-top:4px;">' + esc(m.url) + '</div>' +
              (m.last_error ? '<div style="color:var(--danger);font-size:0.82rem;margin-top:4px;">Last error: ' + esc(m.last_error) + '</div>' : '') +
            '</div>' +
            '<div class="row-actions">' +
              '<button class="btn btn-sm btn-primary" onclick="window.__checkNow(\\'' + m.id + '\\')">Check Now</button>' +
              '<button class="btn btn-sm btn-outline" onclick="window.__togglePause(\\'' + m.id + '\\',' + (m.is_active ? 'false' : 'true') + ')">' + (m.is_active ? 'Pause' : 'Resume') + '</button>' +
              '<button class="btn btn-sm btn-outline" onclick="window.__editMonitor(\\'' + m.id + '\\')">Edit</button>' +
              '<button class="btn btn-sm btn-outline" onclick="window.__showRuns(\\'' + m.id + '\\')">Checks</button>' +
              '<button class="btn btn-sm btn-danger" onclick="window.__deleteMonitor(\\'' + m.id + '\\')">Delete</button>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--border);font-size:0.84rem;">' +
            '<div style="display:flex;gap:16px;flex-wrap:wrap;">' +
              '<span>24h: <strong class="mono">' + u24 + '</strong></span>' +
              '<span>7d: <strong class="mono">' + u7 + '</strong></span>' +
              '<span>30d: <strong class="mono">' + u30 + '</strong></span>' +
              '<span>Last latency: <strong class="mono">' + lat + '</strong></span>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">' +
              '<div class="spark">' + bars + '</div>' +
              '<button class="btn btn-sm btn-outline" onclick="window.__copyText(\\'' + esc(badgeMd) + '\\')">Copy SVG Badge</button>' +
            '</div>' +
          '</div>' +
          '<div id="runs-' + m.id + '" style="display:none;margin-top:12px;padding-top:12px;border-top:1px solid var(--border);"></div>' +
        '</div>';
      }).join('');

      // Also populate monitor checkboxes in Status Page creator
      const spChecks = document.getElementById('sp-monitor-checks');
      spChecks.innerHTML = state.monitors.map((m) =>
        '<label style="display:flex;align-items:center;gap:8px;font-size:0.86rem;">' +
        '<input type="checkbox" name="sp-mon" value="' + esc(m.id) + '" checked /> ' + esc(m.name) +
        ' <span class="muted mono" style="font-size:0.78rem;">(' + esc(m.url) + ')</span></label>'
      ).join('');
    }

    function renderChannels() {
      const box = document.getElementById('channels-list');
      if (!state.channels.length) {
        box.innerHTML = '<p class="muted">No alert channels configured yet.</p>';
        return;
      }
      box.innerHTML = state.channels.map((c) => {
        const details = Object.entries(c.config || {}).map(([k, v]) => k + ': ' + v).join(' • ');
        return '<div style="padding:12px;border:1px solid var(--border);border-radius:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">' +
          '<div>' +
            '<span class="pill pill-up" style="margin-right:8px;">' + esc(c.type.toUpperCase()) + '</span>' +
            '<strong>' + esc(c.name) + '</strong>' +
            '<div class="muted mono" style="font-size:0.78rem;margin-top:4px;">' + esc(details) + '</div>' +
          '</div>' +
          '<div class="row-actions">' +
            '<button class="btn btn-sm btn-outline" onclick="window.__testChannel(\\'' + c.id + '\\')">Send Test Alert</button>' +
            '<button class="btn btn-sm btn-danger" onclick="window.__deleteChannel(\\'' + c.id + '\\')">Delete</button>' +
          '</div>' +
        '</div>';
      }).join('');
    }

    function renderIncidents() {
      const tb = document.getElementById('incidents-tbody');
      if (!state.incidents.length) {
        tb.innerHTML = '<tr><td colspan="5" class="muted">No incidents recorded yet. Smooth sailing!</td></tr>';
        return;
      }
      tb.innerHTML = state.incidents.map((i) => {
        const started = new Date(i.started_at * 1000).toISOString().replace('T', ' ').slice(0, 19);
        const dur = i.duration_seconds != null ? Math.max(1, Math.round(i.duration_seconds / 60)) + 'm' : 'Ongoing';
        return '<tr>' +
          '<td><strong>' + esc(i.monitor_name || i.monitor_id) + '</strong></td>' +
          '<td><span class="pill ' + (i.status === 'open' ? 'pill-down' : 'pill-up') + '">' + esc(i.status.toUpperCase()) + '</span></td>' +
          '<td class="muted">' + esc(i.cause) + '</td>' +
          '<td class="mono">' + started + '</td>' +
          '<td class="mono">' + dur + '</td>' +
        '</tr>';
      }).join('');
    }

    function renderStatusPages() {
      const box = document.getElementById('sp-list');
      if (!state.statusPages.length) {
        box.innerHTML = '<p class="muted">No public status pages yet.</p>';
        return;
      }
      box.innerHTML = state.statusPages.map((p) => {
        const url = '/status/' + encodeURIComponent(p.slug);
        return '<div style="padding:12px;border:1px solid var(--border);border-radius:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">' +
          '<div>' +
            '<strong>' + esc(p.title) + '</strong>' +
            '<div class="muted mono" style="font-size:0.8rem;"><a href="' + url + '" target="_blank" style="color:var(--accent);">' + url + ' ↗</a></div>' +
          '</div>' +
          '<button class="btn btn-sm btn-danger" onclick="window.__deleteStatusPage(\\'' + p.id + '\\')">Delete</button>' +
        '</div>';
      }).join('');
    }

    function renderBilling() {
      if (!state.billing) return;
      document.getElementById('plan-badge').textContent = state.billing.plan.toUpperCase();
      document.getElementById('billing-summary').innerHTML =
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">' +
          '<span class="pill pill-up">Current Plan: ' + esc(state.billing.plan.toUpperCase()) + '</span>' +
          '<span class="muted" style="font-size:0.84rem;">Min interval: ' + state.billing.limits.minIntervalSeconds + 's</span>' +
        '</div>' +
        '<div class="muted" style="font-size:0.86rem;">Monitors: <strong>' + state.billing.usage.monitors + ' / ' + state.billing.limits.maxMonitors + '</strong> • Status Pages: <strong>' + state.billing.usage.statusPages + ' / ' + state.billing.limits.maxStatusPages + '</strong></div>';
      const portalBtn = document.getElementById('btn-billing-portal');
      if (portalBtn) {
        portalBtn.style.display = state.billing.hasCustomerPortal ? 'inline-flex' : 'none';
      }
    }

    async function loadAll() {
      try {
        const [mRes, cRes, iRes, spRes, bRes] = await Promise.all([
          api('/api/monitors'),
          api('/api/channels'),
          api('/api/incidents'),
          api('/api/status-pages'),
          api('/api/billing'),
        ]);
        state.monitors = mRes.monitors || [];
        state.channels = cRes.channels || [];
        state.incidents = iRes.incidents || [];
        state.statusPages = spRes.status_pages || [];
        state.billing = bRes;
        renderKpis();
        renderMonitors();
        renderChannels();
        renderIncidents();
        renderStatusPages();
        renderBilling();
      } catch (err) {
        toast(err.message, true);
      }
    }

    // Monitor Modal
    const modal = document.getElementById('monitor-modal');
    function getDefaultIntervalSec() {
      const curPlan = (state.billing && state.billing.plan) || initialPlan;
      return (curPlan === 'pocket' || curPlan === 'team') ? '60' : '300';
    }
    function openModal(mon, prefill) {
      document.getElementById('modal-title').textContent = mon ? 'Edit Monitor' : 'New Monitor';
      document.getElementById('m-id').value = mon ? mon.id : '';
      document.getElementById('m-name').value = mon ? mon.name : (prefill?.name || '');
      document.getElementById('m-url').value = mon ? mon.url : (prefill?.url || '');
      document.getElementById('m-method').value = mon ? mon.method : 'GET';
      document.getElementById('m-status').value = mon ? mon.expected_status : (prefill?.status || 200);
      document.getElementById('m-interval').value = mon ? String(mon.interval_seconds) : getDefaultIntervalSec();
      document.getElementById('m-timeout').value = mon ? mon.timeout_ms : 10000;
      document.getElementById('m-keyword').value = mon?.keyword || '';
      document.getElementById('m-json-path').value = mon?.json_path || '';
      document.getElementById('m-json-expected').value = mon?.json_expected || '';
      document.getElementById('m-threshold').value = mon ? mon.failure_threshold : 2;
      document.getElementById('m-headers').value = mon && mon.headers_json && mon.headers_json !== '{}' ? mon.headers_json : '';
      document.getElementById('m-ssl').checked = Boolean(mon && mon.check_ssl);
      modal.classList.add('open');
    }
    function closeModal() { modal.classList.remove('open'); }
    document.getElementById('open-monitor-modal').addEventListener('click', () => openModal(null));
    document.getElementById('close-monitor-modal').addEventListener('click', closeModal);
    document.getElementById('cancel-monitor-modal').addEventListener('click', closeModal);
    document.getElementById('refresh-all-btn').addEventListener('click', loadAll);

    document.getElementById('monitor-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('m-id').value;
      let headers = {};
      const rawHeaders = document.getElementById('m-headers').value.trim();
      if (rawHeaders) {
        try { headers = JSON.parse(rawHeaders); } catch { toast('Custom headers must be valid JSON', true); return; }
      }
      const body = {
        name: document.getElementById('m-name').value.trim(),
        url: document.getElementById('m-url').value.trim(),
        method: document.getElementById('m-method').value,
        expected_status: Number(document.getElementById('m-status').value),
        interval_seconds: Number(document.getElementById('m-interval').value),
        timeout_ms: Number(document.getElementById('m-timeout').value),
        keyword: document.getElementById('m-keyword').value.trim() || null,
        json_path: document.getElementById('m-json-path').value.trim() || null,
        json_expected: document.getElementById('m-json-expected').value.trim() || null,
        failure_threshold: Number(document.getElementById('m-threshold').value),
        headers,
        check_ssl: document.getElementById('m-ssl').checked,
      };
      try {
        if (id) {
          await api('/api/monitors/' + id, { method: 'PATCH', body: JSON.stringify(body) });
          toast('Monitor updated');
        } else {
          await api('/api/monitors', { method: 'POST', body: JSON.stringify(body) });
          toast('Monitor created');
        }
        closeModal();
        loadAll();
      } catch (err) {
        toast(err.message, true);
      }
    });

    // Global action handlers
    window.__editMonitor = (id) => {
      const m = state.monitors.find((x) => x.id === id);
      if (m) openModal(m);
    };
    window.__checkNow = async (id) => {
      try {
        toast('Running live check...');
        const r = await api('/api/monitors/' + id + '/check', { method: 'POST' });
        toast('Check ' + r.check.status.toUpperCase() + ' (' + (r.check.status_code ?? 'ERR') + ', ' + r.check.latency_ms + 'ms)');
        loadAll();
      } catch (err) { toast(err.message, true); }
    };
    window.__togglePause = async (id, active) => {
      try {
        await api('/api/monitors/' + id, { method: 'PATCH', body: JSON.stringify({ is_active: active }) });
        toast(active ? 'Monitor resumed' : 'Monitor paused');
        loadAll();
      } catch (err) { toast(err.message, true); }
    };
    window.__deleteMonitor = async (id) => {
      if (!confirm('Delete this monitor and its check history?')) return;
      try {
        await api('/api/monitors/' + id, { method: 'DELETE' });
        toast('Monitor deleted');
        loadAll();
      } catch (err) { toast(err.message, true); }
    };
    window.__showRuns = async (id) => {
      const el = document.getElementById('runs-' + id);
      if (el.style.display === 'block') { el.style.display = 'none'; return; }
      el.style.display = 'block';
      el.innerHTML = '<span class="muted">Loading recent checks...</span>';
      try {
        const r = await api('/api/monitors/' + id + '/runs');
        const runs = r.runs || [];
        if (!runs.length) { el.innerHTML = '<span class="muted">No check runs yet. Click Check Now.</span>'; return; }
        el.innerHTML = '<table><thead><tr><th>Time (UTC)</th><th>Status</th><th>HTTP</th><th>Latency</th><th>Message</th></tr></thead><tbody>' +
          runs.slice(0, 12).map((x) =>
            '<tr><td class="mono">' + new Date(x.checked_at * 1000).toISOString().replace('T',' ').slice(0,19) + '</td>' +
            '<td><span class="pill ' + (x.status === 'up' ? 'pill-up' : 'pill-down') + '">' + x.status.toUpperCase() + '</span></td>' +
            '<td class="mono">' + (x.status_code ?? '—') + '</td>' +
            '<td class="mono">' + x.latency_ms + 'ms</td>' +
            '<td class="muted">' + esc(x.error_message || 'OK') + '</td></tr>'
          ).join('') + '</tbody></table>';
      } catch (err) { el.innerHTML = '<span style="color:var(--danger);">' + esc(err.message) + '</span>'; }
    };
    window.__copyText = async (txt) => {
      try { await navigator.clipboard.writeText(txt); toast('Copied SVG badge Markdown!'); } catch { toast(txt); }
    };

    // Channels form
    document.getElementById('channel-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const type = document.getElementById('ch-type').value;
      const name = document.getElementById('ch-name').value.trim();
      let config = {};
      if (type === 'email') config = { to: document.getElementById('cf-to').value.trim() };
      else if (type === 'telegram') config = { bot_token: document.getElementById('cf-bot').value.trim(), chat_id: document.getElementById('cf-chat').value.trim() };
      else if (type === 'discord' || type === 'slack') config = { webhook_url: document.getElementById('cf-url').value.trim() };
      else config = { url: document.getElementById('cf-url').value.trim(), secret: document.getElementById('cf-secret').value.trim() };
      try {
        await api('/api/channels', { method: 'POST', body: JSON.stringify({ type, name, config }) });
        document.getElementById('ch-name').value = '';
        toast('Alert channel saved');
        loadAll();
      } catch (err) { toast(err.message, true); }
    });
    window.__testChannel = async (id) => {
      try {
        const r = await api('/api/channels/' + id + '/test', { method: 'POST' });
        if (r.result?.ok) toast('Test alert delivered successfully!');
        else toast('Test alert failed: ' + (r.result?.error || 'Unknown error'), true);
      } catch (err) { toast(err.message, true); }
    };
    window.__deleteChannel = async (id) => {
      try {
        await api('/api/channels/' + id, { method: 'DELETE' });
        toast('Channel deleted');
        loadAll();
      } catch (err) { toast(err.message, true); }
    };

    // Status pages form
    document.getElementById('sp-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const monitor_ids = Array.from(document.querySelectorAll('input[name="sp-mon"]:checked')).map((el) => el.value);
      try {
        await api('/api/status-pages', {
          method: 'POST',
          body: JSON.stringify({
            title: document.getElementById('sp-title').value.trim(),
            slug: document.getElementById('sp-slug').value.trim(),
            description: document.getElementById('sp-desc').value.trim(),
            monitor_ids,
          }),
        });
        document.getElementById('sp-title').value = '';
        document.getElementById('sp-slug').value = '';
        document.getElementById('sp-desc').value = '';
        toast('Status page published!');
        loadAll();
      } catch (err) { toast(err.message, true); }
    });
    window.__deleteStatusPage = async (id) => {
      try {
        await api('/api/status-pages/' + id, { method: 'DELETE' });
        toast('Status page deleted');
        loadAll();
      } catch (err) { toast(err.message, true); }
    };

    // Billing
    function setBillingCycle(cycle) {
      state.billingCycle = cycle === 'yearly' ? 'yearly' : 'monthly';
      document.querySelectorAll('[data-bill-cycle]').forEach((b) => {
        b.className = 'btn btn-sm ' + (b.getAttribute('data-bill-cycle') === state.billingCycle ? 'btn-primary' : 'btn-outline');
      });
    }
    document.querySelectorAll('[data-bill-cycle]').forEach((btn) => {
      btn.addEventListener('click', () => setBillingCycle(btn.getAttribute('data-bill-cycle')));
    });
    window.__checkout = async (plan) => {
      try {
        const r = await api('/api/billing/checkout', {
          method: 'POST',
          body: JSON.stringify({ plan, cycle: state.billingCycle }),
        });
        if (r.provider === 'demo') {
          toast('Plan switched to ' + plan.toUpperCase() + ' (demo mode)');
          loadAll();
        } else if (r.url) {
          if (r.redirectedToPortal) {
            toast('Opening Stripe Customer Portal to switch or manage your plan...');
          }
          location.href = r.url;
        }
      } catch (err) { toast(err.message, true); }
    };
    window.__openPortal = async () => {
      try {
        const r = await api('/api/billing/portal', { method: 'POST' });
        if (r.url) location.href = r.url;
      } catch (err) { toast(err.message, true); }
    };
    window.__demoResetFree = async () => {
      try {
        await api('/api/billing/demo-switch', { method: 'POST', body: JSON.stringify({ plan: 'free' }) });
        toast('Switched back to Free plan');
        loadAll();
      } catch (err) { toast(err.message, true); }
    };

    // Handle onboarding & purchase intent query parameters (?plan=&period=, ?prefill_url=, ?billing=)
    const qs = new URLSearchParams(location.search);
    const intentPlan = qs.get('plan');
    const intentPeriod = qs.get('period') || qs.get('cycle');
    const prefillUrl = qs.get('prefill_url');
    const prefillStatusRaw = qs.get('prefill_status');
    const billingResult = qs.get('billing');

    if (billingResult === 'success') {
      toast('Payment received! Confirming your upgraded plan...');
    } else if (billingResult === 'canceled') {
      toast('Checkout canceled. Your current plan is unchanged.', true);
    }

    if (intentPlan === 'pocket' || intentPlan === 'team') {
      const cycle = intentPeriod === 'yearly' ? 'yearly' : 'monthly';
      setBillingCycle(cycle);
      const tabBtn = document.querySelector('[data-tab="billing"]');
      if (tabBtn) tabBtn.click();
      const banner = document.getElementById('checkout-intent-banner');
      if (banner && initialPlan === 'free') {
        const priceLabel = intentPlan === 'pocket'
          ? (cycle === 'yearly' ? '$48/year ($4/mo)' : '$5/month')
          : (cycle === 'yearly' ? '$115/year ($9.58/mo)' : '$12/month');
        const label = intentPlan === 'pocket' ? 'Pocket (25 monitors, 1-min checks)' : 'Team (100 monitors, 1-min checks)';
        document.getElementById('checkout-intent-title').textContent = 'Ready to upgrade to ' + label;
        document.getElementById('checkout-intent-sub').textContent = 'Selected billing: ' + priceLabel + '. Secure checkout powered by Stripe.';
        const goBtn = document.getElementById('checkout-intent-btn');
        goBtn.textContent = 'Continue to Checkout — ' + priceLabel + ' →';
        goBtn.onclick = () => window.__checkout(intentPlan);
        document.getElementById('checkout-intent-dismiss').onclick = () => { banner.style.display = 'none'; };
        banner.style.display = 'block';
      }
    }

    if (prefillUrl && /^https?:\\/\\//i.test(prefillUrl)) {
      let derivedName = 'My Endpoint';
      try {
        derivedName = new URL(prefillUrl).hostname;
      } catch {}
      const parsedStatus = Number(prefillStatusRaw);
      const prefillStatus = Number.isInteger(parsedStatus) && parsedStatus >= 100 && parsedStatus <= 599 ? parsedStatus : 200;
      if (intentPlan !== 'pocket' && intentPlan !== 'team') {
        openModal(null, { name: derivedName, url: prefillUrl, status: prefillStatus });
      }
      try {
        const cleanUrl = location.pathname + location.hash;
        history.replaceState(null, '', cleanUrl);
      } catch {}
    }

    loadAll();
  })();
  </script>
</body>
</html>`;
}
