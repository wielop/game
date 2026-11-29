/** Session state: the engine does the economics, this keeps it saved. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { checkOrders } from '../engine/orders';
import { deserializeSave, serializeSave, type SaveData } from '../engine/serialization';
import { createGame, resolveTurn } from '../engine/turn';
import type { Order } from '../engine/types';

export const SAVE_KEY = 'capital-wars.save.v1';

export interface SavedGame {
  data?: SaveData;
  error?: string;
}

function readSave(): SavedGame {
  try {
    const text = localStorage.getItem(SAVE_KEY);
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

  useEffect(() => {
    if (!session) return;
    try {
      localStorage.setItem(SAVE_KEY, serializeSave(session));
      setSaveError(null);
    } catch {
      setSaveError('Nie udało się zapisać gry w tej przeglądarce.');
    }
  }, [session]);

  /** The game is a career: it has no last week. */
  const start = useCallback((seed: string) => {
    resolving.current = 0;
    setEngineError(null);
    setSession({ state: createGame({ scenarioId: 'energy-crisis', seed, turns: null }), pending: [] });
  }, []);

  const resume = useCallback(() => {
    const current = readSave();
    resolving.current = 0;
    setEngineError(null);
    if (current.data) setSession(current.data);
    else setSaved(current);
  }, []);

  const leave = useCallback(() => {
    setSaved(readSave());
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

  return { session, saved, saveError, engineError, start, resume, leave, queue, unqueue, endTurn };
}

export type GameApi = ReturnType<typeof useGame>;
