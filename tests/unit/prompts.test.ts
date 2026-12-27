import { describe, expect, it } from "vitest";
import { AI_ASSISTANCE_STATUS, generateWorldWithAI } from "@/lib/worldgen/prompts";

describe("optional AI boundary", () => {
  it("remains explicitly disabled", async () => {
    expect(AI_ASSISTANCE_STATUS).toBe("disabled");
    await expect(generateWorldWithAI()).rejects.toThrow("AI assistance is intentionally disabled");
  });
});
