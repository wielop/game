#!/usr/bin/env bash
# DOM-01 validation on seeds that were not used for tuning ("val-*").
# Writes reports/lab/dom01-*.md. About an hour on 8 cores.
set -euo pipefail
cd "$(dirname "$0")/../.."
VARIANTS='bal01;calm={"preset":"calm"};dom01;turbulent={"preset":"turbulent"};nolevy={"levy":false}'
world() { npx tsx scripts/lab/domino.ts --configs "$1" --weeks "$2" --seeds "$3" --prefix val --name "dom01-world-$2" >/dev/null; echo "world $2 done"; }
world 'bal01;dom01' 12 100
world 'bal01;dom01' 52 48
world "$VARIANTS" 156 24
npx tsx scripts/lab/maintenance.ts dom01 156 8 val >/dev/null; echo "maintenance done"
LIVE='hold,random,patient,diversified,yield,dividend,oneStock,control,monopolist,neglect,analystLive,analystBlind,signals,rebound,reboundControl'
players() { npx tsx scripts/lab/run.ts --scenario living-economy --configs dom01 --turns "$1" --seeds "$2" --prefix val --strategies "$LIVE" --name "dom01-players-$1" >/dev/null; echo "players $1 done"; }
players 12 80
players 52 40
players 156 16
npx tsx scripts/lab/run.ts --configs bal01 --turns 52 --seeds 40 --prefix val --strategies hold,random,patient,diversified,yield,dividend,oneStock,control,monopolist,neglect,analyst,events --name dom01-baseline-52 >/dev/null; echo "baseline done"
world 'bal01;dom01;nolevy={"levy":false}' 520 12
world 'dom01;nolevy={"levy":false}' 1560 6
echo ALL DONE
