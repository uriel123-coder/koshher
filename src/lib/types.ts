export type KosherStatus =
  | "pareve"
  | "dairy"
  | "meat"
  | "passover"
  | "not_kosher"
  | "unknown";

export type SourceId =
  | "kmd"
  | "one_kosher"
  | "isitkosher"
  | "ou"
  | "ok"
  | "star_k"
  | "mk"
  | "mk_canada"
  | "ka_kosher";

export interface SourceMeta {
  id: SourceId;
  name: string;
  shortName: string;
  region: "MX" | "US" | "CA" | "GLOBAL";
  priority: "mexico" | "north_america" | "support";
  homepage: string;
  searchUrlTemplate?: string;
}

export interface SearchHit {
  id: string;
  productName: string;
  brand?: string;
  status: KosherStatus;
  statusLabel: string;
  category?: string;
  sourceId: SourceId;
  sourceName: string;
  /** Best URL to open: product page when known, otherwise prefilled search. */
  sourceUrl: string;
  notes?: string;
  confidence: "high" | "medium" | "low";
  /** True when sourceUrl points to a specific product/listing page. */
  hasProductPage?: boolean;
}

export type SourceRunStatus = "ok" | "empty" | "error" | "skipped";

export interface SourceRun {
  sourceId: SourceId;
  sourceName: string;
  status: SourceRunStatus;
  hitCount: number;
  durationMs: number;
  message?: string;
  /** Prefill search (or homepage) for this agency — always clickable. */
  sourceUrl?: string;
}

export interface SearchResponse {
  query: string;
  normalizedQuery: string;
  searchedAt: string;
  totalHits: number;
  hits: SearchHit[];
  sources: SourceRun[];
  warnings: string[];
  /** Hint when hits exist but look weakly related to the query. */
  weakResults?: boolean;
}
