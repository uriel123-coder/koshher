import type { SearchHit, SourceId, SourceRun } from "../types";
import { fetchText, htmlToLines } from "./http";
import {
  SOURCES,
  buildSearchUrl,
  normalizeQuery,
  slugId,
  statusLabel,
} from "./meta";
import { buildQueryVariants } from "./queries";

const SOURCE_MAP: Array<{ match: RegExp; sourceId: SourceId; name: string }> = [
  { match: /kmd/i, sourceId: "kmd", name: "KMD México" },
  {
    match: /one\s*kosher|onekosher/i,
    sourceId: "one_kosher",
    name: "One Kosher",
  },
  { match: /\bou\b|orthodox union/i, sourceId: "ou", name: "OU Kosher" },
  { match: /\bok\b|ok kosher/i, sourceId: "ok", name: "OK Kosher" },
  { match: /star-?k/i, sourceId: "star_k", name: "STAR-K" },
  // MK México (Monterrey) — before Canada / Montreal
  {
    match: /monterrey\s*kosher|mk\s*monterrey|cimac|mty\s*kosher/i,
    sourceId: "mk",
    name: "MK Monterrey",
  },
  {
    match: /montreal|mk\s*canad|kashruth council of canada/i,
    sourceId: "mk_canada",
    name: "MK Canadá",
  },
  // Bare "MK" without city → treat as Monterrey for MX users
  { match: /\bmk\b/i, sourceId: "mk", name: "MK Monterrey" },
  { match: /ka kosher|kehila|kehilá/i, sourceId: "ka_kosher", name: "Ka Kosher" },
];

function mapSource(raw: string): { sourceId: SourceId; name: string } {
  for (const entry of SOURCE_MAP) {
    if (entry.match.test(raw)) {
      return { sourceId: entry.sourceId, name: entry.name };
    }
  }
  return { sourceId: "isitkosher", name: raw || "Is It Kosher" };
}

function slugToWords(slug: string): string {
  try {
    return decodeURIComponent(slug).replace(/[-_+]+/g, " ").trim();
  } catch {
    return slug.replace(/[-_+]+/g, " ").trim();
  }
}

