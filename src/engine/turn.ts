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
import { decide } from './ai/decide';
import { BALANCE, firmConfig } from './config/balance';
import { scenarioConfig, type ScenarioConfig } from './config/scenarios';
import { bookEquity, firmResult, inventoryValue, openingPpe } from './companies';
import { finalDemand } from './demand';
import { dividendPerShare } from './dividends';
import { activeEvents, scriptedNews, usableCapacity } from './events';
import { settleTrades } from './exchange';
import { arrearsNews, controlNews, explainShortages, marketNews, policyNews } from './intelligence';
import { checkInvariants } from './invariants';
import { transfer } from './ledger';
import { marketPressure, nextQuote } from './market';
import { checkOrders } from './orders';
import { hashString } from './random';
import { controllerOf } from './ownership';
import { solveProduction } from './production';
import { wealthSnapshot } from './scoring';
import { buildSnapshot } from './snapshot';
import {
  INVESTOR_IDS,
  SECTOR_IDS,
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
  type Valuation,
} from './types';
import { valueFirm } from './valuation';
import { publicView } from './view';

export const SCHEMA_VERSION = 1;

export const DEFAULT_POLICY: FirmPolicy = { dividend: 'standard', outputLimitPct: 100 };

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

function sectorPrices(): BySector<Cents> {
  return Object.fromEntries(SECTOR_IDS.map((s) => [s, BALANCE.sectors[s].basePrice])) as BySector<Cents>;
}

