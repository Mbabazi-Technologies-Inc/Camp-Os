// Chooses which knowledge-base entries go into the AI prompt (issue #39).
//
// A camp that imports its FAQ can have 40 to 150 entries, more than the prompt
// budget holds. Entries used to be joined and cut at a fixed length, so later
// answers never reached the model and the cut could land mid-answer. Now, when
// everything doesn't fit, entries are ranked by how well their words match the
// email and whole entries are added in that order until the budget is used.
// No AI call is needed for the ranking, and nothing here is logged.

export interface RankableEntry {
  id?: string | null;
  category: string;
  title: string;
  content: string;
}

/** Characters of knowledge base sent with each email. Cost per draft is why it stays modest. */
export const KB_PROMPT_BUDGET = 12000;

const SEPARATOR = "\n\n";

/** Words that say nothing about which answer an email needs. */
const STOPWORDS = new Set(
  (
    "the and for are but not you your yours our ours their theirs his her hers him she they them " +
    "this that these those there here what when where which who whom why how can could would should " +
    "will shall may might must does did doing done has have had having was were been being with " +
    "from into onto about over under than then also just very much many more most some any all " +
    "each every other such only own same too out off again once hi hello hey dear thanks thank " +
    "please regards best wishes kind let know get got able like want wanted need needs yet its " +
    "it's i'm we're we've i've i'd we'd don't doesn't didn't can't won't isn't aren't wasn't " +
    "camp camps camper campers child children kid kids son daughter year summer"
  ).split(" ")
);

/** Light stemming so "tablets"/"tablet" and "registering"/"register" meet. */
function stem(word: string): string {
  let w = word.replace(/'s$/, "");
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith("es") && /(ch|sh|ss|x|z)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  return w;
}

export function terms(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().replace(/[\u2018\u2019]/g, "'").split(/[^a-z0-9']+/)) {
    const word = raw.replace(/^'+|'+$/g, "");
    if (word.length < 3 || STOPWORDS.has(word)) continue;
    out.add(stem(word));
  }
  return out;
}

/**
 * Scores each entry against the email: a shared word counts more when few
 * entries use it (so "camp" or "session" in every answer doesn't decide the
 * order) and three times as much in the entry's title as in its answer.
 */
export function scoreEntries(query: string, entries: RankableEntry[]): number[] {
  const wanted = terms(query);
  const titleTerms = entries.map((e) => terms(`${e.title} ${e.category.replace(/_/g, " ")}`));
  const bodyTerms = entries.map((e) => terms(e.content));
  const docFreq = new Map<string, number>();
  for (let i = 0; i < entries.length; i++) {
    for (const t of new Set([...titleTerms[i], ...bodyTerms[i]])) {
      if (wanted.has(t)) docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
    }
  }
  const n = entries.length;
  return entries.map((_, i) => {
    let score = 0;
    for (const t of wanted) {
      const df = docFreq.get(t);
      if (!df) continue;
      const weight = Math.log(1 + n / df);
      if (titleTerms[i].has(t)) score += 3 * weight;
      else if (bodyTerms[i].has(t)) score += weight;
    }
    return score;
  });
}

export function formatEntry(label: string, entry: RankableEntry): string {
  return `[${label}] [${entry.category}] ${entry.title}\n${entry.content}`;
}

export interface KnowledgeSelection<T extends RankableEntry> {
  /** Entries sent to the model, in prompt order; entry i has label K(i+1). */
  sent: T[];
  /** The knowledge-base text for the prompt. */
  text: string;
}

/**
 * Picks whole entries for the prompt. When the whole knowledge base fits, every
 * entry is sent in its usual order, as before. Otherwise the most relevant
 * entries come first and an entry that doesn't fit is skipped, never cut.
 */
export function selectKnowledge<T extends RankableEntry>(
  query: string,
  entries: T[],
  budget: number = KB_PROMPT_BUDGET
): KnowledgeSelection<T> {
  const build = (list: T[]) => list.map((e, i) => formatEntry(`K${i + 1}`, e)).join(SEPARATOR);

  const all = build(entries);
  if (all.length <= budget) return { sent: entries, text: all };

  const scores = scoreEntries(query, entries);
  const order = entries
    .map((entry, index) => ({ entry, index, score: scores[index] }))
    .sort((a, b) => b.score - a.score || a.index - b.index);

  const sent: T[] = [];
  let used = 0;
  for (const { entry } of order) {
    // Labels grow with the count ("K10" vs "K9"); measure with the real one.
    const size = formatEntry(`K${sent.length + 1}`, entry).length + (sent.length > 0 ? SEPARATOR.length : 0);
    if (used + size > budget) continue;
    sent.push(entry);
    used += size;
  }
  return { sent, text: build(sent) };
}

export interface KnowledgeSource {
  id: string | null;
  title: string;
}

/**
 * Turns the model's "K3"-style labels into the entries it was actually given.
 * Labels that weren't sent are dropped, so a made-up source can't appear.
 */
export function resolveSources(labels: unknown, sent: RankableEntry[]): KnowledgeSource[] {
  if (!Array.isArray(labels)) return [];
  const out: KnowledgeSource[] = [];
  const seen = new Set<number>();
  for (const label of labels) {
    const match = typeof label === "string" ? /^\s*\[?K(\d+)\]?\s*$/i.exec(label) : null;
    if (!match) continue;
    const index = Number(match[1]) - 1;
    if (index < 0 || index >= sent.length || seen.has(index)) continue;
    seen.add(index);
    out.push({ id: sent[index].id ?? null, title: sent[index].title });
  }
  return out;
}
