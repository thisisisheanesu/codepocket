import type { SafeUser } from '../types';
import { renderPageShell } from './layout';

export function buildOgCardSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="CodePocket — 25 Uptime and API Monitors for $5 per month">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b0f17" />
      <stop offset="100%" stop-color="#111b2e" />
    </linearGradient>
    <linearGradient id="glow" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#10b981" stop-opacity="0.24" />
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.12" />
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)" />
  <rect x="44" y="44" width="1112" height="542" rx="24" fill="#111827" stroke="#223047" stroke-width="2" />
  <rect x="44" y="44" width="1112" height="8" rx="4" fill="url(#glow)" />

  <!-- Brand Mark -->
  <g transform="translate(96, 102)">
    <rect x="0" y="0" width="48" height="48" rx="12" fill="#10b981" fill-opacity="0.14" stroke="#10b981" stroke-width="2.5" />
    <path d="M10 26h7l4-10 6 16 4-8h7" stroke="#10b981" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round" />
    <text x="68" y="34" fill="#f1f5f9" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="32" font-weight="800" letter-spacing="-0.8">CodePocket</text>
    <rect x="268" y="8" width="166" height="32" rx="16" fill="#10b981" fill-opacity="0.16" />
    <text x="351" y="30" text-anchor="middle" fill="#10b981" font-family="ui-monospace, Menlo, monospace" font-size="17" font-weight="700">codepocket.dev</text>
  </g>

  <!-- Main Headline -->
  <text x="96" y="236" fill="#f1f5f9" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="52" font-weight="800" letter-spacing="-1.5">25 Uptime &amp; API Monitors</text>
  <text x="96" y="300" fill="#10b981" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="52" font-weight="800" letter-spacing="-1.5">for $5/month.</text>

  <text x="96" y="356" fill="#94a3b8" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="24">1-minute checks · JSON assertions · Telegram, Slack, Discord &amp; Email alerts</text>

  <!-- JSON Example Card -->
  <g transform="translate(96, 404)">
    <rect width="1008" height="132" rx="14" fill="#0b0f17" stroke="#223047" stroke-width="1.5" />
    <text x="28" y="42" fill="#94a3b8" font-family="ui-monospace, Menlo, monospace" font-size="18">GET /health  →  HTTP 200  {"status":"ok","db":{"ok":false}}</text>
    <rect x="28" y="64" width="224" height="38" rx="19" fill="#ef4444" fill-opacity="0.16" />
    <text x="140" y="89" text-anchor="middle" fill="#ef4444" font-family="ui-monospace, Menlo, monospace" font-size="17" font-weight="700">✕ db.ok expected true</text>
    <rect x="272" y="64" width="290" height="38" rx="19" fill="#10b981" fill-opacity="0.16" />
    <text x="417" y="89" text-anchor="middle" fill="#10b981" font-family="ui-sans-serif, system-ui, sans-serif" font-size="17" font-weight="700">Alert sent to Telegram &amp; Slack</text>
    <text x="980" y="89" text-anchor="end" fill="#94a3b8" font-family="ui-sans-serif, system-ui, sans-serif" font-size="18" font-weight="600">Start free (3 monitors)</text>
  </g>
</svg>`;
}

const SEO_PAGE_CSS = `
  .seo-hero { padding: 56px 0 32px; }
  .seo-hero h1 { font-size: clamp(1.9rem, 4vw, 2.75rem); line-height: 1.15; letter-spacing: -0.03em; margin: 14px 0 14px; max-width: 780px; }
  .seo-hero p.lead { font-size: 1.06rem; color: var(--text-muted); max-width: 700px; margin: 0 0 22px; }
  .seo-section { padding: 28px 0; }
  .compare-highlight { background: var(--accent-soft); font-weight: 700; color: var(--accent); }
  .step-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 12px; }
  .step-item { display: flex; gap: 12px; align-items: flex-start; padding: 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-subtle); }
  .step-num { width: 28px; height: 28px; flex-shrink: 0; border-radius: 999px; background: var(--accent-soft); color: var(--accent); font-weight: 800; display: inline-flex; align-items: center; justify-content: center; font-size: 0.85rem; }
  .tool-card { max-width: 820px; margin: 22px 0; }
  .tool-result { margin-top: 18px; padding: 18px; border-radius: 10px; background: var(--bg-subtle); border: 1px solid var(--border); display: none; }
  .header-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--border); font-size: 0.88rem; }
  .header-row:last-child { border-bottom: 0; }
