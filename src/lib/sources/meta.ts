import type { KosherStatus, SourceId, SourceMeta } from "../types";

export const SOURCES: Record<string, SourceMeta> = {
  kmd: {
    id: "kmd",
    name: "KMD México (Maguen David)",
    shortName: "KMD",
    region: "MX",
    priority: "mexico",
    homepage: "https://kosher.com.mx/",
    searchUrlTemplate:
      "https://kosher.com.mx/productos/buscar?search_str={query}",
  },
  one_kosher: {
    id: "one_kosher",
    name: "One Kosher International",
    shortName: "One Kosher",
    region: "MX",
    priority: "mexico",
    homepage: "https://1kosher.com/",
    searchUrlTemplate: "https://1kosher.com/?s={query}",
  },
  ka_kosher: {
    id: "ka_kosher",
    name: "Ka Kosher (Kehilá Ashkenazí)",
    shortName: "Ka Kosher",
    region: "MX",
    priority: "mexico",
    homepage: "https://kakosher.com/",
    searchUrlTemplate: "https://kakosher.com/?s={query}",
  },
  isitkosher: {
    id: "isitkosher",
    name: "Is It Kosher (agregador)",
    shortName: "Is It Kosher",
    region: "GLOBAL",
    priority: "mexico",
    homepage: "https://isitkosherapp.com/",
    searchUrlTemplate: "https://isitkosherapp.com/kosher/search/{query}",
  },
  ou: {
    id: "ou",
    name: "OU Kosher (Orthodox Union)",
    shortName: "OU",
    region: "US",
    priority: "north_america",
    homepage: "https://oukosher.org/product-search/",
    searchUrlTemplate: "https://oukosher.org/product-search/#s={query}",
  },
  ok: {
    id: "ok",
    name: "OK Kosher",
    shortName: "OK",
    region: "US",
    priority: "north_america",
    homepage: "https://www.ok.org/product-search/",
    searchUrlTemplate:
      "https://www.ok.org/product-search/?search={query}",
  },
  star_k: {
    id: "star_k",
    name: "STAR-K",
    shortName: "STAR-K",
    region: "US",
    priority: "north_america",
    homepage: "https://www.star-k.org/listings/star-k",
    searchUrlTemplate: "https://www.star-k.org/listings/star-k",
  },
  mk: {
    id: "mk",
    name: "MK Monterrey (Monterrey Kosher)",
    shortName: "MK Monterrey",
    region: "MX",
    priority: "mexico",
    homepage: "https://www.koshermonterrey.com/",
    // Sin buscador público: el enlace abre el sitio oficial.
    searchUrlTemplate: "https://www.koshermonterrey.com/",
  },
  mk_canada: {
    id: "mk_canada",
    name: "MK Canadá (Montreal Kosher)",
    shortName: "MK Canadá",
    region: "CA",
    priority: "support",
    homepage: "https://mk.ca/companies-and-products/",
    searchUrlTemplate: "https://mk.ca/?s={query}",
  },
};

/** Display order: México → agregador → US/CA. */
export const SOURCE_ORDER: SourceId[] = [
  "kmd",
  "one_kosher",
  "ka_kosher",
  "mk",
  "isitkosher",
  "ou",
  "ok",
  "mk_canada",
  "star_k",
];

export function buildSearchUrl(
  sourceId: SourceId | string,
  query: string,
): string {
  const meta = SOURCES[sourceId];
  if (!meta) return "https://isitkosherapp.com/";
  const q = query.trim();
  if (meta.searchUrlTemplate && q) {
    return meta.searchUrlTemplate.replace(
      "{query}",
      encodeURIComponent(q),
    );
  }
  return meta.homepage;
}

export function sourcePriorityBoost(sourceId: SourceId): number {
  switch (sourceId) {
    case "kmd":
      return 35;
    case "one_kosher":
      return 32;
    case "ka_kosher":
      return 26;
    case "mk":
      return 28;
    case "isitkosher":
      return 16;
    case "ou":
      return 8;
    case "ok":
      return 6;
    case "mk_canada":
      return 3;
    case "star_k":
      return 5;
    default:
      return 0;
  }
}

export const DEFAULT_ENABLED_SOURCES = [
  "kmd",
  "one_kosher",
  "ka_kosher",
  "mk",
  "isitkosher",
  "ou",
  "ok",
  "mk_canada",
] as const;

/** Normalize OU/agency status payloads (string, array of {dpm}, etc.). */
export function coerceStatusRaw(raw: unknown): string {
  if (raw == null) return "";
  if (typeof raw === "string") return raw.trim();
  if (typeof raw === "number" || typeof raw === "boolean") return String(raw);
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object") {
          const row = item as { dpm?: unknown; dpmSearch?: unknown; label?: unknown };
          const part = row.dpm ?? row.dpmSearch ?? row.label;
          return typeof part === "string" ? part.trim() : part != null ? String(part) : "";
        }
        return "";
      })
      .filter(Boolean)
      .join(" ");
  }
  if (typeof raw === "object") {
    const row = raw as { dpm?: unknown; dpmSearch?: unknown; label?: unknown };
    const part = row.dpm ?? row.dpmSearch ?? row.label;
    if (typeof part === "string") return part.trim();
    if (part != null) return String(part);
  }
  return "";
}

export function statusLabel(raw: unknown): {
  status: KosherStatus;
  statusLabel: string;
} {
  const text = coerceStatusRaw(raw);
  const value = text.toLowerCase();
  if (!value) return { status: "unknown", statusLabel: "Sin estatus" };
  if (value.includes("not kosher") || value.includes("no kosher")) {
    return { status: "not_kosher", statusLabel: "No kosher" };
  }
  if (value.includes("passover") || value.includes("pesaj") || value.includes("pésaj")) {
    return { status: "passover", statusLabel: "Pesaj" };
  }
  if (value.includes("dairy") || value.includes("lact") || value.includes("chalav") || value.includes("jalab")) {
    return { status: "dairy", statusLabel: "Lácteo" };
  }
  if (value.includes("meat") || value.includes("carne")) {
    return { status: "meat", statusLabel: "Carne" };
  }
  if (value.includes("pareve") || value.includes("parve") || value.includes("parvé")) {
    return { status: "pareve", statusLabel: "Pareve" };
  }
  return { status: "unknown", statusLabel: text || "Sin estatus" };
}

export function normalizeQuery(query: string): string {
  return query
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function slugId(parts: Array<string | undefined>): string {
  return parts
    .filter(Boolean)
    .join("|")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .slice(0, 180);
}
