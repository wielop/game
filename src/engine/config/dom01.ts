/**
 * DOM-01 (game 0.1.2): BAL-01 economics with a living economy and the ownership
 * rule for management decisions. Rationale: docs/DOM_01_REPORT.md.
 */
import { BAL01 } from './bal01';
import { deriveBalance } from './balance';
import { DYNAMICS } from './dynamics';

export const DOM01 = deriveBalance(BAL01, 'dom01', 'DOM-01', {
  rules: { policyNeedsControlAfterTrades: true },
  dynamics: DYNAMICS,
});
