/**
 * WORLD-02: founding companies. Founders and co-investors pay for founding shares,
 * the money goes into the company's own account, and the plant is built from real
 * deliveries (ECO-13A) before the company joins the economy. Nothing is granted.
 */
import { shuffled } from './capital/order';
import { balanceOf } from './config/versions';
import { debtOf } from './finance/books';
import { settleAbandoned } from './finance/service';
import type { Balance } from './config/balance';
import { firmConfig, rememberCompany, worldOf } from './config/world';
import type { VenturePlan, VentureSize } from './config/ventures';
import type { FirmDef } from './config/worldTypes';
import { createOrders, dueNow, forecastCost, isFilled, recipeFor, type Delivery } from './corp/supply';
import { emptyUpgrades } from './corp/projects';
import { transfer } from './ledger';
import { hashString } from './random';
import { allocateProportional, sum, toQty } from './resources';
import { FULL_CONDITION } from './maintenance';
import type {
  AccountId, BySector, Cents, FirmId, FirmState, GameState, InvestmentRequest, InvestorId, MandateType, NewsItem, Order, Project, SectorId, Valuation, Venture,
} from './types';

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;

export const ventureId = (turn: number, founder: InvestorId, sector: SectorId, name: string, size: string, plan: string): FirmId =>
  `x${turn}-${hashString(`${founder}\u001f${sector}\u001f${name}\u001f${size}\u001f${plan}`).toString(36)}`;

/** The sector's base plants: what a newcomer is measured against. */
function sectorBase(balance: Balance, sector: SectorId) {
  const peers = worldOf(balance).firms.filter((f) => f.sector === sector && !f.id.startsWith('x'));
  const units = sum(peers.map((f) => f.capacity));
  const fixed = sum(peers.map((f) => f.fixedCost ?? balance.sectors[sector].fixedCost));
  return { units, fixedPerUnit: fixed / units };
}

export interface VenturePlanning {
  def: Omit<FirmDef, 'id' | 'name'>;
  weeks: number;
  /** Construction at today's reference prices, running reserve and the whole round. */
  building: Cents;
  contingency: Cents;
  working: Cents;
  capital: Cents;
  sharePrice: Cents;
  /** Estimate of a typical operating week at the sector's recent use of capacity. */
  utilisation: number;
  weeklyEarnings: Cents;
}

/** Everything a founder is shown before deciding; the same numbers the engine uses. */
export function planVenture(
  balance: Balance,
  view: { prices: BySector<Cents>; sectorReports: GameState['sectorReports'] },
  sector: SectorId,
  size: VentureSize,
  plan: VenturePlan,
): VenturePlanning {
  const rules = balance.ventures!;
  const base = sectorBase(balance, sector);
  const { share, weeks } = rules.sizes[size];
  const { label: _label, description: _description, ...factors } = rules.plans[plan];
  const capacity = Math.max(0.5, Math.round(base.units * share * 10) / 10);
  const config = balance.sectors[sector];
  const replacement = balance.accounting.ppeMultiple * capacity * config.basePrice * (factors.assetFactor ?? 1);
  const building = Math.round(replacement * balance.corp!.buildCost[sector] * rules.buildFactor);
  const fixedCost = Math.round(base.fixedPerUnit * capacity);
  const wage = Math.round(config.wage * (factors.wageFactor ?? 1));
  const inputs = (Object.entries(config.recipe) as [SectorId, number][]).reduce(
    (a, [s, perMille]) => a + ((perMille * (factors.inputFactor ?? 1)) / 1000) * view.prices[s],
    0,
  );
  const variable = Math.round(wage + inputs);
  const recent = view.sectorReports.slice(-8);
  const peers = worldOf(balance).firms.filter((f) => f.sector === sector);
  const room = sum(peers.map((f) => toQty(f.capacity)));
  const utilisation = recent.length
    ? Math.min(1, sum(recent.map((w) => w[sector].produced)) / Math.max(1, recent.length * room))
    : 0.86;
  const upkeep = Math.round(replacement * balance.maintenance.usageWear * (balance.maintenance.sectorCost?.[sector] ?? 1)) || 0;
  const weeklyEarnings = Math.round(capacity * utilisation * (view.prices[sector] - variable) - fixedCost - upkeep);
  const working = Math.round(rules.workingWeeks * (capacity * variable + fixedCost));
  const contingency = Math.round(building * balance.investment!.contingency);
  const capital = building + contingency + working;
  const sharePrice = Math.ceil(capital / 100 / 100) * 100;
  return {
    def: { sector, capacity, fixedCost, ...factors, condition: 1, profile: `${rules.sizes[size].label} spółka założona w trakcie kariery` },
    weeks,
    building,
    contingency,
    working,
    capital: sharePrice * 100,
    sharePrice,
    utilisation,
    weeklyEarnings,
  };
}

