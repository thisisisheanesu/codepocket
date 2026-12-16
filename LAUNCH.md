# CodePocket Launch Playbook (`codepocket.dev`)

Everything required to take CodePocket from local repo to live revenue on `https://codepocket.dev`.

---

## 1. Create Cloudflare D1 Database & Configure Secrets

```bash
# 1. Authenticate Wrangler
npx wrangler login

# 2. Create production D1 database
npx wrangler d1 create codepocket-db
```

Copy the returned `database_id` into `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "codepocket-db"
database_id = "<PASTE_YOUR_D1_DATABASE_ID>"
migrations_dir = "migrations"
```

Generate strong secrets and upload them to Cloudflare Workers:

```bash
# Required core secrets
openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET
openssl rand -hex 32 | npx wrangler secret put CRON_SECRET

# Email alerts via Resend (https://resend.com)
npx wrangler secret put RESEND_API_KEY
```

---

## 2. Namecheap DNS → Cloudflare Custom Domain Setup

1. Add `codepocket.dev` to your Cloudflare account (Free plan).
2. Cloudflare will give you two nameservers (e.g., `ada.ns.cloudflare.com`, `bob.ns.cloudflare.com`).
3. In **Namecheap → Domain List → Manage (`codepocket.dev`) → Nameservers**:
   - Select **Custom DNS**
   - Enter the two Cloudflare nameservers and save.
4. Wait 5–30 minutes for propagation, then in `wrangler.toml` uncomment:
   ```toml
   routes = [
     { pattern = "codepocket.dev", custom_domain = true },
     { pattern = "www.codepocket.dev", custom_domain = true }
   ]
   ```
5. In Cloudflare DNS, add Resend's SPF/DKIM records so `alerts@codepocket.dev` lands cleanly in inboxes.

---

## 3. Billing Setup (Dodo Payments Primary / Stripe Alternative)

### Option A: Dodo Payments (Recommended for Zimbabwe & Global MoR)

1. Create an account at [dodopayments.com](https://dodopayments.com) and complete KYC.
2. Create 4 recurring subscription products:
   - **CodePocket Pocket Monthly** — `$5/month`
   - **CodePocket Pocket Yearly** — `$48/year`
   - **CodePocket Team Monthly** — `$12/month`
   - **CodePocket Team Yearly** — `$115/year`
3. Create a webhook endpoint pointing to:
   - `https://codepocket.dev/api/webhooks/dodo`
   - Subscribe to: `subscription.active`, `subscription.renewed`, `subscription.cancelled`, `subscription.expired`, `subscription.on_hold`, `payment.succeeded`, `payment.failed`.
4. Set Worker secrets:
   ```bash
   npx wrangler secret put DODO_API_KEY
   npx wrangler secret put DODO_WEBHOOK_SECRET
   npx wrangler secret put DODO_PRODUCT_POCKET_MONTHLY
   npx wrangler secret put DODO_PRODUCT_POCKET_YEARLY
   npx wrangler secret put DODO_PRODUCT_TEAM_MONTHLY
   npx wrangler secret put DODO_PRODUCT_TEAM_YEARLY
   ```
   Ensure `BILLING_PROVIDER = "dodo"` in `wrangler.toml`.

### Option B: Stripe

1. Create 4 recurring prices in Stripe (`$5/mo`, `$48/yr`, `$12/mo`, `$115/yr`).
2. Add a webhook pointing to `https://codepocket.dev/api/webhooks/stripe` listening for:
   - `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`.
3. Set `BILLING_PROVIDER = "stripe"` in `wrangler.toml` and set secrets:
   ```bash
   npx wrangler secret put STRIPE_SECRET_KEY
   npx wrangler secret put STRIPE_WEBHOOK_SECRET
   npx wrangler secret put STRIPE_PRICE_POCKET_MONTHLY
   npx wrangler secret put STRIPE_PRICE_POCKET_YEARLY
   npx wrangler secret put STRIPE_PRICE_TEAM_MONTHLY
   npx wrangler secret put STRIPE_PRICE_TEAM_YEARLY
   ```

---

## 4. Deploy & Verify Live

```bash
./scripts/launch.sh --url=https://codepocket.dev
```

Also add GitHub Actions repository secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) and repository variable (`APP_URL=https://codepocket.dev`) so every push to `main` automatically runs tests, applies D1 migrations, deploys, and smoke-tests production.

---

## 5. TrustMRR Submission Checklist

1. Process your first live test/founder subscription ($5 Pocket) via Dodo Payments or Stripe so verified revenue exists.
2. Go to [trustmrr.com](https://trustmrr.com) → **Add Startup**.
3. Connect your **Dodo Payments** or **Stripe** read-only API key to verify MRR automatically.
4. Fill listing details:
   - **Name**: CodePocket
   - **URL**: `https://codepocket.dev`
   - **Tagline**: Affordable uptime, API, SSL & webhook monitoring ($5/mo for 25 monitors)
   - **Category**: Developer Tools / SaaS / Monitoring
5. Link your public TrustMRR profile in your X/Twitter bio and launch posts for instant indie credibility.

---

## 6. Launch Copy (Product Hunt, Hacker News, Reddit)

### Show HN (Hacker News)
**Title:** `Show HN: CodePocket – $5/mo uptime, API & SSL monitoring on Cloudflare Workers + D1`

**Body:**
> Hi HN! I built CodePocket (https://codepocket.dev) because paying $29+/mo just to monitor a handful of indie SaaS endpoints and get Telegram/Discord/Webhook alerts felt overkill.
>
> Stack: Cloudflare Workers + D1 + Hono + TypeScript, with native Web Crypto PBKDF2 auth and Cron Triggers running checks every minute. Because fixed infra costs are near-zero on Workers, pricing stays simple:
> - Free: 3 monitors, 5-min checks, email alerts, 1 public status page
> - Pocket ($5/mo or $48/yr): 25 monitors, 1-min checks, Telegram/Discord/Slack/HMAC-signed Webhook/Email, keyword & JSON path assertions, SSL check, SVG badges
> - Team ($12/mo or $115/yr): 100 monitors, 1-min checks, 5 status pages, custom headers, incident history API, 3x webhook delivery retries
>
> You can test any public URL right on the homepage without signing up (SSRF-guarded against private IPs). Feedback on edge checks, alert noise reduction, or missing assertions is very welcome!

### Product Hunt
- **Tagline:** Uptime, API & SSL monitoring that fits in your pocket ($5/mo)
- **First Comment:**
  > Hey Product Hunt! Solo founders shouldn't have to choose between a crippled free tier and a $29/mo enterprise uptime plan. CodePocket gives you 1-minute HTTP/JSON checks, Telegram/Discord/Slack/Webhook alerts, public status pages, and SVG README badges for $5/mo — built on Cloudflare's global edge. Try the live URL checker right on the homepage, no signup required!

### Reddit (`r/SideProject`, `r/indiehackers`, `r/selfhosted` / `r/webdev`)
- **Title:** `I built a $5/mo uptime, API & SSL monitor on Cloudflare Workers + D1 to replace $29/mo monitoring bills`
- **Post:** Share the transparent comparison table, highlight the free no-signup live URL ping tool on `codepocket.dev`, explain how running on Cloudflare Workers + D1 keeps margins healthy at $5/mo, and ask founders which alert channels or assertion types they rely on most.
