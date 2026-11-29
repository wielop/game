/**
 * Simple investor automata, to see whether buying and running companies can beat
 * spreading money around. They follow fixed rules and are no measure of a good
 * player.
 *
 *   npx tsx scripts/lab/takeover.ts [weeks] [seeds] [balance] [letters, e.g. AB]
 */
import { fundBlockPrice } from '../../src/engine/capital/fund';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf, getBalance, worldFor } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { fundAsk } from '../../src/engine/capital/tender';
import { controlNeeded, sharesOf } from '../../src/engine/shares';
import { activeVentures, planVenture, ventureId } from '../../src/engine/ventures';
import { openProject, quoteProject } from '../../src/engine/corp/projects';
import { estimateProject } from '../../src/engine/corp/board';
import { holding } from '../../src/engine/exchange';
import { checkOrders } from '../../src/engine/orders';
import { ranking, scoreOf } from '../../src/engine/scoring';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState, Order, ProjectType } from '../../src/engine/types';
import { publicView } from '../../src/engine/view';

const [weeks = '78', seeds = '2', version = 'world02', letters = 'ABDEF'] = process.argv.slice(2);
const balance = getBalance(version);
let world = worldFor(version);

interface Strategy {
  name: string;
  /** Which companies to take over, best first; absent = never. */
  targets?: (s: GameState) => string[];
  /** Cash kept when taking over, share of cash. */
  keep?: number;
  /** Takes control with bids to all shareholders instead of a block from the fund. */
  tender?: boolean;
  /** Founds companies on its own when the money allows. */
  found?: boolean;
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

const STRATEGIES: Strategy[] = [
  { name: 'A pasywny portfel', spread: () => true },
  // Run on `corp02` this is the take-over of 0.1.7; on `world02` the board keeps working.
  { name: 'B przejęcia pakietem od funduszu', targets: byYield, keep: 0.25 },
  { name: 'D przejęcia wezwaniami', tender: true, targets: byYield, keep: 0.2 },
  { name: 'E zakładanie spółek', found: true },
  { name: 'F wezwania i zakładanie', tender: true, targets: byYield, keep: 0.45, found: true },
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
  if (balance.ventures && strategy.found && s.turn > 1) {
    for (const v of activeVentures(s)) {
      if (v.founder === 'player' && v.project?.delay === 'budget') add({ type: 'venture', firmId: v.id, action: 'fund', shares: 10 });
    }
    if (!activeVentures(s).some((v) => v.founder === 'player')) {
      const best = world.sectorIds
        .flatMap((sector) => (['large', 'medium', 'small'] as const).map((size) => ({ sector, size, q: planVenture(balance, s, sector, size, 'modern') })))
        .filter((o) => o.q.capital <= s.accounts.player * 0.85 && o.q.weeklyEarnings > o.q.building / 70 && o.q.utilisation > 0.85)
        .sort((a, b) => b.q.weeklyEarnings / b.q.capital - a.q.weeklyEarnings / a.q.capital || b.q.capital - a.q.capital)[0];
      if (best) {
        const name = `Gracz ${s.turn} ${best.sector}`;
        add({ type: 'found', name, sector: best.sector, size: best.size, plan: 'modern', shares: 100, minShares: 100, mandate: 'growth', firmId: ventureId(s.turn, 'player', best.sector, name, best.size, 'modern') });
      }
    }
  }
  if (strategy.tender && balance.ventures && strategy.targets) {
    const open = (s.tenders ?? []).some((t) => t.status === 'open' && t.bidder === 'player');
    if (!open) {
      const target = strategy.targets(s).find((f) => {
        const need = controlNeeded(balance, s.firms[f]) - holding(s, f, 'player');
        return s.firms[f].controller !== 'player' && need > 0 && (need + 5) * value(s)[f].price * 1.18 <= s.accounts.player * (1 - strategy.keep!);
      });
      if (target) {
        const need = controlNeeded(balance, s.firms[target]) - holding(s, target, 'player');
        const free = sharesOf(balance, s.firms[target]) - holding(s, target, 'player');
        add({ type: 'tender', firmId: target, price: Math.round(value(s)[target].price * 1.18), minShares: need, shares: Math.min(free, need + 5), requireControl: true });
      }
    }
  } else if (strategy.targets) {
    const target = strategy.targets(s)
      .filter((f) => s.firms[f].controller !== 'player')
      .find((f) => {
        const need = controlNeeded(balance, s.firms[f]) - holding(s, f, 'player');
        return need > 0 && (s.shares[f].marketFund ?? 0) >= need && need * (balance.ventures ? fundAsk(balance, s, f, need, 'player') : fundBlockPrice(value(s)[f].price, need)) <= cash * (1 - strategy.keep!);
      });
    if (target) {
      const need = controlNeeded(balance, s.firms[target]) - holding(s, target, 'player');
      add({ type: 'offer', firmId: target, side: 'buy', counterparty: 'marketFund', shares: need, price: balance.ventures ? fundAsk(balance, s, target, need, 'player') : fundBlockPrice(value(s)[target].price, need) });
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

console.log('| Strategia | Świat | Majątek | Miejsce z 16 | Mediana rywali | Spółki | Dywidendy łącznie | Śr. udział w rynku | Kontrola od tyg. | Założone |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (let seed = 1; seed <= Number(seeds); seed++) {
  for (const strategy of STRATEGIES.filter((x) => letters.includes(x.name[0]))) {
    let s = createGame({ scenarioId: CAREER_SCENARIO, seed: `own-${seed}`, balanceVersion: version, turns: null });
    let first = 0;
    for (let week = 1; week <= Number(weeks); week++) {
      world = worldOf(balanceOf(s));
      s = resolveTurn(s, orders(strategy, s));
      if (!first && Object.values(s.firms).some((f) => f.controller === 'player')) first = week;
    }
    world = worldOf(balanceOf(s));
    const table = ranking(s.wealthHistory.at(-1)!, [...world.investorIds]);
    const me = table.find((r) => r.investorId === 'player')!;
    const k = (c: number) => `${Math.round(c / 100_000)} tys. $`;
    const mine = world.firmIds.filter((f) => s.firms[f].controller === 'player');
    const share = mine.reduce((a, f) => a + (s.firms[f].reports.at(-1)!.share ?? 0), 0) / Math.max(1, mine.length);
    console.log(`| ${strategy.name} | ${seed} | ${k(scoreOf(me))} | ${me.place} | ${k(scoreOf(table[8]))} | ${mine.length} | ${k(Object.values(s.totals.player.positions).reduce((a, p) => a + p!.dividends, 0))} | ${mine.length ? Math.round(share * 100) + '%' : '—'} | ${first || '—'} | ${(s.companies ?? []).filter((c) => s.ventures?.some((v) => v.id === c.id && v.founder === 'player')).length} |`);
  }
}