export const activeVentures = (state: Pick<GameState, 'ventures'>): Venture[] =>
  (state.ventures ?? []).filter((v) => v.status === 'raising' || v.status === 'building');

/** Money held in escrow for founding rounds still open. */
export const ventureEscrow = (venture: Venture): Cents => (venture.status === 'raising' ? venture.founderShares * venture.sharePrice : 0);

type Intents = { investorId: InvestorId; order: Order }[];
type Trades = { investorId: InvestorId; side: 'buy' | 'sell'; firmId: FirmId; shares: number; amount: Cents }[];

/** Pays the round into the company, hands out the shares and orders the construction. */
function start(balance: Balance, state: GameState, venture: Venture, holders: [InvestorId, number][], from: (id: InvestorId) => AccountId, trades: Trades) {
  const turn = state.turn;
  state.shares[venture.id] = {};
  for (const [holder, shares] of holders) {
    if (shares <= 0) continue;
    const amount = shares * venture.sharePrice;
    transfer(state, { turn, from: from(holder), to: venture.id, amount, reason: 'issue', ref: `${venture.id}-founding`, firmId: venture.id, shares });
    state.shares[venture.id][holder] = shares;
    trades.push({ investorId: holder, side: 'buy', firmId: venture.id, shares, amount });
  }
  venture.issued = sum(holders.map(([, s]) => s));
  venture.status = 'building';
  const plan = balance.ventures!.sizes[venture.size];
  const raised = state.accounts[venture.id];
  const quote = planVenture(balance, state, venture.def.sector, venture.size, venture.plan);
  const project: Project = {
    id: `${venture.id}-build`,
    firmId: venture.id,
    // The kind only selects the delivery recipe; completion is handled here.
    type: 'expansion-m',
    status: 'planned',
    started: turn,
    weeks: plan.weeks,
    progress: 0,
    cost: quote.building,
    paid: 0,
    held: false,
    orderedBy: venture.founder,
  };
  createOrders(balance, project, state.prices, recipeFor(balance, venture.def, 'expansion-m'));
  // Never more than the money raised beyond the running reserve.
  venture.working = Math.min(quote.working, Math.floor(raised / 4));
  project.budget = Math.min(project.budget!, raised - venture.working);
  venture.project = project;
}

