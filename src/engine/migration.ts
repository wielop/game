/**
 * Upgrades saves written by older versions. A migrated game keeps the balance it
 * was started with; only the shape of the data changes.
 */
import { worldOf } from './config/world';
import { scenarioConfig } from './config/scenarios';
import { accumulate, emptyTotals } from './analysis';
import { getBalance } from './config/versions';

import { FULL_CONDITION, replacementValue } from './maintenance';
import type { SaveData } from './serialization';
import { type GameState, type Order, type Valuation } from './types';

const withUpkeep = (order: Order): Order =>
  order.type === 'policy' ? { ...order, maintenance: order.maintenance ?? 'standard' } : order;

/** Schema 1 (game 0.1.0) -> 2: game length, technical condition, upkeep and valuation parts. */
function fromSchema1(data: SaveData): SaveData {
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  const { state } = copy;
  const balance = getBalance(state.balanceVersion);
  const { ebitdaMultiple, ppeFloor, inventoryHaircut } = balance.valuation;

  for (const { id } of worldOf(balance).firms) {
    const firm = state.firms[id];
    firm.condition = FULL_CONDITION;
    firm.policy = { ...firm.policy, maintenance: 'standard' };
    firm.bookEquityBase = state.openingAccounts[id] + replacementValue(balance, id);
    firm.reports = firm.reports.map((r) => ({
      ...r, storageCost: 0, maintenance: 0, levy: 0, condition: FULL_CONDITION,
    }));

    // The parts of every past valuation follow from the balance sheet of that week.
    state.valuationHistory = state.valuationHistory.map((week, index) => {
      const report = index === 0 ? undefined : firm.reports[index - 1];
      const old = week[id];
      const ppe = report ? report.ppe : replacementValue(balance, id);
      const parts: Valuation = {
        ...old,
        earningsValue: ebitdaMultiple * Math.max(0, old.normalizedEbitda),
        floorValue: Math.round(ppeFloor * ppe),
        cash: report ? report.cash : state.openingAccounts[id],
        inventoryValue: Math.round(inventoryHaircut * (report?.inventoryValue ?? 0)),
        arrears: report?.arrears ?? 0,
        backlog: 0,
      };
      return { ...week, [id]: parts };
    });
  }
  state.decisions = state.decisions.map((d) => ({ ...d, order: withUpkeep(d.order) }));
  state.historyWeeks = null;
  state.historyStart = 0;
  state.checkpoint = { ...state.openingAccounts };
  state.totals = rebuildTotals(state);
  state.turns = scenarioConfig(state.scenarioId).turns;
  state.schemaVersion = 2;
  return { state, pending: copy.pending.map(withUpkeep) };
}

/** Lifetime totals from the complete history that old saves still carry. */
function rebuildTotals(state: GameState): GameState['totals'] {
  const balance = getBalance(state.balanceVersion);
  const { market } = balance;
  const investors = worldOf(balance).investorIds;
  const totals = Object.fromEntries(investors.map((id) => [id, emptyTotals()])) as GameState['totals'];
  const held = Object.fromEntries(investors.map((id) => [id, {} as Record<string, number>]));
  for (let week = 1; week < state.valuationHistory.length; week++) {
    for (const id of investors) {
      const trades = state.decisions.flatMap((d) =>
        d.turn === week && d.investorId === id && d.order.type !== 'policy' && d.filledShares
          ? [{ firmId: d.order.firmId, side: d.order.type as 'buy' | 'sell', shares: d.filledShares, amount: d.amount! }]
          : [],
      );
      for (const t of trades) {
        held[id][t.firmId] = (held[id][t.firmId] ?? 0) + (t.side === 'buy' ? t.shares : -t.shares);
      }
      accumulate(market, totals[id], {
        before: state.valuationHistory[week - 1],
        after: state.valuationHistory[week],
        held: held[id],
        trades,
        dividends: state.ledger
          .filter((t) => t.turn === week && t.reason === 'dividend' && t.to === id)
          .map((t) => ({ firmId: t.firmId!, amount: t.amount })),
        levy: 0,
      });
    }
  }
  return totals;
}

