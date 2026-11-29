/**
 * WORLD-01: 48 companies in 12 sectors and 8 competitors. Sizes follow from each
 * sector's weekly volume (demand calibration in docs/SECTOR_MODEL.md) and the
 * company's share of it; nothing about market value is set directly.
 */
import type { FirmDef, WorldDefinition } from './worldTypes';

/** Base price in dollars and weekly volume (units) the sector is built for. */
export const SECTOR_SCALE: Record<string, { price: number; units: number; fixedShare: number }> = {
  energy: { price: 1000, units: 409, fixedShare: 0.13 },
  oil: { price: 1800, units: 94.5, fixedShare: 0.13 },
  fuels: { price: 2200, units: 79.7, fixedShare: 0.09 },
  logistics: { price: 1800, units: 140, fixedShare: 0.09 },
  ore: { price: 2400, units: 57.8, fixedShare: 0.09 },
  steel: { price: 6500, units: 57.7, fixedShare: 0.09 },
  food: { price: 2500, units: 97.6, fixedShare: 0.09 },
  construction: { price: 12_000, units: 29.1, fixedShare: 0.09 },
  electronics: { price: 8000, units: 33.9, fixedShare: 0.09 },
  automotive: { price: 20_000, units: 16.7, fixedShare: 0.09 },
  retail: { price: 1500, units: 110.7, fixedShare: 0.09 },
  realestate: { price: 3000, units: 45.8, fixedShare: 0.13 },
};

/** Sectors are built to run at about this share of capacity in an ordinary week. */
const USUAL_USE = 0.86;

type Kind = 'stable' | 'average' | 'efficient' | 'troubled' | 'modern';

const KINDS: Record<Kind, Pick<FirmDef, 'wageFactor' | 'inputFactor' | 'assetFactor' | 'condition' | 'profile'> & { fixed: number }> = {
  stable: { fixed: 1, condition: 0.96, profile: 'Duża, stabilna spółka' },
  average: { fixed: 1, condition: 0.93, profile: 'Przeciętny zakład' },
  efficient: { fixed: 0.92, wageFactor: 0.93, inputFactor: 0.96, condition: 0.98, profile: 'Mała, efektywna spółka' },
  troubled: { fixed: 1.15, wageFactor: 1.08, inputFactor: 1.03, condition: 0.8, profile: 'Wymaga restrukturyzacji operacyjnej' },
  modern: { fixed: 1.02, wageFactor: 0.91, assetFactor: 1.15, condition: 1, profile: 'Nowoczesny zakład z potencjałem wzrostu' },
};

/** id, name, share of the sector, kind. */
const ROSTER: Record<string, [string, string, number, Kind][]> = {
  energy: [['nord', 'Nord Energy', 0.42, 'stable'], ['volta', 'Volta Power', 0.31, 'average'], ['helios', 'Helios Energy', 0.09, 'modern'], ['apexu', 'Apex Utilities', 0.18, 'troubled']],
  oil: [['blackridge', 'Blackridge Petroleum', 0.46, 'stable'], ['northstar', 'Northstar Oil', 0.27, 'average'], ['atlantic', 'Atlantic Resources', 0.18, 'troubled'], ['orion', 'Orion Gas', 0.09, 'efficient']],
  fuels: [['petrocore', 'PetroCore', 0.42, 'stable'], ['valence', 'Valence Fuels', 0.28, 'modern'], ['crownref', 'Crown Refining', 0.2, 'troubled'], ['falcon', 'Falcon Petroleum', 0.1, 'efficient']],
  logistics: [['global', 'Global Transport', 0.38, 'stable'], ['meridian', 'Meridian Logistics', 0.3, 'average'], ['continental', 'Continental Freight', 0.23, 'average'], ['vector', 'Vector Cargo', 0.09, 'efficient']],
  ore: [['titan', 'Titan Mining', 0.42, 'stable'], ['terra', 'Terra Resources', 0.17, 'average'], ['ironstone', 'Ironstone Mining', 0.29, 'troubled'], ['atlasmin', 'Atlas Minerals', 0.12, 'efficient']],
  steel: [['atlas', 'Atlas Steel', 0.37, 'stable'], ['nova', 'Nova Metals', 0.28, 'average'], ['forge', 'Forge Industries', 0.25, 'troubled'], ['zenith', 'Zenith Steel', 0.1, 'modern']],
  food: [['greenfield', 'Greenfield', 0.34, 'stable'], ['agro', 'Agro United', 0.27, 'average'], ['harvest', 'Harvest Foods', 0.31, 'average'], ['evergreen', 'Evergreen Agriculture', 0.08, 'efficient']],
  construction: [['metro', 'Metro Construction', 0.38, 'stable'], ['horizon', 'Horizon Development', 0.3, 'average'], ['urbanworks', 'UrbanWorks', 0.23, 'troubled'], ['keystone', 'Keystone Construction', 0.09, 'efficient']],
  electronics: [['quantum', 'Quantum Electronics', 0.43, 'modern'], ['nexus', 'Nexus Technologies', 0.29, 'stable'], ['silicon', 'Silicon Dynamics', 0.19, 'average'], ['circuit', 'Circuit Industries', 0.09, 'troubled']],
  automotive: [['vektor', 'Vektor Motors', 0.4, 'stable'], ['sterlingauto', 'Sterling Automotive', 0.3, 'average'], ['apexm', 'Apex Motors', 0.2, 'troubled'], ['monarch', 'Monarch Vehicles', 0.1, 'modern']],
  retail: [['unionretail', 'Union Retail', 0.37, 'stable'], ['grandmart', 'GrandMart', 0.33, 'average'], ['citymarket', 'CityMarket', 0.19, 'average'], ['primeretail', 'Prime Retail', 0.11, 'efficient']],
  realestate: [['capitalprop', 'Capital Properties', 0.37, 'stable'], ['metroestates', 'Metropolitan Estates', 0.3, 'average'], ['crownrealty', 'Crown Realty', 0.21, 'troubled'], ['summit', 'Summit Properties', 0.12, 'efficient']],
};

