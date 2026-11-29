/** Paired diagnosis: the same owner, with and without maintenance. `neglect.ts <config> [weeks]` */
import { investorAttribution } from '../../src/engine/analysis';
import { runScenario } from '../../src/engine/turn';
import { getBalance } from '../../src/engine/config/versions';
import { playerOrders } from '../strategies';
import { register } from './configs';

const version = register(process.argv[2]);
const turns = Number(process.argv[3] ?? 52);
const k = (c: number) => (c / 100_000).toFixed(0);
for (const strategy of ['control', 'neglect']) {
  const g = runScenario({ scenarioId: 'energy-crisis', seed: 'long-0', balanceVersion: version, turns }, playerOrders(strategy));
  const b = getBalance(version);
  console.log(`\n== ${strategy}  wynik ${((g.wealthHistory.at(-1)!.values.player.realizable / b.accounts.investor - 1) * 100).toFixed(0)}%`);
  const a = investorAttribution(g, 'player');
  console.log(Object.entries(a).map(([n, v]) => `${n} ${k(v as number)}`).join(' | '));
  for (const week of [2, 6, 12, 20, 30, 40, 52]) {
    const line = ['terra', 'titan'].map((id) => {
      const r = g.firms[id].reports[week - 1];
      const v = g.valuationHistory[week]?.[id];
      if (!r || !v) return '';
      return `${id}: stan ${(r.condition / 10_000).toFixed(0)}% prod ${(r.output / 1e6).toFixed(1)} ebitda ${k(r.ebitda)} dyw ${k(r.dividends)} got ${k(r.cash)} | EV ${k(v.enterpriseValue)} zaległa naprawa ${k(v.backlog)} wartość ${k(v.equity)}`;
    });
    console.log(`t${week} cena rudy ${k(g.priceHistory[week]?.ore ?? 0)}\n  ${line.join('\n  ')}`);
  }
}
