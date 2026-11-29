/**
 * ECO-13A: investment projects buy real goods and services. A project's quote is
 * split into direct purchases from domestic sectors and specialist equipment from
 * abroad. The purchases are the investor's own and separate from the inputs the
 * contractor consumes to produce them, so nothing is counted twice.
 */
import type { Cents, ProjectType, SectorId } from '../types';

/** Foreign specialist equipment is a supplier of its own, never a domestic sector. */
export const EQUIPMENT = 'equipment';

export type Supplier = SectorId | typeof EQUIPMENT;

export type RecipeKind = 'expansion' | 'automation' | 'efficiency' | 'overhaul' | 'warehouse';

export const recipeKind = (type: ProjectType): RecipeKind =>
  type === 'expansion-s' || type === 'expansion-m' || type === 'expansion-l' ? 'expansion' : type;

/** Shares of the quote in per-mille; each recipe adds up to 1000. */
export type Shares = Partial<Record<Supplier, number>>;

export interface InvestmentRules {
  recipes: Record<RecipeKind, Shares>;
  /** Sector replaces the general recipe of a kind. */
  sectorRecipes: Partial<Record<SectorId, Partial<Record<RecipeKind, Shares>>>>;
  /** A large expansion needs more specialist technology, taken from construction (per-mille). */
  largeExpansionEquipment: number;
  /** Modern plants fit more electronics, taken from steel (per-mille). */
  modernElectronics: number;
  /** Part of every domestic share bought from home; the rest becomes foreign equipment. */
  domesticShare: number;
  /** Deliveries are spread over this multiple of the project's duration. */
  spread: number;
  /** A late order may ask for at most this many weekly tranches at once. */
  catchUp: number;
  /** Approved budget above the quote. */
  contingency: number;
  /** One approval of more money, as a share of the quote, and how often a board gives it. */
  raiseStep: number;
  boardRaises: number;
  maxRaises: number;
  /** A domestic price above this multiple of the price at ordering is refused. */
  priceTolerance: number;
  /** Weeks of tranches an order must lag before foreign substitutes are bought. */
  lateWeeks: number;
  /** Foreign substitutes: weekly units for the whole economy and price over the base price. */
  imports: Partial<Record<SectorId, { units: number; markup: number }>>;
  /** Foreign equipment: price of one unit, weekly units for the whole economy, weeks until first delivery. */
  equipment: { price: Cents; units: number; lead: number };
  /** Share of a delivered, storable input a cancelled project gets back into stock. */
  salvage: number;
  /** Weight of one-off investment orders in a board's expansion estimate. */
  backlogWeight: number;
  /** A board starts nothing new while a supplier's order book exceeds this many weeks. */
  longestQueue: number;
}

export const INVESTMENT: InvestmentRules = {
  recipes: {
    expansion: { construction: 500, steel: 200, electronics: 150, equipment: 150 },
    automation: { construction: 100, steel: 100, electronics: 500, equipment: 300 },
    efficiency: { construction: 150, steel: 150, electronics: 400, equipment: 300 },
    overhaul: { construction: 400, steel: 200, electronics: 100, equipment: 300 },
    warehouse: { construction: 600, steel: 200, electronics: 100, equipment: 100 },
  },
  sectorRecipes: {
    // Networks and power plants: heavy steel and imported turbines.
    energy: { expansion: { construction: 350, steel: 250, electronics: 150, equipment: 250 } },
    oil: { expansion: { construction: 350, steel: 300, electronics: 100, equipment: 250 } },
    // Buildings are mostly construction work.
    realestate: { expansion: { construction: 750, steel: 150, electronics: 50, equipment: 50 } },
    retail: { expansion: { construction: 650, steel: 100, electronics: 150, equipment: 100 } },
    // Chip plants depend on foreign machinery.
    electronics: { expansion: { construction: 300, steel: 100, electronics: 200, equipment: 400 } },
    // Hauliers buy vehicles.
    logistics: { expansion: { construction: 250, steel: 150, electronics: 100, automotive: 350, equipment: 150 } },
  },
  largeExpansionEquipment: 50,
  modernElectronics: 50,
  domesticShare: 1,
  spread: 1,
  catchUp: 1.5,
  contingency: 0.15,
  raiseStep: 0.15,
  boardRaises: 2,
  maxRaises: 4,
  priceTolerance: 1.3,
  lateWeeks: 2,
  imports: {
    construction: { units: 2.5, markup: 1.45 },
    steel: { units: 5, markup: 1.3 },
    electronics: { units: 4, markup: 1.3 },
    automotive: { units: 1.5, markup: 1.3 },
  },
  equipment: { price: 100_000, units: 300, lead: 2 },
  salvage: 0.5,
  backlogWeight: 0.35,
  longestQueue: 6,
};
