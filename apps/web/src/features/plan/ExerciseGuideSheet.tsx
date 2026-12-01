import { useEffect } from "react";
import type { PlanExercise } from "../../shared/api/types";
import { Banner } from "../../shared/ui/Banner";
import { BottomSheet } from "../../shared/ui/BottomSheet";
import { ButtonLink } from "../../shared/ui/Button";
import { matchPostureProfile } from "../posture/profiles";
import { ListenButton } from "../voice/ListenButton";
import { PlaybackControls } from "../voice/PlaybackControls";
import { useExerciseAudio } from "../voice/useExerciseAudio";

export interface ExerciseGuideSheetProps {
  exercise: PlanExercise | null;
  onClose: () => void;
}

export function ExerciseGuideSheet({ exercise, onClose }: ExerciseGuideSheetProps) {
  const {
    isLoading,
    isPlaying,
    isPaused,
    isUnavailable,
    hasAudio,
    isFallback,
    rate,
    error,
    play,
    pause,
    resume,
    restart,
    stop,
    setRate,
  } = useExerciseAudio(exercise);

  // AC-3-4: si se cierra la explicación o se cambia de ejercicio, el audio se detiene
  useEffect(() => {
    return () => {
      stop();
    };
  }, [exercise?.id, stop]);

  const handleClose = () => {
    stop();
    onClose();
  };

  if (!exercise) return null;

  const mediaSource = exercise.gif_url || exercise.image_url;
  // HU 18: corrección postural con la cámara para los ejercicios soportados.
  const postureProfile = matchPostureProfile(exercise.name);

  return (
    <BottomSheet
      open={Boolean(exercise)}
      title={exercise.name}
      onClose={handleClose}
      closeLabel="Cerrar explicación"
    >
      <div className="flex flex-col gap-5">
        {/* Visualización multimedia de ejecución (imagen o GIF animado) */}
        {mediaSource && (
          <div className="flex flex-col items-center justify-center rounded-[var(--radius-card)] bg-surface-2 p-3 border border-line">
            <img
              src={mediaSource}
              alt={`Técnica de ejecución para ${exercise.name}`}
              className="w-44 h-44 object-contain rounded-lg"
              loading="lazy"
            />
            {exercise.attribution && (
              <p className="text-[11px] text-muted mt-2 text-center" aria-label="Atribución de derechos multimedia">
                {exercise.attribution}
              </p>
            )}
          </div>
        )}

        {/* Ficha técnica del ejercicio: músculos y equipamiento */}
        {(exercise.target || exercise.equipment || (exercise.secondary_muscles && exercise.secondary_muscles.length > 0)) && (
          <div className="flex flex-wrap gap-2 text-xs" aria-label="Detalles musculares y equipamiento">
            {exercise.target && (
              <span className="inline-flex items-center px-2.5 py-1 rounded-full font-medium bg-primary/10 text-primary border border-primary/20">
                Objetivo: <strong className="ml-1 capitalize">{exercise.target}</strong>
              </span>
            )}
            {exercise.equipment && (
              <span className="inline-flex items-center px-2.5 py-1 rounded-full font-medium bg-surface-2 text-ink border border-line">
                Equipamiento: <span className="ml-1 capitalize">{exercise.equipment}</span>
              </span>
            )}
            {exercise.secondary_muscles && exercise.secondary_muscles.length > 0 && (
              <span className="inline-flex items-center px-2.5 py-1 rounded-full font-medium bg-surface-2 text-muted border border-line">
                Secundarios: <span className="ml-1 capitalize">{exercise.secondary_muscles.join(", ")}</span>
              </span>
            )}
          </div>
        )}

        {/* Controles de audio de la explicación (HU 3, HU 4, HU 5, HU 6) */}
        <div className="flex flex-col gap-3 border-b border-line pb-4" aria-label="Audio de la explicación">
          <div className="flex items-center justify-between gap-3">
            <ListenButton
              onListen={play}
              isLoading={isLoading}
              isPlaying={isPlaying}
              isUnavailable={isUnavailable}
            />
          </div>

          <PlaybackControls
            hasAudio={hasAudio}
            isPlaying={isPlaying}
            isPaused={isPaused}
            isLoading={isLoading}
            isFallback={isFallback}
            rate={rate}
            error={error}
            onPlay={play}
            onPause={pause}
            onResume={resume}
            onRestart={restart}
            onRateChange={setRate}
            onRetry={play}
          />
        </div>

        {postureProfile && (
          <div className="flex flex-col gap-1 border-b border-line pb-4">
            <ButtonLink
              to={`/postura/${postureProfile.id}?nombre=${encodeURIComponent(exercise.name)}`}
              variant="secondary"
              fullWidth
              onClick={() => stop()}
            >
              Corregir mi postura con la cámara
            </ButtonLink>
            <p className="text-center text-xs text-muted">La IA revisa tu técnica en vivo y te corrige por voz.</p>
          </div>
        )}

        <div>
          <h3 className="sr-only">Instrucciones paso a paso</h3>
          <ol className="flex flex-col gap-3 list-decimal list-inside text-base">
            {exercise.guide.steps.map((step, idx) => (
              <li key={idx} className="leading-relaxed pl-1">
                <span className="font-medium text-ink">{step}</span>
              </li>
            ))}
          </ol>
        </div>

        <Banner tone="info" title="Aviso orientativo">
          {exercise.guide.disclaimer}
        </Banner>
      </div>
    </BottomSheet>
  );
}
