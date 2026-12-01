import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Page } from "../../app/AppLayout";
import type { ChallengeAttemptRequest } from "../../shared/api/types";
import { todayInBogota } from "../../shared/lib/dates";
import { Banner } from "../../shared/ui/Banner";
import { Button, buttonClass } from "../../shared/ui/Button";
import { Card, ErrorState, PageSkeleton } from "../../shared/ui/Feedback";
import { useWakeLock } from "../voice/guided/useWakeLock";
import { profileKey } from "../profile/api";
import { PULL_UPS_CODE, challengeKey, challengesApi, challengesKey } from "./api";
import { CameraError, openCamera, stopCamera } from "./camera";
import { formatReps, RecentAttempts } from "./ChallengeParts";
import { drawOverlay } from "./pose/drawOverlay";
import { loadPoseDetector, type PoseDetector } from "./pose/poseDetector";
import { createPullUpState, stepPullUp, type PoseLandmark, type PullUpState } from "./pose/pullUpCounter";
import { extensionFor, startCanvasRecording, type CanvasRecording } from "./recorder";
import { COUNTDOWN_SECONDS } from "./timing";
import { cancelCues, speakCue } from "./voiceCue";

type Phase = "intro" | "starting" | "ready" | "countdown" | "running" | "finished" | "error";

const MODEL_ERROR = "No pudimos cargar el modelo de visión artificial. Revisa tu conexión e inténtalo de nuevo.";
const DEFAULT_SIZE = { width: 640, height: 480 };

/**
 * HU 17: reto de dominadas en 60 s con la cámara en vivo.
 * La visión artificial (MediaPipe PoseLandmarker) corre en el navegador: el video nunca sale del
 * dispositivo; al servidor solo llega el número de repeticiones.
 */
