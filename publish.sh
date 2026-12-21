#!/usr/bin/env bash
# Regenerates status.json and publishes it as the single commit of the `data` branch (no history growth).
set -euo pipefail
work="$(mktemp -d)"
git fetch -q --depth=1 origin data 2>/dev/null && git show FETCH_HEAD:status.json > "$work/status.json" || true
node monitor.mjs announcement.json "$work/status.json"
cd "$work"
git init -q -b data
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add status.json
git commit -qm "status"
git push -qf "https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" data
