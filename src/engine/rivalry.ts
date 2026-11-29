/** CORP-02: market positions read from a settled week, and news about them. */
import type { Balance } from './config/balance';
import { firmConfig, SECTOR_GENITIVE, SECTOR_NAMES, worldOf } from './config/world';
import type { Solution } from './production';
import type { Cents, FirmId, FirmState, GameState, NewsItem, SectorId } from './types';

/** A company's price, demand and shares of its domestic market (imports included). */
export function marketPosition(solution: Solution, firm: FirmState, sector: SectorId, revenue: Cents, offer: Cents) {
  let qty = 0;
  let value = 0;
  for (const f of solution.flows) {
    if (f.sector !== sector) continue;
    qty += f.qty;
    value += f.amount;
  }
  const plan = solution.firms[firm.id];
  // A preferred supplier that left part of the order to others.
  const letDown = (Object.entries(firm.policy.suppliers ?? {}) as [SectorId, FirmId][])
    .filter(([input, supplier]) => {
      const asked = plan.orders[input] ?? 0;
      if (asked <= 0) return false;
      const got = solution.flows
        .filter((f) => f.buyer === firm.id && f.seller === supplier && f.sector === input && !f.order)
        .reduce((a, f) => a + f.qty, 0);
      return got < asked * 0.4;
    })
    .map(([input]) => input);
  return {
    offer,
    requested: plan.requested ?? 0,
    share: qty > 0 ? Math.round((plan.sold / qty) * 10_000) / 10_000 : 0,
    valueShare: value > 0 ? Math.round((revenue / value) * 10_000) / 10_000 : 0,
    ...(letDown.length ? { letDown } : {}),
  };
}

/** Where a company bought each input this week, as shares: the habit of next week. */
export function sourcesOf(solution: Solution, buyer: FirmId): FirmState['sources'] {
  const totals: Partial<Record<SectorId, Record<string, number>>> = {};
  for (const f of solution.flows) {
    if (f.buyer !== buyer || f.order || f.seller === 'external') continue;
    const entry = (totals[f.sector] ??= {});
    entry[f.seller] = (entry[f.seller] ?? 0) + f.qty;
  }
  for (const entry of Object.values(totals)) {
    const sum = Object.values(entry!).reduce((a, b) => a + b, 0);
    for (const id of Object.keys(entry!)) entry![id] = Math.round((entry![id] / sum) * 1000) / 1000;
  }
  return totals;
}

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;
const percent = (v: number) => `${(v * 100).toFixed(1).replace('.', ',')}%`;

/**
 * What happened to the player's companies, from two settled weeks. Only observed
 * results; one item per company and topic, and sharp price cuts of competitors.
 */
export function competitionNews(balance: Balance, turn: number, state: GameState): NewsItem[] {
  const world = worldOf(balance);
  const out: NewsItem[] = [];
  const add = (key: string, firmId: FirmId, title: string, body: string, warning = false) => {
    if (state.news.some((n) => n.causeId === key && turn + 1 - n.turn < 4)) return;
    out.push({
      id: `market-${turn}-${key}`, turn: turn + 1, kind: warning ? 'warning' : 'fact', category: 'company',
      title, body, firmIds: [firmId], causeId: key, importance: 2,
    });
  };
  for (const id of world.firmIds) {
    const firm = state.firms[id];
    if (firm.controller !== 'player') continue;
    const [before, now] = [firm.reports.at(-5), firm.reports.at(-1)];
    const name = firmConfig(id).name;
    const sector = world.firm(id).sector;
    if (now?.letDown?.length) {
      add(`supplier-${id}`, id, `${name}: preferowany dostawca zawiódł`,
        `Większość zamówienia (${now.letDown.map((s) => SECTOR_NAMES[s].toLowerCase()).join(', ')}) kupiono u innych albo wcale.`, true);
    }
    // Rivals that cut their price sharply this week.
    for (const rival of world.firms.filter((f) => f.sector === sector && f.id !== id)) {
      const reports = state.firms[rival.id].reports;
      const [a, b] = [reports.at(-2)?.offer, reports.at(-1)?.offer];
      if (a && b && b < a * 0.96) {
        add(`cut-${rival.id}`, id, `${rival.name} obniża cenę`, `Z ${money(a)} na ${money(b)}. Konkuruje z ${name} na rynku ${SECTOR_GENITIVE[sector]}.`, true);
      }
    }
    if (!before?.share || now?.share === undefined) continue;
    const change = now.share - before.share;
    const cheaper = now.offer! < before.offer! * 0.98;
    if (change > 0.03) {
      add(`share-${id}`, id, `${name} zdobywa klientów`,
        `Udział w rynku ${percent(before.share)} → ${percent(now.share)} w 4 tygodnie${cheaper ? `, przy cenie niższej o ${percent(1 - now.offer! / before.offer!)}` : ''}. ${cheaper && now.ebitda < before.ebitda ? `Zysk operacyjny jednak spadł: ${money(before.ebitda)} → ${money(now.ebitda)}.` : `Zysk operacyjny: ${money(now.ebitda)}.`}`,
        cheaper && now.ebitda < before.ebitda);
    } else if (change < -0.03) {
      add(`share-${id}`, id, `${name} traci klientów`,
        `Udział w rynku ${percent(before.share)} → ${percent(now.share)} w 4 tygodnie; cena spółki ${money(now.offer!)}, kurs referencyjny ${money(state.prices[sector])}.`, true);
    }
    if (now.ebitda < 0 && before.ebitda >= 0) {
      add(`loss-${id}`, id, `${name}: sprzedaż nie pokrywa kosztów`, `Wynik operacyjny tygodnia ${money(now.ebitda)}.`, true);
    }
  }
  return out;
}
