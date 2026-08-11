import type { SearchHit, SearchResponse, SourceId, SourceRun } from "../types";
import { searchIsItKosher } from "./isitkosher";
import { searchKaKosher } from "./ka";
import { searchKmd } from "./kmd";
import { searchMk } from "./mk";
import { searchMkCanada } from "./mk_canada";
import {
  DEFAULT_ENABLED_SOURCES,
  SOURCES,
  SOURCE_ORDER,
  buildSearchUrl,
  normalizeQuery,
  sourcePriorityBoost,
} from "./meta";
import { searchOk } from "./ok";
import { searchOneKosher } from "./onekosher";
import { searchOu } from "./ou";
import { queryTokens, buildQueryVariants } from "./queries";

/** Short queries without descriptive fillers → treat as brand/name. */
function isLikelyBrandQuery(query: string): boolean {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return false;
  if (tokens.length <= 2) return true;
  const descriptive = [
    "papas",
    "chips",
    "crujientes",
    "fritas",
    "jugo",
    "leche",
    "pan",
    "galletas",
  ];
  return !tokens.some((t) => descriptive.includes(t));
}

function ensureHitUrl(hit: SearchHit, query: string): SearchHit {
  if (hit.sourceUrl && /^https?:\/\//i.test(hit.sourceUrl)) {
    return hit;
  }
  return {
    ...hit,
    sourceUrl: buildSearchUrl(hit.sourceId, hit.productName || query),
    hasProductPage: false,
  };
}

function dedupeHits(hits: SearchHit[]): SearchHit[] {
  const byExact = new Set<string>();
  const firstPass: SearchHit[] = [];

  for (const hit of hits) {
    const key = [
      hit.sourceId,
      normalizeQuery(hit.productName),
      normalizeQuery(hit.brand || ""),
      hit.status,
    ].join("|");
    if (byExact.has(key)) continue;
    byExact.add(key);
    firstPass.push(hit);
  }

  const result: SearchHit[] = [];
  const used = new Set<number>();
  for (let i = 0; i < firstPass.length; i++) {
    if (used.has(i)) continue;
    const a = firstPass[i];
    const aName = normalizeQuery(a.productName);
    for (let j = i + 1; j < firstPass.length; j++) {
      if (used.has(j)) continue;
      const b = firstPass[j];
      if (a.sourceId !== b.sourceId) continue;
      const bName = normalizeQuery(b.productName);
      const sameBrand =
        normalizeQuery(a.brand || "") === normalizeQuery(b.brand || "");
      if (
        sameBrand &&
        (aName === bName ||
          (aName.length > 8 && bName.includes(aName)) ||
          (bName.length > 8 && aName.includes(bName)))
      ) {
        const preferB =
          (b.hasProductPage && !a.hasProductPage) ||
          (b.confidence === "high" && a.confidence !== "high");
        if (preferB) {
          used.add(i);
        } else {
          used.add(j);
        }
      }
    }
    if (!used.has(i)) result.push(a);
  }
  return result;
}

function relevanceScore(hit: SearchHit, query: string): number {
  const q = normalizeQuery(query);
  const product = normalizeQuery(hit.productName);
  const brand = normalizeQuery(hit.brand || "");
  const hay = `${product} ${brand}`.trim();
  const tokens = queryTokens(query);
  const brandQuery = isLikelyBrandQuery(query);

  let s = 0;

  if (product === q || brand === q) s += 120;
  if (hay === q) s += 100;

  if (brandQuery) {
    if (brand === q) s += 90;
    if (brand.includes(q) || (brand && q.includes(brand))) s += 70;
    if (product.includes(q)) s += 45;
    if (!hay.includes(q) && !tokens.every((t) => hay.includes(t))) s -= 25;
  } else {
    if (product.includes(q)) s += 85;
    if (brand && tokens.some((t) => brand.includes(t))) s += 20;
    const matched = tokens.filter((t) => hay.includes(t)).length;
    const ratio = tokens.length ? matched / tokens.length : 0;
    s += Math.round(ratio * 55);
    if (ratio < 0.4) s -= 40;
    if (ratio >= 0.8) s += 25;
  }

  for (const token of tokens) {
    if (brand.includes(token)) s += 14;
    else if (product.includes(token)) s += 9;
  }

  s += sourcePriorityBoost(hit.sourceId) * 2;

  if (hit.confidence === "high") s += 10;
  if (hit.confidence === "medium") s += 5;
  if (hit.hasProductPage) s += 6;
  if (hit.status === "not_kosher") s += 8;

  return s;
}

