/** Registry of balance configurations a game can be started or resumed with. */
import { BAL01 } from './bal01';
import { CLASSIC, type Balance } from './balance';
import { registerWorld, rememberCompany, worldOf, type World } from './world';
import type { FirmDef } from './worldTypes';
import { CORP01 } from './corp01';
import { DOM01 } from './dom01';
import { WORLD01 } from './world01';
import { ECO13 } from './eco13';
import { CORP02 } from './corp02';
import { WORLD02 } from './world02';
import { ECO13B } from './eco13b';
import { FIN01 } from './fin01';
import { FIN05 } from './fin05';
import { FIN07 } from './fin07';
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
  [WORLD02.version, WORLD02],
  [ECO13B.version, ECO13B],
  [FIN01.version, FIN01],
  [FIN05.version, FIN05],
  [FIN07.version, FIN07],
]);

/** Balance of newly started games. */
export const DEFAULT_BALANCE_VERSION = FIN07.version;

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

/**
 * WORLD-02: the balance of one career. Companies founded during it join the world
 * of its version; the configuration itself stays the published one.
 */
const grown = new Map<string, Balance>();

export function balanceOf(source: { balanceVersion: string; companies?: FirmDef[]; ventures?: { def: FirmDef }[] }): Balance {
  const base = getBalance(source.balanceVersion);
  for (const venture of source.ventures ?? []) rememberCompany(venture.def);
  if (!source.companies?.length) return base;
  const key = `${base.version}+${source.companies.map((c) => c.id).join(',')}`;
  let balance = grown.get(key);
  if (!balance) {
    const world = worldOf(base);
    const id = `${world.id}+${key}`;
    registerWorld({
      id,
      version: world.version,
      sectors: world.sectors,
      firms: [...world.firms, ...source.companies],
      investors: world.investors,
    });
    grown.set(key, (balance = { ...base, worldId: id }));
  }
  return balance;
}

/** The world a published balance version lives in. */
export const worldFor = (version: string): World => worldOf(getBalance(version));
