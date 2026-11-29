/**
 * ECO-13A (game 0.1.6): WORLD-01 where investment projects order real goods and
 * services from domestic producers and abroad, delivered over time.
 */
import { deriveBalance } from './balance';
import { INVESTMENT } from './investment';
import { WORLD01 } from './world01';

export const ECO13 = deriveBalance(WORLD01, 'eco13', 'ECO-13A', {
  investment: INVESTMENT,
  ai: { watch: { share: 0.45, penalty: 0.12 } },
  corp: {
    // Order books and competitors' projects now temper expansion, so a plant need not be quite as full.
    boards: { ...WORLD01.corp!.boards, busy: 0.89 },
  },
});
