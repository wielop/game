#!/usr/bin/env bash
# Runs flows.ts for several variants and seeds in parallel.
#   bash scripts/lab/batch.sh <weeks> "<seeds>" <variant...>
cd "$(dirname "$0")/../.."
weeks=$1; seeds=$2; shift 2
mkdir -p reports/eco13b
for v in "$@"; do for s in $seeds; do echo "$v $s"; done; done |
  xargs -P "${JOBS:-7}" -n 2 sh -c 'npx tsx scripts/lab/flows.ts "$1" '"$weeks"' "$2" "reports/eco13b/$1-'"$weeks"'-$2.json" || echo "FAILED $1 $2"' _
