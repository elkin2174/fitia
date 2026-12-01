import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Page } from "../../app/AppLayout";
import { isApiError } from "../../shared/api/client";
import type { ImageStyle, QuoteTone } from "../../shared/api/types";
import { Banner } from "../../shared/ui/Banner";
import { Button } from "../../shared/ui/Button";
import { Card, ErrorState, PageSkeleton } from "../../shared/ui/Feedback";
import { recapApi, recapKey } from "./api";
import {
  RECAP_TEMPLATES,
  RecapCardSvg,
  type RecapTemplateId,
  svgElementToPngBlob,
} from "./RecapCardSvg";

type ControlTab = "templates" | "ai_style" | "ai_quote";

interface CachedImageEntry {
  url: string;
  source: "ai" | "fallback";
  customPrompt?: string;
}

const TONE_OPTIONS: { id: QuoteTone; label: string }[] = [
  { id: "energico", label: "Enérgico" },
  { id: "reflexivo", label: "Reflexivo" },
  { id: "competitivo", label: "Competitivo" },
];

const IMAGE_STYLE_OPTIONS: { id: ImageStyle; label: string }[] = [
  { id: "neon_fit", label: "Neón Fitness" },
  { id: "cyberpunk", label: "Cyberpunk" },
  { id: "acuarela", label: "Acuarela" },
  { id: "comic", label: "Cómic Pop" },
  { id: "minimal_3d", label: "3D Minimal" },
  { id: "custom", label: "Personalizado" },
];

function loadCachedImages(storageKey: string): Partial<Record<ImageStyle, CachedImageEntry>> {
  try {
    const raw = sessionStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as Partial<Record<ImageStyle, CachedImageEntry>>) : {};
  } catch {
    return {};
  }
}

function saveCachedImages(
  storageKey: string,
  cache: Partial<Record<ImageStyle, CachedImageEntry>>
): void {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(cache));
  } catch {
    // Si excede cuota de sessionStorage, mantenemos la caché solo en memoria React.
  }
}

