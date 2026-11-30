#!/usr/bin/env bash
# Runs flows.ts for several variants and seeds in parallel.
#   bash scripts/lab/batch.sh <weeks> "<seeds>" <variant...>
cd "$(dirname "$0")/../.."
weeks=$1; seeds=$2; shift 2
out=${OUT:-reports/eco13b}; mkdir -p "$out"
for v in "$@"; do for s in $seeds; do echo "$v $s"; done; done |
  xargs -P "${JOBS:-7}" -n 2 sh -c 'npx tsx scripts/lab/flows.ts "$1" '"$weeks"' "$2" "'"$out"'/$1-'"$weeks"'-$2.json" || echo "FAILED $1 $2"' _
