/**
 * WORLD-01 (game 0.1.5): the economy of 48 companies. CORP-01 rules with sector
 * parameters, income-based household demand, a bounded export trend, events for
 * the new sectors and settings that keep a large world fast.
 */
import type { BySector, Cents } from '../types';
import { deriveBalance, type SectorConfig } from './balance';
import { CORP01 } from './corp01';
import { DYNAMICS, type ShockRule } from './dynamics';
import { SECTOR_SCALE, WORLD48 } from './world48';

const usd = (dollars: number): Cents => dollars * 100;

/** Wage per unit, recipe (units of input per unit, per-mille) and storability. */
const TECHNOLOGY: Record<string, { wage: number; recipe: Partial<BySector<number>>; storable: boolean }> = {
  energy: { wage: 580, recipe: {}, storable: false },
  oil: { wage: 600, recipe: { energy: 500 }, storable: true },
  fuels: { wage: 260, recipe: { oil: 600, energy: 200 }, storable: true },
  logistics: { wage: 630, recipe: { energy: 150, fuels: 200 }, storable: false },
  ore: { wage: 650, recipe: { energy: 1000 }, storable: true },
  steel: { wage: 900, recipe: { ore: 800, energy: 1000, logistics: 400 }, storable: true },
  food: { wage: 780, recipe: { energy: 400, logistics: 300 }, storable: true },
  construction: { wage: 2400, recipe: { steel: 600, energy: 500, logistics: 800 }, storable: false },
  electronics: { wage: 2240, recipe: { steel: 250, energy: 1000, logistics: 300 }, storable: true },
  automotive: { wage: 2000, recipe: { steel: 1000, electronics: 500, energy: 1000, logistics: 500 }, storable: true },
  retail: { wage: 400, recipe: { logistics: 250, energy: 200 }, storable: false },
  realestate: { wage: 660, recipe: { energy: 400, construction: 50 }, storable: false },
};

const sectors = Object.fromEntries(
  WORLD48.sectors.map(({ id }): [string, SectorConfig] => {
    const { price, units, fixedShare } = SECTOR_SCALE[id];
    const typical = (units / 4) * price;
    return [
      id,
      {
        basePrice: usd(price),
        wage: usd(TECHNOLOGY[id].wage),
        // Used only where a company states nothing of its own.
        fixedCost: usd(Math.round(typical * fixedShare)),
        recipe: TECHNOLOGY[id].recipe,
        storable: TECHNOLOGY[id].storable,
        openingCash: usd(Math.round(typical * 1.8)),
      },
    ];
  }),
);

const shock = (name: string, extra: Partial<ShockRule> & Pick<ShockRule, 'scope' | 'effect' | 'direction' | 'intensity' | 'causes' | 'signalTitle' | 'title'>): ShockRule => ({
  name, weeklyHazard: 0.004, cooldown: 30, lead: [1, 2], signalChance: 0.6, ramp: 1, plateau: [3, 9], decay: 2, phase: {}, ...extra,
});