/** Founding rounds that opened last week, new ventures and the founder's orders. */
export function settleVentures(balance: Balance, state: GameState, intents: Intents): { news: NewsItem[]; trades: Trades } {
  const turn = state.turn;
  const news: NewsItem[] = [];
  const trades: Trades = [];
  const say = (venture: Venture, key: string, title: string, body: string, warning = false) =>
    news.push({
      id: `venture-${turn}-${venture.id}-${key}`, turn: turn + 1, kind: warning ? 'warning' : 'fact', category: 'ownership',
      title, body, firmIds: [], causeId: venture.id, importance: 2,
    });

  for (const { investorId, order } of intents) {
    if (order.type !== 'venture') continue;
    const venture = activeVentures(state).find((v) => v.id === order.firmId && v.status === 'building');
    if (!venture) continue;
    const project = venture.project!;
    if (order.action === 'cancel') abandon(state, venture, 'decyzja właściciela', trades, say);
    else if (order.action === 'fund') {
      const shares = order.shares ?? 0;
      const amount = shares * venture.sharePrice;
      if (shares <= 0 || state.accounts[investorId] < amount) continue;
      transfer(state, { turn, from: investorId, to: venture.id, amount, reason: 'issue', ref: `${venture.id}-top-up`, firmId: venture.id, shares });
      state.shares[venture.id][investorId] = (state.shares[venture.id][investorId] ?? 0) + shares;
      venture.issued += shares;
      project.budget! += amount;
      project.overrun = false;
      delete project.delay;
      trades.push({ investorId, side: 'buy', firmId: venture.id, shares, amount });
      say(venture, 'fund', `${venture.def.name}: dodatkowy kapitał`, `Nowe udziały za ${money(amount)} powiększają budżet budowy.`);
    } else {
      project.held = order.action === 'pause';
      project.status = project.held ? 'paused' : 'active';
    }
  }

  for (const venture of activeVentures(state).filter((v) => v.status === 'raising' && v.created < turn)) {
    const joins = shuffled(balance, state.seed, `join-${venture.id}`, turn, intents.filter((i) => i.order.type === 'join' && i.order.firmId === venture.id), (i) => i.investorId);
    const wanted = joins.map((i) => (i.order as Extract<Order, { type: 'join' }>).shares);
    const free = 100 - venture.founderShares;
    const total = sum(wanted);
    const given = total <= free ? wanted : allocateProportional(free, wanted);
    const sold = venture.founderShares + sum(given);
    const escrow = venture.founderShares * venture.sharePrice;
    const affordable = joins.every((i, k) => state.accounts[i.investorId] >= given[k] * venture.sharePrice);
    if (sold < venture.minShares || !affordable) {
      transfer(state, { turn, from: 'escrow', to: venture.founder, amount: escrow, reason: 'refund', ref: `${venture.id}-founding` });
      venture.status = 'abandoned';
      venture.closed = turn;
      venture.note = `zebrano ${sold} z wymaganych ${venture.minShares} udziałów`;
      say(venture, 'failed', `Nie powstanie: ${venture.def.name}`, `Runda założycielska: ${venture.note}. Pieniądze wróciły do założyciela.`, true);
      continue;
    }
    const holders: [InvestorId, number][] = [[venture.founder, venture.founderShares], ...joins.map((i, k): [InvestorId, number] => [i.investorId, given[k]])];
    start(balance, state, venture, holders, (id) => (id === venture.founder ? 'escrow' : id), trades);
    say(venture, 'started', `${venture.def.name}: finansowanie zebrane, rusza budowa`, `Sprzedano ${sold} udziałów po ${money(venture.sharePrice)}.`);
  }

  return { news, trades };
}

function abandon(state: GameState, venture: Venture, why: string, trades: Trades, say: (v: Venture, k: string, t: string, b: string, w?: boolean) => void) {
  const turn = state.turn;
  // Lenders are repaid before shareholders see anything.
  const balance = balanceOf(state);
  if (state.finance) settleAbandoned(balance, state, venture.id);
  const cash = state.accounts[venture.id];
  const book = state.shares[venture.id];
  const holders = Object.entries(book).filter(([, n]) => n > 0);
  const parts = allocateProportional(cash, holders.map(([, n]) => n));
  holders.forEach(([id, shares], i) => {
    if (parts[i] > 0) transfer(state, { turn, from: venture.id, to: id, amount: parts[i], reason: 'refund', ref: `${venture.id}-wind-down`, firmId: venture.id });
    // For the books of the investor the shares are gone, for what came back.
    trades.push({ investorId: id, side: 'sell', firmId: venture.id, shares, amount: parts[i] });
  });
  delete state.shares[venture.id];
  venture.status = 'abandoned';
  venture.closed = turn;
  venture.note = why;
  say(venture, 'abandoned', `${venture.def.name}: przedsięwzięcie porzucone`, `${why[0].toUpperCase() + why.slice(1)}. Udziałowcy odzyskali ${money(cash)}; wydane na budowę ${money(venture.project?.paid ?? 0)} przepadło.`, true);
}