const firms: FirmDef[] = Object.entries(ROSTER).flatMap(([sector, list]) =>
  list.map(([id, name, share, kind]) => {
    const { price, units, fixedShare } = SECTOR_SCALE[sector];
    const capacity = Math.round((units / USUAL_USE) * share * 10) / 10;
    const usualRevenue = capacity * USUAL_USE * price * 100;
    const { fixed, ...traits } = KINDS[kind];
    return {
      id,
      name,
      sector,
      capacity,
      ...traits,
      fixedCost: Math.round(usualRevenue * fixedShare * fixed),
      cash: Math.round(usualRevenue * 1.8),
    };
  }),
);

export const WORLD48: WorldDefinition = {
  id: 'expanded-48',
  version: 1,
  sectors: [
    { id: 'energy', name: 'Energetyka', genitive: 'energii', color: '#338ced', essential: true },
    { id: 'oil', name: 'Ropa i gaz', genitive: 'ropy i gazu', color: '#8d7b68' },
    { id: 'fuels', name: 'Paliwa', genitive: 'paliw', color: '#c2453d', essential: true },
    { id: 'logistics', name: 'Logistyka', genitive: 'transportu', color: '#00a888', essential: true },
    { id: 'ore', name: 'Wydobycie', genitive: 'rudy', color: '#e76624' },
    { id: 'steel', name: 'Hutnictwo', genitive: 'stali', color: '#d28e05' },
    { id: 'food', name: 'Żywność', genitive: 'żywności', color: '#e24d8b' },
    { id: 'construction', name: 'Budownictwo', genitive: 'usług budowlanych', color: '#0aac23' },
    { id: 'electronics', name: 'Elektronika', genitive: 'elektroniki', color: '#8a63d2' },
    { id: 'automotive', name: 'Motoryzacja', genitive: 'pojazdów', color: '#2bb3c9' },
    { id: 'retail', name: 'Handel detaliczny', genitive: 'usług handlowych', color: '#a3b52c' },
    { id: 'realestate', name: 'Nieruchomości', genitive: 'powierzchni', color: '#b784a7' },
  ],
  firms,
  investors: [
    { id: 'player', name: 'Ty', color: '#338ced' },
    { id: 'kane', name: 'Marcus Kane', color: '#e76624' },
    { id: 'voss', name: 'Eleanor Voss', color: '#00a888' },
    { id: 'crowe', name: 'Victor Crowe', color: '#d28e05' },
    { id: 'hale', name: 'Richard Hale', color: '#8a63d2' },
    { id: 'mercer', name: 'Sophia Mercer', color: '#e24d8b' },
    { id: 'sterling', name: 'Arthur Sterling', color: '#0aac23' },
    { id: 'wolfe', name: 'Adrian Wolfe', color: '#c2453d' },
    { id: 'cross', name: 'Dante Cross', color: '#9aa7bd' },
    { id: 'brandt', name: 'Nadia Brandt', color: '#f2d16b' },
    { id: 'lindqvist', name: 'Oscar Lindqvist', color: '#5fc8e8' },
    { id: 'raman', name: 'Priya Raman', color: '#c88cf0' },
    { id: 'reyes', name: 'Tomas Reyes', color: '#f08a5d' },
    { id: 'falk', name: 'Ingrid Falk', color: '#7fd1b9' },
    { id: 'zielinski', name: 'Marek Zieliński', color: '#b5c96a' },
    { id: 'duval', name: 'Camille Duval', color: '#f3a6c0' },
  ],
};
