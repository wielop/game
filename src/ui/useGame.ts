/** Session state: the engine does the economics, this keeps it saved. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { CAREER_SCENARIO } from '../engine/config/scenarios';
import { DEFAULT_BALANCE_VERSION } from '../engine/config/versions';
import { checkOrders } from '../engine/orders';
import { debtKey, isDebtOrder } from '../engine/debt/orders';
import { serializeSave, type SaveData } from '../engine/serialization';
import { createGame, resolveTurn } from '../engine/turn';
import type { Order } from '../engine/types';
import { importLegacy, isKeptSlot, keptSlot, listSlots, MAIN_SLOT, readSlot, writeSlot, type SlotContent } from './storage';

export interface KeptSave {
  key: string;
  data: SaveData;
}

/** A career started under earlier rules; it keeps them. */
export const isOldCareer = (data: SaveData): boolean => data.state.balanceVersion !== DEFAULT_BALANCE_VERSION;

interface Library {
  saved: SlotContent;
  kept: KeptSave[];
}

async function readLibrary(): Promise<Library> {
  const slots = await listSlots();
  const kept: KeptSave[] = [];
  for (const key of slots.filter(isKeptSlot)) {
    const data = (await readSlot(key)).data;
    if (data) kept.push({ key, data });
  }
  return { saved: await readSlot(MAIN_SLOT), kept };
}

/** The slot a save of an earlier version can be moved to without replacing anything. */
export function freeSlot(data: SaveData, kept: KeptSave[]): string | undefined {
  if (!isOldCareer(data)) return undefined;
  const slot = keptSlot(data.state.balanceVersion);
  return kept.some((k) => k.key === slot) ? undefined : slot;
}

/** One slot per firm for trading, managing, each counterparty and each answer; a new order replaces its slot. */
const slotOf = (o: Order): string =>
  isDebtOrder(o) ? debtKey(o)
  : o.type === 'contract-offer'
    ? `contract:${o.firmId}:${o.counterparty}:${o.terms.product}`
    : o.type === 'contract-reply' ? `contract-reply:${o.offerId}`
    : o.type === 'contract-act' ? `contract-act:${o.contractId}`
    : o.type === 'contract-delegate' ? `contract-delegate:${o.firmId}`
    : o.type === 'offer'
    ? `offer:${o.firmId}:${o.counterparty}`
    : o.type === 'offering' || o.type === 'subscribe'
      ? o.type === 'offering' ? `offering:${o.firmId}` : `subscribe:${o.offeringId}`
      : o.type === 'found' || o.type === 'join' || o.type === 'venture'
      ? `venture:${o.firmId}`
      : o.type === 'reply'
      ? `reply:${o.offerId}`
      : o.type === 'tender' || o.type === 'tender-reply'
        ? o.type === 'tender' ? `tender:${o.firmId}` : `tender-reply:${o.tenderId}`
        : `${o.type === 'policy' ? 'policy' : o.type === 'project' || o.type === 'project-control' ? 'project' : 'trade'}:${o.firmId}`;

export const sameSlot = (a: Order, b: Order): boolean => slotOf(a) === slotOf(b);

export const withOrder = (pending: Order[], order: Order): Order[] => {
  const at = pending.findIndex((o) => sameSlot(o, order));
  return at < 0 ? [...pending, order] : pending.map((o, i) => (i === at ? order : o));
};

/** Gives the browser a chance to paint before a long calculation. */
const afterPaint = (work: () => void) => requestAnimationFrame(() => setTimeout(work, 0));

export function useGame() {
  const [session, setSession] = useState<SaveData | null>(null);
  /** Undefined until the saves have been read. */
  const [library, setLibrary] = useState<Library>();
  const [saveError, setSaveError] = useState<string | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  /** Writes not yet finished. */
  const [unsaved, setUnsaved] = useState(0);
  /** What the player is waiting for, if anything. */
  const [busy, setBusy] = useState<string | null>(null);
  const resolving = useRef(0);
  /** The storage slot of the career being played. */
  const slot = useRef(MAIN_SLOT);
  /** Writes happen one after another, so an older state never lands on a newer one. */
  const writing = useRef<Promise<void>>(Promise.resolve());

  const reload = useCallback(
    () =>
      readLibrary().then(setLibrary, (error: Error) =>
        setLibrary({ saved: { error: `Nie można odczytać zapisów: ${error.message}` }, kept: [] }),
      ),
    [],
  );

  useEffect(() => {
    void importLegacy()
      .catch(() => undefined)
      .then(reload);
  }, [reload]);

  useEffect(() => {
    if (!session) return;
    const target = slot.current;
    setUnsaved((n) => n + 1);
    writing.current = writing.current
      .then(() => writeSlot(target, serializeSave(session)))
      .then(
        () => setSaveError(null),
        () => setSaveError('Nie udało się zapisać gry w tej przeglądarce. Ostatni poprawny zapis pozostał bez zmian.'),
      )
      .finally(() => setUnsaved((n) => n - 1));
  }, [session]);

  /** The game is a career: it has no last week. */
  const start = useCallback(
    (seed: string) => {
      resolving.current = 0;
      setEngineError(null);
      setBusy('Tworzę nową karierę…');
      const previous = library?.saved.data;
      const aside = previous ? freeSlot(previous, library!.kept) : undefined;
      writing.current = writing.current
        // A career of an older version is never overwritten: it moves to its own slot.
        .then(() => (aside ? writeSlot(aside, serializeSave(previous!)) : undefined))
        .catch(() => setSaveError('Nie udało się odłożyć starej kariery.'))
        .then(
          () =>
            new Promise<void>((done) =>
              afterPaint(() => {
                slot.current = MAIN_SLOT;
                setSession({ state: createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null }), pending: [] });
                setBusy(null);
                done();
              }),
            ),
        );
    },
    [library],
  );

  const resume = useCallback(async (key: string = MAIN_SLOT) => {
    await writing.current;
    const content = await readSlot(key);
    slot.current = key;
    resolving.current = 0;
    setEngineError(null);
    if (content.data) {
      setSaveError(content.restored ? 'Ostatni zapis był uszkodzony — wczytano poprzedni poprawny stan.' : null);
      setSession(content.data);
    } else {
      await reload();
    }
  }, [reload]);

  const leave = useCallback(() => {
    setSession(null);
    setLibrary(undefined);
    void writing.current.then(reload);
  }, [reload]);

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

  /** Settles the week after the screen has said so; `done` runs on success. */
  const endTurn = (done: () => void): void => {
    if (!session) return;
    const { state, pending } = session;
    // A second click on the same week is ignored.
    if (resolving.current === state.turn) return;
    resolving.current = state.turn;
    setBusy(`Rozliczam tydzień ${state.turn}…`);
    afterPaint(() => {
      try {
        setSession({ state: resolveTurn(state, pending, { expectedTurn: state.turn }), pending: [] });
        setEngineError(null);
        done();
      } catch (error) {
        resolving.current = 0;
        setEngineError((error as Error).message);
      }
      setBusy(null);
    });
  };

  return {
    session,
    loading: library === undefined,
    saved: library?.saved ?? {},
    kept: library?.kept ?? [],
    saveError,
    saving: unsaved > 0,
    engineError,
    busy,
    start,
    resume,
    leave,
    queue,
    unqueue,
    endTurn,
  };
}

export type GameApi = ReturnType<typeof useGame>;
