/** FIN-07 (game 0.2.2): FIN-05 with a market in claims, deferred payment, factoring and rescue finance. */
import { deriveBalance } from './balance';
import { DEBT } from './debt';
import { FIN05 } from './fin05';

export const FIN07 = deriveBalance(FIN05, 'fin07', 'FIN-07', { debt: DEBT });
