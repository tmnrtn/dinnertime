#!/usr/bin/env bash
# Deploy this clone to a Docker host over SSH, for running main rather than a release.
# Usage: scripts/deploy.sh [--force]     --force: deploy a branch other than main, or uncommitted changes
#
# Runs the lint and unit tests, copies the source, builds the image on the host, and checks that the
# running version is this commit. The data and .env stay on the host. Where that is comes from
# ~/.config/dinnertime/deploy.env: DEPLOY_HOST (root@host), DEPLOY_DIR and DEPLOY_URL (http://host:8102).
# A docker-compose.override.yml beside that file goes too.
set -euo pipefail
cd "$(dirname "$0")/.."
config="${XDG_CONFIG_HOME:-$HOME/.config}/dinnertime"
[ -r "$config/deploy.env" ] || { echo "deploy: $config/deploy.env is missing (see the top of this script)" >&2; exit 1; }
# shellcheck source=/dev/null
. "$config/deploy.env"
host=${DEPLOY_HOST:?} dir=${DEPLOY_DIR:?} live=${DEPLOY_URL:?}
force=false
for arg in "$@"; do
  case $arg in
    --force) force=true ;;
    *) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
  esac
done
say() { printf '\033[1m==> %s\033[0m\n' "$*"; }
die() { printf '\033[31mdeploy: %s\033[0m\n' "$*" >&2; exit 1; }

branch=$(git rev-parse --abbrev-ref HEAD)
dirty=$(git status --porcelain)
[ "$branch" = main ] || $force || die "on branch '$branch', not main. Merge first, or use --force."
[ -z "$dirty" ] || $force || die "uncommitted changes. Commit them, or use --force."

say "Tests"
docker run --rm -v "$PWD":/w:ro -w /w -e PYTHONDONTWRITEBYTECODE=1 python:3.15-slim sh -c \
  "pip -q install --root-user-action=ignore --disable-pip-version-check -r requirements.txt pytest ruff && ruff check --no-cache . && pytest -q -p no:cacheprovider"
node --test tests/*.test.js >/dev/null || die "planner tests failed (node --test tests/*.test.js)"

version="$(git rev-parse --short=7 HEAD) $(git log -1 --format=%cs), deployed $(date -u '+%Y-%m-%d %H:%M') UTC"
[ "$branch" = main ] || version+=" (branch $branch)"
[ -z "$dirty" ] || version+=" (with uncommitted changes)"

say "Copying to $host:$dir and building"
# shellcheck disable=SC2029  # $dir is meant to expand here
ssh "$host" "mkdir -p $dir/data && chown -R 10001:10001 $dir/data && chmod 700 $dir/data"  # the container's user (Dockerfile)
rsync -a --delete site "$host:$dir/"
rsync -a app.py accounts.py ai.py requirements.txt Dockerfile .dockerignore docker-compose.yml "$host:$dir/"
[ ! -f "$config/docker-compose.override.yml" ] || rsync -a "$config/docker-compose.override.yml" "$host:$dir/"
# shellcheck disable=SC2029
ssh "$host" "cd $dir && VERSION=$(printf %q "$version") docker compose up -d --build"

say "Checking $live"
for _ in $(seq 20); do
  got=$(curl -fsS -m 5 "$live/version.txt" 2>/dev/null || true)
  [ "$got" = "$version" ] && break
  sleep 1
done
[ "$got" = "$version" ] || die "the live version is '${got:-unreachable}', not this deploy's"
echo "Deployed $version"
