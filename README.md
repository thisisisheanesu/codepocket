# CodePocket (`codepocket.dev`)

Affordable **uptime, API, SSL & webhook monitoring SaaS** for indie founders and developers — beating BetterStack, Pingdom, and UptimeRobot by **3–5× on price** while running at near-zero fixed cost on **Cloudflare Workers + D1**.

## Pricing Tiers

| Tier | Price | Monitors | Interval | Alerts | Status Pages | Extras |
| --- | --- | --- | --- | --- | --- | --- |
| **Free** | **$0/mo** | 3 | 5 min | Email | 1 | 30-day history |
| **Pocket** | **$5/mo** ($48/yr) | 25 | 1 min | Telegram, Discord, Slack, Webhook, Email | 2 | Keyword & JSON assertions, SSL check, SVG badges |
| **Team** | **$12/mo** ($115/yr) | 100 | 30 sec | All channels | 5 | Custom headers, Incident API, 3× priority webhook retries |

## Architecture

- **Runtime**: Cloudflare Workers + Hono + TypeScript (`src/index.ts`)
- **Database**: Cloudflare D1 / SQLite (`migrations/0001_init.sql`)
- **Auth**: Self-contained PBKDF2-SHA256 (Web Crypto API) + HttpOnly Secure SameSite=Lax HMAC-signed cookies (`src/auth.ts`, `src/security.ts`)
- **Scheduler**: Cloudflare Cron Trigger (`* * * * *`) + protected `POST /api/cron/run` (`src/monitor-engine.ts`)
- **Alerts**: Telegram, Discord, Slack, HMAC-SHA256 signed Webhooks, Resend Email (`src/alerts.ts`)
- **Billing**: Dual MoR/payment adapter supporting **Dodo Payments** (primary for Zimbabwe/global) and **Stripe**, plus safe local `demo` mode (`src/billing.ts`)
- **Public Views**: High-converting landing page with SSRF-guarded live URL checker (`/`), dashboard (`/app`), public status pages (`/status/:slug`), and dynamic SVG badges (`/badge/:id.svg`)

## Local Development

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev
```

Visit `http://localhost:8787`. With `BILLING_PROVIDER=demo` in `.dev.vars`, you can test upgrading between Free, Pocket, and Team locally without live billing keys.

## Testing & Verification

```bash
npm run typecheck
npm test
./scripts/launch.sh --dry-run
```

Tests run against an in-memory SQLite D1-compatible harness (`node:sqlite` on Node 24) with zero external dependencies.

## Deployment

See [LAUNCH.md](./LAUNCH.md) for the complete step-by-step launch guide covering Cloudflare D1 creation, secrets, Namecheap DNS → Cloudflare setup, Dodo Payments / Stripe configuration, TrustMRR listing, and launch copy.