const shocks: Record<string, ShockRule> = {
  ...DYNAMICS.shocks,
  'consumption-boom': { ...DYNAMICS.shocks['consumption-boom'], demand: ['households:food', 'households:retail', 'households:logistics', 'households:electronics'] },
  'consumption-slump': { ...DYNAMICS.shocks['consumption-slump'], demand: ['households:food', 'households:retail', 'households:logistics', 'households:electronics'] },
  'systemic-crisis': { ...DYNAMICS.shocks['systemic-crisis'], weeklyHazard: 0.006, demand: ['external:construction', 'external:steel', 'external:automotive', 'external:electronics', 'external:oil', 'households:retail', 'households:automotive'] },
  'oil-constraint': shock('Ograniczenia wydobycia ropy i gazu', {
    scope: 'sector', sector: 'oil', effect: 'capacity', direction: -1, intensity: [0.15, 0.3],
    causes: ['przestoje na platformach', 'limity wydobycia', 'awaria rurociągu przesyłowego'],
    signalTitle: 'Napięcia w wydobyciu ropy i gazu', title: 'Ograniczone wydobycie ropy i gazu',
  }),
  'refinery-problem': shock('Problemy rafinerii', {
    scope: 'firm', sector: 'fuels', effect: 'capacity', direction: -1, intensity: [0.3, 0.55], weeklyHazard: 0.003,
    causes: ['pożar instalacji', 'przedłużony przegląd', 'zanieczyszczony wsad'],
    signalTitle: 'Niepokojące doniesienia z rafinerii', title: 'Rafineria ogranicza produkcję',
  }),
  'chip-shortage': shock('Niedobór komponentów elektronicznych', {
    scope: 'sector', sector: 'electronics', effect: 'capacity', direction: -1, intensity: [0.18, 0.35], plateau: [4, 12],
    causes: ['braki materiałów od zagranicznych poddostawców', 'przestoje linii montażowych'],
    signalTitle: 'Dostawy komponentów są zagrożone', title: 'Brakuje komponentów elektronicznych',
  }),
  'car-boom': shock('Wzrost popytu na samochody', {
    scope: 'demand', demand: ['households:automotive', 'external:automotive'], effect: 'demand', direction: 1, intensity: [0.15, 0.35], ramp: 3, plateau: [8, 20], decay: 4,
    phase: { expansion: 1.6, recession: 0.3 }, causes: ['nowe modele i tańsze finansowanie u odbiorców', 'zamówienia flotowe z zagranicy'],
    signalTitle: 'Salony notują więcej zamówień', title: 'Wzrost popytu na samochody',
  }),
  'car-slump': shock('Spadek popytu na samochody', {
    scope: 'demand', demand: ['households:automotive', 'external:automotive'], effect: 'demand', direction: -1, intensity: [0.18, 0.4], ramp: 3, plateau: [8, 20], decay: 4,
    phase: { slowdown: 1.5, recession: 1.8, expansion: 0.4 }, causes: ['klienci odkładają zakupy dóbr trwałych', 'cła u odbiorców'],
    signalTitle: 'Zamówienia na samochody słabną', title: 'Spadek popytu na samochody',
  }),
  'retail-slump': shock('Spadek sprzedaży detalicznej', {
    scope: 'demand', demand: ['households:retail'], effect: 'demand', direction: -1, intensity: [0.12, 0.25], ramp: 2, plateau: [6, 16], decay: 3,
    phase: { recession: 1.7, expansion: 0.5 }, causes: ['gospodarstwa przenoszą zakupy na później', 'spadek ruchu w sklepach'],
    signalTitle: 'Sklepy widzą mniejszy ruch', title: 'Spadek sprzedaży detalicznej',
  }),
  'property-boom': shock('Wzrost popytu na powierzchnie', {
    scope: 'demand', demand: ['households:realestate'], effect: 'demand', direction: 1, intensity: [0.1, 0.22], ramp: 4, plateau: [10, 24], decay: 5,
    phase: { expansion: 1.5, recession: 0.3 }, causes: ['rośnie liczba najemców', 'nowe firmy szukają powierzchni'],
    signalTitle: 'Najemcy szukają więcej miejsca', title: 'Wzrost popytu na nieruchomości',
  }),
  'property-slump': shock('Spadek popytu na powierzchnie', {
    scope: 'demand', demand: ['households:realestate'], effect: 'demand', direction: -1, intensity: [0.12, 0.25], ramp: 4, plateau: [10, 24], decay: 5,
    phase: { recession: 1.8, expansion: 0.4 }, causes: ['najemcy ograniczają powierzchnię', 'rosną pustostany'],
    signalTitle: 'Przybywa wolnych powierzchni', title: 'Spadek popytu na nieruchomości',
  }),
};

const circulation = {
  households: { above: usd(25_000_000), rate: 1 },
  marketFund: { above: usd(14_000_000), rate: 1 },
};

