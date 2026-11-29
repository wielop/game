/**
 * Simple investor automata, to see whether buying and running companies can beat
 * spreading money around. They follow fixed rules and are no measure of a good
 * player.
 *
 *   npx tsx scripts/lab/takeover.ts [weeks] [seeds] [balance] [letters, e.g. AB]
 */
import { fundBlockPrice } from '../../src/engine/capital/fund';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { getBalance, registerBalance, worldFor } from '../../src/engine/config/versions';
import { deriveBalance } from '../../src/engine/config/balance';
import { CORP02 } from '../../src/engine/config/corp02';
import { openProject, quoteProject } from '../../src/engine/corp/projects';
import { estimateProject } from '../../src/engine/corp/board';
import { holding } from '../../src/engine/exchange';
import { checkOrders } from '../../src/engine/orders';
import { ranking, scoreOf } from '../../src/engine/scoring';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState, Order, ProjectType } from '../../src/engine/types';
import { publicView } from '../../src/engine/view';

const [weeks = '78', seeds = '2', version = 'corp02', letters = 'ABCDEFG'] = process.argv.slice(2);
if (version === 'credit80') {
  registerBalance(deriveBalance(CORP02, 'credit80', 'credit80', { corp: { ...CORP02.corp!, valuation: { ...CORP02.corp!.valuation, credit: 0.8 } } }));
}
const balance = getBalance(version);
const world = worldFor(version);

interface Strategy {
  name: string;
  /** Which companies to take over, best first; absent = never. */
  targets?: (s: GameState) => string[];
  /** Cash kept when taking over, share of cash. */
  keep?: number;
  /** Standing orders for controlled companies. */
  policy?: (s: GameState, firm: string) => Partial<GameState['firms'][string]['policy']>;
  projects?: ProjectType[];
  /** Shares spread over the best companies with this share of cash per week. */
  spread?: (s: GameState) => boolean;
  /** Sells half of weak holdings when true. */
  sell?: (s: GameState) => boolean;
}

const value = (s: GameState) => s.valuationHistory.at(-1)!;
const yieldOf = (s: GameState, id: string) => value(s)[id].normalizedEbitda / Math.max(1, value(s)[id].equity);
const byYield = (s: GameState) => [...world.firmIds].sort((a, b) => yieldOf(s, b) - yieldOf(s, a));

/** Raw materials to finished goods: what a vertically integrating owner collects. */
const CHAIN = ['ore', 'steel', 'automotive', 'electronics', 'construction'];
const heldShare = (s: GameState, sector: string) => {
  const firms = world.firms.filter((f) => f.sector === sector);
  return firms.filter((f) => s.firms[f.id].controller === 'player').reduce((a, f) => a + f.capacity, 0) / firms.reduce((a, f) => a + f.capacity, 0);
};

const STRATEGIES: Strategy[] = [
  { name: 'A pasywny portfel', spread: () => true },
  { name: 'B przejęcia + maks. dywidendy', targets: byYield, keep: 0.25, policy: () => ({ dividend: 'maximize' }) },
  { name: 'C przejęcia + modernizacja + rynek', targets: byYield, keep: 0.25, projects: ['automation', 'efficiency', 'expansion-s', 'overhaul'], policy: () => ({ pricing: 'share' }) },
  {
    name: 'D wojna cenowa',
    targets: byYield,
    keep: 0.25,
    policy: (s, f) => ({ pricing: 'manual', price: Math.round(s.prices[world.firm(f).sector] * 0.86) }),
  },
  {
    name: 'E integracja pionowa',
    targets: (s) => byYield(s).filter((id) => CHAIN.includes(world.firm(id).sector)),
    keep: 0.25,
    projects: ['automation', 'efficiency'],
    policy: (s, f) => {
      const suppliers: Record<string, string> = {};
      for (const input of Object.keys(balance.sectors[world.firm(f).sector].recipe)) {
        const own = world.firms.find((x) => x.sector === input && s.firms[x.id].controller === 'player');
        if (own) suppliers[input] = own.id;
      }
      return { sourcing: Object.keys(suppliers).length ? 'preferred' : 'balanced', suppliers };
    },
  },
  {
    name: 'F monopol w żywności',
    targets: (s) => world.firmIds.filter((id) => world.firm(id).sector === 'food').sort((a, b) => value(s)[a].equity - value(s)[b].equity),
    keep: 0.1,
    spread: (s) => s.turn % 2 === 0,
    projects: ['automation', 'efficiency'],
    policy: (s) => ({ pricing: heldShare(s, 'food') >= 0.5 ? 'margin' : 'share', dividend: 'maximize' }),
  },
  { name: 'G przejęcia defensywne', targets: byYield, keep: 0.4, policy: () => ({ dividend: 'standard', pricing: 'margin', sourcing: 'reliable', stockWeeks: 1 }) },
];

