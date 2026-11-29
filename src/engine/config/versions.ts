/** Registry of balance configurations a game can be started or resumed with. */
import { BAL01 } from './bal01';
import { CLASSIC, type Balance } from './balance';
import { worldOf, type World } from './world';
import { CORP01 } from './corp01';
import { DOM01 } from './dom01';
import { WORLD01 } from './world01';
import { ECO13 } from './eco13';
import { CORP02 } from './corp02';
import { MKT01 } from './mkt01';

const registry = new Map<string, Balance>([
  [CLASSIC.version, CLASSIC],
  [BAL01.version, BAL01],
  [DOM01.version, DOM01],
  [MKT01.version, MKT01],
  [CORP01.version, CORP01],
  [WORLD01.version, WORLD01],
  [ECO13.version, ECO13],
  [CORP02.version, CORP02],
]);

/** Balance of newly started games. */
export const DEFAULT_BALANCE_VERSION = CORP02.version;

/** Used by the balance laboratory to try configurations that are not published. */
export function registerBalance(balance: Balance): void {
  const existing = registry.get(balance.version);
  if (existing && JSON.stringify(existing) !== JSON.stringify(balance)) {
    throw new Error(`Balance version ${balance.version} is already registered with other values`);
  }
  registry.set(balance.version, balance);
}

export function hasBalance(version: string): boolean {
  return registry.has(version);
}

export function getBalance(version: string): Balance {
  const balance = registry.get(version);
  if (!balance) throw new Error(`Unknown balance version: ${version}`);
  return balance;
}

/** The world a published balance version lives in. */
export const worldFor = (version: string): World => worldOf(getBalance(version));