export const WORLD01 = deriveBalance(CORP01, 'world01', 'WORLD-01', {
  worldId: WORLD48.id,
  sectors: sectors as BySector<SectorConfig>,
  // Weekly units of an ordinary week; incomes and prices move them.
  finalDemand: {
    households: { energy: 65, fuels: 26.3, logistics: 18.1, food: 75.2, electronics: 8.1, automotive: 4.8, retail: 110.7, realestate: 45.8 },
    external: { oil: 46.6, fuels: 25.5, steel: 15.1, construction: 26.9, electronics: 17.5, automotive: 11.9, food: 22.4, ore: 11.6 },
  },
  elasticity: {
    households: { energy: 0.15, fuels: 0.3, food: 0.25, electronics: 0.8, automotive: 1.1, retail: 0.5, realestate: 0.3 },
    external: { oil: 0.6, fuels: 0.5, steel: 0.8, construction: 0.9, electronics: 0.8, automotive: 0.9, food: 0.4, ore: 0.5 },
    minMultiplier: 0.5,
    maxMultiplier: 1.5,
  },
  /** Durable goods are bought unevenly. */
  demandNoiseBySector: { automotive: 3, electronics: 2.2, construction: 1.5 },
  households: {
    propensity: 0.98,
    draw: 0.025,
    buffer: 4,
    smoothing: 0.1,
    incomeElasticity: { energy: 0.2, fuels: 0.5, logistics: 0.5, food: 0.25, electronics: 1.3, automotive: 1.5, retail: 0.9, realestate: 0.6 },
    bounds: [0.75, 1.3],
  },
  growth: {
    drift: { expansion: 0.0035, slowdown: -0.001, recession: -0.004, recovery: 0.002 },
    reversion: 0.008,
    noise: 0.004,
    bounds: [0.85, 1.3],
  },
  accounts: {
    investor: CORP01.accounts.investor,
    system: {
      ...CORP01.accounts.system,
      households: usd(4_200_000),
      external: usd(50_000_000),
      marketFund: usd(8_000_000),
    },
  },
  circulation,
  maintenance: {
    sectorCost: { energy: 2.4, oil: 2, fuels: 1.5, logistics: 1.5, ore: 1.5, steel: 1.45, food: 1.45, construction: 1.2, electronics: 1.6, automotive: 1.2, retail: 1.3, realestate: 2.2 },
  },
  corp: {
    buildCost: { energy: 4, oil: 4, fuels: 3, logistics: 3.5, ore: 3.5, steel: 2.5, food: 2.5, construction: 1.8, electronics: 3, automotive: 2, retail: 2, realestate: 4 },
    imports: {
      ore: { units: 9, markup: 1.35 },
      oil: { units: 12, markup: 1.35 },
      steel: { units: 6, markup: 1.3 },
      electronics: { units: 4, markup: 1.3 },
    },
  },
  exchange: { fund: { ...CORP01.exchange!.fund, reserve: usd(2_000_000) } },
  rules: { actionsPerTurn: 150 },
  ai: { sharedHorizon: 8 },
  history: { ledgerWeeks: 6, decisionWeeks: 26 },
  dynamics: {
    shocks,
    maxConcurrent: 8,
    failure: {
      ...DYNAMICS.failure,
      // Four times the companies, far from four times the news.
      base: 0.0028,
      sector: { energy: 1.2, oil: 1.3, fuels: 1.3, logistics: 0.9, ore: 1.3, steel: 1.2, food: 0.8, construction: 0.7, electronics: 0.9, automotive: 0.9, retail: 0.5, realestate: 0.4 },
    },
    cycle: {
      ...DYNAMICS.cycle,
      keys: ['external:construction', 'external:steel', 'external:oil', 'external:electronics', 'external:automotive', 'households:energy', 'households:logistics', 'households:food', 'households:electronics', 'households:automotive', 'households:retail', 'households:realestate'],
      /** Durable goods swing more with the cycle, necessities less. */
      // Households already feel the cycle through their wages; the direct push is mild.
      sensitivity: {
        'households:food': 0.15, 'households:energy': 0.2, 'households:logistics': 0.3, 'households:retail': 0.4,
        'households:realestate': 0.2, 'households:electronics': 0.7, 'households:automotive': 0.9,
        'external:automotive': 1.2, 'external:electronics': 1, 'external:construction': 0.8, 'external:steel': 0.8, 'external:oil': 0.6,
      },
    },
  },
});
