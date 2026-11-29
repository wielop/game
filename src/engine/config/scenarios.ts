import type { FirmId, NewsItem, InvestorId } from '../types';

/** News scheduled by a scenario. It is published only when its week opens. */
export type ScriptedNews = Omit<NewsItem, 'id'> & { id: string };

export interface CapacityEvent {
  id: string;
  name: string;
  firmId: FirmId;
  /** First and last production week affected (inclusive). */
  startTurn: number;
  endTurn: number;
  capacityLoss: number;
  news: ScriptedNews[];
}

export interface ScenarioConfig {
  id: string;
  name: string;
  turns: number;
  /** Set for scenarios that must not follow the current default balance. */
  balanceVersion?: string;
  investors: InvestorId[];
  /** Seeded weekly variation of final demand (+/- fraction). */
  demandNoise: number;
  elasticityEnabled: boolean;
  storageEnabled: boolean;
  dividendsEnabled: boolean;
  events: CapacityEvent[];
  openingNews: ScriptedNews[];
}

const nordOutage: CapacityEvent = {
  id: 'nord-outage',
  name: 'Awaria Nord Energy',
  firmId: 'nord',
  startTurn: 4,
  endTurn: 6,
  capacityLoss: 0.6,
  news: [
    {
      id: 'nord-signal',
      turn: 2,
      kind: 'warning',
      category: 'event',
      title: 'Zaległości konserwacyjne w Nord Energy',
      body: 'Związkowcy i dostawcy części mówią o odkładanych przeglądach bloków energetycznych. Spółka nie komentuje. Nie wiadomo, czy i kiedy przełoży się to na produkcję.',
      firmIds: ['nord'],
      causeId: 'nord-outage',
      importance: 2,
      risk: { firmId: 'nord', level: 'low' },
    },
    {
      id: 'nord-report',
      turn: 3,
      kind: 'warning',
      category: 'event',
      title: 'Raport techniczny: podwyższone ryzyko awarii Nord Energy',
      body: 'Niezależny audyt ocenia ryzyko awarii w najbliższych tygodniach jako podwyższone. Audytorzy nie wskazują terminu ani skali. Nord Energy odpowiada za ponad połowę mocy energetycznych w gospodarce.',
      firmIds: ['nord'],
      causeId: 'nord-outage',
      importance: 3,
      risk: { firmId: 'nord', level: 'elevated' },
    },
    {
      id: 'nord-failure',
      turn: 5,
      kind: 'fact',
      category: 'event',
      title: 'Awaria w Nord Energy: moce ograniczone o około 60%',
      body: 'W minionym tygodniu doszło do awarii. Spółka pracuje na około 40% mocy. Energii brakuje dla przemysłu; gospodarstwa domowe mają pierwszeństwo dostaw. Termin naprawy nie został podany.',
      firmIds: ['nord'],
      causeId: 'nord-outage',
      importance: 3,
      outage: { firmId: 'nord', capacityLoss: 0.6, status: 'active' },
    },
    {
      id: 'nord-repair-forecast',
      turn: 6,
      kind: 'forecast',
      category: 'event',
      title: 'Nord Energy: naprawy postępują',
      body: 'Według wykonawcy przywrócenie mocy w ciągu jednego–dwóch tygodni jest prawdopodobne, ale niepotwierdzone. Ten tydzień spółka nadal pracuje na ograniczonych mocach.',
      firmIds: ['nord'],
      causeId: 'nord-outage',
      importance: 2,
      outage: { firmId: 'nord', capacityLoss: 0.6, status: 'ending' },
    },
    {
      id: 'nord-restored',
      turn: 7,
      kind: 'fact',
      category: 'event',
      title: 'Nord Energy przywraca pełne moce',
      body: 'Od tego tygodnia bloki Nord Energy pracują normalnie. Ceny w łańcuchu dostaw reagują z opóźnieniem — obniżają się stopniowo.',
      firmIds: ['nord'],
      causeId: 'nord-outage',
      importance: 3,
      outage: { firmId: 'nord', capacityLoss: 0.6, status: 'resolved' },
    },
  ],
};

const openingNews: ScriptedNews[] = [
  {
    id: 'brief-start',
    turn: 1,
    kind: 'fact',
    category: 'briefing',
    title: 'Otwarcie rynku',
    body: 'Wszystkie udziały 12 spółek należą do Funduszu rynku. Masz 250 000 $ — tyle samo co każdy konkurent. Liczy się majątek, który da się faktycznie spieniężyć.',
    firmIds: [],
    importance: 3,
  },
  {
    id: 'brief-energy',
    turn: 1,
    kind: 'fact',
    category: 'briefing',
    title: 'Energia napędza cały łańcuch',
    body: 'Każdy sektor poza samą energetyką zużywa energię. Brak energii ogranicza rudę i transport, a przez nie stal, żywność i budownictwo. Sprawdź to na mapie gospodarczej.',
    firmIds: ['nord', 'volta'],
    importance: 2,
  },
];

export const SCENARIOS: Record<string, ScenarioConfig> = {
  'energy-crisis': {
    id: 'energy-crisis',
    name: 'Kryzys energetyczny',
    turns: 12,
    investors: ['player', 'kane', 'voss', 'crowe'],
    demandNoise: 0.04,
    elasticityEnabled: true,
    storageEnabled: true,
    dividendsEnabled: true,
    events: [nordOutage],
    openingNews,
  },
  /** M0 reference: physical economy only, matching stress_test.py. */
  'reference-baseline': {
    id: 'reference-baseline',
    name: 'Referencja: gospodarka bazowa',
    turns: 12,
    balanceVersion: '0.1.0',
    investors: [],
    demandNoise: 0,
    elasticityEnabled: false,
    storageEnabled: false,
    dividendsEnabled: false,
    events: [],
    openingNews: [],
  },
  'reference-shock': {
    id: 'reference-shock',
    name: 'Referencja: szok energetyczny',
    turns: 12,
    balanceVersion: '0.1.0',
    investors: [],
    demandNoise: 0,
    elasticityEnabled: false,
    storageEnabled: false,
    dividendsEnabled: false,
    events: [nordOutage],
    openingNews: [],
  },
};

export function scenarioConfig(id: string): ScenarioConfig {
  const scenario = SCENARIOS[id];
  if (!scenario) throw new Error(`Unknown scenario: ${id}`);
  return scenario;
}
