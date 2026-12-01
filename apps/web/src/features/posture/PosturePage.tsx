import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Page } from "../../app/AppLayout";
import { Banner } from "../../shared/ui/Banner";
import { Button, ButtonLink } from "../../shared/ui/Button";
import { Card } from "../../shared/ui/Feedback";
import { Switch } from "../../shared/ui/Switch";
import { CameraError, openCamera, stopCamera } from "../challenges/camera";
import type { PoseLandmark } from "../challenges/pose/pullUpCounter";
import { loadPoseDetector, type PoseDetector } from "../challenges/pose/poseDetector";
import { cancelCues, speakCue } from "../challenges/voiceCue";
import { useWakeLock } from "../voice/guided/useWakeLock";
import { drawPostureOverlay } from "./drawPostureOverlay";
import {
  coachMessage,
  createCoachState,
  stepCoach,
  summarizeCoach,
  techniqueScore,
  type CoachState,
  type CoachSummary,
  type CoachTone,
} from "./postureCoach";
import { getPostureProfile, POSTURE_PROFILE_LIST, type PostureProfile } from "./profiles";

type Phase = "intro" | "starting" | "active" | "finished" | "error";

const MODEL_ERROR = "No pudimos cargar el modelo de visión artificial. Revisa tu conexión e inténtalo de nuevo.";
const DEFAULT_SIZE = { width: 640, height: 480 };

const TONE_CLASS: Record<CoachTone, string> = {
  good: "text-success",
  bad: "text-danger",
  warn: "text-warn",
  idle: "text-muted",
};

/** HU 18: lista de ejercicios con corrección postural por cámara. */
export function PosturePickerPage() {
  return (
    <Page>
      <h1 className="text-3xl font-extrabold">Corrección postural</h1>
      <p className="mt-2 text-muted">
        Elige un ejercicio, pon el celular frente a ti y la IA revisará tu técnica en vivo: te marca en rojo lo que debes
        corregir y te lo dice en voz alta.
      </p>
      <ul className="mt-6 flex flex-col gap-4">
        {POSTURE_PROFILE_LIST.map((profile) => (
          <li key={profile.id}>
            <Card as="article" aria-labelledby={`posture-${profile.id}`}>
              <h2 id={`posture-${profile.id}`} className="font-display text-xl font-bold">
                {profile.name}
              </h2>
              <p className="mt-1 text-muted">{profile.description}</p>
              <ButtonLink to={`/postura/${profile.id}`} className="mt-4" fullWidth aria-label={`Corregir mi postura: ${profile.name}`}>
                Corregir mi postura
              </ButtonLink>
            </Card>
          </li>
        ))}
      </ul>
    </Page>
  );
}

/** HU 18: sesión de corrección postural con feedback visual y por voz para un ejercicio. */
export function PostureCoachPage() {
  const { perfil } = useParams();
  const profile = getPostureProfile(perfil);
  if (!profile) {
    return (
      <Page>
        <h1 className="text-3xl font-extrabold">Ejercicio no disponible</h1>
        <p className="mt-2 text-muted">Todavía no tenemos corrección postural para este ejercicio.</p>
        <ButtonLink to="/postura" className="mt-6">
          Ver ejercicios disponibles
        </ButtonLink>
      </Page>
    );
  }
  return <PostureCoach key={profile.id} profile={profile} />;
}

