/**
 * The OpenAI model that writes replies. OPENAI_MODEL overrides it without a code
 * change. tests/unit/ai-limits.test.ts fails if the default is one OpenAI has
 * announced it will switch off.
 */
export const DEFAULT_MODEL = "gpt-6-luna";

/** Models OpenAI switches off on 14 January 2027. */
export const RETIRED_MODELS = ["gpt-4o", "gpt-4o-mini", "gpt-4.1-mini"];

export function aiModel(env: { OPENAI_MODEL?: string; [key: string]: string | undefined } = process.env): string {
  return env.OPENAI_MODEL?.trim() || DEFAULT_MODEL;
}

/** Drafting a short reply needs little reasoning; asking for less keeps it quick and cheap. */
export function reasoningFor(model: string): { reasoning_effort?: "low" } {
  return /^gpt-[5-9]/.test(model) ? { reasoning_effort: "low" } : {};
}

/** AI replies a camp may have written per day and per month. */
export function aiLimits(env: Record<string, string | undefined> = process.env): { daily: number; monthly: number } {
  const read = (value: string | undefined, fallback: number) => {
    const n = Number(value);
    return value?.trim() && Number.isInteger(n) && n >= 0 ? n : fallback;
  };
  return { daily: read(env.AI_DAILY_LIMIT, 200), monthly: read(env.AI_MONTHLY_LIMIT, 2000) };
}
