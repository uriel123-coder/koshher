"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import type { SearchHit, SearchResponse, SourceRun } from "@/lib/types";
import PackageScanner from "@/components/PackageScanner";

const EXAMPLES = [
  "papas crujientes",
  "Sabritas",
  "Ruffles",
  "Great Value papas",
  "Jumex",
];

function statusClass(status: SearchHit["status"]): string {
  switch (status) {
    case "pareve":
      return "badge badge-pareve";
    case "dairy":
      return "badge badge-dairy";
    case "meat":
      return "badge badge-meat";
    case "passover":
      return "badge badge-passover";
    case "not_kosher":
      return "badge badge-no";
    default:
      return "badge badge-unknown";
  }
}

function runClass(status: SourceRun["status"]): string {
  switch (status) {
    case "ok":
      return "source-ok";
    case "empty":
      return "source-empty";
    case "error":
      return "source-error";
    default:
      return "source-skip";
  }
}

function runLabel(status: SourceRun["status"]): string {
  switch (status) {
    case "ok":
      return "Con hallazgos";
    case "empty":
      return "Sin coincidencias";
    case "error":
      return "Falló / no disponible";
    default:
      return "Omitida";
  }
}

function shortAgency(name: string): string {
  if (/kmd/i.test(name)) return "KMD";
  if (/one\s*kosher/i.test(name)) return "One Kosher";
  if (/ka\s*kosher/i.test(name)) return "Ka Kosher";
  if (/is it kosher/i.test(name)) return "Is It Kosher";
  if (/^ou\b|orthodox/i.test(name)) return "OU";
  if (/^ok\b/i.test(name)) return "OK";
  if (/mk\s*canad|montreal/i.test(name)) return "MK Canadá";
  if (/mk|monterrey/i.test(name)) return "MK Monterrey";
  if (/star/i.test(name)) return "STAR-K";
  return name;
}

