#!/usr/bin/env bash
# One GitHub issue that says what a daily check could not solve (GH_TOKEN, REPO): opened when there
# is something, rewritten when it changes, closed when there is nothing. Unchanged, it says nothing.
#
#   tools/incidencia.sh "<title>" <file with the text; empty = nothing to report>
set -euo pipefail
title=$1
file=$2
# The author is checked here: `gh issue list --author app/github-actions` finds nothing (December
# 2026), and every day opened another issue.
numbers=$(gh issue list --repo "$REPO" --state open --limit 100 --json number,title,author | TITLE=$title python3 -I -c 'import json, os, sys; print(*(i["number"] for i in json.load(sys.stdin) if i["title"] == os.environ["TITLE"] and i["author"]["login"] == "app/github-actions"))')
number=${numbers%% *}
if [ ! -s "$file" ]; then
  for n in $numbers; do gh issue close "$n" --repo "$REPO" --comment "Resuelto: ya no queda nada pendiente."; done
elif [ -z "$number" ]; then
  gh issue create --repo "$REPO" --title "$title" --body-file "$file"
elif [ "$(gh issue view "$number" --repo "$REPO" --json body --jq .body | tr -d '\r')" != "$(cat "$file")" ]; then
  gh issue edit "$number" --repo "$REPO" --body-file "$file"
  gh issue comment "$number" --repo "$REPO" --body "Ha cambiado la lista de pendientes (arriba, actualizada)."
fi
