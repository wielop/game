#!/usr/bin/env bash
# First screening: valuation multiple x maintenance cost. AI sensitivity follows the yield.
set -euo pipefail
cd "$(dirname "$0")/../.."
args=(--configs 0.1.0)
for m in 16 24 32 40 50 64 80; do
  for u in 0 1 1.5; do
    [ "$m" = 16 ] && [ "$u" = 0 ] && continue
    scale=$(node -e "console.log((0.2*16/$m).toFixed(3))")
    horizon=$([ "$m" = 16 ] && echo 0 || echo 4)
    args+=(--config "m${m}u${u}={\"multiple\":$m,\"upkeep\":$u,\"floor\":\"replacement\",\"aiScale\":$scale,\"aiHorizon\":$horizon}")
  done
done
npm run -s sim:balance -- "${args[@]}" --seeds 20 --prefix screen --name screen1 \
  --strategies hold,random,patient,oneStock,momentum,badTiming,diversified,dividend,control,neglect,analyst,events
