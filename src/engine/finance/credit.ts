/**
 * FIN-01: whether, how much and at what rate. Only public figures: operating cash
 * flow, existing debt, the condition and sales of a company, an investor's
 * dividends, portfolio and record, and the prudent value of pledged shares. The
 * player's preview, the competitors and the engine use this one assessment.
 */
import type { Balance } from '../config/balance';
import { BANKS, type BankId, type BankRules } from '../config/finance';
import { firmConfig, worldOf } from '../config/world';
import { FULL_CONDITION } from '../maintenance';
import { clamp, sum, toQty } from '../resources';
import { isRunning } from '../contracts/books';
import { rescueNeed, restoredFlow } from '../debt/rescue';
import { profile } from '../corp/profile';
import { sharesOf } from '../shares';
import type { AccountId, Cents, FirmId, LoanPurpose, Pledge, Venture } from '../types';
import type { PublicView } from '../view';
import { bankSheet, claimsOf, debtOf, financeNet, weeklyInterest, weeklyService } from './books';

export type CreditContext = Pick<
  PublicView,
  'balanceVersion' | 'turn' | 'accounts' | 'shares' | 'firms' | 'valuationHistory' | 'ventures' | 'companies' | 'finance' | 'contracts'
> & { economy?: PublicView['economy'] };

export interface CreditRequest {
  borrower: AccountId;
  amount: Cents;
  term: number;
  purpose: LoanPurpose;
  collateral: Pledge[];
}

export interface CreditDecision {
  approved: boolean;
  /** The most that would be lent on these terms. */
  max: Cents;
  rate: number;
  grace: number;
  /** First full instalment: principal and interest of a week. */
  weekly: Cents;
  /** Stressed weekly cash flow over all debt service with this loan. */
  cover: number;
  /** 0 = safest, 1 = riskiest. */
  risk: number;
  collateralValue: Cents;
  /** Why it is refused or limited. */
  reasons: string[];
}

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;
const last = <T>(items: T[]): T => items[items.length - 1];

export const isBank = (id: AccountId): id is BankId => (BANKS as string[]).includes(id);

/** Weekly swing of a company's valuation per share over the last quarter. */
function volatility(view: CreditContext, firmId: FirmId): number {
  const prices = view.valuationHistory.slice(-14).flatMap((v) => (v[firmId] ? [v[firmId].price] : []));
  if (prices.length < 4) return 0.03;
  const moves = prices.slice(1).map((p, i) => p / Math.max(1, prices[i]) - 1);
  const mean = sum(moves) / moves.length;
  return Math.sqrt(sum(moves.map((m) => (m - mean) * (m - mean))) / moves.length);
}

/** Share of the valuation a lender counts when shares are pledged. */
export function haircut(balance: Balance, view: CreditContext, firmId: FirmId): number {
  const rules = balance.finance!.haircut;
  const base = clamp(rules.base - rules.volatility * volatility(view, firmId), rules.min, rules.max);
  return view.firms[firmId]?.listed === false ? base * rules.private : base;
}

export function collateralValue(balance: Balance, view: CreditContext, collateral: Pledge[]): Cents {
  const values = last(view.valuationHistory);
  return sum(collateral.map((p) => (view.firms[p.firmId] ? Math.round(p.shares * (values[p.firmId]?.price ?? 0) * haircut(balance, view, p.firmId)) : 0)));
}

export const graceFor = (purpose: LoanPurpose, term: number, venture?: Venture): number => {
  // A building site repays only after the start: interest alone until then and a month more.
  if (venture) return Math.min(term - 4, Math.max(0, (venture.project?.weeks ?? 12) - (venture.project?.progress ?? 0)) + 4);
  return purpose === 'investment' ? Math.min(8, Math.floor(term / 4)) : 0;
};

