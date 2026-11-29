import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { totalMoney, replayBalances } from '../../src/engine/ledger';
import { toUnits } from '../../src/engine/resources';
import { hashState } from '../../src/engine/serialization';
import { runScenario } from '../../src/engine/turn';
import { SECTOR_IDS } from '../../src/engine/types';

const [header, ...rows] = readFileSync(new URL('../fixtures/reference_stress_test.csv', import.meta.url), 'utf8')
  .trim().split('\n').map((line) => line.split(','));

describe.each([
  ['baseline', 'reference-baseline'],
  ['energy_shock', 'reference-shock'],
])('M0 reference: %s', (name, scenarioId) => {
  const state = runScenario({ scenarioId, seed: 'm0' });

  it('reproduces output and quotes of stress_test.py in all 12 weeks', () => {
    expect(state.sectorReports).toHaveLength(12);
    for (const week of state.sectorReports) {
      const row = rows.find((r) => r[0] === name && Number(r[1]) === week.energy.turn)!;
      for (const s of SECTOR_IDS) {
        expect(Math.abs(toUnits(week[s].produced) - Number(row[header.indexOf(`${s}_output`)]))).toBeLessThan(0.001);
        expect(Math.abs(week[s].nextPrice / 100_000 - Number(row[header.indexOf(`${s}_quote`)]))).toBeLessThan(0.001);
      }
    }
  });
  it('keeps the money pool closed and explained by the ledger', () => {
    expect(totalMoney(state.accounts)).toBe(totalMoney(state.openingAccounts));
    expect(replayBalances(state.openingAccounts, state.ledger)).toEqual(state.accounts);
  });
  it('is deterministic', () => {
    expect(hashState(runScenario({ scenarioId, seed: 'm0' }))).toBe(hashState(state));
  });
});

describe('engine independence', () => {
  it('imports nothing from the UI, React, the DOM or Node', () => {
    const root = new URL('../../src/engine/', import.meta.url);
    const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const source = readFileSync(new URL(file, root), 'utf8');
      expect(source, file).not.toMatch(/from ['"](react|react-dom|node:|.*\/ui\/)/);
      expect(source, file).not.toMatch(/\b(window|document|localStorage)\.\w/);
      expect(source, file).not.toMatch(/Math\.random|Date\.now|new Date\(/);
      // Only engine/math.ts may provide transcendental functions (cross-browser replays).
      if (file !== 'math.ts') expect(source, file).not.toMatch(/Math\.(exp|pow|log\w*)\(/);
    }
  });
});
