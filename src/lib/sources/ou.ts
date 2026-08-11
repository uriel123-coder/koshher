import type { SearchHit, SourceRun } from "../types";
import { fetchJson } from "./http";
import { SOURCES, buildSearchUrl, slugId, statusLabel } from "./meta";

interface OuProduct {
  agencyUniqueId?: string;
  productName?: string;
  brandName?: string;
  name?: string;
  brand?: string;
  dpm?: string | Record<string, unknown>;
  category?: { category?: string };
}

interface OuResponse {
  total?: number;
  results?: OuProduct[];
}

export async function searchOu(query: string): Promise<{
  hits: SearchHit[];
  run: SourceRun;
}> {
  const meta = SOURCES.ou;
  const started = Date.now();
  const searchPage = buildSearchUrl("ou", query);
  const url = `https://productsearch-v2.oukosher.org/api/v1/product?query=${encodeURIComponent(query)}`;

  try {
    const response = await fetchJson<OuResponse>(url, { timeoutMs: 20000 });
    if (!response.ok || !response.data) {
      return {
        hits: [],
        run: {
          sourceId: meta.id,
          sourceName: meta.name,
          status: "error",
          hitCount: 0,
          durationMs: Date.now() - started,
          message: `OU no respondió (HTTP ${response.status}).`,
          sourceUrl: searchPage,
        },
      };
    }

    const results = response.data.results || [];
    const total = response.data.total ?? results.length;

    // Prefer results where brand or product clearly mentions the query
    const tokens = query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 2);
    const scored = results
      .map((item) => {
        const productName = (item.productName || item.name || "").toLowerCase();
        const brand = (item.brandName || item.brand || "").toLowerCase();
        const hay = `${productName} ${brand}`;
        let score = 0;
        const q = query.toLowerCase();
        if (brand === q || productName === q) score += 50;
        if (brand.includes(q) || productName.includes(q)) score += 30;
        for (const token of tokens) {
          if (brand.includes(token)) score += 12;
          if (productName.includes(token)) score += 8;
        }
        return { item, score, hay };
      })
      .filter((row) => {
        if (!tokens.length) return true;
        return tokens.some((token) => row.hay.includes(token));
      })
      .sort((a, b) => b.score - a.score);

    const hits: SearchHit[] = scored.slice(0, 30).map(({ item }) => {
      const productName = item.productName || item.name || "Producto OU";
      const brand = item.brandName || item.brand;
      const { status, statusLabel: label } = statusLabel(item.dpm);
      const term = [brand, productName].filter(Boolean).join(" ");
      return {
        id: slugId(["ou", item.agencyUniqueId, productName, brand]),
        productName,
        brand,
        status,
        statusLabel: label,
        category: item.category?.category,
        sourceId: meta.id,
        sourceName: meta.shortName,
        sourceUrl: buildSearchUrl("ou", term || query),
        notes:
          "API oficial OU. Abre el buscador OU con este producto/marca prellenado.",
        confidence: "high" as const,
        hasProductPage: false,
      };
    });

    return {
      hits,
      run: {
        sourceId: meta.id,
        sourceName: meta.name,
        status: hits.length ? "ok" : "empty",
        hitCount: hits.length,
        durationMs: Date.now() - started,
        message: hits.length
          ? `OU devolvió ${total} resultado(s); se muestran ${hits.length} más relevantes.`
          : "OU no encontró coincidencias claras para esta búsqueda.",
        sourceUrl: searchPage,
      },
    };
  } catch (error) {
    return {
      hits: [],
      run: {
        sourceId: meta.id,
        sourceName: meta.name,
        status: "error",
        hitCount: 0,
        durationMs: Date.now() - started,
        message:
          error instanceof Error
            ? `Error al consultar OU: ${error.message}`
            : "Error al consultar OU.",
        sourceUrl: searchPage,
      },
    };
  }
}