/** What a bank can still lend this borrower, and what holds it back. */
export function bankRoom(balance: Balance, view: CreditContext, bank: BankId, borrower: AccountId, term: number): { max: Cents; limit: string } {
  const rules = balance.finance!.banks[bank];
  const sheet = bankSheet(view, bank);
  if (view.finance!.banks[bank].insolvent || sheet.equity <= 0) return { max: 0, limit: 'instytucja jest niewypłacalna' };
  const own = claimsOf(view, bank);
  const lent = sum(own.map((l) => l.outstanding));
  const limits: [Cents, string][] = [
    [sheet.cash - rules.minCash - Math.round(rules.liquidity * sheet.deposits) - sheet.dueSoon, 'płynność instytucji (rezerwy i zapadające depozyty)'],
    [Math.round(rules.leverage * sheet.equity) - lent, 'limit wszystkich kredytów wobec kapitału instytucji'],
    // Long loans need money that stays: capital and a larger part of the deposits for short ones.
    [sheet.equity + Math.round((term > 26 ? 0.7 : 0.9) * sheet.deposits) - lent, 'niedopasowanie terminów: za mało trwałego finansowania'],
    [Math.round(rules.singleName * sheet.equity) - sum(own.filter((l) => l.borrower === borrower).map((l) => l.outstanding)), 'limit na jednego dłużnika'],
  ];
  const sector = view.firms[borrower] || view.ventures?.some((v) => v.id === borrower) ? firmConfig(borrower).sector : undefined;
  if (sector) {
    const exposed = sum(own.filter((l) => (view.firms[l.borrower] ? firmConfig(l.borrower).sector === sector : false)).map((l) => l.outstanding));
    limits.push([Math.round(rules.sector * sheet.equity) - exposed, 'limit na jeden sektor']);
  }
  const [max, limit] = limits.sort((a, b) => a[0] - b[0])[0];
  return { max: Math.max(0, max), limit };
}

/** Largest principal whose weekly service stays within `room`. */
const affordable = (room: Cents, term: number, grace: number, rate: number): Cents =>
  room <= 0 ? 0 : Math.floor(room / (1 / Math.max(1, term - grace) + rate / 52));

interface Judgement {
  risk: number;
  /** Stressed weekly cash flow available for debt. */
  flow: Cents;
  /** Largest amount by balance-sheet rules, and the rule. */
  cap: Cents;
  capRule: string;
  refuse: string[];
  cover: number;
  grace: number;
}

