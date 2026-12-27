import { describe, expect, it } from "vitest";
import { validatePlanetConfig } from "@/lib/validation";
import type { PlanetConfig } from "@/lib/worldgen/schema";

describe("validatePlanetConfig", () => {
  const validConfig: PlanetConfig = {
    name: "Test Planet",
    genre: "High Fantasy",
    tone: "Mythic",
    magicLevel: 5,
    techLevel: 3,
    weirdness: 4,
    themes: "Test themes",
    constraints: "Test constraints"
  };

  it("validates a valid configuration", () => {
    const result = validatePlanetConfig(validConfig);
    expect(result.isValid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it("requires a planet name", () => {
    const config = { ...validConfig, name: "" };
    const result = validatePlanetConfig(config);
    expect(result.isValid).toBe(false);
    expect(result.errors).toContainEqual({
      field: "name",
      message: "Planet name is required"
    });
  });

  it("enforces the name length limit", () => {
    const config = { ...validConfig, name: "a".repeat(101) };
    const result = validatePlanetConfig(config);
    expect(result.isValid).toBe(false);
    expect(result.errors[0]?.field).toBe("name");
  });

  it("requires a genre", () => {
    const config = { ...validConfig, genre: "" };
    const result = validatePlanetConfig(config);
    expect(result.isValid).toBe(false);
    expect(result.errors).toContainEqual({
      field: "genre",
      message: "Genre is required"
    });
  });

  it("validates the magic level range", () => {
    const config = { ...validConfig, magicLevel: 15 };
    const result = validatePlanetConfig(config);
    expect(result.isValid).toBe(false);
    expect(result.errors[0]?.field).toBe("magicLevel");
  });

  it("validates the technology level range", () => {
    const config = { ...validConfig, techLevel: -1 };
    const result = validatePlanetConfig(config);
    expect(result.isValid).toBe(false);
    expect(result.errors[0]?.field).toBe("techLevel");
  });

  it("validates the weirdness range", () => {
    const config = { ...validConfig, weirdness: 11 };
    const result = validatePlanetConfig(config);
    expect(result.isValid).toBe(false);
    expect(result.errors[0]?.field).toBe("weirdness");
  });

  it.each([
    ["magicLevel", Number.NaN],
    ["techLevel", Number.POSITIVE_INFINITY],
    ["weirdness", Number.NEGATIVE_INFINITY]
  ] as const)("rejects a non-finite %s value", (field, value) => {
    const result = validatePlanetConfig({
      ...validConfig,
      [field]: value
    });

    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual(expect.arrayContaining([expect.objectContaining({ field })]));
  });

  it("enforces the themes length limit", () => {
    const config = { ...validConfig, themes: "a".repeat(1001) };
    const result = validatePlanetConfig(config);
    expect(result.isValid).toBe(false);
    expect(result.errors[0]?.field).toBe("themes");
  });

  it("enforces the constraints length limit", () => {
    const config = { ...validConfig, constraints: "a".repeat(1001) };
    const result = validatePlanetConfig(config);
    expect(result.isValid).toBe(false);
    expect(result.errors[0]?.field).toBe("constraints");
  });

  it("collects multiple errors", () => {
    const config = {
      ...validConfig,
      name: "",
      genre: "",
      magicLevel: 20
    };
    const result = validatePlanetConfig(config);
    expect(result.isValid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(3);
  });
});
