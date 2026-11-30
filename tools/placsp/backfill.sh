#!/usr/bin/env bash
# History of the council's tenders from PLACSP: downloads the yearly archives of dataset 643
# (one per year, every tender update in Spain; large, and the server is slow, ~50 KB/s) into
# .placsp/ and folds the council's entries into instancias/gines/licitaciones.json.
# Already downloaded years are kept, so it can be stopped and run again.
#
#   tools/placsp/backfill.sh 2018 2026
set -euo pipefail
from=${1:-2018}
to=${2:-$(date +%Y)}
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36'
BASE=https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3
mkdir -p .placsp
for year in $(seq "$to" -1 "$from"); do
  zip=.placsp/$year.zip
  if ! unzip -tq "$zip" >/dev/null 2>&1; then
    echo "downloading $year…"
    curl -fsS -L --retry 5 --retry-delay 30 -A "$UA" -e "https://www.hacienda.gob.es/" -o "$zip" "${BASE}_$year.zip"
  fi
  python3 -I tools/placsp/extract.py instancias/gines/licitaciones.json --zip "$zip"
done
