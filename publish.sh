#!/usr/bin/env bash
# Regenerates status.json and publishes it as the single commit of the `data` branch (no history growth).
set -euo pipefail
work="$(mktemp -d)"
git fetch -q --depth=1 origin data 2>/dev/null && git show FETCH_HEAD:status.json > "$work/status.json" || true
# The announcement may change while this run is probing: publish only what is current on main.
for _ in 1 2 3; do
  git pull -q --ff-only origin main
  head="$(git rev-parse HEAD)"
  code=0
  node monitor.mjs announcement.json "$work/status.json" || code=$?
  # 3 = another timer published moments ago: nothing to do.
  if [ "$code" = 3 ]; then exit 0; fi
  [ "$code" = 0 ] || exit "$code"
  [ "$(git ls-remote origin refs/heads/main | cut -f1)" = "$head" ] && break
  SKIP_IF_FRESH=false
done
cd "$work"
git init -q -b data
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add status.json
git commit -qm "status"
git push -qf "https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" data