const MX_SOURCE_IDS: SourceId[] = [
  "kmd",
  "one_kosher",
  "ka_kosher",
  "mk",
];

function filterNoise(hits: SearchHit[], query: string): SearchHit[] {
  if (!hits.length) return hits;
  const scored = hits.map((hit) => ({ hit, score: relevanceScore(hit, query) }));
  const brandQuery = isLikelyBrandQuery(query);
  const tokens = queryTokens(query);
  const variants = buildQueryVariants(query, 4).map(normalizeQuery);

  const filtered = scored.filter(({ hit, score }) => {
    const hay = normalizeQuery(`${hit.productName} ${hit.brand || ""}`);
    const q = normalizeQuery(query);

    // Always keep MX agency hits that mention any query token / variant
    if (
      MX_SOURCE_IDS.includes(hit.sourceId) &&
      (tokens.some((t) => hay.includes(t)) ||
        variants.some((v) => v.length > 2 && hay.includes(v)))
    ) {
      return true;
    }

    if (brandQuery) {
      return (
        hay.includes(q) ||
        tokens.some((t) => hay.includes(t)) ||
        score >= 35
      );
    }

    const matched = tokens.filter((t) => hay.includes(t)).length;
    const ratio = tokens.length ? matched / tokens.length : 0;
    // Slightly looser than before to keep more good MX coverage
    return ratio >= 0.4 || score >= 50;
  });

  const hasStrongMx = filtered.some(
    (row) =>
      MX_SOURCE_IDS.includes(row.hit.sourceId) && row.score >= 65,
  );
  const pruned = hasStrongMx
    ? filtered.filter((row) => {
        if (MX_SOURCE_IDS.includes(row.hit.sourceId)) return true;
        const hay = normalizeQuery(
          `${row.hit.productName} ${row.hit.brand || ""}`,
        );
        const q = normalizeQuery(query);
        return (
          (hay.includes(q) || tokens.some((t) => hay.includes(t))) &&
          row.score >= 50
        );
      })
    : filtered;

  if (!pruned.length) {
    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, 16)
      .map((row) => row.hit);
  }
  return pruned.map((row) => row.hit);
}

function rankHits(hits: SearchHit[], query: string): SearchHit[] {
  return [...hits].sort((a, b) => {
    const diff = relevanceScore(b, query) - relevanceScore(a, query);
    if (diff !== 0) return diff;
    const orderA = SOURCE_ORDER.indexOf(a.sourceId);
    const orderB = SOURCE_ORDER.indexOf(b.sourceId);
    return (orderA === -1 ? 99 : orderA) - (orderB === -1 ? 99 : orderB);
  });
}

function sortSources(sources: SourceRun[]): SourceRun[] {
  return [...sources].sort((a, b) => {
    const orderA = SOURCE_ORDER.indexOf(a.sourceId);
    const orderB = SOURCE_ORDER.indexOf(b.sourceId);
    return (orderA === -1 ? 99 : orderA) - (orderB === -1 ? 99 : orderB);
  });
}

function withSearchUrl(run: SourceRun, query: string): SourceRun {
  return {
    ...run,
    sourceUrl: run.sourceUrl || buildSearchUrl(run.sourceId, query),
  };
}

function areResultsWeak(hits: SearchHit[], query: string): boolean {
  if (!hits.length) return false;
  const top = hits.slice(0, 5);
  const avg =
    top.reduce((sum, hit) => sum + relevanceScore(hit, query), 0) / top.length;
  return avg < 55;
}

function mergeAgencyGap(
  direct: SearchHit[],
  fromIik: SearchHit[] | undefined,
): SearchHit[] {
  if (!fromIik?.length) return [];
  return fromIik.filter(
    (hit) =>
      !direct.some(
        (k) =>
          normalizeQuery(k.productName) === normalizeQuery(hit.productName) &&
          normalizeQuery(k.brand || "") === normalizeQuery(hit.brand || ""),
      ),
  );
}

