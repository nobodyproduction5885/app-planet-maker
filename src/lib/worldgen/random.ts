export type SeededRandom = {
  next: () => number;
  int: (min: number, max: number) => number;
  pick: <T>(values: readonly T[]) => T;
};

/**
 * Stable FNV-1a hash used to turn a human-readable seed into a 32-bit state.
 */
export function hashSeed(value: string): number {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

/**
 * Creates a deterministic pseudo-random stream. Namespaces keep world sections
 * independent so a future section-level regeneration does not reshuffle every
 * other section.
 */
export function createSeededRandom(seed: string, namespace = "world"): SeededRandom {
  let state = hashSeed(`${seed.trim()}::${namespace}`) || 0x6d2b79f5;

  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };

  const int = (min: number, max: number) => {
    const lower = Math.ceil(min);
    const upper = Math.floor(max);

    if (upper < lower) {
      throw new RangeError(`Invalid deterministic integer range: ${min}..${max}`);
    }

    return Math.floor(next() * (upper - lower + 1)) + lower;
  };

  const pick = <T>(values: readonly T[]): T => {
    if (values.length === 0) {
      throw new RangeError("Cannot select from an empty deterministic choice list");
    }

    return values[int(0, values.length - 1)] as T;
  };

  return { next, int, pick };
}
