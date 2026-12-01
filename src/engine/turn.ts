/**
 * Turn resolution. Order is fixed and documented in docs/ECONOMY_MODEL.md:
 *
 *  1. All AI investors decide from the opening public view (same information as
 *     the player, nobody sees this week's orders of others).
 *  2. Orders are validated against the opening position.
 *  3. Management policies take effect.
 *  4. Trades settle simultaneously: sales, then purchases.
 *  5. Events set capacity; goods are ordered, produced, delivered and paid;
 *     wages and fixed costs are paid.
 *  6. Firm accounts: results, inventory, depreciation.
 *  7. Dividends from free cash.
 *  8. New quotes, valuations, control, reports, news, ranking.
 *  9. Invariant checks. Any failure aborts the whole week.
 */
import { announceOfferings, settleOfferings } from './capital/offering';
import { releasePromises } from './capital/release';
import { activeVentures, advanceVentures, launchCompany, openVentures, settleVentures, ventureRequests, ventureValue } from './ventures';
import { announceTenders, settleTenders } from './capital/tender';
import { controlNeeded, sharesOf } from './shares';
import { competitionNews, marketPosition, sourcesOf } from './rivalry';
import { economyNews, economyWeek } from './economy';
import { cancelSupply, createOrders, raiseBudget, settleSupply, weeklyRequests, type Delivery } from './corp/supply';
import { assess, decide } from './ai/decide';
import { PERSONALITIES, type AiInvestorId } from './ai/personalities';
import { valuationOutlooks } from './capital/outlook';
import { answerOffer } from './capital/investor';
import { fundAnswer } from './capital/fund';
import { openMarket, settleMarket, type Settlement } from './capital/settle';
import { accumulate, emptyTotals } from './analysis';
import { depreciationOf, firmLevy, levyOn } from './circulation';
import { bookInstitutions, distribute, exportFactor, openingBook, openInstitutions } from './institutions';
import { emptyFinance, financeNet, syncDebt } from './finance/books';
import { boardFinance, creditContext, settleFinance } from './finance/settle';
import { closeFinance, covenant, serviceFirm, useProceeds } from './finance/service';
import { boardContracts } from './ai/contracts';
import { advancesHeld, emptyContracts, isRunning, syncContracts, unpaidClaims } from './contracts/books';
import { bookDeliveries, contractDues, expireOffers, payClaims, settleContracts, suspendedCredit } from './contracts/settle';
import { boardDebt } from './ai/debt';
import { bankDebt } from './debt/banks';
import { emptyDebt, hasOverdue, heldClaims, payableSoon } from './debt/books';
import { rescueNeed } from './debt/rescue';
import { closeDebt, provisionClaims, settleDebt } from './debt/settle';
import { recordRescueUse } from './debt/use';
import { CAREER_HISTORY_WEEKS, compact } from './retention';
import { scenarioConfig, type ScenarioConfig } from './config/scenarios';
import { DEFAULT_BALANCE_VERSION, getBalance, balanceOf } from './config/versions';
import { firmConfig, worldOf } from './config/world';
import { bookEquity, firmResult, inventoryValue } from './companies';
import { finalDemand } from './demand';
import { cashReserve, dividendPerShare, upkeepBudget } from './dividends';
import { activeEvents, scriptedNews, usableCapacity } from './events';
import { settleTrades, type Fill } from './exchange';
import { incomeFactors, spendingBudget, spendingPlan } from './households';
import { validateWorld } from './world/graph';
import { autonomousMandate, marketStance, planBoard, recentFigures } from './corp/board';
import { idleCapacityNews, importNews, projectNews } from './corp/news';
import { profile } from './corp/profile';
import {
  advanceProject,
  cancelProject,
  committedCapex,
  createProject,
  emptyUpgrades,
  investableCash,
  openProject,
  quoteProject,
  worksFactor,
  type Step,
} from './corp/projects';
import {
  arrearsNews,
  cancelledNews,
  controlNews,
  explainShortages,
  INVESTOR_NAMES,
  isShortage,
  supplied,
  marketNews,
  policyNews,
  wearNews,
} from './intelligence';
import { cycleNews } from './domino/bulletins';
import {
  activate,
  closeWeek,
  createWorld,
  openingSignals,
  payRepairs,
  repairInstalment,
  weekEffects,
  type WeekEffects,
} from './domino/world';
import { checkInvariants } from './invariants';
import { transfer } from './ledger';
import {
  autonomousLevel,
  capacityFactor,
  FULL_CONDITION,
  maintenanceStep,
  replacementValue,
  restoreCost,
  weeklyWear,
} from './maintenance';
import { marketPressure, nextQuote, safetyStock } from './market';
import { valueOf } from './resources';
import { checkOrders } from './orders';
import { hashString } from './random';
import { controllerOf } from './ownership';
import { averageOffers, solveProduction, workingCapital } from './production';
import { wealthSnapshot } from './scoring';
import { buildSnapshot, weekOffers } from './snapshot';
import {
  isTrade,
  SYSTEM_ACCOUNT_IDS,
  type AccountId,
  type AiMemory,
  type BySector,
  type Cents,
  type DecisionRecord,
  type FirmId,
  type FirmPolicy,
  type FirmState,
  type GameState,
  type InvestorId,
  type Order,
  type Qty,
  type SectorId,
  type SectorReport,
  type NewsItem,
  type Venture,
  type TradeOrder,
  type Valuation,
} from './types';
import { sustainableEbitda, valueFirm } from './valuation';
import { publicView } from './view';

export const SCHEMA_VERSION = 13;

/** The valuation window and the AI need a few past weeks. */
export const MIN_HISTORY_WEEKS = 8;

/** Money that moves an investor's position in credit, savings and claims. */
const FINANCE_REASONS = new Set(['loan', 'repayment', 'interest', 'deposit', 'withdrawal', 'receivable', 'invoice', 'contractRefund', 'penalty']);
/** Money a company receives for its own claims. */
const CLAIM_REASONS = new Set(['contractRefund', 'penalty', 'invoice', 'receivable']);

export const DEFAULT_POLICY: FirmPolicy = {
  dividend: 'standard',
  outputLimitPct: 100,
  maintenance: 'standard',
};

export class OrderError extends Error {
  override name = 'OrderError';
  constructor(
    readonly investorId: InvestorId,
    readonly errors: string[],
  ) {
    super(`${investorId}: ${errors.join(' ')}`);
  }
}

