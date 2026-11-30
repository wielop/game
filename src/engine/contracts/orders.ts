/** FIN-05: validation of contract orders, the same for the player and the computer. */
import { balanceOf } from '../config/versions';
import { worldOf } from '../config/world';
import type { OrderContext } from '../orders';
import type { InvestorId, Order } from '../types';
import { isRunning } from './books';
import { termsError } from './terms';

export type ContractOrder = Extract<Order, { type: 'contract-offer' | 'contract-reply' | 'contract-act' | 'contract-delegate' }>;

const TYPES = new Set(['contract-offer', 'contract-reply', 'contract-act', 'contract-delegate']);
export const isContractOrder = (order: Order): order is ContractOrder => TYPES.has(order.type);

export function checkContractOrder(context: OrderContext, investorId: InvestorId, order: ContractOrder): { key: string; error?: string } {
  const balance = balanceOf(context);
  const book = context.contracts;
  const key =
    order.type === 'contract-offer' ? `contract:${order.firmId}:${order.counterparty}:${order.terms.product}`
    : order.type === 'contract-reply' ? `contract-reply:${order.offerId}`
    : order.type === 'contract-act' ? `contract-act:${order.contractId}`
    : `contract-delegate:${order.firmId}`;
  const no = (error: string) => ({ key, error });
  if (!balance.contracts || !book) return no('Kontrakty działają tylko w nowszej karierze.');
  const firm = context.firms[order.firmId];
  if (!firm) return no('Nieznana spółka.');
  const name = worldOf(balance).firm(order.firmId).name;
  if (firm.controller !== investorId) return no(`${name}: umowy w imieniu spółki zawiera tylko ten, kto ją kontroluje.`);
  const terms = { ...context, firms: context.firms as Parameters<typeof termsError>[1]['firms'] };
  switch (order.type) {
    case 'contract-offer': {
      const [seller, buyer] = order.side === 'sell' ? [order.firmId, order.counterparty] : [order.counterparty, order.firmId];
      if (book.offers.some((o) => o.status === 'open' && o.from === order.firmId && o.to === order.counterparty && o.terms.product === order.terms.product)) {
        return no(`${name}: ta propozycja czeka już na odpowiedź.`);
      }
      const error = termsError(balance, terms, seller, buyer, order.terms, { amends: order.amends });
      return error ? no(error) : { key };
    }
    case 'contract-reply': {
      const offer = book.offers.find((o) => o.id === order.offerId && o.status === 'open' && o.to === order.firmId);
      if (!offer || offer.made >= context.turn) return no(`${name}: ta oferta nie czeka na odpowiedź.`);
      if (order.answer === 'reject') return { key };
      if (order.answer === 'counter') {
        if (!order.terms) return no('Podaj warunki kontrpropozycji.');
        if (offer.round >= balance.contracts.maxCounters) return no('Wyczerpano liczbę kontrpropozycji — przyjmij albo odrzuć.');
        const error = termsError(balance, terms, offer.seller, offer.buyer, order.terms, { amends: offer.amends });
        return error ? no(error) : { key };
      }
      const error = termsError(balance, terms, offer.seller, offer.buyer, offer.terms, { amends: offer.amends, held: offer.escrow, offerId: offer.id });
      return error ? no(error) : { key };
    }
    case 'contract-act': {
      const contract = book.contracts.find((c) => c.id === order.contractId && isRunning(c));
      if (!contract || (contract.seller !== order.firmId && contract.buyer !== order.firmId)) return no('Ten kontrakt nie jest już aktywny.');
      if (order.action !== 'terminate' && contract.seller !== order.firmId) return no('Dostawy wstrzymuje i wznawia tylko dostawca.');
      return { key };
    }
    case 'contract-delegate':
      return { key };
  }
}

