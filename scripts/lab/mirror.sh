#!/usr/bin/env bash
# Mirror tests: the player runs a competitor's own decision function, and one more
# computer seat plays the same character. Three identical investors per career.
#   bash scripts/lab/mirror.sh <weeks> "<seeds>" "<rival:twin ...>" <variant...>
cd "$(dirname "$0")/../.."
weeks=$1; seeds=$2; pairs=$3; shift 3
mkdir -p reports/eco13b
for v in "$@"; do for p in $pairs; do for s in $seeds; do echo "$v $p $s"; done; done; done |
  xargs -P "${JOBS:-4}" -n 3 sh -c 'npx tsx scripts/lab/investors.ts "$1" '"$weeks"' "$3" "mirror:$2" "reports/eco13b/mirror-$1-'"$weeks"'-$(echo $2 | tr : -)-$3.json" || echo "FAILED $1 $2 $3"' _
