/**
 * Information derived from what actually happened: causal chains behind
 * shortages and the weekly news. Nothing here looks into the future.
 */
import { CLASSIC, type Balance } from './config/balance';
import { FIRMS, firmConfig, PRODUCTION_ORDER, SECTOR_NAMES } from './config/world';
import { FULL_CONDITION } from './maintenance';
import type { CapacityEvent } from './config/scenarios';
import type { Solution } from './production';
import {
  SECTOR_IDS,
  type BySector,
  type Cents,
  type FirmId,
  type GameState,
  type InvestorId,
  type NewsItem,
  type Order,
  type SectorId,
  type SectorReport,
} from './types';

export const SECTOR_GENITIVE: Record<SectorId, string> = {
  energy: 'energii',
  ore: 'rudy',
  logistics: 'transportu',
  steel: 'stali',
  food: 'żywności',
  construction: 'usług budowlanych',
};

export const INVESTOR_NAMES: Record<InvestorId, string> = {
  player: 'Ty',
  kane: 'Marcus Kane',
  voss: 'Eleanor Voss',
  crowe: 'Victor Crowe',
};

/** Rounding noise below 0.001 unit is not a shortage (same in every balance). */
export function isShortage(desired: number, delivered: number): boolean {
  return desired - delivered > CLASSIC.pricing.tolerance;
}

/** Everything buyers received: domestic deliveries and imports. */
export const supplied = (flow: { delivered: number; imported?: number }): number =>
  flow.delivered + (flow.imported ?? 0);

/**
 * Traces each shortage upstream: either an event cut a producer of this sector,
 * or a producer could not get an input whose shortage has its own cause.
 */
export function explainShortages(
  solution: Solution,
  events: Pick<CapacityEvent, 'id' | 'name' | 'firmId'>[],
  firms: GameState['firms'],
  capacityByWear: Record<FirmId, boolean> = {},
  /** Events raising end demand, per sector. */
  demandCauses: Partial<Record<SectorId, { id: string; name: string }[]>> = {},
): Record<SectorId, { causes: string[]; chain: string[] }> {
  const result = {} as Record<SectorId, { causes: string[]; chain: string[] }>;
  for (const sector of PRODUCTION_ORDER) {
    const flow = solution.sectors[sector];
    const causes = new Set<string>();
    let chain: string[] = [];
    if (isShortage(flow.desired, supplied(flow))) {
      const producers = FIRMS.filter((f) => f.sector === sector);
      const direct = events.filter(
        (e) =>
          producers.some((p) => p.id === e.firmId) && solution.firms[e.firmId].limiting === 'capacity',
      );
      const limited = producers.filter(
        (p) => firms[p.id].policy.outputLimitPct < 100 && solution.firms[p.id].limiting === 'capacity',
      );
      const worn = producers.filter(
        (p) => capacityByWear[p.id] && solution.firms[p.id].limiting === 'capacity',
      );
      if (direct.length > 0) {
        direct.forEach((e) => causes.add(e.id));
        chain = [...new Set(direct.map((e) => e.name))];
      } else if (worn.length > 0) {
        worn.forEach((p) => causes.add(`wear-${p.id}`));
        chain = [`Zużyta infrastruktura: ${worn.map((p) => p.name).join(', ')}`];
      } else if (limited.length > 0) {
        limited.forEach((p) => causes.add(`policy-${p.id}`));
        chain = [`Właściciel ogranicza produkcję: ${limited.map((p) => p.name).join(', ')}`];
      } else {
        const inputs = producers
          .map((p) => solution.firms[p.id].limiting)
          .filter((l): l is SectorId => (SECTOR_IDS as readonly string[]).includes(l));
        const upstream = inputs[0] ? result[inputs[0]] : undefined;
        const orders = demandCauses[sector] ?? [];
        if (orders.length > 0 && producers.some((p) => solution.firms[p.id].limiting === 'capacity')) {
          orders.forEach((c) => causes.add(c.id));
          chain = [`Wyższy popyt: ${orders.map((c) => c.name).join(', ')}`];
        } else if (upstream) {
          upstream.causes.forEach((c) => causes.add(c));
          chain = [...upstream.chain];
        } else if (producers.some((p) => solution.firms[p.id].limiting === 'cash')) {
          chain = ['Brak gotówki u producentów'];
        } else if (producers.some((p) => solution.firms[p.id].limiting === 'margin')) {
          chain = ['Produkcja nieopłacalna przy obecnych cenach'];
        } else {
          chain = ['Brak mocy produkcyjnych'];
        }
      }
      chain.push(`niedobór ${SECTOR_GENITIVE[sector]}`);
    }
    result[sector] = { causes: [...causes], chain };
  }
  return result;
}

