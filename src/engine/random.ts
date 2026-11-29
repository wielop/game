/**
 * Deterministic randomness. There is no mutable generator in the game state:
 * every draw is derived from (seed, purpose, turn, ...), so previews, saves and
 * reloads can never shift future outcomes.
 */
export function hashString(text: string): number {
  // FNV-1a 32-bit followed by a murmur finalizer.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export type Rng = () => number;

/** mulberry32: values in [0, 1). */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngFor(seed: string, ...keys: (string | number)[]): Rng {
  return createRng(hashString([seed, ...keys].join('\u001f')));
}
