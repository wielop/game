/**
 * ECO-13A: the weekly record of the economy, read from the books of the week,
 * and news about it. Real values are quantities at base prices. Gross output
 * counts intermediate goods again and again, so it is never presented as GDP.
 */
import type { Balance } from './config/balance';
import { SECTOR_GENITIVE, SECTOR_NAMES, worldOf } from './config/world';
import { backlog, referencePrice } from './corp/supply';
import { valueOf } from './resources';
import type { Cents, EconomyWeek, GameState, NewsItem, SectorId, Transaction } from './types';

/** Goods households cannot easily do without. */
export const ESSENTIAL_GOODS: SectorId[] = ['energy', 'fuels', 'logistics', 'food', 'realestate'];

/** Price of the households' usual basket against base prices (fixed weights). */
export function priceIndex(balance: Balance, prices: GameState['prices']): number {
  let now = 0;
  let base = 0;
  for (const [sector, units] of Object.entries(balance.finalDemand.households)) {
    now += units! * prices[sector];
    base += units! * balance.sectors[sector].basePrice;
  }
  return base > 0 ? now / base : 1;
}

/** The week `turn`, from its ledger and sector reports; call before the ledger is trimmed. */
export function economyWeek(balance: Balance, state: GameState, turn: number): EconomyWeek {
  const world = worldOf(balance);
  const isInvestor = new Set<string>(world.investorIds);
  const report = [...state.sectorReports].reverse().find((r) => r[world.sectorIds[0]].turn === turn)!;
  const week: EconomyWeek = {
    turn,
    wages: 0, income: state.households?.income ?? 0, savings: state.accounts.households, spending: 0,
    priceIndex: priceIndex(balance, report && (Object.fromEntries(world.sectorIds.map((s) => [s, report[s].price])) as GameState['prices'])),
    realConsumption: 0, realEssentials: 0, realExports: 0, realInvestment: 0, realInvestmentOrdered: 0,
    grossOutput: 0, utilisation: 0, projects: 0, backlog: 0,
    flows: { capexDomestic: 0, capexForeign: 0, imports: 0, exports: 0, dividends: 0, levyHouseholds: 0, levyFund: 0, levyInvestors: 0, levyFirms: 0 },
    cash: { households: state.accounts.households, firms: 0, investors: 0, fund: state.accounts.marketFund, external: state.accounts.external },
  };
  if (balance.savings) {
    Object.assign(week.flows, {
      serviceWages: 0, capitalIncome: 0, capitalReturned: 0, consumerImports: 0, foreignServices: 0, foreignDividends: 0, foreignSales: 0, foreignPurchases: 0,
    });
    week.cash.savingsFund = state.accounts.savingsFund;
    week.capital = state.households?.capital ?? 0;
  }
  if (state.finance) {
    const loans = state.finance.loans.filter((l) => l.status !== 'repaid' && l.status !== 'closed');
    const owedBy = (pick: (borrower: string) => boolean) => loans.filter((l) => pick(l.borrower)).reduce((a, l) => a + l.outstanding + l.accrued, 0);
    week.credit = {
      firms: owedBy((id) => !isInvestor.has(id)),
      investors: owedBy((id) => isInvestor.has(id)),
      private: loans.filter((l) => isInvestor.has(l.lender)).reduce((a, l) => a + l.outstanding + l.accrued, 0),
      late: loans.filter((l) => l.status !== 'active').reduce((a, l) => a + l.outstanding + l.accrued, 0),
      deposits: state.finance.deposits.filter((d) => d.status !== 'paid').reduce((a, d) => a + d.amount, 0),
      lentFirms: 0, lentInvestors: 0, repaid: 0, interest: 0,
      losses: loans.filter((l) => l.status === 'defaulted').reduce((a, l) => a + l.provision, 0),
    };
    week.cash.banks = state.accounts.unionBank + state.accounts.sterlingCapital;
  }
  const abroad = new Set(['fixedCosts', 'arrears', 'storage', 'maintenance', 'repair']);
  const real = (t: Transaction) => valueOf(t.qty!, balance.sectors[t.sector!].basePrice);
  for (let i = state.ledger.length - 1; i >= 0 && state.ledger[i].turn >= turn; i--) {
    const t = state.ledger[i];
    if (t.turn !== turn) continue;
    if (balance.savings) {
      if (t.reason === 'consumerImports') {
        week.flows.consumerImports! += t.amount;
        week.spending += t.amount;
        week.realConsumption += Math.round(t.amount / balance.households!.imports!.markup);
      } else if (t.reason === 'services') week.flows.serviceWages! += t.amount;
      else if (t.to === 'households' && t.reason === 'distribution') week.flows.capitalIncome! += t.amount;
      else if (t.to === 'households' && t.reason === 'redemption') week.flows.capitalReturned! += t.amount;
      else if (t.to === 'external' && abroad.has(t.reason)) week.flows.foreignServices! += t.amount;
      else if (t.to === 'external' && (t.reason === 'dividend' || t.reason === 'distribution' || t.reason === 'redemption')) week.flows.foreignDividends! += t.amount;
      else if (t.to === 'external' && (t.reason === 'sharePurchase' || t.reason === 'shareSale')) week.flows.foreignSales! += t.amount;
      else if (t.from === 'external' && (t.reason === 'sharePurchase' || t.reason === 'issue')) week.flows.foreignPurchases! += t.amount;
    }
    if (week.credit) {
      if (t.reason === 'loan') {
        if (isInvestor.has(t.to)) week.credit.lentInvestors += t.amount;
        else week.credit.lentFirms += t.amount;
      } else if (t.reason === 'repayment') week.credit.repaid += t.amount;
      else if (t.reason === 'interest') week.credit.interest += t.amount;
    }
    if (t.reason === 'wages') week.wages += t.amount;
    else if (t.reason === 'dividend') week.flows.dividends += t.amount;
    else if (t.reason === 'goods') {
      if (t.from === 'households') {
        week.spending += t.amount;
        week.realConsumption += real(t);
        if (ESSENTIAL_GOODS.includes(t.sector!)) week.realEssentials += real(t);
      } else if (t.from === 'external') {
        week.flows.exports += t.amount;
        week.realExports += real(t);
      } else if (t.to === 'external') week.flows.imports += t.amount;
    } else if (t.reason === 'capex') {
      if (t.to === 'external') week.flows.capexForeign += t.amount;
      else if (t.sector) {
        week.flows.capexDomestic += t.amount;
        week.realInvestment += real(t);
      }
    } else if (t.reason === 'circulation') {
      if (t.from === 'households') week.flows.levyHouseholds += t.amount;
      else if (t.from === 'marketFund') week.flows.levyFund += t.amount;
      else if (isInvestor.has(t.from)) week.flows.levyInvestors += t.amount;
      else week.flows.levyFirms += t.amount;
    }
  }
  let capacity = 0;
  let output = 0;
  for (const id of world.firmIds) {
    const last = state.firms[id].reports.at(-1);
    // A company that has just started has not worked a week yet.
    if (!last) continue;
    const price = balance.sectors[world.firm(id).sector].basePrice;
    capacity += valueOf(last.capacity, price);
    output += valueOf(last.output, price);
    week.cash.firms += state.accounts[id];
    week.projects += state.firms[id].corp?.projects.filter((p) => p.closed === undefined).length ?? 0;
  }
  week.grossOutput = output;
  week.utilisation = capacity > 0 ? output / capacity : 0;
  for (const id of world.investorIds) week.cash.investors += state.accounts[id] ?? 0;
  for (const sector of world.sectorIds) {
    week.realInvestmentOrdered += valueOf(report[sector].invest?.desired ?? 0, balance.sectors[sector].basePrice);
  }
  if (balance.investment) {
    for (const [supplier, entry] of Object.entries(backlog(balance, world.firmIds.map((id) => state.firms[id])))) {
      week.backlog += valueOf(entry!.open, referencePrice(balance, supplier as SectorId, state.prices));
    }
  }
  return week;
}

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;
const percent = (v: number) => `${Math.round(v * 100)}%`;

