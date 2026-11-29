/**
 * WORLD-02 (game 0.1.8): CORP-02 in a world that grows — companies are founded,
 * issue shares and go public, take-over bids go to all shareholders, and the board
 * of an acquired company keeps working.
 */
import { deriveBalance } from './balance';
import { CORP02 } from './corp02';
import { VENTURES } from './ventures';

export const WORLD02 = deriveBalance(CORP02, 'world02', 'WORLD-02', { ventures: VENTURES });
