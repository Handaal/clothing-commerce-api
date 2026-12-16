#!/usr/bin/env bash
# Zee on a hosted server (ADR-048). Lives in /opt/zee with compose.yaml and .env.
#
#   ./zee.sh install            first time: secrets, database, roles, migrations, start, daily backup
#   ./zee.sh update <version>   backup, migrate with the new image, switch, check; goes back if it fails
#   ./zee.sh rollback           back to the version before the last update (data stays as it is)
#   ./zee.sh backup             database dump + photos into /opt/zee/backups (keeps the newest 14)
#   ./zee.sh status             what is running, which version, migrations
#
# It only ever touches its own things: the compose project "zee", containers zee-db/zee-api/zee-updates,
# the volumes zee-db/zee-data/zee-backups and this folder. Nothing else on the server.
set -euo pipefail
cd "$(dirname "$0")"
DIR=$(pwd)
ENV_FILE="$DIR/.env"
COMPOSE=(docker compose --project-name zee --file "$DIR/compose.yaml" --env-file "$ENV_FILE")
KEEP_BACKUPS=14

say() { printf '\n== %s\n' "$*"; }
fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
get() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2-; }
put() {
  if grep -qE "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; else echo "$1=$2" >>"$ENV_FILE"; fi
}
secret() { [ -n "$(get "$1")" ] || put "$1" "$2"; }

wait_healthy() {
  for _ in $(seq 1 60); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' zee-api 2>/dev/null)" = healthy ] && return 0
    sleep 3
  done
  return 1
}

migrate() { # $1 = image version
  ZEE_VERSION="$1" "${COMPOSE[@]}" run --rm --no-deps api node scripts/database.mjs migrate
}

cmd_backup() {
  mkdir -p "$DIR/backups"
  local stamp version file
  stamp=$(date -u +%Y%m%d-%H%M%S)
  version=$(get ZEE_VERSION)
  file="$DIR/backups/zee-$stamp"
  say "Backup $file"
  docker exec zee-db pg_dump -U commerce_admin -d commerce -Fc >"$file.dump.tmp"
  mv "$file.dump.tmp" "$file.dump"
  docker run --rm --user 0 -v zee-data:/data:ro -v "$DIR/backups:/out" "zee-api:$version" \
    tar -czf "/out/zee-$stamp.data.tgz" -C /data .
  # Keep the newest copies only.
  ls -1t "$DIR"/backups/zee-*.dump 2>/dev/null | tail -n +$((KEEP_BACKUPS + 1)) | while read -r old; do
    rm -f "$old" "${old%.dump}.data.tgz"
  done
  ls -lh "$file".* | awk '{print $5, $9}'
}

cmd_install() {
  [ -f "$ENV_FILE" ] || fail ".env is missing (copy env.example to .env and set SITE_ADDRESS and ZEE_VERSION)."
  [ -n "$(get SITE_ADDRESS)" ] || fail "SITE_ADDRESS is not set in .env."
  local version
  version=$(get ZEE_VERSION)
  docker image inspect "zee-api:$version" >/dev/null 2>&1 || fail "Image zee-api:$version is not loaded."
  say "Secrets (made once, kept in .env)"
  secret DATABASE_ADMIN_PASSWORD "$(openssl rand -hex 24)"
  secret DATABASE_OWNER_PASSWORD "$(openssl rand -hex 24)"
  secret DATABASE_API_PASSWORD "$(openssl rand -hex 24)"
  secret POS_AUTH_SIGNING_KEY "$(openssl rand -base64 48 | tr -d '\n')"
  secret COMMERCE_CORS_ALLOWED_ORIGINS "http://127.0.0.1:4173"
  chmod 600 "$ENV_FILE"
  mkdir -p "$DIR/updates/pos" "$DIR/backups"
  say "Database"
  "${COMPOSE[@]}" up --detach --wait database
  {
    printf "\\\\set owner_password '%s'\n" "$(get DATABASE_OWNER_PASSWORD)"
    printf "\\\\set api_password '%s'\n" "$(get DATABASE_API_PASSWORD)"
    cat "$DIR/bootstrap.sql"
  } | docker exec -i zee-db psql -X -q -U commerce_admin -d commerce
  say "Migrations"
  migrate "$version"
  say "API and updates (HTTPS through the server's Traefik)"
  "${COMPOSE[@]}" up --detach
  wait_healthy || fail "The API did not become healthy: ./zee.sh status, docker logs zee-api"
  say "Daily backup at 03:30 (server time)"
  local line="30 3 * * * $DIR/zee.sh backup >>$DIR/backups/backup.log 2>&1"
  # No crontab yet makes `crontab -l` fail; only our own line is added or replaced.
  { { crontab -l 2>/dev/null || true; } | { grep -vF "$DIR/zee.sh backup" || true; }; echo "$line"; } | crontab -
  cmd_status
}

cmd_update() {
  local next=${1:-} current
  [ -n "$next" ] || fail "Use: ./zee.sh update <version>"
  current=$(get ZEE_VERSION)
  docker image inspect "zee-api:$next" >/dev/null 2>&1 || fail "Image zee-api:$next is not loaded."
  [ "$next" != "$current" ] || fail "Version $next is already running."
  cmd_backup
  say "Migrations for $next (they only add, so $current keeps working if we go back)"
  migrate "$next"
  say "Switching $current -> $next"
  put ZEE_PREVIOUS_VERSION "$current"
  put ZEE_VERSION "$next"
  "${COMPOSE[@]}" up --detach api
  if wait_healthy; then
    say "Updated to $next"
  else
    say "$next is not healthy: going back to $current"
    put ZEE_VERSION "$current"
    "${COMPOSE[@]}" up --detach api
    wait_healthy || true
    fail "Update to $next failed and $current is running again. See: docker logs zee-api"
  fi
}

cmd_rollback() {
  local previous current
  previous=$(get ZEE_PREVIOUS_VERSION)
  current=$(get ZEE_VERSION)
  [ -n "$previous" ] || fail "No previous version recorded."
  say "Going back $current -> $previous"
  put ZEE_VERSION "$previous"
  put ZEE_PREVIOUS_VERSION "$current"
  "${COMPOSE[@]}" up --detach api
  wait_healthy || fail "$previous is not healthy. See: docker logs zee-api"
}

cmd_status() {
  say "Version $(get ZEE_VERSION) (previous: $(get ZEE_PREVIOUS_VERSION))"
  "${COMPOSE[@]}" ps
  docker exec zee-db psql -X -At -U commerce_admin -d commerce \
    -c "select 'Migrations applied: ' || count(*) || ', newest ' || max(version) from commerce_migrations.applied" ||
    true
  curl -fsS "https://$(get SITE_ADDRESS)/api/v1/health" && echo || echo "HTTPS check failed"
}

case "${1:-}" in
  install) cmd_install ;;
  update) cmd_update "${2:-}" ;;
  rollback) cmd_rollback ;;
  backup) cmd_backup ;;
  status) cmd_status ;;
  *) sed -n '2,10p' "$0"; exit 1 ;;
esac
