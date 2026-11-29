/** News about investments and imports, each from something the engine actually did. */
import type { Balance } from '../config/balance';
import { firmConfig, SECTOR_NAMES, worldOf } from '../config/world';
import { isShortage } from '../intelligence';
import { toUnits } from '../resources';
import { type BySector, type FirmState, type NewsItem, type Project, type SectorReport } from '../types';
import { profile } from './profile';
import type { Step } from './projects';
import type { SupplyStep } from './supply';
import { EQUIPMENT } from '../config/investment';

const money = (c: number) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;
const number = (v: number) => v.toFixed(1).replace('.', ',');

export function projectNews(balance: Balance, turn: number, firm: FirmState, step: Step | SupplyStep): NewsItem[] {
  const { project, event, amount } = step;
  if (project.orders) return supplyNews(balance, turn, firm, step as SupplyStep);
  // Weekly instalments are part of the books, not news.
  if (event === 'paid' && project.progress !== Math.ceil(project.weeks / 2)) return [];
  const name = firmConfig(firm.id).name;
  const rule = balance.corp!.projects[project.type];
  const left = `Zapłacono ${money(project.paid)} z ${money(project.cost)}.`;
  const text: Record<string, [string, string]> = {
    started: [`${name} rozpoczyna: ${rule.name.toLowerCase()}`, `Koszt ${money(project.cost)}, planowo ${project.weeks} tyg. ${left}`],
    paid: [`${name}: projekt w połowie`, `${rule.name}. ${left}`],
    paused: [`${name}: projekt wstrzymany — brak gotówki`, `${rule.name}. ${left} Prace ruszą, gdy spółka uzbiera kolejną ratę ponad kapitał obrotowy.`],
    held: [`${name}: właściciel wstrzymuje projekt`, `${rule.name}. ${left}`],
    resumed: [`${name}: wznowienie projektu`, `${rule.name}. ${left}`],
    cancelled: [`${name}: projekt anulowany`, `${rule.name}. Wydane ${money(amount)} spisano w straty; nic nie wraca.`],
    completed: ['', ''],
    delayed: ['', ''], overrun: ['', ''], raised: ['', ''],
  };
  let [title, body] = text[event];
  if (event === 'completed') {
    title = `${name}: ukończono — ${rule.name.toLowerCase()}`;
    body = completionText(balance, firm, project);
  }
  return [
    {
      id: `project-${turn}-${firm.id}-${event}`,
      turn: turn + 1,
      kind: event === 'paused' || event === 'cancelled' ? 'warning' : 'fact',
      category: 'company',
      title,
      body,
      firmIds: [firm.id],
      causeId: project.id,
      importance: event === 'completed' || event === 'paused' ? 2 : 1,
    },
  ];
}

/** What a finished project changed. */
function completionText(balance: Balance, firm: FirmState, project: Project): string {
  const rule = balance.corp!.projects[project.type];
  const plant = profile(balance, firm);
  const share = plant.units / worldOf(balance).firms.filter((f) => f.sector === plant.sector).reduce((a, f) => a + f.capacity, 0);
  return rule.expansion !== undefined
    ? `Moce nominalne ${number(plant.units)} jedn. (z bazowych ${plant.baseUnits}), czyli ${Math.round(share * 100)}% bazowych mocy sektora. Rosną też koszty stałe (${money(plant.fixedCost)} / tydz.). Popytu to nie tworzy.`
    : project.type === 'automation'
      ? `Płaca na jednostkę spadła do ${money(plant.wage)}; mniej trafia do gospodarstw domowych.`
      : project.type === 'efficiency'
        ? 'Zużycie surowców i usług na jednostkę produkcji zostało obniżone.'
        : project.type === 'overhaul'
          ? 'Zakład wrócił do stanu 100%. Niezapłacone rachunki za awarie pozostają.'
          : `Magazyn mieści surowce na ${plant.storageWeeks} tyg. pełnej produkcji.`;
}

