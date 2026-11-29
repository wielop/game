/**
 * DOM-01: parameters of the living economy. Events change capacity, labour cost
 * and end demand only; prices and valuations follow from the economy itself.
 */
import type { CyclePhase, SectorId } from '../types';

export type DemandKey = `households:${SectorId}` | `external:${SectorId}`;

export interface ShockRule {
  name: string;
  /** firm: one company; sector: all companies of a sector; demand: end buyers. */
  scope: 'firm' | 'sector' | 'demand';
  sector?: SectorId;
  demand?: DemandKey[];
  /** What the intensity changes. */
  effect: 'capacity' | 'wage' | 'demand';
  /** Sign applied to the intensity: -1 lowers capacity, cost or demand. */
  direction: 1 | -1;
  /** Chance per week and target of a new event being set in motion. */
  weeklyHazard: number;
  /** Weeks after an end before the same target can suffer the same event. */
  cooldown: number;
  /** Weeks between the decision week and the first affected week (min, max). */
  lead: [number, number];
  /** Share of real events preceded by a public signal. */
  signalChance: number;
  intensity: [number, number];
  ramp: number;
  plateau: [number, number];
  decay: number;
  phase: Partial<Record<CyclePhase, number>>;
  causes: string[];
  /** Headline of the signal and of the fact. */
  signalTitle: string;
  title: string;
}

export interface SignalLevel {
  name: string;
  /** Calibrated: the share of signals of this level that are followed by the event. */
  precision: number;
  /** Share of true signals published at this level. */
  share: number;
}

export interface FailureRule {
  /** Weekly chance of a failure for an as-new plant at normal use. */
  base: number;
  sector: Record<SectorId, number>;
  /** Condition factor 1 + linear*d + square*d^2, d = tens of points below as new. */
  linear: number;
  square: number;
  /** Utilisation factor: idle + perUse * (output / nominal capacity). */
  idle: number;
  perUse: number;
  /** Recent upkeep (paid / required over 12 weeks) below/above these bounds. */
  neglectBelow: number;
  neglectFactor: number;
  careAbove: number;
  careFactor: number;
  /** Extra hazard per failure in the last year (at most three counted). */
  perFailure: number;
  maxHazard: number;
  cooldown: number;
  signalChance: number;
  lead: [number, number];
  severities: { name: 'minor' | 'major' | 'severe'; weight: number; loss: [number, number]; weeks: [number, number] }[];
  /** Repair bill = lost capacity share * this * replacement value. */
  repairCost: number;
}

export interface CycleRule {
  target: Record<CyclePhase, { households: number; external: number }>;
  /** Share of the gap to the target closed each week. */
  smoothing: number;
  /** Weekly random walk of the demand index. */
  jitter: number;
  minWeeks: Record<CyclePhase, number>;
  /** Demand moved by the cycle; absent = the classic five. */
  keys?: string[];
  /** How strongly each of them follows the cycle (1 = fully). */
  sensitivity?: Record<string, number>;
  /** Weekly chance to leave a phase once its minimum length has passed. */
  leave: Record<CyclePhase, number>;
  next: Record<CyclePhase, Partial<Record<CyclePhase, number>>>;
  /** Weeks before economists publish a change of phase. */
  publicationLag: number;
  /** Multipliers of `leave` when the measured economy shows strain or strength. */
  overheating: number;
  weakness: number;
}

export interface DynamicsConfig {
  /** Scale of every event hazard and of event intensity. */
  hazardScale: number;
  intensityScale: number;
  /** At most this many sector and demand events at once (failures not counted). */
  maxConcurrent: number;
  /** After a severe or systemic event hazards are multiplied by `quietFactor`. */
  quietWeeks: number;
  quietFactor: number;
  /** Minimum weeks between systemic crises. */
  systemicSpacing: number;
  /** No capacity event can push a firm below this share. */
  minEventCapacity: number;
  demandBounds: [number, number];
  signalWindow: number;
  levels: SignalLevel[];
  shocks: Record<string, ShockRule>;
  failure: FailureRule;
  cycle: CycleRule;
}

const demandShock = (
  name: string,
  demand: DemandKey[],
  direction: 1 | -1,
  intensity: [number, number],
  phase: ShockRule['phase'],
  causes: string[],
  signalTitle: string,
  title: string,
  extra: Partial<ShockRule> = {},
): ShockRule => ({
  name, scope: 'demand', demand, effect: 'demand', direction, weeklyHazard: 0.006, cooldown: 30, lead: [1, 3],
  signalChance: 0.65, intensity, ramp: 3, plateau: [8, 24], decay: 5, phase, causes, signalTitle, title, ...extra,
});

