-- CodePocket D1 migration 0003: Retryable webhooks, out-of-order subscription guard & lifecycle email dedup

-- 1. Webhook processing status for retry-safe deduplication
ALTER TABLE webhook_events ADD COLUMN status TEXT NOT NULL DEFAULT 'processed';
ALTER TABLE webhook_events ADD COLUMN error_message TEXT;

-- 2. Track latest Stripe event timestamp per subscription to reject stale/out-of-order events
ALTER TABLE subscriptions ADD COLUMN last_event_created INTEGER;

-- 3. Lifecycle email opt-out flag on users (operational alerts remain unaffected)
ALTER TABLE users ADD COLUMN lifecycle_opt_out INTEGER NOT NULL DEFAULT 0;

-- 4. Strict per-user-per-template lifecycle email deduplication table
CREATE TABLE IF NOT EXISTS lifecycle_emails (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed', 'skipped')),
  sent_at INTEGER NOT NULL,
  UNIQUE (user_id, template)
);
CREATE INDEX IF NOT EXISTS idx_lifecycle_emails_user ON lifecycle_emails(user_id);