/** A new founding round; checked on the opening position like every order. */
export function openVentures(balance: Balance, state: GameState, intents: Intents): { news: NewsItem[]; trades: Trades } {
  const turn = state.turn;
  const news: NewsItem[] = [];
  const trades: Trades = [];
  for (const { investorId, order } of intents) {
    if (order.type !== 'found') continue;
    const planned = planVenture(balance, state, order.sector, order.size, order.plan);
    const amount = order.shares * planned.sharePrice;
    if (state.accounts[investorId] < amount) continue;
    const venture: Venture = {
      id: order.firmId,
      def: { ...planned.def, id: order.firmId, name: order.name.trim() },
      size: order.size,
      plan: order.plan,
      founder: investorId,
      mandate: order.mandate,
      created: turn,
      status: 'raising',
      sharePrice: planned.sharePrice,
      founderShares: order.shares,
      minShares: order.minShares,
      issued: 0,
      working: planned.working,
    };
    (state.ventures ??= []).push(venture);
    rememberCompany(venture.def);
    // A new, empty account: the books know it from now on.
    state.accounts[venture.id] = 0;
    state.openingAccounts[venture.id] = 0;
    state.checkpoint[venture.id] = 0;
    if (order.shares === 100) {
      start(balance, state, venture, [[investorId, 100]], () => investorId, trades);
      news.push(announcement(turn, venture, `${venture.def.name}: rusza budowa`, `Założyciel finansuje całość (${money(amount)}).`));
    } else {
      transfer(state, { turn, from: investorId, to: 'escrow', amount, reason: 'escrow', ref: `${venture.id}-founding` });
      news.push(announcement(turn, venture, `Nowe przedsięwzięcie szuka udziałowców: ${venture.def.name}`,
        `Założyciel wnosi ${money(amount)}; do kupienia ${100 - order.shares} udziałów po ${money(planned.sharePrice)}, wymagane minimum ${order.minShares}.`));
    }
  }
  return { news, trades };
}

const announcement = (turn: number, venture: Venture, title: string, body: string): NewsItem => ({
  id: `venture-${turn}-${venture.id}-open`, turn: turn + 1, kind: 'fact', category: 'ownership', title, body, firmIds: [], causeId: venture.id, importance: 2,
});

/** Delivery requests of the building sites and the cash each may spend. */
export function ventureRequests(balance: Balance, state: GameState): { requests: InvestmentRequest[]; budgets: Record<AccountId, Cents> } {
  const requests: InvestmentRequest[] = [];
  const budgets: Record<AccountId, Cents> = {};
  for (const venture of activeVentures(state)) {
    const project = venture.project;
    if (venture.status !== 'building' || !project || project.held || project.started >= state.turn) continue;
    for (const order of project.orders!) {
      if (state.turn < order.start) continue;
      const { qty, late } = dueNow(balance, project, order);
      if (qty > 0) requests.push({ order: order.id, buyer: venture.id, supplier: order.supplier, qty, late, maxPrice: order.maxPrice });
    }
    budgets[venture.id] = Math.max(0, Math.min(state.accounts[venture.id] - venture.working, project.budget! - project.paid));
  }
  return { requests, budgets };
}

/**
 * Books the week on every building site and starts the companies that are ready.
 * Returns the companies that began to operate; they join the world next week.
 */
