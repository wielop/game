/** FIN-01: the prospect forecast against what happened over the next eight weeks. */
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { prospects } from '../../src/engine/prospects';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { publicView } from '../../src/engine/view';
import { sharesOf } from '../../src/engine/shares';
import { balanceOf } from '../../src/engine/config/versions';
let s = createGame({ scenarioId: CAREER_SCENARIO, seed: 'pro-1', turns: null });
const marks = [4, 15, 40, 80, 130];
const pending: { week: number; horizon: number; list: ReturnType<typeof prospects>['list']; paid: Record<string, number> }[] = [];
const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
for (let w = 1; w <= 140; w++) {
  if (marks.includes(s.turn)) { const p = prospects(publicView(s)); pending.push({ week: s.turn, horizon: p.horizon, list: p.list, paid: {} }); }
  s = resolveTurn(s, []);
  for (const m of pending) {
    if (w - m.week + 1 > m.horizon || w < m.week) continue;
    for (const x of m.list) { const r = s.firms[x.firmId].reports.at(-1)!; m.paid[x.firmId] = (m.paid[x.firmId] ?? 0) + r.dividends / sharesOf(balanceOf(s), s.firms[x.firmId]); }
    if (w - m.week + 1 === m.horizon) {
      const real = m.list.map((x) => (s.valuationHistory.at(-1)![x.firmId].price + m.paid[x.firmId]) / x.value - 1);
      const exp = m.list.map((x) => x.expectedReturn);
      const order = [...m.list.keys()].sort((a, b) => exp[b] - exp[a]);
      const mean = (ids: number[]) => ids.reduce((a, i) => a + real[i], 0) / ids.length;
      console.log('week', m.week, 'expected median', med(exp).toFixed(3), 'real median', med(real).toFixed(3), '| top10 expected', (order.slice(0, 10).reduce((a, i) => a + exp[i], 0) / 10).toFixed(3), 'top10 real', mean(order.slice(0, 10)).toFixed(3), 'bottom10 real', mean(order.slice(-10)).toFixed(3));
    }
  }
}
