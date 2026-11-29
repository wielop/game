/**
 * What every market participant may know. AI decisions and analysis tools receive
 * this view only: no seed, no event schedule, no other participant's memory.
 */
import { scenarioConfig, type ScenarioConfig } from './config/scenarios';
import { getBalance } from './config/versions';
import { publicEvents } from './domino/world';
import type { ActiveEvent, CyclePhase, GameState, InvestorId } from './types';

export type PublicRules = Pick<
  ScenarioConfig,
  'investors' | 'elasticityEnabled' | 'storageEnabled' | 'dividendsEnabled'
> & { turns: number | null };


export type PublicView = Readonly<
  Pick<
    GameState,
    | 'balanceVersion'
    | 'turn'
    | 'accounts'
    | 'shares'
    | 'firms'
    | 'prices'
    | 'priceHistory'
    | 'sectorReports'
    | 'valuationHistory'
    | 'volumeHistory'
    | 'news'
    | 'decisions'
    | 'wealthHistory'
    | 'market'
    | 'households'
  > & {
    rules: PublicRules;
    investors: InvestorId[];
    /** Living economy only: events in progress and the published state of the cycle. */
    events?: ActiveEvent[];
    economy?: { phase: CyclePhase; since: number };
  }
>;

export function publicView(state: GameState): PublicView {
  const scenario = scenarioConfig(state.scenarioId);
  return {
    balanceVersion: state.balanceVersion,
    turn: state.turn,
    accounts: state.accounts,
    shares: state.shares,
    firms: state.firms,
    prices: state.prices,
    priceHistory: state.priceHistory,
    sectorReports: state.sectorReports,
    valuationHistory: state.valuationHistory,
    volumeHistory: state.volumeHistory,
    news: state.news.filter((n) => n.turn <= state.turn),
    decisions: state.decisions,
    wealthHistory: state.wealthHistory,
    rules: {
      turns: state.turns,
      investors: scenario.investors,
      elasticityEnabled: scenario.elasticityEnabled,
      storageEnabled: scenario.storageEnabled,
      dividendsEnabled: scenario.dividendsEnabled,
    },
    investors: scenario.investors,
    ...(state.market ? { market: state.market } : {}),
    ...(state.households ? { households: state.households } : {}),
    ...(state.world
      ? {
          events: publicEvents(getBalance(state.balanceVersion), state.world, state.turn),
          economy: { phase: state.world.cycle.published.phase, since: state.world.cycle.published.week },
        }
      : {}),
  };
}
