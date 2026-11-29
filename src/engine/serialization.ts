/** Canonical hashing and versioned saves. */
import { SCENARIOS } from './config/scenarios';
import { hasBalance } from './config/versions';
import { checkInvariants } from './invariants';
import { migrateSave } from './migration';
import { hashString } from './random';
import { SCHEMA_VERSION } from './turn';
import type { GameState, Order } from './types';

/** JSON with sorted object keys, so equal states give equal text. */
export function stableStringify(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

export function hashState(state: unknown): string {
  const text = stableStringify(state);
  const a = hashString(text);
  const b = hashString(`${text.length}:${a}:${text}`);
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

export interface SaveData {
  state: GameState;
  /** Orders prepared but not yet resolved. */
  pending: Order[];
}

export class SaveError extends Error {
  override name = 'SaveError';
}

export function serializeSave(data: SaveData): string {
  return JSON.stringify({ format: 'capital-wars-save', checksum: hashState(data), ...data });
}

/** Refuses damaged, edited or incompatible saves instead of continuing on bad books. */
export function deserializeSave(text: string): SaveData {
  let raw: Partial<SaveData> & { format?: string; checksum?: string };
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SaveError('Zapis jest uszkodzony (niepoprawny format).');
  }
  if (!raw || raw.format !== 'capital-wars-save' || !raw.state || !Array.isArray(raw.pending)) {
    throw new SaveError('To nie jest zapis gry Capital Wars.');
  }
  const data: SaveData = { state: raw.state, pending: raw.pending };
  const schema = data.state.schemaVersion;
  if (!(schema >= 1 && schema <= SCHEMA_VERSION) || !hasBalance(data.state.balanceVersion)) {
    throw new SaveError('Zapis pochodzi z innej wersji gry i nie może zostać wczytany.');
  }
  if (!SCENARIOS[data.state.scenarioId]) throw new SaveError('Zapis dotyczy nieznanego scenariusza.');
  // The checksum covers the text as it was written, so it is verified before migration.
  if (hashState(data) !== raw.checksum) throw new SaveError('Suma kontrolna zapisu się nie zgadza.');
  try {
    const current = migrateSave(data);
    checkInvariants(current.state);
    return current;
  } catch (error) {
    throw new SaveError(`Zapis nie przechodzi kontroli księgowej: ${(error as Error).message}`);
  }
}