function judgeFirm(balance: Balance, view: CreditContext, rules: BankRules, request: CreditRequest): Judgement {
  const firm = view.firms[request.borrower];
  const values = last(view.valuationHistory)[request.borrower];
  const reports = firm.reports.slice(-13);
  const refuse: string[] = [];
  const downturn = view.economy?.phase === 'recession';
  const recent = firm.reports.slice(-8);
  const earned = recent.length ? Math.round(sum(recent.map((r) => r.ebitda)) / recent.length) : 0;
  const stress = balance.finance!.stress - (downturn ? 0.1 : 0);
  // FIN-05: orders already agreed make income steadier; they are no money and no collateral.
  const agreed = contractOutlook(balance, view, request.borrower);
  const flow = Math.max(0, Math.round(Math.min(values.normalizedEbitda, earned) * Math.min(0.85, stress + 0.08 * agreed.secured)));
  const collateral = collateralValue(balance, view, request.collateral);
  if (firm.arrears > 0 && !(rules.rescues && request.purpose === 'liquidity')) refuse.push('spółka zalega z płatnościami');
  if (reports.length < 8 && collateral < 1.25 * request.amount) {
    refuse.push(`brak historii działalności (${reports.length} tyg.): potrzebne zabezpieczenie o ostrożnej wartości co najmniej 125% kredytu`);
  }
  const losing = reports.length ? reports.filter((r) => r.ebitda < 0).length / reports.length : 1;
  const capacity = sum(reports.map((r) => r.capacity));
  const use = capacity > 0 ? sum(reports.map((r) => r.output)) / capacity : 0;
  let risk = 0.15 + 0.5 * losing;
  risk += Math.max(0, 0.9 - firm.condition / FULL_CONDITION);
  if (use < 0.7) risk += 0.15;
  if (downturn) risk += 0.15;
  else if (view.economy?.phase === 'slowdown') risk += 0.07;
  if (reports.length < 26) risk += 0.12;
  if (firm.arrears > 0) risk += 0.25;
  risk += agreed.risk;
  // Prepayments, refunds and penalties owed under contracts count like other debt.
  const debt = debtOf(view, request.borrower) + (firm.owed ?? 0);
  // A loan backed by pledged shares may go beyond what the company alone would carry.
  const cap = Math.round(rules.firmDebt * values.enterpriseValue) - debt + Math.round(0.5 * collateral);
  const room = Math.floor(flow / rules.firmCover) - weeklyService(view, request.borrower);
  const grace = graceFor(request.purpose, request.term);
  const service = weeklyService(view, request.borrower) + Math.ceil(request.amount / Math.max(1, request.term - grace)) + weeklyInterest(request.amount, rules.baseRate);
  return {
    risk, flow, refuse, grace, cover: service > 0 ? flow / service : 0,
    cap: Math.min(cap, affordable(room, request.term, grace, rules.baseRate + rules.riskSpread * clamp(risk, 0, 1))),
    capRule: cap < affordable(room, request.term, grace, rules.baseRate + rules.riskSpread * clamp(risk, 0, 1))
      ? `dług spółki może sięgać ${Math.round(rules.firmDebt * 100)}% wartości przedsiębiorstwa`
      : `przepływy operacyjne po stresie (${money(flow)} tyg.) muszą pokrywać raty ${rules.firmCover.toFixed(2)} razy`,
  };
}

/**
 * FIN-05: what public contract facts say about a company: the share of its capacity
 * sold to sound buyers, and the risk of concentration, failing partners and failures.
 */
export function contractOutlook(balance: Balance, view: CreditContext, firmId: FirmId): { secured: number; risk: number } {
  const book = balance.contracts ? view.contracts : undefined;
  if (!book) return { secured: 0, risk: 0 };
  const capacity = toQty(profile(balance, view.firms[firmId]).units);
  const sales = book.contracts.filter((c) => c.seller === firmId && isRunning(c) && c.end > view.turn);
  const sound = (id: FirmId) => view.firms[id] !== undefined && view.firms[id].arrears === 0;
  const secured = Math.min(1, sum(sales.filter((c) => sound(c.buyer) && c.buyerStrikes === 0).map((c) => c.weekly)) / Math.max(1, capacity));
  const buyers: Record<string, number> = {};
  for (const c of sales) buyers[c.buyer] = (buyers[c.buyer] ?? 0) + c.weekly;
  let risk = -0.08 * secured;
  if (Math.max(0, ...Object.values(buyers)) > 0.5 * capacity) risk += 0.05;
  if (sales.some((c) => !sound(c.buyer) || c.buyerStrikes > 0)) risk += 0.08;
  if (sales.some((c) => c.sellerStrikes > 0)) risk += 0.05;
  return { secured, risk };
}

/**
 * FIN-07: rescue finance. The same risk as any loan, plus the trouble itself; only
 * for an identified need, only if the restored company could repay or the pledges
 * cover it, and never a way past a default, which needs restructuring.
 */
