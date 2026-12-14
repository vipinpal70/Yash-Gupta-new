#!/usr/bin/env bash
#
# Deploys the website on the server: pull, install, build, restart under pm2, check it, reload nginx.
#   ./deploy.sh
# Stops at the first step that fails. pm2 and nginx are only touched after a successful build.

set -Eeuo pipefail

APP_NAME="yash-gupta-new"
PORT=4002 # same as the "start" script in package.json and proxy_pass in nginx
HEALTH_URL="http://127.0.0.1:${PORT}/"

step() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
trap 'printf "\nERROR: deployment failed at line %s: %s\n" "$LINENO" "$BASH_COMMAND" >&2' ERR

as_root() { if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo "$@"; fi; }

healthy() {
  local i
  for i in $(seq 1 30); do
    if curl -fsS -o /dev/null --max-time 10 "$HEALTH_URL" 2>/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}

# Everything runs inside main(), so bash has read the whole file before `git pull` can replace it.
main() {
  cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"

  local cmd branch
  for cmd in git node npm pm2 nginx curl flock; do
    command -v "$cmd" >/dev/null || fail "$cmd is not installed or not on PATH."
  done

  # One deployment at a time (the lock is released when the script ends).
  exec 9>"/tmp/${APP_NAME}-deploy.lock"
  flock -n 9 || fail "Another deployment is already running."

  [ -f .env.local ] || [ -f .env ] || fail "No .env.local here: copy .env.example and fill in DB_* and SESSION_SECRET."
  branch="$(git symbolic-ref --quiet --short HEAD)" || fail "Not on a branch. Run: git switch master"
  git diff --quiet HEAD -- || fail "Tracked files were changed on the server. See 'git status', then commit or restore them."

  echo "Deploying $APP_NAME ($branch) from $PWD"

  step "1/5 Pulling the latest code"
  git pull --ff-only origin "$branch"

  step "2/5 Installing dependencies"
  npm ci --no-audit --no-fund

  step "3/5 Building"
  npm run build

  step "4/5 Restarting the app on port $PORT"
  if pm2 describe "$APP_NAME" >/dev/null 2>&1 9>&-; then
    pm2 restart "$APP_NAME" 9>&-
  else
    pm2 start npm --name "$APP_NAME" --cwd "$PWD" 9>&- -- start
  fi
  if ! healthy; then
    pm2 logs "$APP_NAME" --lines 40 --nostream || true
    fail "$HEALTH_URL did not answer with a success status. The log above should say why. If the app runs on another port, pm2 kept an old one: run 'pm2 delete $APP_NAME' and deploy again."
  fi
  echo "$HEALTH_URL is up."
  pm2 save

  step "5/5 Reloading nginx"
  as_root nginx -t
  as_root systemctl reload nginx

  step "Deployed $(git log -1 --format='%h %s')"
  pm2 status "$APP_NAME"
}

main "$@"
exit