/** Map product/brand keys → absolute product page URL on Is It Kosher. */
function extractProductUrls(html: string): Map<string, string> {
  const map = new Map<string, string>();
  const re =
    /https:\/\/isitkosherapp\.com\/product\/([^/"'?]+)\/([^/"'?]+)\/(\d+)/gi;
  for (const match of html.matchAll(re)) {
    const url = match[0];
    const brand = normalizeQuery(slugToWords(match[1]));
    const product = normalizeQuery(slugToWords(match[2]));
    if (!product) continue;
    map.set(`${product}|${brand}`, url);
    if (!map.has(product)) map.set(product, url);
    map.set(normalizeQuery(`${product} ${brand}`), url);
  }
  return map;
}

function resolveProductUrl(
  urls: Map<string, string>,
  productName: string,
  brand?: string,
): string | undefined {
  const product = normalizeQuery(productName);
  const b = normalizeQuery(brand || "");
  const direct =
    urls.get(`${product}|${b}`) ||
    urls.get(normalizeQuery(`${product} ${b}`)) ||
    urls.get(product);
  if (direct) return direct;

  for (const [key, url] of urls) {
    if (!key.includes("|") && (key.includes(product) || product.includes(key))) {
      if (b && key.includes(b)) return url;
      if (Math.abs(key.length - product.length) <= 8) return url;
    }
  }
  if (b) {
    for (const [key, url] of urls) {
      if (key.startsWith(`${product}|`) || key.endsWith(`|${b}`)) {
        const [p] = key.split("|");
        if (p && (p.includes(product) || product.includes(p))) return url;
      }
    }
  }
  return undefined;
}

function agencySearchFallback(
  sourceId: SourceId,
  query: string,
  productName: string,
): string {
  const term = query || productName;
  if (SOURCES[sourceId]?.searchUrlTemplate) {
    return buildSearchUrl(sourceId, term);
  }
  return buildSearchUrl("isitkosher", query);
}

function parseHitsFromHtml(
  html: string,
  query: string,
  searchUrl: string,
): SearchHit[] {
  const productUrls = extractProductUrls(html);
  const lines = htmlToLines(html);
  const hits: SearchHit[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith("Information from ")) continue;

    const rawSource = line.replace("Information from ", "").trim();
    const mapped = mapSource(rawSource);
    const window = lines.slice(Math.max(0, i - 8), i);

    let statusRaw = "unknown";
    for (const item of window) {
      if (
        /^(Parve|Pareve|Dairy|Meat|Passover|Not Kosher|Lácteo|Carne|Pesaj)$/i.test(
          item,
        )
      ) {
        statusRaw = item;
      }
    }

    // Prefer last non-meta lines as brand / product
    const useful = window.filter(
      (item) =>
        !/^(Buy on Amazon|Previous|Next page|\d+|Parve|Pareve|Dairy|Meat|Passover|Not Kosher|Lácteo|Carne|Pesaj)$/i.test(
          item,
        ) && !item.startsWith("Information from"),
    );
    const productName = useful[useful.length - 2] || useful[useful.length - 1];
    const brand =
      useful.length >= 2 ? useful[useful.length - 1] : undefined;
    if (!productName) continue;
    if (/^(Buy on Amazon|Previous|Next page|\d+)$/i.test(productName)) continue;

    const { status, statusLabel: label } = statusLabel(statusRaw);
    const cleanBrand =
      brand &&
      !/^(productos aprobados|Buy on Amazon|Information from)/i.test(brand) &&
      brand !== productName
        ? brand
        : undefined;

    const sourceId =
      mapped.sourceId === "isitkosher" ? "isitkosher" : mapped.sourceId;
    const productPage = resolveProductUrl(productUrls, productName, cleanBrand);
    const sourceUrl =
      productPage ||
      agencySearchFallback(sourceId, query, productName) ||
      searchUrl;

    hits.push({
      id: slugId([sourceId, productName, cleanBrand, rawSource]),
      productName,
      brand: cleanBrand,
      status,
      statusLabel: label,
      sourceId,
      sourceName: mapped.name,
      sourceUrl,
      notes: productPage
        ? `Ficha en Is It Kosher · fuente citada: ${rawSource}`
        : `Vía Is It Kosher · fuente citada: ${rawSource}. Abre el enlace para ver el listado real.`,
      confidence:
        sourceId === "kmd" ||
        sourceId === "one_kosher" ||
        sourceId === "mk"
          ? "high"
          : "medium",
      hasProductPage: Boolean(productPage),
    });
  }

  return hits;
}

export async function searchIsItKosher(query: string): Promise<{
  hits: SearchHit[];
  run: SourceRun;
  byAgency: Partial<Record<SourceId, SearchHit[]>>;
}> {
  const meta = SOURCES.isitkosher;
  const started = Date.now();
  const primaryUrl = buildSearchUrl("isitkosher", query);
  const variants = buildQueryVariants(query, 3);

  try {
    const allHits: SearchHit[] = [];
    let foundCount: number | null = null;
    let productUrlCount = 0;
    let lastErrorStatus: number | null = null;

    for (const variant of variants) {
      const url = buildSearchUrl("isitkosher", variant);
      const response = await fetchText(url, {
        timeoutMs: 22000,
        headers: {
          "Accept-Language": "es-MX,es;q=0.9,en;q=0.8",
        },
      });

      if (!response.ok) {
        lastErrorStatus = response.status;
        continue;
      }

      const foundMatch = response.text.match(/Found\s+(\d+)\s+kosher products/i);
      if (foundMatch) {
        const n = Number(foundMatch[1]);
        foundCount = foundCount == null ? n : Math.max(foundCount, n);
      }
      productUrlCount += extractProductUrls(response.text).size;
      allHits.push(...parseHitsFromHtml(response.text, query, url));

      // Enough coverage from primary variant
      if (allHits.length >= 40) break;
    }

    if (!allHits.length && lastErrorStatus && variants.length === 1) {
      return {
        hits: [],
        byAgency: {},
        run: {
          sourceId: meta.id,
          sourceName: meta.name,
          status: "error",
          hitCount: 0,
          durationMs: Date.now() - started,
          message: `Is It Kosher no respondió (HTTP ${lastErrorStatus}).`,
          sourceUrl: primaryUrl,
        },
      };
    }

    const seen = new Set<string>();
    const unique = allHits.filter((hit) => {
      const key = `${hit.sourceId}|${normalizeQuery(hit.productName)}|${normalizeQuery(hit.brand || "")}|${hit.status}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const byAgency: Partial<Record<SourceId, SearchHit[]>> = {};
    for (const hit of unique) {
      const bucket = byAgency[hit.sourceId] || [];
      bucket.push(hit);
      byAgency[hit.sourceId] = bucket;
    }

    return {
      hits: unique,
      byAgency,
      run: {
        sourceId: meta.id,
        sourceName: meta.name,
        status: unique.length ? "ok" : "empty",
        hitCount: unique.length,
        durationMs: Date.now() - started,
        message:
          foundCount != null
            ? foundCount === 0
              ? "Is It Kosher no encontró productos para esta búsqueda."
              : `Is It Kosher reportó hasta ${foundCount}; se parsearon ${unique.length}${productUrlCount ? ` · fichas con enlace detectadas` : ""}${variants.length > 1 ? ` · ${variants.length} variantes` : ""}.`
            : unique.length
              ? undefined
              : "Is It Kosher no devolvió coincidencias legibles.",
        sourceUrl: primaryUrl,
      },
    };
  } catch (error) {
    return {
      hits: [],
      byAgency: {},
      run: {
        sourceId: meta.id,
        sourceName: meta.name,
        status: "error",
        hitCount: 0,
        durationMs: Date.now() - started,
        message:
          error instanceof Error
            ? `Error al consultar Is It Kosher: ${error.message}`
            : "Error al consultar Is It Kosher.",
        sourceUrl: primaryUrl,
      },
    };
  }
}