function judgeRescue(balance: Balance, view: CreditContext, rules: BankRules, request: CreditRequest, bank: boolean): Judgement {
  const ordinary = judgeFirm(balance, view, rules, request);
  const firm = view.firms[request.borrower];
  const values = last(view.valuationHistory)[request.borrower];
  const need = rescueNeed(balance, view, request.borrower);
  const refuse: string[] = [];
  const collateral = collateralValue(balance, view, request.collateral);
  if (need.total <= 0) refuse.push('spółka nie potrzebuje finansowania ratunkowego — to zwykły kredyt');
  if (bank && !rules.rescues) refuse.push('instytucja nie finansuje ratowania spółek');
  const flow = Math.round(restoredFlow(firm, values.normalizedEbitda) * balance.finance!.stress);
  const grace = graceFor(request.purpose, request.term);
  const risk = ordinary.risk + 0.15;
  const room = Math.floor(flow) - weeklyService(view, request.borrower);
  const rate = rules.baseRate + rules.riskSpread * clamp(risk, 0, 1);
  const byIncome = affordable(room, request.term, grace, rate);
  const byPledge = Math.round(0.8 * collateral);
  const byNeed = Math.round(balance.debt!.rescueCover * need.total);
  const repay = Math.max(byIncome, byPledge);
  const cap = Math.min(byNeed, repay);
  if (need.total > 0 && repay <= 0) refuse.push('spłata nie jest ekonomicznie możliwa: potrzebne umorzenie lub restrukturyzacja (zapowiedziana na później)');
  const service = weeklyService(view, request.borrower) + Math.ceil(request.amount / Math.max(1, request.term - grace)) + weeklyInterest(request.amount, rules.baseRate);
  return {
    risk, flow, refuse, grace, cover: service > 0 ? flow / service : 0, cap,
    capRule: byNeed <= repay
      ? `finansowanie ratunkowe pokrywa najwyżej ${Math.round(balance.debt!.rescueCover * 100)}% rozpoznanej potrzeby (${money(need.total)})`
      : 'więcej nie dałoby się spłacić z dochodów po przywróceniu działalności ani z zabezpieczenia',
  };
}

/** A company still being built: own money first, real collateral, repayment after the start. */
function judgeVenture(balance: Balance, view: CreditContext, rules: BankRules, request: CreditRequest, venture: Venture): Judgement {
  const refuse: string[] = [];
  const raised = venture.issued * venture.sharePrice;
  const collateral = collateralValue(balance, view, request.collateral);
  if (venture.status !== 'building') refuse.push('finansowana jest tylko budowa po zebraniu kapitału założycielskiego');
  if (collateral < 1.25 * request.amount) refuse.push('budowa wymaga zabezpieczenia udziałami o ostrożnej wartości co najmniej 125% kredytu');
  const grace = graceFor(request.purpose, request.term, venture);
  const cap = Math.round(0.6 * raised) - debtOf(view, venture.id);
  return {
    risk: rules.maxRisk < 0.7 ? 0.5 : 0.6, flow: 0, refuse, grace, cover: 0, cap,
    capRule: 'kredyt na budowę to najwyżej 60% wniesionego kapitału (wkład własny co najmniej 62%)',
  };
}