export function createGame(options: { scenarioId: string; seed: string }): GameState {
  const scenario = scenarioConfig(options.scenarioId);
  const accounts: Record<AccountId, Cents> = {};
  for (const id of INVESTOR_IDS) {
    accounts[id] = scenario.investors.includes(id) ? BALANCE.accounts.investor : 0;
  }
  for (const id of SYSTEM_ACCOUNT_IDS) accounts[id] = BALANCE.accounts.system[id];
  for (const firm of BALANCE.firms) accounts[firm.id] = BALANCE.sectors[firm.sector].openingCash;

  const prices = sectorPrices();
  const firms: Record<FirmId, FirmState> = {};
  for (const { id } of BALANCE.firms) {
    firms[id] = {
      id,
      ppe: openingPpe(id),
      arrears: 0,
      inventory: {},
      policy: { ...DEFAULT_POLICY },
      controller: null,
      reports: [],
      ebitdaHistory: [],
    };
  }

  // Opening earnings estimate: one undisturbed week at base prices.
  const list = Object.values(firms);
  const baseline = solveProduction(
    buildSnapshot({
      firms: list,
      accounts,
      prices,
      capacity: Object.fromEntries(list.map((f) => [f.id, usableCapacity(f.id, 100, { ...scenario, events: [] }, 1)])),
      demand: finalDemand(prices, scenario),
      storageEnabled: scenario.storageEnabled,
    }),
  );
  for (const firm of list) {
    const { ebitda } = firmResult(firm, baseline.firms[firm.id], baseline.flows, scenario.storageEnabled);
    firm.ebitdaHistory = Array.from({ length: BALANCE.valuation.ebitdaWindow }, () => ebitda);
  }

  const valuations: Record<FirmId, Valuation> = {};
  for (const firm of list) valuations[firm.id] = valueFirm(firm, accounts[firm.id]);

  const state: GameState = {
    schemaVersion: SCHEMA_VERSION,
    balanceVersion: BALANCE.version,
    scenarioId: scenario.id,
    seed: options.seed,
    turn: 1,
    status: 'playing',
    openingAccounts: { ...accounts },
    accounts,
    ledger: [],
    firms,
    shares: Object.fromEntries(
      BALANCE.firms.map((f) => [f.id, { marketFund: BALANCE.market.sharesPerFirm }]),
    ),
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
    const judgement = String(hashString(`${state.seed}\u001fjudgement\u001f${investorId}`));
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

  const draft = clone(state);
  const turn = draft.turn;
  Object.assign(draft.aiMemory, memories);

  // 3. Management policies.
  for (const { order } of intents) {
    if (order.type === 'policy') {
      draft.firms[order.firmId].policy = {
        dividend: order.dividend,
        outputLimitPct: order.outputLimitPct,
      };
    }
  }

  // 4. Trades.
  const fills = settleTrades(draft, intents);
  const volume: Record<FirmId, number> = Object.fromEntries(BALANCE.firms.map((f) => [f.id, 0]));
  for (const fill of fills) volume[fill.order.firmId] += fill.shares;
  draft.volumeHistory.push(volume);
  for (const intent of intents) {
    const record: DecisionRecord = { turn, ...intent };
    if (intent.order.type !== 'policy') {
      const fill = fills.find((f) => f.investorId === intent.investorId && f.order === intent.order);
      record.filledShares = fill?.shares ?? 0;
      record.amount = fill?.amount ?? 0;
    }
    draft.decisions.push(record);
  }

  // 5. Production and goods.
  const list = BALANCE.firms.map((f) => draft.firms[f.id]);
  const capacity: Record<FirmId, Qty> = {};
  for (const firm of list) {
    capacity[firm.id] = usableCapacity(firm.id, firm.policy.outputLimitPct, scenario, turn);
  }
  const openingPrices = draft.prices;
  const solution = solveProduction(
    buildSnapshot({
      firms: list,
      accounts: draft.accounts,
      prices: openingPrices,
      capacity,
      demand: finalDemand(openingPrices, scenario, { seed: draft.seed, turn }),
      storageEnabled: scenario.storageEnabled,
    }),
  );

  const pay = (
    from: AccountId,
    to: AccountId,
    amount: Cents,
    reason: 'goods' | 'wages' | 'fixedCosts' | 'arrears' | 'dividend',
    extra: { ref: string; firmId?: FirmId; sector?: SectorId; qty?: Qty; shares?: number },
  ) => {
    if (amount > 0) transfer(draft, { turn, from, to, amount, reason, ...extra });
  };

  for (const firm of list) {
    const plan = solution.firms[firm.id];
    pay(firm.id, 'external', plan.arrearsPaid, 'arrears', { ref: `T${turn}-arrears-${firm.id}`, firmId: firm.id });
    pay(firm.id, 'external', plan.fixedPaid, 'fixedCosts', { ref: `T${turn}-fixed-${firm.id}`, firmId: firm.id });
  }
  for (const flow of solution.flows) {
    pay(flow.buyer, flow.seller, flow.amount, 'goods', {
      ref: `T${turn}-goods-${flow.sector}-${flow.buyer}-${flow.seller}`,
      firmId: flow.seller,
      sector: flow.sector,
      qty: flow.qty,
    });
  }
  for (const firm of list) {
    pay(firm.id, 'households', solution.firms[firm.id].wages, 'wages', {
      ref: `T${turn}-wages-${firm.id}`,
      firmId: firm.id,
    });
  }

  // 6 & 7. Accounts and dividends.
  for (const firm of list) {
    const plan = solution.firms[firm.id];
    const result = firmResult(firm, plan, solution.flows, scenario.storageEnabled);
    const depreciation = Math.round(firm.ppe * BALANCE.accounting.depreciationRate);
    firm.inventory = result.inventory;
    firm.arrears += plan.fixedUnpaid - plan.arrearsPaid;
    firm.ppe -= depreciation;
    firm.ebitdaHistory.push(result.ebitda);

    let dividends = 0;
    if (scenario.dividendsEnabled) {
      const policy = firm.controller ? firm.policy.dividend : DEFAULT_POLICY.dividend;
      const perShare = dividendPerShare(
        firm.id,
        draft.accounts[firm.id],
        firm.arrears,
        openingPrices,
        policy,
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

    const sector = firmConfig(firm.id).sector;
    const cash = draft.accounts[firm.id];
    firm.reports.push({
      turn,
      capacity: capacity[firm.id],
      planned: plan.planned,
      output: plan.output,
      sold: plan.sold,
      salePrice: openingPrices[sector],
      limiting: plan.limiting,
      orders: plan.orders,
      received: plan.received,
      revenue: result.revenue,
      inputCost: result.inputCost,
      wages: result.wages,
      waste: result.waste,
      fixedCosts: result.fixedCosts,
      ebitda: result.ebitda,
      depreciation,
      netIncome: result.ebitda - depreciation,
      dividends,
      cash,
      inventoryValue: inventoryValue(firm.inventory),
      ppe: firm.ppe,
      arrears: firm.arrears,
      bookEquity: bookEquity(firm, cash),
    });
  }

  // 8. Quotes, valuations, control, news, ranking.
  const explanations = explainShortages(solution, activeEvents(scenario, turn), draft.firms);
  const prices = {} as BySector<Cents>;
  const sectorReports = {} as BySector<SectorReport>;
  for (const sector of SECTOR_IDS) {
    const flow = solution.sectors[sector];
    prices[sector] = nextQuote(openingPrices[sector], BALANCE.sectors[sector].basePrice, marketPressure(flow));
    sectorReports[sector] = {
      turn,
      ...flow,
      price: openingPrices[sector],
      nextPrice: prices[sector],
      ...explanations[sector],
    };
  }
  draft.prices = prices;
  draft.priceHistory.push(prices);
  draft.sectorReports.push(sectorReports);

  const controlChanges: Parameters<typeof controlNews>[1] = [];
  const valuations: Record<FirmId, Valuation> = {};
  for (const firm of list) {
    valuations[firm.id] = valueFirm(firm, draft.accounts[firm.id]);
    const controller = controllerOf(draft.shares[firm.id]);
    if (controller !== firm.controller) {
      controlChanges.push({ firmId: firm.id, from: firm.controller, to: controller });
      firm.controller = controller;
      firm.policy = { ...DEFAULT_POLICY };
    }
  }
  draft.valuationHistory.push(valuations);
  draft.news.push(
    ...scriptedNews(scenario, turn + 1),
    ...controlNews(turn, controlChanges),
    ...policyNews(turn, intents),
    ...marketNews(turn, sectorReports, openingPrices),
    ...arrearsNews(turn, draft.firms),
  );
  draft.wealthHistory.push(wealthSnapshot(draft, turn));
  draft.turn += 1;
  if (turn >= scenario.turns) draft.status = 'finished';

  // 9.
  checkInvariants(draft);
  return draft;
}

export function runScenario(
  options: { scenarioId: string; seed: string },
  playerOrders: (state: GameState, scenario: ScenarioConfig) => Order[] = () => [],
): GameState {
  const scenario = scenarioConfig(options.scenarioId);
  let state = createGame(options);
  while (state.status === 'playing') state = resolveTurn(state, playerOrders(state, scenario));
  return state;
}
