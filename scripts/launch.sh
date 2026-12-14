#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

DRY_RUN=false
APP_URL="${APP_URL:-https://codepocket.dev}"

for arg in "$@"; do
  case "$arg" in
    --dry-run)
      DRY_RUN=true
      ;;
    --url=*)
      APP_URL="${arg#*=}"
      ;;
    -h|--help)
      echo "Usage: ./scripts/launch.sh [--dry-run] [--url=https://codepocket.dev]"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

log() {
  printf "\n==> %s\n" "$1"
}

log "1/6 Preflight checks (dry_run=$DRY_RUN)"
command -v node >/dev/null 2>&1 || { echo "node is required" >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "npm is required" >&2; exit 1; }
test -f wrangler.toml || { echo "wrangler.toml not found" >&2; exit 1; }
test -f migrations/0001_init.sql || { echo "migrations/0001_init.sql not found" >&2; exit 1; }
echo "Node: $(node -v) | npm: $(npm -v)"

log "2/6 TypeScript typecheck"
npm run typecheck

log "3/6 Vitest unit & integration test suite"
npm test

if [ "$DRY_RUN" = true ]; then
  log "4/6 [DRY-RUN] D1 remote migration check"
  echo "Would run: npx wrangler d1 migrations apply codepocket-db --remote"

  log "5/6 [DRY-RUN] Cloudflare Workers deploy check"
  echo "Would run: npx wrangler deploy"

  log "6/6 [DRY-RUN] Live smoke tests check"
  echo "Would verify:"
  echo "  - GET  ${APP_URL}/health (expect ok:true)"
  echo "  - GET  ${APP_URL}/ (expect CodePocket landing page)"
  echo "  - POST ${APP_URL}/api/public/ping with https://example.com (expect HTTP 200)"
  echo "  - POST ${APP_URL}/api/public/ping with http://127.0.0.1 (expect HTTP 400 SSRF block)"

  echo ""
  echo "DRY RUN PASSED — CodePocket is verified and ready to deploy!"
  exit 0
fi

log "4/6 Checking Cloudflare authentication & D1 config"
if grep -q "REPLACE_WITH_YOUR_D1_DATABASE_ID" wrangler.toml; then
  echo "ERROR: Update database_id in wrangler.toml first (run: npx wrangler d1 create codepocket-db)" >&2
  exit 1
fi
npx wrangler whoami

log "5/6 Applying remote D1 migrations & deploying Worker"
npx wrangler d1 migrations apply codepocket-db --remote
npx wrangler deploy

log "6/6 Running live smoke tests against ${APP_URL}"
HEALTH_RESP="$(curl -fsS "${APP_URL}/health")"
echo "Health: ${HEALTH_RESP}"
echo "${HEALTH_RESP}" | grep -q '"ok":true'

curl -fsS "${APP_URL}/" | grep -q "CodePocket"
echo "Landing page: OK"

PING_OK="$(curl -fsS -X POST "${APP_URL}/api/public/ping" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com"}')"
echo "Public ping: ${PING_OK}"

SSRF_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST "${APP_URL}/api/public/ping" \
  -H "Content-Type: application/json" \
  -d '{"url":"http://127.0.0.1"}')"
if [ "$SSRF_CODE" -ne 400 ]; then
  echo "ERROR: SSRF guard expected HTTP 400, got ${SSRF_CODE}" >&2
  exit 1
fi
echo "SSRF guard: OK (blocked with HTTP 400)"

echo ""
echo "DEPLOY & SMOKE TESTS SUCCEEDED: ${APP_URL}"