function judgeInvestor(balance: Balance, view: CreditContext, rules: BankRules, request: CreditRequest): Judgement {
  const values = last(view.valuationHistory);
  const refuse: string[] = [];
  let income = 0;
  let holdings = 0;
  let largest = 0;
  for (const { id } of worldOf(balance).firms) {
    const shares = view.shares[id]?.[request.borrower] ?? 0;
    if (!shares) continue;
    const firm = view.firms[id];
    const value = shares * values[id].price;
    holdings += value;
    largest = Math.max(largest, value);
    const reports = firm.reports.slice(-13);
    const issued = sharesOf(balance, firm);
    const paid = reports.length ? Math.round((shares * sum(reports.map((r) => r.dividends))) / reports.length / issued) : 0;
    // A young career has hardly any record of dividends: until half a year has passed a
    // lender also counts part of the holder's share of sustainable earnings.
    const lookThrough = firm.reports.length < 26 ? Math.round((0.4 * shares * Math.max(0, values[id].normalizedEbitda)) / issued) : 0;
    income += Math.max(paid, lookThrough);
  }
  for (const d of view.finance!.deposits) if (d.owner === request.borrower && d.status === 'active') income += weeklyInterest(d.amount, d.rate);
  for (const l of claimsOf(view, request.borrower)) if (l.status === 'active') income += weeklyInterest(l.outstanding, l.rate);
  const worth = view.accounts[request.borrower] + holdings + financeNet(view, request.borrower);
  const debt = debtOf(view, request.borrower);
  const stress = balance.finance!.stress - (view.economy?.phase === 'recession' ? 0.1 : 0);
  const flow = Math.round(income * stress);
  const collateral = collateralValue(balance, view, request.collateral);
  if (!request.collateral.length) refuse.push('kredyt dla inwestora wymaga zastawu na udziałach');
  if (income <= 0) refuse.push('brak dochodów z udziałów i odsetek, z których można spłacać raty');
  const concentration = holdings > 0 ? largest / holdings : 1;
  let risk = 0.2 + (worth > 0 ? 0.5 * clamp((debt + request.amount) / worth, 0, 1) : 0.5);
  if (concentration > 0.4) risk += 0.15;
  risk += 2 * clamp(Math.max(0, ...request.collateral.map((p) => volatility(view, p.firmId))), 0, 0.1);
  if (view.economy?.phase === 'recession') risk += 0.1;
  const byCollateral = Math.round(rules.ltv * collateral);
  const byWorth = Math.round(rules.investorDebt * worth) - debt;
  const grace = 0;
  const service = weeklyService(view, request.borrower) + Math.ceil(request.amount / request.term) + weeklyInterest(request.amount, rules.baseRate);
  const byIncome = affordable(Math.floor(flow / rules.investorCover) - weeklyService(view, request.borrower), request.term, grace, rules.baseRate + rules.riskSpread * clamp(risk, 0, 1));
  const caps: [Cents, string][] = [
    [byCollateral, `najwyżej ${Math.round(rules.ltv * 100)}% ostrożnej wartości zastawu (${money(collateral)})`],
    [byWorth, `dług najwyżej ${Math.round(rules.investorDebt * 100)}% majątku netto`],
    [byIncome, `dochody po stresie (${money(flow)} tyg.) muszą pokrywać raty ${rules.investorCover.toFixed(2)} razy — dłuższy okres obniża ratę`],
  ];
  const [cap, capRule] = caps.sort((a, b) => a[0] - b[0])[0];
  return { risk, flow, refuse, grace, cover: service > 0 ? flow / service : 0, cap, capRule };
}

/** Assessment by a bank, or — for a private lender — by neutral rules and without bank limits. */
export function assessCredit(balance: Balance, view: CreditContext, request: CreditRequest, lender: AccountId): CreditDecision {
  const finance = balance.finance!;
  const bank = isBank(lender) ? lender : undefined;
  const rules = finance.banks[bank ?? 'sterlingCapital'];
  const venture = view.ventures?.find((v) => v.id === request.borrower && (v.status === 'building' || v.status === 'raising'));
  const judged = venture
    ? judgeVenture(balance, view, rules, request, venture)
    : view.firms[request.borrower]
      ? request.purpose === 'rescue' && balance.debt
        ? judgeRescue(balance, view, rules, request, bank !== undefined)
        : judgeFirm(balance, view, rules, request)
      : judgeInvestor(balance, view, rules, request);
  const reasons = [...judged.refuse];
  const risk = clamp(judged.risk, 0, 1);
  const record = (view.finance?.loans ?? []).filter((l) => l.borrower === request.borrower);
  // A private lender may knowingly rescue a company that is late; a default needs restructuring.
  const lateAllowed = request.purpose === 'rescue' && balance.debt !== undefined && !bank;
  if (record.some((l) => (l.status === 'late' && !lateAllowed) || l.status === 'defaulted')) reasons.push('dłużnik ma zaległy lub niewykonany kredyt');
  else if (record.some((l) => l.status === 'closed' && view.turn - l.closed! <= 52)) reasons.push('w ostatnim roku egzekwowano jego zabezpieczenia');
  if (bank && risk > rules.maxRisk) reasons.push(`ryzyko ${Math.round(risk * 100)}% przekracza tolerancję instytucji (${Math.round(rules.maxRisk * 100)}%)`);
  if (!finance.loanTerms.includes(request.term)) reasons.push('niedostępny okres spłaty');

  const collateral = collateralValue(balance, view, request.collateral);
  const cover = request.amount > 0 ? collateral / request.amount : 0;
  let rate = rules.baseRate + rules.termPremium * (request.term / 104) + rules.riskSpread * risk - Math.min(0.04, 0.04 * cover);
  let max = Math.max(0, judged.cap);
  let rule = judged.capRule;
  if (bank) {
    const room = bankRoom(balance, view, bank, request.borrower, request.term);
    if (room.max < max) {
      max = room.max;
      rule = room.limit;
    }
    // Scarce funds are dearer, and savers have to be paid.
    const sheet = bankSheet(view, bank);
    const used = sheet.loans / Math.max(1, sheet.equity + sheet.deposits);
    if (used > 0.75) rate += 0.04;
    rate += 0.3 * (sheet.deposits / Math.max(1, sheet.equity + sheet.deposits)) * rules.depositRates[52];
  }
  rate = Math.round(rate * 200) / 200;
  if (request.amount <= 0) reasons.push('podaj kwotę');
  else if (request.amount > max) reasons.push(max > 0 ? `można pożyczyć najwyżej ${money(max)}: ${rule}` : `nie można pożyczyć: ${rule}`);
  return {
    approved: reasons.length === 0,
    max,
    rate,
    grace: judged.grace,
    weekly: Math.ceil(request.amount / Math.max(1, request.term - judged.grace)) + weeklyInterest(request.amount, rate),
    cover: judged.cover,
    risk,
    collateralValue: collateral,
    reasons,
  };
}

