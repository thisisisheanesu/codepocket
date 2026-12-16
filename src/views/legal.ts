import type { SafeUser } from '../types';
import { renderPageShell } from './layout';

export function renderTermsPage(user: SafeUser | null): string {
  const body = `
  <section style="padding:52px 0;">
    <div class="container" style="max-width:760px;">
      <div class="card">
        <h1 style="margin-top:0;">Terms of Service</h1>
        <p class="muted">Last updated: December 2026 • CodePocket (codepocket.dev)</p>
        <h3>1. Service Scope</h3>
        <p>CodePocket provides automated HTTP(S) uptime monitoring, SSL checks, incident alerts, public status pages, and SVG uptime badges on an "as-is" basis.</p>
        <h3>2. Acceptable Use</h3>
        <p>You may only monitor endpoints you own or have explicit authorization to test. Using CodePocket to perform denial-of-service attacks, scan internal/private networks, or probe unauthorized targets is strictly prohibited and will result in immediate account termination.</p>
        <h3>3. Plans, Billing &amp; Cancellation</h3>
        <p>Paid subscriptions (Pocket and Team) renew monthly or annually via our Merchant of Record / payment processor (Dodo Payments or Stripe). You can cancel anytime; access remains active until the end of your current billing period.</p>
        <h3>4. Liability</h3>
        <p>While we engineer CodePocket for high reliability on Cloudflare's global network, monitoring and alerting are best-effort. CodePocket is not liable for missed alerts, third-party notification outages, or consequential damages.</p>
        <h3>5. Contact</h3>
        <p>Questions about these terms? Email <a href="mailto:support@codepocket.dev" style="color:var(--accent);">support@codepocket.dev</a>.</p>
      </div>
    </div>
  </section>`;

  return renderPageShell({ title: 'Terms of Service — CodePocket', canonicalPath: '/terms', user, body });
}

export function renderPrivacyPage(user: SafeUser | null): string {
  const body = `
  <section style="padding:52px 0;">
    <div class="container" style="max-width:760px;">
      <div class="card">
        <h1 style="margin-top:0;">Privacy Policy</h1>
        <p class="muted">Last updated: December 2026 • CodePocket (codepocket.dev)</p>
        <h3>1. Data We Collect</h3>
        <p>We collect only what is needed to run your monitoring account: your email address, name, salted PBKDF2-SHA256 password hash, monitor configurations, check telemetry (status codes, latency, errors), and alert channel destinations.</p>
        <h3>2. Security &amp; Storage</h3>
        <p>All data is stored in Cloudflare D1. Passwords are never stored in plaintext. Session cookies are HttpOnly, Secure, SameSite=Lax, and HMAC-signed. Payment card details are handled exclusively by Dodo Payments or Stripe — CodePocket never sees or stores card numbers.</p>
        <h3>3. Third-Party Processors</h3>
        <p>We transmit alert payloads only to destinations you explicitly configure (Telegram, Discord, Slack, custom Webhooks, or Resend for email alerts).</p>
        <h3>4. Data Deletion</h3>
        <p>You may delete monitors, alert channels, status pages, or request full account deletion anytime by emailing <a href="mailto:privacy@codepocket.dev" style="color:var(--accent);">privacy@codepocket.dev</a>.</p>
      </div>
    </div>
  </section>`;

  return renderPageShell({ title: 'Privacy Policy — CodePocket', canonicalPath: '/privacy', user, body });
}
