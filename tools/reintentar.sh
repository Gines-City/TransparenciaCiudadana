#!/usr/bin/env bash
# Runs again the scheduled workflows whose last scheduled run failed (GH_TOKEN, REPO): only their
# failed jobs, at most three attempts, and never one older than three days.
set -euo pipefail
since=$(date -u -d "3 days ago" +%FT%TZ)
while IFS= read -r file; do
  wf=$(basename "$file")
  [ "$wf" = vigilancia.yml ] && continue
  id=$(gh api "repos/$REPO/actions/workflows/$wf/runs?event=schedule&per_page=1" --jq \
    ".workflow_runs[0] | select(.status == \"completed\" and (.conclusion == \"failure\" or .conclusion == \"timed_out\") and .run_attempt < 3 and .created_at > \"$since\") | .id") || { echo "::warning::$wf: no se pudo consultar"; continue; }
  if [ -n "$id" ]; then
    gh run rerun "$id" --failed --repo "$REPO" < /dev/null && echo "$wf: se repite" || echo "::warning::$wf: no se pudo repetir"
  fi
done < <(grep -lE '^  schedule:' .github/workflows/*.yml)
