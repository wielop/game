#!/usr/bin/env bash
# FIN-07 runs: lines "<script> <name> <args...>"; the output goes to reports/fin07/<name>.json.
cd "$(dirname "$0")/../.."
mkdir -p reports/fin07
xargs -P "${JOBS:-3}" -I {} sh -c 'set -- {}; script=$1; name=$2; shift 2
  npx tsx scripts/lab/$script.ts "$@" > "reports/fin07/$name.json" 2> "reports/fin07/$name.err" && rm "reports/fin07/$name.err" || echo "FAILED $name"' < "$1"