export const DYNAMICS: DynamicsConfig = {
  hazardScale: 1,
  intensityScale: 1,
  maxConcurrent: 3,
  quietWeeks: 8,
  quietFactor: 0.35,
  systemicSpacing: 104,
  minEventCapacity: 0.25,
  demandBounds: [0.55, 1.5],
  signalWindow: 3,
  levels: [
    { name: 'plotka', precision: 0.2, share: 0.1 },
    { name: 'niskie', precision: 0.35, share: 0.25 },
    { name: 'podwyższone', precision: 0.55, share: 0.45 },
    { name: 'wysokie', precision: 0.75, share: 0.2 },
  ],
  shocks: {
    'energy-constraint': {
      name: 'Ograniczenia techniczne w energetyce', scope: 'sector', sector: 'energy', effect: 'capacity', direction: -1,
      weeklyHazard: 0.007, cooldown: 26, lead: [0, 2], signalChance: 0.6, intensity: [0.12, 0.3], ramp: 0, plateau: [2, 6], decay: 1,
      phase: { expansion: 1.2 },
      causes: ['przeciążenie sieci przesyłowej', 'wymuszone przeglądy po kontroli nadzoru', 'problemy z dostawami paliwa'],
      signalTitle: 'Sieć energetyczna pod obciążeniem', title: 'Ograniczenia mocy w energetyce',
    },
    'mine-problem': {
      name: 'Problemy eksploatacyjne w kopalni', scope: 'firm', sector: 'ore', effect: 'capacity', direction: -1,
      weeklyHazard: 0.007, cooldown: 26, lead: [0, 2], signalChance: 0.55, intensity: [0.25, 0.5], ramp: 0, plateau: [2, 8], decay: 1,
      phase: {},
      causes: ['trudne warunki geologiczne', 'zalanie wyrobiska', 'spór z załogą o warunki pracy'],
      signalTitle: 'Niepokojące doniesienia z kopalni', title: 'Czasowe ograniczenie wydobycia',
    },
    'logistics-disruption': {
      name: 'Ograniczenia w transporcie', scope: 'sector', sector: 'logistics', effect: 'capacity', direction: -1,
      weeklyHazard: 0.007, cooldown: 26, lead: [0, 2], signalChance: 0.55, intensity: [0.15, 0.35], ramp: 0, plateau: [1, 5], decay: 1,
      phase: { expansion: 1.2 },
      causes: ['strajk przewoźników', 'zamknięty węzeł przeładunkowy', 'zatory po nawałnicach'],
      signalTitle: 'Napięcia w branży transportowej', title: 'Ograniczona dostępność transportu',
    },
    'bad-harvest': {
      name: 'Słabsza produkcja rolna', scope: 'sector', sector: 'food', effect: 'capacity', direction: -1,
      weeklyHazard: 0.005, cooldown: 40, lead: [1, 3], signalChance: 0.75, intensity: [0.18, 0.35], ramp: 2, plateau: [5, 12], decay: 3,
      phase: {},
      causes: ['susza w regionach upraw', 'przymrozki', 'choroby upraw'],
      signalTitle: 'Prognozy pogody niekorzystne dla upraw', title: 'Słabsze zbiory ograniczają produkcję żywności',
    },
    'good-harvest': {
      name: 'Obfite zbiory', scope: 'sector', sector: 'food', effect: 'wage', direction: -1,
      weeklyHazard: 0.005, cooldown: 40, lead: [1, 3], signalChance: 0.75, intensity: [0.15, 0.3], ramp: 2, plateau: [5, 12], decay: 3,
      phase: {},
      causes: ['sprzyjająca pogoda', 'rekordowa wydajność upraw'],
      signalTitle: 'Zapowiada się udany sezon rolny', title: 'Obfite zbiory obniżają koszty producentów żywności',
    },
    'construction-boom': demandShock(
      'Wzrost zamówień budowlanych', ['external:construction'], 1, [0.15, 0.35],
      { expansion: 1.8, recovery: 1.3, recession: 0.2 },
      ['program inwestycji infrastrukturalnych u odbiorców zewnętrznych', 'fala nowych projektów deweloperskich'],
      'Rośnie liczba zapytań o roboty budowlane', 'Wzrost zamówień budowlanych',
    ),
    'construction-bust': demandShock(
      'Załamanie zamówień budowlanych', ['external:construction'], -1, [0.18, 0.4],
      { expansion: 0.4, slowdown: 1.6, recession: 2 },
      ['inwestorzy wstrzymują projekty', 'wygasa program inwestycyjny'],
      'Inwestorzy odkładają projekty budowlane', 'Załamanie zamówień budowlanych',
    ),
    'steel-export-boom': demandShock(
      'Wzrost eksportu stali', ['external:steel'], 1, [0.2, 0.45],
      { expansion: 1.6, recovery: 1.3, recession: 0.3 },
      ['przestoje hut za granicą', 'nowe zamówienia przemysłowe z zewnątrz'],
      'Zagraniczni odbiorcy pytają o stal', 'Wzrost popytu eksportowego na stal',
    ),
    'steel-export-bust': demandShock(
      'Spadek eksportu stali', ['external:steel'], -1, [0.2, 0.5],
      { expansion: 0.4, slowdown: 1.6, recession: 1.8 },
      ['tańsza konkurencja zagraniczna', 'cła u odbiorców'],
      'Zamówienia eksportowe na stal słabną', 'Spadek eksportu stali',
    ),
    'consumption-boom': demandShock(
      'Wzrost konsumpcji', ['households:food', 'households:logistics', 'households:energy'], 1, [0.08, 0.18],
      { expansion: 1.5, recession: 0.3 },
      ['poprawa nastrojów konsumentów', 'sezon wzmożonych zakupów'],
      'Nastroje konsumentów się poprawiają', 'Wzrost konsumpcji gospodarstw domowych',
    ),
    'consumption-slump': demandShock(
      'Spadek konsumpcji', ['households:food', 'households:logistics', 'households:energy'], -1, [0.08, 0.2],
      { expansion: 0.4, slowdown: 1.5, recession: 1.8 },
      ['gospodarstwa domowe zaczynają oszczędzać', 'niepewność o dochody'],
      'Konsumenci ostrożniej planują wydatki', 'Spadek konsumpcji gospodarstw domowych',
    ),
    'systemic-crisis': demandShock(
      'Kryzys w całej gospodarce',
      ['external:construction', 'external:steel', 'households:food', 'households:logistics'], -1, [0.22, 0.38],
      { expansion: 0.25, slowdown: 1.5, recession: 1.2, recovery: 0.4 },
      ['gwałtowne załamanie zaufania na rynku zewnętrznym', 'wstrząs w handlu zagranicznym'],
      'Analitycy ostrzegają przed głębokim załamaniem', 'Kryzys uderza w całą gospodarkę',
      { weeklyHazard: 0.009, cooldown: 104, lead: [2, 4], signalChance: 0.8, ramp: 3, plateau: [8, 18], decay: 10 },
    ),
  },
  failure: {
    base: 0.005,
    sector: { energy: 1.2, ore: 1.3, logistics: 0.9, steel: 1.2, food: 0.8, construction: 0.7 },
    linear: 0.4,
    square: 0.25,
    idle: 0.6,
    perUse: 0.6,
    neglectBelow: 0.75,
    neglectFactor: 1.4,
    careAbove: 1.15,
    careFactor: 0.8,
    perFailure: 0.25,
    maxHazard: 0.2,
    cooldown: 8,
    signalChance: 0.55,
    lead: [0, 2],
    severities: [
      { name: 'minor', weight: 0.6, loss: [0.2, 0.35], weeks: [1, 3] },
      { name: 'major', weight: 0.3, loss: [0.4, 0.6], weeks: [2, 5] },
      { name: 'severe', weight: 0.1, loss: [0.65, 0.8], weeks: [4, 8] },
    ],
    repairCost: 0.5,
  },
  cycle: {
    target: {
      expansion: { households: 1.04, external: 1.1 },
      slowdown: { households: 0.99, external: 0.95 },
      recession: { households: 0.94, external: 0.82 },
      recovery: { households: 0.99, external: 0.98 },
    },
    smoothing: 0.15,
    jitter: 0.006,
    minWeeks: { expansion: 20, slowdown: 8, recession: 12, recovery: 10 },
    leave: { expansion: 0.035, slowdown: 0.1, recession: 0.07, recovery: 0.09 },
    next: {
      expansion: { slowdown: 1 },
      slowdown: { recession: 0.55, expansion: 0.45 },
      recession: { recovery: 1 },
      recovery: { expansion: 0.85, slowdown: 0.15 },
    },
    publicationLag: 2,
    overheating: 1.5,
    weakness: 1.5,
  },
};

/** Named variants of the dynamics, compared in docs/DOM_01_REPORT.md. */
export const DYNAMICS_PRESETS = {
  calm: { hazardScale: 0.55, intensityScale: 0.8 },
  standard: { hazardScale: 1, intensityScale: 1 },
  turbulent: { hazardScale: 1.8, intensityScale: 1.2 },
} satisfies Record<string, Partial<DynamicsConfig>>;
