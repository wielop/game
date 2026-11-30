/** Competitor character: same rules and information, different judgement. */
import type { DividendPolicy, InvestorId, MandateType, SectorId } from '../types';

export type AiInvestorId = InvestorId;

export interface Personality {
  /** Laboratory only: shares the estimation errors and watch list of this investor (mirror tests). */
  like?: InvestorId;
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
  /** WORLD-02: founds companies, alone or looking for partners. */
  founds?: 'solo' | 'partner';
  /** CORP-02: how controlled companies compete for customers. */
  market?: 'dominate' | 'expand' | 'turnaround' | 'income';
  /** Optional habits; absent = the defaults the first three competitors use. */
  mandate?: MandateType;
  dividend?: DividendPolicy;
  /** Shares held from which a controlling block is sought, and the premium offered. */
  offerFrom?: number;
  offerPremium?: number;
  /** Pursues control in any sector, not only preferred ones. */
  anyTarget?: boolean;
  /** Leaves a holding as soon as it falls this far behind the typical outlook. */
  exitBelow?: number;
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

const BASE = {
  kane: {
    founds: 'solo',
    market: 'dominate',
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
    preferredSectors: ['energy', 'ore', 'logistics', 'oil', 'fuels'],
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
    founds: 'solo',
    market: 'turnaround',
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
    preferredSectors: ['steel', 'construction', 'ore', 'automotive', 'realestate'],
    seeksControl: false,
    buySizes: [12, 24, 36],
    buyThreshold: 0.35,
    sellThreshold: 0.35,
    hurdle: 0,
    weights: { ret: 1.1, strategic: 0.2, synergy: 0, dip: 1.1, risk: 0.8, liquidity: 1.0, concentration: 0.7, cost: 0.35 },
  },
  hale: {
    founds: 'solo',
    market: 'expand',
    name: 'Richard Hale',
    title: 'Przemysłowiec',
    description:
      'Buduje łańcuch produkcyjny od surowca po gotowy wyrób, rozbudowuje zakłady i zostawia w nich zyski.',
    goal: 'Własny, zintegrowany przemysł',
    horizon: 6,
    trust: { low: 0.35, elevated: 0.65 },
    assumedLoss: 0.5,
    assumedDuration: 3,
    forecastError: 0.03,
    secondOrder: true,
    reserve: 0.04,
    defensiveReserve: 0.15,
    maxPosition: 0.45,
    preferredSectors: ['steel', 'electronics', 'automotive', 'construction'],
    seeksControl: true,
    buySizes: [12, 20],
    buyThreshold: 0.3,
    sellThreshold: 0.35,
    hurdle: 0,
    mandate: 'growth',
    dividend: 'standard',
    offerFrom: 25,
    offerPremium: 1.18,
    weights: { ret: 1.0, strategic: 1.0, synergy: 1.2, dip: 0.2, risk: 0.5, liquidity: 0.5, concentration: 0.3, cost: 0.25 },
  },
  mercer: {
    founds: 'partner',
    name: 'Sophia Mercer',
    title: 'Negocjatorka',
    description:
      'Wybiera kilka celów i dochodzi do kontroli przez rozmowy o dużych pakietach.',
    goal: 'Wybrane przejęcia po rozsądnej cenie',
    horizon: 4,
    trust: { low: 0.35, elevated: 0.65 },
    assumedLoss: 0.5,
    assumedDuration: 3,
    forecastError: 0.03,
    secondOrder: true,
    reserve: 0.18,
    defensiveReserve: 0.15,
    maxPosition: 0.35,
    preferredSectors: ['retail', 'food', 'electronics', 'realestate'],
    seeksControl: true,
    buySizes: [10, 18],
    buyThreshold: 0.3,
    sellThreshold: 0.35,
    hurdle: 0,
    mandate: 'profit',
    offerFrom: 15,
    offerPremium: 1.12,
    anyTarget: true,
    weights: { ret: 1.2, strategic: 0.8, synergy: 0.4, dip: 0.4, risk: 0.7, liquidity: 0.9, concentration: 0.5, cost: 0.5 },
  },
  sterling: {
    market: 'income',
    name: 'Arthur Sterling',
    title: 'Inwestor defensywny',
    description:
      'Trzyma rezerwę, ceni dywidendy i stabilne branże, rzadko sprzedaje.',
    goal: 'Spokojny dochód bez dużych strat',
    horizon: 6,
    trust: { low: 0.5, elevated: 0.8 },
    assumedLoss: 0.5,
    assumedDuration: 3,
    forecastError: 0.03,
    secondOrder: true,
    reserve: 0.2,
    defensiveReserve: 0.45,
    maxPosition: 0.2,
    preferredSectors: ['energy', 'food', 'retail', 'realestate'],
    seeksControl: false,
    buySizes: [6, 12],
    buyThreshold: 0.35,
    sellThreshold: 0.55,
    hurdle: 0,
    mandate: 'dividends',
    dividend: 'maximize',
    weights: { ret: 1.0, strategic: 0.4, synergy: 0, dip: 0, risk: 1.4, liquidity: 1.2, concentration: 1.4, cost: 0.5 },
  },
  wolfe: {
    name: 'Adrian Wolfe',
    title: 'Spekulant',
    description:
      'Szybko rotuje portfel, goni najlepsze prognozy i godzi się na duże ryzyko. Dźwignia dojdzie wraz z kredytami.',
    goal: 'Najszybszy wzrost',
    horizon: 3,
    trust: { low: 0.2, elevated: 0.45 },
    assumedLoss: 0.5,
    assumedDuration: 3,
    forecastError: 0.06,
    secondOrder: true,
    reserve: 0.01,
    defensiveReserve: 0.03,
    maxPosition: 0.5,
    preferredSectors: [],
    seeksControl: false,
    buySizes: [15, 30],
    buyThreshold: 0.15,
    sellThreshold: 0.15,
    hurdle: 0,
    exitBelow: -0.02,
    weights: { ret: 1.8, strategic: 0, synergy: 0, dip: 0.7, risk: 0.2, liquidity: 0.3, concentration: 0.2, cost: 0.15 },
  },
  cross: {
    market: 'expand',
    name: 'Dante Cross',
    title: 'Agresor korporacyjny',
    description:
      'Poluje na pakiety kontrolne we wszystkich branżach i przepłaca, by wyprzedzić rywali.',
    goal: 'Kontrola nad jak największą liczbą spółek',
    horizon: 4,
    trust: { low: 0.35, elevated: 0.65 },
    assumedLoss: 0.5,
    assumedDuration: 3,
    forecastError: 0.03,
    secondOrder: true,
    reserve: 0.03,
    defensiveReserve: 0.15,
    maxPosition: 0.6,
    preferredSectors: [],
    seeksControl: true,
    buySizes: [17, 30],
    buyThreshold: 0.3,
    sellThreshold: 0.35,
    hurdle: 0,
    mandate: 'profit',
    offerFrom: 18,
    offerPremium: 1.3,
    anyTarget: true,
    weights: { ret: 0.7, strategic: 1.4, synergy: 0.3, dip: 0.5, risk: 0.3, liquidity: 0.4, concentration: 0.1, cost: 0.15 },
  },
} satisfies Record<string, Personality>;

/** A further competitor: one of the characters above with its own interests and numbers. */
const variant = (base: keyof typeof BASE, own: Partial<Personality> & Pick<Personality, 'name' | 'title' | 'description' | 'goal'>): Personality => ({
  ...BASE[base],
  ...own,
});

export const PERSONALITIES: Record<AiInvestorId, Personality> = {
  ...BASE,
  brandt: variant('sterling', {
    market: 'income',
    name: 'Nadia Brandt', title: 'Rentierka',
    description: 'Żyje z dywidend: skupuje spokojne spółki z handlu i nieruchomości i każe im wypłacać zyski.',
    goal: 'Stały strumień gotówki', preferredSectors: ['realestate', 'retail', 'logistics'],
    seeksControl: true, offerFrom: 25, offerPremium: 1.15, reserve: 0.1, maxPosition: 0.3, buySizes: [10, 16],
  }),
  lindqvist: variant('crowe', {
    market: 'turnaround',
    name: 'Oscar Lindqvist', title: 'Inwestor w wartość',
    description: 'Kupuje tanio względem zysków i czeka. Interesują go surowce, paliwa i żywność.',
    goal: 'Zysk z niedoszacowanych spółek', preferredSectors: ['oil', 'fuels', 'food'],
    horizon: 6, reserve: 0.08, defensiveReserve: 0.3, buySizes: [10, 20],
  }),
  raman: variant('voss', {
    founds: 'partner',
    market: 'expand',
    name: 'Priya Raman', title: 'Strateg technologiczna',
    description: 'Przejmuje producentów elektroniki i aut oraz ich dostawców, inwestując w automatyzację.',
    goal: 'Nowoczesny łańcuch technologiczny', preferredSectors: ['electronics', 'automotive', 'logistics'],
    seeksControl: true, mandate: 'growth', offerFrom: 22, offerPremium: 1.15, maxPosition: 0.45,
    weights: { ret: 1.2, strategic: 0.8, synergy: 0.8, dip: 0.2, risk: 0.6, liquidity: 0.6, concentration: 0.4, cost: 0.3 },
  }),
  reyes: variant('mercer', {
    founds: 'solo',
    market: 'expand',
    name: 'Tomas Reyes', title: 'Konsolidator',
    description: 'Skupuje małe zakłady w dowolnej branży i rozbudowuje je jeden po drugim.',
    goal: 'Portfel wielu kontrolowanych spółek', preferredSectors: ['construction', 'ore', 'food'],
    mandate: 'growth', reserve: 0.06, offerFrom: 12, buySizes: [14, 25], maxPosition: 0.4,
  }),
  falk: variant('sterling', {
    market: 'income',
    name: 'Ingrid Falk', title: 'Strażniczka infrastruktury',
    description: 'Cierpliwie przejmuje energetykę, paliwa i logistykę.',
    goal: 'Bezpieczna kontrola infrastruktury', preferredSectors: ['energy', 'fuels', 'logistics'],
    seeksControl: true, offerFrom: 28, offerPremium: 1.2, reserve: 0.12,
  }),
  zielinski: variant('hale', {
    founds: 'partner',
    name: 'Marek Zieliński', title: 'Potentat spożywczy',
    description: 'Łączy żywność, handel i transport.', goal: 'Od pola do sklepu',
    preferredSectors: ['food', 'retail', 'logistics'],
  }),
  duval: variant('hale', {
    founds: 'partner',
    name: 'Camille Duval', title: 'Deweloperka',
    description: 'Buduje i wynajmuje: stal, budownictwo i nieruchomości.', goal: 'Imperium budowlane',
    preferredSectors: ['construction', 'realestate', 'steel'], mandate: 'profit',
  }),
};