/**
 * Schema 2 (game 0.1.1) -> 3: optional state of the living economy. Older careers
 * keep their balance and scenario, so nothing about their course changes.
 */
function fromSchema2(data: SaveData): SaveData {
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  copy.state.schemaVersion = 3;
  return copy;
}

/** Schema 3 (game 0.1.2) -> 4: optional capital market state; older careers keep their rules. */
function fromSchema3(data: SaveData): SaveData {
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  copy.state.schemaVersion = 4;
  return copy;
}

/** Schema 4 (game 0.1.3) -> 5: optional company investments; older careers keep their rules. */
function fromSchema4(data: SaveData): SaveData {
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  copy.state.schemaVersion = 5;
  return copy;
}

/**
 * Schema 5 (game 0.1.4) -> 6: optional household incomes and export trend. Only
 * unreleased builds wrote the large world with schema 5; their cast of
 * competitors differs, so such a career cannot be continued.
 */
function fromSchema5(data: SaveData): SaveData {
  if (data.state.balanceVersion === 'world01') {
    throw new RangeError('Ten zapis powstał w roboczej wersji gry z inną liczbą rywali i nie można go kontynuować.');
  }
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  copy.state.schemaVersion = 6;
  return copy;
}

/** Schema 6 (game 0.1.5) -> 7: optional investment orders and economy record; older careers keep their rules. */
function fromSchema6(data: SaveData): SaveData {
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  copy.state.schemaVersion = 7;
  return copy;
}

/** Schema 7 (game 0.1.6) -> 8: optional prices and market shares; older careers keep their rules. */
function fromSchema7(data: SaveData): SaveData {
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  copy.state.schemaVersion = 8;
  return copy;
}

/** Schema 8 (game 0.1.7) -> 9: optional bids, ventures, offerings and share counts; older careers keep their rules. */
function fromSchema8(data: SaveData): SaveData {
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  copy.state.schemaVersion = 9;
  return copy;
}

/** Schema 9 (game 0.1.8) -> 10: optional institutions and foreign earnings; older careers keep their rules. */
function fromSchema9(data: SaveData): SaveData {
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  copy.state.schemaVersion = 10;
  return copy;
}

/** Schema 10 (game 0.1.9) -> 11: optional banks, loans and savings; older careers keep their rules. */
function fromSchema10(data: SaveData): SaveData {
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  copy.state.schemaVersion = 11;
  return copy;
}

/** Schema 11 (game 0.2.0) -> 12: optional supply contracts; older careers keep their rules. */
function fromSchema11(data: SaveData): SaveData {
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  copy.state.schemaVersion = 12;
  return copy;
}

/** Schema 12 (game 0.2.1) -> 13: optional market in claims; older careers keep their rules. */
function fromSchema12(data: SaveData): SaveData {
  const copy = JSON.parse(JSON.stringify(data)) as SaveData;
  copy.state.schemaVersion = 13;
  return copy;
}

export function migrateSave(data: SaveData): SaveData {
  let current = data;
  if (current.state.schemaVersion === 1) current = fromSchema1(current);
  if (current.state.schemaVersion === 2) current = fromSchema2(current);
  if (current.state.schemaVersion === 3) current = fromSchema3(current);
  if (current.state.schemaVersion === 4) current = fromSchema4(current);
  if (current.state.schemaVersion === 5) current = fromSchema5(current);
  if (current.state.schemaVersion === 6) current = fromSchema6(current);
  if (current.state.schemaVersion === 7) current = fromSchema7(current);
  if (current.state.schemaVersion === 8) current = fromSchema8(current);
  if (current.state.schemaVersion === 9) current = fromSchema9(current);
  if (current.state.schemaVersion === 10) current = fromSchema10(current);
  if (current.state.schemaVersion === 11) current = fromSchema11(current);
  if (current.state.schemaVersion === 12) current = fromSchema12(current);
  return current;
}
