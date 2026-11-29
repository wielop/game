/**
 * Where careers are kept. IndexedDB holds large saves; every write keeps the
 * previous good one beside it in the same transaction, so an interrupted or
 * damaged write cannot lose a career. Saves made by earlier versions in
 * localStorage are copied in once and left untouched.
 */
import { deserializeSave, type SaveData } from '../engine/serialization';
import { hashString } from '../engine/random';

export const MAIN_SLOT = 'main';
const KEPT = 'kept';
/** Keys of earlier versions in localStorage and the slot each becomes. */
const LEGACY: [string, string][] = [
  ['capital-wars.save.v1', MAIN_SLOT],
  ['capital-wars.save.kept', KEPT],
  ...['0.1.0', 'bal01', 'dom01', 'mkt01'].map((v): [string, string] => [`capital-wars.save.kept.${v}`, `${KEPT}.${v}`]),
];
export const keptSlot = (balanceVersion: string): string => `${KEPT}.${balanceVersion}`;
export const isKeptSlot = (slot: string): boolean => slot === KEPT || slot.startsWith(`${KEPT}.`);

const DATABASE = 'capital-wars';
const STORE = 'saves';

let opened: Promise<IDBDatabase> | undefined;

function database(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opened;
}

async function transaction<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => () => T): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = work(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(result());
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const read = (key: string): Promise<string | undefined> =>
  transaction('readonly', (store) => {
    const request = store.get(key);
    return () => request.result as string | undefined;
  });

/** Stores a save; the one it replaces becomes the backup of the slot. */
export function writeSlot(slot: string, text: string): Promise<void> {
  return transaction('readwrite', (store) => {
    const current = store.get(slot);
    current.onsuccess = () => {
      if (current.result !== undefined) store.put(current.result, `${slot}:previous`);
      store.put(text, slot);
    };
    return () => undefined;
  });
}

export interface SlotContent {
  data?: SaveData;
  /** Why nothing could be loaded, or that the backup was used. */
  error?: string;
  restored?: boolean;
}

/** The newest readable save of a slot: the current one, otherwise its backup. */
export async function readSlot(slot: string): Promise<SlotContent> {
  const current = await read(slot);
  if (current === undefined) return {};
  try {
    return { data: deserializeSave(current) };
  } catch (error) {
    const previous = await read(`${slot}:previous`);
    if (previous !== undefined) {
      try {
        return { data: deserializeSave(previous), restored: true };
      } catch {
        /* Both are damaged; report the problem of the current one. */
      }
    }
    return { error: (error as Error).message };
  }
}

export async function listSlots(): Promise<string[]> {
  const keys = await transaction('readonly', (store) => {
    const request = store.getAllKeys();
    return () => request.result as string[];
  });
  return keys.filter((k) => !k.endsWith(':previous') && !k.startsWith('imported:'));
}

/** Copies saves of earlier versions in, once per distinct content. */
export async function importLegacy(): Promise<void> {
  for (const [key, slot] of LEGACY) {
    let text: string | null = null;
    try {
      text = localStorage.getItem(key);
    } catch {
      return;
    }
    if (!text) continue;
    const mark = `${hashString(text)}:${text.length}`;
    if ((await read(`imported:${key}`)) === mark) continue;
    await writeSlot(slot, text);
    await transaction('readwrite', (store) => {
      store.put(mark, `imported:${key}`);
      return () => undefined;
    });
  }
}