function PostureCoach({ profile }: { profile: PostureProfile }) {
  const [searchParams] = useSearchParams();
  const exerciseName = searchParams.get("nombre")?.trim() || profile.name;

  const [phase, setPhaseState] = useState<Phase>("intro");
  const [error, setError] = useState<string | null>(null);
  const [loopActive, setLoopActive] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [live, setLive] = useState({ reps: 0, goodSeconds: 0, score: null as number | null, text: "Preparando…", tone: "idle" as CoachTone });
  const [summary, setSummary] = useState<CoachSummary | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef<Phase>("intro");
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<PoseDetector | null>(null);
  const coachRef = useRef<CoachState>(createCoachState());
  const voiceRef = useRef(true);
  const mountedRef = useRef(true);
  voiceRef.current = voiceOn;

  useWakeLock(phase === "active");

  function setPhase(next: Phase) {
    phaseRef.current = next;
    setPhaseState(next);
  }

  function say(text: string) {
    if (voiceRef.current) speakCue(text);
  }

  function resetCoach() {
    coachRef.current = createCoachState();
    setSummary(null);
    setLive({ reps: 0, goodSeconds: 0, score: null, text: "Preparando…", tone: "idle" });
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
    resetCoach();
    setPhase("active");
    setLoopActive(true);
    say(`Vamos con ${exerciseName}. Colócate como se indica y empieza cuando quieras.`);
  }

  function finish() {
    if (phaseRef.current !== "active") return;
    setLoopActive(false);
    setPhase("finished");
    const result = summarizeCoach(coachRef.current, profile);
    setSummary(result);
    cancelCues();
    if (result.score !== null) {
      const amount = profile.kind === "hold" ? `${result.goodSeconds} segundos con buena técnica` : `${result.reps} repeticiones`;
      say(`Terminaste: ${amount}. Técnica: ${result.score} por ciento.`);
    }
  }

  function repeat() {
    cancelCues();
    resetCoach();
    setPhase("active");
    setLoopActive(true);
  }

  // Bucle de visión: frame → landmarks → análisis de técnica → voz → dibujo.
  useEffect(() => {
    if (!loopActive) return;
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const video = videoRef.current;
      const detector = detectorRef.current;
      if (!video || !detector || phaseRef.current !== "active") return;

      const now = performance.now();
      let landmarks: PoseLandmark[] | null = null;
      try {
        landmarks = detector.detect(video, now);
      } catch {
        landmarks = null;
      }
      const width = video.videoWidth || DEFAULT_SIZE.width;
      const height = video.videoHeight || DEFAULT_SIZE.height;
      const step = stepCoach(coachRef.current, profile, landmarks, now, { aspect: width / height });
      coachRef.current = step.state;
      for (const cue of step.cues) {
        if (voiceRef.current) speakCue(cue);
      }

      const message = coachMessage(step.state, profile);
      const next = {
        reps: step.state.reps,
        goodSeconds: Math.floor(step.state.goodMs / 1000),
        score: techniqueScore(step.state),
        text: message.text,
        tone: message.tone,
      };
      setLive((prev) =>
        prev.reps === next.reps &&
        prev.goodSeconds === next.goodSeconds &&
        prev.score === next.score &&
        prev.text === next.text &&
        prev.tone === next.tone
          ? prev
          : next,
      );

      const canvas = canvasRef.current;
      if (!canvas) return;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const ctx = canvas.getContext("2d");
      if (ctx) drawPostureOverlay(ctx, video, { profile, state: step.state, landmarks });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [loopActive, profile]);

  // Al salir de la pantalla: apagar cámara, modelo y voz.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera(streamRef.current);
      streamRef.current = null;
      detectorRef.current?.close();
      detectorRef.current = null;
      cancelCues();
    };
  }, []);

  const cameraOn = phase === "active" || phase === "finished";
  const isHold = profile.kind === "hold";

  return (
    <Page wide>
      <Link to="/postura" className="font-bold text-primary-text underline">
        ← Corrección postural
      </Link>
      <h1 className="mt-3 text-3xl font-extrabold">{exerciseName}</h1>
      <p className="mt-2 text-muted">
        La IA revisa tu técnica en vivo: {profile.description.charAt(0).toLowerCase() + profile.description.slice(1)}
      </p>

      <video ref={videoRef} muted playsInline aria-hidden="true" className="pointer-events-none absolute size-px opacity-0" />

      {(phase === "intro" || phase === "starting") && (
        <Card className="mt-6" aria-labelledby="posture-howto">
          <h2 id="posture-howto" className="font-display text-xl font-bold">
            Antes de empezar
          </h2>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            {profile.setup.map((line) => (
              <li key={line}>{line}</li>
            ))}
            <li>Busca buena luz y un fondo despejado. Sube el volumen para escuchar las correcciones.</li>
          </ul>
          <p className="mt-3 text-sm text-muted">
            Privacidad: el video se procesa en tu dispositivo y no se envía a ningún servidor ni se guarda.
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
          title="No pudimos iniciar la corrección postural"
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
            aria-label="Vista de la cámara con tu esqueleto: en verde lo que va bien y en rojo lo que debes corregir"
          />
        </div>

        {phase === "active" && (
          <>
            <p aria-live="polite" role="status" className={`mt-3 font-bold ${TONE_CLASS[live.tone]}`}>
              {live.text}
            </p>
            <div className="mt-2 flex items-center justify-between gap-3 font-display text-2xl font-extrabold">
              <p>{isHold ? `${live.goodSeconds} s` : `${live.reps} ${live.reps === 1 ? "repetición" : "repeticiones"}`}</p>
              <p aria-label={live.score === null ? "Técnica aún sin medir" : `Técnica ${live.score} por ciento`}>
                {live.score === null ? "Técnica —" : `Técnica ${live.score}%`}
              </p>
            </div>
            <div className="mt-4">
              <Switch
                label="Correcciones por voz"
                description="Te decimos en voz alta qué corregir y llevamos la cuenta."
                checked={voiceOn}
                onChange={(checked) => {
                  setVoiceOn(checked);
                  if (!checked) cancelCues();
                }}
              />
            </div>
            <Button className="mt-4" variant="secondary" fullWidth onClick={finish}>
              Terminar y ver resumen
            </Button>
          </>
        )}

        {phase === "finished" && summary && <PostureSummary profile={profile} summary={summary} onRepeat={repeat} />}
      </div>
    </Page>
  );
}

function PostureSummary({ profile, summary, onRepeat }: { profile: PostureProfile; summary: CoachSummary; onRepeat: () => void }) {
  const isHold = profile.kind === "hold";
  return (
    <Card className="mt-4" aria-labelledby="posture-result">
      <h2 id="posture-result" className="font-display text-xl font-bold">
        Resumen de tu técnica
      </h2>
      {summary.score === null ? (
        <p className="mt-2 text-muted">No alcanzamos a verte en posición el tiempo suficiente para evaluar tu técnica.</p>
      ) : (
        <>
          <p className="mt-2 font-display text-5xl font-extrabold">{summary.score}%</p>
          <p className="text-muted">del tiempo en posición con buena técnica</p>
          <p className="mt-3 font-bold">
            {isHold
              ? `${summary.goodSeconds} de ${summary.activeSeconds} segundos con buena técnica`
              : `${summary.reps} ${summary.reps === 1 ? "repetición" : "repeticiones"} · ${summary.goodReps} sin errores`}
          </p>
        </>
      )}

      {summary.tips.length > 0 ? (
        <div className="mt-4">
          <h3 className="font-bold">Para mejorar</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {summary.tips.map((tip) => (
              <li key={tip.code}>
                {tip.message} <span className="text-muted">({tip.count} {tip.count === 1 ? "vez" : "veces"})</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        summary.score !== null && (
          <Banner className="mt-4" tone="success" title="¡Excelente técnica!">
            No detectamos errores durante la sesión.
          </Banner>
        )
      )}

      <p className="mt-4 text-sm text-muted">
        Las correcciones son orientativas y no reemplazan a un entrenador. Si sientes dolor, detente.
      </p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Button onClick={onRepeat} fullWidth>
          Repetir
        </Button>
        <ButtonLink to="/postura" variant="secondary" fullWidth>
          Otro ejercicio
        </ButtonLink>
      </div>
    </Card>
  );
}
