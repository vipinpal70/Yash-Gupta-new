#!/usr/bin/env bash
#
# Deploys the website on the server: pull, install, build, restart under pm2, check it, restart the community bot,
# the cashback worker and the newsletter worker, reload nginx.
#   ./deploy.sh
#   BOT_NAME=<pm2 name> WORKER_NAME=<pm2 name> NEWSLETTER_NAME=<pm2 name> ./deploy.sh   # if one uses another pm2 name
# Stops at the first step that fails. pm2 and nginx are only touched after a successful build.
#
# The bot and the workers are only restarted, never started: if one isn't in pm2, or pm2 runs it from another folder,
# the script says so and leaves it alone. Starting a second copy would be worse than a warning: Telegram lets only
# one copy of the bot read its updates, two cashback workers would both handle the same cashback, and two newsletter
# workers would both send the same edition.

set -Eeuo pipefail

APP_NAME="yash-gupta-new"
PORT=4002 # same as the "start" script in package.json and proxy_pass in nginx
HEALTH_URL="http://127.0.0.1:${PORT}/"
BOT_DIR="5x-traders-community-bot"
BOT_NAME="${BOT_NAME:-5x-traders-community-bot}"          # pm2 names on the server
WORKER_NAME="${WORKER_NAME:-yash-gupta-cashback-worker}"
NEWSLETTER_NAME="${NEWSLETTER_NAME:-yash-gupta-newsletter-worker}"
WARNINGS=()

step() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
trap 'printf "\nERROR: deployment failed at line %s: %s\n" "$LINENO" "$BASH_COMMAND" >&2' ERR

warn() { printf 'WARNING: %s\n' "$*" >&2; WARNINGS+=("$*"); }

as_root() { if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo "$@"; fi; }

healthy() {
  local i
  for i in $(seq 1 30); do
    if curl -fsS -o /dev/null --max-time 10 "$HEALTH_URL" 2>/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}

# Prints "<status> <restart count> <folder>" for the pm2 process called $1, nothing if there is none.
pm2_info() {
  pm2 jlist 2>/dev/null 9>&- | node -e '
    let s = "";
    process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const json = s.split("\n").reverse().find((l) => l.trim().startsWith("[{") || l.trim() === "[]"); // skip notices
      const list = JSON.parse(json);
      const p = list.find((x) => x.name === process.argv[1]);
      if (p) console.log(p.pm2_env.status, p.pm2_env.restart_time, p.pm2_env.pm_cwd);
    });' "$1" 2>/dev/null
}

# restart_service <pm2 name> <folder it must run from> <label> <command that starts it there>
# Restarts it if pm2 runs it from that folder, then checks it is still up 10 s later. Problems become warnings:
# the website is already live by then.
restart_service() {
  local name="$1" dir label="$3" start_cmd="$4" info status restarts cwd after
  dir="$(readlink -f "$2")"
  if ! info="$(pm2_info "$name")"; then
    warn "Couldn't read pm2's process list, so the $label ($name) wasn't restarted. Run: pm2 restart $name"
    return 0
  fi
  if [ -z "$info" ]; then
    warn "No pm2 process is called $name, so the $label wasn't restarted. If it runs under another name, deploy with that name (see the top of deploy.sh). If it should run from here: $start_cmd && pm2 save"
    return 0
  fi
  read -r status restarts cwd <<<"$info"
  if [ "$(readlink -f "$cwd")" != "$dir" ]; then
    warn "pm2 runs $name from $cwd, not $dir, so a restart wouldn't load this code. Left alone. Deploy that folder instead, or move it here: pm2 delete $name && $start_cmd && pm2 save"
    return 0
  fi
  pm2 restart "$name" 9>&- >/dev/null
  sleep 10
  read -r status after _ <<<"$(pm2_info "$name" || true)"
  if [ "${status:-}" = online ] && [ "${after:-0}" -le $((restarts + 1)) ]; then
    echo "$label ($name) restarted and online."
  else
    pm2 logs "$name" --lines 30 --nostream 9>&- || true
    warn "The $label ($name) isn't staying up after the restart (status: ${status:-unknown}). The log above should say why."
  fi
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

  step "1/6 Pulling the latest code"
  git pull --ff-only origin "$branch"

  step "2/6 Installing dependencies"
  npm ci --no-audit --no-fund
  (cd "$BOT_DIR" && npm ci --no-audit --no-fund) # the bot has its own packages, and also uses the root ones

  step "3/6 Building"
  npm run build

  step "4/6 Restarting the app on port $PORT"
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

  step "5/6 Restarting the community bot, the cashback worker and the newsletter worker"
  restart_service "$BOT_NAME" "$BOT_DIR" "community bot" "pm2 start npm --name $BOT_NAME --cwd $PWD/$BOT_DIR -- start"
  restart_service "$WORKER_NAME" . "cashback worker" "pm2 start npm --name $WORKER_NAME --cwd $PWD -- run cashback:worker"
  restart_service "$NEWSLETTER_NAME" . "newsletter worker" "pm2 start npm --name $NEWSLETTER_NAME --cwd $PWD -- run newsletter:worker"

  step "6/6 Reloading nginx"
  as_root nginx -t
  as_root systemctl reload nginx

  step "Deployed $(git log -1 --format='%h %s')"
  pm2 status 9>&-
  if [ ${#WARNINGS[@]} -gt 0 ]; then
    printf '\nThe website is deployed, but:\n' >&2
    printf -- '- %s\n' "${WARNINGS[@]}" >&2
  fi
}

main "$@"
exit
