/**
 * ECO-13B (game 0.1.9): WORLD-02 without the automatic transfers of surpluses of
 * households and of the market fund and without the charge on companies. Capital
 * income reaches households through what the savings fund really owns, and the
 * border is crossed by payments for goods, services and shares.
 *
 * One charge remains: 5% a week of an investor's cash above a million. Without it
 * the economy collapses after four to five years, because nothing else brings the
 * dividends of investors back (docs/ECO_13B_REPORT.md). Banking (FIN-01) is meant
 * to replace it.
 */
import { deriveBalance } from './balance';
import { CONSUMER_IMPORTS, FOREIGN, SAVINGS, SERVICES } from './savings';
import { WORLD02 } from './world02';

const off = { above: 0, rate: 0 };

export const ECO13B = deriveBalance(WORLD02, 'eco13b', 'ECO-13B', {
  circulation: { households: off, marketFund: off, firms: { aboveReserves: 0, rate: 0 } },
  savings: SAVINGS,
  services: SERVICES,
  foreign: FOREIGN,
  households: { capital: { propensity: 0.8, smoothing: 0.08 }, imports: CONSUMER_IMPORTS, bounds: [0.7, 1.3] },
  parity: true,
});