export class StaleTurnError extends Error {
  override name = 'StaleTurnError';
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export interface GameOptions {
  scenarioId: string;
  seed: string;
  /** Ignored when the scenario pins its own balance (reference scenarios). */
  balanceVersion?: string;
  /** Weeks to play; null = career without a limit; omitted = the scenario length. */
  turns?: number | null;
  /** Weeks kept in detail; by default everything, or one year in a career. */
  historyWeeks?: number | null;
}

export function createGame(options: GameOptions): GameState {
  const scenario = scenarioConfig(options.scenarioId);
  const balance = getBalance(scenario.balanceVersion ?? options.balanceVersion ?? DEFAULT_BALANCE_VERSION);
  const requested = options.turns === undefined ? scenario.turns : options.turns;
  const turns = scenario.balanceVersion ? scenario.turns : requested;
  if (turns !== null && (!Number.isInteger(turns) || turns < 1)) {
    throw new RangeError(`Game length must be a positive number of weeks or null, got ${turns}`);
  }
  const historyWeeks =
    options.historyWeeks === undefined ? (turns === null ? CAREER_HISTORY_WEEKS : null) : options.historyWeeks;
  if (historyWeeks !== null && (!Number.isInteger(historyWeeks) || historyWeeks < MIN_HISTORY_WEEKS)) {
    throw new RangeError(`History must keep at least ${MIN_HISTORY_WEEKS} weeks`);
  }
  if (turns === null && !balance.circulation.enabled && !balance.savings) {
    throw new RangeError(`Balance ${balance.version} cannot be played without a time limit`);
  }
  if (scenario.dynamic && !balance.dynamics) {
    throw new RangeError(`Balance ${balance.version} has no living economy`);
  }
  const accounts: Record<AccountId, Cents> = {};
  for (const id of worldOf(balance).investorIds) {
    accounts[id] = scenario.investors.includes(id) ? balance.accounts.investor : 0;
  }
  for (const id of SYSTEM_ACCOUNT_IDS) accounts[id] = balance.accounts.system[id];
  if (balance.ventures) accounts.escrow = 0;
  if (balance.savings) {
    // The former market fund's cash is split; nothing is created.
    accounts.savingsFund = balance.savings.openingCash;
    accounts.marketFund -= balance.savings.openingCash;
  }
  for (const firm of worldOf(balance).firms) accounts[firm.id] = firm.cash ?? balance.sectors[firm.sector].openingCash;
  const unknown = scenario.investors.filter((id) => !worldOf(balance).investorIds.includes(id));
  if (unknown.length) throw new RangeError(`World of balance ${balance.version} has no investors ${unknown.join(', ')}`);
  const problems = balance.worldId ? validateWorld(balance) : [];
  if (problems.length) throw new RangeError(problems.join(' '));

  const prices = Object.fromEntries(
    worldOf(balance).sectorIds.map((s) => [s, balance.sectors[s].basePrice]),
  ) as BySector<Cents>;
  const firms: Record<FirmId, FirmState> = {};
  for (const { id } of worldOf(balance).firms) {
    firms[id] = {
      id,
      ppe: replacementValue(balance, id),
      arrears: 0,
      condition: Math.round(FULL_CONDITION * (worldOf(balance).firm(id).condition ?? 1)),
      bookEquityBase: accounts[id] + replacementValue(balance, id),
      inventory: {},
      policy: { ...DEFAULT_POLICY },
      ...(balance.corp ? { corp: emptyUpgrades() } : {}),
      controller: null,
      reports: [],
      ebitdaHistory: [],
    };
  }

  // Opening earnings estimate: one undisturbed week at base prices.
  const list = Object.values(firms);
  const baseline = solveProduction(
    buildSnapshot({
      balance,
      firms: list,
      accounts,
      prices,
      capacity: Object.fromEntries(
        list.map((f) => [f.id, usableCapacity(balance, { ...f, outputLimitPct: 100 }, { ...scenario, events: [] }, 1)]),
      ),
      demand: finalDemand(balance, prices, scenario),
      storageEnabled: scenario.storageEnabled,
    }),
  );
  let openingEbitda = 0;
  /** ECO-13B: what foreigners earn here in an ordinary week. */
  let openingAbroad = baseline.flows.reduce((a, f) => a + (f.seller === 'external' ? f.amount : 0), 0);
  for (const firm of list) {
    const plan = baseline.firms[firm.id];
    const { ebitda } = firmResult(balance, firm, plan, baseline.flows, scenario.storageEnabled);
    const upkeep = restoreCost(balance, firm.id, weeklyWear(balance, firm.id, plan.output));
    firm.ebitdaHistory = Array.from({ length: balance.valuation.ebitdaWindow }, () => ebitda - upkeep);
    openingEbitda += ebitda - upkeep;
    openingAbroad +=
      Math.round(plan.fixedPaid * (1 - (balance.services?.fixed ?? 0))) +
      Math.round(upkeep * (1 - (balance.services?.maintenance ?? 0)));
  }

  const valuations: Record<FirmId, Valuation> = {};
  for (const firm of list) valuations[firm.id] = valueFirm(balance, firm, accounts[firm.id]);

  const state: GameState = {
    schemaVersion: SCHEMA_VERSION,
    balanceVersion: balance.version,
    scenarioId: scenario.id,
    seed: options.seed,
    turns,
    historyWeeks,
    historyStart: 0,
    checkpoint: { ...accounts },
    totals: Object.fromEntries(worldOf(balance).investorIds.map((id) => [id, emptyTotals()])) as GameState['totals'],
    turn: 1,
    status: 'playing',
    openingAccounts: { ...accounts },
    accounts,
    ledger: [],
    firms,
    shares: Object.fromEntries(worldOf(balance).firms.map((f) => [f.id, openingBook(balance)])),
    prices,
    priceHistory: [prices],
    sectorReports: [],
    valuationHistory: [valuations],
    volumeHistory: [],
    news: scriptedNews(scenario, 1),
    decisions: [],
    wealthHistory: [],
    aiMemory: {},
  };
  if (scenario.dynamic) {
    const world = createWorld(balance, state.seed, { ebitda: openingEbitda, householdCash: accounts.households });
    state.world = world;
    state.news.push(cycleNews(0, world.cycle.phase), ...openingSignals(balance, state.seed, world, firms));
  }
  if (balance.households) {
    const wages = list.reduce((a, f) => a + baseline.firms[f.id].wages, 0);
    // Demand is calibrated to wages alone, so other income raises orders above the base.
    state.households = { income: wages, baseline: spendingBudget(balance.households, wages, accounts.households) };
    if (balance.services) {
      state.households.income += list.reduce(
        (a, f) => a + Math.round(baseline.firms[f.id].fixedPaid * balance.services!.fixed), 0,
      );
    }
    if (balance.households.capital) state.households.capital = 0;
  }
  if (balance.foreign) {
    const exports = baseline.flows.reduce((a, f) => a + (f.buyer === 'external' ? f.amount : 0), 0);
    state.external = { income: openingAbroad, baseline: exports };
  }
  if (balance.savings) state.institutions = openInstitutions(state.shares, valuations);
  if (balance.finance) state.finance = emptyFinance(accounts);
  if (balance.contracts) state.contracts = emptyContracts();
  if (balance.debt) state.debt = emptyDebt();
  if (balance.exchange) {
    state.market = openMarket(Object.fromEntries(worldOf(balance).firms.map((f) => [f.id, valuations[f.id].price])));
  }
  state.wealthHistory = [wealthSnapshot(state, 0)];
  checkInvariants(state);
  return state;
}

export interface ResolveOptions {
  /** Guards against resolving the same week twice (double click, stale tab). */
  expectedTurn?: number;
}

interface Intent {
  investorId: InvestorId;
  order: Order;
  reason?: string;
}

/** Seed of one investor's estimation errors. It carries no information about the world. */
export const judgementSeed = (seed: string, investorId: InvestorId): string =>
  String(hashString(`${seed}\u001fjudgement\u001f${PERSONALITIES[investorId]?.like ?? investorId}`));

export function resolveTurn(
  state: GameState,
  playerOrders: Order[],
  options: ResolveOptions = {},
): GameState {
  const scenario = scenarioConfig(state.scenarioId);
  if (state.status !== 'playing') throw new StaleTurnError('Rozgrywka jest zakończona.');
  if (options.expectedTurn !== undefined && options.expectedTurn !== state.turn) {
    throw new StaleTurnError(`Tydzień ${options.expectedTurn} został już rozliczony.`);
  }

  // 1. Decisions, all from the same opening view.
  const view = publicView(state);
  const intents: Intent[] = [];
  const memories: Partial<Record<InvestorId, AiMemory>> = {};
  for (const investorId of scenario.investors) {
    if (investorId === 'player') continue;
    const judgement = judgementSeed(state.seed, investorId);
    const result = decide(view, investorId, state.aiMemory[investorId], judgement);
    memories[investorId] = result.memory;
    for (const d of result.decisions) intents.push({ investorId, order: d.order, reason: d.reason });
  }
  if (playerOrders.length > 0 && !scenario.investors.includes('player')) {
    throw new OrderError('player', ['Ten scenariusz nie ma gracza.']);
  }
  for (const order of playerOrders) intents.push({ investorId: 'player', order: clone(order) });

  // 2. Validation against the opening position.
  for (const investorId of scenario.investors) {
    const orders = intents.filter((i) => i.investorId === investorId).map((i) => i.order);
    const check = checkOrders(state, investorId, orders);
    if (!check.ok) throw new OrderError(investorId, check.errors);
  }

  const balance = balanceOf(state);
  const draft = clone(state);
  const turn = draft.turn;
  Object.assign(draft.aiMemory, memories);
  /** FIN-07: what each company carried its claims at before the week. */
  const carried = draft.debt
    ? new Map(worldOf(balance).firmIds.map((id) => [id, heldClaims(draft.contracts, id)]))
    : undefined;

  // 3 & 4. Trades and management policies. Where the balance demands it, an order
  // is carried out only if its author still controls the firm after the trades.
  const strict = balance.rules.policyNeedsControlAfterTrades === true;
  const cancelled = new Set<Intent>();
  const steps: { firm: FirmState; step: Step }[] = [];
  const impairment: Partial<Record<FirmId, Cents>> = {};
  const applyPolicies = () => {
    for (const intent of intents) {
      const { order, investorId } = intent;
      if (order.type !== 'policy' && order.type !== 'project' && order.type !== 'project-control') continue;
      if (strict && controllerOf(draft.shares[order.firmId], controlNeeded(balance, draft.firms[order.firmId]), worldOf(balance).investorIds) !== investorId) {
        cancelled.add(intent);
        continue;
      }
      const firm = draft.firms[order.firmId];
      if (order.type === 'policy') {
        const { type: _type, firmId: _firm, ...policy } = order;
        firm.policy = balance.corp
          ? { ...firm.policy, ...policy }
          : { dividend: order.dividend, outputLimitPct: order.outputLimitPct, maintenance: order.maintenance };
      } else if (order.type === 'project') {
        // Checked on the opening position; the board may not have acted in between.
        const quote = quoteProject(balance, firm, order.project);
        if (!('reason' in quote)) {
          const project = createProject(firm, order.project, quote, turn, investorId);
          if (balance.investment) createOrders(balance, project, draft.prices);
        }
      } else {
        const project = openProject(firm);
        if (!project || project.id !== order.projectId) continue;
        if (order.action === 'raise') {
          if (raiseBudget(balance, project)) steps.push({ firm, step: { project, event: 'raised', amount: project.budget! } });
        } else if (order.action === 'cancel') {
          const lost = project.orders ? cancelSupply(balance, firm, project, turn) : cancelProject(firm, project, turn);
          impairment[firm.id] = lost;
          steps.push({ firm, step: { project, event: 'cancelled', amount: lost } });
        } else {
          project.held = order.action === 'pause';
          project.status = project.held ? 'paused' : project.paid > 0 ? 'active' : 'planned';
          steps.push({ firm, step: { project, event: project.held ? 'held' : 'resumed', amount: 0 } });
        }
      }
    }
  };
  if (!strict) applyPolicies();
  let fills: Fill[];
  let settlement: Settlement | undefined;
  // WORLD-02: bids announced last week settle first; new ones set their money aside.
  const tendered = balance.ventures ? settleTenders(balance, draft, intents) : undefined;
  const announced = balance.ventures ? announceTenders(draft, intents) : [];
  // Founding rounds of last week close, running ventures take orders, new ones open.
  const rounds = balance.ventures ? settleVentures(balance, draft, intents) : undefined;
  const founded = balance.ventures ? openVentures(balance, draft, intents) : undefined;
  const offered = balance.ventures ? settleOfferings(balance, draft, intents) : undefined;
  const offerings = balance.ventures ? announceOfferings(balance, draft, intents) : [];
  if (balance.exchange) {
    const judged = new Map<InvestorId, ReturnType<typeof assess>>();
    // Recipients judge offers from the same opening view as every decision.
    settlement = settleMarket(
      draft,
      intents,
      (offer) => {
        if (offer.to === 'marketFund' || offer.to === 'savingsFund') return fundAnswer(balance, draft, offer);
        const recipient = offer.to as InvestorId;
        let assessment = judged.get(recipient);
        if (!assessment) judged.set(recipient, (assessment = assess(view, PERSONALITIES[recipient as AiInvestorId])));
        return answerOffer(view, offer, assessment);
      },
      INVESTOR_NAMES,
    );
    fills = settlement.trades.flatMap((t) =>
      ([['buy', t.buyer], ['sell', t.seller]] as const).flatMap(([type, who]) =>
        (worldOf(balance).investorIds as readonly string[]).includes(who)
          ? [{ investorId: who as InvestorId, order: { type, firmId: t.firmId, shares: t.shares }, shares: t.shares, amount: t.amount }]
          : [],
      ),
    );
  } else {
    fills = settleTrades(draft, intents);
  }
  if (rounds) {
    fills.push(...[...rounds.trades, ...founded!.trades].map((t) => ({ investorId: t.investorId, order: { type: t.side, firmId: t.firmId, shares: t.shares } as TradeOrder, shares: t.shares, amount: t.amount })));
  }
  if (offered) {
    fills.push(...offered.trades.map((t) => ({ investorId: t.investorId, order: { type: t.side, firmId: t.firmId, shares: t.shares } as TradeOrder, shares: t.shares, amount: t.amount })));
  }
  if (tendered) {
    fills.push(...tendered.trades.map((t) => ({ investorId: t.investorId, order: { type: t.side, firmId: t.firmId, shares: t.shares } as TradeOrder, shares: t.shares, amount: t.amount })));
  }
  // FIN-01: credit and savings of the week; money lent now is at the borrower's disposal.
  const economyPhase = view.economy;
  const financed = balance.finance ? settleFinance(balance, draft, economyPhase, intents) : undefined;
  // FIN-07: claims change hands before this week's payments reach their owners.
  const traded = balance.debt ? settleDebt(balance, draft, intents) : undefined;
  // FIN-05: contract orders of the week; money paid in advance can finance this production.
  const contracted = balance.contracts ? settleContracts(balance, draft, intents) : undefined;
  if (strict) applyPolicies();
  const volume: Record<FirmId, number> = Object.fromEntries(worldOf(balance).firms.map((f) => [f.id, 0]));
  if (settlement) for (const trade of settlement.trades) volume[trade.firmId] += trade.shares;
  else for (const fill of fills) volume[fill.order.firmId] += fill.shares;
  draft.volumeHistory.push(volume);
  for (const intent of intents) {
    const record: DecisionRecord = { turn, ...intent };
    const outcome = settlement?.outcomes.get(intent);
    const credit = financed?.outcomes.get(intent) ?? traded?.outcomes.get(intent) ?? contracted?.outcomes.get(intent);
    if (credit) {
      record.status = credit.ok ? 'accepted' : 'rejected';
      record.note = credit.note;
      record.amount = credit.amount;
    } else if (outcome) {
      record.status = outcome.status;
      record.note = outcome.note;
      record.filledShares = outcome.shares;
      record.amount = outcome.amount;
    } else if (intent.order.type === 'tender-reply') {
      const tender = draft.tenders?.find((t) => t.id === (intent.order as { tenderId: string }).tenderId);
      const mine = tender?.responses.find((r) => r.holder === intent.investorId);
      record.status = mine?.bought ? 'accepted' : 'rejected';
      record.filledShares = mine?.bought ?? 0;
      record.amount = (mine?.bought ?? 0) * (tender?.price ?? 0);
      record.note = tender?.note ?? (mine?.bought ? 'Udziały sprzedane w wezwaniu.' : 'Wezwanie nie objęło tych udziałów.');
    } else if (isTrade(intent.order)) {
      const fill = fills.find((f) => f.investorId === intent.investorId && f.order === intent.order);
      record.filledShares = fill?.shares ?? 0;
      record.amount = fill?.amount ?? 0;
    }
    if (cancelled.has(intent)) record.cancelled = 'Utrata kontroli po rozliczeniu transakcji';
    draft.decisions.push(record);
  }

  // 5. Events, production and goods.
  const list = worldOf(balance).firms.map((f) => draft.firms[f.id]);
  const world = draft.world;
  let effects: WeekEffects | undefined;
  if (world) {
    activate(balance, draft.seed, world, draft.firms, turn);
    effects = weekEffects(balance, world, turn);
  }
  const boardNews: NewsItem[] = [];
  // Boards of companies without an owner, or with one who delegates, review investments.
  if (balance.corp) {
    const every = balance.corp.boards.reviewEvery;
    list.forEach((firm, index) => {
      // The board helps an owner with what they have not taken over; with parity any owner alike.
      const helped = balance.ventures !== undefined && (balance.parity ? firm.controller !== null : firm.controller === 'player');
      const delegated = firm.policy.delegated || helped;
      if ((turn + index) % every !== 0 || (firm.controller && !delegated)) return;
      const mandate = firm.controller ? (firm.policy.mandate ?? 'profit') : autonomousMandate(balance, view, firm.id);
      // The review sees public figures of the opening of the week and the company as it is now.
      const seen = { ...view, firms: { ...view.firms, [firm.id]: firm } };
      const plan = planBoard(balance, seen, firm.id, mandate);
      const invests = !firm.controller || firm.policy.delegated === true;
      if (plan.start && invests) {
        const project = createProject(firm, plan.start.type, plan.start, turn, 'board');
        if (balance.investment) createOrders(balance, project, draft.prices);
      }
      firm.corp!.saving = plan.saving;
      // FIN-01: the board of a company without an owner may ask for credit.
      if (draft.finance && !firm.controller) {
        // FIN-07: a company in trouble asks for rescue money for what it really needs.
        const trouble = draft.debt && (firm.arrears > 0 || hasOverdue(draft.contracts, firm.id, turn) || draft.finance.loans.some((l) => l.borrower === firm.id && l.status === 'late'))
          ? rescueNeed(balance, creditContext(draft, economyPhase), firm.id).total
          : 0;
        const rescued = trouble > 0 && boardFinance(balance, draft, economyPhase, firm.id, { amount: trouble, purpose: 'rescue' }, boardNews);
        // Without a rescue the ordinary credit of earlier versions remains open to it.
        const need = rescued ? undefined
          : firm.arrears > 0 ? { amount: firm.arrears, purpose: 'liquidity' as const }
          : plan.saving && plan.gap ? { amount: plan.gap, purpose: 'investment' as const }
          : undefined;
        if (need) boardFinance(balance, draft, economyPhase, firm.id, need, boardNews);
      }
      // The board of a company without an owner decides everything; under a player it
      // keeps handling whatever the owner has not taken over (WORLD-02).
      const assisting = helped;
      if (!firm.controller || assisting) {
        const manual = assisting ? (firm.policy.manual ?? {}) : {};
        const stance = balance.competition ? marketStance(balance, view, firm.id) : undefined;
        firm.policy = {
          ...firm.policy,
          ...(manual.stock ? {} : { stockWeeks: recentFigures(balance, seen, firm.id).starved >= 3 ? 1 : 0 }),
          ...(stance && !manual.pricing ? { pricing: stance.pricing } : {}),
          ...(stance && !manual.sourcing ? { sourcing: stance.sourcing, suppliers: stance.suppliers } : {}),
        };
      }
    });
  }
  // A board without an owner, or acting for one, approves more money a limited number of times.
  if (balance.investment) {
    for (const firm of list) {
      const project = openProject(firm);
      if (!project?.orders || project.delay !== 'budget' || (firm.controller && !firm.policy.delegated)) continue;
      if ((project.raises ?? 0) < balance.investment.boardRaises && raiseBudget(balance, project)) {
        steps.push({ firm, step: { project, event: 'raised', amount: project.budget! } });
      }
    }
  }
  // FIN-05: boards answer offers of earlier weeks and look for new partners.
  const contractNews: NewsItem[] = contracted?.news ?? [];
  if (draft.contracts) {
    boardContracts(balance, draft, contractNews);
    expireOffers(draft);
    syncContracts(draft);
  }
  // FIN-07: company boards and banks answer offers and sell or buy claims.
  if (draft.debt) {
    boardDebt(balance, draft, contractNews);
    bankDebt(balance, draft, contractNews);
  }
  const inArrears = new Set(world ? list.filter((f) => f.arrears > 0).map((f) => f.id) : []);
  const capacity: Record<FirmId, Qty> = {};
  const worn: Record<FirmId, boolean> = {};
  for (const firm of list) {
    capacity[firm.id] = usableCapacity(
      balance,
      { id: firm.id, condition: firm.condition, outputLimitPct: firm.policy.outputLimitPct, corp: firm.corp },
      scenario,
      turn,
    );
    const eventFactor = effects?.capacity[firm.id];
    if (eventFactor !== undefined) capacity[firm.id] = Math.floor(capacity[firm.id] * eventFactor);
    if (balance.corp) capacity[firm.id] = Math.floor(capacity[firm.id] * worksFactor(balance, firm));
    worn[firm.id] = capacityFactor(balance, firm.condition) < FULL_CONDITION;
  }
  const openingPrices = draft.prices;
  const previous = draft.sectorReports[draft.sectorReports.length - 1];
  const factors: Partial<Record<string, number>> = { ...effects?.demand };
  const abroadSpending = spendingPlan(balance, draft)?.abroad ?? 0;
  const householdOpening = draft.accounts.households;
  for (const [key, factor] of Object.entries(incomeFactors(balance, draft))) factors[key] = (factors[key] ?? 1) * factor;
  const abroad = exportFactor(balance, draft);
  if (abroad !== undefined) {
    for (const sector of Object.keys(balance.finalDemand.external)) {
      factors[`external:${sector}`] = (factors[`external:${sector}`] ?? 1) * abroad;
    }
  }
  // CORP-02: every company names its price; the market's size follows the average of them.
  const offers = balance.competition ? weekOffers(balance, list, openingPrices, effects?.wage) : undefined;
  const asking = offers
    ? averageOffers(balance, openingPrices, list.map((f) => ({
        id: f.id, sector: profile(balance, f).sector, capacity: capacity[f.id], market: { offer: offers[f.id] },
      }) as Parameters<typeof averageOffers>[2][number]))
    : openingPrices;
  const demand = finalDemand(balance, asking, scenario, { seed: draft.seed, turn }, factors);
  // Cash a company may put into investments: what is left above a week of running costs.
  const investable = (firm: FirmState) => investableCash(balance, firm, draft.accounts[firm.id], openingPrices);
  const investment = balance.investment ? weeklyRequests(balance, list, turn, investable) : undefined;
  if (investment && balance.ventures) {
    const sites = ventureRequests(balance, draft);
    investment.requests.push(...sites.requests);
    Object.assign(investment.budgets, sites.budgets);
  }
  const spare = Object.fromEntries(list.map((f) => [f.id, balance.investment ? investable(f) : 0]));
  const dues = draft.contracts ? contractDues(draft.contracts.contracts.filter(isRunning), turn, openingPrices, suspendedCredit(balance, draft)) : undefined;
  const solution = solveProduction(
    buildSnapshot({
      contracts: dues,
      investment,
      offers,
      balance,
      wageFactor: effects?.wage,
      reserved: world
        ? Object.fromEntries(list.map((f) => [f.id, repairInstalment(world, f.id)]))
        : undefined,
      expected: previous
        ? (Object.fromEntries(worldOf(balance).sectorIds.map((s) => [s, previous[s].desired])) as BySector<Qty>)
        : undefined,
      firms: list,
      accounts: draft.accounts,
      prices: openingPrices,
      capacity,
      demand,
      storageEnabled: scenario.storageEnabled,
    }),
  );

  const pay = (
    from: AccountId,
    to: AccountId,
    amount: Cents,
    reason:
      | 'goods'
      | 'wages'
      | 'fixedCosts'
      | 'arrears'
      | 'storage'
      | 'maintenance'
      | 'repair'
      | 'capex'
      | 'dividend'
      | 'services'
      | 'consumerImports'
      | 'circulation',
    extra: { ref: string; firmId?: FirmId; sector?: SectorId; qty?: Qty; shares?: number },
  ) => {
    if (amount > 0) transfer(draft, { turn, from, to, amount, reason, ...extra });
  };
  /**
   * A running cost of a company. ECO-13B: the domestic share is a service bought
   * at home (staff and local contractors), the rest is bought abroad.
   */
  const payCost = (
    firm: FirmState,
    amount: Cents,
    reason: 'fixedCosts' | 'arrears' | 'storage' | 'maintenance' | 'repair',
    key: string,
  ) => {
    const kind = reason === 'fixedCosts' || reason === 'arrears' ? 'fixed' : reason;
    const home = Math.floor(amount * (balance.services?.[kind] ?? 0));
    const extra = { ref: `T${turn}-${key}-${firm.id}`, firmId: firm.id };
    pay(firm.id, 'households', home, 'services', extra);
    pay(firm.id, 'external', amount - home, reason, extra);
  };

  for (const firm of list) {
    const plan = solution.firms[firm.id];
    payCost(firm, plan.arrearsPaid, 'arrears', 'arrears');
    payCost(firm, plan.fixedPaid, 'fixedCosts', 'fixed');
    payCost(firm, plan.storagePaid, 'storage', 'storage');
  }
  const deliveries: Record<FirmId, Delivery[]> = {};
  for (const flow of solution.flows) {
    if (flow.order) {
      (deliveries[flow.buyer] ??= []).push({ order: flow.order, from: flow.seller, qty: flow.qty, amount: flow.amount });
      continue;
    }
    // FIN-05: the prepaid part of a contract delivery was paid before; FIN-07: the rest may be due later.
    pay(flow.buyer, flow.seller, flow.amount - (flow.offset ?? 0) - (flow.deferred ?? 0), 'goods', {
      ref: `T${turn}-goods-${flow.sector}-${flow.buyer}-${flow.seller}`,
      firmId: flow.seller,
      sector: flow.sector,
      qty: flow.qty,
    });
  }
  // Investment deliveries are paid on delivery: to the domestic producer or abroad.
  for (const flow of solution.flows) {
    if (!flow.order) continue;
    pay(flow.buyer, flow.seller, flow.amount - (flow.offset ?? 0) - (flow.deferred ?? 0), 'capex', { ref: flow.order, firmId: flow.buyer, sector: flow.sector, qty: flow.qty });
  }
  for (const item of solution.equipment) {
    (deliveries[item.buyer] ??= []).push({ order: item.order, from: 'external', qty: item.qty, amount: item.amount });
    pay(item.buyer, 'external', item.amount, 'capex', { ref: item.order, firmId: item.buyer, qty: item.qty });
  }
  // ECO-13B: what households buy abroad, from the cash their domestic orders leave of the opening balance.
  if (abroadSpending > 0) {
    const domestic = solution.flows.reduce((a, f) => a + (f.buyer === 'households' ? f.amount : 0), 0);
    pay('households', 'external', Math.min(abroadSpending, Math.max(0, householdOpening - domestic)), 'consumerImports', { ref: `T${turn}-consumer-imports` });
  }
  for (const firm of list) {
    pay(firm.id, 'households', solution.firms[firm.id].wages, 'wages', {
      ref: `T${turn}-wages-${firm.id}`,
      firmId: firm.id,
    });
  }

  // FIN-05: contracts take note of the deliveries; overdue contract debts are bills like any other.
  const claimsPaid: Partial<Record<FirmId, Cents>> = {};
  if (draft.contracts) {
    bookDeliveries(balance, draft, solution.contracts ?? [], dues!, openingPrices, new Set(Object.keys(effects?.capacity ?? {})), contractNews);
    for (const firm of list) {
      const plant = profile(balance, firm);
      const keep = workingCapital(balance, plant.sector, capacity[firm.id], openingPrices, effects?.wage[firm.id], plant);
      claimsPaid[firm.id] = payClaims(draft, firm.id, draft.accounts[firm.id] - keep);
    }
    if (draft.debt) provisionClaims(draft, contractNews);
    syncContracts(draft);
  }

  // 6 & 7. Accounts and dividends.
  const conditionChanges: { firmId: FirmId; before: number; after: number }[] = [];
  for (const firm of list) {
    const plan = solution.firms[firm.id];
    const result = firmResult(balance, firm, plan, solution.flows, scenario.storageEnabled);
    const depreciation = depreciationOf(balance, firm.ppe, replacementValue(balance, firm));
    firm.inventory = result.inventory;
    firm.arrears += plan.fixedUnpaid + plan.storageUnpaid - plan.arrearsPaid;
    firm.ppe -= depreciation;

    // A repair bill is paid from the firm's own cash above its working capital.
    const wageFactor = effects?.wage[firm.id];
    let repairs = 0;
    if (world && (firm.repairDue ?? 0) > 0) {
      const plant = profile(balance, firm);
      const keep = workingCapital(balance, plant.sector, capacity[firm.id], openingPrices, wageFactor, plant);
      repairs = payRepairs(world, firm.id, Math.max(0, draft.accounts[firm.id] - keep));
      payCost(firm, repairs, 'repair', 'repair');
      firm.repairDue! -= repairs;
    }

    // FIN-01: debt comes before upkeep, investments and dividends, from cash above
    // what next week's production needs.
    let interest = 0;
    if (draft.finance) {
      const plant = profile(balance, firm);
      const keep = workingCapital(balance, plant.sector, capacity[firm.id], openingPrices, wageFactor, plant);
      interest = serviceFirm(balance, draft, firm.id, Math.max(0, draft.accounts[firm.id] - keep), boardNews);
      syncDebt(draft);
    }

    // Upkeep is paid from the cash on hand after this week's sales and bills.
    const helped = balance.ventures !== undefined && (balance.parity || firm.controller === 'player');
    const level = firm.controller && !(helped && !firm.policy.manual?.maintenance)
      ? firm.policy.maintenance
      : autonomousLevel(
          balance,
          firm.condition,
          draft.accounts[firm.id],
          cashReserve(balance, firm, openingPrices),
        );
    const upkeep = maintenanceStep(
      balance,
      firm,
      firm.condition,
      plan.output,
      level,
      upkeepBudget(balance, firm, draft.accounts[firm.id], capacity[firm.id], openingPrices),
    );
    payCost(firm, upkeep.spend, 'maintenance', 'maintenance');
    conditionChanges.push({ firmId: firm.id, before: firm.condition, after: upkeep.condition });
    firm.condition = upkeep.condition;
    const ebitda = result.ebitda - upkeep.spend;
    // The forward model records what a disrupted week would normally have earned.
    const struck = effects?.capacity[firm.id] !== undefined;
    firm.ebitdaHistory.push(
      balance.valuation.forward && struck
        ? sustainableEbitda(balance, firm.ebitdaHistory)
        : result.ebitda - upkeep.required,
    );

    // Investments are paid after running costs and before any dividend.
    let capex = 0;
    if (balance.corp) {
      const step = advanceProject(balance, firm, investableCash(balance, firm, draft.accounts[firm.id], openingPrices), turn);
      if (step) {
        capex = step.amount;
        pay(firm.id, 'external', capex, 'capex', { ref: step.project.id, firmId: firm.id });
        steps.push({ firm, step });
      }
      if (investment) {
        for (const done of settleSupply(balance, firm, deliveries[firm.id] ?? [], investment.requests, spare[firm.id], openingPrices, turn)) {
          steps.push({ firm, step: done });
        }
        capex += (deliveries[firm.id] ?? []).reduce((a, d) => a + d.amount, 0);
      }
    }

    if (draft.finance) {
      if (draft.debt) {
        recordRescueUse(draft, firm.id, {
          arrears: plan.arrearsPaid,
          claims: claimsPaid[firm.id] ?? 0,
          repairs,
          operations: plan.wages + plan.fixedPaid + solution.flows.reduce((a, f) => a + (f.buyer === firm.id && !f.order ? f.amount - (f.offset ?? 0) - (f.deferred ?? 0) : 0), 0),
        });
      }
      useProceeds(draft, firm.id, capex);
    }
    const bound = draft.finance ? covenant(balance, draft, firm.id) : undefined;
    // FIN-05: money paid in advance stays for production; unpaid contract debts come before owners.
    const advanced = advancesHeld(draft.contracts, firm.id);
    // FIN-07: only overdue debts block dividends; money for open invoices is set aside.
    const owing = draft.debt ? hasOverdue(draft.contracts, firm.id, turn + 1) : unpaidClaims(draft.contracts, firm.id) > 0;
    const invoiced = draft.debt ? payableSoon(draft.contracts, firm.id) : 0;
    let dividends = 0;
    if (scenario.dividendsEnabled) {
      const policy = firm.controller
        ? firm.policy.dividend
        : firm.corp?.saving
          ? 'retain'
          : DEFAULT_POLICY.dividend;
      // No dividends while a repair bill is open.
      const perShare = dividendPerShare(
        balance,
        firm,
        draft.accounts[firm.id],
        firm.arrears + (firm.repairDue ?? 0) + (bound?.blocked || owing ? 1 : 0),
        openingPrices,
        policy,
        committedCapex(firm) + (bound?.keep ?? 0) + advanced + invoiced,
      );
      if (perShare > 0) {
        for (const [owner, shares] of Object.entries(draft.shares[firm.id])) {
          pay(firm.id, owner, perShare * shares, 'dividend', {
            ref: `T${turn}-dividend-${firm.id}-${owner}`,
            firmId: firm.id,
            shares,
          });
          dividends += perShare * shares;
        }
      }
    }

    const levy = firmLevy(
      balance,
      draft.accounts[firm.id],
      cashReserve(balance, firm, openingPrices) + committedCapex(firm) + advanced + invoiced,
    );
    pay(firm.id, 'external', levy, 'circulation', { ref: `T${turn}-levy-${firm.id}`, firmId: firm.id });

    const sector = firmConfig(firm.id).sector;
    // Penalties and idle fees of the week: charged is a cost, due to the company an income.
    let penalties = 0;
    let bought = 0;
    let shipped = 0;
    for (const c of draft.contracts?.claims ?? []) {
      if (c.since !== turn || c.kind === 'refund' || c.kind === 'invoice') continue;
      if (c.debtor === firm.id) penalties += c.amount;
      if (c.creditor === firm.id) penalties -= c.amount;
    }
    // FIN-07: loss set aside on the company's claims, its release, and the result of selling them.
    let receivables = 0;
    if (carried) {
      receivables = heldClaims(draft.contracts, firm.id) - carried.get(firm.id)!;
      for (const t of draft.ledger) if (t.turn === turn && t.to === firm.id && CLAIM_REASONS.has(t.reason)) receivables += t.amount;
      for (const c of draft.contracts!.claims) if (c.since === turn && (c.lot?.originator ?? c.creditor) === firm.id) receivables -= c.amount;
    }
    for (const f of solution.flows) {
      if (!f.contract) continue;
      if (f.buyer === firm.id) bought += f.qty;
      if (f.seller === firm.id) shipped += f.qty;
    }
    const cash = draft.accounts[firm.id];
    const rivalry = offers ? marketPosition(solution, firm, sector, result.revenue, offers[firm.id]) : undefined;
    firm.reports.push({
      turn,
      capacity: capacity[firm.id],
      planned: plan.planned,
      output: plan.output,
      sold: plan.sold,
      salePrice: rivalry && plan.sold > 0 ? Math.round((result.revenue * 1_000_000) / plan.sold) : openingPrices[sector],
      ...(rivalry ?? {}),
      limiting: plan.limiting,
      orders: plan.orders,
      received: plan.received,
      revenue: result.revenue,
      inputCost: result.inputCost,
      wages: result.wages,
      waste: result.waste,
      fixedCosts: result.fixedCosts,
      storageCost: result.storageCost,
      maintenance: upkeep.spend,
      levy,
      condition: firm.condition,
      ebitda,
      depreciation,
      netIncome: ebitda - depreciation - levy - repairs - (impairment[firm.id] ?? 0) - interest - penalties + receivables,
      ...(draft.debt ? { receivables } : {}),
      ...(draft.contracts ? { penalties, contractSold: shipped, contractBought: bought } : {}),
      ...(draft.finance ? { interest, debt: firm.debt ?? 0 } : {}),
      dividends,
      cash,
      inventoryValue: inventoryValue(firm.inventory),
      ppe: firm.ppe,
      arrears: firm.arrears,
      bookEquity: bookEquity(firm, cash),
      ...(world ? { repairs } : {}),
      ...(balance.corp
        ? { capex, impairment: impairment[firm.id] ?? 0, inProgress: firm.corp!.inProgress }
        : {}),
    });
  }

  if (offers) {
    for (const firm of list) {
      firm.offer = offers[firm.id];
      firm.sources = sourcesOf(solution, firm.id);
    }
  }

  // Idle cash of households, the fund and investors returns to the economy.
  const investorLevy: Partial<Record<InvestorId, Cents>> = {};
  if (balance.circulation.enabled) {
    const { households, marketFund, investors } = balance.circulation;
    for (const [id, rule] of [
      ['households', households],
      ['marketFund', marketFund],
      ...scenario.investors.map((id) => [id, investors] as const),
    ] as const) {
      const amount = levyOn(rule, draft.accounts[id]);
      pay(id, 'external', amount, 'circulation', { ref: `T${turn}-levy-${id}` });
      investorLevy[id as InvestorId] = amount;
    }
  }

  // ECO-13B: institutions book what the week brought them, then pay what is due.
  bookInstitutions(draft, turn);
  distribute(balance, draft, turn);

  // FIN-01: investors pay their instalments out of what the week brought them; then
  // collateral of loans in default is enforced and savers are paid.
  const closing = draft.finance ? closeFinance(balance, draft, economyPhase) : undefined;

  // 8. Quotes, valuations, control, news, ranking.
  const capacityCauses = worldOf(balance).firms.flatMap((f) =>
    (effects?.capacityCauses[f.id] ?? []).map((c) => ({ ...c, firmId: f.id })),
  );
  const demandCauses: Partial<Record<SectorId, { id: string; name: string }[]>> = {};
  // Observed end-buyer orders compared with ordinary orders at the same prices.
  const ordinary = world ? finalDemand(balance, openingPrices, scenario) : undefined;
  for (const sector of worldOf(balance).sectorIds) {
    const raising = (['households', 'external'] as const).flatMap((buyer) =>
      (effects?.demand[`${buyer}:${sector}`] ?? 1) > 1.05 ? (effects!.demandCauses[`${buyer}:${sector}`] ?? []) : [],
    );
    if (raising.length > 0) demandCauses[sector] = raising;
  }
  const explanations = explainShortages(
    balance,
    solution,
    [...activeEvents(scenario, turn), ...capacityCauses],
    draft.firms,
    worn,
    demandCauses,
  );
  const prices = {} as BySector<Cents>;
  const sectorReports = {} as BySector<SectorReport>;
  for (const sector of worldOf(balance).sectorIds) {
    const flow = solution.sectors[sector];
    const quoted = nextQuote(
      balance.pricing,
      openingPrices[sector],
      balance.sectors[sector].basePrice,
      marketPressure(
        balance.pricing,
        // Imports relieve a shortage like any other delivery.
        flow.imported ? { desired: flow.desired, delivered: supplied(flow), offered: flow.offered + flow.imported } : flow,
        safetyStock(balance, sector),
      ),
    );
    // The reference price also follows what buyers actually paid.
    const follow = balance.competition?.referenceFollow ?? 0;
    prices[sector] = flow.average ? Math.round((1 - follow) * quoted + follow * flow.average) : quoted;
    sectorReports[sector] = {
      turn,
      ...flow,
      price: openingPrices[sector],
      nextPrice: prices[sector],
      ...explanations[sector],
    };
    if (ordinary) {
      const observed: NonNullable<SectorReport['finalDemand']> = {};
      for (const buyer of ['households', 'external'] as const) {
        const usual = ordinary[buyer][sector] ?? 0;
        if (usual > 0) observed[buyer] = Math.round(((demand[buyer][sector] ?? 0) / usual) * 1000) / 1000;
      }
      sectorReports[sector].finalDemand = observed;
    }
  }
  draft.prices = prices;
  draft.priceHistory.push(prices);
  draft.sectorReports.push(sectorReports);

  const controlChanges: Parameters<typeof controlNews>[1] = [];
  const valuations: Record<FirmId, Valuation> = {};
  const outlooks = balance.valuation.forward
    ? valuationOutlooks(balance, publicView({ ...draft, turn: turn + 1 }))
    : undefined;
  for (const firm of list) {
    valuations[firm.id] = valueFirm(balance, firm, draft.accounts[firm.id], outlooks?.[firm.id]);
    // Ex-dividend: the reference drops by the payment; the quote and past trades stay.
    if (draft.market) {
      draft.market.quote[firm.id].dividends += Math.round(
        firm.reports[firm.reports.length - 1].dividends / sharesOf(balance, firm),
      );
    }
    const controller = controllerOf(draft.shares[firm.id], controlNeeded(balance, firm), worldOf(balance).investorIds);
    if (controller !== firm.controller) {
      controlChanges.push({ firmId: firm.id, from: firm.controller, to: controller });
      firm.controller = controller;
      // WORLD-02: the board carries on with the company's policies until the new owner says otherwise.
      firm.policy = balance.ventures ? { ...firm.policy, delegated: true, manual: {} } : { ...DEFAULT_POLICY };
    }
  }
  // WORLD-02: building sites progress; a finished one is valued at its books this
  // week and joins the economy once the week is closed.
  let sites: NewsItem[] = [];
  let ready: Venture[] = [];
  if (balance.ventures) {
    const progress = advanceVentures(balance, draft, deliveries, turn);
    ready = progress.launched;
    sites = [
      ...progress.news,
      ...ready.map((venture): NewsItem => ({
        id: `launch-${turn}-${venture.id}`, turn: turn + 1, kind: 'fact', category: 'company', importance: 2, firmIds: [],
        title: `Nowa spółka rozpoczyna działalność: ${venture.def.name}`,
        body: `Moce ${venture.def.capacity} jedn. tygodniowo. Od przyszłego tygodnia konkuruje o klientów; popytu sama nie tworzy.`,
        causeId: venture.id,
      })),
    ];
    for (const venture of activeVentures(draft)) {
      if (venture.status === 'building') valuations[venture.id] = ventureValue(balance, draft, venture);
    }
  }
  draft.valuationHistory.push(valuations);
  draft.news.push(
    ...(settlement?.news ?? []),
    ...(financed?.news ?? []),
    ...boardNews,
    ...(closing?.news ?? []),
    ...contractNews,
    ...(tendered?.news ?? []),
    ...announced,
    ...(rounds?.news ?? []),
    ...(founded?.news ?? []),
    ...(offered?.news ?? []),
    ...offerings,
    ...sites,
    ...scriptedNews(scenario, turn + 1),
    ...controlNews(turn, controlChanges),
    ...policyNews(balance, turn, intents.filter((i) => !cancelled.has(i))),
    ...cancelledNews(turn, intents.filter((i) => cancelled.has(i))),
    ...wearNews(balance, turn, conditionChanges),
    ...marketNews(balance, turn, sectorReports, openingPrices, world ? previous : undefined),
    ...arrearsNews(turn, draft.firms, inArrears),
    ...(balance.corp
      ? [
          ...steps.flatMap(({ firm, step }) => projectNews(balance, turn, firm, step)),
          ...importNews(balance, turn, sectorReports, previous),
          ...list.flatMap((firm) => idleCapacityNews(balance, turn, firm)),
        ]
      : []),
  );
  if (world) {
    draft.news.push(
      ...closeWeek(balance, draft.seed, world, draft.firms, turn, {
        shortages: worldOf(balance).sectorIds.filter((s) => isShortage(sectorReports[s].desired, supplied(sectorReports[s]))).length,
        ebitda: list.reduce((a, f) => a + f.reports[f.reports.length - 1].ebitda, 0),
        householdCash: draft.accounts.households,
      }),
    );
  }
  if (balance.households) {
    // Income follows the wages and services actually paid, with some inertia.
    let wages = list.reduce((a, f) => a + solution.firms[f.id].wages, 0);
    let capital = 0;
    for (const t of draft.ledger) {
      if (t.turn !== turn || t.to !== 'households') continue;
      if (t.reason === 'services') wages += t.amount;
      else if (t.reason === 'distribution') capital += t.amount;
    }
    draft.households!.income = Math.round(
      draft.households!.income + balance.households.smoothing * (wages - draft.households!.income),
    );
    const rules = balance.households.capital;
    if (rules) {
      const known = draft.households!.capital ?? 0;
      draft.households!.capital = Math.round(known + rules.smoothing * (capital - known));
    }
  }
  if (balance.foreign) {
    // What foreigners earned here: sales to the country and income from what they own.
    const earned = draft.ledger.reduce(
      (a, t) =>
        t.turn === turn && t.to === 'external' && t.reason !== 'sharePurchase' && t.reason !== 'shareSale' && t.reason !== 'redemption'
          ? a + t.amount
          : a,
      0,
    );
    draft.external!.income = Math.round(draft.external!.income + balance.foreign.smoothing * (earned - draft.external!.income));
  }
  // Savings and claims are judged as at the close of this week.
  draft.wealthHistory.push(wealthSnapshot({ ...draft, turn: turn + 1 }, turn));
  if (balance.investment) {
    const week = economyWeek(balance, draft, turn);
    // FIN-07: investment goods delivered on credit are investment of this week too.
    for (const f of solution.flows) {
      if (!f.order || !f.deferred || f.seller === 'external') continue;
      week.flows.capexDomestic += f.deferred;
      week.realInvestment += valueOf(f.qty, balance.sectors[f.sector].basePrice);
    }
    (draft.economy ??= []).push(week);
    draft.news.push(...economyNews(balance, turn, draft));
  }
  if (balance.competition) draft.news.push(...competitionNews(balance, turn, draft));

  const paidNow = draft.ledger.filter((t) => t.turn === turn && t.reason === 'dividend');
  const before = draft.valuationHistory[draft.valuationHistory.length - 2];
  // Pledged shares that changed hands count as a trade at the debt they settled.
  for (const f of closing?.foreclosures ?? []) {
    for (const [investorId, type] of [[f.owner, 'sell'], [f.lender, 'buy']] as const) {
      if (scenario.investors.includes(investorId)) {
        fills.push({ investorId, order: { type, firmId: f.firmId, shares: f.shares } as TradeOrder, shares: f.shares, amount: f.credit + (f.surplus ?? 0) });
      }
    }
  }
  for (const id of scenario.investors) {
    let finance: Cents | undefined;
    if (draft.finance) {
      // Change of savings, claims and debts, plus the money they moved. Shares taken
      // as collateral are booked above as if paid for, so that money is added here.
      finance = financeNet({ ...draft, turn: turn + 1 }, id) - financeNet(state, id);
      for (const t of draft.ledger) {
        if (t.turn !== turn || !FINANCE_REASONS.has(t.reason)) continue;
        if (t.to === id) finance += t.amount;
        if (t.from === id) finance -= t.amount;
      }
      for (const f of closing!.foreclosures) {
        if (f.lender === id) finance += f.credit;
        if (f.owner === id) finance -= f.credit;
      }
    }
    accumulate(balance.market, draft.totals[id], {
      issued: Object.fromEntries(list.filter((f) => f.issued !== undefined).map((f) => [f.id, f.issued!])),
      before,
      after: valuations,
      held: Object.fromEntries(Object.keys(draft.shares).map((f) => [f, draft.shares[f][id] ?? 0])),
      trades: fills
        .filter((f) => f.investorId === id && f.shares > 0)
        .map((f) => ({ firmId: f.order.firmId, side: f.order.type as 'buy' | 'sell', shares: f.shares, amount: f.amount })),
      dividends: paidNow.filter((t) => t.to === id).map((t) => ({ firmId: t.firmId!, amount: t.amount })),
      levy: investorLevy[id] ?? 0,
      costs: balance.savings !== undefined,
      finance,
    });
  }

  for (const venture of ready) {
    const holders = draft.shares[venture.id];
    const controller = controllerOf(holders, Math.floor(venture.issued / 2) + 1, worldOf(balance).investorIds);
    launchCompany(draft, venture, controller, valuations[venture.id], turn);
  }
  syncDebt(draft);
  syncContracts(draft);

  // Offers the week's sales, instalments or enforcement left uncovered are withdrawn.
  releasePromises(draft);
  draft.turn += 1;
  if (draft.turns !== null && turn >= draft.turns) draft.status = 'finished';
  if (draft.debt) draft.news.push(...closeDebt(balance, draft));
  compact(draft);

  // 9.
  checkInvariants(draft);
  return draft;
}

export function runScenario(
  options: GameOptions,
  playerOrders: (state: GameState, scenario: ScenarioConfig) => Order[] = () => [],
): GameState {
  const scenario = scenarioConfig(options.scenarioId);
  let state = createGame(options);
  while (state.status === 'playing') state = resolveTurn(state, playerOrders(state, scenario));
  return state;
}