export function advanceVentures(
  balance: Balance,
  state: GameState,
  deliveries: Partial<Record<FirmId, Delivery[]>>,
  turn: number,
): { launched: Venture[]; news: NewsItem[] } {
  const launched: Venture[] = [];
  const news: NewsItem[] = [];
  for (const venture of activeVentures(state)) {
    const project = venture.project;
    if (venture.status !== 'building' || !project || project.held || project.status === 'completed' || project.started >= turn) continue;
    for (const d of deliveries[venture.id] ?? []) {
      const order = project.orders!.find((o) => o.id === d.order)!;
      order.delivered = Math.min(order.required, order.delivered + d.qty);
      order.spent += d.amount;
      if (d.from === 'external') order.imported += d.qty;
      project.paid += d.amount;
      order.deliveries = [...order.deliveries, { turn, from: d.from, qty: d.qty, amount: d.amount }].slice(-8);
    }
    for (const order of project.orders!) order.status = isFilled(order) ? 'filled' : order.delivered > 0 ? 'partial' : 'pending';
    const remaining = forecastCost(balance, project, state.prices) - project.paid;
    const left = project.budget! - project.paid;
    const stuck = remaining > left && left < project.cost / project.weeks;
    if (stuck && project.delay !== 'budget') {
      news.push(announcement(turn, venture, `${venture.def.name}: zabrakło budżetu budowy`, `Do ukończenia brakuje ok. ${money(remaining - left)}. Potrzebny dodatkowy kapitał.`));
    }
    project.delay = stuck ? 'budget' : undefined;
    if (!stuck) delete project.delay;
    project.overrun = remaining > left;
    if (!stuck) project.progress = Math.min(project.weeks, project.progress + 1);
    project.status = stuck ? 'paused' : 'active';
    if (project.progress >= project.weeks && project.orders!.every(isFilled)) {
      project.status = 'completed';
      project.closed = turn;
      launched.push(venture);
    }
  }
  return { launched, news };
}

/** Turns a finished venture into an operating, private company. */
export function launchCompany(state: GameState, venture: Venture, controller: InvestorId | null, valuation: Valuation, turn: number): FirmState {
  const built = venture.project!.paid;
  venture.status = 'launched';
  venture.closed = turn;
  const firm: FirmState = {
    id: venture.id,
    issued: venture.issued,
    listed: false,
    founded: { turn, founder: venture.founder, built },
    ppe: built,
    arrears: 0,
    condition: FULL_CONDITION,
    bookEquityBase: state.accounts[venture.id] + built - debtOf(state, venture.id),
    inventory: {},
    policy: { dividend: 'standard', outputLimitPct: 100, maintenance: 'standard', mandate: venture.mandate as MandateType, delegated: true, manual: {} },
    corp: emptyUpgrades(),
    controller,
    reports: [],
    ebitdaHistory: [],
  };
  state.firms[venture.id] = firm;
  (state.companies ??= []).push(venture.def);
  if (state.market) {
    state.market.quote[venture.id] = { price: valuation.price, turn, dividends: 0 };
    state.market.unfilled[venture.id] = { bids: [], asks: [] };
  }
  return firm;
}

/** A building site is worth what is in it: cash and money built in, at cost. */
export function ventureValue(balance: Balance, state: Pick<GameState, 'accounts' | 'finance'>, venture: Venture): Valuation {
  const cash = state.accounts[venture.id] ?? 0;
  const built = venture.project?.paid ?? 0;
  const debt = debtOf(state, venture.id);
  const equity = Math.max(0, cash + built - debt);
  return {
    normalizedEbitda: 0, earningsValue: 0, floorValue: built, enterpriseValue: built, cash, inventoryValue: 0, arrears: 0, backlog: 0,
    ...(debt ? { debt } : {}),
    equity, price: venture.issued > 0 ? Math.round(equity / venture.issued) : balance.market.sharesPerFirm, atAssetFloor: true,
  };
}

export const ventureName = (state: Pick<GameState, 'ventures'>, id: FirmId): string =>
  state.ventures?.find((v) => v.id === id)?.def.name ?? firmConfig(id).name;

