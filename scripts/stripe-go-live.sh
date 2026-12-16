#!/usr/bin/env bash
set -euo pipefail

# One-command live Stripe provisioning + Cloudflare Worker secret upload for CodePocket.
# Runs locally in your terminal; reads your live Stripe key silently without echoing or saving it to disk.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

CF_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-67cb2eb6080019612e374af596f7197c}"

echo "============================================================"
echo " CodePocket — Switch Stripe Sandbox -> LIVE Mode"
echo "============================================================"
echo "Get your LIVE key at: https://dashboard.stripe.com/apikeys"
echo "(Recommended: create a Restricted Key 'rk_live_...' with Write on:"
echo " Checkout Sessions, Customers, Subscriptions, Billing Portal,"
echo " Products, Prices, Webhook Endpoints, Tax Settings)"
echo ""
read -rsp "Paste your LIVE Stripe key (rk_live_... or sk_live_...): " LIVE_KEY
echo ""

if [[ ! "$LIVE_KEY" =~ ^(rk_live_|sk_live_) ]]; then
  echo "ERROR: Key must start with rk_live_ or sk_live_ (got prefix: ${LIVE_KEY:0:8})" >&2
  exit 1
fi

STRIPE_LIVE_KEY="$LIVE_KEY" CF_ACCOUNT_ID="$CF_ACCOUNT_ID" node -e '
const cp = require("child_process");
const key = process.env.STRIPE_LIVE_KEY;
const accountId = process.env.CF_ACCOUNT_ID;

