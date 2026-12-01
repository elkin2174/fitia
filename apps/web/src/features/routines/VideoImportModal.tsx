import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { isApiError } from "../../shared/api/client";
import { Button } from "../../shared/ui/Button";
import { TextField } from "../../shared/ui/TextField";
import { routinesApi } from "./api";

interface VideoImportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PROGRESS_STEPS = [
  { label: "Validando y descargando video...", delayMs: 0 },
  { label: "Analizando movimientos y audio con Gemini Multimodal...", delayMs: 3500 },
  { label: "Cruzando ejercicios con el catálogo oficial de FITIA...", delayMs: 8000 },
];

export function VideoImportModal({ isOpen, onClose }: VideoImportModalProps) {
  const navigate = useNavigate();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading) {
      setStepIndex(0);
      return;
    }

    const timer1 = setTimeout(() => setStepIndex(1), 3500);
    const timer2 = setTimeout(() => setStepIndex(2), 8000);

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
    };
  }, [loading]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = url.trim();
    if (!cleanUrl) {
      setError("Por favor ingresa un enlace de video");
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const routine = await routinesApi.extractFromVideo(cleanUrl);
      onClose();
      // Navegamos a la previsualización pasando la rutina en el state
      navigate("/rutinas/previsualizacion", { state: { routine } });
    } catch (err) {
      if (isApiError(err)) {
        setError(err.message);
      } else {
        setError("Ocurrió un error inesperado al analizar el video. Intenta de nuevo.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-video-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg rounded-[var(--radius-card)] border-2 border-line bg-surface p-6 shadow-raised">
        <div className="flex items-center justify-between border-b border-line pb-4">
          <div className="flex items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
                />
              </svg>
            </div>
            <div>
              <h2 id="import-video-title" className="text-lg font-bold text-ink">
                Importar rutina desde video
              </h2>
              <p className="text-xs text-muted">YouTube, Instagram Reels o Facebook</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-lg p-1 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-50"
            aria-label="Cerrar modal"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <TextField
            label="Enlace del video"
            placeholder="https://www.youtube.com/watch?v=... o https://instagram.com/reel/..."
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={loading}
            hint="Soporta videos públicos de hasta 10 minutos."
            error={error || undefined}
            autoFocus
          />

          {loading && (
            <div className="rounded-lg border border-line bg-surface-2 p-4 text-center animate-pulse">
              <div className="mb-2 flex items-center justify-center gap-2 text-primary font-bold">
                <svg className="h-5 w-5 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
                <span>Procesando video con IA...</span>
              </div>
              <p className="text-xs font-semibold text-muted">
                {PROGRESS_STEPS[stepIndex]?.label}
              </p>
            </div>
          )}

          <div className="mt-2 flex justify-end gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={loading}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={loading}
              loadingText="Analizando..."
              disabled={!url.trim()}
            >
              Analizar Rutina
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