function orders(strategy: Strategy, s: GameState): Order[] {
  const out: Order[] = [];
  const add = (order: Order) => {
    if (checkOrders(s, 'player', [...out, order]).ok) out.push(order);
  };
  const cash = s.accounts.player;
  const mine = world.firmIds.filter((f) => s.firms[f].controller === 'player');
  for (const f of mine) {
    const policy = s.firms[f].policy;
    if (strategy.policy) {
      const patch = strategy.policy(s, f);
      // Prices and suppliers exist only where companies compete.
      if (!balance.competition) {
        delete patch.pricing;
        delete patch.price;
        delete patch.sourcing;
        delete patch.suppliers;
      }
      add({ type: 'policy', firmId: f, ...policy, ...patch });
    }
    const project = openProject(s.firms[f]);
    if (project?.delay === 'budget') add({ type: 'project-control', firmId: f, projectId: project.id, action: 'raise' });
    if (!project && strategy.projects) {
      // Only what the quick estimate says pays back within 70 weeks.
      const view = publicView(s);
      const best = strategy.projects
        .flatMap((type) => {
          const e = 'reason' in quoteProject(balance, s.firms[f], type) ? undefined : estimateProject(balance, view, f, type);
          return e && !('reason' in e) && e.payback && e.payback <= 70 ? [e] : [];
        })
        .sort((a, b) => a.payback! - b.payback!)[0];
      if (best) add({ type: 'project', firmId: f, project: best.type });
    }
  }
  if (strategy.targets) {
    const target = strategy.targets(s)
      .filter((f) => s.firms[f].controller !== 'player')
      .find((f) => {
        const need = 51 - holding(s, f, 'player');
        return need > 0 && (s.shares[f].marketFund ?? 0) >= need && need * fundBlockPrice(value(s)[f].price, need) <= cash * (1 - strategy.keep!);
      });
    if (target) {
      const need = 51 - holding(s, target, 'player');
      add({ type: 'offer', firmId: target, side: 'buy', counterparty: 'marketFund', shares: need, price: fundBlockPrice(value(s)[target].price, need) });
    }
  }
  if (strategy.sell?.(s)) {
    for (const f of world.firmIds.filter((id) => holding(s, id, 'player') > 0)) {
      add({ type: 'sell', firmId: f, shares: Math.ceil(holding(s, f, 'player') / 4), limit: Math.round(value(s)[f].price * 0.99) });
    }
  } else if (strategy.spread?.(s)) {
    for (const f of byYield(s).slice(0, 16)) {
      const limit = Math.round(value(s)[f].price * 1.1);
      const shares = Math.min(8, Math.floor(s.accounts.player / 6 / limit));
      if (shares > 0) add({ type: 'buy', firmId: f, shares, limit });
    }
  }
  return out;
}

console.log('| Strategia | Świat | Majątek | Miejsce z 16 | Mediana rywali | Spółki | Dywidendy łącznie | Śr. udział w rynku |');
console.log('|---|---|---|---|---|---|---|---|');
for (let seed = 1; seed <= Number(seeds); seed++) {
  for (const strategy of STRATEGIES.filter((x) => letters.includes(x.name[0]))) {
    let s = createGame({ scenarioId: CAREER_SCENARIO, seed: `own-${seed}`, balanceVersion: version, turns: null });
    for (let week = 1; week <= Number(weeks); week++) s = resolveTurn(s, orders(strategy, s));
    const table = ranking(s.wealthHistory.at(-1)!, [...world.investorIds]);
    const me = table.find((r) => r.investorId === 'player')!;
    const k = (c: number) => `${Math.round(c / 100_000)} tys. $`;
    const mine = world.firmIds.filter((f) => s.firms[f].controller === 'player');
    const share = mine.reduce((a, f) => a + (s.firms[f].reports.at(-1)!.share ?? 0), 0) / Math.max(1, mine.length);
    console.log(`| ${strategy.name} | ${seed} | ${k(scoreOf(me))} | ${me.place} | ${k(scoreOf(table[8]))} | ${mine.length} | ${k(Object.values(s.totals.player.positions).reduce((a, p) => a + p!.dividends, 0))} | ${mine.length ? Math.round(share * 100) + '%' : '—'} |`);
  }
}