/**
 * Badge/status must match the hits actually shown after merge + filter.
 * Also explains when direct scrape was empty but IIK filled the agency.
 */
function alignSourceRuns(
  runs: SourceRun[],
  displayedHits: SearchHit[],
  directHitCounts: Partial<Record<SourceId, number>>,
  iikContributed: Partial<Record<SourceId, number>>,
): SourceRun[] {
  const shown = new Map<SourceId, number>();
  for (const hit of displayedHits) {
    shown.set(hit.sourceId, (shown.get(hit.sourceId) || 0) + 1);
  }

  return runs.map((run) => {
    const hitCount = shown.get(run.sourceId) || 0;
    const direct = directHitCounts[run.sourceId] || 0;
    const viaIik = iikContributed[run.sourceId] || 0;

    let status = run.status;
    let message = run.message;

    if (hitCount > 0) {
      status = "ok";
      if (direct === 0 && viaIik > 0) {
        message = `Sin coincidencias en el sitio directo; ${hitCount} hallazgo(s) vía Is It Kosher / otras listas públicas.`;
      } else if (hitCount !== run.hitCount) {
        message = run.message
          ? `${run.message} · ${hitCount} visible(s) en resultados.`
          : `${hitCount} hallazgo(s) visibles.`;
      }
    } else if (run.status === "error") {
      status = "error";
    } else if (run.sourceId === "isitkosher" && (run.hitCount || 0) > 0) {
      status = "empty";
      message =
        "Los hallazgos de Is It Kosher se atribuyeron a las agencias citadas (KMD, One Kosher, MK, etc.).";
    } else if (run.status === "ok") {
      status = "empty";
      message =
        message ||
        "Había candidatos, pero se filtraron por baja relevancia respecto a tu búsqueda.";
    }

    return { ...run, hitCount, status, message };
  });
}

