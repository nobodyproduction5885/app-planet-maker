import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";
import current from "../../schemas/pmworld.schema.json";

const require = createRequire(import.meta.url);
const generated = require("../../src/lib/export/generated/pmworld-validators.cjs");
const legacy = structuredClone(current);
legacy.$id = "https://nobodyworld.com/schemas/planet-maker/pmworld-v1-legacy-v3.schema.json";
legacy.$defs.project.required = legacy.$defs.project.required.filter(
  (key) => key !== "worldStudio"
);
delete (legacy.$defs.project.properties as Partial<typeof legacy.$defs.project.properties>)
  .worldStudio;
legacy.$defs.project.properties.worldSchemaVersion = { const: 3 };
legacy.$defs.project.properties.storageSchemaVersion = { const: 3 };
const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
addFormats(ajv);
const fixtures = [
  [
    "current",
    "fixtures/pmworld/top-down-demo/world.json",
    ajv.compile(current),
    generated.validateCurrent
  ],
  [
    "legacy",
    "fixtures/pmworld/legacy-v3-minimal.json",
    ajv.compile(legacy),
    generated.validateLegacyV3
  ]
] as const;

describe("build-time validators preserve runtime schema behavior", () => {
  for (const [name, file, previous, standalone] of fixtures) {
    it(name + " agrees on valid, malformed, version, bounds and reference-shaped inputs", () => {
      const valid = JSON.parse(readFileSync(file, "utf8"));
      expect(previous(valid)).toBe(true);
      expect(standalone(valid)).toBe(true);
      const cases: unknown[] = [null, {}, [], { ...valid, formatVersion: 99 }];
      for (const key of Object.keys(valid)) {
        const missing = structuredClone(valid);
        delete missing[key];
        cases.push(missing);
      }
      cases.push({ ...valid, exportedAt: "not-a-date" });
      cases.push({ ...valid, project: { ...valid.project, worldSchemaVersion: 99 } });
      cases.push({ ...valid, project: { ...valid.project, extra: true } });
      cases.push({ ...valid, spatial: { ...valid.spatial, width: Infinity } });
      cases.push({ ...valid, assetBindings: [{ id: "fabricated", entityId: "missing" }] });
      for (const value of cases) {
        expect(standalone(value)).toBe(previous(value));
        expect(standalone.errors).toEqual(previous.errors);
      }
    });
  }
});
