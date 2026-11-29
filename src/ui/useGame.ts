/** Session state: the engine does the economics, this keeps it saved. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { CAREER_SCENARIO } from '../engine/config/scenarios';
import { checkOrders } from '../engine/orders';
import { deserializeSave, serializeSave, type SaveData } from '../engine/serialization';
import { createGame, resolveTurn } from '../engine/turn';
import type { Order } from '../engine/types';

export const SAVE_KEY = 'capital-wars.save.v1';
/** A career from an earlier version, put aside when a new one is started. */
export const KEPT_KEY = 'capital-wars.save.kept';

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

/** Trading and managing a firm are separate slots; a new order replaces its slot. */
export const sameSlot = (a: Order, b: Order): boolean =>
  a.firmId === b.firmId && (a.type === 'policy') === (b.type === 'policy');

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
  const [kept, setKept] = useState<SavedGame>(() => readSave(KEPT_KEY));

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
      if (text && !localStorage.getItem(KEPT_KEY) && !deserializeSave(text).state.world) {
        localStorage.setItem(KEPT_KEY, text);
        setKept(readSave(KEPT_KEY));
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
    setKept(readSave(KEPT_KEY));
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
