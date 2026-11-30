/**
 * Promises that outlive a week (standing offers, loan offers, shares in an open
 * offering) must stay covered, or the next week's orders could not be checked at
 * all. What a week's payments or sales left uncovered is withdrawn, newest first.
 */
import { worldOf } from '../config/world';
import { balanceOf } from '../config/versions';
import { pledged } from '../finance/books';
import type { AccountId, FirmId, GameState } from '../types';

/** Shares an investor has put into offerings still open. */
export const inOfferings = (state: Pick<GameState, 'offerings'>, owner: AccountId, firmId: FirmId): number =>
  (state.offerings ?? []).filter((o) => o.status === 'open' && o.by === owner && o.firmId === firmId).reduce((a, o) => a + o.secondaryShares, 0);

export function releasePromises(state: GameState): void {
  const investors = worldOf(balanceOf(state)).investorIds;
  const standing = () => state.market?.offers ?? [];
  for (const id of investors) {
    // Money.
    const loanOffers = (state.finance?.offers ?? []).filter((o) => o.status === 'offered' && o.lender === id);
    let needed =
      loanOffers.reduce((a, o) => a + o.amount, 0) +
      standing().filter((o) => o.from === id && o.side === 'buy').reduce((a, o) => a + o.shares * o.price, 0);
    for (const offer of [...loanOffers].reverse()) {
      if (needed <= state.accounts[id]) break;
      offer.status = 'expired';
      needed -= offer.amount;
    }
    for (const offer of [...standing()].reverse()) {
      if (needed <= state.accounts[id]) break;
      if (offer.from !== id || offer.side !== 'buy') continue;
      state.market!.offers = standing().filter((o) => o !== offer);
      needed -= offer.shares * offer.price;
    }
    // Shares.
    const firms = new Set([
      ...standing().filter((o) => o.from === id && o.side === 'sell').map((o) => o.firmId),
      ...(state.offerings ?? []).filter((o) => o.status === 'open' && o.by === id && o.secondaryShares > 0).map((o) => o.firmId),
    ]);
    for (const firmId of firms) {
      const free = Math.max(0, (state.shares[firmId]?.[id] ?? 0) - pledged(state, id, firmId));
      let promised = inOfferings(state, id, firmId) + standing().filter((o) => o.from === id && o.side === 'sell' && o.firmId === firmId).reduce((a, o) => a + o.shares, 0);
      for (const offer of [...standing()].reverse()) {
        if (promised <= free) break;
        if (offer.from !== id || offer.side !== 'sell' || offer.firmId !== firmId) continue;
        state.market!.offers = standing().filter((o) => o !== offer);
        promised -= offer.shares;
      }
      for (const offering of state.offerings ?? []) {
        if (promised <= free) break;
        if (offering.status !== 'open' || offering.by !== id || offering.firmId !== firmId) continue;
        const cut = Math.min(offering.secondaryShares, promised - free);
        offering.secondaryShares -= cut;
        offering.minShares = Math.max(1, Math.min(offering.minShares, offering.newShares + offering.secondaryShares));
        promised -= cut;
      }
    }
  }
}
