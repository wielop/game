#!/usr/bin/env bash
# Finalists on identical seeds. Usage: finalists.sh <seed-prefix> <report-name> [extra lab options]
set -euo pipefail
cd "$(dirname "$0")/../.."
cfg() { # name multiple upkeep sectors
  local scale; scale=$(node -e "console.log((0.2*16/$2).toFixed(3))")
  echo "$1={\"multiple\":$2,\"upkeep\":$3,\"sectors\":$4,\"floor\":\"replacement\",\"aiScale\":$scale,\"aiHorizon\":4}"
}
prefix=$1; name=$2; shift 2
npm run -s sim:balance -- --configs 0.1.0 \
  --config "$(cfg m64u0 64 0 false)" \
  --config "$(cfg s50 50 1 true)" \
  --config "$(cfg s64u1.5 64 1.5 true)" \
  --config "$(cfg s64u1.7 64 1.7 true)" \
  --prefix "$prefix" --name "$name" "$@"