/** Weeks before the same kind of economic news may appear again. */
const QUIET = 8;

/** At most a couple of items a week, each from a measured change of the last month. */
export function economyNews(balance: Balance, turn: number, state: GameState): NewsItem[] {
  const world = worldOf(balance);
  const history = state.economy ?? [];
  if (history.length < 9) return [];
  const recently = (key: string) => state.news.some((n) => n.causeId === key && turn + 1 - n.turn < QUIET);
  const out: NewsItem[] = [];
  const add = (key: string, title: string, body: string, sector?: SectorId, kind: NewsItem['kind'] = 'fact') => {
    if (recently(key) || out.length >= 2) return;
    out.push({
      id: `eco-${turn}-${key}`, turn: turn + 1, kind, category: 'market', title, body, causeId: key, importance: 2,
      firmIds: sector ? world.firms.filter((f) => f.sector === sector).map((f) => f.id) : [],
    });
  };
  const mean = <T>(rows: T[], value: (row: T) => number) => rows.reduce((a, r) => a + value(r), 0) / Math.max(1, rows.length);
  const now = state.sectorReports.slice(-4);
  const before = state.sectorReports.slice(-8, -4);
  for (const sector of world.sectorIds) {
    const ordered = mean(now, (w) => w[sector].invest?.desired ?? 0);
    const earlier = mean(before, (w) => w[sector].invest?.desired ?? 0);
    const produced = mean(now, (w) => w[sector].produced);
    const missing = mean(now, (w) => Math.max(0, (w[sector].invest?.desired ?? 0) - (w[sector].invest?.delivered ?? 0)));
    const name = SECTOR_GENITIVE[sector];
    if (produced > 0 && ordered > 0.12 * produced && ordered > earlier * 1.4) {
      add(`orders-${sector}`, `Rosną zamówienia inwestycyjne: ${SECTOR_NAMES[sector].toLowerCase()}`,
        `Projekty spółek zamawiały w ostatnich 4 tygodniach ${percent(ordered / produced)} produkcji ${name} (miesiąc wcześniej ${percent(earlier / produced)}).`, sector);
    }
    if (ordered > 0 && missing > 0.35 * ordered && missing > 0.03 * produced) {
      add(`short-${sector}`, `Brakuje ${name} dla inwestycji`,
        `Krajowi producenci nie dostarczyli ${percent(missing / ordered)} zamówień inwestycyjnych z ostatnich 4 tygodni. Projekty czekają albo sprowadzają drożej.`, sector, 'warning');
    }
    const used = produced / Math.max(1, mean(now, (w) => w[sector].offered));
    const capacity = world.firms.filter((f) => f.sector === sector).reduce((a, f) => a + (state.firms[f.id].reports.at(-1)?.capacity ?? 0), 0);
    const expanding = world.firms.filter((f) => f.sector === sector && state.firms[f.id].corp?.projects.some((p) => p.closed === undefined && p.type.startsWith('expansion'))).length;
    if (expanding >= 2 && capacity > 0 && produced / capacity < 0.65 && used > 0) {
      add(`glut-${sector}`, `Ryzyko nadprodukcji: ${SECTOR_NAMES[sector].toLowerCase()}`,
        `Moce wykorzystane w ${percent(produced / capacity)}, a ${expanding} spółki jeszcze się rozbudowują.`, sector, 'warning');
    }
  }
  const latest = history.slice(-4);
  const prior = history.slice(-8, -4);
  const consumption = mean(latest, (w) => w.realConsumption) / Math.max(1, mean(prior, (w) => w.realConsumption)) - 1;
  if (consumption < -0.05) {
    add('consumption', 'Gospodarstwa kupują mniej', `Realna konsumpcja spadła o ${percent(-consumption)} wobec poprzednich 4 tygodni.`, undefined, 'warning');
  }
  const books = mean(latest, (w) => w.backlog) / Math.max(1, mean(prior, (w) => w.backlog)) - 1;
  if (books > 0.3 && latest.at(-1)!.backlog > 20_000_000) {
    add('backlog', 'Portfele zamówień rosną', `Otwarte zamówienia inwestycyjne są warte ${money(latest.at(-1)!.backlog)} (+${percent(books)} w miesiąc).`);
  }
  return out;
}
