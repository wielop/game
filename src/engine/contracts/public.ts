/**
 * FIN-05: what the market knows about contracts: who supplies whom, how much and
 * until when, and whether deliveries fail. Prices and other terms are published
 * only for large contracts; negotiations and debts stay between the parties.
 */
import type { Balance } from '../config/balance';
import type { ContractState, GameState } from '../types';
import { isMaterial, isRunning } from './books';

export function publicContracts(balance: Balance, state: GameState): ContractState {
  // FIN-07: an invoice offered for sale, overdue or held by a bank or an investor is known.
  const offered = new Set(
    [...(state.debt?.listings ?? []), ...(state.debt?.bids ?? [])].filter((o) => o.status === 'open').map((o) => o.receivableId),
  );
  return {
    seq: 0,
    offers: [],
    claims: balance.debt
      ? state.contracts!.claims.filter(
          (c) => c.paid < c.amount && (offered.has(c.id) || !state.firms[c.creditor] || state.turn > (c.due ?? c.since)),
        )
      : [],
    contracts: state.contracts!.contracts.filter(isRunning).map((c) =>
      isMaterial(balance, state, c)
        ? c
        : {
            ...c,
            pricing: { type: 'indexed', multiplier: 1 }, prepay: 0, penalty: 0, idleFee: 0, ...(c.credit ? { credit: 0 } : {}),
            value: 0, billed: 0, paid: 0, advance: 0, prepaid: 0, penaltiesCharged: 0, history: [],
          },
    ),
  };
}