const percent = (value: number): string => `${Math.round(value * 100)}%`;

export function marketNews(
  turn: number,
  reports: BySector<SectorReport>,
  previousPrices: BySector<Cents>,
  /** Living economy: last week's reports; an unchanged shortage is not news again. */
  before?: BySector<SectorReport>,
): NewsItem[] {
  const news: NewsItem[] = [];
  const shortages = SECTOR_IDS.filter((s) => isShortage(reports[s].desired, supplied(reports[s])));
  const story = (week: BySector<SectorReport>) =>
    SECTOR_IDS.filter((s) => isShortage(week[s].desired, supplied(week[s])))
      .map((s) => `${s}:${week[s].chain[0]}`)
      .join('|');
  if (shortages.length > 0 && (!before || story(before) !== story(reports))) {
    const fill = shortages
      .map((s) => `${SECTOR_NAMES[s]} ${percent(supplied(reports[s]) / reports[s].desired)}`)
      .join(' · ');
    // The chain starts with the root cause; show each root once with the sectors it reached.
    const roots = new Map<string, SectorId[]>();
    for (const s of shortages) {
      const root = reports[s].chain[0] ?? 'Brak podaży';
      roots.set(root, [...(roots.get(root) ?? []), s]);
    }
    const longest = shortages.map((s) => reports[s].chain).sort((a, b) => b.length - a.length)[0];
    news.push({
      id: `shortage-${turn}`,
      turn: turn + 1,
      kind: 'fact',
      category: 'market',
      title: `Niedobory w ${shortages.length === 1 ? 'jednym sektorze' : `${shortages.length} sektorach`}`,
      body: [
        `Dostawy jako część zamówień: ${fill}.`,
        `Źródło: ${[...roots.keys()].join('; ')}.`,
        `Najdłuższy łańcuch skutków: ${longest.join(' → ')}.`,
      ].join('\n'),
      firmIds: FIRMS.filter((f) => shortages.includes(f.sector)).map((f) => f.id),
      causeId: shortages.flatMap((s) => reports[s].causes)[0],
      importance: 2,
    });
  }
  const moves = SECTOR_IDS.map((s) => ({ s, change: reports[s].nextPrice / previousPrices[s] - 1 })).filter(
    (m) => Math.abs(m.change) >= 0.03,
  );
  if (moves.length > 0) {
    news.push({
      id: `prices-${turn}`,
      turn: turn + 1,
      kind: 'fact',
      category: 'market',
      title: 'Zmiany cen towarów',
      body: moves
        .map((m) => {
          const r = reports[m.s];
          const why = isShortage(r.desired, supplied(r))
            ? m.change < 0
              ? 'niedobór maleje'
              : 'popyt przewyższa dostawy'
            : m.change < 0
              ? 'dostawy wróciły do poziomu popytu, cena schodzi do kosztowej bazy'
              : 'cena wraca do poziomu bazowego';
          return `${SECTOR_NAMES[m.s]}: ${m.change > 0 ? '+' : ''}${(m.change * 100).toFixed(1).replace('.', ',')}% — ${why}.`;
        })
        .join('\n'),
      firmIds: [],
      importance: 1,
    });
  }
  return news;
}

export function controlNews(
  turn: number,
  changes: { firmId: FirmId; from: InvestorId | null; to: InvestorId | null }[],
): NewsItem[] {
  return changes.map(({ firmId, from, to }) => {
    const name = firmConfig(firmId).name;
    const title = to
      ? to === 'player'
        ? `Przejmujesz kontrolę nad ${name}`
        : `${INVESTOR_NAMES[to]} przejmuje kontrolę nad ${name}`
      : `${name} wraca pod zarząd autonomiczny`;
    const body = to
      ? 'Pakiet większościowy daje prawo do ustalania dywidend i limitu produkcji od następnego tygodnia.'
      : `Poprzedni właściciel (${from ? INVESTOR_NAMES[from] : '—'}) nie ma już większości udziałów.`;
    return {
      id: `control-${turn}-${firmId}`,
      turn: turn + 1,
      kind: 'fact',
      category: 'ownership',
      title,
      body,
      firmIds: [firmId],
      importance: 3,
    };
  });
}