async function stripeReq(method, path, params) {
  const opts = {
    method,
    headers: { Authorization: "Bearer " + key },
  };
  if (params) {
    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (Array.isArray(v)) {
        v.forEach((item, idx) => form.set(`${k}[${idx}]`, String(item)));
      } else if (v !== undefined && v !== null) {
        form.set(k, String(v));
      }
    }
    opts.headers["Content-Type"] = "application/x-www-form-urlencoded";
    opts.body = form.toString();
  }
  const res = await fetch("https://api.stripe.com/v1" + path, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${path} failed (${res.status}): ${JSON.stringify(data)}`);
  return data;
}

function putSecret(name, value) {
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId };
  delete env.CLOUDFLARE_API_TOKEN;
  const r = cp.spawnSync("npx", ["--no-install", "wrangler", "secret", "put", name], {
    cwd: process.cwd(),
    env,
    input: value + "\n",
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`wrangler secret put ${name} failed: ${r.stderr}`);
  console.log("  [OK] Uploaded Cloudflare secret:", name);
}

(async () => {
  console.log("\n[1/5] Configuring Live Tax Settings (GB head office, inclusive, txcd_10103001)...");
  try {
    const tax = await stripeReq("POST", "/tax/settings", {
      "head_office[address][line1]": "182-184 High Street North",
      "head_office[address][line2]": "East Ham",
      "head_office[address][city]": "London",
      "head_office[address][postal_code]": "E6 2JA",
      "head_office[address][country]": "GB",
      "defaults[tax_behavior]": "inclusive",
      "defaults[tax_code]": "txcd_10103001",
    });
    console.log("  [OK] Tax Settings status:", tax.status);
  } catch (e) {
    console.warn("  [WARN] Tax settings update skipped (set in Dashboard -> Tax -> Settings if key lacks Tax permission):", e.message.slice(0, 140));
  }

  console.log("\n[2/5] Creating Live Products & Tax-Inclusive Prices...");
  const pocketProd = await stripeReq("POST", "/products", {
    name: "CodePocket Pocket",
    description: "25 monitors, 1-min checks, Telegram/Discord/Slack/Webhook/Email alerts, SSL checks & SVG badges",
    tax_code: "txcd_10103001",
    "metadata[plan]": "pocket",
  });
  const pocketMonthly = await stripeReq("POST", "/prices", {
    product: pocketProd.id,
    currency: "usd",
    unit_amount: 500,
    tax_behavior: "inclusive",
    "recurring[interval]": "month",
    "metadata[plan]": "pocket",
    "metadata[billing_cycle]": "monthly",
  });
  const pocketYearly = await stripeReq("POST", "/prices", {
    product: pocketProd.id,
    currency: "usd",
    unit_amount: 4800,
    tax_behavior: "inclusive",
    "recurring[interval]": "year",
    "metadata[plan]": "pocket",
    "metadata[billing_cycle]": "yearly",
  });

  const teamProd = await stripeReq("POST", "/products", {
    name: "CodePocket Team",
    description: "100 monitors, 1-min checks, 5 public status pages, custom headers, incident API & webhook retries",
    tax_code: "txcd_10103001",
    "metadata[plan]": "team",
  });
  const teamMonthly = await stripeReq("POST", "/prices", {
    product: teamProd.id,
    currency: "usd",
    unit_amount: 1200,
    tax_behavior: "inclusive",
    "recurring[interval]": "month",
    "metadata[plan]": "team",
    "metadata[billing_cycle]": "monthly",
  });
  const teamYearly = await stripeReq("POST", "/prices", {
    product: teamProd.id,
    currency: "usd",
    unit_amount: 11500,
    tax_behavior: "inclusive",
    "recurring[interval]": "year",
    "metadata[plan]": "team",
    "metadata[billing_cycle]": "yearly",
  });
  console.log("  [OK] Created products & inclusive prices:", {
    pocketMonthly: pocketMonthly.id,
    pocketYearly: pocketYearly.id,
    teamMonthly: teamMonthly.id,
    teamYearly: teamYearly.id,
  });

  console.log("\n[3/5] Enabling Live Customer Billing Portal...");
  try {
    const portal = await stripeReq("POST", "/billing_portal/configurations", {
      "business_profile[headline]": "Manage your CodePocket subscription & invoices",
      "features[customer_update][enabled]": "true",
      "features[customer_update][allowed_updates][0]": "email",
      "features[customer_update][allowed_updates][1]": "address",
      "features[customer_update][allowed_updates][2]": "tax_id",
      "features[invoice_history][enabled]": "true",
      "features[payment_method_update][enabled]": "true",
      "features[subscription_cancel][enabled]": "true",
      "features[subscription_cancel][mode]": "at_period_end",
    });
    console.log("  [OK] Billing Portal active:", portal.id);
  } catch (e) {
    console.warn("  [WARN] Billing Portal config skipped:", e.message.slice(0, 140));
  }

  console.log("\n[4/5] Creating Live Webhook Endpoint (https://codepocket.dev/api/webhooks/stripe)...");
  const webhook = await stripeReq("POST", "/webhook_endpoints", {
    url: "https://codepocket.dev/api/webhooks/stripe",
    description: "CodePocket live subscription lifecycle, async payment, and risk webhooks",
    enabled_events: [
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
      "checkout.session.async_payment_failed",
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
      "invoice.paid",
      "invoice.payment_succeeded",
      "invoice.payment_failed",
      "charge.dispute.created",
      "charge.refunded",
      "radar.early_fraud_warning.created",
    ],
  });
  console.log("  [OK] Live Webhook created:", webhook.id);

  console.log("\n[5/5] Uploading Live Secrets to Cloudflare Worker...");
  putSecret("STRIPE_SECRET_KEY", key);
  putSecret("STRIPE_WEBHOOK_SECRET", webhook.secret);
  putSecret("STRIPE_PRICE_POCKET_MONTHLY", pocketMonthly.id);
  putSecret("STRIPE_PRICE_POCKET_YEARLY", pocketYearly.id);
  putSecret("STRIPE_PRICE_TEAM_MONTHLY", teamMonthly.id);
  putSecret("STRIPE_PRICE_TEAM_YEARLY", teamYearly.id);

  console.log("\nDONE! CodePocket is now LIVE on real Stripe payments at https://codepocket.dev");
  console.log("Note: If ISHE CO HOLDINGS LIMITED is VAT-registered with HMRC (or other tax authorities),");
  console.log("add your registration in Stripe Dashboard -> Tax -> Locations -> Add registration.");
})();
'
