/** Public circumstances used by the forward-looking valuation. */
import { worldOf } from '../config/world';
import type { Balance } from '../config/balance';

import { observedConditions } from '../domino/outlook';
import type { ShockAssumption } from '../forecast';
import { sustainableEbitda, type ValuationOutlook } from '../valuation';
import { valueOf } from '../resources';
import { type Cents, type FirmId, type FirmState } from '../types';
import type { PublicView } from '../view';

/** Known capacity disruptions of a company: weeks still expected. */
export function disruptionWeeks(shocks: ShockAssumption[], firmId: FirmId): number {
  let weeks = 0;
  for (const shock of shocks) {
    if (!shock.capacityLoss || (shock.firmId !== firmId && !shock.firms?.includes(firmId))) continue;
    weeks = Math.max(weeks, shock.duration);
  }
  return weeks;
}

/** Earnings below the sustainable level, times the weeks the disruption is expected to last. */
export function lostEarnings(balance: Balance, firm: FirmState, lastEbitda: Cents, weeks: number): Cents {
  if (weeks <= 0) return 0;
  const normal = sustainableEbitda(balance, firm.ebitdaHistory);
  return Math.max(0, normal - lastEbitda) * weeks;
}

/** Outlooks of all companies for the valuation that closes a week. */
export function valuationOutlooks(balance: Balance, view: PublicView): Record<FirmId, ValuationOutlook> {
  const shocks = view.events ? observedConditions(balance, view).shocks : [];
  return Object.fromEntries(
    worldOf(balance).firms.map(({ id }) => {
      const firm = view.firms[id];
      const last = firm.reports.at(-1)?.ebitda ?? 0;
      return [
        id,
        {
          phase: view.economy?.phase,
          ...(balance.corp
            ? {
                week: view.turn,
                stockValue: worldOf(balance).sectorIds.reduce((a, s) => {
                  const stock = firm.inventory[s];
                  return a + (stock ? Math.min(stock.cost, valueOf(stock.qty, view.prices[s])) : 0);
                }, 0),
              }
            : {}),
          lostEarnings: lostEarnings(balance, firm, last, disruptionWeeks(shocks, id)),
        },
      ];
    }),
  );
}
