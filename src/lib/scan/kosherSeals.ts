export type ScanOutcome =
  | "seems_kosher"
  | "no_seal"
  | "not_kosher_or_doubtful";

export type ScanConfidence = "high" | "medium" | "low";

export interface DetectedSeal {
  id: string;
  name: string;
  aliases: string[];
  /** Snippet matched in OCR / barcode flow */
  matchedAs: string;
}

export interface ScanAnalysis {
  outcome: ScanOutcome;
  confidence: ScanConfidence;
  seals: DetectedSeal[];
  statusHints: string[];
  suggestedQuery: string | null;
  rawText: string;
  summary: string;
  detail: string;
}

/** Known kosher agency marks we try to spot on packaging. */
export const KNOWN_SEALS: Array<{
  id: string;
  name: string;
  patterns: RegExp[];
}> = [
  {
    id: "ou",
    name: "OU (Orthodox Union)",
    patterns: [
      /\bO\.?\s*U\.?\b/i,
      /\bORTHODOX\s+UNION\b/i,
      /\bOU\s*(D|P|PAREVE|PARVE|DAIRY|MEAT|GLATT)?\b/i,
    ],
  },
  {
    id: "ok",
    name: "OK Kosher",
    patterns: [/\bOK\s*KOSHER\b/i, /\bCIRCLE\s*K\b/i, /\bOK\s*[DP]\b/],
  },
  {
    id: "kmd",
    name: "KMD México",
    patterns: [/\bKMD\b/i, /\bKOSHER\s+M[EÉ]XICO\b/i],
  },
  {
    id: "star_k",
    name: "STAR-K",
    patterns: [/\bSTAR[\s\-]?K\b/i, /\bSTAR[\s\-]?D\b/i],
  },
  {
    id: "kof_k",
    name: "KOF-K",
    patterns: [/\bKOF[\s\-]?K\b/i],
  },
  {
    id: "crc",
    name: "cRc",
    patterns: [/\bc\s*R\s*c\b/i, /\bCRC\b/, /\bCHICAGO\s+RABBINICAL\b/i],
  },
  {
    id: "mk",
    name: "MK Monterrey",
    patterns: [
      /\bMK\s*MONTERREY\b/i,
      /\bMONTERREY\s+KOSHER\b/i,
      /\bKOSHER\s+MONTERREY\b/i,
      /\bCIMAC\b/i,
    ],
  },
  {
    id: "one_kosher",
    name: "One Kosher",
    patterns: [/\bONE\s*KOSHER\b/i, /\bONEKOSHER\b/i],
  },
  {
    id: "ka_kosher",
    name: "Ka Kosher",
    patterns: [/\bKA\s*KOSHER\b/i, /\bKEHIL[AÁ]\s*KOSHER\b/i],
  },
];

const STATUS_HINTS: Array<{ label: string; pattern: RegExp }> = [
  { label: "Pareve", pattern: /\bPAREVE\b|\bPARVE\b|\bPARVEH\b/i },
  { label: "Dairy", pattern: /\bDAIRY\b|\bL[AÁ]CTEO\b|\bCHOLOV\b|\bCHALAV\b/i },
  { label: "Meat", pattern: /\bMEAT\b|\bCARNE\b|\bFLEISHIG\b/i },
  { label: "Passover", pattern: /\bPASSOVER\b|\bPESACH\b|\bPESA[HJ]\b|\bFOR\s+PASSOVER\b/i },
];

const NOT_KOSHER_PATTERNS = [
  /\bNOT\s+KOSHER\b/i,
  /\bNO\s+KOSHER\b/i,
  /\bNON[\s\-]?KOSHER\b/i,
  /\bTREIF\b/i,
  /\bTREYF\b/i,
  /\bNO\s+ES\s+KOSHER\b/i,
];

/** Words that often appear next to product/brand on labels (filter noise). */
const OCR_NOISE =
  /\b(INGREDIENTS?|INGREDIENTES?|NET\s*WT|CONT\.?\s*NET|BEST\s*BEFORE|EXP|LOT|MADE\s+IN|HECHO\s+EN|DISTRIBUTED|DISTRIBUIDO|NUTRITION|CALORIES|PROTEIN|SODIUM|SUGAR|AZ[UÚ]CAR|SERVING|PORCI[OÓ]N)\b/i;

