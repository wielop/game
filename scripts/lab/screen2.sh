#!/usr/bin/env bash
# Second screening: heavier upkeep, demand noise, elasticity, make-to-stock.
set -euo pipefail
cd "$(dirname "$0")/../.."
cfg() { # name multiple upkeep extra-json
  local scale; scale=$(node -e "console.log((0.2*16/$2).toFixed(3))")
  echo "$1={\"multiple\":$2,\"upkeep\":$3,\"floor\":\"replacement\",\"aiScale\":$scale,\"aiHorizon\":4$4}"
}
args=()
for m in 40 50 64; do for u in 2 3; do args+=(--config "$(cfg m${m}u${u} $m $u '')"); done; done
args+=(--config "$(cfg base50 50 2 '')")
args+=(--config "$(cfg noise8 50 2 ',"noise":0.08')")
args+=(--config "$(cfg noise15 50 2 ',"noise":0.15')")
args+=(--config "$(cfg elast0 50 2 ',"elasticity":0')")
args+=(--config "$(cfg elast2 50 2 ',"elasticity":2')")
args+=(--config "$(cfg elast3 50 2 ',"elasticity":3')")
args+=(--config "$(cfg stockA 50 2 ',"stock":{"buffer":0.05,"holdingRate":0.01}')")
args+=(--config "$(cfg stockB 50 2 ',"stock":{"buffer":0.15,"holdingRate":0.02}')")
args+=(--config "$(cfg stockN 50 2 ',"noise":0.1,"stock":{"buffer":0.1,"holdingRate":0.01}')")
npm run -s sim:balance -- "${args[@]}" --seeds 20 --prefix screen --name screen2 \
  --strategies hold,random,patient,oneStock,momentum,badTiming,diversified,dividend,control,neglect,analyst,events
