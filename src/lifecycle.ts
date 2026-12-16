import type { Env, PlanId } from './types';
import { hmacSha256Hex, randomId, timingSafeEqual } from './security';

export type LifecycleTemplate =
  | 'welcome'
  | 'no_monitor_24h'
  | 'monitor_limit_hit'
  | 'incident_recovered_upsell';

export interface LifecycleUser {
  id: string;
  email: string;
  name?: string;
  plan?: PlanId;
  lifecycle_opt_out?: number;
}

export interface LifecycleSendResult {
  sent: boolean;
  reason?: 'missing_api_key' | 'already_sent' | 'opted_out' | 'http_error' | 'network_error';
  error?: string;
}

function getUnsubscribeSecret(env: Env): string {
  return env.SESSION_SECRET || 'codepocket-lifecycle-fallback-secret';
}

export async function buildUnsubscribeUrl(env: Env, userId: string): Promise<string> {
  const appUrl = (env.APP_URL || 'https://codepocket.dev').replace(/\/$/, '');
  const sig = await hmacSha256Hex(getUnsubscribeSecret(env), `unsub:${userId}`);
  return `${appUrl}/api/lifecycle/unsubscribe?uid=${encodeURIComponent(userId)}&sig=${encodeURIComponent(sig.slice(0, 32))}`;
}

export async function verifyUnsubscribeSignature(
  env: Env,
  userId: string,
  sig: string
): Promise<boolean> {
  if (!userId || !sig) return false;
  const expected = (await hmacSha256Hex(getUnsubscribeSecret(env), `unsub:${userId}`)).slice(0, 32);
  return timingSafeEqual(sig, expected);
}

function renderLifecycleContent(
  template: LifecycleTemplate,
  appUrl: string,
  unsubscribeUrl: string,
  meta?: { resolvedAtUtc?: string; durationText?: string }
): { subject: string; text: string } {
  const footer = `\n\n---\nYou received this because you created a CodePocket account.\nUnsubscribe from tips & product updates (monitoring alerts stay on): ${unsubscribeUrl}\nCodePocket · ${appUrl}`;

  if (template === 'welcome') {
    return {
      subject: 'Give CodePocket one URL to watch',
      text:
        `Hi there,\n\n` +
        `Welcome to CodePocket! Start with the page or API route you'd open first if someone said your app was down.\n\n` +
        `Click "+ New Monitor", paste a public URL you control, and confirm the HTTP status code you expect.\n\n` +
        `Your Free account includes:\n` +
        `- 3 monitors\n` +
        `- Checks every 5 minutes\n` +
        `- Email alerts (your account email is already configured)\n` +
        `- 1 public status page\n\n` +
        `Want 1-minute checks, JSON assertions, and Telegram/Slack/Discord alerts? Pocket is $5/month for 25 monitors.\n\n` +
        `Open your dashboard: ${appUrl}/app\n\n` +
        `— CodePocket` +
        footer,
    };
  }

  if (template === 'no_monitor_24h') {
    return {
      subject: 'Which page would you check first?',
      text:
        `Hi there,\n\n` +
        `If you're unsure what to monitor first, start with one public URL that should always respond — your homepage, login page, or /health endpoint.\n\n` +
        `1. Open your dashboard: ${appUrl}/app\n` +
        `2. Click "+ New Monitor"\n` +
        `3. Paste your URL and click Save Monitor\n` +
        `4. Click "Check Now" to verify it immediately\n\n` +
        `You can monitor up to 3 URLs free with no credit card required.\n\n` +
        `Add your first URL: ${appUrl}/app\n\n` +
        `— CodePocket` +
        footer,
    };
  }

  if (template === 'monitor_limit_hit') {
    return {
      subject: 'Need more monitors or 1-minute checks?',
      text:
        `Hi there,\n\n` +
        `You've reached the 3-monitor limit on CodePocket Free. If 3 monitors at 5-minute intervals covers your project, you can stay on Free forever.\n\n` +
        `When you're ready for more, Pocket ($5/mo or $48/yr) unlocks:\n` +
        `- 25 monitors with 1-minute checks\n` +
        `- JSON path & keyword response assertions (catch db.ok=false behind HTTP 200)\n` +
        `- Telegram, Slack, Discord & HMAC-signed webhook alerts\n` +
        `- 2 public status pages\n\n` +
        `Review Pocket: ${appUrl}/app?plan=pocket&period=monthly#billing\n\n` +
        `— CodePocket` +
        footer,
    };
  }

  // incident_recovered_upsell
  const resolved = meta?.resolvedAtUtc || 'recently';
  const duration = meta?.durationText || 'a few minutes';
  return {
    subject: "After yesterday's recovery, would 1-minute checks help?",
    text:
      `Hi there,\n\n` +
      `CodePocket recorded a recovery on your monitor at ${resolved} (open for ${duration}).\n\n` +
      `Was email the fastest place to hear about it? With Pocket ($5/mo or $48/yr), you can switch from 5-minute checks to 1-minute checks and route downtime alerts straight to Telegram, Slack, Discord, or webhooks.\n\n` +
      `Review alert & interval options: ${appUrl}/app?plan=pocket&period=monthly#billing\n\n` +
      `— CodePocket` +
      footer,
  };
}

