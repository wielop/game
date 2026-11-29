/** Static view of one configuration at game start: price, yield and control cost per firm. */
import { getBalance } from '../../src/engine/config/versions';
import { FIRMS } from '../../src/engine/config/world';
import { buyCost } from '../../src/engine/exchange';
import { replacementValue, restoreCost, weeklyWear } from '../../src/engine/maintenance';
import { createGame } from '../../src/engine/turn';
import { toQty } from '../../src/engine/resources';
import { register } from './configs';

const version = register(process.argv[2] ?? '0.1.0');
const balance = getBalance(version);
const state = createGame({ scenarioId: 'energy-crisis', seed: 'diagnose', balanceVersion: version });
const k = (c: number) => (c / 100_000).toFixed(1);
console.log(`${balance.label}\nspółka | EBITDA do wyceny/tydz. | wymagana konserwacja (przy 85% mocy) | wartość odtworz. | kurs | rentowność/tydz. | koszt 51% | próg?`);
for (const f of FIRMS) {
  const v = state.valuationHistory[0][f.id];
  const upkeep = restoreCost(balance, f.id, weeklyWear(balance, f.id, Math.round(toQty(f.capacity) * 0.85)));
  console.log(
    [
      f.name.padEnd(20), k(v.normalizedEbitda), k(upkeep), k(replacementValue(balance, f.id)), k(v.price),
      `${((v.normalizedEbitda / 100 / v.price) * 100).toFixed(2)}%`,
      k(buyCost(balance.market, v.price, balance.market.controlThreshold)), v.atAssetFloor ? 'tak' : '',
    ].join(' | '),
  );
}