/** The cheapest bank that approves the request, if any. */
export function bestBank(balance: Balance, view: CreditContext, request: CreditRequest): { bank: BankId; decision: CreditDecision } | undefined {
  return BANKS.map((bank) => ({ bank, decision: assessCredit(balance, view, request, bank) }))
    .filter((x) => x.decision.approved)
    .sort((a, b) => a.decision.rate - b.decision.rate || a.bank.localeCompare(b.bank))[0];
}

/** The most any bank lends on these terms, with the bank that does. */
export function mostCredit(balance: Balance, view: CreditContext, request: CreditRequest): { bank: BankId; amount: Cents; rate: number } | undefined {
  let best: { bank: BankId; amount: Cents; rate: number } | undefined;
  for (const bank of BANKS) {
    let amount = assessCredit(balance, view, request, bank).max;
    for (let i = 0; i < 4 && amount > 0; i++) {
      const decision = assessCredit(balance, view, { ...request, amount }, bank);
      if (decision.approved) {
        if (!best || amount > best.amount) best = { bank, amount, rate: decision.rate };
        break;
      }
      amount = Math.floor(Math.min(amount * 0.9, decision.max));
    }
  }
  return best;
}

/** Deposit rate a bank offers for a term today: dearer when its money is in use. */
export function depositRate(balance: Balance, view: CreditContext, bank: BankId, term: number): number {
  const rules = balance.finance!.banks[bank];
  const sheet = bankSheet(view, bank);
  const used = clamp(sheet.loans / Math.max(1, sheet.equity + sheet.deposits), 0, 1);
  // Money a bank cannot lend earns little: it would pay savers out of its own capital.
  return Math.max(0.005, Math.round(rules.depositRates[term] * (0.15 + 1.05 * used) * 200) / 200);
}

/** New savings a bank accepts now: it takes money it can put to work. */
export function depositRoom(balance: Balance, view: CreditContext, bank: BankId): Cents {
  const rules = balance.finance!.banks[bank];
  const sheet = bankSheet(view, bank);
  if (view.finance!.banks[bank].insolvent || sheet.equity <= 0) return 0;
  return Math.max(0, Math.round(rules.depositRoom * sheet.equity + 1.2 * sheet.loans) - sheet.deposits);
}

