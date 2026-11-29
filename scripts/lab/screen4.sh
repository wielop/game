#!/usr/bin/env bash
# Fourth screening: smaller earnings at a higher multiple keeps firms affordable.
set -euo pipefail
cd "$(dirname "$0")/../.."
cfg() { # name multiple upkeep extra-json
  local scale; scale=$(node -e "console.log((0.2*16/$2).toFixed(3))")
  echo "$1={\"multiple\":$2,\"upkeep\":$3,\"sectors\":true,\"floor\":\"replacement\",\"aiScale\":$scale,\"aiHorizon\":4$4}"
}
args=()
for m in 50 64 80; do for u in 1.4 1.7; do args+=(--config "$(cfg s${m}u${u} $m $u '')"); done; done
args+=(--config "$(cfg s64u1.5 64 1.5 '')" --config "$(cfg s80u1 80 1 '')" --config "$(cfg s64u1.5e2 64 1.5 ',"elasticity":1.5')")
npm run -s sim:balance -- "${args[@]}" --seeds 20 --prefix screen --name screen4 \
  --strategies hold,random,patient,oneStock,momentum,badTiming,diversified,dividend,control,neglect,analyst,events
