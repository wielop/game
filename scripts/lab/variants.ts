/**
 * Configurations compared in ECO-13B experiments; none of them is published here.
 *
 * `base+part+part` derives a configuration: the base is a published version, each
 * part changes one thing. See PARTS.
 */
import { deriveBalance, type Balance } from '../../src/engine/config/balance';
import { CONSUMER_IMPORTS, FOREIGN, SAVINGS, SERVICES, type SavingsRules } from '../../src/engine/config/savings';
import { getBalance, registerBalance } from '../../src/engine/config/versions';
import { WORLD02 } from '../../src/engine/config/world02';

const never = { above: Number.MAX_SAFE_INTEGER, rate: 0 };

type Patch = (b: Balance) => Balance;
const circulation = (change: Partial<Balance['circulation']>): Patch => (b) => ({ ...b, circulation: { ...b.circulation, ...change } });
const savings = (change: Partial<SavingsRules>): Patch => (b) => ({ ...b, savings: { ...(b.savings ?? SAVINGS), ...change } });
const without = (key: keyof Balance): Patch => (b) => {
  const copy = { ...b };
  delete copy[key];
  return copy;
};

export const PARTS: Record<string, Patch> = {
  // Single charges switched off (on a configuration that has them). The first screens of ECO-13B
  // ran before the investors' charge was put back: repeat them with `+noInvestors`.
  noInvestors: circulation({ investors: never }),
  noFirms: circulation({ firms: { aboveReserves: 0, rate: 0 } }),
  noHouseholds: circulation({ households: never }),
  noFund: circulation({ marketFund: never }),
  // Single charges of WORLD-02 kept on top of ECO-13B. The published `eco13b` keeps the investors'
  // charge itself; `eco13b+noInvestors` is the configuration without any charge.
  levyI: circulation({ enabled: true, households: never, marketFund: never, investors: WORLD02.circulation.investors, firms: { aboveReserves: 0, rate: 0 } }),
  levyIF: circulation({ enabled: true, households: never, marketFund: never, investors: WORLD02.circulation.investors, firms: WORLD02.circulation.firms }),
  // The pieces of ECO-13B added to WORLD-02 one by one.
  savings: savings({}),
  capital: (b) => ({ ...b, households: { ...b.households!, capital: { propensity: 0.8, smoothing: 0.08 } } }),
  cimports: (b) => ({ ...b, households: { ...b.households!, imports: CONSUMER_IMPORTS } }),
  noCimports: (b) => { const households = { ...b.households! }; delete households.imports; return { ...b, households }; },
  cim25: (b) => ({ ...b, households: { ...b.households!, imports: { ...CONSUMER_IMPORTS, share: 0.25 } } }),
  cim75: (b) => ({ ...b, households: { ...b.households!, imports: { ...CONSUMER_IMPORTS, share: 0.75 } } }),
  services: (b) => ({ ...b, services: SERVICES }),
  foreign: (b) => ({ ...b, foreign: FOREIGN }),
  parity: (b) => ({ ...b, parity: true }),
  // Variations of ECO-13B.
  noServices: without('services'),
  fullServices: (b) => ({ ...b, services: { fixed: 0.7, maintenance: 0.6, storage: 0.5, repair: 0.6 } }),
  noForeign: without('foreign'),
  pay25: savings({ payout: 0.25 }),
  pay50: savings({ payout: 0.5 }),
  pay75: savings({ payout: 0.75 }),
  pay100: savings({ payout: 1 }),
  noRelease: (b) => savings({ release: 0, maker: { ...b.savings!.maker, release: 0 } })(b),
  fund30: savings({ opening: { savingsFund: 30, foreign: 20 } }),
  fund60: savings({ opening: { savingsFund: 60, foreign: 10 } }),
  fund70: savings({ opening: { savingsFund: 70, foreign: 0 } }),
  fund40f30: savings({ opening: { savingsFund: 40, foreign: 30 } }),
  fund30f40: savings({ opening: { savingsFund: 30, foreign: 40 } }),
  drawLow: (b) => ({ ...b, foreign: { ...b.foreign!, draw: 0.008 } }),
  drawHigh: (b) => ({ ...b, foreign: { ...b.foreign!, draw: 0.025 } }),
};

export function variant(name: string): string {
  const [base, ...parts] = name.split('+');
  if (!parts.length) return base;
  let balance = getBalance(base);
  for (const part of parts) {
    if (!PARTS[part]) throw new Error(`Unknown part ${part}`);
    balance = PARTS[part](balance);
  }
  registerBalance(deriveBalance(balance, name, name, {}));
  return name;
}
