import { describe, expect, it } from "vitest";
import { createSeededRandom, hashSeed } from "@/lib/worldgen/random";

describe("seeded random utility", () => {
  it("preserves the current seed hash compatibility vector", () => {
    expect(hashSeed("planet-seed")).toBe(2576235099);
    expect(hashSeed("planet-seed::geography")).toBe(2758169379);
  });

  it("preserves the current deterministic sequence compatibility vector", () => {
    const random = createSeededRandom("planet-seed", "geography");

    expect([random.next(), random.next(), random.next()]).toEqual([
      0.2813388213980943, 0.7289584367536008, 0.8656175965443254
    ]);
  });

  it("replays the same sequence for the same seed and namespace", () => {
    const first = createSeededRandom("planet-seed", "geography");
    const second = createSeededRandom("planet-seed", "geography");

    expect([first.next(), first.next(), first.int(2, 5)]).toEqual([
      second.next(),
      second.next(),
      second.int(2, 5)
    ]);
  });

  it("normalizes surrounding seed whitespace", () => {
    const trimmed = createSeededRandom("planet-seed", "geography");
    const padded = createSeededRandom("  planet-seed  ", "geography");

    expect([padded.next(), padded.next()]).toEqual([trimmed.next(), trimmed.next()]);
  });

  it("keeps namespaces on independent deterministic streams", () => {
    const geography = createSeededRandom("planet-seed", "geography");
    const climate = createSeededRandom("planet-seed", "climate");

    expect(geography.next()).not.toBe(climate.next());
  });

  it("rejects invalid integer ranges and empty choice lists", () => {
    const random = createSeededRandom("planet-seed", "errors");

    expect(() => random.int(5, 2)).toThrow(RangeError);
    expect(() => random.pick([])).toThrow(RangeError);
  });
});
