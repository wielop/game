#!/usr/bin/env bash
# Fifth screening: can price impact and capacity decay restore a fair takeover game?
set -euo pipefail
cd "$(dirname "$0")/../.."
cfg() { # name multiple upkeep extra-json
  local scale; scale=$(node -e "console.log((0.2*16/$2).toFixed(3))")
  echo "$1={\"multiple\":$2,\"upkeep\":$3,\"sectors\":true,\"floor\":\"replacement\",\"aiScale\":$scale,\"aiHorizon\":4$4}"
}
args=(
  --config "$(cfg s50 50 1 '')"
  --config "$(cfg s50p25 50 1 ',"slippage":0.0025')"
  --config "$(cfg s50p15 50 1 ',"slippage":0.0015')"
  --config "$(cfg s50c 50 1 ',"capacityFloor":0,"capacityPenalty":3')"
  --config "$(cfg s50p25c 50 1 ',"slippage":0.0025,"capacityFloor":0,"capacityPenalty":3')"
  --config "$(cfg s64p25c 64 1.5 ',"slippage":0.0025,"capacityFloor":0,"capacityPenalty":3')"
)
npm run -s sim:balance -- "${args[@]}" --seeds 30 --prefix screen --name screen5 \
  --strategies hold,random,patient,diversified,dividend,control,neglect,monopolist,analyst,events,oneStock,momentum,badTiming
npm run -s sim:balance -- "${args[@]}" --seeds 8 --prefix screen --name screen5long --turns 52 \
  --strategies hold,random,diversified,control,neglect,monopolist
