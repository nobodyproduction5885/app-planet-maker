import type { PlanetConfig } from "./worldgen/schema";

export type ValidationError = {
  field: keyof PlanetConfig;
  message: string;
};

export type ValidationResult = {
  isValid: boolean;
  errors: ValidationError[];
};

function isValidLevel(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 10;
}

/**
 * Validates a PlanetConfig object and returns any validation errors.
 */
export function validatePlanetConfig(config: PlanetConfig): ValidationResult {
  const errors: ValidationError[] = [];

  // Name validation
  if (!config.name || config.name.trim().length === 0) {
    errors.push({
      field: "name",
      message: "Planet name is required"
    });
  } else if (config.name.length > 100) {
    errors.push({
      field: "name",
      message: "Planet name must be 100 characters or less"
    });
  }

  // Genre validation
  if (!config.genre || config.genre.trim().length === 0) {
    errors.push({
      field: "genre",
      message: "Genre is required"
    });
  }

  // Tone validation
  if (config.tone && config.tone.length > 200) {
    errors.push({
      field: "tone",
      message: "Tone must be 200 characters or less"
    });
  }

  // Numeric range validations
  if (!isValidLevel(config.magicLevel)) {
    errors.push({
      field: "magicLevel",
      message: "Magic level must be between 0 and 10"
    });
  }

  if (!isValidLevel(config.techLevel)) {
    errors.push({
      field: "techLevel",
      message: "Technology level must be between 0 and 10"
    });
  }

  if (!isValidLevel(config.weirdness)) {
    errors.push({
      field: "weirdness",
      message: "Weirdness level must be between 0 and 10"
    });
  }

  // Themes validation
  if (config.themes && config.themes.length > 1000) {
    errors.push({
      field: "themes",
      message: "Themes must be 1000 characters or less"
    });
  }

  // Constraints validation
  if (config.constraints && config.constraints.length > 1000) {
    errors.push({
      field: "constraints",
      message: "Constraints must be 1000 characters or less"
    });
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}
