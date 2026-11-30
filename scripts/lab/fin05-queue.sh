#!/usr/bin/env bash
# FIN-05 runs: lines "flows <variant> <weeks> <seed>" or "inv <strategy> <weeks> <seed>".
cd "$(dirname "$0")/../.."
mkdir -p reports/fin05
xargs -P "${JOBS:-7}" -n 4 sh -c '
  if [ "$1" = flows ]; then npx tsx scripts/lab/flows.ts "$2" "$3" "$4" "reports/fin05/$2-$3-$4.json"
  else npx tsx scripts/lab/investors.ts fin05 "$3" "$4" "$2" "reports/fin05/inv-$3-$4-$(echo $2 | tr : -).json"; fi || echo "FAILED $*"' _ < "$1"
