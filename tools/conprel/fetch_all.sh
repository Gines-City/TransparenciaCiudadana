#!/bin/bash
# Download each CONPREL database, extract one municipality + peers, delete the database.
# Usage: fetch_all.sh <work dir> [<CONPREL code> <min-max residents> <first year> <last year> [<neighbour codes>]]
#   defaults: Gines (41047AA000), 10000-20000, 2010 (first year of the current programme
#   classification, Orden EHA/3565/2008), and the latest year the Ministry publishes.
#   neighbour codes: comma-separated CONPREL codes of the towns in /vecinos (extract.py), or empty.
# Years already extracted in <work dir>/conprel_out are skipped, so it can be re-run to add years.
set -u
T=$1
CODE=${2:-41047AA000}
PEERS=${3:-10000-20000}
FIRST=${4:-2010}
LAST=${5:-$(date +%Y)}
VECINOS=${6:-}
B=https://serviciostelematicosext.hacienda.gob.es/SGFAL/CONPREL
mkdir -p $T/conprel_dl $T/conprel_out
mkdir -p $T/hac; curl -s -A "Mozilla/5.0" -c $T/hac/cj -o /dev/null "$B/"
SPECS=""
for year in $(seq $FIRST $LAST); do SPECS="$SPECS Liquidaciones:$year Presupuestos:$((year + 1))"; done
SPECS="Presupuestos:$FIRST$SPECS"
for spec in $SPECS; do
  kind=${spec%%:*}; year=${spec#*:}
  out=$T/conprel_out/$kind$year.json
  [ -s "$out" ] && { echo "skip $kind $year"; continue; }
  d=$T/conprel_dl/$kind$year; mkdir -p $d
  curl -s -A "Mozilla/5.0" -b $T/hac/cj -o $d/db.zip "$B/Consulta/DescargaFichero?CCAA=&TipoDato=$kind&Ejercicio=$year&TipoPublicacion=Access" || { echo "FAIL download $kind $year"; continue; }
  (cd $d && unzip -o -q db.zip) || { echo "FAIL unzip $kind $year"; continue; }
  db=$(ls $d/*.accdb $d/*.mdb 2>/dev/null | head -1)
  $T/venv/bin/python -I $(dirname "$0")/extract.py "$db" $year $kind $out $CODE $PEERS "$VECINOS" 2>&1 | tail -3
  rm -rf $d
done
echo ALL_DONE
