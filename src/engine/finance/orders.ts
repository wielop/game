/** FIN-01: validation of finance orders, the same for the player and the computer. */
import { balanceOf } from '../config/versions';
import { BANKS } from '../config/finance';
import { firmConfig, worldOf } from '../config/world';
import type { OrderContext } from '../orders';
import type { AccountId, Cents, InvestorId, Order, Pledge } from '../types';
import { isOpen, owed } from './books';
import { rescueNeed } from '../debt/rescue';
import type { CreditContext } from './credit';

export type FinanceOrder = Extract<Order, { type: 'borrow' | 'repay' | 'deposit' | 'withdraw' | 'apply' | 'lend' | 'accept-loan' }>;

const TYPES = new Set(['borrow', 'repay', 'deposit', 'withdraw', 'apply', 'lend', 'accept-loan']);
export const isFinanceOrder = (order: Order): order is FinanceOrder => TYPES.has(order.type);

/** Whether the investor decides for the borrower: itself, a company it controls, a venture it runs. */
export function actsFor(context: Pick<OrderContext, 'firms' | 'ventures' | 'shares'>, investorId: InvestorId, borrower: AccountId): boolean {
  if (borrower === investorId) return true;
  if (context.firms[borrower]) return context.firms[borrower].controller === investorId;
  const venture = context.ventures?.find((v) => v.id === borrower && v.status === 'building');
  if (!venture) return false;
  const book = context.shares[venture.id] ?? {};
  return (book[investorId] ?? 0) * 2 > venture.issued || (venture.founder === investorId && !Object.values(book).some((n) => n * 2 > venture.issued));
}

export interface FinanceCheck {
  /** One order of a kind per subject and week. */
  key: string;
  error?: string;
  /** Cash of the investor the order reserves. */
  cash: Cents;
  /** Shares the investor promises as collateral. */
  pledges: Pledge[];
}

