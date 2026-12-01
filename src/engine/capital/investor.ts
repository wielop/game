/**
 * How a computer investor values shares, trades and negotiates. Everything comes
 * from the public view; character changes the judgement, not the information.
 */
import { planEnterprise } from '../ai/enterprise';
import { planCredit } from '../ai/finance';
import { planDebt } from '../ai/debt';
import { financeNet, weeklyService } from '../finance/books';
import type { Assessment } from '../ai/decide';
import { controlNeeded, shareScale, sharesOf } from '../shares';
import { hashString } from '../random';
import { PERSONALITIES, type AiInvestorId, type Personality } from '../ai/personalities';
import { balanceOf } from '../config/versions';
import { firmConfig, worldOf } from '../config/world';
import { holding } from '../exchange';
import { checkOrders } from '../orders';
import { clamp, sum } from '../resources';
import type { AiMemory, Cents, FirmId, InvestorId, Order, StandingOffer } from '../types';
import type { PublicView } from '../view';
import type { Answer } from './settle';

/** Idle cash earns nothing, so a share is worth a little more than its valuation to a buyer. */
const INVEST_PREMIUM = 0.1;
/** Premium asked for shares an investor is content to keep. */
const KEEP_PREMIUM = 0.1;
const OFFER_COOLDOWN = 6;

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;
const percent = (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`;

const valueOfFirm = (view: PublicView, id: FirmId) => view.valuationHistory[view.valuationHistory.length - 1][id].price;

/** A view never changes, so each investor's worth is added up once per view. */
const worths = new WeakMap<PublicView, Map<InvestorId, Cents>>();

export function netWorth(view: PublicView, investorId: InvestorId): Cents {
  let known = worths.get(view);
  if (!known) worths.set(view, (known = new Map()));
  let worth = known.get(investorId);
  if (worth === undefined) {
    worth = view.accounts[investorId] ?? 0;
    for (const id in view.firms) {
      const shares = holding(view, id, investorId);
      if (shares !== 0) worth += shares * valueOfFirm(view, id);
    }
    // FIN-01: savings and claims add to it, debts come off.
    worth += financeNet(view, investorId);
    known.set(investorId, worth);
  }
  return worth;
}

/** Expected return of each company relative to the typical one, bounded. */
function relativeOutlook(assessment: Assessment): Record<FirmId, number> {
  const ids = Object.keys(assessment.outlook);
  const sorted = ids.map((id) => assessment.outlook[id].expected).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return Object.fromEntries(ids.map((id) => [id, clamp(0.5 * (assessment.outlook[id].expected - median), -0.12, 0.12)]));
}

function strategic(view: PublicView, p: Personality, investorId: InvestorId, id: FirmId): number {
  const preferred = p.preferredSectors.includes(firmConfig(id).sector);
  const owned = holding(view, id, investorId);
  let value = preferred ? 0.02 * p.weights.strategic : 0;
  if (p.seeksControl && preferred && owned >= 20) value += 0.08;
  // The bargain hunter likes what has just fallen.
  const history = view.valuationHistory.slice(-6).map((v) => v[id].price);
  const peak = Math.max(...history);
  if (peak > 0 && history[history.length - 1] < 0.93 * peak) value += 0.03 * p.weights.dip;
  return value;
}

export function planMarket(
  view: PublicView,
  investorId: InvestorId,
  assessment: Assessment,
  previous: AiMemory,
  next: AiMemory,
  /** Orders already decided (management) that stay in the plan. */
  taken: { order: Order; reason: string }[],
): { order: Order; reason: string }[] {
  const p = PERSONALITIES[investorId as AiInvestorId];
  const balance = balanceOf(view);
  const rules = balance.exchange!;
  const wealth = Math.max(1, netWorth(view, investorId));
  // Companies differ in shares in existence: control and block sizes follow them.
  const controlOf = (id: FirmId) => controlNeeded(balance, view.firms[id]);
  const scaled = (id: FirmId, shares: number) => Math.round(shares * shareScale(balance, view.firms[id]));
  const cash = view.accounts[investorId];
  // FIN-01: the coming instalments are not money to invest.
  const reserve = wealth * (next.mode === 'defensive' ? p.defensiveReserve : p.reserve) + 8 * weeklyService(view, investorId);
  const rel = relativeOutlook(assessment);
  const decisions = [...taken];
  const trading = new Set<FirmId>();
  const add = (order: Order, reason: string): boolean => {
    if (!checkOrders(view, investorId, [...decisions.map((d) => d.order), order]).ok) return false;
    decisions.push({ order, reason });
    return true;
  };
  const mine = (id: FirmId) => holding(view, id, investorId);
  const recently = (record: Record<FirmId, number>, id: FirmId, weeks: number) => view.turn - (record[id] ?? -99) <= weeks;

  if (balance.ventures) {
    // Answers to bids announced last week, judged like a block offer for the whole holding.
    for (const tender of view.tenders ?? []) {
      if (tender.status !== 'open' || tender.made >= view.turn || tender.bidder === investorId) continue;
      if (tender.holders && !tender.holders.includes(investorId)) continue;
      const owned = mine(tender.firmId);
      if (owned === 0 || trading.has(tender.firmId)) continue;
      const answer = answerOffer(view, { from: tender.bidder, to: investorId, firmId: tender.firmId, side: 'buy', shares: owned, price: tender.price } as StandingOffer, assessment);
      // A price near what it asks tempts it to part with half.
      const shares = answer.decision === 'accept' ? owned : answer.decision === 'counter' && answer.price && tender.price >= 0.94 * answer.price ? Math.ceil(owned / 2) : 0;
      if (shares === 0) continue;
      const order: Order = { type: 'tender-reply', firmId: tender.firmId, tenderId: tender.id, shares };
      if (add(order, `Odpowiada na wezwanie: sprzedaje ${shares} ud. ${firmConfig(tender.firmId).name} po ${money(tender.price)}.`)) trading.add(tender.firmId);
    }
  }

  // One block offer at most: the controller-to-be buys the missing part, the hunter buys from the cash-strapped.
  const offerTargets = worldOf(balance).firms.flatMap((f) => {
    const value = valueOfFirm(view, f.id);
    if (value <= 0 || recently(previous.lastBuy, `offer:${f.id}`, OFFER_COOLDOWN)) return [];
    return view.investors
      .filter((other) => other !== investorId)
      .flatMap((other) => {
        const theirs = holding(view, f.id, other);
        const need = controlOf(f.id) - mine(f.id);
        const wanted = p.anyTarget || p.preferredSectors.includes(f.sector);
        // Where bids to all shareholders exist, control is sought through them (below).
        if (!balance.ventures && p.seeksControl && wanted && mine(f.id) >= (p.offerFrom ?? 28) && need > 0 && theirs >= need) {
          const premium = p.offerPremium ?? 1.2;
          const price = Math.round(value * premium);
          return [{ firmId: f.id, other, shares: need, price, rank: 2, why: `Brakuje mu ${need} udziałów do kontroli; oferuje premię ${Math.round((premium - 1) * 100)}%.` }];
        }
        const short = view.accounts[other] < 0.08 * netWorth(view, other);
        if (p.weights.dip > 0.5 && short && theirs >= scaled(f.id, 8) && rel[f.id] > 0) {
          const price = Math.round(value * 0.96);
          return [{ firmId: f.id, other, shares: Math.min(scaled(f.id, 15), theirs), price, rank: 1, why: 'Kontrahent ma mało gotówki; proponuje cenę poniżej wyceny.' }];
        }
        return [];
      });
  }).sort((a, b) => b.rank - a.rank || rel[b.firmId] - rel[a.firmId] || a.firmId.localeCompare(b.firmId));
  for (const t of offerTargets) {
    if (t.shares * t.price > cash - reserve * 0.5) continue;
    const order: Order = { type: 'offer', firmId: t.firmId, side: 'buy', counterparty: t.other, shares: t.shares, price: t.price };
    if (add(order, `Składa ofertę na ${t.shares} ud. ${firmConfig(t.firmId).name} po ${money(t.price)}. ${t.why}`)) {
      next.lastBuy[`offer:${t.firmId}`] = view.turn;
      trading.add(t.firmId);
      break;
    }
  }
  // Selling a block: to raise cash, to leave a weakening company or to cash in on a modernisation.
  if (balance.corp && !decisions.some((d) => d.order.type === 'offer')) {
    const short = cash < 0.08 * wealth;
    const sales = worldOf(balance).firms.flatMap((f) => {
      const owned = mine(f.id);
      const value = valueOfFirm(view, f.id);
      const keeps = p.seeksControl && p.preferredSectors.includes(f.sector);
      if (owned < scaled(f.id, 10) || value <= 0 || owned >= controlOf(f.id) || keeps || trading.has(f.id)) return [];
      if (recently(previous.lastBuy, `offer:${f.id}`, OFFER_COOLDOWN) || recently(previous.lastBuy, f.id, 6)) return [];
      const modernised =
        p.weights.dip > 0.5 &&
        view.firms[f.id].corp?.projects.some((x) => x.status === 'completed' && view.turn - x.closed! <= 8) === true;
      const weak = rel[f.id] < -0.08;
      const heavy = (owned * value) / wealth > p.maxPosition;
      if (!short && !weak && !heavy && !modernised) return [];
      const price = Math.round(value * (short ? 1 : modernised ? 1.12 : 1.05));
      const buyers = view.investors
        .filter((other) => other !== investorId)
        .map((other) => {
          const theirs = holding(view, f.id, other);
          const wants = theirs >= scaled(f.id, 20) && theirs < controlOf(f.id) ? 1 : 0;
          return { other, wants, cash: view.accounts[other] };
        })
        .sort((a, b) => b.wants - a.wants || b.cash - a.cash || a.other.localeCompare(b.other));
      const shares = Math.min(scaled(f.id, 15), Math.ceil(owned / 2));
      const buyer = buyers.find((b) => b.cash >= shares * price);
      if (!buyer) return [];
      const why = short ? 'potrzebuje gotówki' : modernised ? 'realizuje zysk po modernizacji' : weak ? 'zmienia strategię' : 'zmniejsza zbyt dużą pozycję';
      return [{ firm: f, buyer: buyer.other, shares, price, why, urgency: (short ? 2 : 0) + (weak ? 1 : 0) - rel[f.id] }];
    }).sort((a, b) => b.urgency - a.urgency || a.firm.id.localeCompare(b.firm.id));
    for (const sale of sales) {
      const order: Order = { type: 'offer', firmId: sale.firm.id, side: 'sell', counterparty: sale.buyer, shares: sale.shares, price: sale.price };
      if (add(order, `Proponuje sprzedaż ${sale.shares} ud. ${sale.firm.name} po ${money(sale.price)}: ${sale.why}.`)) {
        next.lastBuy[`offer:${sale.firm.id}`] = view.turn;
        trading.add(sale.firm.id);
        break;
      }
    }
  }

  if (balance.ventures) {
    // One bid at most: a company the investor already owns much of, for the missing control.
    const targets = worldOf(balance).firms
      .flatMap((f) => {
        const owned = mine(f.id);
        const need = controlOf(f.id) - owned;
        const value = valueOfFirm(view, f.id);
        const wanted = p.anyTarget || p.preferredSectors.includes(f.sector);
        if (!p.seeksControl || !wanted || need <= 0 || value <= 0 || owned < scaled(f.id, p.offerFrom ?? 28) || trading.has(f.id)) return [];
        if (recently(previous.lastBuy, `tender:${f.id}`, OFFER_COOLDOWN * 2) || view.tenders?.some((t) => t.status === 'open' && t.firmId === f.id)) return [];
        const price = Math.round(value * (p.offerPremium ?? 1.18));
        const shares = Math.min(sharesOf(balance, view.firms[f.id]) - owned, need + scaled(f.id, 5));
        return [{ f, need, shares, price, value }];
      })
      .filter((t) => t.shares * t.price <= cash - reserve * 0.5)
      .sort((a, b) => rel[b.f.id] - rel[a.f.id] || a.f.id.localeCompare(b.f.id));
    const target = targets[0];
    if (target) {
      const order: Order = { type: 'tender', firmId: target.f.id, price: target.price, minShares: target.need, shares: target.shares, requireControl: true };
      if (add(order, `Ogłasza wezwanie na ${target.shares} ud. ${target.f.name} po ${money(target.price)} (premia ${percent(target.price / target.value - 1)}), by przejąć kontrolę.`)) {
        next.lastBuy[`tender:${target.f.id}`] = view.turn;
        trading.add(target.f.id);
      }
    }
  }

  const promised = sum(decisions.map((d) => (d.order.type === 'tender' || (d.order.type === 'offer' && d.order.side === 'buy') ? d.order.shares * d.order.price : 0)));

  // Answers to offers addressed to this investor (counter offers included).
  for (const offer of view.market?.offers ?? []) {
    if (offer.to !== investorId) continue;
    const answer = answerOffer(view, offer, assessment);
    const accept = answer.decision === 'accept';
    const reply: Order = { type: 'reply', firmId: offer.firmId, offerId: offer.id, accept };
    if (add(reply, `${accept ? 'Przyjmuje' : 'Odrzuca'} ofertę na ${offer.shares} ud. ${firmConfig(offer.firmId).name}: ${answer.note}`) && accept) {
      trading.add(offer.firmId);
    }
  }

  // Sales: urgent exits just below value, otherwise patient asks well above it.
  const cashShort = cash < wealth * 0.05;
  for (const { id, name } of worldOf(balance).firms) {
    const owned = mine(id);
    const value = valueOfFirm(view, id);
    if (owned === 0 || value <= 0 || trading.has(id) || recently(previous.lastBuy, id, 3)) continue;
    const outlook = assessment.outlook[id];
    const overweight = (owned * value) / wealth > p.maxPosition;
    const controls = owned >= controlOf(id);
    const keeps = p.seeksControl && p.preferredSectors.includes(firmConfig(id).sector);
    const bad = rel[id] < (p.exitBelow ?? -0.08) || outlook.expected < p.hurdle;
    if ((bad && !keeps) || (overweight && !p.seeksControl) || (cashShort && rel[id] < 0 && !controls)) {
      const shares = Math.max(1, Math.min(scaled(id, 15), Math.ceil(owned / (bad ? 2 : 4))));
      const limit = Math.round(value * (0.97 + Math.max(0, rel[id])));
      if (add({ type: 'sell', firmId: id, shares, limit }, `Sprzedaje do ${shares} ud. ${name} od ${money(limit)}: ${bad ? `słabsze perspektywy (${percent(outlook.expected)})` : overweight ? 'za duża pozycja' : 'potrzebuje gotówki'}.`)) {
        next.lastSell[id] = view.turn;
        trading.add(id);
      }
    } else if (!controls && !keeps && holding(view, id, 'marketFund') < rules.fund.askSize) {
      // Willing to sell, but only at a premium; nobody has to take it.
      const shares = Math.max(1, Math.min(scaled(id, 6), Math.ceil(owned / 5)));
      const limit = Math.round(value * (1 + KEEP_PREMIUM + Math.max(0, rel[id])));
      if (add({ type: 'sell', firmId: id, shares, limit }, `Gotów sprzedać ${shares} ud. ${name}, ale nie taniej niż ${money(limit)}.`)) trading.add(id);
    }
  }

  // WORLD-02: new companies, founding rounds and share offerings compete for the same money.
  const enterprise = planEnterprise(
    view, investorId, p,
    Math.max(0, cash - reserve - sum(decisions.map((d) => (d.order.type === 'tender' || (d.order.type === 'offer' && d.order.side === 'buy') ? d.order.shares * d.order.price : 0)))),
    add,
  );
  // FIN-01: debt, savings and lending, from what is not yet committed.
  // FIN-07: claims offered for sale are weighed before money goes into term savings.
  const claims = planDebt(balance, view, investorId, p, assessment, { cash, reserve, wealth, committed: promised + enterprise }, add);
  const credit = planCredit(balance, view, investorId, p, assessment, { cash, reserve, wealth, committed: promised + enterprise + claims }, add);
  // Purchases: the most attractive first, while spare cash lasts.
  const accepted = sum(
    decisions.map((d) => {
      if (d.order.type !== 'reply' || !d.order.accept) return 0;
      const id = d.order.offerId;
      const offer = view.market!.offers.find((o) => o.id === id)!;
      return offer.side === 'sell' ? offer.shares * offer.price : 0;
    }),
  );
  let budget = Math.max(0, cash - reserve - promised - accepted - enterprise - credit - claims);
  // Money piling up makes any reasonable return worth paying a little more for.
  const eager = cash > Math.max(2 * reserve, 0.2 * wealth) ? 0.04 : 0;
  // Nobody follows everything: a competitor looks at its own watch list first.
  const unwatched = (investor: string, firm: string, known: boolean): number => {
    const watch = balance.ai.watch;
    if (!watch || known) return 0;
    return hashString(`${p.like ?? investor}\u001f${firm}`) % 100 < watch.share * 100 ? 0 : watch.penalty;
  };
  const ranked = worldOf(balance).firms.map((f) => {
    const value = valueOfFirm(view, f.id);
    const premium = INVEST_PREMIUM + eager + rel[f.id] + strategic(view, p, investorId, f.id) - clamp(assessment.outlook[f.id].downside * p.weights.risk, 0, 0.05);
    const interest = premium - unwatched(investorId, f.id, mine(f.id) > 0 || p.preferredSectors.includes(f.sector));
    return { ...f, value, premium, interest };
  })
    .filter((f) => f.value > 0 && f.premium > 0.03 && !trading.has(f.id) && !recently(previous.lastSell, f.id, 3))
    .sort((a, b) => b.interest - a.interest || a.id.localeCompare(b.id));
  let bought = 0;
  for (const f of ranked) {
    if (bought >= 5) break;
    const limit = Math.round(f.value * (1 + Math.min(f.premium, 0.14)));
    const room = Math.floor((p.maxPosition * wealth - mine(f.id) * f.value) / limit);
    const control = p.seeksControl && p.preferredSectors.includes(f.sector);
    const wanted = scaled(f.id, control ? 20 : 12);
    const shares = Math.min(wanted, Math.floor(budget / limit), Math.max(0, room), sharesOf(balance, view.firms[f.id]) - mine(f.id));
    if (shares < 1) continue;
    const reason = `Chce kupić ${shares} ud. ${f.name} do ${money(limit)} (wycena ${money(f.value)}, perspektywa ${percent(assessment.outlook[f.id].expected)}).`;
    if (add({ type: 'buy', firmId: f.id, shares, limit }, reason)) {
      budget -= shares * limit;
      next.lastBuy[f.id] = view.turn;
      bought++;
    }
  }
  return decisions;
}

/**
 * The answer to a block offer. A premium for control comes from this judgement,
 * never from an automatic multiplier on anybody's wealth.
 */
export function answerOffer(view: PublicView, offer: StandingOffer, assessment: Assessment): Answer {
  const recipient = offer.to as InvestorId;
  const p = PERSONALITIES[recipient as AiInvestorId];
  const balance = balanceOf(view);
  const threshold = controlNeeded(balance, view.firms[offer.firmId]);
  const id = offer.firmId;
  const value = valueOfFirm(view, id);
  const rel = relativeOutlook(assessment)[id];
  const owned = holding(view, id, recipient);
  const theirs = holding(view, id, offer.from);
  const wealth = Math.max(1, netWorth(view, recipient));
  const sector = firmConfig(id).sector;
  const reasons: string[] = [];

  if (offer.side === 'buy') {
    // The author buys from the recipient: find the lowest acceptable price.
    let premium = 0.02 + rel + strategic(view, p, recipient, id);
    if (owned >= threshold && owned - offer.shares < threshold) {
      premium += p.seeksControl ? 0.45 : 0.25;
      reasons.push('oddałby kontrolę');
    } else if (p.seeksControl && p.preferredSectors.includes(sector) && owned >= 25 * shareScale(balance, view.firms[id])) {
      premium += 0.15;
      reasons.push('pakiet jest dla niego strategiczny');
    }
    if (theirs < threshold && theirs + offer.shares >= threshold) {
      premium += 0.08;
      reasons.push('kupujący przejmie kontrolę');
      const rivals = worldOf(balance).firms.filter((f) => f.sector === sector && f.id !== id);
      if (rivals.every((f) => view.firms[f.id].controller === offer.from)) {
        premium += 0.15;
        reasons.push('powstałby monopol w sektorze');
      }
    }
    if (view.accounts[recipient] < 0.08 * wealth) {
      premium -= 0.08;
      reasons.push('potrzebuje gotówki');
    }
    const reservation = Math.round(value * (1 + Math.max(-0.08, premium)));
    const why = reasons.length ? ` (${reasons.join(', ')})` : '';
    if (offer.price >= reservation) return { decision: 'accept', note: `przyjmuje ofertę${why}.` };
    if (offer.price >= 0.8 * reservation) {
      return { decision: 'counter', price: reservation, note: `Sprzeda od ${money(reservation)}${why}.` };
    }
    return { decision: 'reject', note: `cena za niska${why}; wyraźnie poniżej oczekiwań.` };
  }

  // The author sells to the recipient: find the highest acceptable price.
  let premium = rel + strategic(view, p, recipient, id) - clamp(assessment.outlook[id].downside * p.weights.risk, 0, 0.08);
  if (p.seeksControl && owned < threshold && owned + offer.shares >= threshold) {
    premium += 0.2;
    reasons.push('zyska kontrolę');
  }
  if (((owned + offer.shares) * value) / wealth > p.maxPosition) {
    premium -= 0.12;
    reasons.push('pozycja byłaby za duża');
  }
  const willing = Math.round(value * (1 + premium));
  const affordable = offer.shares * Math.min(offer.price, willing) <= view.accounts[recipient] - wealth * p.reserve * 0.5;
  const why = reasons.length ? ` (${reasons.join(', ')})` : '';
  if (!affordable) return { decision: 'reject', note: 'nie ma tyle wolnej gotówki.' };
  if (offer.price <= willing) return { decision: 'accept', note: `kupuje pakiet${why}.` };
  if (offer.price <= 1.2 * willing) return { decision: 'counter', price: willing, note: `Zapłaci najwyżej ${money(willing)}${why}.` };
  return { decision: 'reject', note: `cena za wysoka${why}.` };
}
