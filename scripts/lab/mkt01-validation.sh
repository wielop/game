#!/usr/bin/env bash
# Short MKT-01 validation on seeds "val-*": about 10 minutes on 8 cores.
set -euo pipefail
cd "$(dirname "$0")/../.."
npx tsx scripts/lab/market.ts world dom01,mkt01 52 12 >/dev/null; echo "world 52 done"
npx tsx scripts/lab/market.ts world dom01,mkt01 156 12 >/dev/null; echo "world 156 done"
npx tsx scripts/lab/market.ts dividends dom01,mkt01 52 4 >/dev/null; echo "dividends done"
S=hold,diversified,dividend,control,monopolist,analystLive,rebound,reboundControl
npx tsx scripts/lab/run.ts --scenario living-economy --configs dom01,mkt01 --turns 52 --seeds 24 --prefix val --strategies $S --name mkt01-players-52 >/dev/null; echo "players 52 done"
npx tsx scripts/lab/run.ts --scenario living-economy --configs dom01,mkt01 --turns 156 --seeds 8 --prefix val --strategies $S --name mkt01-players-156 >/dev/null; echo "players 156 done"
npx tsx scripts/lab/market.ts world dom01,mkt01 520 4 >/dev/null; echo "world 520 done"
npx tsx scripts/lab/market.ts world mkt01 1560 2 >/dev/null; echo "world 1560 done"
echo ALL DONE
