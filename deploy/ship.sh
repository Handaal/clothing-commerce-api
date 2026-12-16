#!/usr/bin/env bash
# Ship Zee to the server from this computer (ADR-048). Run in Git Bash from the API repository.
#
#   deploy/ship.sh api                 upload the committed API (HEAD), build its image on the server, copy
#                                      the server files; then installs (first time) or updates on the server
#   deploy/ship.sh pos <release-dir>   publish a POS release (installer + latest.yml) for the tills' updates
#
# Only committed code is shipped (git archive), so what runs on the server is always a known commit.
# The SSH host "zee-vps" comes from ~/.ssh/config. Nothing on the server outside /opt/zee is touched.
set -euo pipefail
HOST=${ZEE_HOST:-zee-vps}
REMOTE=/opt/zee
cd "$(git rev-parse --show-toplevel)"

ship_api() {
  [ -z "$(git status --porcelain)" ] || echo "Note: uncommitted changes are NOT shipped (only HEAD is)."
  local version
  version="$(date -u +%Y%m%d)-$(git rev-parse --short=8 HEAD)"
  echo "== Building zee-api:$version on the server (only the committed source is uploaded)"
  ssh "$HOST" "mkdir -p $REMOTE/build"
  git archive --format=tar.gz HEAD | ssh "$HOST" "cat > $REMOTE/build/source-$version.tar.gz"
  # Built in the background on the server, so a dropped connection does not stop it.
  ssh "$HOST" "cd $REMOTE/build && nohup sh -c 'docker build -t zee-api:$version - < source-$version.tar.gz > build-$version.log 2>&1; echo \$? > build-$version.exit' >/dev/null 2>&1 &"
  until ssh "$HOST" "test -f $REMOTE/build/build-$version.exit"; do sleep 15; printf .; done
  echo
  if [ "$(ssh "$HOST" "cat $REMOTE/build/build-$version.exit")" != 0 ]; then
    ssh "$HOST" "tail -30 $REMOTE/build/build-$version.log"
    echo "Build failed."
    exit 1
  fi
  ssh "$HOST" "rm -f $REMOTE/build/source-$version.tar.gz"
  echo "== Server files"
  ssh "$HOST" "mkdir -p $REMOTE/updates/pos $REMOTE/backups"
  scp -q deploy/compose.yaml deploy/zee.sh deploy/env.example database/bootstrap.sql "$HOST:$REMOTE/"
  ssh "$HOST" "chmod +x $REMOTE/zee.sh"
  if ssh "$HOST" "test -f $REMOTE/.env && grep -q '^DATABASE_API_PASSWORD=' $REMOTE/.env"; then
    ssh "$HOST" "$REMOTE/zee.sh update $version"
  else
    echo "== First install"
    ssh "$HOST" "test -f $REMOTE/.env || cp $REMOTE/env.example $REMOTE/.env; sed -i 's|^ZEE_VERSION=.*|ZEE_VERSION=$version|' $REMOTE/.env; $REMOTE/zee.sh install"
  fi
}

ship_pos() {
  local dir=${1:-}
  [ -n "$dir" ] && [ -f "$dir/latest.yml" ] || { echo "Use: deploy/ship.sh pos <folder with latest.yml>"; exit 1; }
  local installer
  installer=$(sed -n 's/^path: //p' "$dir/latest.yml")
  [ -f "$dir/$installer" ] || { echo "Missing $dir/$installer"; exit 1; }
  echo "== Publishing $installer"
  scp -q "$dir/$installer" "$dir/$installer.blockmap" "$HOST:$REMOTE/updates/pos/" 2>/dev/null ||
    scp -q "$dir/$installer" "$HOST:$REMOTE/updates/pos/"
  # latest.yml last: tills only see the new version once its installer is fully there.
  scp -q "$dir/latest.yml" "$HOST:$REMOTE/updates/pos/latest.yml"
  ssh "$HOST" "ls -lh $REMOTE/updates/pos/"
}

case "${1:-}" in
  api) ship_api ;;
  pos) ship_pos "${2:-}" ;;
  *) sed -n '2,9p' "$0"; exit 1 ;;
esac
