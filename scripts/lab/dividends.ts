/**
 * Dividend study (playtest 001): does paying everything out dominate, and what
 * does it cost the companies?
 *
 *   npx tsx scripts/lab/dividends.ts <config> [seeds]
 */
import { CLASSIC, deriveBalance, type Balance } from '../../src/engine/config/balance';
import { getBalance, registerBalance } from '../../src/engine/config/versions';
import { FIRMS } from '../../src/engine/config/world';
import { sellProceeds } from '../../src/engine/exchange';
import { checkOrders } from '../../src/engine/orders';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { DividendPolicy, GameState, Order } from '../../src/engine/types';
import { publicView } from '../../src/engine/view';
import { register } from './configs';
import { mean, quantile } from './metrics';

const version = register(process.argv[2] ?? '0.1.0');
const seeds = Number(process.argv[3] ?? 50);
const base = getBalance(version);
const targets = ['terra', 'titan'];
const k = (c: number) => (c / 100_000).toFixed(1);

/** Buys both majorities (at most 26 shares a week each), then holds one dividend policy. */
function owner(state: GameState, dividend: DividendPolicy): Order[] {
  const view = publicView(state);
  const orders: Order[] = [];
  for (const id of targets) {
    const firm = view.firms[id];
    const owned = view.shares[id].player ?? 0;
    let wanted: Order | undefined;
    if (firm.controller !== 'player') {
      for (let n = Math.min(26, 51 - owned, view.shares[id].marketFund ?? 0); n > 0 && !wanted; n--) {
        const order: Order = { type: 'buy', firmId: id, shares: n };
        if (checkOrders(view, 'player', [...orders, order]).ok) wanted = order;
      }
    } else if (firm.policy.dividend !== dividend) {
      wanted = { type: 'policy', firmId: id, dividend, outputLimitPct: 100, maintenance: 'standard' };
    }
    if (wanted) orders.push(wanted);
  }
  return orders;
}

function play(balance: Balance, turns: number, seed: string, orders: (s: GameState) => Order[]): GameState {
  let state = createGame({ scenarioId: 'energy-crisis', seed, balanceVersion: balance.version, turns });
  while (state.status === 'playing') state = resolveTurn(state, orders(state));
  return state;
}

const firmStats = (g: GameState, ids: string[]) => {
  const reports = ids.flatMap((id) => g.firms[id].reports);
  return {
    arrearsWeeks: reports.filter((r) => r.arrears > 0).length,
    cashLimitedWeeks: reports.filter((r) => r.limiting === 'cash').length,
    deferred: reports.filter((r) => r.condition < 1_000_000).length,
  };
};

console.log(`\n## ${base.label} (${seeds} seedów)\n`);

console.log('### Właściciel Terry i Titana: trzy polityki dywidend, te same zakupy i seedy\n');
console.log('| horyzont | polityka | wynik gracza: mediana zwrotu | dywidendy gracza (tys.) | gotówka obu spółek na końcu (tys.) | produkcja (jedn.) | tyg. z zaległościami | tyg. ograniczone gotówką | najgorszy stan tech. |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const turns of [12, 52]) {
  for (const dividend of ['retain', 'standard', 'maximize'] as const) {
    const games = Array.from({ length: seeds }, (_, i) => play(base, turns, `div-${i}`, (s) => owner(s, dividend)));
    const returns = games.map((g) => g.wealthHistory.at(-1)!.values.player.realizable / base.accounts.investor - 1);
    const paid = games.map((g) => g.ledger.filter((t) => t.reason === 'dividend' && t.to === 'player').reduce((a, t) => a + t.amount, 0));
    const stats = games.map((g) => firmStats(g, targets));
    console.log(
      `| ${turns} | ${dividend} | ${(quantile(returns, 0.5) * 100).toFixed(1)}% | ${k(mean(paid))} | ${k(mean(games.map((g) => targets.reduce((a, id) => a + g.accounts[id], 0))))} | ${(mean(games.map((g) => targets.reduce((a, id) => a + g.firms[id].reports.reduce((x, r) => x + r.output, 0), 0))) / 1e6).toFixed(1)} | ${mean(stats.map((s) => s.arrearsWeeks)).toFixed(2)} | ${mean(stats.map((s) => s.cashLimitedWeeks)).toFixed(2)} | ${(Math.min(...games.flatMap((g) => targets.map((id) => g.firms[id].condition))) / 10_000).toFixed(1)}% |`,
    );
  }
}

console.log('\n### Wszystkie spółki wypłacają całą nadwyżkę: ile rezerwy potrzeba?\n');
console.log('| horyzont | rezerwa (tygodnie kosztów) | spółko-tyg. z zaległościami | spółko-tyg. ograniczone gotówką | EBITDA łącznie vs rezerwa 2 | średni stan tech. na końcu | gry z zaległościami |');
console.log('|---|---|---|---|---|---|---|');
for (const turns of [12, 52]) {
  let reference = 0;
  for (const reserveWeeks of [2, 1, 0.5, 0]) {
    const variant = deriveBalance(base, `${version}+reserve${reserveWeeks}`, 'x', {
      dividends: { reserveWeeks, payout: { retain: 0, standard: 1, maximize: 1 } },
    });
    registerBalance(variant);
    const games = Array.from({ length: seeds }, (_, i) => play(variant, turns, `div-${i}`, () => []));
    const stats = games.map((g) => firmStats(g, FIRMS.map((f) => f.id)));
    const ebitda = mean(games.map((g) => FIRMS.reduce((a, f) => a + g.firms[f.id].reports.reduce((x, r) => x + r.ebitda, 0), 0)));
    reference ||= ebitda;
    console.log(
      `| ${turns} | ${reserveWeeks} | ${mean(stats.map((s) => s.arrearsWeeks)).toFixed(1)} | ${mean(stats.map((s) => s.cashLimitedWeeks)).toFixed(1)} | ${((ebitda / reference) * 100).toFixed(1)}% | ${(mean(games.flatMap((g) => FIRMS.map((f) => g.firms[f.id].condition))) / 10_000).toFixed(1)}% | ${((games.filter((_, i) => stats[i].arrearsWeeks > 0).length / games.length) * 100).toFixed(0)}% |`,
    );
  }
}

console.log('\n### Mechanika: ile majątku realizowalnego dodaje wypłacenie 1 000 $ dywidendy\n');
console.log('| pakiet (udziałów) | udział w wypłacie | strata na wycenie sprzedaży | zysk netto posiadacza | w % otrzymanej dywidendy |');
console.log('|---|---|---|---|---|');
const price = 200_000; // 2 000 $ per share
for (const shares of [1, 5, 10, 25, 51, 75, 100]) {
  const perShare = 1_000; // the company pays 1 000 $ in total, 10 $ a share
  const received = perShare * shares;
  const lost = sellProceeds(CLASSIC.market, price, shares) - sellProceeds(CLASSIC.market, price - perShare, shares);
  console.log(`| ${shares} | ${(received / 100).toFixed(0)} $ | ${(lost / 100).toFixed(0)} $ | ${((received - lost) / 100).toFixed(0)} $ | ${(((received - lost) / received) * 100).toFixed(1)}% |`);
}
