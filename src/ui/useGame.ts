/** Session state: the engine does the economics, this keeps it saved. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { CAREER_SCENARIO } from '../engine/config/scenarios';
import { getBalance } from '../engine/config/versions';
import { checkOrders } from '../engine/orders';
import { deserializeSave, serializeSave, type SaveData } from '../engine/serialization';
import { createGame, resolveTurn } from '../engine/turn';
import type { Order } from '../engine/types';

export const SAVE_KEY = 'capital-wars.save.v1';
/** Careers from earlier versions, put aside when a new one is started: one slot per balance. */
export const KEPT_KEY = 'capital-wars.save.kept';
const KEPT_KEYS = [KEPT_KEY, ...['0.1.0', 'bal01', 'dom01', 'mkt01'].map((version) => `${KEPT_KEY}.${version}`)];

export interface KeptSave {
  key: string;
  data: SaveData;
}

const readKept = (): KeptSave[] =>
  KEPT_KEYS.flatMap((key) => {
    const data = readSave(key).data;
    return data ? [{ key, data }] : [];
  });

/** The slot a save of an earlier version can be moved to without replacing anything. */
export const freeSlot = (data: SaveData): string | undefined => {
  if (getBalance(data.state.balanceVersion).corp) return undefined;
  const key = `${KEPT_KEY}.${data.state.balanceVersion}`;
  try {
    return localStorage.getItem(key) ? undefined : key;
  } catch {
    return undefined;
  }
};

export interface SavedGame {
  data?: SaveData;
  error?: string;
}

function readSave(key: string = SAVE_KEY): SavedGame {
  try {
    const text = localStorage.getItem(key);
    return text ? { data: deserializeSave(text) } : {};
  } catch (error) {
    return { error: (error as Error).message };
  }
}

/** One slot per firm for trading, managing, each counterparty and each answer; a new order replaces its slot. */
const slotOf = (o: Order): string =>
  o.type === 'offer'
    ? `offer:${o.firmId}:${o.counterparty}`
    : o.type === 'reply'
      ? `reply:${o.offerId}`
      : `${o.type === 'policy' ? 'policy' : o.type === 'project' || o.type === 'project-control' ? 'project' : 'trade'}:${o.firmId}`;

export const sameSlot = (a: Order, b: Order): boolean => slotOf(a) === slotOf(b);

export const withOrder = (pending: Order[], order: Order): Order[] => {
  const at = pending.findIndex((o) => sameSlot(o, order));
  return at < 0 ? [...pending, order] : pending.map((o, i) => (i === at ? order : o));
};

export function useGame() {
  const [session, setSession] = useState<SaveData | null>(null);
  const [saved, setSaved] = useState<SavedGame>(readSave);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const resolving = useRef(0);
  /** The storage slot of the career being played. */
  const slot = useRef(SAVE_KEY);
  const [kept, setKept] = useState<KeptSave[]>(readKept);

  useEffect(() => {
    if (!session) return;
    try {
      localStorage.setItem(slot.current, serializeSave(session));
      setSaveError(null);
    } catch {
      setSaveError('Nie udało się zapisać gry w tej przeglądarce.');
    }
  }, [session]);

  /** The game is a career: it has no last week. */
  const start = useCallback((seed: string) => {
    resolving.current = 0;
    setEngineError(null);
    // A career of an older version is never overwritten: it moves to its own slot.
    try {
      const text = localStorage.getItem(SAVE_KEY);
      const slotFor = text ? freeSlot(deserializeSave(text)) : undefined;
      if (text && slotFor) {
        localStorage.setItem(slotFor, text);
        setKept(readKept());
      }
    } catch {
      /* A damaged save cannot be kept; the start screen has already said so. */
    }
    slot.current = SAVE_KEY;
    setSession({ state: createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null }), pending: [] });
  }, []);

  const resume = useCallback((key: string = SAVE_KEY) => {
    const current = readSave(key);
    slot.current = key;
    resolving.current = 0;
    setEngineError(null);
    if (current.data) setSession(current.data);
    else setSaved(current);
  }, []);

  const leave = useCallback(() => {
    setSaved(readSave());
    setKept(readKept());
    setSession(null);
  }, []);

  /** Returns validation errors; on success the order is queued. */
  const queue = (order: Order): string[] => {
    if (!session || session.state.status !== 'playing') return ['Rozgrywka jest zakończona.'];
    const next = withOrder(session.pending, order);
    const check = checkOrders(session.state, 'player', next);
    if (!check.ok) return check.errors;
    setSession({ state: session.state, pending: next });
    return [];
  };

  const unqueue = (index: number) => {
    if (!session) return;
    setSession({ state: session.state, pending: session.pending.filter((_, i) => i !== index) });
  };

  const endTurn = (): boolean => {
    if (!session) return false;
    const { state, pending } = session;
    // A second click on the same week is ignored.
    if (resolving.current === state.turn) return false;
    resolving.current = state.turn;
    try {
      setSession({ state: resolveTurn(state, pending, { expectedTurn: state.turn }), pending: [] });
      setEngineError(null);
      return true;
    } catch (error) {
      resolving.current = 0;
      setEngineError((error as Error).message);
      return false;
    }
  };

  return { session, saved, kept, saveError, engineError, start, resume, leave, queue, unqueue, endTurn };
}

export type GameApi = ReturnType<typeof useGame>;
