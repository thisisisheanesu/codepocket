export type PlanId = 'free' | 'pocket' | 'team';
export type BillingCycle = 'monthly' | 'yearly';
export type BillingProvider = 'dodo' | 'stripe' | 'demo';
export type ChannelType = 'email' | 'telegram' | 'discord' | 'slack' | 'webhook';
export type MonitorMethod = 'GET' | 'HEAD' | 'POST';
export type MonitorStatus = 'pending' | 'up' | 'down' | 'paused';

export interface Env {
  DB: D1Database;
  APP_URL?: string;
  APP_NAME?: string;
  SESSION_SECRET?: string;
  CRON_SECRET?: string;
  BILLING_PROVIDER?: string;
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
  // Google OAuth
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  // Dodo Payments
  DODO_API_KEY?: string;
  DODO_API_BASE?: string;
  DODO_WEBHOOK_SECRET?: string;
  DODO_PRODUCT_POCKET_MONTHLY?: string;
  DODO_PRODUCT_POCKET_YEARLY?: string;
  DODO_PRODUCT_TEAM_MONTHLY?: string;
  DODO_PRODUCT_TEAM_YEARLY?: string;
  // Stripe
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_POCKET_MONTHLY?: string;
  STRIPE_PRICE_POCKET_YEARLY?: string;
  STRIPE_PRICE_TEAM_MONTHLY?: string;
  STRIPE_PRICE_TEAM_YEARLY?: string;
}

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  google_id?: string | null;
  plan: PlanId;
  api_key: string;
  created_at: number;
  updated_at: number;
}

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  plan: PlanId;
  api_key: string;
  created_at: number;
}

export interface MonitorRow {
  id: string;
  user_id: string;
  name: string;
  url: string;
  method: MonitorMethod;
  expected_status: number;
  keyword: string | null;
  json_path: string | null;
  json_expected: string | null;
  headers_json: string;
  interval_seconds: number;
  timeout_ms: number;
  check_ssl: number;
  failure_threshold: number;
  cooldown_seconds: number;
  is_active: number;
  status: MonitorStatus;
  consecutive_failures: number;
  last_checked_at: number | null;
  next_check_at: number;
  last_status_code: number | null;
  last_latency_ms: number | null;
  last_error: string | null;
  last_alerted_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface CheckRunRow {
  id: string;
  monitor_id: string;
  status: 'up' | 'down';
  status_code: number | null;
  latency_ms: number;
  ssl_ok: number | null;
  error_message: string | null;
  checked_at: number;
}

export interface IncidentRow {
  id: string;
  monitor_id: string;
  user_id: string;
  status: 'open' | 'resolved';
  cause: string;
  started_at: number;
  resolved_at: number | null;
  duration_seconds: number | null;
}

export interface AlertChannelRow {
  id: string;
  user_id: string;
  type: ChannelType;
  name: string;
  config_json: string;
  is_active: number;
  created_at: number;
  updated_at: number;
}

export interface StatusPageRow {
  id: string;
  user_id: string;
  slug: string;
  title: string;
  description: string;
  monitor_ids_json: string;
  is_public: number;
  created_at: number;
  updated_at: number;
}

export interface SubscriptionRow {
  id: string;
  user_id: string;
  provider: BillingProvider;
  external_customer_id: string | null;
  external_subscription_id: string | null;
  plan: PlanId;
  billing_cycle: BillingCycle;
  status: 'active' | 'past_due' | 'canceled' | 'trialing';
  current_period_end: number | null;
  created_at: number;
  updated_at: number;
}

export interface AppVariables {
  user: SafeUser | null;
}
