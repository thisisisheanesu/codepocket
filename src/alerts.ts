import type { AlertChannelRow, ChannelType, Env, MonitorRow, PlanId } from './types';
import { getPlanLimits } from './plans';
import { hmacSha256Hex, randomToken, validateExternalUrl } from './security';

export interface AlertPayload {
  event: 'incident.opened' | 'incident.resolved' | 'alert.test';
  monitor: {
    id: string;
    name: string;
    url: string;
    status: string;
  };
  incident?: {
    id: string;
    cause: string;
    started_at: number;
    resolved_at?: number | null;
    duration_seconds?: number | null;
  };
  timestamp: string;
}

export interface DispatchResult {
  channelId: string;
  channelType: ChannelType;
  ok: boolean;
  attempts: number;
  error?: string;
}

export function validateChannelConfig(
  type: ChannelType,
  rawConfig: Record<string, unknown>
): { ok: true; config: Record<string, string> } | { ok: false; error: string } {
  if (type === 'email') {
    const to = String(rawConfig.to || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return { ok: false, error: 'Valid recipient email address is required' };
    }
    return { ok: true, config: { to } };
  }

  if (type === 'telegram') {
    const bot_token = String(rawConfig.bot_token || '').trim();
    const chat_id = String(rawConfig.chat_id || '').trim();
    if (!bot_token || !bot_token.includes(':')) {
      return { ok: false, error: 'Valid Telegram bot_token is required (from @BotFather)' };
    }
    if (!chat_id) {
      return { ok: false, error: 'Telegram chat_id is required' };
    }
    return { ok: true, config: { bot_token, chat_id } };
  }

  if (type === 'discord') {
    const webhook_url = String(rawConfig.webhook_url || '').trim();
    const check = validateExternalUrl(webhook_url);
    if (!check.ok) return { ok: false, error: `Invalid Discord webhook URL: ${check.error}` };
    const parsed = new URL(check.normalizedUrl!);
    if (
      !parsed.hostname.endsWith('discord.com') &&
      !parsed.hostname.endsWith('discordapp.com')
    ) {
      return { ok: false, error: 'Discord webhook URL must be a discord.com webhook' };
    }
    return { ok: true, config: { webhook_url: check.normalizedUrl! } };
  }

  if (type === 'slack') {
    const webhook_url = String(rawConfig.webhook_url || '').trim();
    const check = validateExternalUrl(webhook_url);
    if (!check.ok) return { ok: false, error: `Invalid Slack webhook URL: ${check.error}` };
    const parsed = new URL(check.normalizedUrl!);
    if (!parsed.hostname.endsWith('slack.com')) {
      return { ok: false, error: 'Slack webhook URL must be a hooks.slack.com URL' };
    }
    return { ok: true, config: { webhook_url: check.normalizedUrl! } };
  }

  if (type === 'webhook') {
    const url = String(rawConfig.url || '').trim();
    const check = validateExternalUrl(url);
    if (!check.ok) return { ok: false, error: `Invalid webhook URL: ${check.error}` };
    const secret = String(rawConfig.secret || '').trim() || `whsec_${randomToken(16)}`;
    return { ok: true, config: { url: check.normalizedUrl!, secret } };
  }

  return { ok: false, error: 'Unsupported alert channel type' };
}

export function maskChannelConfig(
  type: ChannelType,
  configJson: string
): Record<string, string> {
  let parsed: Record<string, string> = {};
  try {
    parsed = JSON.parse(configJson);
  } catch {
    return {};
  }
  if (type === 'email') return { to: parsed.to || '' };
  if (type === 'telegram') {
    const token = parsed.bot_token || '';
    const masked = token.length > 10 ? `${token.slice(0, 6)}...${token.slice(-4)}` : '***';
    return { chat_id: parsed.chat_id || '', bot_token_masked: masked };
  }
  if (type === 'discord' || type === 'slack') {
    const url = parsed.webhook_url || '';
    const masked = url.length > 36 ? `${url.slice(0, 32)}...${url.slice(-6)}` : url;
    return { webhook_url_masked: masked };
  }
  if (type === 'webhook') {
    const secret = parsed.secret || '';
    return {
      url: parsed.url || '',
      secret_masked: secret ? `${secret.slice(0, 8)}...` : '',
    };
  }
  return {};
}

