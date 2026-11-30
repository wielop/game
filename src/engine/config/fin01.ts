/**
 * FIN-01 (game 0.2.0): ECO-13B with two banks, term savings, loans to companies and
 * investors, private lending and pledged shares.
 */
import { deriveBalance } from './balance';
import { ECO13B } from './eco13b';
import { FINANCE } from './finance';

export const FIN01 = deriveBalance(ECO13B, 'fin01', 'FIN-01', { finance: FINANCE });
