import { normalizeQuery } from "./meta";

const STOPWORDS = new Set([
  "de",
  "del",
  "la",
  "las",
  "el",
  "los",
  "y",
  "con",
  "en",
  "para",
  "por",
  "un",
  "una",
  "the",
  "and",
  "of",
]);

/** Meaningful tokens for matching / variant building. */
export function queryTokens(query: string): string[] {
  return normalizeQuery(query)
    .split(" ")
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/**
 * Extra query forms to widen coverage (brand alone, singular/plural, etc.).
 * Kept small so we don't explode timeouts.
 */
export function buildQueryVariants(query: string, limit = 4): string[] {
  const trimmed = query.trim().replace(/\s+/g, " ");
  if (!trimmed) return [];

  const out: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    const v = value.trim().replace(/\s+/g, " ");
    if (v.length < 2) return;
    const key = normalizeQuery(v);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(v);
  };

  push(trimmed);

  const tokens = queryTokens(trimmed);
  if (tokens.length >= 2) {
    // Brand-ish first / last token
    push(tokens[0]);
    push(tokens[tokens.length - 1]);
    // Drop filler middle words: "papas crujientes sabritas" → "papas sabritas"
    if (tokens.length >= 3) {
      push(`${tokens[0]} ${tokens[tokens.length - 1]}`);
    }
  }

  // Light singular/plural for the whole phrase and first token
  const stems = [trimmed, tokens[0]].filter(Boolean) as string[];
  for (const stem of stems) {
    const n = normalizeQuery(stem);
    if (n.endsWith("es") && n.length > 5) push(stem.slice(0, -2));
    else if (n.endsWith("s") && n.length > 4) push(stem.slice(0, -1));
    else if (!n.endsWith("s") && n.length > 3) push(`${stem}s`);
  }

  return out.slice(0, limit);
}
