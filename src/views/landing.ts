import { PLANS } from '../plans';
import type { SafeUser } from '../types';
import { renderPageShell } from './layout';

export function renderLandingPage(user: SafeUser | null): string {
  const isLoggedIn = Boolean(user);
  const extraCss = `
    .hero { padding: 72px 0 46px; text-align: center; }
    .hero h1 {
      font-size: clamp(2.1rem, 4.5vw, 3.35rem);
      line-height: 1.1; letter-spacing: -0.035em;
      margin: 18px auto 16px; max-width: 780px;
    }
    .hero p.lead {
      font-size: 1.12rem; color: var(--text-muted);
      max-width: 650px; margin: 0 auto 28px;
    }
    .hero-cta { display: flex; justify-content: center; gap: 12px; flex-wrap: wrap; }
    .ping-box {
      max-width: 760px; margin: 40px auto 0; text-align: left;
      background: var(--bg-elev); border: 1px solid var(--border);
      border-radius: 14px; padding: 20px; box-shadow: var(--shadow);
    }
    .ping-row { display: flex; gap: 10px; flex-wrap: wrap; }
    .ping-row .input { flex: 1; min-width: 220px; font-family: var(--font-mono); }
    .ping-result {
      margin-top: 14px; padding: 14px; border-radius: 10px;
      background: var(--bg-subtle); border: 1px solid var(--border);
      display: none; font-size: 0.9rem;
    }
    .json-demo {
      max-width: 760px; margin: 18px auto 0; text-align: left;
      display: grid; grid-template-columns: 1fr 1fr; gap: 14px;
      background: var(--bg-elev); border: 1px solid var(--border);
      border-radius: 14px; padding: 16px 18px;
    }
    .json-demo pre {
      margin: 0; padding: 12px; border-radius: 8px;
      background: var(--bg); border: 1px solid var(--border);
      font-size: 0.82rem; overflow-x: auto;
    }
    .section { padding: 56px 0; }
    .section-head { text-align: center; max-width: 660px; margin: 0 auto 36px; }
    .section-head h2 { font-size: 2rem; letter-spacing: -0.03em; margin: 0 0 10px; }
    .feature-icon {
      width: 38px; height: 38px; border-radius: 10px;
      display: inline-flex; align-items: center; justify-content: center;
      background: var(--accent-soft); color: var(--accent); font-weight: 700;
      margin-bottom: 12px; font-family: var(--font-mono);
    }
    .toggle-wrap {
      display: inline-flex; align-items: center; gap: 6px;
      background: var(--bg-elev); border: 1px solid var(--border);
      padding: 4px; border-radius: 10px; margin-top: 12px;
    }
    .toggle-btn {
      padding: 7px 14px; border-radius: 7px; border: 0; cursor: pointer;
      background: transparent; color: var(--text-muted); font-weight: 600; font-size: 0.88rem;
    }
    .toggle-btn.active { background: var(--accent); color: var(--btn-primary-text); font-weight: 700; }
    .plan-card { display: flex; flex-direction: column; justify-content: space-between; position: relative; }
    .plan-card.popular { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent), var(--shadow); }
    .plan-price { font-size: 2.4rem; font-weight: 800; letter-spacing: -0.03em; margin: 12px 0 4px; }
    .plan-list { list-style: none; padding: 0; margin: 18px 0 24px; display: grid; gap: 9px; font-size: 0.92rem; }
    .plan-list li::before { content: "✓ "; color: var(--accent); font-weight: 700; }
    .compare-highlight { background: var(--accent-soft); font-weight: 700; color: var(--accent); }
    @media (max-width: 720px) { .json-demo { grid-template-columns: 1fr; } }
  `;

  const body = `
    <section class="hero">
      <div class="container">
        <span class="pill pill-up"><span class="dot"></span> 25 one-minute monitors + JSON assertions + Telegram/Slack for $5/mo</span>
        <h1>Your API returned 200. Is the database healthy?</h1>
        <p class="lead">
          Monitor <strong>25 websites and APIs every minute for $5/month</strong>. Check JSON response fields,
          catch downtime from Cloudflare Workers, and get alerts in Telegram, Slack, Discord, webhooks, or email.
          Start with <strong>3 free 5-minute monitors</strong> — no credit card required.
        </p>
        <div class="hero-cta">
          <a class="btn btn-primary" href="${user ? '/app' : '/signup'}">${user ? 'Open Dashboard →' : 'Start Free with 3 Monitors →'}</a>
          <a class="btn btn-outline" href="#pricing">View Pricing ($5/mo)</a>
        </div>

        <div class="ping-box" id="ping">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px;flex-wrap:wrap;">
            <strong>Test any URL right now</strong>
            <span class="muted" style="font-size:0.82rem;">Live HTTP probe • SSRF-protected • No signup needed</span>
          </div>
          <form id="ping-form" class="ping-row">
            <input id="ping-url" class="input" type="url" required placeholder="https://api.github.com" value="https://example.com" />
            <button id="ping-btn" class="btn btn-primary" type="submit">Check URL</button>
          </form>
          <div id="ping-result" class="ping-result"></div>
        </div>

        <div class="json-demo" aria-label="Example JSON assertion failure caught behind HTTP 200">
          <div>
            <div class="muted" style="font-size:0.78rem;font-weight:600;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.04em;">GET /health → HTTP 200</div>
            <pre><code>{
  "status": "ok",
  "db": { "ok": false }
}</code></pre>
          </div>
          <div style="display:grid;gap:6px;align-content:center;font-size:0.86rem;">
            <div><span class="pill pill-up">✓ HTTP 200</span> <span class="muted">Basic uptime checks stay green</span></div>
            <div><span class="pill pill-down">✕ JSON db.ok</span> <span class="muted">Expected <code>true</code>, received <code>false</code></span></div>
            <div><span class="pill pill-warn">Incident opened</span> <span class="muted">Alert sent to Telegram / Slack / Email</span></div>
          </div>
        </div>
      </div>
    </section>

    <section class="section" id="features">
      <div class="container">
        <div class="section-head">
          <h2>Everything you need to catch downtime before users do</h2>
          <p class="muted">Zero bloat, zero per-seat surprises. Built for solo founders, indie hackers, and pragmatic engineering teams.</p>
        </div>
        <div class="grid grid-3">
          <div class="card">
            <div class="feature-icon">1m</div>
            <h3 style="margin:0 0 8px;">1-Minute HTTP &amp; JSON Assertions</h3>
            <p class="muted" style="margin:0;">Check exact HTTP status codes, body keywords, or nested JSON paths like <code class="mono">db.ok=true</code> every minute on Pocket &amp; Team.</p>
          </div>
          <div class="card">
            <div class="feature-icon">🔔</div>
            <h3 style="margin:0 0 8px;">5 Native Alert Channels</h3>
            <p class="muted" style="margin:0;">Route downtime and recovery alerts to Telegram, Discord, Slack, Email (Resend), or custom HMAC-SHA256 signed Webhooks with smart cooldowns.</p>
          </div>
          <div class="card">
            <div class="feature-icon">TLS</div>
            <h3 style="margin:0 0 8px;">HTTPS Reachability Checks</h3>
            <p class="muted" style="margin:0;">Verify HTTPS availability on every check so broken TLS handshakes or misconfigured redirects never silently take down your app.</p>
          </div>
          <div class="card">
            <div class="feature-icon">99%</div>
            <h3 style="margin:0 0 8px;">Public Status Pages</h3>
            <p class="muted" style="margin:0;">Publish crisp <code class="mono">/status/your-app</code> pages with 30-day uptime bars and live incident timelines to build customer trust.</p>
          </div>
          <div class="card">
            <div class="feature-icon">SVG</div>
            <h3 style="margin:0 0 8px;">Embeddable Status Badges</h3>
            <p class="muted" style="margin:0;">Drop dynamic <code class="mono">/badge/:id.svg</code> uptime badges into your GitHub README, docs, or footer with one line of Markdown.</p>
          </div>
          <div class="card">
            <div class="feature-icon">API</div>
            <h3 style="margin:0 0 8px;">Custom Headers &amp; Incident API</h3>
            <p class="muted" style="margin:0;">Team unlocks 100 monitors, custom request headers for authenticated health endpoints, 3× webhook delivery attempts, and a Bearer REST API.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section" id="pricing">
      <div class="container">
        <div class="section-head">
          <h2>Simple, indie-friendly pricing</h2>
          <p class="muted">No per-seat surprises. Switch plans or cancel anytime via Stripe Customer Portal.</p>
          <div class="toggle-wrap" role="group" aria-label="Billing cycle">
            <button type="button" class="toggle-btn active" data-cycle="monthly">Monthly</button>
            <button type="button" class="toggle-btn" data-cycle="yearly">Yearly <span style="opacity:0.9;">(Save 20%)</span></button>
          </div>
        </div>
        <div class="grid grid-3">
          ${(['free', 'pocket', 'team'] as const)
            .map((key) => {
              const p = PLANS[key];
              const isPop = key === 'pocket';
              const defaultHref =
                p.id === 'free'
                  ? user
                    ? '/app'
                    : '/signup'
                  : user
                    ? `/app?plan=${p.id}&period=monthly#billing`
                    : `/signup?plan=${p.id}&period=monthly`;
              const ctaText =
                p.id === 'free'
                  ? 'Start Monitoring Free'
                  : p.id === 'pocket'
                    ? 'Get 25 Monitors — $5/mo'
                    : 'Get 100 Monitors — $12/mo';
              return `
              <div class="card plan-card ${isPop ? 'popular' : ''}">
                <div>
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <h3 style="margin:0;">${p.name}</h3>
                    ${isPop ? '<span class="pill pill-up">Best for Solo SaaS</span>' : ''}
                  </div>
                  <p class="muted" style="font-size:0.88rem;margin:6px 0 0;">${p.tagline}</p>
                  <div class="plan-price" data-monthly="${p.monthlyPriceUsd}" data-yearly="${p.yearlyPriceUsd}">
                    $${p.monthlyPriceUsd}<span class="muted" style="font-size:0.95rem;font-weight:500;">/mo</span>
                  </div>
                  <div class="muted plan-subtext" style="font-size:0.8rem;min-height:18px;">
                    ${p.yearlyPriceUsd > 0 ? `or $${p.yearlyPriceUsd}/yr billed annually` : 'Free forever, no credit card'}
                  </div>
                  <ul class="plan-list">
                    ${p.highlights.map((h) => `<li>${h}</li>`).join('')}
                  </ul>
                </div>
                <a class="btn ${isPop ? 'btn-primary' : 'btn-outline'} plan-cta" data-plan="${p.id}" href="${defaultHref}">
                  ${ctaText}
                </a>
              </div>`;
            })
            .join('')}
        </div>
      </div>
    </section>

    <section class="section" id="compare">
      <div class="container">
        <div class="section-head">
          <h2>Why indie founders switch to CodePocket</h2>
          <p class="muted">Honest side-by-side for a 25-endpoint SaaS needing 1-minute checks, JSON assertions, and chat alerts.</p>
        </div>
        <div class="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Feature</th>
                <th class="compare-highlight">CodePocket Pocket</th>
                <th>UptimeRobot (Paid)</th>
                <th>BetterStack (Paid)</th>
                <th>Pingdom</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Paid Entry Price (25+ 1-min monitors)</strong></td>
                <td class="compare-highlight">$5 / mo ($48/yr)</td>
                <td>Higher tier for 25–50 monitors</td>
                <td>$29+ / mo (responder + packs)</td>
                <td>$15+ / mo (10 checks)</td>
              </tr>
              <tr>
                <td><strong>Monitors Included</strong></td>
                <td class="compare-highlight">25 monitors (100 on $12 Team)</td>
                <td>10 or 50 monitors (Solo)</td>
                <td>50+ monitors</td>
                <td>10 monitors</td>
              </tr>
              <tr>
                <td><strong>Check Interval</strong></td>
                <td class="compare-highlight">1 min (Pocket &amp; Team)</td>
                <td>1 min</td>
                <td>30 sec – 3 min</td>
                <td>1 min</td>
              </tr>
              <tr>
                <td><strong>Telegram / Discord / Slack / Webhook</strong></td>
                <td class="compare-highlight">All included ($5/mo)</td>
                <td>Included on paid plans</td>
                <td>Included</td>
                <td>Webhook / limited</td>
              </tr>
              <tr>
                <td><strong>JSON &amp; Keyword Assertions</strong></td>
                <td class="compare-highlight">Included ($5/mo)</td>
                <td>Available on paid tiers</td>
                <td>Included</td>
                <td>Basic string</td>
              </tr>
              <tr>
                <td><strong>Public Status Pages + SVG Badges</strong></td>
                <td class="compare-highlight">Included (2 pages on Pocket, 5 on Team)</td>
                <td>Included on paid tiers</td>
                <td>Included</td>
                <td>Extra cost</td>
              </tr>
            </tbody>
          </table>
          <div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:16px;font-size:0.86rem;">
            <a href="/vs/uptimerobot" style="color:var(--accent);font-weight:600;">Read full CodePocket vs UptimeRobot comparison →</a>
            <a href="/vs/betterstack" style="color:var(--accent);font-weight:600;">Read full CodePocket vs Better Stack comparison →</a>
          </div>
        </div>
      </div>
    </section>
  `;

  const extraScript = `
  <script>
  (function(){
    const isLoggedIn = ${JSON.stringify(isLoggedIn)};
    const form = document.getElementById('ping-form');
    const urlInput = document.getElementById('ping-url');
    const btn = document.getElementById('ping-btn');
    const resBox = document.getElementById('ping-result');

    function esc(s) {
      return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      btn.textContent = 'Checking...';
      resBox.style.display = 'block';
      resBox.innerHTML = '<span class="muted">Running live HTTP probe from Cloudflare edge...</span>';
      try {
        const r = await fetch('/api/public/ping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: urlInput.value.trim() })
        });
        const data = await r.json();
        if (!r.ok) {
          resBox.innerHTML = '<span class="pill pill-down">Blocked / Error</span> <span style="margin-left:8px;">' + esc(data.error || 'Request failed') + '</span>';
        } else {
          const isUp = data.status === 'up';
          const statusParam = (data.status_code >= 200 && data.status_code < 300) ? '&prefill_status=' + encodeURIComponent(data.status_code) : '';
          const encodedUrl = encodeURIComponent(data.url);
          const freeHref = (isLoggedIn ? '/app' : '/signup') + '?prefill_url=' + encodedUrl + statusParam;
          const pocketHref = (isLoggedIn ? '/app' : '/signup') + '?plan=pocket&period=monthly&prefill_url=' + encodedUrl + statusParam + (isLoggedIn ? '#billing' : '');
          resBox.innerHTML =
            '<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;">' +
              '<div>' +
                '<span class="pill ' + (isUp ? 'pill-up' : 'pill-down') + '"><span class="dot"></span> ' + (isUp ? 'UP' : 'DOWN') + '</span>' +
                '<strong class="mono" style="margin-left:10px;">HTTP ' + esc(data.status_code ?? 'ERR') + '</strong>' +
                '<span class="muted" style="margin-left:10px;">Latency: <strong class="mono">' + esc(data.latency_ms) + ' ms</strong></span>' +
                (data.ssl_ok === 1 ? '<span class="pill pill-up" style="margin-left:10px;">HTTPS OK</span>' : '') +
              '</div>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">' +
                '<a class="btn btn-sm btn-primary" href="' + freeHref + '">Monitor this URL for free →</a>' +
                '<a class="btn btn-sm btn-outline" href="' + pocketHref + '">1-min checks ($5/mo)</a>' +
              '</div>' +
            '</div>' +
            (data.error_message ? '<div class="muted" style="margin-top:8px;font-size:0.84rem;">' + esc(data.error_message) + '</div>' : '');
        }
      } catch (err) {
        resBox.innerHTML = '<span class="pill pill-down">Error</span> Could not reach ping endpoint.';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Check URL';
      }
    });

    const toggleBtns = document.querySelectorAll('.toggle-btn');
    toggleBtns.forEach((b) => {
      b.addEventListener('click', () => {
        const cycle = b.getAttribute('data-cycle') === 'yearly' ? 'yearly' : 'monthly';
        toggleBtns.forEach((x) => x.classList.toggle('active', x === b));
        document.querySelectorAll('.plan-price').forEach((el) => {
          const m = Number(el.getAttribute('data-monthly'));
          const y = Number(el.getAttribute('data-yearly'));
          if (cycle === 'yearly' && y > 0) {
            const perMo = (y / 12).toFixed(2).replace(/\\.00$/, '');
            el.innerHTML = '$' + perMo + '<span class="muted" style="font-size:0.95rem;font-weight:500;">/mo</span>';
          } else {
            el.innerHTML = '$' + m + '<span class="muted" style="font-size:0.95rem;font-weight:500;">/mo</span>';
          }
        });
        document.querySelectorAll('.plan-cta').forEach((link) => {
          const plan = link.getAttribute('data-plan');
          if (plan === 'pocket' || plan === 'team') {
            const base = isLoggedIn ? '/app' : '/signup';
            const hash = isLoggedIn ? '#billing' : '';
            link.setAttribute('href', base + '?plan=' + plan + '&period=' + cycle + hash);
            if (plan === 'pocket') {
              link.textContent = cycle === 'yearly' ? 'Get Pocket — $48/yr' : 'Get 25 Monitors — $5/mo';
            } else {
              link.textContent = cycle === 'yearly' ? 'Get Team — $115/yr' : 'Get 100 Monitors — $12/mo';
            }
          }
        });
      });
    });
  })();
  </script>`;

  return renderPageShell({
    title: 'Uptime & API Monitoring — 25 Monitors for $5/mo | CodePocket',
    description:
      'Monitor websites and APIs with 1-minute checks, JSON assertions, and Telegram, Discord, Slack or email alerts. 25 monitors for $5/mo, or start with 3 free.',
    canonicalPath: '/',
    ogTitle: 'CodePocket — 25 Uptime & API Monitors for $5/month',
    ogDescription: 'Catch downtime and broken JSON responses behind HTTP 200. Start with 3 monitors free.',
    user,
    body,
    extraCss,
    extraScript,
  });
}
