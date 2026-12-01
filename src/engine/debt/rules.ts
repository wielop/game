/**
 * FIN-07: who may trade a claim and at what price — the same for the player, the
 * competitors, banks and company boards.
 */
import type { Balance } from '../config/balance';
import { worldOf } from '../config/world';
import { BANKS, type BankId } from '../config/finance';
import { bankSheet, claimsOf } from '../finance/books';
import type { CreditContext } from '../finance/credit';
import { sharesOf } from '../shares';
import { clamp, sum } from '../resources';
import type { AccountId, Cents, DebtState, InvestorId } from '../types';
import { appraiseReceivable } from './value';
import type { Receivable } from './books';
import { partyName } from '../finance/settle';

/** A claim can be traded from the week after it arose. */
export const tradable = (r: Receivable | undefined, turn: number): string | undefined =>
  !r || r.owed <= 0 ? 'Ta wierzytelność została już spłacona.' : r.made >= turn ? 'Nową wierzytelność można sprzedać od następnego tygodnia.' : undefined;

/** Whether the investor decides about a claim its owner holds. */
export const ownsClaim = (context: Pick<CreditContext, 'firms'>, investorId: InvestorId, r: Receivable): boolean =>
  r.creditor === investorId || context.firms[r.creditor]?.controller === investorId;

/** Why this account may not buy this claim. */
export function buyerError(balance: Balance, view: CreditContext & { debt?: DebtState }, r: Receivable, buyer: AccountId): string | undefined {
  const bank = (BANKS as string[]).includes(buyer);
  if (!bank && !worldOf(balance).investorIds.includes(buyer)) return 'Wierzytelności kupują inwestorzy i banki.';
  if (buyer === r.creditor) return 'To już jest Twoja wierzytelność.';
  if (buyer === r.debtor) return 'Dłużnik nie może kupić własnego długu.';
  if (r.collateral.some((p) => p.owner === buyer)) return 'Właściciel zastawionych udziałów nie może kupić zabezpieczonego nimi długu.';
  const seller = view.firms[r.creditor];
  if (seller) {
    // The owner of the selling company may not move its assets to itself.
    const held = view.shares[r.creditor]?.[buyer] ?? 0;
    if (seller.controller === buyer || held >= balance.contracts!.relatedShare * sharesOf(balance, seller)) {
      return `${partyName(r.creditor)}: kupującym nie może być powiązany udziałowiec sprzedającej spółki.`;
    }
  }
  if (bank && view.finance!.banks[buyer].insolvent) return 'Niewypłacalny bank niczego nie kupuje.';
  return undefined;
}

/** The prices at which the owner may sell: companies are held to a floor near the modelled value. */
export function priceRange(balance: Balance, view: CreditContext, r: Receivable): { low: Cents; high: Cents } {
  const high = Math.round(r.owed * (r.loan ? balance.debt!.maxPremium : 1));
  if (!view.firms[r.creditor]) return { low: 1, high };
  return { low: Math.max(1, Math.min(high, Math.floor(balance.debt!.firmFloor * appraiseReceivable(balance, view, r).value))), high };
}

export interface FactorQuote {
  price: Cents;
  /** Share of the balance kept by the bank. */
  discount: number;
  risk: number;
  weeks: number;
}

/**
 * What a bank pays today for an invoice of a performed delivery: the balance less
 * the cost of waiting and the risk it takes over. Without recourse.
 */
export function factorQuote(balance: Balance, view: CreditContext, r: Receivable, bank: AccountId): FactorQuote | { reason: string } {
  const rules = balance.debt!;
  if (!(rules.factors as string[]).includes(bank)) return { reason: 'Ta instytucja nie skupuje faktur.' };
  if (r.kind !== 'invoice') return { reason: 'Bank skupuje tylko faktury za wykonane dostawy.' };
  const blocked = tradable(r, view.turn) ?? buyerError(balance, view, r, bank);
  if (blocked) return { reason: blocked };
  if (r.status !== 'current') return { reason: 'Faktura jest przeterminowana.' };
  if (r.owed < rules.factorMinimum) return { reason: 'Kwota jest zbyt mała dla banku.' };
  const bankRules = balance.finance!.banks[bank as BankId];
  const a = appraiseReceivable(balance, view, r);
  if (a.risk > bankRules.maxRisk) return { reason: `Ryzyko dłużnika ${Math.round(a.risk * 100)}% przekracza tolerancję banku.` };
  if (a.debtor.overdue || a.debtor.arrears > 0) return { reason: 'Dłużnik ma już zaległości.' };
  const weeks = Math.max(1, r.maturity - view.turn + 1);
  const rate = bankRules.baseRate + bankRules.riskSpread * a.risk;
  const discount = clamp((rate * weeks) / 52 + 0.005 + 0.06 * a.risk * a.risk, 0.01, 0.4);
  const price = Math.floor(r.owed * (1 - discount));
  const sheet = bankSheet(view, bank);
  const spare = sheet.cash - bankRules.minCash - Math.round(bankRules.liquidity * sheet.deposits) - sheet.dueSoon;
  if (price > spare) return { reason: 'Bank nie ma teraz wolnej płynności.' };
  const exposure =
    sum(claimsOf(view, bank).filter((l) => l.borrower === r.debtor).map((l) => l.outstanding)) +
    sum((view.contracts?.claims ?? []).filter((c) => c.creditor === bank && c.debtor === r.debtor).map((c) => c.amount - c.paid));
  if (exposure + r.owed > bankRules.singleName * sheet.equity) return { reason: 'Limit banku na jednego dłużnika.' };
  return { price, discount: 1 - price / r.owed, risk: a.risk, weeks };
}