function collapseOcr(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export function detectSeals(text: string): DetectedSeal[] {
  const seals: DetectedSeal[] = [];
  const seen = new Set<string>();

  for (const seal of KNOWN_SEALS) {
    for (const pattern of seal.patterns) {
      const match = text.match(pattern);
      if (match) {
        if (!seen.has(seal.id)) {
          seen.add(seal.id);
          seals.push({
            id: seal.id,
            name: seal.name,
            aliases: seal.patterns.map((p) => p.source),
            matchedAs: match[0],
          });
        }
        break;
      }
    }
  }

  return seals;
}

export function detectStatusHints(text: string): string[] {
  const hints: string[] = [];
  for (const hint of STATUS_HINTS) {
    if (hint.pattern.test(text)) hints.push(hint.label);
  }
  return hints;
}

export function hasExplicitNotKosher(text: string): boolean {
  return NOT_KOSHER_PATTERNS.some((p) => p.test(text));
}

/**
 * Heuristic: pick a short brand/product-like line from OCR for deep search.
 */
export function suggestQueryFromOcr(text: string): string | null {
  const lines = collapseOcr(text)
    .split(/\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3 && l.length <= 48)
    .filter((l) => !OCR_NOISE.test(l))
    .filter((l) => !/^\d+([.,]\d+)?%?$/.test(l))
    .filter((l) => !KNOWN_SEALS.some((s) => s.patterns.some((p) => p.test(l))))
    .filter((l) => !STATUS_HINTS.some((h) => h.pattern.test(l)))
    .filter((l) => /[A-Za-zÁÉÍÓÚÑáéíóúñ]{3,}/.test(l));

  if (!lines.length) {
    // Fall back: first decent word sequence in flat text
    const flat = collapseOcr(text).replace(/\n/g, " ");
    const tokens = flat
      .split(/\s+/)
      .filter((t) => /^[A-Za-zÁÉÍÓÚÑáéíóúñ]{4,}$/.test(t))
      .filter((t) => !OCR_NOISE.test(t));
    if (tokens.length >= 2) return tokens.slice(0, 3).join(" ");
    if (tokens[0]) return tokens[0];
    return null;
  }

  // Prefer ALL-CAPS brand-like lines, then first remaining
  const caps = lines.find((l) => l === l.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{3}/.test(l));
  return (caps || lines[0]).slice(0, 80);
}

export function analyzeKosherText(raw: string): ScanAnalysis {
  const text = collapseOcr(raw);
  const seals = detectSeals(text);
  const statusHints = detectStatusHints(text);
  const suggestedQuery = suggestQueryFromOcr(text);
  const explicitNo = hasExplicitNotKosher(text);

  if (explicitNo && seals.length === 0) {
    return {
      outcome: "not_kosher_or_doubtful",
      confidence: "medium",
      seals,
      statusHints,
      suggestedQuery,
      rawText: text,
      summary: "Texto sugiere no kosher / dudoso",
      detail:
        "El OCR encontró frases como “not kosher” o similares. Confirma visualmente el empaque; el reconocimiento puede fallar.",
    };
  }

  if (seals.length > 0) {
    const confidence: ScanConfidence =
      seals.length >= 2 || (seals.length === 1 && statusHints.length > 0)
        ? "high"
        : seals[0].matchedAs.length >= 3
          ? "medium"
          : "low";

    const names = seals.map((s) => s.name).join(", ");
    return {
      outcome: "seems_kosher",
      confidence,
      seals,
      statusHints,
      suggestedQuery,
      rawText: text,
      summary: `Parece kosher · sello detectado: ${names}`,
      detail:
        confidence === "low"
          ? "Confianza baja: el texto es ambiguo. Verifica el sello real en el empaque."
          : `Se detectó marca de certificación (${names})${
              statusHints.length ? ` · indicios: ${statusHints.join(", ")}` : ""
            }. Confirma el sello físico y la lista oficial.`,
    };
  }

  return {
    outcome: "no_seal",
    confidence: text.length > 20 ? "medium" : "low",
    seals,
    statusHints,
    suggestedQuery,
    rawText: text,
    summary: "No se detectó sello kosher",
    detail:
      "No significa que no sea kosher. Busca por nombre o marca, o mira el empaque con más luz / otro ángulo.",
  };
}
