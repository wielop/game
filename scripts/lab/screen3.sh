#!/usr/bin/env bash
# Third screening: sector upkeep, with and without make-to-stock.
set -euo pipefail
cd "$(dirname "$0")/../.."
cfg() { # name multiple upkeep extra-json
  local scale; scale=$(node -e "console.log((0.2*16/$2).toFixed(3))")
  echo "$1={\"multiple\":$2,\"upkeep\":$3,\"sectors\":true,\"floor\":\"replacement\",\"aiScale\":$scale,\"aiHorizon\":4$4}"
}
args=()
for m in 40 50 64; do
  args+=(--config "$(cfg s${m} $m 1 '')")
  args+=(--config "$(cfg s${m}z3 $m 1 ',"stock":{"buffer":0.03,"holdingRate":0.01}')")
  args+=(--config "$(cfg s${m}z8 $m 1 ',"stock":{"buffer":0.08,"holdingRate":0.01}')")
  args+=(--config "$(cfg s${m}z8n $m 1 ',"noise":0.1,"stock":{"buffer":0.08,"holdingRate":0.01}')")
done
args+=(--config "$(cfg s50x 50 1.25 '')" --config "$(cfg s50e0 50 1 ',"elasticity":0')" --config "$(cfg s50n 50 1 ',"noise":0.1')")
npm run -s sim:balance -- "${args[@]}" --seeds 20 --prefix screen --name screen3 \
  --strategies hold,random,patient,oneStock,momentum,badTiming,diversified,dividend,control,neglect,analyst,events
