import type { SearchHit, SourceRun } from "../types";
import { fetchJson, fetchText, stripTags } from "./http";
import { SOURCES, buildSearchUrl, slugId } from "./meta";
import { buildQueryVariants } from "./queries";

interface WpSearchItem {
  id: number;
  title: string;
  url: string;
  type?: string;
  subtype?: string;
}

function toHit(
  title: string,
  url: string,
  meta: (typeof SOURCES)["one_kosher"],
  notes: string,
  confidence: "high" | "medium" | "low",
): SearchHit {
  return {
    id: slugId(["one_kosher", title, url]),
    productName: title.replace(/&#8217;/g, "'").replace(/&amp;/g, "&"),
    sourceId: meta.id,
    sourceName: meta.shortName,
    status: "unknown",
    statusLabel: "Consultar en One Kosher",
    sourceUrl: url,
    notes,
    confidence,
    hasProductPage: Boolean(url && !url.includes("?s=")),
  };
}

export async function searchOneKosher(query: string): Promise<{
  hits: SearchHit[];
  run: SourceRun;
}> {
  const meta = SOURCES.one_kosher;
  const started = Date.now();
  const pageUrl = buildSearchUrl("one_kosher", query);
  const variants = buildQueryVariants(query, 3);

  try {
    const hits: SearchHit[] = [];
    const seen = new Set<string>();

    const push = (hit: SearchHit) => {
      const key = hit.productName.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      hits.push(hit);
    };

    for (const variant of variants) {
      const apiUrl = `https://1kosher.com/wp-json/wp/v2/search?search=${encodeURIComponent(variant)}&per_page=20`;
      const api = await fetchJson<WpSearchItem[]>(apiUrl, { timeoutMs: 12000 });
      if (api.ok && Array.isArray(api.data)) {
        for (const item of api.data) {
          if (!item.title || !item.url) continue;
          // Skip pure marketing/home noise
          if (/certificar|contacto|inicio|banquete/i.test(item.title)) continue;
          push(
            toHit(
              item.title,
              item.url,
              meta,
              "Página del sitio One Kosher (puede ser marca, fábrica o artículo). Verifica el listado completo.",
              "medium",
            ),
          );
        }
      }

      const searchPage = buildSearchUrl("one_kosher", variant);
      const page = await fetchText(searchPage, { timeoutMs: 12000 });
      if (page.ok) {
        const hero = page.text.match(
          /page-hero-title[^>]*>([^<]+)/i,
        );
        const heroText = hero ? stripTags(hero[1]) : "";
        if (!/0\s*results|nothing found/i.test(heroText)) {
          const linked = Array.from(
            page.text.matchAll(
              /<(?:h2|h3)[^>]*>\s*<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
            ),
          );
          for (const m of linked) {
            const title = stripTags(m[2]);
            if (!title || /certificar|nothing found/i.test(title)) continue;
            const href = m[1].startsWith("http")
              ? m[1]
              : `https://1kosher.com${m[1].startsWith("/") ? "" : "/"}${m[1]}`;
            push(
              toHit(
                title,
                href,
                meta,
                "Resultado de búsqueda en el sitio One Kosher.",
                "medium",
              ),
            );
          }
        }
      }

      if (hits.length >= 15) break;
    }

    // Productos hub is JS/Jet; WP search often empty — IIK fills gaps.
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
          : "One Kosher no devolvió coincidencias en su sitio WP (el catálogo Jet suele estar vacío vía API). Se revisa también vía Is It Kosher.",
        sourceUrl: pageUrl,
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
            ? `Error al consultar One Kosher: ${error.message}`
            : "Error al consultar One Kosher.",
        sourceUrl: pageUrl,
      },
    };
  }
}
