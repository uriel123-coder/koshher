import type { SearchHit, SourceRun } from "../types";
import { fetchText, htmlToLines, stripTags } from "./http";
import { SOURCES, buildSearchUrl, slugId, statusLabel } from "./meta";

export async function searchOk(query: string): Promise<{
  hits: SearchHit[];
  run: SourceRun;
}> {
  const meta = SOURCES.ok;
  const started = Date.now();
  const url = buildSearchUrl("ok", query);

  try {
    const response = await fetchText(url, {
      timeoutMs: 20000,
      headers: {
        Referer: "https://www.ok.org/",
      },
    });

    if (!response.ok) {
      return {
        hits: [],
        run: {
          sourceId: meta.id,
          sourceName: meta.name,
          status: response.status === 403 ? "error" : "error",
          hitCount: 0,
          durationMs: Date.now() - started,
          message:
            response.status === 403
              ? "OK bloqueó la consulta automática. Ábrelo manualmente para verificar."
              : `OK no respondió (HTTP ${response.status}).`,
          sourceUrl: url,
        },
      };
    }

    // Try to extract product rows if HTML search results exist
    const lines = htmlToLines(response.text);
    const hits: SearchHit[] = [];

    // Look for table-like product snippets
    const productBlocks = Array.from(
      response.text.matchAll(
        /<(?:h2|h3|td|div)[^>]*>([\s\S]*?)<\/(?:h2|h3|td|div)>/gi,
      ),
    )
      .map((m) => stripTags(m[1]))
      .filter((t) => t.length > 3 && t.length < 120);

    const qTokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matched = productBlocks.filter((text) =>
      qTokens.every((token) => text.toLowerCase().includes(token)),
    );

    for (const productName of Array.from(new Set(matched)).slice(0, 25)) {
      const { status, statusLabel: label } = statusLabel("unknown");
      hits.push({
        id: slugId(["ok", productName]),
        productName,
        status,
        statusLabel: label,
        sourceId: meta.id,
        sourceName: meta.shortName,
        sourceUrl: url,
        notes: "Extraído del buscador OK. Confirma en el sitio oficial y en el empaque.",
        confidence: "low",
        hasProductPage: false,
      });
    }

    // If page is mostly a SPA shell with no useful matches, be honest.
    const useful =
      hits.length > 0 &&
      !hits.every((h) => /product search|general product search/i.test(h.productName));

    return {
      hits: useful ? hits : [],
      run: {
        sourceId: meta.id,
        sourceName: meta.name,
        status: useful ? "ok" : "empty",
        hitCount: useful ? hits.length : 0,
        durationMs: Date.now() - started,
        message: useful
          ? undefined
          : lines.some((l) => /no results|no products/i.test(l))
            ? "OK no listó productos para esta búsqueda."
            : "OK no expuso resultados claros por API pública; revisa el enlace oficial.",
        sourceUrl: url,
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
            ? `Error al consultar OK: ${error.message}`
            : "Error al consultar OK.",
        sourceUrl: url,
      },
    };
  }
}