export function RecapPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const planDate = searchParams.get("fecha");
  const cacheStorageKey = `fitia_recap_images_${planDate ?? "week"}`;
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [activeTab, setActiveTab] = useState<ControlTab>("templates");
  const [template, setTemplate] = useState<RecapTemplateId>("energetic");
  const [tone, setTone] = useState<QuoteTone>("energico");
  const [imageStyle, setImageStyle] = useState<ImageStyle>("neon_fit");
  const [customPrompt, setCustomPrompt] = useState("");
  const [imageCache, setImageCache] = useState<Partial<Record<ImageStyle, CachedImageEntry>>>(() =>
    loadCachedImages(cacheStorageKey)
  );
  const [activeAiStyle, setActiveAiStyle] = useState<ImageStyle | null>(null);
  const [customQuote, setCustomQuote] = useState<string | null>(null);
  const [quoteSource, setQuoteSource] = useState<"ai" | "fallback" | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);

  const recapQuery = useQuery({
    queryKey: recapKey(planDate),
    queryFn: () => recapApi.get(planDate),
    staleTime: 30_000,
  });

  useEffect(() => {
    setCustomQuote(null);
    setQuoteSource(null);
    setActiveAiStyle(null);
    setImageCache(loadCachedImages(`fitia_recap_images_${planDate ?? "week"}`));
  }, [planDate]);

  const quoteMutation = useMutation({
    mutationFn: (selectedTone: QuoteTone) =>
      recapApi.regenerateQuote({ plan_date: planDate, tone: selectedTone }),
    onSuccess: (res) => {
      setCustomQuote(res.motivational_quote);
      setQuoteSource(res.quote_source);
      setFeedback(null);
    },
    onError: (err) => {
      const msg = isApiError(err) ? err.message : "No se pudo generar una nueva frase ahora.";
      setFeedback({ tone: "danger", text: msg });
    },
  });

  const imageMutation = useMutation({
    mutationFn: ({ style, prompt }: { style: ImageStyle; prompt?: string }) =>
      recapApi.generateImage({
        plan_date: planDate,
        style,
        custom_prompt: style === "custom" ? prompt : undefined,
      }),
    onSuccess: (res, variables) => {
      const entry: CachedImageEntry = {
        url: res.image_data_url,
        source: res.image_source,
        customPrompt: variables.prompt,
      };
      setImageCache((prev) => {
        const next = { ...prev, [res.style]: entry };
        saveCachedImages(cacheStorageKey, next);
        return next;
      });
      setActiveAiStyle(res.style);
      setFeedback(null);
    },
    onError: (err) => {
      const msg = isApiError(err) ? err.message : "No se pudo generar el fondo con IA ahora.";
      setFeedback({ tone: "danger", text: msg });
    },
  });

  if (recapQuery.isPending) {
    return (
      <Page>
        <PageSkeleton label="Preparando tu resumen compartible…" rows={5} />
      </Page>
    );
  }

  if (recapQuery.isError) {
    return (
      <Page>
        <ErrorState message={recapQuery.error.message} onRetry={() => recapQuery.refetch()} />
      </Page>
    );
  }

  const data = recapQuery.data;
  const activeQuote = customQuote ?? data.motivational_quote;
  const activeSource = quoteSource ?? data.quote_source;
  const { metrics } = data;

  const activeImageEntry = activeAiStyle ? imageCache[activeAiStyle] : undefined;
  const aiBackgroundUrl = activeImageEntry?.url ?? null;
  const imageSource = activeImageEntry?.source ?? null;

  const handleSelectStyleChip = (styleId: ImageStyle) => {
    setImageStyle(styleId);
    const cached = imageCache[styleId];
    if (cached) {
      setActiveAiStyle(styleId);
      if (styleId === "custom" && cached.customPrompt) {
        setCustomPrompt(cached.customPrompt);
      }
    }
  };

  const handleGenerateImage = () => {
    if (imageStyle === "custom" && !customPrompt.trim()) {
      setFeedback({
        tone: "danger",
        text: "Escribe una descripción para generar tu fondo personalizado.",
      });
      return;
    }
    imageMutation.mutate({ style: imageStyle, prompt: customPrompt.trim() });
  };

  const handleDownloadPng = async () => {
    if (!svgRef.current) return;
    setExporting(true);
    setFeedback(null);
    try {
      const blob = await svgElementToPngBlob(svgRef.current);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `fitia-recap-${metrics.plan_date ?? "semana"}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback({ tone: "success", text: "Imagen descargada en alta resolución (1080×1350)." });
    } catch {
      setFeedback({ tone: "danger", text: "No fue posible exportar la imagen en este navegador." });
    } finally {
      setExporting(false);
    }
  };

  const handleShare = async () => {
    setFeedback(null);
    const shareText = `Mi resumen en FITIA (${metrics.period_label}): ${metrics.total_minutes} min, ${metrics.total_exercises} ejercicios y ${metrics.total_sets} series.\n“${activeQuote}”`;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function" && svgRef.current) {
      try {
        const blob = await svgElementToPngBlob(svgRef.current);
        const file = new File([blob], `fitia-recap-${metrics.plan_date ?? "semana"}.png`, {
          type: "image/png",
        });
        const shareData: ShareData = { title: "Mi Workout Recap en FITIA", text: shareText };
        if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
          shareData.files = [file];
        }
        await navigator.share(shareData);
        return;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
      }
    }

    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareText);
      setFeedback({ tone: "success", text: "Resumen y frase copiados al portapapeles para compartir." });
    }
  };

  const selectedStyleHasCache = Boolean(imageCache[imageStyle]);

  return (
    <Page className="max-w-4xl">
      <div className="mb-3 flex items-center justify-between">
        <Link
          to={planDate ? `/plan/dia/${planDate}` : "/inicio"}
          className="inline-flex min-h-[44px] items-center text-sm font-bold text-muted hover:text-ink transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-focus rounded-sm"
        >
          ← Volver
        </Link>
        {planDate && (
          <button
            type="button"
            onClick={() => setSearchParams({})}
            className="text-sm font-bold text-primary-text hover:underline cursor-pointer"
          >
            Ver resumen semanal
          </button>
        )}
      </div>

      <header className="mb-4">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-ink">Tu Workout Recap</h1>
        <p className="mt-0.5 text-sm text-muted">
          Personaliza tu plantilla, estilo visual con IA y frase motivacional en un solo lugar.
        </p>
      </header>

      {feedback && (
        <div className="mb-4">
          <Banner tone={feedback.tone} title={feedback.text} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,360px)_1fr] lg:items-start">
        {/* Vista previa de la tarjeta compartible */}
        <div className="flex flex-col items-center gap-3">
          <RecapCardSvg
            ref={svgRef}
            metrics={metrics}
            quote={activeQuote}
            template={template}
            aiBackgroundUrl={aiBackgroundUrl}
            className="w-full max-w-[360px] rounded-[20px] shadow-raised border border-line"
          />

          <div className="flex w-full max-w-[360px] gap-3">
            <Button
              variant="primary"
              className="flex-1"
              onClick={handleDownloadPng}
              loading={exporting}
              loadingText="Exportando…"
            >
              Descargar PNG
            </Button>
            <Button variant="secondary" className="flex-1" onClick={handleShare}>
              Compartir
            </Button>
          </div>
        </div>

        {/* Panel unificado con pestañas para caber en pantalla sin scroll */}
        <Card className="p-4 sm:p-5">
          <div
            role="tablist"
            aria-label="Opciones de personalización"
            className="grid grid-cols-3 gap-1 rounded-[var(--radius-control)] bg-surface-2 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "templates"}
              onClick={() => setActiveTab("templates")}
              className={`rounded-lg py-2 px-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                activeTab === "templates"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-muted hover:text-ink"
              }`}
            >
              Plantillas
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "ai_style"}
              onClick={() => setActiveTab("ai_style")}
              className={`rounded-lg py-2 px-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                activeTab === "ai_style"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-muted hover:text-ink"
              }`}
            >
              Estilo IA
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "ai_quote"}
              onClick={() => setActiveTab("ai_quote")}
              className={`rounded-lg py-2 px-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                activeTab === "ai_quote"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-muted hover:text-ink"
              }`}
            >
              Frase IA
            </button>
          </div>

          {activeTab === "templates" && (
            <div className="mt-4" role="tabpanel" aria-label="Plantillas">
              <h2 className="text-base font-bold text-ink">Elige una plantilla base</h2>
              <p className="mt-0.5 text-xs text-muted">
                Paletas nítidas listas para compartir.
              </p>
              <div
                className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3"
                role="radiogroup"
                aria-label="Plantillas visuales"
              >
                {RECAP_TEMPLATES.map((tpl) => {
                  const selected = template === tpl.id && !aiBackgroundUrl;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setTemplate(tpl.id);
                        setActiveAiStyle(null);
                      }}
                      className={`flex items-center gap-3 rounded-[var(--radius-control)] border-2 p-3 text-left transition-all cursor-pointer ${
                        selected
                          ? "border-primary bg-primary/5 shadow-sm"
                          : "border-line bg-surface hover:border-primary/40"
                      }`}
                    >
                      <span
                        className="h-9 w-9 shrink-0 rounded-lg border border-black/10"
                        style={{ background: tpl.swatch }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-ink truncate">{tpl.name}</p>
                        <p className="text-xs text-muted truncate">{tpl.description}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === "ai_style" && (
            <div className="mt-4" role="tabpanel" aria-label="Estilo IA">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-ink">Estilo de imagen con IA</h2>
                {aiBackgroundUrl && (
                  <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-bold text-muted">
                    {imageSource === "ai" ? "🎨 Arte Gemini IA" : "⚡ Estilo visual"}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted">
                Los fondos generados se guardan temporalmente para que alternes entre ellos al instante.
              </p>

              <div className="mt-3 flex flex-wrap gap-2">
                {IMAGE_STYLE_OPTIONS.map((opt) => {
                  const isSelected = imageStyle === opt.id;
                  const isCached = Boolean(imageCache[opt.id]);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectStyleChip(opt.id)}
                      aria-pressed={isSelected}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold border transition-colors cursor-pointer ${
                        isSelected
                          ? "border-primary bg-primary text-on-primary"
                          : "border-line bg-surface text-muted hover:text-ink"
                      }`}
                    >
                      <span>{opt.label}</span>
                      {isCached && (
                        <span aria-label="Generado y guardado" title="Guardado en esta sesión">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {imageStyle === "custom" && (
                <div className="mt-3">
                  <label
                    htmlFor="custom-ai-prompt"
                    className="block text-xs font-bold text-ink mb-1"
                  >
                    Describe tu fondo personalizado
                  </label>
                  <textarea
                    id="custom-ai-prompt"
                    rows={2}
                    maxLength={300}
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    placeholder="Ej: Montañas al amanecer con energía atlética y tonos dorados"
                    className="w-full rounded-[var(--radius-control)] border-2 border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-primary focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-muted">
                    Se aplican automáticamente directrices fitness y contraste para que tus métricas sean legibles.
                  </p>
                </div>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  className="w-full sm:w-auto"
                  onClick={handleGenerateImage}
                  loading={imageMutation.isPending}
                  loadingText="Creando arte…"
                >
                  {selectedStyleHasCache ? "Regenerar fondo con IA" : "Generar fondo con IA"}
                </Button>
                {aiBackgroundUrl && (
                  <Button variant="ghost" onClick={() => setActiveAiStyle(null)}>
                    Quitar fondo IA
                  </Button>
                )}
              </div>
            </div>
          )}

          {activeTab === "ai_quote" && (
            <div className="mt-4" role="tabpanel" aria-label="Frase IA">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-ink">Frase motivacional con IA</h2>
                <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-bold text-muted">
                  {activeSource === "ai" ? "✨ Gemini IA" : "⚡ Inspiración FITIA"}
                </span>
              </div>

              <p className="mt-3 rounded-lg border border-line bg-surface-2 p-3 text-sm italic text-ink">
                “{activeQuote}”
              </p>

              <div className="mt-4">
                <p className="text-xs font-bold uppercase tracking-wider text-muted mb-2">
                  Tono de la frase
                </p>
                <div className="flex flex-wrap gap-2">
                  {TONE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTone(opt.id)}
                      aria-pressed={tone === opt.id}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-bold border transition-colors cursor-pointer ${
                        tone === opt.id
                          ? "border-primary bg-primary text-on-primary"
                          : "border-line bg-surface text-muted hover:text-ink"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <Button
                variant="secondary"
                className="mt-4 w-full sm:w-auto"
                onClick={() => quoteMutation.mutate(tone)}
                loading={quoteMutation.isPending}
                loadingText="Generando frase…"
              >
                Nueva frase con IA
              </Button>
            </div>
          )}
        </Card>
      </div>
    </Page>
  );
}
