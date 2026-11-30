/** FIN-05 (game 0.2.1): FIN-01 with long-term supply contracts between companies. */
import { deriveBalance } from './balance';
import { CONTRACTS } from './contracts';
import { FIN01 } from './fin01';

export const FIN05 = deriveBalance(FIN01, 'fin05', 'FIN-05', { contracts: CONTRACTS });
