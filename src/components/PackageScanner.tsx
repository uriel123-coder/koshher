"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  analyzeKosherText,
  type ScanAnalysis,
  type ScanOutcome,
} from "@/lib/scan/kosherSeals";

type Mode = "idle" | "photo" | "barcode";

interface PackageScannerProps {
  onInvestigate: (query: string) => void;
  disabled?: boolean;
}

function outcomeClass(outcome: ScanOutcome): string {
  switch (outcome) {
    case "seems_kosher":
      return "scan-result scan-ok";
    case "not_kosher_or_doubtful":
      return "scan-result scan-doubt";
    default:
      return "scan-result scan-none";
  }
}

function confidenceLabel(c: ScanAnalysis["confidence"]): string {
  switch (c) {
    case "high":
      return "confianza alta";
    case "medium":
      return "confianza media";
    default:
      return "confianza baja · revisa el empaque";
  }
}

function mapCameraError(err: unknown): string {
  const name =
    err && typeof err === "object" && "name" in err
      ? String((err as { name: unknown }).name)
      : "";
  const msg = err instanceof Error ? err.message : String(err ?? "");

  if (
    name === "NotAllowedError" ||
    /permission|denied|notallowed/i.test(msg)
  ) {
    return "Permiso de cámara denegado. Actívalo en el navegador o escribe el código a mano.";
  }
  if (
    name === "NotFoundError" ||
    /not found|no (device|camera)|devices? not found/i.test(msg)
  ) {
    return "No hay cámara disponible en este dispositivo. Escribe el código a mano.";
  }
  if (
    name === "NotReadableError" ||
    /notreadable|in use|track start|could not start/i.test(msg)
  ) {
    return "La cámara está en uso por otra app. Ciérrala e intenta de nuevo, o escribe el código.";
  }
  if (
    name === "SecurityError" ||
    /secure context|https|insecure|only secure/i.test(msg)
  ) {
    return "En móvil la cámara requiere HTTPS (localhost vale en desktop). Usa el sitio publicado o escribe el código.";
  }
  if (/element|not found|null|undefined/i.test(msg)) {
    return "No se pudo montar el visor del escáner. Recarga e intenta de nuevo, o escribe el código.";
  }
  if (msg.trim()) {
    return `No se pudo iniciar el escáner: ${msg}. Puedes escribir el código a mano.`;
  }
  return "No se pudo iniciar el escáner de barras. Prueba con foto + OCR o escribe el código.";
}

