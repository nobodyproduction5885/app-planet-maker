import { relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Vitest can rewrite module URLs to non-file schemes under jsdom.
// The qualification procedure invokes Vitest from the repository root.
const root = process.cwd();
const configPath = resolve(root, "tsconfig.json");

describe("TypeScript project scope", () => {
  it("keeps ignored build and historical evidence files out of the active program", () => {
    const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
    expect(configFile.error).toBeUndefined();
    expect(configFile.config.exclude).toEqual(["node_modules", "dist", "out", "build"]);

    const config = ts.parseJsonConfigFileContent(configFile.config, ts.sys, root);
    expect(config.errors).toEqual([]);

    const included = config.fileNames.map((file) => relative(root, file).replaceAll("\\", "/"));
    expect(included).toContain("src/app/page.tsx");
    expect(included).toContain("tests/components/WorldPortabilityWorkflow.test.tsx");
    expect(included.every((file) => !/^(dist|out|build)\//.test(file))).toBe(true);
  });
});
