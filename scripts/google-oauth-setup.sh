#!/usr/bin/env bash
set -euo pipefail

# Uploads Google OAuth credentials (GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET)
# to the codepocket Cloudflare Worker without echoing secrets to disk or git.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
CF_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-67cb2eb6080019612e374af596f7197c}"

echo "============================================================"
echo " CodePocket — Configure Google OAuth"
echo "============================================================"
echo "In Google Cloud Console -> APIs & Services -> Credentials:"
echo "  https://console.cloud.google.com/apis/credentials"
echo ""
echo "Create an OAuth 2.0 Client ID (Web application) with:"
echo "  Authorized JavaScript origins:"
echo "    https://codepocket.dev"
echo "    https://www.codepocket.dev"
echo "  Authorized redirect URIs:"
echo "    https://codepocket.dev/api/auth/google/callback"
echo "    https://www.codepocket.dev/api/auth/google/callback"
echo ""
read -rp "Paste GOOGLE_CLIENT_ID (ends with .apps.googleusercontent.com): " G_ID
read -rsp "Paste GOOGLE_CLIENT_SECRET: " G_SECRET
echo ""

if [ -z "$G_ID" ] || [ -z "$G_SECRET" ]; then
  echo "ERROR: Both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required." >&2
  exit 1
fi

printf "%s\n" "$G_ID" | env -u CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID="$CF_ACCOUNT_ID" \
  npx --no-install wrangler secret put GOOGLE_CLIENT_ID
printf "%s\n" "$G_SECRET" | env -u CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID="$CF_ACCOUNT_ID" \
  npx --no-install wrangler secret put GOOGLE_CLIENT_SECRET

echo ""
echo "DONE! 'Continue with Google' is now live on https://codepocket.dev/login and /signup"
