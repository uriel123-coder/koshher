import type { SearchHit, SourceRun } from "../types";
import { fetchText, stripTags } from "./http";
import { SOURCES, buildSearchUrl, slugId, statusLabel } from "./meta";
import { buildQueryVariants } from "./queries";

function parseKmdHtml(
  html: string,
  seen: Set<string>,
): { hits: SearchHit[]; reportedCount: number | null } {
  const meta = SOURCES.kmd;
  const countMatch = html.match(/Productos encontrados\s*\((\d+)\)/i);
  const reportedCount = countMatch ? Number(countMatch[1]) : null;

  const sectionMatch = html.match(
    /Productos encontrados\s*\((\d+)\)([\s\S]*?)(?:Restricciones de Marca|Establecimientos encontrados|<footer|$)/i,
  );
  const section = sectionMatch?.[2] ?? "";

  const cardMatches = Array.from(
    section.matchAll(
      /<h3[^>]*>([\s\S]*?)<\/h3>\s*([\s\S]*?)(?:Estatus:|<h3|$)/gi,
    ),
  );

  const hits: SearchHit[] = [];

  for (const match of cardMatches) {
    const productName = stripTags(match[1]);
    if (
      !productName ||
      /^producto autorizado$/i.test(productName) ||
      /^producto suspendido$/i.test(productName) ||
      /^restricciones de marca$/i.test(productName)
    ) {
      continue;
    }

    const after = stripTags(match[2] || "");
    const brandCandidate = after
      .split(/\s+Estatus/i)[0]
      .replace(/^(marca\s*:?\s*)/i, "")
      .replace(/^[:\-\s]+/, "")
      .trim();
    const brand =
      brandCandidate &&
      brandCandidate.length < 60 &&
      !/producto autorizado|suspendido|estatus/i.test(brandCandidate)
        ? brandCandidate
        : undefined;

    const key = `${productName}|${brand || ""}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const { status, statusLabel: label } = statusLabel("pareve");
    hits.push({
      id: slugId(["kmd", productName, brand]),
      productName,
      brand,
      status,
      statusLabel: label,
      sourceId: meta.id,
      sourceName: meta.shortName,
      sourceUrl: buildSearchUrl("kmd", productName),
      notes:
        "Listado en el buscador oficial de KMD. Confirma el sello KMD en el empaque.",
      confidence: "high",
      hasProductPage: false,
    });
  }

  if (!hits.length) {
    const titles = Array.from(section.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi))
      .map((m) => stripTags(m[1]))
      .filter(
        (title) =>
          title &&
          !/^producto autorizado$/i.test(title) &&
          !/^producto suspendido$/i.test(title) &&
          !/^restricciones de marca$/i.test(title),
      );
    for (const productName of Array.from(new Set(titles))) {
      const key = `${productName}|`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const { status, statusLabel: label } = statusLabel("pareve");
      hits.push({
        id: slugId(["kmd", productName]),
        productName,
        status,
        statusLabel: label,
        sourceId: meta.id,
        sourceName: meta.shortName,
        sourceUrl: buildSearchUrl("kmd", productName),
        notes:
          "Listado en el buscador oficial de KMD. Confirma el sello KMD en el empaque.",
        confidence: "high",
        hasProductPage: false,
      });
    }
  }

  return { hits, reportedCount };
}

export async function searchKmd(query: string): Promise<{
  hits: SearchHit[];
  run: SourceRun;
}> {
  const meta = SOURCES.kmd;
  const started = Date.now();
  const url = buildSearchUrl("kmd", query);
  const variants = buildQueryVariants(query, 3);

  try {
    const seen = new Set<string>();
    const hits: SearchHit[] = [];
    let reportedTotal = 0;
    let anyOk = false;
    let lastStatus = 0;

    for (const variant of variants) {
      const variantUrl = buildSearchUrl("kmd", variant);
      const response = await fetchText(variantUrl, { timeoutMs: 20000 });
      lastStatus = response.status;
      if (!response.ok) continue;
      anyOk = true;
      const parsed = parseKmdHtml(response.text, seen);
      if (parsed.reportedCount != null) {
        reportedTotal = Math.max(reportedTotal, parsed.reportedCount);
      }
      hits.push(...parsed.hits);
      if (hits.length >= 25) break;
      // If primary query already found products, skip extra variants
      if (variant === query && hits.length > 0) break;
    }

    if (!anyOk) {
      return {
        hits: [],
        run: {
          sourceId: meta.id,
          sourceName: meta.name,
          status: "error",
          hitCount: 0,
          durationMs: Date.now() - started,
          message: `No se pudo consultar KMD (HTTP ${lastStatus || "?"}).`,
          sourceUrl: url,
        },
      };
    }

    if (!hits.length) {
      return {
        hits: [],
        run: {
          sourceId: meta.id,
          sourceName: meta.name,
          status: "empty",
          hitCount: 0,
          durationMs: Date.now() - started,
          message: "KMD no listó coincidencias para esta búsqueda.",
          sourceUrl: url,
        },
      };
    }

    return {
      hits,
      run: {
        sourceId: meta.id,
        sourceName: meta.name,
        status: "ok",
        hitCount: hits.length,
        durationMs: Date.now() - started,
        message:
          reportedTotal > 0
            ? `KMD reportó hasta ${reportedTotal} producto(s); se mostraron ${hits.length}${variants.length > 1 ? ` · ${variants.length} variantes` : ""}.`
            : undefined,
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
            ? `Error al consultar KMD: ${error.message}`
            : "Error al consultar KMD.",
        sourceUrl: url,
      },
    };
  }
}
