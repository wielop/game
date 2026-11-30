/** FIN-05: real agreements of one career without player orders, one of each kind. */
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { toUnits } from '../../src/engine/resources';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { SupplyContract } from '../../src/engine/types';

const [weeks = '104', seed = 'k-1'] = process.argv.slice(2);
let s = createGame({ scenarioId: CAREER_SCENARIO, seed, balanceVersion: 'fin05', turns: null });
const all = new Map<string, SupplyContract>();
const history = new Map<string, Map<number, SupplyContract['history'][number]>>();
const claims = new Map<string, { kind: string; debtor: string; amount: number; paid: number; contractId: string }>();
for (let w = 1; w <= Number(weeks); w++) {
  s = resolveTurn(s, []);
  for (const c of s.contracts!.contracts) {
    all.set(c.id, structuredClone(c));
    const h = history.get(c.id) ?? new Map();
    for (const row of c.history) h.set(row.turn, row);
    history.set(c.id, h);
  }
  for (const c of s.contracts!.claims) claims.set(c.id, { ...c });
}
const name = (id: string) => worldOf(balanceOf(s)).firm(id).name;
const usd = (c: number) => `${Math.round(c / 100)} $`;
const kinds: [string, (c: SupplyContract) => boolean][] = [
  ['stała cena', (c) => c.pricing.type === 'fixed' && c.weeks >= 13 && c.status === 'completed'],
  ['przedpłata', (c) => c.prepaid > 0],
  ['rezerwacja', (c) => c.reserved],
  ['inwestycyjny', (c) => c.weeks === 4 && c.status === 'completed'],
  ['z brakami', (c) => c.sellerShort > c.delivered * 0.02],
  ['grupa', (c) => !c.penalty && c.delivered > 0],
];
const used = new Set<string>();
for (const [label, test] of kinds) {
  const c = [...all.values()].filter((x) => test(x) && !used.has(x.id) && x.closed !== undefined).sort((a, b) => b.billed - a.billed)[0];
  if (!c) { console.log(label, '— brak w tej próbie'); continue; }
  used.add(c.id);
  const rows = [...history.get(c.id)!.values()];
  const saved = rows.reduce((a, h) => a + (h.market * h.delivered) / 1_000_000 - h.amount, 0);
  const mine = [...claims.values()].filter((x) => x.contractId === c.id);
  console.log(
    `${label} | ${c.id} ${name(c.seller)} -> ${name(c.buyer)} ${c.product} ${toUnits(c.weekly).toFixed(2)}/tyg x ${c.weeks} | ` +
      `${c.pricing.type === 'fixed' ? `stała ${usd(c.pricing.price)}` : `indeks ${(c.pricing.multiplier * 100).toFixed(1)}%`} | przedpłata ${usd(c.prepaid)} | ` +
      `dostarczono ${toUnits(c.delivered).toFixed(1)} z ${toUnits(c.weekly * c.weeks).toFixed(1)}, wartość ${usd(c.billed)}, wobec rynku odbiorca ${usd(saved)} | ` +
      `braki dostawcy ${toUnits(c.sellerShort).toFixed(2)}, odbiorcy ${toUnits(c.buyerShort).toFixed(2)} | ` +
      `${mine.map((x) => `${x.kind} ${usd(x.amount)} (zapł. ${usd(x.paid)})`).slice(0, 3).join(', ') || 'bez roszczeń'} | tyg. ${c.start}-${c.closed}: ${c.note}`,
  );
}