export function PullUpChallengePage() {
  const queryClient = useQueryClient();
  const challenge = useQuery({
    queryKey: challengeKey(PULL_UPS_CODE),
    queryFn: () => challengesApi.get(PULL_UPS_CODE),
  });
  const save = useMutation({
    mutationFn: (payload: ChallengeAttemptRequest) => challengesApi.createAttempt(PULL_UPS_CODE, payload),
    onSuccess: () => {
      // El intento cambia el récord, la tabla del reto y (si hubo récord) los puntos del ranking general.
      void queryClient.invalidateQueries({ queryKey: challengesKey });
      void queryClient.invalidateQueries({ queryKey: ["ranking"] });
      void queryClient.invalidateQueries({ queryKey: profileKey });
    },
  });

  const [phase, setPhaseState] = useState<Phase>("intro");
  const [error, setError] = useState<string | null>(null);
  const [loopActive, setLoopActive] = useState(false);
  const [reps, setReps] = useState(0);
  const [tracking, setTracking] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [recording, setRecording] = useState<{ url: string; extension: string } | null>(null);
  const [finalDuration, setFinalDuration] = useState<number | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef<Phase>("intro");
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<PoseDetector | null>(null);
  const counterRef = useRef<PullUpState>(createPullUpState());
  const previewRef = useRef<PullUpState>(createPullUpState());
  const countdownStartRef = useRef(0);
  const runStartRef = useRef(0);
  const lastCueRef = useRef<string | null>(null);
  const recorderRef = useRef<CanvasRecording | null>(null);
  const payloadRef = useRef<ChallengeAttemptRequest | null>(null);
  const recordingUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  const durationSeconds = challenge.data?.duration_seconds ?? 60;
  const durationRef = useRef(durationSeconds);
  durationRef.current = durationSeconds;

  useWakeLock(phase === "ready" || phase === "countdown" || phase === "running");

  function setPhase(next: Phase) {
    phaseRef.current = next;
    setPhaseState(next);
  }

  function cue(text: string) {
    if (lastCueRef.current === text) return;
    lastCueRef.current = text;
    speakCue(text);
  }

  function clearRecording() {
    if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current);
    recordingUrlRef.current = null;
    setRecording(null);
  }

  async function activate() {
    setError(null);
    setPhase("starting");
    const [camera, detector] = await Promise.allSettled([
      openCamera(),
      detectorRef.current ? Promise.resolve(detectorRef.current) : loadPoseDetector(),
    ]);
    if (!mountedRef.current) {
      if (camera.status === "fulfilled") stopCamera(camera.value);
      if (detector.status === "fulfilled") detector.value.close();
      return;
    }
    if (detector.status === "fulfilled") detectorRef.current = detector.value;
    if (camera.status === "rejected" || detector.status === "rejected") {
      if (camera.status === "fulfilled") stopCamera(camera.value);
      const reason = camera.status === "rejected" ? camera.reason : null;
      setError(reason instanceof CameraError ? reason.message : reason ? new CameraError("unknown").message : MODEL_ERROR);
      setPhase("error");
      return;
    }
    streamRef.current = camera.value;
    const video = videoRef.current;
    if (video) {
      video.srcObject = camera.value;
      try {
        await video.play();
      } catch {
        // Algunos navegadores ya reproducen por autoplay (muted + playsInline).
      }
    }
    previewRef.current = createPullUpState();
    setPhase("ready");
    setLoopActive(true);
  }

  function startCountdown() {
    clearRecording();
    save.reset();
    payloadRef.current = null;
    counterRef.current = createPullUpState();
    lastCueRef.current = null;
    setReps(0);
    setFinalDuration(null);
    setSecondsLeft(durationRef.current);
    countdownStartRef.current = performance.now();
    if (canvasRef.current) recorderRef.current = startCanvasRecording(canvasRef.current);
    setPhase("countdown");
  }

  function beginRun(now: number) {
    runStartRef.current = now;
    counterRef.current = { ...createPullUpState(), angle: previewRef.current.angle, stage: previewRef.current.stage === "up" ? "waiting" : previewRef.current.stage };
    setCountdown(null);
    cue("¡Ya!");
    setPhase("running");
  }

  function finish(elapsedMs: number) {
    if (phaseRef.current !== "running") return;
    setPhase("finished");
    const total = counterRef.current.reps;
    const duration = Math.min(durationRef.current, Math.max(1, Math.round(elapsedMs / 1000)));
    setReps(total);
    setFinalDuration(duration);
    setSecondsLeft(null);
    lastCueRef.current = null;
    cue(`¡Tiempo! ${formatReps(total)}`);

    const payload = { reps: total, duration_seconds: duration };
    payloadRef.current = payload;
    save.mutate(payload);

    const recorder = recorderRef.current;
    recorderRef.current = null;
    void recorder?.stop().then((blob) => {
      if (!blob || !mountedRef.current) return;
      const url = URL.createObjectURL(blob);
      recordingUrlRef.current = url;
      setRecording({ url, extension: extensionFor(blob.type) });
    });
  }

  // Los manejadores cambian en cada render; el bucle de video siempre usa la versión vigente.
  const handlersRef = useRef({ beginRun, finish, cue });
  handlersRef.current = { beginRun, finish, cue };

  // Bucle de visión: un frame de la cámara → landmarks → conteo → dibujo.
  useEffect(() => {
    if (!loopActive) return;
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const video = videoRef.current;
      const detector = detectorRef.current;
      if (!video || !detector) return;

      const now = performance.now();
      let landmarks: PoseLandmark[] | null = null;
      try {
        landmarks = detector.detect(video, now);
      } catch {
        landmarks = null;
      }
      previewRef.current = stepPullUp(previewRef.current, landmarks);

      let banner: string | null = null;
      let left: number | null = null;
      const handlers = handlersRef.current;

      if (phaseRef.current === "countdown") {
        const remaining = COUNTDOWN_SECONDS - Math.floor((now - countdownStartRef.current) / 1000);
        if (remaining <= 0) {
          handlers.beginRun(now);
        } else {
          banner = String(remaining);
          setCountdown(remaining);
          handlers.cue(String(remaining));
        }
      }

      if (phaseRef.current === "running") {
        counterRef.current = stepPullUp(counterRef.current, landmarks);
        const elapsed = now - runStartRef.current;
        const durationMs = durationRef.current * 1000;
        left = Math.max(0, Math.ceil((durationMs - elapsed) / 1000));
        if (elapsed < 800) banner = "¡YA!";
        setReps(counterRef.current.reps);
        setSecondsLeft(left);
        if (elapsed >= durationMs) handlers.finish(elapsed);
      }

      const running = phaseRef.current === "running";
      const shown: PullUpState = running
        ? counterRef.current
        : { ...previewRef.current, reps: phaseRef.current === "finished" ? counterRef.current.reps : 0 };
      setTracking(shown.tracking);

      const canvas = canvasRef.current;
      if (!canvas) return;
      const width = video.videoWidth || DEFAULT_SIZE.width;
      const height = video.videoHeight || DEFAULT_SIZE.height;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const ctx = canvas.getContext("2d");
      if (ctx) drawOverlay(ctx, video, { state: shown, landmarks, secondsLeft: running ? left : null, banner });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [loopActive]);

  // Al salir de la pantalla: apagar cámara, modelo, grabación y voz.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera(streamRef.current);
      streamRef.current = null;
      detectorRef.current?.close();
      detectorRef.current = null;
      void recorderRef.current?.stop();
      recorderRef.current = null;
      if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current);
      cancelCues();
    };
  }, []);

  const best = challenge.data?.best_reps ?? null;
  const cameraOn = phase === "ready" || phase === "countdown" || phase === "running" || phase === "finished";

  return (
    <Page wide>
      <Link to="/retos" className="font-bold text-primary-text underline">
        ← Retos
      </Link>
      <h1 className="mt-3 text-3xl font-extrabold">{challenge.data?.title ?? "Dominadas en 60 segundos"}</h1>
      <p className="mt-2 text-muted">
        Haz todas las dominadas que puedas en {durationSeconds} segundos. La cámara cuenta tus repeticiones con visión artificial.
      </p>
      {challenge.isSuccess && (
        <p className="mt-2 font-bold">
          {best !== null ? `Tu récord: ${formatReps(best)}` : "Aún no tienes récord. ¡Este es tu primer intento!"}
        </p>
      )}

      {/* El video solo alimenta al modelo y al canvas; lo que se ve es el canvas (en espejo, con el esqueleto). */}
      <video ref={videoRef} muted playsInline aria-hidden="true" className="pointer-events-none absolute size-px opacity-0" />

      {(phase === "intro" || phase === "starting") && (
        <Card className="mt-6" aria-labelledby="pullup-howto">
          <h2 id="pullup-howto" className="font-display text-xl font-bold">
            Antes de empezar
          </h2>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            <li>Apoya el celular o el portátil frente a la barra, a unos 2 a 3 metros.</li>
            <li>Que se vean tu cabeza, tus brazos y tus manos en la barra.</li>
            <li>Cada repetición cuenta al subir la barbilla hasta la barra desde los brazos extendidos.</li>
            <li>Busca buena luz y un fondo despejado.</li>
          </ul>
          <p className="mt-3 text-sm text-muted">
            Privacidad: el video se procesa en tu dispositivo y no se envía a ningún servidor. Solo guardamos el número de repeticiones.
          </p>
          <Button className="mt-4" fullWidth onClick={activate} loading={phase === "starting"} loadingText="Preparando cámara y modelo…">
            Activar cámara
          </Button>
        </Card>
      )}

      {phase === "error" && error && (
        <Banner
          className="mt-6"
          tone="danger"
          title="No pudimos iniciar el reto"
          live="assertive"
          actions={
            <Button variant="secondary" onClick={activate}>
              Intentar de nuevo
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      <div className={cameraOn ? "mt-6" : "hidden"}>
        <div className="relative overflow-hidden rounded-[var(--radius-card)] bg-black">
          <canvas
            ref={canvasRef}
            width={DEFAULT_SIZE.width}
            height={DEFAULT_SIZE.height}
            className="block h-auto w-full"
            role="img"
            aria-label="Vista de la cámara con el esqueleto de tus brazos y el contador de repeticiones"
          />
        </div>

        <div className="mt-3 flex items-center justify-between gap-3">
          <p aria-live="polite" className="font-display text-2xl font-extrabold">
            {phase === "countdown" && countdown !== null ? `Empieza en ${countdown}…` : `${formatReps(reps)}`}
          </p>
          {phase === "running" && secondsLeft !== null && (
            <p className="font-display text-2xl font-extrabold" aria-label={`Quedan ${secondsLeft} segundos`}>
              {secondsLeft}s
            </p>
          )}
        </div>

        {(phase === "ready" || phase === "countdown" || phase === "running") && (
          <p className={tracking ? "mt-1 font-bold text-success" : "mt-1 font-bold text-warn"} role="status">
            {tracking ? "Te vemos bien: brazos detectados." : "No detectamos tus brazos: aléjate un poco y que se vean tus manos."}
          </p>
        )}

        {phase === "ready" && (
          <Button className="mt-4" fullWidth onClick={startCountdown}>
            Empezar reto ({durationSeconds} s)
          </Button>
        )}
        {phase === "running" && (
          <Button className="mt-4" variant="secondary" fullWidth onClick={() => finish(performance.now() - runStartRef.current)}>
            Terminar ahora
          </Button>
        )}

        {phase === "finished" && (
          <Card className="mt-4" aria-labelledby="pullup-result">
            <h2 id="pullup-result" className="font-display text-xl font-bold">
              Resultado
            </h2>
            <p className="mt-2 font-display text-5xl font-extrabold">{reps}</p>
            <p className="text-muted">
              {reps === 1 ? "dominada" : "dominadas"} en {finalDuration ?? durationSeconds} segundos
            </p>

            {save.isPending && <p className="mt-3" role="status">Guardando tu resultado…</p>}
            {save.isSuccess && save.data.points_awarded > 0 && (
              <p className="mt-3 font-display text-2xl font-extrabold text-primary-text" role="status">
                +{save.data.points_awarded} pts · Nivel {save.data.level}
              </p>
            )}
            {save.isSuccess &&
              (save.data.is_new_record ? (
                <Banner className="mt-3" tone="success" title="¡Nuevo récord personal!">
                  {save.data.previous_best_reps !== null
                    ? `Superaste tu marca anterior de ${formatReps(save.data.previous_best_reps)}.`
                    : "Es tu primera marca en este reto."}
                </Banner>
              ) : (
                <p className="mt-3" role="status">
                  Resultado guardado. Tu récord sigue en {formatReps(save.data.best_reps)}. Supera tu récord para sumar puntos.
                </p>
              ))}
            {save.isError && (
              <Banner
                className="mt-3"
                tone="danger"
                title="No pudimos guardar tu resultado"
                live="assertive"
                actions={
                  payloadRef.current && (
                    <Button variant="secondary" onClick={() => payloadRef.current && save.mutate(payloadRef.current)}>
                      Reintentar guardar
                    </Button>
                  )
                }
              >
                {save.error.message}
              </Banner>
            )}

            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <Button onClick={startCountdown} fullWidth>
                Intentar de nuevo
              </Button>
              {recording && (
                <a
                  href={recording.url}
                  download={`fitia-reto-dominadas-${todayInBogota()}.${recording.extension}`}
                  className={buttonClass("secondary", true)}
                >
                  Descargar video
                </a>
              )}
            </div>
            <Link to="/ranking?tab=dominadas" className="mt-3 inline-block font-bold text-primary-text underline">
              Ver ranking del reto
            </Link>
          </Card>
        )}
      </div>

      <div className="mt-8">
        {challenge.isPending && <PageSkeleton label="Cargando tus intentos…" rows={2} />}
        {challenge.isError && <ErrorState message={challenge.error.message} onRetry={() => challenge.refetch()} />}
        {challenge.isSuccess && <RecentAttempts attempts={challenge.data.recent_attempts} />}
      </div>
    </Page>
  );
}