`;

export function renderVsUptimeRobotPage(user: SafeUser | null): string {
  const pocketHref = user ? '/app?plan=pocket&period=monthly#billing' : '/signup?plan=pocket&period=monthly';
  const body = `
  <section class="seo-hero">
    <div class="container">
      <span class="pill pill-up">Comparison · Updated December 2026</span>
      <h1>CodePocket vs UptimeRobot for 25 one-minute endpoints</h1>
      <p class="lead">
        UptimeRobot is a solid choice if you only need free 5-minute monitoring.
        Once your SaaS needs <strong>1-minute checks, JSON API assertions, and Telegram/Slack/Discord alerts across 15–25 endpoints</strong>,
        CodePocket Pocket covers the whole workflow for a flat <strong>$5/month ($48/year)</strong>.
      </p>
      <div style="display:flex;gap:12px;flex-wrap:wrap;">
        <a class="btn btn-primary" href="${pocketHref}">Start Pocket — 25 Monitors for $5/mo →</a>
        <a class="btn btn-outline" href="/#ping">Try Live URL Check (No Signup)</a>
      </div>
    </div>
  </section>

  <section class="seo-section">
    <div class="container">
      <div class="card table-wrap">
        <h2 style="margin-top:0;font-size:1.3rem;">Side-by-side: CodePocket Pocket vs UptimeRobot</h2>
        <table>
          <thead>
            <tr>
              <th>Capability</th>
              <th class="compare-highlight">CodePocket Pocket ($5/mo)</th>
              <th>UptimeRobot Free ($0)</th>
              <th>UptimeRobot Solo (Paid)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Price for 25 endpoints (1-min)</strong></td>
              <td class="compare-highlight">$5/mo ($48/yr)</td>
              <td>N/A (5-min only)</td>
              <td>Requires 50-monitor paid tier (~$20–$29/mo equiv.)</td>
            </tr>
            <tr>
              <td><strong>Monitors Included</strong></td>
              <td class="compare-highlight">25 monitors (100 on $12 Team)</td>
              <td>50 monitors</td>
              <td>10 or 50 monitors depending on tier</td>
            </tr>
            <tr>
              <td><strong>Check Interval</strong></td>
              <td class="compare-highlight">1 minute (60s)</td>
              <td>5 minutes</td>
              <td>1 minute</td>
            </tr>
            <tr>
              <td><strong>JSON Path &amp; Keyword Assertions</strong></td>
              <td class="compare-highlight">Included ($5/mo)</td>
              <td>Limited</td>
              <td>Available on paid tiers</td>
            </tr>
            <tr>
              <td><strong>Telegram, Slack, Discord &amp; Webhooks</strong></td>
              <td class="compare-highlight">All included + HMAC signatures</td>
              <td>Email / basic integrations</td>
              <td>Included on paid tiers</td>
            </tr>
            <tr>
              <td><strong>Public Status Pages</strong></td>
              <td class="compare-highlight">2 pages (5 on Team)</td>
              <td>1 page</td>
              <td>3+ pages (custom domains on paid)</td>
            </tr>
            <tr>
              <td><strong>Custom Request Headers</strong></td>
              <td class="compare-highlight">Included on Team ($12/mo)</td>
              <td>—</td>
              <td>Available on paid tiers</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="seo-section">
    <div class="container grid grid-2">
      <div class="card">
        <h2 style="margin-top:0;font-size:1.2rem;">When CodePocket is the sharper fit</h2>
        <ul style="padding-left:18px;display:grid;gap:8px;color:var(--text-muted);">
          <li>You run 4–25 production endpoints and want 1-minute checks without jumping to a $20+/mo tier.</li>
          <li>You want JSON response assertions (e.g. <code class="mono">db.ok === true</code>) so an HTTP 200 with a broken backend still pages you.</li>
          <li>You want Telegram, Discord, Slack, Resend email, and HMAC-signed webhooks in one simple $5/mo plan.</li>
        </ul>
      </div>
      <div class="card">
        <h2 style="margin-top:0;font-size:1.2rem;">When UptimeRobot is the better fit</h2>
        <ul style="padding-left:18px;display:grid;gap:8px;color:var(--text-muted);">
          <li>You need 50 free 5-minute HTTP monitors for low-urgency sites and don't need 1-minute cadence.</li>
          <li>You require custom status page domains, SSL certificate expiry date alerts, or multi-region probe selection today.</li>
        </ul>
      </div>
    </div>
  </section>

  <section class="seo-section">
    <div class="container">
      <div class="card">
        <h2 style="margin-top:0;font-size:1.25rem;">Migrate safely in 5 minutes (zero blind spots)</h2>
        <ol class="step-list">
          <li class="step-item"><span class="step-num">1</span><div><strong>Test one live endpoint first</strong> using our <a href="/tools/api-latency-test" style="color:var(--accent);text-decoration:underline;">free API latency &amp; JSON tester</a> — no account required.</div></li>
          <li class="step-item"><span class="step-num">2</span><div><strong>Create your CodePocket account</strong> and add your top health endpoints with your expected HTTP status and JSON path rule.</div></li>
          <li class="step-item"><span class="step-num">3</span><div><strong>Connect Telegram, Slack, or Discord</strong> and click <em>Send Test Alert</em> to verify delivery immediately.</div></li>
          <li class="step-item"><span class="step-num">4</span><div><strong>Run both monitors in parallel for 48 hours</strong> so you have full confidence in alert timing and zero false positives.</div></li>
          <li class="step-item"><span class="step-num">5</span><div><strong>Switch your status page &amp; README badge</strong> and downgrade or cancel your pricier legacy plan.</div></li>
        </ol>
        <div style="margin-top:18px;display:flex;gap:12px;flex-wrap:wrap;">
          <a class="btn btn-primary" href="${user ? '/app' : '/signup'}">Try one endpoint free →</a>
          <a class="btn btn-outline" href="/vs/betterstack">Compare CodePocket vs Better Stack</a>
        </div>
      </div>
    </div>
  </section>`;

  return renderPageShell({
    title: 'UptimeRobot Alternative for 1-Minute Checks ($5/mo) | CodePocket',
    description:
      'Honest comparison of CodePocket ($5/mo for 25 one-minute monitors, JSON assertions & Telegram/Slack alerts) vs UptimeRobot Free and Solo paid tiers.',
    canonicalPath: '/vs/uptimerobot',
    user,
    body,
    extraCss: SEO_PAGE_CSS,
  });
}

export function renderVsBetterStackPage(user: SafeUser | null): string {
  const pocketHref = user ? '/app?plan=pocket&period=monthly#billing' : '/signup?plan=pocket&period=monthly';
  const body = `
  <section class="seo-hero">
    <div class="container">
      <span class="pill pill-up">Comparison · Indie SaaS Focus</span>
      <h1>Simple uptime monitoring without $29+/seat enterprise bloat</h1>
      <p class="lead">
        Better Stack combines uptime monitoring, on-call responder management, log pipelines, and incident workflows.
        If you're an indie founder or lean engineering team that simply wants <strong>fast 1-minute HTTP &amp; JSON checks with Telegram, Slack, or Discord alerts</strong>,
        CodePocket gives you 25 monitors for <strong>$5/month</strong> — no per-seat math.
      </p>
      <div style="display:flex;gap:12px;flex-wrap:wrap;">
        <a class="btn btn-primary" href="${pocketHref}">See What $5/mo Covers →</a>
        <a class="btn btn-outline" href="/#ping">Run a Live URL Check</a>
      </div>
    </div>
  </section>

  <section class="seo-section">
    <div class="container">
      <div class="card table-wrap">
        <h2 style="margin-top:0;font-size:1.3rem;">CodePocket vs Better Stack for Solo &amp; Small Teams</h2>
        <table>
          <thead>
            <tr>
              <th>Dimension</th>
              <th class="compare-highlight">CodePocket Pocket / Team</th>
              <th>Better Stack Uptime</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Pricing Model</strong></td>
              <td class="compare-highlight">Flat $5/mo (25 monitors) or $12/mo (100 monitors)</td>
              <td>Responder seats + monitoring pack add-ons ($29+/mo paid entry)</td>
            </tr>
            <tr>
              <td><strong>Check Cadence</strong></td>
              <td class="compare-highlight">1-minute checks (Pocket &amp; Team); 5-min Free</td>
              <td>30s–3m depending on tier</td>
            </tr>
            <tr>
              <td><strong>JSON &amp; Keyword Assertions</strong></td>
              <td class="compare-highlight">Included on $5 Pocket &amp; $12 Team</td>
              <td>Included</td>
            </tr>
            <tr>
              <td><strong>Alert Channels</strong></td>
              <td class="compare-highlight">Telegram, Discord, Slack, Email, HMAC Webhooks</td>
              <td>Slack, email, SMS, phone calls, PagerDuty &amp; escalation policies</td>
            </tr>
            <tr>
              <td><strong>Status Pages &amp; Badges</strong></td>
              <td class="compare-highlight">1 Free, 2 Pocket, 5 Team + SVG badges</td>
              <td>Full branded status pages &amp; incident updates</td>
            </tr>
            <tr>
              <td><strong>Best For</strong></td>
              <td class="compare-highlight">Indie SaaS founders, solo devs, lean agencies</td>
              <td>Teams needing phone escalation, on-call rotations &amp; full observability</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="seo-section">
    <div class="container grid grid-2">
      <div class="card">
        <h2 style="margin-top:0;font-size:1.2rem;">Why solo founders pick CodePocket</h2>
        <ul style="padding-left:18px;display:grid;gap:8px;color:var(--text-muted);">
          <li><strong>Predictable flat pricing:</strong> $5/mo ($48/yr) for 25 endpoints or $12/mo ($115/yr) for 100 endpoints with custom headers and an Incident API.</li>
          <li><strong>Zero setup overhead:</strong> Paste your URL, set <code class="mono">db.ok = true</code>, pick Telegram or Slack, done in 60 seconds.</li>
          <li><strong>Built on Cloudflare Workers + D1:</strong> Fast edge checks and near-zero infrastructure overhead keep prices indie-friendly.</li>
        </ul>
      </div>
      <div class="card">
        <h2 style="margin-top:0;font-size:1.2rem;">When Better Stack is the better choice</h2>
        <ul style="padding-left:18px;display:grid;gap:8px;color:var(--text-muted);">
          <li>You have a multi-person on-call rotation needing phone call escalations and SMS paging.</li>
          <li>You want Playwright synthetic browser transactions, log ingestion, and trace correlation in one platform.</li>
        </ul>
      </div>
    </div>
    <div class="container" style="margin-top:22px;">
      <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;">
        <div>
          <h3 style="margin:0 0 4px;">Try CodePocket alongside your current monitoring</h3>
          <p class="muted" style="margin:0;font-size:0.9rem;">Start with 3 free monitors or upgrade to 25 one-minute monitors for $5/mo.</p>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <a class="btn btn-primary" href="${user ? '/app' : '/signup'}">Start Free →</a>
          <a class="btn btn-outline" href="/vs/uptimerobot">vs UptimeRobot</a>
        </div>
      </div>
    </div>
  </section>`;

  return renderPageShell({
    title: 'Better Stack Alternative for Indie Devs ($5/mo) | CodePocket',
    description:
      'Compare CodePocket ($5/mo for 25 one-minute monitors & JSON API assertions) vs Better Stack for indie SaaS founders who do not need $29+/seat enterprise bloat.',
    canonicalPath: '/vs/betterstack',
    user,
    body,
    extraCss: SEO_PAGE_CSS,
  });
}

export function renderSslCheckerPage(user: SafeUser | null): string {
  const isLoggedIn = Boolean(user);
  const body = `
  <section class="seo-hero">
    <div class="container">
      <span class="pill pill-up">Free Tool · No Signup Required</span>
      <h1>Free HTTPS &amp; Security Headers Checker</h1>
      <p class="lead">
        Verify whether your website completes a live HTTPS/TLS handshake from Cloudflare's edge and inspect critical
        security headers (HSTS, CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy) in one click.
      </p>

      <div class="card tool-card">
        <form id="ssl-form" style="display:flex;gap:10px;flex-wrap:wrap;">
          <input id="ssl-url" class="input mono" style="flex:1;min-width:240px;" type="text" required placeholder="https://example.com" value="https://example.com" />
          <button id="ssl-btn" class="btn btn-primary" type="submit">Check HTTPS &amp; Headers</button>
        </form>
        <p class="muted" style="font-size:0.8rem;margin:10px 0 0;">
          SSRF-protected live HTTPS probe from Cloudflare Workers. Checks live TLS reachability, HTTP status, latency, and security headers.
        </p>
        <div id="ssl-result" class="tool-result"></div>
      </div>
    </div>
  </section>

  <section class="seo-section">
    <div class="container grid grid-3">
      <div class="card">
        <h3 style="margin-top:0;">Live HTTPS Reachability</h3>
        <p class="muted" style="margin:0;font-size:0.9rem;">Confirms that external users can complete a TLS connection and receive a valid HTTP response without handshake errors.</p>
      </div>
      <div class="card">
        <h3 style="margin-top:0;">Security Headers Audit</h3>
        <p class="muted" style="margin:0;font-size:0.9rem;">Inspects <code class="mono">Strict-Transport-Security</code> (HSTS), <code class="mono">Content-Security-Policy</code>, <code class="mono">X-Frame-Options</code>, and more.</p>
      </div>
      <div class="card">
        <h3 style="margin-top:0;">Continuous HTTPS Alerts</h3>
        <p class="muted" style="margin:0;font-size:0.9rem;">Turn any URL into a recurring monitor so broken HTTPS or downtime alerts you in Email, Telegram, Slack, or Discord.</p>
      </div>
    </div>
  </section>`;

  const extraScript = `
  <script>
  (function(){
    const isLoggedIn = ${JSON.stringify(isLoggedIn)};
    const form = document.getElementById('ssl-form');
    const input = document.getElementById('ssl-url');
    const btn = document.getElementById('ssl-btn');
    const box = document.getElementById('ssl-result');

    function esc(s) {
      return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      btn.textContent = 'Checking HTTPS...';
      box.style.display = 'block';
      box.innerHTML = '<span class="muted">Connecting over HTTPS from Cloudflare Workers...</span>';
      try {
        const res = await fetch('/api/public/ssl-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: input.value.trim() })
        });
        const data = await res.json();
        if (!res.ok) {
          box.innerHTML = '<span class="pill pill-down">Error</span> <span style="margin-left:8px;">' + esc(data.error || 'Check failed') + '</span>';
        } else {
          const ok = Boolean(data.https_ok);
          const encodedUrl = encodeURIComponent(data.url);
          const ctaHref = (isLoggedIn ? '/app' : '/signup') + '?prefill_url=' + encodedUrl;
          const headersHtml = (data.security_headers || []).map((h) =>
            '<div class="header-row">' +
              '<div><strong class="mono">' + esc(h.name) + '</strong>' +
              (h.value ? '<div class="muted mono" style="font-size:0.78rem;word-break:break-all;margin-top:2px;">' + esc(h.value) + '</div>' : '') +
              '</div>' +
              '<span class="pill ' + (h.present ? 'pill-up' : 'pill-warn') + '">' + (h.present ? 'Present' : 'Missing') + '</span>' +
            '</div>'
          ).join('');
          box.innerHTML =
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px;">' +
              '<div>' +
                '<span class="pill ' + (ok ? 'pill-up' : 'pill-down') + '"><span class="dot"></span> ' + (ok ? 'HTTPS Reachable' : 'HTTPS Failed') + '</span>' +
                '<strong class="mono" style="margin-left:10px;">HTTP ' + esc(data.status_code ?? 'ERR') + '</strong>' +
                '<span class="muted" style="margin-left:10px;">Latency: <strong class="mono">' + esc(data.latency_ms) + ' ms</strong></span>' +
              '</div>' +
              '<a class="btn btn-sm btn-primary" href="' + ctaHref + '">Alert me before this breaks →</a>' +
            '</div>' +
            (data.error_message ? '<div style="color:var(--danger);font-size:0.86rem;margin-bottom:12px;">' + esc(data.error_message) + '</div>' : '') +
            '<div style="margin-top:10px;">' +
              '<div class="muted" style="font-size:0.78rem;text-transform:uppercase;font-weight:700;letter-spacing:0.04em;margin-bottom:6px;">Security Headers (' + esc(data.score) + ')</div>' +
              headersHtml +
            '</div>';
        }
      } catch {
        box.innerHTML = '<span class="pill pill-down">Error</span> Could not complete HTTPS check.';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Check HTTPS & Headers';
      }
    });
  })();
  </script>`;

  return renderPageShell({
    title: 'Free SSL & HTTPS Security Headers Checker | CodePocket',
    description:
      'Test live HTTPS/TLS reachability, HTTP status, latency, and HSTS/CSP/X-Frame-Options security headers from Cloudflare Workers. No signup required.',
    canonicalPath: '/tools/ssl-checker',
    user,
    body,
    extraCss: SEO_PAGE_CSS,
    extraScript,
  });
}

export function renderApiLatencyTestPage(user: SafeUser | null): string {
  const isLoggedIn = Boolean(user);
  const body = `
  <section class="seo-hero">
    <div class="container">
      <span class="pill pill-up">Free Tool · Live JSON Assertion Tester</span>
      <h1>Free API Latency &amp; JSON Assertion Test</h1>
      <p class="lead">
        Test any public JSON API endpoint from Cloudflare Workers. Measure HTTP response time and validate a nested JSON field
        like <code class="mono">db.ok = true</code> — catch silent failures even when your API returns HTTP 200.
      </p>

      <div class="card tool-card">
        <form id="api-form" style="display:grid;gap:12px;">
          <div>
            <label class="label" for="api-url">Public API URL</label>
            <input id="api-url" class="input mono" type="url" required placeholder="https://api.example.com/health" value="https://api.github.com/repos/honojs/hono" />
          </div>
          <div class="grid grid-3">
            <div>
              <label class="label" for="api-status">Expected HTTP Status</label>
              <input id="api-status" class="input mono" type="number" min="100" max="599" value="200" />
            </div>
            <div>
              <label class="label" for="api-jpath">JSON Path (optional)</label>
              <input id="api-jpath" class="input mono" type="text" placeholder="e.g. ok or db.ok" value="name" />
            </div>
            <div>
              <label class="label" for="api-jexp">Expected Value (optional)</label>
              <input id="api-jexp" class="input mono" type="text" placeholder="e.g. true" value="hono" />
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
            <span class="muted" style="font-size:0.8rem;">Single live GET from one Cloudflare Worker · SSRF-protected</span>
            <button id="api-btn" class="btn btn-primary" type="submit">Run API Latency &amp; JSON Test</button>
          </div>
        </form>
        <div id="api-result" class="tool-result"></div>
      </div>
    </div>
  </section>

  <section class="seo-section">
    <div class="container grid grid-3">
      <div class="card">
        <h3 style="margin-top:0;">Catch Broken HTTP 200s</h3>
        <p class="muted" style="margin:0;font-size:0.9rem;">Health routes often return <code class="mono">200 OK</code> with <code class="mono">{"db":{"ok":false}}</code>. JSON path assertions catch what basic pings miss.</p>
      </div>
      <div class="card">
        <h3 style="margin-top:0;">Honest Edge Measurement</h3>
        <p class="muted" style="margin:0;font-size:0.9rem;">Each run shows exact elapsed milliseconds for a single Cloudflare Worker request, plus the exact extracted JSON value.</p>
      </div>
      <div class="card">
        <h3 style="margin-top:0;">1-Minute Continuous Checks</h3>
        <p class="muted" style="margin:0;font-size:0.9rem;">Run this exact assertion every 60 seconds across 25 endpoints with Telegram, Slack, Discord, and webhook alerts for $5/mo.</p>
      </div>
    </div>
  </section>`;

  const extraScript = `
  <script>
  (function(){
    const isLoggedIn = ${JSON.stringify(isLoggedIn)};
    const form = document.getElementById('api-form');
    const btn = document.getElementById('api-btn');
    const box = document.getElementById('api-result');

    function esc(s) {
      return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      btn.textContent = 'Testing API...';
      box.style.display = 'block';
      box.innerHTML = '<span class="muted">Running live API request and JSON assertion from Cloudflare Workers...</span>';
      try {
        const payload = {
          url: document.getElementById('api-url').value.trim(),
          expected_status: Number(document.getElementById('api-status').value) || 200,
          json_path: document.getElementById('api-jpath').value.trim() || null,
          json_expected: document.getElementById('api-jexp').value.trim() || null,
        };
        const res = await fetch('/api/public/api-test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) {
          box.innerHTML = '<span class="pill pill-down">Error</span> <span style="margin-left:8px;">' + esc(data.error || 'Request failed') + '</span>';
        } else {
          const isUp = data.status === 'up';
          const encodedUrl = encodeURIComponent(data.url);
          const statusParam = (data.status_code >= 200 && data.status_code < 300) ? '&prefill_status=' + encodeURIComponent(data.status_code) : '';
          const pocketHref = (isLoggedIn ? '/app' : '/signup') + '?plan=pocket&period=monthly&prefill_url=' + encodedUrl + statusParam + (isLoggedIn ? '#billing' : '');
          const freeHref = (isLoggedIn ? '/app' : '/signup') + '?prefill_url=' + encodedUrl + statusParam;
          box.innerHTML =
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px;">' +
              '<div>' +
                '<span class="pill ' + (isUp ? 'pill-up' : 'pill-down') + '"><span class="dot"></span> ' + (isUp ? 'PASS' : 'FAIL') + '</span>' +
                '<strong class="mono" style="margin-left:10px;">HTTP ' + esc(data.status_code ?? 'ERR') + '</strong>' +
                '<span class="muted" style="margin-left:10px;">Latency: <strong class="mono">' + esc(data.latency_ms) + ' ms</strong></span>' +
                (data.ssl_ok === 1 ? '<span class="pill pill-up" style="margin-left:10px;">HTTPS</span>' : '') +
              '</div>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
                '<a class="btn btn-sm btn-primary" href="' + pocketHref + '">Monitor this API every minute →</a>' +
                '<a class="btn btn-sm btn-outline" href="' + freeHref + '">Monitor free (5m)</a>' +
              '</div>' +
            '</div>' +
            (data.json_path ? '<div class="mono" style="font-size:0.84rem;margin-top:6px;">JSON path <strong>' + esc(data.json_path) + '</strong> → extracted: <code>' + esc(data.json_extracted ?? 'undefined') + '</code></div>' : '') +
            (data.error_message ? '<div style="color:var(--danger);font-size:0.86rem;margin-top:8px;">' + esc(data.error_message) + '</div>' : '') +
            '<div class="muted mono" style="font-size:0.76rem;margin-top:8px;">Checked at ' + esc(data.checked_at) + '</div>';
        }
      } catch {
        box.innerHTML = '<span class="pill pill-down">Error</span> Could not complete API latency test.';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Run API Latency & JSON Test';
      }
    });
  })();
  </script>`;

  return renderPageShell({
    title: 'Free API Latency & JSON Assertion Tester | CodePocket',
    description:
      'Test any public JSON API endpoint response time and validate nested JSON fields from Cloudflare Workers. No account required.',
    canonicalPath: '/tools/api-latency-test',
    user,
    body,
    extraCss: SEO_PAGE_CSS,
    extraScript,
  });
}