export async function runKosherSearch(rawQuery: string): Promise<SearchResponse> {
  const query = rawQuery.trim().replace(/\s+/g, " ");
  const warnings: string[] = [
    "Esta herramienta consulta listas públicas en vivo. Si no hay resultado, NO inventamos certificación.",
    "Siempre confirma el sello en el empaque y, si hace falta, con la agencia. Las listas cambian.",
    "Usa “Ver en [agencia]” para abrir la ficha o el buscador oficial de esa fuente.",
    "MK = Monterrey Kosher (México, koshermonterrey.com). MK Canadá es fuente aparte.",
  ];

  if (query.length < 2) {
    return {
      query,
      normalizedQuery: normalizeQuery(query),
      searchedAt: new Date().toISOString(),
      totalHits: 0,
      hits: [],
      sources: DEFAULT_ENABLED_SOURCES.map((id) => ({
        sourceId: id as SourceId,
        sourceName: SOURCES[id]?.name || id,
        status: "skipped",
        hitCount: 0,
        durationMs: 0,
        message: "Escribe al menos 2 caracteres.",
        sourceUrl: buildSearchUrl(id, query),
      })),
      warnings,
    };
  }

  const settled = await Promise.allSettled([
    searchKmd(query),
    searchOneKosher(query),
    searchIsItKosher(query),
    searchOu(query),
    searchOk(query),
    searchMk(query),
    searchKaKosher(query),
    searchMkCanada(query),
  ]);

  const emptyRun = (
    sourceId: SourceId,
    reason: string,
  ): {
    hits: SearchHit[];
    run: SourceRun;
    byAgency?: Partial<Record<SourceId, SearchHit[]>>;
  } => ({
    hits: [],
    run: {
      sourceId,
      sourceName: SOURCES[sourceId]?.name || sourceId,
      status: "error",
      hitCount: 0,
      durationMs: 0,
      message: reason,
      sourceUrl: buildSearchUrl(sourceId, query),
    },
    byAgency: {},
  });

  const pick = <T,>(
    result: PromiseSettledResult<T>,
    sourceId: SourceId,
  ): T => {
    if (result.status === "fulfilled") return result.value;
    const message =
      result.reason instanceof Error
        ? result.reason.message
        : "Fuente falló de forma inesperada.";
    return emptyRun(sourceId, message) as T;
  };

  const kmd = pick(settled[0], "kmd");
  const oneKosher = pick(settled[1], "one_kosher");
  const isit = pick(settled[2], "isitkosher");
  const ou = pick(settled[3], "ou");
  const ok = pick(settled[4], "ok");
  const mk = pick(settled[5], "mk");
  const ka = pick(settled[6], "ka_kosher");
  const mkCanada = pick(settled[7], "mk_canada");

  const byAgency = isit.byAgency || {};

  const remappedIds: SourceId[] = [
    "kmd",
    "one_kosher",
    "ka_kosher",
    "mk",
    "mk_canada",
    "ou",
    "ok",
    "star_k",
  ];

  const iikOther = isit.hits.filter(
    (hit) => !remappedIds.includes(hit.sourceId),
  );

  const allMerged: SearchHit[] = [
    ...kmd.hits,
    ...oneKosher.hits,
    ...mergeAgencyGap(kmd.hits, byAgency.kmd),
    ...mergeAgencyGap(oneKosher.hits, byAgency.one_kosher),
    ...mergeAgencyGap(ka.hits, byAgency.ka_kosher),
    ...mergeAgencyGap(mk.hits, byAgency.mk),
    ...ka.hits,
    ...mk.hits,
    ...mergeAgencyGap(ou.hits, byAgency.ou),
    ...mergeAgencyGap(ok.hits, byAgency.ok),
    ...mergeAgencyGap(mkCanada.hits, byAgency.mk_canada),
    ...ou.hits,
    ...ok.hits,
    ...mkCanada.hits,
    ...iikOther,
  ];

  const cleaned = filterNoise(
    dedupeHits(allMerged.map((hit) => ensureHitUrl(hit, query))),
    query,
  );
  const hits = rankHits(cleaned, query).slice(0, 80);
  const weakResults = areResultsWeak(hits, query);

  const directHitCounts: Partial<Record<SourceId, number>> = {
    kmd: kmd.hits.length,
    one_kosher: oneKosher.hits.length,
    ka_kosher: ka.hits.length,
    mk: mk.hits.length,
    isitkosher: isit.hits.length,
    ou: ou.hits.length,
    ok: ok.hits.length,
    mk_canada: mkCanada.hits.length,
  };

  const iikContributed: Partial<Record<SourceId, number>> = {};
  for (const [id, list] of Object.entries(byAgency)) {
    iikContributed[id as SourceId] = list?.length || 0;
  }

  const rawSources: SourceRun[] = [
    withSearchUrl(kmd.run, query),
    withSearchUrl(oneKosher.run, query),
    withSearchUrl(ka.run, query),
    withSearchUrl(mk.run, query),
    withSearchUrl(
      {
        ...isit.run,
        message:
          (isit.run.message || "") +
          " (prioriza fuentes MX citadas: KMD / One Kosher / MK Monterrey).",
      },
      query,
    ),
    withSearchUrl(ou.run, query),
    withSearchUrl(ok.run, query),
    withSearchUrl(mkCanada.run, query),
  ];

  const sources: SourceRun[] = sortSources(
    alignSourceRuns(rawSources, hits, directHitCounts, iikContributed),
  );

  if (hits.length === 0) {
    warnings.push(
      "No hubo coincidencias claras. Eso no prueba que el producto no sea kosher: puede no estar en listas públicas, tener otro nombre comercial, o requerir verificar el sello en el empaque.",
    );
    warnings.push(
      "Prueba “Buscar este término en…” debajo para abrir cada agencia con tu búsqueda lista.",
    );
  } else if (weakResults) {
    warnings.push(
      "Los hallazgos parecen poco relacionados con tu búsqueda. Revisa los enlaces oficiales o prueba otra forma del nombre (marca sola, sabor, presentación).",
    );
  }

  const errored = sources.filter((s) => s.status === "error");
  if (errored.length) {
    warnings.push(
      `Algunas fuentes fallaron (${errored.map((s) => s.sourceName).join(", ")}). Los resultados visibles sí se encontraron; lo faltante hay que checarlo manualmente en esas páginas.`,
    );
  }

  return {
    query,
    normalizedQuery: normalizeQuery(query),
    searchedAt: new Date().toISOString(),
    totalHits: hits.length,
    hits,
    sources,
    warnings,
    weakResults,
  };
}
