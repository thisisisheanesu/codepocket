import type { ChannelType, PlanId } from './types';

export interface PlanLimits {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyPriceUsd: number;
  yearlyPriceUsd: number;
  maxMonitors: number;
  minIntervalSeconds: number;
  maxStatusPages: number;
  allowedChannels: ChannelType[];
  assertions: boolean;
  sslCheck: boolean;
  badges: boolean;
  customHeaders: boolean;
  incidentApi: boolean;
  webhookRetries: number;
  highlights: string[];
}

export const PLANS: Record<PlanId, PlanLimits> = {
  free: {
    id: 'free',
    name: 'Free',
    tagline: 'For side projects & weekend launches',
    monthlyPriceUsd: 0,
    yearlyPriceUsd: 0,
    maxMonitors: 3,
    minIntervalSeconds: 300,
    maxStatusPages: 1,
    allowedChannels: ['email'],
    assertions: false,
    sslCheck: false,
    badges: false,
    customHeaders: false,
    incidentApi: false,
    webhookRetries: 1,
    highlights: [
      '3 monitors',
      '5-minute check interval',
      'Email alerts',
      '1 public status page',
      '30-day check history',
    ],
  },
  pocket: {
    id: 'pocket',
    name: 'Pocket',
    tagline: 'Built for indie founders & solo SaaS builders',
    monthlyPriceUsd: 5,
    yearlyPriceUsd: 48,
    maxMonitors: 25,
    minIntervalSeconds: 60,
    maxStatusPages: 2,
    allowedChannels: ['email', 'telegram', 'discord', 'slack', 'webhook'],
    assertions: true,
    sslCheck: true,
    badges: true,
    customHeaders: false,
    incidentApi: false,
    webhookRetries: 1,
    highlights: [
      '25 monitors',
      '1-minute check interval',
      'Telegram, Discord, Slack, Webhook & Email alerts',
      'Keyword & JSON response assertions',
      'SSL/HTTPS checks & embeddable SVG badges',
      '2 public status pages',
    ],
  },
  team: {
    id: 'team',
    name: 'Team',
    tagline: 'For production APIs & lean engineering teams',
    monthlyPriceUsd: 12,
    yearlyPriceUsd: 115,
    maxMonitors: 100,
    minIntervalSeconds: 30,
    maxStatusPages: 5,
    allowedChannels: ['email', 'telegram', 'discord', 'slack', 'webhook'],
    assertions: true,
    sslCheck: true,
    badges: true,
    customHeaders: true,
    incidentApi: true,
    webhookRetries: 3,
    highlights: [
      '100 monitors',
      '30-second check interval',
      '5 public status pages',
      'Incident history REST API',
      'Custom request headers',
      'Priority webhook retries (3x backoff)',
    ],
  },
};

export function getPlanLimits(plan: PlanId | string | undefined): PlanLimits {
  if (plan === 'pocket' || plan === 'team') {
    return PLANS[plan];
  }
  return PLANS.free;
}

export function formatInterval(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.round(seconds / 60);
  return `${mins}m`;
}
