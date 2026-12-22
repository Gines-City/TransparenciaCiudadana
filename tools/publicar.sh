#!/usr/bin/env bash
# Commits and pushes the data a workflow has rebuilt. Several workflows push to main, sometimes at
# once: a push that loses the race is rebased and tried again, instead of losing the run's work.
#
#   tools/publicar.sh "<commit message>" <file or folder>...
set -euo pipefail
message=$1
shift
# A file cut short would break the next build: every JSON must parse.
while IFS= read -r -d '' f; do
  python3 -I -c 'import json, sys; json.load(open(sys.argv[1], encoding="utf-8"))' "$f" || { echo "::error::$f no es un JSON válido: no se guarda"; exit 1; }
done < <(find "$@" -name '*.json' -print0)
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -- "$@"
if git diff --cached --quiet; then
  echo "Sin cambios"
  exit 0
fi
git commit -m "$message"
for attempt in 1 2 3 4 5; do
  if git pull --rebase --autostash && git push; then exit 0; fi
  # A real conflict leaves the rebase half-way.
  git rebase --abort 2>/dev/null || true
  echo "Intento $attempt sin éxito"
  sleep $((attempt * ${PUBLICAR_PAUSA:-10}))
done
echo "::error::no se pudo publicar tras 5 intentos"
exit 1
