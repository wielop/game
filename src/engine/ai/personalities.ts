/** Competitor character: same rules and information, different judgement. */
import type { InvestorId, SectorId } from '../types';

export type AiInvestorId = Exclude<InvestorId, 'player'>;

export interface Personality {
  name: string;
  title: string;
  description: string;
  goal: string;
  horizon: number;
  /** Belief that a warning of this level turns into a failure. */
  trust: { low: number; elevated: number };
  assumedLoss: number;
  assumedDuration: number;
  /** Largest random error (+/-) added to each return estimate: judgement, not information. */
  forecastError: number;
  /** Whether shocks are followed through the whole supply chain. */
  secondOrder: boolean;
  /** Minimum cash as a share of wealth, normally and while expecting trouble. */
  reserve: number;
  defensiveReserve: number;
  /** Preferred largest position as a share of wealth. */
  maxPosition: number;
  preferredSectors: SectorId[];
  seeksControl: boolean;
  buySizes: number[];
  buyThreshold: number;
  sellThreshold: number;
  /** Expected return below which a holding is not worth keeping. */
  hurdle: number;
  weights: {
    ret: number;
    strategic: number;
    synergy: number;
    dip: number;
    risk: number;
    liquidity: number;
    concentration: number;
    cost: number;
  };
}

export const PERSONALITIES: Record<AiInvestorId, Personality> = {
  kane: {
    name: 'Marcus Kane',
    title: 'Monopolista',
    description:
      'Skupia kapitał w energetyce, surowcach i logistyce i dąży do pakietów większościowych. Rzadko wierzy ostrzeżeniom i patrzy głównie na spółkę, której dotyczą.',
    goal: 'Kontrola nad wąskimi gardłami gospodarki',
    horizon: 5,
    trust: { low: 0.1, elevated: 0.25 },
    assumedLoss: 0.4,
    assumedDuration: 2,
    forecastError: 0.04,
    secondOrder: false,
    reserve: 0.05,
    defensiveReserve: 0.05,
    maxPosition: 0.75,
    preferredSectors: ['energy', 'ore', 'logistics'],
    seeksControl: true,
    buySizes: [10, 17],
    buyThreshold: 0.45,
    sellThreshold: 0.55,
    hurdle: 0,
    weights: { ret: 0.8, strategic: 1.2, synergy: 0.6, dip: 0, risk: 0.4, liquidity: 0.5, concentration: 0.1, cost: 0.25 },
  },
  voss: {
    name: 'Eleanor Voss',
    title: 'Analityczka makro',
    description:
      'Śledzi zależności między sektorami: ostrzeżenie o jednej spółce przekłada na cały łańcuch dostaw. Dywersyfikuje i ogranicza ekspozycję na zagrożone branże.',
    goal: 'Najlepszy zwrot skorygowany o ryzyko',
    horizon: 4,
    trust: { low: 0.35, elevated: 0.65 },
    assumedLoss: 0.5,
    assumedDuration: 3,
    forecastError: 0.025,
    secondOrder: true,
    reserve: 0.03,
    defensiveReserve: 0.12,
    maxPosition: 0.3,
    preferredSectors: [],
    seeksControl: false,
    buySizes: [8, 15, 24],
    buyThreshold: 0.25,
    sellThreshold: 0.35,
    hurdle: 0,
    weights: { ret: 1.5, strategic: 0, synergy: 0.15, dip: 0.2, risk: 0.9, liquidity: 0.8, concentration: 1.2, cost: 0.35 },
  },
  crowe: {
    name: 'Victor Crowe',
    title: 'Łowca okazji',
    description:
      'Przed kryzysem gromadzi gotówkę, a potem kupuje to, co spadło poniżej wartości. (Handel wierzytelnościami dojdzie w kolejnym etapie.)',
    goal: 'Kupować przecenione aktywa po wstrząsie',
    horizon: 4,
    trust: { low: 0.45, elevated: 0.75 },
    assumedLoss: 0.6,
    assumedDuration: 3,
    forecastError: 0.04,
    secondOrder: true,
    reserve: 0.12,
    defensiveReserve: 0.5,
    maxPosition: 0.45,
    preferredSectors: ['steel', 'construction', 'ore'],
    seeksControl: false,
    buySizes: [12, 24, 36],
    buyThreshold: 0.35,
    sellThreshold: 0.35,
    hurdle: 0,
    weights: { ret: 1.1, strategic: 0.2, synergy: 0, dip: 1.1, risk: 0.8, liquidity: 1.0, concentration: 0.7, cost: 0.35 },
  },
};
