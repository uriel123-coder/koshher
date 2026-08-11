import type { SearchHit, SourceRun } from "../types";
import { fetchText, stripTags } from "./http";
import { SOURCES, buildSearchUrl, slugId } from "./meta";

/**
 * Ka Kosher does not currently expose a full public product search API.
 * We check known public pages for textual mentions and always link out.
 */
export async function searchKaKosher(query: string): Promise<{
  hits: SearchHit[];
  run: SourceRun;
}> {
  const meta = SOURCES.ka_kosher;
  const started = Date.now();
  const searchUrl = buildSearchUrl("ka_kosher", query);
  const pages = [
    "https://kakosher.com/",
    "https://kakosher.com/establecimientos-copy-2/",
    "https://kakosher.com/notikosher/",
  ];

  try {
    const q = query.toLowerCase();
    const hits: SearchHit[] = [];

    for (const pageUrl of pages) {
      const response = await fetchText(pageUrl, { timeoutMs: 12000 });
      if (!response.ok) continue;
      const text = stripTags(response.text).toLowerCase();
      if (
        !text.includes(q) &&
        !q.split(/\s+/).every((t) => t.length < 3 || text.includes(t))
      ) {
        continue;
      }

      if (text.includes(q)) {
        hits.push({
          id: slugId(["ka", pageUrl, query]),
          productName: `Mención de “${query}” en página pública de Ka Kosher`,
          sourceId: meta.id,
          sourceName: meta.shortName,
          status: "unknown",
          statusLabel: "Revisar en Ka Kosher",
          sourceUrl: pageUrl,
          notes:
            "Ka Kosher no publica un buscador completo de anaquel. Esto solo indica una mención en páginas públicas.",
          confidence: "low",
          hasProductPage: true,
        });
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
          ? "Ka Kosher no tiene catálogo público completo; se reportan solo menciones en páginas abiertas."
          : "Ka Kosher no tiene buscador público completo y no hubo menciones claras en sus páginas abiertas.",
        sourceUrl: searchUrl,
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
            ? `Error al consultar Ka Kosher: ${error.message}`
            : "Error al consultar Ka Kosher.",
        sourceUrl: searchUrl,
      },
    };
  }
}
