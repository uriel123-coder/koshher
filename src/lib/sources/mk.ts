import type { SearchHit, SourceRun } from "../types";
import { fetchText, stripTags } from "./http";
import { SOURCES, buildSearchUrl, normalizeQuery, slugId } from "./meta";
import { buildQueryVariants } from "./queries";

/**
 * MK = Monterrey Kosher (México), NO Montreal/mk.ca.
 * Agencia: Supreme Rabinate of the Orthodox Community of Monterrey, N.L.
 * Sitio: https://www.koshermonterrey.com/ — no publica buscador/lista abierta;
 * revisamos páginas públicas por menciones y atribuimos vía Is It Kosher.
 */
export async function searchMk(query: string): Promise<{
  hits: SearchHit[];
  run: SourceRun;
}> {
  const meta = SOURCES.mk;
  const started = Date.now();
  const homepage = meta.homepage;
  const pageUrl = buildSearchUrl("mk", query);
  const pages = [
    "https://www.koshermonterrey.com/",
    "https://www.koshermonterrey.com/mercado.php",
    "https://www.koshermonterrey.com/beneficios.php",
    "https://www.koshermonterrey.com/servicios.php",
    "https://www.koshermonterrey.com/certificacion.php",
    "https://www.koshermonterrey.com/certificacion2.php",
    "https://www.koshermonterrey.com/certificacion3.php",
  ];

  try {
    const variants = buildQueryVariants(query, 3);
    const hits: SearchHit[] = [];
    const seen = new Set<string>();

    for (const page of pages) {
      const response = await fetchText(page, { timeoutMs: 12000 });
      if (!response.ok) continue;
      const text = normalizeQuery(stripTags(response.text));

      for (const variant of variants) {
        const needle = normalizeQuery(variant);
        if (needle.length < 3) continue;
        if (!text.includes(needle)) continue;

        const key = `${page}|${needle}`;
        if (seen.has(key)) continue;
        seen.add(key);

        hits.push({
          id: slugId(["mk-mty", page, variant]),
          productName: `Mención de “${variant}” en página pública de MK Monterrey`,
          sourceId: meta.id,
          sourceName: meta.shortName,
          status: "unknown",
          statusLabel: "Consultar MK Monterrey",
          sourceUrl: page,
          notes:
            "Monterrey Kosher (MK) no publica un catálogo abierto de anaquel. Esto solo indica una mención en su sitio; confirma el sello MK en el empaque o con la agencia.",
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
          ? "MK Monterrey no tiene buscador público; se reportan menciones en páginas abiertas y hallazgos vía Is It Kosher."
          : "MK Monterrey (koshermonterrey.com) no publica lista abierta y no hubo menciones claras en sus páginas. También se revisa vía Is It Kosher.",
        sourceUrl: pageUrl || homepage,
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
            ? `Error al consultar MK Monterrey: ${error.message}`
            : "Error al consultar MK Monterrey.",
        sourceUrl: homepage,
      },
    };
  }
}