export default function SearchExperience() {
  const [query, setQuery] = useState("");
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const grouped = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, SearchHit[]>();
    for (const hit of data.hits) {
      const key = hit.sourceName;
      const list = map.get(key) || [];
      list.push(hit);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [data]);

  function runSearch(nextQuery: string) {
    const q = nextQuery.trim();
    if (q.length < 2) {
      setError("Escribe al menos 2 caracteres (producto, marca o categoría).");
      setData(null);
      return;
    }

    setError(null);
    startTransition(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
          cache: "no-store",
        });

        const contentType = response.headers.get("content-type") || "";
        let json: Partial<SearchResponse> & { message?: string; error?: string } =
          {};

        if (contentType.includes("application/json")) {
          json = await response.json();
        } else {
          const text = (await response.text()).trim().slice(0, 180);
          setData(null);
          setError(
            response.ok
              ? `Respuesta inválida del servidor${text ? `: ${text}` : "."}`
              : `Error HTTP ${response.status}${text ? `: ${text}` : ""}. Intenta de nuevo.`,
          );
          return;
        }

        if (!response.ok) {
          setData(null);
          setError(
            json.message ||
              json.error ||
              `Error HTTP ${response.status}. No se pudo completar la búsqueda.`,
          );
          return;
        }
        setData(json as SearchResponse);
      } catch (err) {
        setData(null);
        const detail =
          err instanceof Error && err.message
            ? err.message
            : "sin detalle";
        setError(
          `Error de red al investigar (${detail}). Intenta de nuevo.`,
        );
      }
    });
  }

  function investigateFromScan(nextQuery: string) {
    setQuery(nextQuery);
    runSearch(nextQuery);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      document.getElementById("buscar")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }

  return (
    <div className="shell">
      <header className="hero">
        <p className="eyebrow">Investigación kosher · México primero</p>
        <h1 className="brand">Koshher</h1>
        <p className="lede">
          Escribe un producto o marca, o escanea el empaque. Revisamos listas
          públicas de México y agencias de apoyo en Norteamérica. Cada resultado
          te lleva a la página real de la agencia. Si no hay datos, te lo
          decimos claro: no inventamos certificaciones.
        </p>

        <form
          id="buscar"
          className="search-bar"
          onSubmit={(event) => {
            event.preventDefault();
            runSearch(query);
          }}
        >
          <label className="sr-only" htmlFor="q">
            Producto o marca
          </label>
          <input
            ref={searchInputRef}
            id="q"
            name="q"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ej. papas crujientes, Sabritas, Jumex…"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" disabled={pending}>
            {pending ? "Investigando…" : "Investigar"}
          </button>
        </form>

        <div className="examples">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              className="chip"
              onClick={() => {
                setQuery(example);
                runSearch(example);
              }}
              disabled={pending}
            >
              {example}
            </button>
          ))}
        </div>

        <div id="escanear" className="scan-anchor">
          <PackageScanner
            disabled={pending}
            onInvestigate={investigateFromScan}
          />
        </div>
      </header>

      <section className="panel notice">
        <h2>Cómo evitar equivocaciones</h2>
        <ul>
          <li>
            Un resultado aquí significa que apareció en una lista/fuente pública,
            no que el lote de tu súper esté garantizado.
          </li>
          <li>
            Pulsa <strong>Ver en [agencia]</strong> para abrir la ficha o el
            buscador oficial en una pestaña nueva.
          </li>
          <li>
            Prioridad MX: <strong>KMD</strong>, <strong>One Kosher</strong>,{" "}
            <strong>Ka Kosher</strong>, <strong>MK Monterrey</strong>. Apoyo: OU,
            OK, MK Canadá e Is It Kosher.
          </li>
          <li>
            <strong>Escanear Empaque</strong> es ayuda rápida (OCR / código de
            barras). Confirma siempre el sello físico.
          </li>
        </ul>
      </section>

      {error ? <div className="panel error-box">{error}</div> : null}

      {pending ? (
        <div className="panel loading">
          <div className="pulse" />
          <p>
            Consultando KMD, One Kosher, Ka Kosher, MK Monterrey, Is It Kosher,
            OU, OK y MK Canadá…
          </p>
        </div>
      ) : null}

      {data && !pending ? (
        <>
          <section className="panel summary">
            <div>
              <p className="summary-kicker">Resultado para</p>
              <h2>“{data.query}”</h2>
              {data.weakResults ? (
                <p className="weak-hint">
                  Coincidencias débiles: conviene abrir las fuentes oficiales.
                </p>
              ) : null}
            </div>
            <div className="summary-stats">
              <div>
                <span className="stat-num">{data.totalHits}</span>
                <span className="stat-label">coincidencias</span>
              </div>
              <div>
                <span className="stat-num">
                  {data.sources.filter((s) => s.status === "ok").length}
                </span>
                <span className="stat-label">fuentes con datos</span>
              </div>
              <div>
                <span className="stat-num">
                  {data.sources.filter((s) => s.status === "empty").length}
                </span>
                <span className="stat-label">sin coincidencia</span>
              </div>
            </div>
          </section>

          <section className="panel">
            <h2>Estado por fuente</h2>
            <div className="source-grid">
              {data.sources.map((source) => (
                <article
                  key={source.sourceId}
                  className={`source-card ${runClass(source.status)}`}
                >
                  <div className="source-top">
                    <h3>{source.sourceName}</h3>
                    <span>{runLabel(source.status)}</span>
                  </div>
                  <p className="source-count">
                    {source.hitCount} hallazgo{source.hitCount === 1 ? "" : "s"} ·{" "}
                    {source.durationMs} ms
                  </p>
                  {source.message ? (
                    <p className="source-msg">{source.message}</p>
                  ) : null}
                  {source.sourceUrl ? (
                    <a
                      className="source-search-btn"
                      href={source.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Buscar “{data.query}” en {shortAgency(source.sourceName)}
                    </a>
                  ) : null}
                </article>
              ))}
            </div>
          </section>

          {data.totalHits === 0 ? (
            <section className="panel empty-state">
              <h2>No hay coincidencias claras</h2>
              <p>
                No encontramos este producto/marca en las listas públicas
                consultadas. Eso <strong>no prueba</strong> que no sea kosher.
              </p>
              <ul>
                <li>
                  Revisa el sello en el empaque (KMD, One Kosher, MK Monterrey,
                  OU, OK…).
                </li>
                <li>Prueba otra forma del nombre (marca sola, sabor, presentación).</li>
                <li>
                  Abre cada agencia con el botón{" "}
                  <strong>Buscar “{data.query}” en…</strong> de arriba.
                </li>
              </ul>
            </section>
          ) : (
            <section className="panel">
              <h2>Hallazgos</h2>
              {data.weakResults ? (
                <p className="weak-banner">
                  Estos resultados parecen poco relacionados. Usa los botones
                  verdes para verificar en la página real de cada agencia.
                </p>
              ) : null}
              <div className="groups">
                {grouped.map(([sourceName, hits]) => (
                  <div key={sourceName} className="group">
                    <h3>{sourceName}</h3>
                    <ul className="hit-list">
                      {hits.map((hit) => (
                        <li key={hit.id} className="hit">
                          <div className="hit-main">
                            <p className="hit-name">{hit.productName}</p>
                            {hit.brand ? (
                              <p className="hit-brand">Marca: {hit.brand}</p>
                            ) : null}
                            {hit.category ? (
                              <p className="hit-meta">{hit.category}</p>
                            ) : null}
                            {hit.notes ? (
                              <p className="hit-notes">{hit.notes}</p>
                            ) : null}
                            <a
                              className="hit-cta"
                              href={hit.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {hit.hasProductPage
                                ? `Ver ficha en ${shortAgency(hit.sourceName)}`
                                : `Ver en ${shortAgency(hit.sourceName)}`}
                              <span aria-hidden="true"> ↗</span>
                            </a>
                          </div>
                          <div className="hit-side">
                            <span className={statusClass(hit.status)}>
                              {hit.statusLabel}
                            </span>
                            <span className="confidence">
                              confianza {hit.confidence}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="panel warnings">
            <h2>Avisos</h2>
            <ul>
              {data.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
            <p className="timestamp">
              Consulta en vivo:{" "}
              {new Date(data.searchedAt).toLocaleString("es-MX")}
            </p>
          </section>
        </>
      ) : null}
    </div>
  );
}