function buildAlertSummary(payload: AlertPayload): {
  title: string;
  body: string;
  color: number;
  emoji: string;
} {
  if (payload.event === 'alert.test') {
    return {
      emoji: '🧪',
      title: `[CodePocket] Test Alert — ${payload.monitor.name}`,
      body: `This is a test alert from CodePocket confirming your alert channel is connected and working.`,
      color: 0x3b82f6,
    };
  }
  if (payload.event === 'incident.resolved') {
    const dur = payload.incident?.duration_seconds ?? 0;
    const mins = Math.max(1, Math.round(dur / 60));
    return {
      emoji: '✅',
      title: `[RESOLVED] ${payload.monitor.name} is back UP`,
      body: `Monitor ${payload.monitor.name} (${payload.monitor.url}) recovered after ~${mins}m downtime.`,
      color: 0x10b981,
    };
  }
  return {
    emoji: '🚨',
    title: `[DOWN] ${payload.monitor.name} is unreachable`,
    body: `Monitor ${payload.monitor.name} (${payload.monitor.url}) failed: ${payload.incident?.cause || 'Check failed'}.`,
    color: 0xef4444,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function dispatchToChannel(
  env: Env,
  channel: AlertChannelRow,
  payload: AlertPayload,
  plan: PlanId = 'free'
): Promise<DispatchResult> {
  let config: Record<string, string>;
  try {
    config = JSON.parse(channel.config_json);
  } catch {
    return {
      channelId: channel.id,
      channelType: channel.type,
      ok: false,
      attempts: 0,
      error: 'Corrupted channel config',
    };
  }

  const summary = buildAlertSummary(payload);
  const maxAttempts = channel.type === 'webhook' ? getPlanLimits(plan).webhookRetries : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      let res: Response;

      if (channel.type === 'telegram') {
        const tgUrl = `https://api.telegram.org/bot${config.bot_token}/sendMessage`;
        res = await fetchWithTimeout(tgUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: config.chat_id,
            text: `${summary.emoji} *${summary.title}*\n${summary.body}\nTime: ${payload.timestamp}`,
            parse_mode: 'Markdown',
            disable_web_page_preview: true,
          }),
        });
      } else if (channel.type === 'discord') {
        res = await fetchWithTimeout(config.webhook_url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: 'CodePocket Alerts',
            embeds: [
              {
                title: `${summary.emoji} ${summary.title}`,
                description: summary.body,
                color: summary.color,
                timestamp: payload.timestamp,
                fields: [
                  { name: 'Monitor', value: payload.monitor.name, inline: true },
                  { name: 'URL', value: payload.monitor.url, inline: true },
                ],
              },
            ],
          }),
        });
      } else if (channel.type === 'slack') {
        res = await fetchWithTimeout(config.webhook_url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: `${summary.emoji} *${summary.title}*\n${summary.body}`,
            blocks: [
              {
                type: 'section',
                text: {
                  type: 'mrkdwn',
                  text: `${summary.emoji} *${summary.title}*\n${summary.body}\n_${payload.timestamp}_`,
                },
              },
            ],
          }),
        });
      } else if (channel.type === 'webhook') {
        const urlCheck = validateExternalUrl(config.url || '');
        if (!urlCheck.ok) {
          return {
            channelId: channel.id,
            channelType: channel.type,
            ok: false,
            attempts: attempt,
            error: urlCheck.error,
          };
        }
        const bodyStr = JSON.stringify(payload);
        const ts = String(Math.floor(Date.now() / 1000));
        const sig = await hmacSha256Hex(config.secret || '', `${ts}.${bodyStr}`);
        res = await fetchWithTimeout(urlCheck.normalizedUrl!, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'CodePocket-Webhook/1.0',
            'X-CodePocket-Event': payload.event,
            'X-CodePocket-Timestamp': ts,
            'X-CodePocket-Signature': `sha256=${sig}`,
          },
          body: bodyStr,
        });
      } else if (channel.type === 'email') {
        if (!env.RESEND_API_KEY) {
          return {
            channelId: channel.id,
            channelType: channel.type,
            ok: false,
            attempts: attempt,
            error: 'RESEND_API_KEY is not configured on this worker',
          };
        }
        res = await fetchWithTimeout('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
          },
          body: JSON.stringify({
            from: env.EMAIL_FROM || 'alerts@codepocket.dev',
            to: [config.to],
            subject: summary.title,
            text: `${summary.body}\n\nTimestamp: ${payload.timestamp}\nDashboard: ${env.APP_URL || 'https://codepocket.dev'}/app`,
          }),
        });
      } else {
        return {
          channelId: channel.id,
          channelType: channel.type,
          ok: false,
          attempts: attempt,
          error: 'Unknown channel type',
        };
      }

      if (res.ok) {
        return {
          channelId: channel.id,
          channelType: channel.type,
          ok: true,
          attempts: attempt,
        };
      }

      const errText = await res.text().catch(() => '');
      if (attempt === maxAttempts) {
        return {
          channelId: channel.id,
          channelType: channel.type,
          ok: false,
          attempts: attempt,
          error: `HTTP ${res.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`,
        };
      }
    } catch (err) {
      if (attempt === maxAttempts) {
        return {
          channelId: channel.id,
          channelType: channel.type,
          ok: false,
          attempts: attempt,
          error: err instanceof Error ? err.message : 'Network error',
        };
      }
    }
  }

  return {
    channelId: channel.id,
    channelType: channel.type,
    ok: false,
    attempts: maxAttempts,
    error: 'Exhausted retries',
  };
}

export async function dispatchMonitorAlert(
  env: Env,
  monitor: MonitorRow,
  userPlan: PlanId,
  payload: AlertPayload
): Promise<DispatchResult[]> {
  // Fetch explicitly linked channels first; if none linked, fall back to all user's active channels
  const linked = await env.DB.prepare(
    `SELECT ac.*
     FROM alert_channels ac
     INNER JOIN monitor_channels mc ON mc.channel_id = ac.id
     WHERE mc.monitor_id = ? AND ac.is_active = 1`
  )
    .bind(monitor.id)
    .all<AlertChannelRow>();

  let channels = linked.results || [];
  if (channels.length === 0) {
    const fallback = await env.DB.prepare(
      `SELECT * FROM alert_channels WHERE user_id = ? AND is_active = 1`
    )
      .bind(monitor.user_id)
      .all<AlertChannelRow>();
    channels = fallback.results || [];
  }

  const allowedTypes = new Set(getPlanLimits(userPlan).allowedChannels);
  const eligible = channels.filter((ch) => allowedTypes.has(ch.type));

  return Promise.all(eligible.map((ch) => dispatchToChannel(env, ch, payload, userPlan)));
}

export async function sendTestAlert(
  env: Env,
  channel: AlertChannelRow,
  userPlan: PlanId
): Promise<DispatchResult> {
  const payload: AlertPayload = {
    event: 'alert.test',
    monitor: {
      id: 'mon_test',
      name: 'CodePocket Test Monitor',
      url: env.APP_URL || 'https://codepocket.dev',
      status: 'up',
    },
    timestamp: new Date().toISOString(),
  };
  return dispatchToChannel(env, channel, payload, userPlan);
}
