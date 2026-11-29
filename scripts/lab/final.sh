#!/usr/bin/env bash
# Final measurements of the published balance (docs/BALANCE_01.md).
set -euo pipefail
cd "$(dirname "$0")/../.."
npm run -s sim:balance -- --configs 0.1.0,bal01 --seeds 100 --prefix val --name validation12 > /dev/null
echo "walidacja gotowa"
npx tsx scripts/lab/longrun.ts bal01 1560 hold 1
npx tsx scripts/lab/longrun.ts bal01 520 diversified 1
npx tsx scripts/lab/dividends.ts bal01 30
