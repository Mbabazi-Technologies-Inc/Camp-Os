/**
 * Blanks still to fill in, like "[$50]" or "[2 weeks]", which the starter
 * answers use. A reply must not reach a family with one left in it.
 */
export function blanksIn(text: string): string[] {
  return [...new Set(text.match(/\[[^[\]\n]{1,80}\]/g) ?? [])];
}
