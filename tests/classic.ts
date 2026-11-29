/** The classic world of versions 0.1.0–0.1.4, which these suites are written for. */
import { CLASSIC_WORLD } from '../src/engine/config/world';

export const FIRMS = CLASSIC_WORLD.firms;
export const SECTOR_IDS = CLASSIC_WORLD.sectors.map((s) => s.id);
export const INVESTOR_IDS = CLASSIC_WORLD.investors.map((i) => i.id);
