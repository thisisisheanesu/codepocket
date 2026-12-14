import { PLANS } from '../plans';
import type { SafeUser } from '../types';
import { renderPageShell } from './layout';

export function renderLandingPage(user: SafeUser | null): string {
  const extraCss = `
    .hero { padding: 72px 0 46px; text-align: center; }
    .hero h1 {
      font-size: clamp(2.1rem, 4.5vw, 3.35rem);
      line-height: 1.1; letter-spacing: -0.035em;
      margin: 18px auto 16px; max-width: 780px;
    }
    .hero p.lead {
      font-size: 1.12rem; color: var(--text-muted);
      max-width: 640px; margin: 0 auto 28px;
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
    .toggle-btn.active { background: var(--accent); color: #fff; }
    .plan-card { display: flex; flex-direction: column; justify-content: space-between; position: relative; }
    .plan-card.popular { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent), var(--shadow); }
    .plan-price { font-size: 2.4rem; font-weight: 800; letter-spacing: -0.03em; margin: 12px 0 4px; }
    .plan-list { list-style: none; padding: 0; margin: 18px 0 24px; display: grid; gap: 9px; font-size: 0.92rem; }
    .plan-list li::before { content: "✓ "; color: var(--accent); font-weight: 700; }
    .compare-highlight { background: var(--accent-soft); font-weight: 700; color: var(--accent); }
  `;

  const body = `
    <section class="hero">
      <div class="container">
        <span class="pill pill-up"><span class="dot"></span> 3–5× cheaper than BetterStack, Pingdom &amp; UptimeRobot</span>
        <h1>Uptime, API &amp; SSL monitoring that fits in your pocket.</h1>
        <p class="lead">
          Fast edge checks from Cloudflare Workers, instant Telegram, Discord, Slack, Email &amp; signed Webhook alerts,
          public status pages, and SVG badges — starting at <strong>$0/mo</strong> and just <strong>$5/mo</strong> for 25 monitors.
        </p>
        <div class="hero-cta">
          <a class="btn btn-primary" href="${user ? '/app' : '/signup'}">${user ? 'Open Dashboard →' : 'Start Monitoring Free →'}</a>
          <a class="btn btn-outline" href="#pricing">View Pricing</a>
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
      </div>
    </section>

    <section class="section" id="features">
      <div class="container">
        <div class="section-head">
          <h2>Everything you need to catch downtime before users do</h2>
          <p class="muted">Zero bloat, zero enterprise upsells. Built for solo founders, indie hackers, and pragmatic engineering teams.</p>
        </div>
        <div class="grid grid-3">
          <div class="card">
            <div class="feature-icon">1m</div>
            <h3 style="margin:0 0 8px;">Fast HTTP &amp; API Assertions</h3>
            <p class="muted" style="margin:0;">Check status codes, body keywords, or exact JSON paths like <code class="mono">status=ok</code> on 30-second or 1-minute intervals.</p>
          </div>
          <div class="card">
            <div class="feature-icon">🔔</div>
            <h3 style="margin:0 0 8px;">5 Native Alert Channels</h3>
            <p class="muted" style="margin:0;">Route alerts to Telegram, Discord, Slack, Email (Resend), or custom HMAC-SHA256 signed Webhooks with smart cooldown deduplication.</p>
          </div>
          <div class="card">
            <div class="feature-icon">TLS</div>
            <h3 style="margin:0 0 8px;">SSL &amp; HTTPS Verification</h3>
            <p class="muted" style="margin:0;">Verify TLS reachability on every check so broken HTTPS configurations never silently take down your checkout flow.</p>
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
            <h3 style="margin:0 0 8px;">Incident History API &amp; Retries</h3>
            <p class="muted" style="margin:0;">Team plans unlock custom request headers, 3× priority webhook retries, and a Bearer-authenticated incident history REST API.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section" id="pricing">
      <div class="container">
        <div class="section-head">
          <h2>Simple, indie-friendly pricing</h2>
          <p class="muted">No per-seat surprises. Switch plans or cancel anytime.</p>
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
              return `
              <div class="card plan-card ${isPop ? 'popular' : ''}">
                <div>
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <h3 style="margin:0;">${p.name}</h3>
                    ${isPop ? '<span class="pill pill-up">Most Popular</span>' : ''}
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
                <a class="btn ${isPop ? 'btn-primary' : 'btn-outline'}" href="${user ? '/app#billing' : `/signup?plan=${p.id}`}">
                  ${p.id === 'free' ? 'Start Free' : `Choose ${p.name}`}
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
          <p class="muted">Compare our $5/mo Pocket plan against legacy monitoring incumbents.</p>
        </div>
        <div class="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Feature</th>
                <th class="compare-highlight">CodePocket Pocket</th>
                <th>UptimeRobot Solo</th>
                <th>BetterStack Pay-as-you-go</th>
                <th>Pingdom</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Starting Paid Price</strong></td>
                <td class="compare-highlight">$5 / mo ($48/yr)</td>
                <td>$7–$15 / mo</td>
                <td>$29 / mo</td>
                <td>$15+ / mo (10 checks)</td>
              </tr>
              <tr>
                <td><strong>Monitors Included</strong></td>
                <td class="compare-highlight">25 monitors (100 on $12 Team)</td>
                <td>10–50 monitors</td>
                <td>50 monitors</td>
                <td>10 monitors</td>
              </tr>
              <tr>
                <td><strong>Check Interval</strong></td>
                <td class="compare-highlight">1 min (30s on Team)</td>
                <td>1 min</td>
                <td>30 sec – 3 min</td>
                <td>1 min</td>
              </tr>
              <tr>
                <td><strong>Telegram / Discord / Slack / Webhook</strong></td>
                <td class="compare-highlight">All included ($5/mo)</td>
                <td>Paid add-ons / higher tiers</td>
                <td>Included ($29/mo)</td>
                <td>Webhook / limited</td>
              </tr>
              <tr>
                <td><strong>JSON &amp; Keyword Assertions</strong></td>
                <td class="compare-highlight">Included</td>
                <td>Keyword only</td>
                <td>Included</td>
                <td>Basic string</td>
              </tr>
              <tr>
                <td><strong>Public Status Pages + SVG Badges</strong></td>
                <td class="compare-highlight">Included</td>
                <td>Limited on entry tier</td>
                <td>Included ($29/mo)</td>
                <td>Extra cost</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  const extraScript = `
  <script>
  (function(){
    const form = document.getElementById('ping-form');
    const urlInput = document.getElementById('ping-url');
    const btn = document.getElementById('ping-btn');
    const resBox = document.getElementById('ping-result');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      btn.textContent = 'Checking...';
      resBox.style.display = 'block';
      resBox.innerHTML = '<span class="muted">Running live HTTP probe from edge...</span>';
      try {
        const r = await fetch('/api/public/ping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: urlInput.value.trim() })
        });
        const data = await r.json();
        if (!r.ok) {
          resBox.innerHTML = '<span class="pill pill-down">Blocked / Error</span> <span style="margin-left:8px;">' + (data.error || 'Request failed') + '</span>';
        } else {
          const isUp = data.status === 'up';
          resBox.innerHTML =
            '<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;">' +
              '<div>' +
                '<span class="pill ' + (isUp ? 'pill-up' : 'pill-down') + '"><span class="dot"></span> ' + (isUp ? 'UP' : 'DOWN') + '</span>' +
                '<strong class="mono" style="margin-left:10px;">HTTP ' + (data.status_code ?? 'ERR') + '</strong>' +
                '<span class="muted" style="margin-left:10px;">Latency: <strong class="mono">' + data.latency_ms + ' ms</strong></span>' +
                (data.ssl_ok === 1 ? '<span class="pill pill-up" style="margin-left:10px;">HTTPS OK</span>' : '') +
              '</div>' +
              '<a class="btn btn-sm btn-primary" href="/signup">Monitor every minute →</a>' +
            '</div>' +
            (data.error_message ? '<div class="muted" style="margin-top:8px;font-size:0.84rem;">' + data.error_message + '</div>' : '');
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
        const cycle = b.getAttribute('data-cycle');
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
      });
    });
  })();
  </script>`;

  return renderPageShell({
    title: 'CodePocket — Affordable Uptime, API & SSL Monitoring ($5/mo)',
    user,
    body,
    extraCss,
    extraScript,
  });
}