/** Projects with orders: starts, completions and trouble — never single payments. */
function supplyNews(balance: Balance, turn: number, firm: FirmState, step: SupplyStep): NewsItem[] {
  const { project, event } = step;
  if (event === 'paid') return [];
  const name = firmConfig(firm.id).name;
  const rule = balance.corp!.projects[project.type].name;
  const waiting = project.orders!.filter((o) => o.status === 'delayed').map((o) => supplierName(o.supplier)).join(', ');
  const cost = `Zapłacono ${money(project.paid)} z zatwierdzonych ${money(project.budget!)}.`;
  const text: Record<string, [string, string] | undefined> = {
    started: [`${name} rozpoczyna dostawy: ${rule.toLowerCase()}`, `Zamówienia: ${project.orders!.map((o) => supplierName(o.supplier)).join(', ')}. Wycena ${money(project.cost)}, plan ${project.weeks} tyg.`],
    completed: [`${name}: ukończono — ${rule.toLowerCase()}`, `${completionText(balance, firm, project)} Koszt ${money(project.paid)} wobec wyceny ${money(project.cost)}.`],
    delayed: [`${name}: inwestycja opóźniona`, `${rule}. Czeka na dostawy: ${waiting || 'dostawców'}. ${cost}`],
    overrun: [`${name}: inwestycja przekroczy budżet`, `${rule}. Przy dzisiejszych cenach brakuje ${money(step.amount)} ponad zatwierdzony budżet.`],
    raised: [`${name}: większy budżet inwestycji`, `${rule}. Zatwierdzony budżet: ${money(project.budget!)}.`],
    paused: [`${name}: projekt wstrzymany — ${project.delay === 'budget' ? 'wyczerpany budżet' : 'brak gotówki'}`, `${rule}. ${cost}`],
    held: [`${name}: właściciel wstrzymuje projekt`, `${rule}. ${cost} Dostarczone materiały zostają.`],
    resumed: [`${name}: wznowienie projektu`, `${rule}. ${cost}`],
    cancelled: [`${name}: projekt anulowany`, `${rule}. Strata ${money(step.amount)}; część składowalnych materiałów wróciła do magazynu.`],
  };
  const entry = text[event];
  if (!entry) return [];
  const warning = ['delayed', 'overrun', 'paused', 'cancelled'].includes(event);
  return [{
    id: `project-${turn}-${firm.id}-${event}`, turn: turn + 1, kind: warning ? 'warning' : 'fact', category: 'company',
    title: entry[0], body: entry[1], firmIds: [firm.id], causeId: project.id,
    importance: event === 'completed' || event === 'paused' ? 2 : 1,
  }];
}

export const supplierName = (supplier: string): string =>
  supplier === EQUIPMENT ? 'sprzęt z zagranicy' : SECTOR_NAMES[supplier].toLowerCase();

export function importNews(
  balance: Balance,
  turn: number,
  reports: BySector<SectorReport>,
  before?: BySector<SectorReport>,
): NewsItem[] {
  return Object.keys(reports).flatMap((s) => {
    const now = reports[s];
    // News when imports begin, not every week they continue.
    if (!now.imported || (before?.[s].imported ?? 0) > 0) return [];
    const covered = !isShortage(now.desired, now.delivered + now.imported);
    return [
      {
        id: `import-${turn}-${s}`,
        turn: turn + 1,
        kind: 'fact' as const,
        category: 'market' as const,
        title: `Rusza import: ${SECTOR_NAMES[s].toLowerCase()}`,
        body: `Odbiorcy sprowadzili ${number(toUnits(now.imported))} jedn. po ${money(now.importPrice!)} (krajowy kurs ${money(now.price)}). ${covered ? 'Import pokrył braki.' : 'Import nie pokrył wszystkich braków.'}`,
        firmIds: worldOf(balance).firms.filter((f) => f.sector === s).map((f) => f.id).slice(0, 4),
        importance: 2 as const,
      },
    ];
  });
}

/** A finished expansion that stands idle. Published once, four weeks after completion. */
export function idleCapacityNews(balance: Balance, turn: number, firm: FirmState): NewsItem[] {
  const done = firm.corp?.projects.find(
    (p) => p.status === 'completed' && balance.corp!.projects[p.type].expansion !== undefined && turn - p.closed! === 4,
  );
  if (!done) return [];
  const recent = firm.reports.slice(-4);
  const use = recent.reduce((a, r) => a + (r.capacity ? r.output / r.capacity : 0), 0) / Math.max(1, recent.length);
  if (use >= 0.7) return [];
  return [
    {
      id: `idle-${turn}-${firm.id}`,
      turn: turn + 1,
      kind: 'warning',
      category: 'company',
      title: `${firmConfig(firm.id).name}: nowe moce stoją niewykorzystane`,
      body: `Po rozbudowie zakład wykorzystuje ${Math.round(use * 100)}% mocy. Popyt nie nadąża, a koszty stałe i konserwacja rosną.`,
      firmIds: [firm.id],
      importance: 2,
    },
  ];
}
