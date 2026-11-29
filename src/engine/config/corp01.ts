/** CORP-01 (game 0.1.4): MKT-01 plus company investments, storage and ore imports. */
import { deriveBalance } from './balance';
import { CORP } from './corp';
import { MKT01 } from './mkt01';

export const CORP01 = deriveBalance(MKT01, 'corp01', 'CORP-01', {
  corp: CORP,
  // Stored input costs 0.4% of its base price per week.
  stock: { holdingRate: 0.004 },
});