export function checkFinanceOrder(context: OrderContext, investorId: InvestorId, order: FinanceOrder): FinanceCheck {
  const balance = balanceOf(context);
  const rules = balance.finance;
  const finance = context.finance;
  const result = (key: string, error?: string, cash = 0, pledges: Pledge[] = []): FinanceCheck => ({ key, error, cash: error ? 0 : cash, pledges: error ? [] : pledges });
  if (!rules || !finance) return result(order.type, 'Kredyty i lokaty działają tylko w nowszej karierze.');
  const money = (v: Cents) => Number.isSafeInteger(v) && v > 0;
  const known = (id: AccountId) => worldOf(balance).investorIds.includes(id) || context.firms[id] !== undefined || context.ventures?.some((v) => v.id === id && v.status === 'building');
  const collateralError = (pledges: Pledge[]): string | undefined => {
    const seen = new Set<string>();
    for (const p of pledges) {
      if (p.owner !== investorId) return 'Zastawić można tylko własne udziały.';
      if (!context.firms[p.firmId]) return 'Zastawić można udziały działającej spółki.';
      if (!Number.isInteger(p.shares) || p.shares < 1 || seen.has(p.firmId)) return 'Niepoprawny zastaw.';
      if (p.firmId === (order as { borrower?: string }).borrower) return `${firmConfig(p.firmId).name}: własne udziały spółki nie zabezpieczają jej długu.`;
      seen.add(p.firmId);
    }
    return undefined;
  };
  switch (order.type) {
    case 'borrow':
    case 'apply': {
      const key = `${order.type}:${order.borrower}`;
      if (!known(order.borrower)) return result(key, 'Nieznany pożyczkobiorca.');
      if (!actsFor(context, investorId, order.borrower)) return result(key, 'Finansowanie zaciągasz dla siebie albo dla spółki, którą kierujesz. Prywatny dług i dług spółki to osobne zobowiązania.');
      if (!money(order.amount)) return result(key, 'Podaj kwotę kredytu.');
      if (!rules.loanTerms.includes(order.term)) return result(key, 'Niedostępny okres spłaty.');
      const investor = order.borrower === investorId;
      if (investor !== (order.purpose === 'shares') && order.purpose !== 'venture') return result(key, 'Cel finansowania nie pasuje do pożyczkobiorcy.');
      if (order.purpose === 'rescue') {
        if (!balance.debt || !context.firms[order.borrower]) return result(key, 'Finansowanie ratunkowe dotyczy spółek w nowszej karierze.');
        const need = rescueNeed(balance, context as unknown as CreditContext, order.borrower);
        if (need.total <= 0) return result(key, 'Spółka nie ma dziś potrzeby ratunkowej.');
        if (order.amount > Math.round(balance.debt.rescueCover * need.total)) return result(key, 'Kwota przekracza rozpoznaną potrzebę ratunkową.');
      }
      const error = collateralError(order.collateral);
      if (error) return result(key, error);
      if (order.type === 'borrow') {
        if (!(BANKS as string[]).includes(order.lender)) return result(key, 'Nieznana instytucja.');
        return result(key, undefined, 0, order.collateral);
      }
      if (!(order.maxRate >= rules.rateBand[0] && order.maxRate <= rules.rateBand[1])) return result(key, `Najwyższe oprocentowanie musi wynosić ${rules.rateBand[0] * 100}–${rules.rateBand[1] * 100}%.`);
      if (finance.applications.some((a) => a.borrower === order.borrower && a.status === 'open')) return result(key, 'Ten pożyczkobiorca ma już otwarty wniosek.');
      return result(key);
    }
    case 'repay': {
      const key = `repay:${order.loanId}`;
      const loan = finance.loans.find((l) => l.id === order.loanId && isOpen(l));
      if (!loan) return result(key, 'Ten kredyt jest już zamknięty.');
      if (!actsFor(context, investorId, loan.borrower)) return result(key, 'Spłacać może tylko dłużnik.');
      if (!money(order.amount) || order.amount > owed(loan) * 1.5) return result(key, 'Niepoprawna kwota spłaty.');
      const own = loan.borrower === investorId;
      if (!own && context.accounts[loan.borrower] < Math.min(order.amount, owed(loan))) return result(key, 'Spółka nie ma tyle gotówki.');
      return result(key, undefined, own ? Math.min(order.amount, owed(loan)) : 0);
    }
    case 'deposit': {
      const key = `deposit:${order.bank}`;
      if (!(BANKS as string[]).includes(order.bank)) return result(key, 'Nieznana instytucja.');
      if (!money(order.amount)) return result(key, 'Podaj kwotę lokaty.');
      if (!rules.depositTerms.includes(order.term)) return result(key, 'Niedostępny okres lokaty.');
      return result(key, undefined, order.amount);
    }
    case 'withdraw': {
      const key = `withdraw:${order.depositId}`;
      return result(key, finance.deposits.some((d) => d.id === order.depositId && d.owner === investorId && d.status === 'active') ? undefined : 'Ta lokata nie jest aktywna.');
    }
    case 'lend': {
      const key = `lend:${order.applicationId}`;
      const application = finance.applications.find((a) => a.id === order.applicationId && a.status === 'open');
      if (!application || application.made >= context.turn) return result(key, 'Ten wniosek nie przyjmuje ofert.');
      if (actsFor(context, investorId, application.borrower)) return result(key, 'Nie można pożyczać sobie ani spółce, którą się kieruje.');
      if (!money(order.amount) || order.amount > application.amount) return result(key, 'Kwota nie może przekraczać wniosku.');
      if (!(order.rate >= rules.rateBand[0] && order.rate <= rules.rateBand[1])) return result(key, 'Niepoprawne oprocentowanie.');
      if (finance.offers.some((o) => o.applicationId === application.id && o.lender === investorId && o.status === 'offered')) return result(key, 'Twoja oferta już czeka na odpowiedź.');
      return result(key, undefined, order.amount);
    }
    case 'accept-loan': {
      const offer = finance.offers.find((o) => o.id === order.offerId && o.status === 'offered');
      const application = offer && finance.applications.find((a) => a.id === offer.applicationId && a.status === 'open');
      const key = `accept:${application?.id ?? order.offerId}`;
      if (!offer || !application || offer.made >= context.turn) return result(key, 'Ta oferta nie jest już aktualna.');
      if (application.by !== investorId || !actsFor(context, investorId, application.borrower)) return result(key, 'Ofertę przyjmuje autor wniosku.');
      const error = collateralError(application.collateral);
      return result(key, error, 0, application.collateral);
    }
  }
}