export async function sendLifecycleEmail(
  env: Env,
  user: LifecycleUser,
  template: LifecycleTemplate,
  meta?: { resolvedAtUtc?: string; durationText?: string },
  nowSec = Math.floor(Date.now() / 1000)
): Promise<LifecycleSendResult> {
  if (!env.RESEND_API_KEY) {
    return { sent: false, reason: 'missing_api_key' };
  }

  // Check opt-out status directly from DB when not explicitly provided
  if (user.lifecycle_opt_out === 1) {
    return { sent: false, reason: 'opted_out' };
  }
  const userRow = await env.DB.prepare(
    'SELECT lifecycle_opt_out FROM users WHERE id = ?'
  )
    .bind(user.id)
    .first<{ lifecycle_opt_out: number }>();
  if (userRow?.lifecycle_opt_out === 1) {
    return { sent: false, reason: 'opted_out' };
  }

  // Strict per-user-per-template deduplication
  const existing = await env.DB.prepare(
    `SELECT id, status FROM lifecycle_emails WHERE user_id = ? AND template = ?`
  )
    .bind(user.id, template)
    .first<{ id: string; status: string }>();

  if (existing && existing.status === 'sent') {
    return { sent: false, reason: 'already_sent' };
  }

  const appUrl = (env.APP_URL || 'https://codepocket.dev').replace(/\/$/, '');
  const unsubscribeUrl = await buildUnsubscribeUrl(env, user.id);
  const { subject, text } = renderLifecycleContent(template, appUrl, unsubscribeUrl, meta);
  const from = env.EMAIL_FROM || 'alerts@codepocket.dev';

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let res: Response;
    try {
      res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Idempotency-Key': `cp-lifecycle-${user.id}-${template}`,
        },
        body: JSON.stringify({
          from: `CodePocket <${from}>`,
          reply_to: 'support@codepocket.dev',
          to: [user.email],
          subject,
          text,
          headers: {
            'List-Unsubscribe': `<${unsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (existing) {
        await env.DB.prepare(
          `UPDATE lifecycle_emails SET status = 'failed', sent_at = ? WHERE id = ?`
        )
          .bind(nowSec, existing.id)
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO lifecycle_emails (id, user_id, template, status, sent_at)
           VALUES (?, ?, ?, 'failed', ?)`
        )
          .bind(randomId('lce'), user.id, template, nowSec)
          .run();
      }
      return {
        sent: false,
        reason: 'http_error',
        error: `HTTP ${res.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`,
      };
    }

    if (existing) {
      await env.DB.prepare(
        `UPDATE lifecycle_emails SET status = 'sent', sent_at = ? WHERE id = ?`
      )
        .bind(nowSec, existing.id)
        .run();
    } else {
      await env.DB.prepare(
        `INSERT INTO lifecycle_emails (id, user_id, template, status, sent_at)
         VALUES (?, ?, ?, 'sent', ?)`
      )
        .bind(randomId('lce'), user.id, template, nowSec)
        .run();
    }
    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      reason: 'network_error',
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function runLifecycleEmailChecks(
  env: Env,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<{ noMonitorSent: number; recoveryUpsellSent: number }> {
  if (!env.RESEND_API_KEY) {
    return { noMonitorSent: 0, recoveryUpsellSent: 0 };
  }

  let noMonitorSent = 0;
  let recoveryUpsellSent = 0;

  // 1. 24h no-monitor nudge (signed up 24h..14d ago, 0 monitors, not opted out, not already sent)
  const cutoff24h = nowSec - 86400;
  const cutoff14d = nowSec - 14 * 86400;

  const noMonitorUsers = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.plan, u.lifecycle_opt_out
     FROM users u
     LEFT JOIN monitors m ON m.user_id = u.id
     LEFT JOIN lifecycle_emails le ON le.user_id = u.id AND le.template = 'no_monitor_24h' AND le.status = 'sent'
     WHERE u.created_at <= ?
       AND u.created_at >= ?
       AND COALESCE(u.lifecycle_opt_out, 0) = 0
       AND m.id IS NULL
       AND le.id IS NULL
     LIMIT 20`
  )
    .bind(cutoff24h, cutoff14d)
    .all<LifecycleUser>();

  for (const u of noMonitorUsers.results || []) {
    const res = await sendLifecycleEmail(env, u, 'no_monitor_24h', undefined, nowSec);
    if (res.sent) noMonitorSent++;
  }

  // 2. Incident-recovered upsell for Free users (resolved 24h..7d ago, no open incidents, not opted out, not already sent)
  const cutoff7d = nowSec - 7 * 86400;
  const recoveredUsers = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.plan, u.lifecycle_opt_out,
            MAX(i.resolved_at) AS last_resolved_at,
            MAX(i.duration_seconds) AS duration_seconds
     FROM users u
     INNER JOIN incidents i ON i.user_id = u.id AND i.status = 'resolved'
     LEFT JOIN incidents open_i ON open_i.user_id = u.id AND open_i.status = 'open'
     LEFT JOIN lifecycle_emails le ON le.user_id = u.id AND le.template = 'incident_recovered_upsell' AND le.status = 'sent'
     WHERE u.plan = 'free'
       AND COALESCE(u.lifecycle_opt_out, 0) = 0
       AND i.resolved_at IS NOT NULL
       AND i.resolved_at <= ?
       AND i.resolved_at >= ?
       AND open_i.id IS NULL
       AND le.id IS NULL
     GROUP BY u.id
     LIMIT 20`
  )
    .bind(cutoff24h, cutoff7d)
    .all<LifecycleUser & { last_resolved_at: number; duration_seconds: number | null }>();

  for (const u of recoveredUsers.results || []) {
    const resolvedAtUtc = new Date(u.last_resolved_at * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    const durMins = Math.max(1, Math.round((u.duration_seconds ?? 60) / 60));
    const res = await sendLifecycleEmail(
      env,
      u,
      'incident_recovered_upsell',
      { resolvedAtUtc, durationText: `${durMins} minute${durMins === 1 ? '' : 's'}` },
      nowSec
    );
    if (res.sent) recoveryUpsellSent++;
  }

  return { noMonitorSent, recoveryUpsellSent };
}
