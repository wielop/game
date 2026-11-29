/** Measurements taken from finished headless games. */
import { investorAttribution, marketAttribution } from '../../src/engine/analysis';
import { getBalance } from '../../src/engine/config/versions';
import { FIRMS } from '../../src/engine/config/world';
import { buyCost } from '../../src/engine/exchange';
import { FULL_CONDITION } from '../../src/engine/maintenance';
import { ranking } from '../../src/engine/scoring';
import { INVESTOR_IDS, SECTOR_IDS, type GameState, type InvestorId } from '../../src/engine/types';

export const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
export const quantile = (v: number[], q: number) =>
  [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.max(0, Math.floor(q * v.length)))];

export interface Distribution {
  mean: number;
  median: number;
  p10: number;
  p90: number;
  min: number;
  max: number;
  /** Share of games ending below the starting capital. */
  lossShare: number;
}

export function distribution(returns: number[]): Distribution {
  return {
    mean: mean(returns),
    median: quantile(returns, 0.5),
    p10: quantile(returns, 0.1),
    p90: quantile(returns, 0.9),
    min: Math.min(...returns),
    max: Math.max(...returns),
    lossShare: returns.filter((r) => r < 0).length / returns.length,
  };
}

/** One game reduced to numbers; kept small so thousands fit in memory. */
export interface GameRecord {
  returns: Record<InvestorId, number>;
  places: Record<InvestorId, number>;
  attribution: Record<string, number>;
  market: Record<string, number>;
  trades: number;
  turnover: number;
  controlled: number;
  floorShare: number;
  atFloorStart: number;
  cost51: Record<string, number>;
  priceStart: Record<string, number>;
  firmReturn: Record<string, number>;
  firmYield: Record<string, number>;
  conditionEnd: number;
  conditionMin: number;
  arrearsFirms: number;
  maintenanceSpend: number;
  storageSpend: number;
  priceMin: Record<string, number>;
  priceMax: Record<string, number>;
  system: Record<string, number>;
  externalMin: number;
  ebitdaEarly: number;
  ebitdaLate: number;
}

export function record(game: GameState): GameRecord {
  const balance = getBalance(game.balanceVersion);
  const start = balance.accounts.investor;
  const last = game.wealthHistory.at(-1)!;
  const table = ranking(last, [...INVESTOR_IDS]);
  const first = game.valuationHistory[0];
  const end = game.valuationHistory.at(-1)!;
  const weeks = game.sectorReports.length;
  const valuations = game.valuationHistory.slice(1).flatMap((v) => Object.values(v));
  const paid = (reason: string) => game.ledger.filter((t) => t.reason === reason).reduce((a, t) => a + t.amount, 0);
  let externalMin = game.openingAccounts.external;
  let external = externalMin;
  for (const t of game.ledger) {
    if (t.from === 'external') external -= t.amount;
    if (t.to === 'external') external += t.amount;
    externalMin = Math.min(externalMin, external);
  }
  const attribution = investorAttribution(game, 'player');
  const marketParts = marketAttribution(game);
  const ebitda = (from: number, to: number) =>
    mean(FIRMS.map((f) => mean(game.firms[f.id].reports.slice(from, to).map((r) => r.ebitda)))) * FIRMS.length;
  const dividendsPerShare = (id: string) =>
    game.firms[id].reports.reduce((a, r) => a + r.dividends / balance.market.sharesPerFirm, 0);

  return {
    returns: Object.fromEntries(INVESTOR_IDS.map((id) => [id, last.values[id].realizable / start - 1])) as GameRecord['returns'],
    places: Object.fromEntries(table.map((r) => [r.investorId, r.place])) as GameRecord['places'],
    attribution: Object.fromEntries(Object.entries(attribution).map(([k, v]) => [k, (v as number) / start])),
    market: Object.fromEntries(Object.entries(marketParts)) as Record<string, number>,
    trades: game.decisions.filter((d) => d.investorId === 'player').length / weeks,
    turnover: game.volumeHistory.reduce((t, w) => t + Object.values(w).reduce((a, b) => a + b, 0), 0) / weeks,
    controlled: Object.values(game.firms).filter((f) => f.controller).length,
    floorShare: valuations.filter((v) => v.atAssetFloor).length / valuations.length,
    atFloorStart: Object.values(first).filter((v) => v.atAssetFloor).length,
    cost51: Object.fromEntries(FIRMS.map((f) => [f.id, buyCost(balance.market, first[f.id].price, balance.market.controlThreshold)])),
    priceStart: Object.fromEntries(FIRMS.map((f) => [f.id, first[f.id].price])),
    firmReturn: Object.fromEntries(FIRMS.map((f) => [f.id, first[f.id].price > 0 ? (end[f.id].price + dividendsPerShare(f.id)) / first[f.id].price - 1 : 0])),
    firmYield: Object.fromEntries(FIRMS.map((f) => [f.id, first[f.id].price > 0 ? first[f.id].normalizedEbitda / balance.market.sharesPerFirm / first[f.id].price : 0])),
    conditionEnd: mean(Object.values(game.firms).map((f) => f.condition / FULL_CONDITION)),
    conditionMin: Math.min(...Object.values(game.firms).map((f) => f.condition / FULL_CONDITION)),
    arrearsFirms: Object.values(game.firms).filter((f) => f.reports.some((r) => r.arrears > 0)).length,
    maintenanceSpend: paid('maintenance'),
    storageSpend: paid('storage'),
    priceMin: Object.fromEntries(SECTOR_IDS.map((s) => [s, Math.min(...game.priceHistory.map((p) => p[s])) / balance.sectors[s].basePrice])),
    priceMax: Object.fromEntries(SECTOR_IDS.map((s) => [s, Math.max(...game.priceHistory.map((p) => p[s])) / balance.sectors[s].basePrice])),
    system: {
      households: game.accounts.households,
      external: game.accounts.external,
      marketFund: game.accounts.marketFund,
      firms: FIRMS.reduce((a, f) => a + game.accounts[f.id], 0),
      investors: INVESTOR_IDS.reduce((a, id) => a + game.accounts[id], 0),
    },
    externalMin,
    ebitdaEarly: ebitda(0, 3),
    ebitdaLate: ebitda(weeks - 3, weeks),
  };
}
