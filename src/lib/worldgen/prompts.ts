/**
 * Reserved boundary for future optional AI assistance.
 *
 * This file is deliberately not a provider adapter and does not make model,
 * network, or local-agent calls. The offline procedural product must be useful
 * before the project can introduce a reviewed provider contract.
 */

export const AI_ASSISTANCE_STATUS = "disabled" as const;

/**
 * Prevent accidental provider wiring before the approved product and safety
 * prerequisites exist.
 */
export async function generateWorldWithAI(): Promise<never> {
  throw new Error(
    "AI assistance is intentionally disabled. Complete the offline MVP and the provider-adapter requirements in the project before adding model calls."
  );
}
