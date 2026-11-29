/**
 * CORP-02 (game 0.1.7): ECO-13A where companies set their own prices and compete
 * for households, industry, exports and investment orders.
 */
import { COMPETITION } from '../competition';
import { deriveBalance } from './balance';
import { ECO13 } from './eco13';

export const CORP02 = deriveBalance(ECO13, 'corp02', 'CORP-02', { competition: COMPETITION });
