/**
 * FIN-07: the banks in the market in claims. A bank sells a loan when it needs
 * liquidity, has too much on one debtor, or the loan has gone bad — never a sound
 * loan below its modelled value without such a need. Its price comes from the same
 * appraisal everybody uses. Banks also buy invoices offered at a price that pays
 * for waiting and for the risk.
 */
import type { Balance } from '../config/balance';
import { BANKS, type BankId } from '../config/finance';
import { bankSheet, claimsOf } from '../finance/books';
import { shuffled } from '../capital/order';
import type { GameState, NewsItem } from '../types';
import { fromLoan, receivableOf } from './books';
import { addListing, answerBid, debtView, sellClaim } from './settle';
import { factorQuote, priceRange, tradable } from './rules';
import { appraiseReceivable } from './value';

/** Whether a bank is short of the cash its own rules ask it to hold. */
function shortOfCash(balance: Balance, draft: GameState, bank: BankId): boolean {
  const rules = balance.finance!.banks[bank];
  const sheet = bankSheet(draft, bank);
  return sheet.cash < rules.minCash + Math.round(rules.liquidity * sheet.deposits) + sheet.dueSoon;
}

type Reason = 'liquidity' | 'concentration' | 'trouble' | 'reprice';

/** The least a bank takes for a claim today. */
export function reservePrice(balance: Balance, draft: GameState, bank: BankId, id: string): { price: number; reason?: Reason } {
  const r = receivableOf(draft, id)!;
  const a = appraiseReceivable(balance, debtView(draft), r);
  const equity = Math.max(1, bankSheet(draft, bank).equity);
  const exposure = claimsOf(draft, bank).filter((l) => l.borrower === r.debtor).reduce((x, l) => x + l.outstanding, 0);
  const reason: Reason | undefined = shortOfCash(balance, draft, bank)
    ? 'liquidity'
    : r.status !== 'current' ? 'trouble' : exposure > 0.7 * balance.finance!.banks[bank].singleName * equity ? 'concentration' : undefined;
  // A loan cheaper than what the bank asks today ties up money it could lend dearer.
  const dearer = r.status === 'current' && r.loan !== undefined && r.loan.rate < balance.finance!.banks[bank].baseRate;
  const why: Reason | undefined = reason ?? (dearer ? 'reprice' : undefined);
  // A sound loan keeps earning: without a pressing need it is worth at least what it is carried at.
  const base = r.status === 'current' && why !== 'liquidity' && why !== 'concentration' ? Math.max(a.value, r.value) : a.value;
  const factor = why === 'liquidity' ? 0.93 : why === 'concentration' ? 0.98 : why === 'trouble' ? 1.03 : why === 'reprice' ? 1 : 1.03;
  return { price: Math.max(1, Math.min(Math.round(r.owed * balance.debt!.maxPremium), Math.round(base * factor))), ...(why ? { reason: why } : {}) };
}

export function bankDebt(balance: Balance, draft: GameState, news: NewsItem[]): void {
  const rules = balance.debt!;
  const turn = draft.turn;
  const book = draft.debt!;
  // Purchase offers made in earlier weeks for claims the banks hold.
  for (const bid of [...book.bids]) {
    if (bid.status !== 'open' || bid.made >= turn) continue;
    const r = receivableOf(draft, bid.receivableId);
    if (!r || !(BANKS as string[]).includes(r.creditor)) continue;
    const reserve = reservePrice(balance, draft, r.creditor as BankId, r.id).price;
    if (bid.price >= reserve) answerBid(balance, draft, bid, 'accept', undefined, news);
    else if (bid.price >= 0.8 * reserve) {
      const range = priceRange(balance, debtView(draft), r);
      answerBid(balance, draft, bid, 'counter', Math.min(range.high, reserve), news);
    } else answerBid(balance, draft, bid, 'reject', undefined, news);
  }
  BANKS.forEach((bank, index) => {
    if ((turn + index * 2) % rules.bankReview !== 0) return;
    const open = book.listings.filter((l) => l.status === 'open' && l.seller === bank).length;
    if (open >= rules.bankListings) return;
    const candidates = claimsOf(draft, bank)
      .filter((l) => l.made < turn && !book.listings.some((x) => x.status === 'open' && x.receivableId === l.id))
      .map((l) => ({ r: fromLoan(l), ...reservePrice(balance, draft, bank, l.id) }))
      .filter((x) => x.r.owed >= rules.factorMinimum * 5)
      .sort((a, b) =>
        Number(b.reason === 'trouble') - Number(a.reason === 'trouble') ||
        Number(b.reason !== undefined) - Number(a.reason !== undefined) || b.r.owed - a.r.owed || a.r.id.localeCompare(b.r.id));
    // Loans with a reason to sell; besides them at most one sound loan at no discount,
    // from a book large enough to part with one.
    const pressing = candidates.filter((x) => x.reason !== undefined).slice(0, rules.bankListings - open);
    const spare = !pressing.length && !open && candidates.length >= 3 ? candidates.slice(0, 1) : [];
    for (const c of [...pressing, ...spare]) addListing(balance, draft, c.r, c.price);
  });
  // Invoices offered for sale: a bank buys those priced within what it would quote.
  const offered = book.listings.filter((l) => l.status === 'open' && l.made < turn && !l.to);
  for (const listing of shuffled(balance, draft.seed, 'bank-invoices', turn, offered, (l) => l.id)) {
    const r = receivableOf(draft, listing.receivableId);
    if (!r || r.kind !== 'invoice' || listing.status !== 'open' || tradable(r, turn)) continue;
    for (const bank of rules.factors) {
      const quote = factorQuote(balance, debtView(draft), r, bank);
      if (!('reason' in quote) && listing.price <= quote.price) {
        sellClaim(draft, r.id, bank, listing.price, news);
        break;
      }
    }
  }
}
