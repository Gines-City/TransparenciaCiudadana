#!/bin/bash
# Download each CONPREL database, extract one municipality + peers, delete the database.
# Usage: fetch_all.sh <work dir> [<CONPREL code> <min-max residents>]   (default: Gines, 10000-20000)
set -u
T=$1
CODE=${2:-41047AA000}
PEERS=${3:-10000-20000}
B=https://serviciostelematicosext.hacienda.gob.es/SGFAL/CONPREL
mkdir -p $T/conprel_dl $T/conprel_out
mkdir -p $T/hac; curl -s -A "Mozilla/5.0" -c $T/hac/cj -o /dev/null "$B/"
for spec in Liquidaciones:2019 Liquidaciones:2020 Liquidaciones:2021 Liquidaciones:2022 Liquidaciones:2023 Liquidaciones:2024 Liquidaciones:2025 Presupuestos:2019 Presupuestos:2020 Presupuestos:2021 Presupuestos:2022 Presupuestos:2023 Presupuestos:2024 Presupuestos:2025 Presupuestos:2026; do
  kind=${spec%%:*}; year=${spec#*:}
  out=$T/conprel_out/$kind$year.json
  [ -s "$out" ] && { echo "skip $kind $year"; continue; }
  d=$T/conprel_dl/$kind$year; mkdir -p $d
  curl -s -A "Mozilla/5.0" -b $T/hac/cj -o $d/db.zip "$B/Consulta/DescargaFichero?CCAA=&TipoDato=$kind&Ejercicio=$year&TipoPublicacion=Access" || { echo "FAIL download $kind $year"; continue; }
  (cd $d && unzip -o -q db.zip) || { echo "FAIL unzip $kind $year"; continue; }
  db=$(ls $d/*.accdb $d/*.mdb 2>/dev/null | head -1)
  $T/venv/bin/python -I $(dirname "$0")/extract.py "$db" $year $kind $out $CODE $PEERS 2>&1 | tail -3
  rm -rf $d
done
echo ALL_DONE