function isSecureEnoughForCamera(): boolean {
  if (typeof window === "undefined") return false;
  if (window.isSecureContext) return true;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

async function runOcr(imageSource: File): Promise<string> {
  const Tesseract = (await import("tesseract.js")).default;
  const result = await Tesseract.recognize(imageSource, "eng", {
    logger: () => undefined,
  });
  return result.data.text || "";
}

async function waitForElement(
  getEl: () => HTMLElement | null,
  attempts = 40,
): Promise<HTMLElement> {
  for (let i = 0; i < attempts; i++) {
    const el = getEl();
    if (el && el.isConnected) return el;
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }
  throw new Error("Elemento del escáner no montado en el DOM");
}

export default function PackageScanner({
  onInvestigate,
  disabled,
}: PackageScannerProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("idle");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ScanAnalysis | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [barcodeValue, setBarcodeValue] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [hasLiveCamera, setHasLiveCamera] = useState(false);
  const [manualCode, setManualCode] = useState("");
  /** Bumps to (re)start barcode scanner after UI is ready */
  const [barcodeRunId, setBarcodeRunId] = useState(0);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const barcodeHostRef = useRef<HTMLDivElement>(null);
  const barcodeRegionId = `barcode-${useId().replace(/:/g, "")}`;
  const html5QrRef = useRef<import("html5-qrcode").Html5Qrcode | null>(null);
  const barcodeHandledRef = useRef(false);
  const handleBarcodeRef = useRef<(code: string) => Promise<void>>(
    async () => undefined,
  );

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setHasLiveCamera(false);
  }, []);

  const stopBarcode = useCallback(async () => {
    const scanner = html5QrRef.current;
    html5QrRef.current = null;
    if (!scanner) return;
    try {
      const state = scanner.getState?.();
      // 2 = SCANNING in Html5QrcodeScannerState
      if (state === 2 || scanner.isScanning) {
        await scanner.stop();
      }
      await scanner.clear();
    } catch {
      // ignore cleanup races
    }
  }, []);

  const clearPreview = useCallback(() => {
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  const resetScanState = useCallback(() => {
    setAnalysis(null);
    setBarcodeValue(null);
    setStatusMsg(null);
    setCameraError(null);
    setBusy(false);
    setManualCode("");
    barcodeHandledRef.current = false;
    clearPreview();
  }, [clearPreview]);

  const close = useCallback(async () => {
    stopCamera();
    await stopBarcode();
    resetScanState();
    setMode("idle");
    setOpen(false);
  }, [resetScanState, stopBarcode, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
      void stopBarcode();
    };
  }, [stopBarcode, stopCamera]);

  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!hasLiveCamera || !video || !stream) return;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
  }, [hasLiveCamera, open, mode]);

  async function handleBarcode(code: string) {
    const cleaned = code.trim();
    if (cleaned.length < 4) return;

    setBarcodeValue(cleaned);
    setBusy(true);
    setStatusMsg(`Código ${cleaned} · buscando en listas…`);
    await stopBarcode();

    try {
      const response = await fetch(
        `/api/search?q=${encodeURIComponent(cleaned)}`,
        { cache: "no-store" },
      );
      const json = await response.json().catch(() => null);

      if (response.ok && json && typeof json.totalHits === "number") {
        if (json.totalHits > 0) {
          const agencies = Array.from(
            new Set(
              (json.hits as Array<{ sourceName?: string }>)
                .map((h) => h.sourceName)
                .filter(Boolean),
            ),
          ).slice(0, 4);
          setAnalysis({
            outcome: "seems_kosher",
            confidence: json.weakResults ? "low" : "medium",
            seals: agencies.map((name, i) => ({
              id: `api-${i}`,
              name: String(name),
              aliases: [],
              matchedAs: cleaned,
            })),
            statusHints: [],
            suggestedQuery: cleaned,
            rawText: cleaned,
            summary: `Parece kosher · ${json.totalHits} coincidencia${json.totalHits === 1 ? "" : "s"} por código`,
            detail: json.weakResults
              ? "Hay hallazgos, pero pueden ser débiles. Confirma en la ficha oficial."
              : `El código apareció en listas públicas (${agencies.join(", ") || "fuentes consultadas"}). Confirma sello y ficha oficial.`,
          });
        } else {
          setAnalysis({
            outcome: "no_seal",
            confidence: "medium",
            seals: [],
            statusHints: [],
            suggestedQuery: cleaned,
            rawText: cleaned,
            summary: "Código leído · sin coincidencias en listas",
            detail:
              "No significa que no sea kosher. Busca por nombre/marca o revisa el sello del empaque.",
          });
        }
      } else {
        setAnalysis({
          outcome: "no_seal",
          confidence: "low",
          seals: [],
          statusHints: [],
          suggestedQuery: cleaned,
          rawText: cleaned,
          summary: "Código leído",
          detail:
            "No pudimos consultar las listas ahora. Usa “Investigar a fondo” con el código o el nombre del producto.",
        });
      }
    } catch {
      setAnalysis({
        outcome: "no_seal",
        confidence: "low",
        seals: [],
        statusHints: [],
        suggestedQuery: cleaned,
        rawText: cleaned,
        summary: "Código leído · error de red",
        detail: "Guarda el código e intenta “Investigar a fondo” en un momento.",
      });
    } finally {
      setBusy(false);
      setStatusMsg(null);
    }
  }

  handleBarcodeRef.current = handleBarcode;

  // Start / restart barcode scanner only after the host div is mounted
  useEffect(() => {
    if (!open || mode !== "barcode" || analysis || busy) return;
    if (barcodeRunId === 0) return;

    let cancelled = false;

    async function startScanner() {
      setCameraError(null);
      setStatusMsg("Preparando cámara…");

      if (!isSecureEnoughForCamera()) {
        setCameraError(
          "En este dispositivo la cámara requiere HTTPS. Abre el sitio publicado o escribe el código a mano.",
        );
        setStatusMsg(null);
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          "Este navegador no expone cámara. Escribe el código UPC/EAN a mano.",
        );
        setStatusMsg(null);
        return;
      }

      try {
        await waitForElement(() => barcodeHostRef.current);
        if (cancelled) return;

        await stopBarcode();
        if (cancelled) return;

        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
          "html5-qrcode"
        );
        if (cancelled) return;

        const formats = [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.ITF,
        ];

        const scanner = new Html5Qrcode(barcodeRegionId, {
          formatsToSupport: formats,
          verbose: false,
        });
        html5QrRef.current = scanner;
        barcodeHandledRef.current = false;

        const config = {
          fps: 10,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
            width: Math.max(180, Math.floor(viewfinderWidth * 0.88)),
            height: Math.max(80, Math.floor(viewfinderHeight * 0.32)),
          }),
          aspectRatio: 1.777778,
          disableFlip: false,
        };

        const onSuccess = (decoded: string) => {
          if (cancelled || barcodeHandledRef.current) return;
          barcodeHandledRef.current = true;
          void handleBarcodeRef.current(decoded);
        };

        setStatusMsg("Apunta al código de barras…");

        // Prefer explicit camera id (more reliable than facingMode alone)
        let started = false;
        try {
          const cameras = await Html5Qrcode.getCameras();
          if (cancelled) return;
          if (cameras.length > 0) {
            const preferred =
              cameras.find((c) =>
                /back|rear|environment|trásera|trasera|atrás/i.test(
                  c.label || "",
                ),
              ) || cameras[cameras.length - 1];
            await scanner.start(preferred.id, config, onSuccess, () => undefined);
            started = true;
          }
        } catch {
          // fall through to facingMode
        }

        if (!started && !cancelled) {
          try {
            await scanner.start(
              { facingMode: "environment" },
              config,
              onSuccess,
              () => undefined,
            );
            started = true;
          } catch {
            await scanner.start(
              { facingMode: "user" },
              config,
              onSuccess,
              () => undefined,
            );
            started = true;
          }
        }

        if (!started) {
          throw new Error("No camera devices found");
        }

        if (!cancelled) {
          setStatusMsg("Apunta al código de barras…");
        }
      } catch (err) {
        if (cancelled) return;
        setCameraError(mapCameraError(err));
        setStatusMsg(null);
        await stopBarcode();
      }
    }

    void startScanner();

    return () => {
      cancelled = true;
      void stopBarcode();
    };
  }, [
    open,
    mode,
    analysis,
    busy,
    barcodeRunId,
    barcodeRegionId,
    stopBarcode,
  ]);

  async function startPhotoMode() {
    resetScanState();
    setMode("photo");
    setOpen(true);
    setCameraError(null);
    stopCamera();
    await stopBarcode();

    if (!isSecureEnoughForCamera()) {
      setCameraError(
        "En este dispositivo la cámara requiere HTTPS. Sube una foto del empaque.",
      );
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Este navegador no expone cámara. Usa “Subir foto” o “Elegir archivo”.",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setHasLiveCamera(true);
    } catch (err) {
      setHasLiveCamera(false);
      setCameraError(mapCameraError(err));
    }
  }

  async function startBarcodeMode() {
    stopCamera();
    await stopBarcode();
    resetScanState();
    setMode("barcode");
    setOpen(true);
    setStatusMsg("Preparando cámara…");
    // Bump after state so the effect runs once the barcode host can mount
    setBarcodeRunId((n) => n + 1);
  }

  async function analyzeBlob(blob: Blob, label: string) {
    setBusy(true);
    setStatusMsg(label);
    setAnalysis(null);

    try {
      const file =
        blob instanceof File
          ? blob
          : new File([blob], "scan.jpg", { type: blob.type || "image/jpeg" });

      clearPreview();
      setPreviewUrl(URL.createObjectURL(file));

      const text = await runOcr(file);
      const result = analyzeKosherText(text);
      setAnalysis(result);
      setStatusMsg(null);
    } catch (err) {
      setStatusMsg(null);
      setCameraError(
        err instanceof Error
          ? `OCR falló: ${err.message}`
          : "No se pudo leer el texto de la imagen.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function captureFromVideo() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      setCameraError("La cámara aún no está lista.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.92),
    );
    if (!blob) {
      setCameraError("No se pudo capturar la foto.");
      return;
    }
    stopCamera();
    await analyzeBlob(blob, "Leyendo texto del empaque…");
  }

  async function onFileSelected(file: File | null) {
    if (!file) return;
    stopCamera();
    await stopBarcode();
    setMode("photo");
    setOpen(true);
    await analyzeBlob(file, "Leyendo texto del empaque…");
  }

  function investigateFromScan() {
    const q =
      analysis?.suggestedQuery ||
      barcodeValue ||
      analysis?.seals[0]?.name ||
      "";
    if (!q.trim()) return;
    onInvestigate(q.trim());
    void close();
  }

  function submitManualCode(e: FormEvent) {
    e.preventDefault();
    const code = manualCode.trim();
    if (code.length >= 4) void handleBarcode(code);
  }

  return (
    <div className="scan-wrap">
      <div className="scan-actions">
        <button
          type="button"
          className="scan-primary"
          disabled={disabled}
          onClick={() => void startPhotoMode()}
        >
          Escanear Empaque
        </button>
        <button
          type="button"
          className="scan-secondary"
          disabled={disabled}
          onClick={() => void startBarcodeMode()}
        >
          Código de barras
        </button>
        <button
          type="button"
          className="scan-secondary"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
        >
          Subir foto
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0] || null;
            e.target.value = "";
            void onFileSelected(file);
          }}
        />
      </div>

      {open ? (
        <section className="panel scan-panel" aria-live="polite">
          <div className="scan-panel-top">
            <div>
              <p className="summary-kicker">Ayuda rápida</p>
              <h2>
                {mode === "barcode" ? "Código de barras" : "Escanear empaque"}
              </h2>
            </div>
            <button type="button" className="scan-close" onClick={() => void close()}>
              Cerrar
            </button>
          </div>

          <p className="scan-disclaimer">
            El escaneo es una ayuda rápida, no un psak rabínico. Confirma el sello
            real en el empaque y la lista oficial de la agencia.
          </p>

          {mode === "photo" && !analysis ? (
            <div className="scan-stage">
              {hasLiveCamera ? (
                <video
                  ref={videoRef}
                  className="scan-video"
                  playsInline
                  muted
                  autoPlay
                />
              ) : (
                <p className="scan-hint">
                  {cameraError ||
                    "Prepara la cámara o elige una foto del sello / etiqueta."}
                </p>
              )}
              <div className="scan-toolbar">
                <button
                  type="button"
                  className="scan-primary"
                  disabled={busy || !hasLiveCamera}
                  onClick={() => void captureFromVideo()}
                >
                  {busy ? "Analizando…" : "Capturar y leer"}
                </button>
                <button
                  type="button"
                  className="scan-secondary"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Elegir archivo
                </button>
              </div>
            </div>
          ) : null}

          {mode === "barcode" && !analysis ? (
            <div className="scan-stage">
              <div
                ref={barcodeHostRef}
                id={barcodeRegionId}
                className="scan-barcode-region"
              />
              {cameraError ? (
                <p className="scan-hint" role="alert">
                  {cameraError}
                </p>
              ) : null}
              <form className="scan-manual" onSubmit={submitManualCode}>
                <label htmlFor="manual-barcode" className="sr-only">
                  Código manual
                </label>
                <input
                  id="manual-barcode"
                  name="code"
                  inputMode="numeric"
                  placeholder="O escribe el código UPC/EAN"
                  autoComplete="off"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  disabled={busy}
                />
                <button
                  type="submit"
                  className="scan-secondary"
                  disabled={busy || manualCode.trim().length < 4}
                >
                  Buscar código
                </button>
              </form>
              {cameraError ? (
                <button
                  type="button"
                  className="scan-secondary"
                  disabled={busy}
                  onClick={() => void startBarcodeMode()}
                >
                  Reintentar cámara
                </button>
              ) : null}
            </div>
          ) : null}

          {busy || statusMsg ? (
            <div className="scan-busy">
              <div className="pulse" />
              <p>{statusMsg || "Procesando…"}</p>
            </div>
          ) : null}

          {previewUrl && analysis ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt="Vista del empaque" className="scan-preview" />
          ) : null}

          {barcodeValue && !previewUrl ? (
            <p className="scan-code-chip">Código: {barcodeValue}</p>
          ) : null}

          {analysis ? (
            <div className={outcomeClass(analysis.outcome)}>
              <p className="scan-outcome-label">{analysis.summary}</p>
              <p className="scan-outcome-detail">{analysis.detail}</p>
              <p className="confidence">{confidenceLabel(analysis.confidence)}</p>

              {analysis.seals.length > 0 ? (
                <ul className="scan-seal-list">
                  {analysis.seals.map((seal) => (
                    <li key={seal.id}>
                      <strong>{seal.name}</strong>
                      {seal.matchedAs ? (
                        <span> · visto como “{seal.matchedAs}”</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}

              {analysis.statusHints.length > 0 ? (
                <p className="scan-hints">
                  Indicios en etiqueta: {analysis.statusHints.join(", ")}
                </p>
              ) : null}

              <div className="scan-toolbar">
                {(analysis.suggestedQuery || barcodeValue) && (
                  <button
                    type="button"
                    className="scan-primary"
                    onClick={investigateFromScan}
                  >
                    Investigar a fondo
                    {analysis.suggestedQuery || barcodeValue
                      ? `: “${analysis.suggestedQuery || barcodeValue}”`
                      : ""}
                  </button>
                )}
                <button
                  type="button"
                  className="scan-secondary"
                  onClick={() => {
                    if (mode === "barcode") void startBarcodeMode();
                    else void startPhotoMode();
                  }}
                >
                  Escanear de nuevo
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