export function policyNews(
  balance: Balance,
  turn: number,
  decisions: { investorId: InvestorId; order: Order }[],
): NewsItem[] {
  const dividends = { retain: 'brak dywidend', standard: 'standardowe dywidendy', maximize: 'maksymalne dywidendy' };
  const upkeep = { none: 'bez konserwacji', reduced: 'konserwacja ograniczona', standard: 'konserwacja standardowa', intensive: 'konserwacja wzmożona' };
  return decisions.flatMap(({ investorId, order }) => {
    if (order.type !== 'policy') return [];
    const name = firmConfig(order.firmId).name;
    const who = investorId === 'player' ? 'Twoja decyzja' : `Decyzja: ${INVESTOR_NAMES[investorId]}`;
    return [
      {
        id: `policy-${turn}-${order.firmId}`,
        turn: turn + 1,
        kind: 'fact' as const,
        category: 'company' as const,
        title: `${name}: limit produkcji ${order.outputLimitPct}%, ${dividends[order.dividend]}${balance.maintenance.enabled ? `, ${upkeep[order.maintenance]}` : ''}`,
        body: `${who}. Polityka obowiązuje od tygodnia ${turn}.${order.outputLimitPct < 100 ? ' Mniejsza produkcja może wywołać niedobory u odbiorców.' : ''}`,
        firmIds: [order.firmId],
        causeId: `policy-${order.firmId}`,
        importance: order.outputLimitPct < 100 ? (3 as const) : (1 as const),
      },
    ];
  });
}

export function cancelledNews(turn: number, cancelled: { investorId: InvestorId; order: Order }[]): NewsItem[] {
  return cancelled.map(({ investorId, order }) => ({
    id: `cancelled-${turn}-${order.firmId}-${investorId}`,
    turn: turn + 1,
    kind: 'fact',
    category: 'ownership',
    title: `${firmConfig(order.firmId).name}: polecenie zarządu anulowane`,
    body: `${investorId === 'player' ? 'Twoje polecenie' : `Polecenie: ${INVESTOR_NAMES[investorId]}`} nie zostało wykonane — po rozliczeniu transakcji tygodnia ${turn} autor nie miał już pakietu kontrolnego.`,
    firmIds: [order.firmId],
    importance: investorId === 'player' ? 3 : 2,
  }));
}

/** Published once, when a firm's condition first starts to cost it capacity. */
export function wearNews(
  balance: Balance,
  turn: number,
  changes: { firmId: FirmId; before: number; after: number }[],
): NewsItem[] {
  const threshold = balance.maintenance.fullPerformance * FULL_CONDITION;
  return changes
    .filter((c) => balance.maintenance.enabled && c.before >= threshold && c.after < threshold)
    .map((c) => ({
      id: `wear-${turn}-${c.firmId}`,
      turn: turn + 1,
      kind: 'warning' as const,
      category: 'company' as const,
      title: `${firmConfig(c.firmId).name}: zużyta infrastruktura ogranicza moce`,
      body: `Stan techniczny spadł poniżej ${Math.round(balance.maintenance.fullPerformance * 100)}%. Bez konserwacji moce będą dalej maleć.`,
      firmIds: [c.firmId],
      causeId: `wear-${c.firmId}`,
      importance: 2 as const,
    }));
}

export function arrearsNews(
  turn: number,
  firms: GameState['firms'],
  /** Firms already reported; they are not repeated. */
  known: ReadonlySet<FirmId> = new Set(),
): NewsItem[] {
  return Object.values(firms)
    .filter((f) => f.arrears > 0 && !known.has(f.id))
    .map((f) => ({
      id: `arrears-${turn}-${f.id}`,
      turn: turn + 1,
      kind: 'warning',
      category: 'company',
      title: `${firmConfig(f.id).name} zalega z płatnościami`,
      body: 'Spółka straciła płynność: nie opłaciła w pełni bieżących kosztów. Dywidendy są wstrzymane do spłaty zaległości.',
      firmIds: [f.id],
      importance: 2,
    }));
}
