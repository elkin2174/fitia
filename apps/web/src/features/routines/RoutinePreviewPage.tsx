import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Page } from "../../app/AppLayout";
import { isApiError } from "../../shared/api/client";
import type {
  ExtractedExercise,
  ExtractedRoutineResponse,
  FitnessLevel,
} from "../../shared/api/types";
import { Button, ButtonLink } from "../../shared/ui/Button";
import { ErrorState } from "../../shared/ui/Feedback";
import { TextField } from "../../shared/ui/TextField";
import { routinesApi } from "./api";
import { VideoImportModal } from "./VideoImportModal";

export function RoutinePreviewPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const initialRoutine = (location.state as { routine?: ExtractedRoutineResponse } | null)?.routine;

  const [routine] = useState<ExtractedRoutineResponse | null>(initialRoutine ?? null);
  const [title, setTitle] = useState(initialRoutine?.title ?? "");
  const [exercises, setExercises] = useState<ExtractedExercise[]>(initialRoutine?.exercises ?? []);
  const [selectedLevel, setSelectedLevel] = useState<FitnessLevel>("intermediate");
  const [adjusting, setAdjusting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Si se accede sin rutina previa
  if (!routine || exercises.length === 0) {
    return (
      <Page>
        <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-2 text-muted">
            <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold text-ink">No hay ninguna rutina en previsualización</h1>
            <p className="mt-1 text-sm text-muted">
              Pega el enlace de un video en YouTube, Instagram o Facebook para extraerla con IA.
            </p>
          </div>
          <Button variant="primary" onClick={() => setImportModalOpen(true)}>
            Importar video ahora
          </Button>
          <VideoImportModal
            isOpen={importModalOpen}
            onClose={() => setImportModalOpen(false)}
          />
        </div>
      </Page>
    );
  }

  // Asistente IA de Tiempos y Volumen por Nivel
  const handleAdjustLevel = async () => {
    setAdjusting(true);
    setError(null);
    setSuccessNotice(null);
    try {
      const adjusted = await routinesApi.adjustParameters({
        fitness_level: selectedLevel,
        exercises,
      });
      setExercises(adjusted);
      const levelNames: Record<FitnessLevel, string> = {
        beginner: "Principiante",
        intermediate: "Intermedio",
        advanced: "Avanzado",
      };
      setSuccessNotice(`Parámetros y tiempos adaptados automáticamente para nivel ${levelNames[selectedLevel]}.`);
    } catch (err) {
      if (isApiError(err)) {
        setError(err.message);
      } else {
        setError("No fue posible ajustar los parámetros con IA.");
      }
    } finally {
      setAdjusting(false);
    }
  };

  // Reordenar y eliminar
  const moveExercise = (index: number, direction: "up" | "down") => {
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= exercises.length) return;
    const next = [...exercises];
    const currentItem = next[index];
    const targetItem = next[target];
    if (!currentItem || !targetItem) return;
    next[index] = targetItem;
    next[target] = currentItem;
    setExercises(next);
  };

  const removeExercise = (index: number) => {
    if (exercises.length <= 1) {
      setError("La rutina debe tener al menos un ejercicio.");
      return;
    }
    setExercises(exercises.filter((_, i) => i !== index));
  };

  const updateExerciseField = (index: number, field: keyof ExtractedExercise, value: any) => {
    setExercises(
      exercises.map((ex, i) => (i === index ? { ...ex, [field]: value } : ex))
    );
  };

  // Guardado Final
  const handleSave = async () => {
    if (!title.trim()) {
      setError("El nombre de la rutina es obligatorio.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await routinesApi.saveRoutine({
        title: title.trim(),
        exercises,
      });
      navigate(res.redirect_url, { replace: true });
    } catch (err) {
      if (isApiError(err)) {
        setError(err.message);
      } else {
        setError("Error al guardar la rutina en la base de datos.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page>
      <div className="flex flex-col gap-6">
        {/* Cabecera y Navegación de regreso */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div className="flex items-center gap-3">
            <ButtonLink to="/inicio" variant="ghost" className="px-2" aria-label="Volver al inicio">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
            </ButtonLink>
            <div>
              <h1 className="text-2xl font-bold text-ink">Previsualización de Rutina</h1>
              <p className="text-xs text-muted">
                Revisa y edita los ejercicios detectados antes de guardar en tu plan
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-xs font-semibold text-muted">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <circle cx="12" cy="12" r="10" strokeWidth="2" />
              <polyline points="12 6 12 12 16 14" strokeWidth="2" strokeLinecap="round" />
            </svg>
            ~{routine.estimated_minutes} min estimados
          </span>
        </div>

        {error && <ErrorState message={error} onRetry={() => setError(null)} />}

        {successNotice && (
          <div className="rounded-lg border border-rest/30 bg-rest-soft p-3 text-sm text-rest font-semibold">
            {successNotice}
          </div>
        )}

        {/* Campo de Nombre de Rutina */}
        <div className="rounded-[var(--radius-card)] border-2 border-line bg-surface p-4 shadow-xs">
          <TextField
            label="Nombre de la rutina"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            hint={routine.description || "Asigna un nombre descriptivo a tu rutina"}
            maxLength={60}
          />
        </div>

        {/* Asistente IA de Tiempos y Volumen por Nivel */}
        <div className="rounded-[var(--radius-card)] border-2 border-line bg-surface p-4 shadow-xs flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            </div>
            <div>
              <h2 className="text-sm font-bold text-ink">Asistente IA de Tiempos y Volumen</h2>
              <p className="text-xs text-muted">
                Ajusta series, repeticiones y descansos de forma óptima para tu nivel
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="inline-flex rounded-lg border border-line bg-surface-2 p-1" role="radiogroup" aria-label="Nivel de entrenamiento">
              {(["beginner", "intermediate", "advanced"] as const).map((lvl) => {
                const labels: Record<FitnessLevel, string> = {
                  beginner: "Principiante",
                  intermediate: "Intermedio",
                  advanced: "Avanzado",
                };
                const active = selectedLevel === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setSelectedLevel(lvl)}
                    className={`rounded-md px-3 py-1.5 text-xs font-bold transition-all ${
                      active ? "bg-primary text-on-primary shadow-xs" : "text-muted hover:text-ink"
                    }`}
                  >
                    {labels[lvl]}
                  </button>
                );
              })}
            </div>

            <Button
              variant="secondary"
              onClick={handleAdjustLevel}
              loading={adjusting}
              loadingText="Ajustando con IA..."
              className="text-xs"
            >
              <svg className="h-4 w-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" />
              </svg>
              <span>Ajustar tiempos con IA</span>
            </Button>
          </div>
        </div>

        {/* Lista de Ejercicios */}
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-ink">
              Ejercicios ({exercises.length})
            </h2>
            <span className="text-xs text-muted">
              {exercises.filter((e) => !e.is_custom).length} del catálogo oficial · {exercises.filter((e) => e.is_custom).length} personalizados
            </span>
          </div>

          <div className="flex flex-col gap-3">
            {exercises.map((ex, idx) => (
              <div
                key={`${ex.name}-${idx}`}
                className="flex flex-col gap-3 rounded-[var(--radius-card)] border-2 border-line bg-surface p-4 transition-all hover:border-line/80"
              >
                {/* Fila superior: Posición, Nombre, Badges y Acciones */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xs font-extrabold text-muted">
                      {idx + 1}
                    </span>
                    {ex.image_url ? (
                      <img
                        src={ex.image_url}
                        alt={ex.name}
                        className="h-12 w-12 shrink-0 rounded-lg border border-line object-cover bg-surface-2"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-muted">
                        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16m-7 6h7" />
                        </svg>
                      </div>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold text-ink">{ex.name}</h3>
                        {!ex.is_custom ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rest-soft px-2.5 py-0.5 text-xs font-semibold text-rest">
                            <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                            </svg>
                            Verificado
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2.5 py-0.5 text-xs font-semibold text-warn">
                            Personalizado
                          </span>
                        )}
                      </div>
                      {ex.original_name && ex.original_name !== ex.name && (
                        <p className="text-xs text-muted">En video: {ex.original_name}</p>
                      )}
                      {ex.target && (
                        <p className="text-xs text-muted capitalize">
                          {ex.target} {ex.equipment ? `· ${ex.equipment}` : ""}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Acciones: mover y eliminar */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveExercise(idx, "up")}
                      disabled={idx === 0}
                      className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
                      aria-label="Subir ejercicio"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => moveExercise(idx, "down")}
                      disabled={idx === exercises.length - 1}
                      className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
                      aria-label="Bajar ejercicio"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeExercise(idx)}
                      className="rounded-md p-1.5 text-danger hover:bg-danger-soft disabled:opacity-30"
                      aria-label="Eliminar ejercicio"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                </div>

                {/* Parámetros editables: Series, Reps/Trabajo, Descanso */}
                <div className="grid grid-cols-3 gap-2 border-t border-line/60 pt-3">
                  <div>
                    <label className="block text-xs font-semibold text-muted mb-1">Series</label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={ex.sets}
                      onChange={(e) => updateExerciseField(idx, "sets", Number(e.target.value) || 1)}
                      className="w-full rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-center text-sm font-bold text-ink focus:outline-none focus:border-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-muted mb-1">
                      {ex.work_seconds ? "Tiempo (s)" : "Reps"}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      value={ex.work_seconds ?? ex.reps ?? 10}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 1;
                        if (ex.work_seconds) {
                          updateExerciseField(idx, "work_seconds", val);
                        } else {
                          updateExerciseField(idx, "reps", val);
                        }
                      }}
                      className="w-full rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-center text-sm font-bold text-ink focus:outline-none focus:border-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-muted mb-1">Descanso (s)</label>
                    <input
                      type="number"
                      min={10}
                      max={300}
                      step={5}
                      value={ex.rest_seconds}
                      onChange={(e) => updateExerciseField(idx, "rest_seconds", Number(e.target.value) || 60)}
                      className="w-full rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-center text-sm font-bold text-ink focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>

                {/* Pasos / Técnica breve */}
                {ex.steps && ex.steps.length > 0 && (
                  <p className="text-xs text-muted/90 italic border-t border-line/40 pt-2">
                    💡 {ex.steps[0]}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Botón de Confirmación y Guardado */}
        <div className="sticky bottom-20 z-20 rounded-[var(--radius-card)] border-2 border-line bg-surface p-4 shadow-raised">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-ink">¿Listo para entrenar?</p>
              <p className="text-xs text-muted">
                Se guardará en tu plan semanal para que puedas realizarla con voz y descansos guiados.
              </p>
            </div>
            <Button
              variant="primary"
              onClick={handleSave}
              loading={saving}
              loadingText="Guardando en tu plan..."
              className="min-w-44"
            >
              Guardar en mi plan
            </Button>
          </div>
        </div>
      </div>
    </Page>
  );
}
