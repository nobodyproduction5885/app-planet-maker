import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const manifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const lock = JSON.parse(readFileSync(resolve(root, "package-lock.json"), "utf8"));

describe("Production dependency lock contract", () => {
  it("retains the patched Next 15 and sharp releases with a matching npm lockfile", () => {
    expect(manifest.dependencies.next).toBe("15.5.29");
    expect(manifest.devDependencies["eslint-config-next"]).toBe(manifest.dependencies.next);
    expect(manifest.overrides.next.sharp).toBe("0.35.5");
    expect(manifest.overrides.next.postcss).toBe("8.5.23");
    expect(manifest.overrides["fast-uri"]).toBe("3.1.9");

    expect(lock.lockfileVersion).toBe(3);
    expect(lock.packages[""].dependencies.next).toBe(manifest.dependencies.next);
    expect(lock.packages[""].devDependencies["eslint-config-next"]).toBe(
      manifest.devDependencies["eslint-config-next"]
    );
    for (const [path, expectedVersion] of [
      ["node_modules/next", manifest.dependencies.next],
      ["node_modules/eslint-config-next", manifest.devDependencies["eslint-config-next"]],
      ["node_modules/fast-uri", manifest.overrides["fast-uri"]],
      ["node_modules/postcss", manifest.overrides.next.postcss],
      ["node_modules/sharp", manifest.overrides.next.sharp]
    ] as const) {
      expect(lock.packages[path]?.version).toBe(expectedVersion);
      expect(lock.packages[path]?.resolved).toMatch(/^https:\/\/registry\.npmjs\.org\//);
      expect(lock.packages[path]?.integrity).toMatch(/^sha512-/);
    }
  });
});
