import type { SearchHit, SourceRun } from "../types";
import { fetchJson, fetchText, stripTags } from "./http";
import { SOURCES, buildSearchUrl, slugId } from "./meta";
import { buildQueryVariants } from "./queries";

interface WpSearchItem {
  id: number;
  title: string;
  url: string;
}

/** Fuente secundaria: MK / Montreal Kosher (Canadá, mk.ca). */
export async function searchMkCanada(query: string): Promise<{
  hits: SearchHit[];
  run: SourceRun;
}> {
  const meta = SOURCES.mk_canada;
  const started = Date.now();
  const pageUrl = buildSearchUrl("mk_canada", query);
  const catalogUrl = "https://mk.ca/companies-and-products/";
  const variants = buildQueryVariants(query, 3);

  try {
    const hits: SearchHit[] = [];
    const seen = new Set<string>();

    for (const variant of variants) {
      const apiUrl = `https://mk.ca/wp-json/wp/v2/search?search=${encodeURIComponent(variant)}&per_page=15`;
      const api = await fetchJson<WpSearchItem[]>(apiUrl, { timeoutMs: 12000 });
      if (!api.ok || !Array.isArray(api.data)) continue;

      for (const item of api.data) {
        const title = stripTags(item.title);
        const key = normalizeKey(title);
        if (!title || seen.has(key)) continue;
        seen.add(key);
        hits.push({
          id: slugId(["mk_canada", String(item.id), title]),
          productName: title,
          sourceId: meta.id,
          sourceName: meta.shortName,
          status: "unknown",
          statusLabel: "Consultar MK Canadá",
          sourceUrl: item.url || pageUrl,
          notes:
            "Resultado de MK Canadá / Montreal Kosher (mk.ca). No confundir con MK Monterrey (México).",
          confidence: "medium",
          hasProductPage: Boolean(item.url),
        });
      }
      if (hits.length >= 12) break;
    }

    if (!hits.length) {
      const page = await fetchText(pageUrl, { timeoutMs: 12000 });
      if (page.ok) {
        const linked = Array.from(
          page.text.matchAll(
            /<h2[^>]*>\s*<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
          ),
        );
        for (const m of linked.slice(0, 15)) {
          const title = stripTags(m[2]);
          const key = normalizeKey(title);
          if (!title || seen.has(key)) continue;
          seen.add(key);
          const href = m[1].startsWith("http")
            ? m[1]
            : `https://mk.ca${m[1].startsWith("/") ? "" : "/"}${m[1]}`;
          hits.push({
            id: slugId(["mk_canada", title]),
            productName: title,
            sourceId: meta.id,
            sourceName: meta.shortName,
            status: "unknown",
            statusLabel: "Consultar MK Canadá",
            sourceUrl: href || pageUrl,
            confidence: "low",
            hasProductPage: Boolean(href),
          });
        }
      }
    }

    return {
      hits,
      run: {
        sourceId: meta.id,
        sourceName: meta.name,
        status: hits.length ? "ok" : "empty",
        hitCount: hits.length,
        durationMs: Date.now() - started,
        message: hits.length
          ? undefined
          : "MK Canadá no devolvió coincidencias claras.",
        sourceUrl: pageUrl || catalogUrl,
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
            ? `Error al consultar MK Canadá: ${error.message}`
            : "Error al consultar MK Canadá.",
        sourceUrl: pageUrl,
      },
    };
  }
}

function normalizeKey(title: string): string {
  return title.toLowerCase().replace(/\s+/g, " ").trim();
}
