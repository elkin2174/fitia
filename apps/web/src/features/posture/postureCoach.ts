import type { PoseLandmark } from "../challenges/pose/pullUpCounter";
import { toImageSpace } from "./geometry";
import type { FrameAnalysis, PostureProfile } from "./profiles";

/**
 * Entrenador de postura (HU 18): convierte el análisis de cada frame en feedback estable.
 *
 * - Un error solo se "confirma" si se mantiene ~0,5 s (un frame ruidoso no dispara correcciones).
 * - La voz no satura: hay una pausa mínima entre avisos y el mismo error no se repite antes de 6 s.
 * - Cuenta repeticiones (y cuáles fueron limpias) o el tiempo en posición correcta, según el perfil.
 * - Calcula un porcentaje de técnica: tiempo en posición sin errores / tiempo en posición.
 *
 * Es lógica pura (sin cámara, DOM ni voz) para poder probarla con secuencias sintéticas.
 */

export const COACH_TIMING = {
  /** Tiempo que debe sostenerse un error para confirmarlo. */
  confirmMs: 500,
  /** Huecos menores a esto no reinician un error (frames sueltos sin detectarlo). */
  gapMs: 300,
  /** Pausa mínima entre dos avisos de voz cualesquiera. */
  minVoiceGapMs: 2000,
  /** Pausa mínima antes de repetir el mismo aviso. */
  repeatMs: 6000,
  /** Tiempo fuera de posición antes de decir cómo colocarse. */
  hintDelayMs: 2500,
  /** Pausa mínima antes de repetir la indicación de colocarse. */
  hintRepeatMs: 10000,
  /** Cuánto tiempo se mantiene en pantalla un aviso puntual (repetición corta, felicitación). */
  flashMs: 2500,
  /** Cada cuántos segundos de buena posición se anuncia el tiempo en ejercicios isométricos. */
  holdAnnounceSeconds: 10,
  /** Cada cuántas repeticiones limpias se felicita. */
  praiseEveryReps: 5,
  /** Peso del ángulo nuevo en el suavizado exponencial (1 = sin suavizar). */
  smoothing: 0.5,
  /** Paso máximo de tiempo por frame (si la pestaña se congela, no se suman segundos fantasma). */
  maxFrameMs: 200,
};

export interface CoachState {
  ready: boolean;
  hint: string | null;
  analysis: FrameAnalysis | null;
  /** Ángulo principal suavizado. */
  metric: number | null;
  /** Errores confirmados ahora mismo, en orden de prioridad del perfil. */
  confirmed: string[];
  reps: number;
  goodReps: number;
  /** Fase de la repetición en curso. */
  repPhase: "rest" | "working";
  /** Ángulo más extremo alcanzado en la repetición en curso (en la escala del perfil). */
  repExtreme: number | null;
  repHadIssue: boolean;
  /** Milisegundos en posición (ready) y, de ellos, sin errores confirmados. */
  activeMs: number;
  goodMs: number;
  /** Cuántas veces se confirmó cada error (para el resumen). */
  tally: Record<string, number>;
  flash: { text: string; tone: "good" | "warn"; until: number } | null;
  // Interno.
  lastTs: number | null;
  issueSince: Record<string, number>;
  issueLastSeen: Record<string, number>;
  notReadySince: number | null;
  lastSpokenAt: number;
  lastSpokenByKey: Record<string, number>;
  lastCorrectionAt: number;
  /** Hasta cuándo se puede felicitar por corregir un error (0 = no hay felicitación pendiente). */
  praiseUntil: number;
  holdAnnounced: number;
}

export interface CoachStep {
  state: CoachState;
  /** Frases a decir en voz alta en este frame (como máximo una). */
  cues: string[];
}

export interface CoachOptions {
  /** Ancho / alto del video, para medir ángulos sin deformación. */
  aspect?: number;
}

export function createCoachState(): CoachState {
  return {
    ready: false,
    hint: null,
    analysis: null,
    metric: null,
    confirmed: [],
    reps: 0,
    goodReps: 0,
    repPhase: "rest",
    repExtreme: null,
    repHadIssue: false,
    activeMs: 0,
    goodMs: 0,
    tally: {},
    flash: null,
    lastTs: null,
    issueSince: {},
    issueLastSeen: {},
    notReadySince: null,
    lastSpokenAt: Number.NEGATIVE_INFINITY,
    lastSpokenByKey: {},
    lastCorrectionAt: Number.NEGATIVE_INFINITY,
    praiseUntil: 0,
    holdAnnounced: 0,
  };
}

const NUMBERS = ["", "Una", "Dos", "Tres", "Cuatro", "Cinco", "Seis", "Siete", "Ocho", "Nueve", "Diez"];

function repWord(n: number): string {
  return NUMBERS[n] ?? String(n);
}

/** Procesa un frame y devuelve el nuevo estado (no muta el anterior) y lo que hay que decir. */
export function stepCoach(
  prev: CoachState,
  profile: PostureProfile,
  landmarks: readonly PoseLandmark[] | null | undefined,
  now: number,
  options: CoachOptions = {},
): CoachStep {
  const t = COACH_TIMING;
  const state: CoachState = {
    ...prev,
    tally: { ...prev.tally },
    issueSince: { ...prev.issueSince },
    issueLastSeen: { ...prev.issueLastSeen },
    lastSpokenByKey: { ...prev.lastSpokenByKey },
  };
  const dt = prev.lastTs === null ? 0 : Math.max(0, Math.min(t.maxFrameMs, now - prev.lastTs));
  state.lastTs = now;
  if (state.flash && now >= state.flash.until) state.flash = null;

  const candidates: Array<{ key: string; text: string; minGap: number; repeat: number; correction?: boolean }> = [];

  const analysis: FrameAnalysis =
    landmarks && landmarks.length > 0
      ? profile.analyze(toImageSpace(landmarks, options.aspect ?? 1))
      : { ready: false, hint: "No te vemos: ponte frente a la cámara.", side: null, metric: null, metricJoint: null, issues: [] };
  state.analysis = analysis;
  state.ready = analysis.ready;
  state.hint = analysis.hint;

  if (!analysis.ready) {
    // Fuera de posición: no se evalúa técnica ni se cuentan repeticiones.
    state.confirmed = [];
    state.issueSince = {};
    state.issueLastSeen = {};
    state.metric = null;
    state.repPhase = "rest";
    state.repExtreme = null;
    state.repHadIssue = false;
    state.praiseUntil = 0;
    state.notReadySince = prev.notReadySince ?? now;
    if (analysis.hint && now - state.notReadySince >= t.hintDelayMs) {
      candidates.push({ key: `hint:${analysis.hint}`, text: analysis.hint, minGap: t.minVoiceGapMs, repeat: t.hintRepeatMs });
    }
    return speak(state, candidates, now);
  }
  state.notReadySince = null;

  // 1) Confirmación de errores con tolerancia a frames sueltos.
  for (const code of analysis.issues) {
    const lastSeen = state.issueLastSeen[code];
    if (lastSeen === undefined || now - lastSeen > t.gapMs) state.issueSince[code] = now;
    state.issueLastSeen[code] = now;
  }
  const confirmed = Object.keys(profile.issues).filter((code) => {
    const since = state.issueSince[code];
    const lastSeen = state.issueLastSeen[code];
    return since !== undefined && lastSeen !== undefined && now - lastSeen <= t.gapMs && now - since >= t.confirmMs;
  });
  for (const code of confirmed) {
    if (!prev.confirmed.includes(code)) state.tally[code] = (state.tally[code] ?? 0) + 1;
    candidates.push({ key: code, text: profile.issues[code]!.message, minGap: t.minVoiceGapMs, repeat: t.repeatMs, correction: true });
  }
  // Felicitar cuando se corrige un error que se acaba de señalar.
  if (prev.confirmed.length > 0 && confirmed.length === 0 && now - state.lastCorrectionAt < 8000) {
    state.flash = { text: "¡Así, muy bien!", tone: "good", until: now + t.flashMs };
    state.praiseUntil = now + 3000;
  }
  if (confirmed.length > 0) state.praiseUntil = 0;
  if (state.praiseUntil > now) {
    candidates.push({ key: "praise", text: "¡Así, muy bien!", minGap: 1200, repeat: 0 });
  }
  state.confirmed = confirmed;

  // 2) Tiempo y porcentaje de técnica.
  state.activeMs += dt;
  if (confirmed.length === 0) state.goodMs += dt;

  // 3) Ángulo suavizado.
  const raw = analysis.metric;
  state.metric = raw === null ? prev.metric : prev.metric === null ? raw : prev.metric + t.smoothing * (raw - prev.metric);

  // 4) Repeticiones o tiempo en posición.
  if (profile.kind === "reps" && profile.reps && state.metric !== null) {
    const rule = profile.reps;
    const sign = rule.restIsHigh ? 1 : -1;
    const value = sign * state.metric;
    const rest = sign * rule.rest;
    const target = sign * rule.target;
    if (state.repPhase === "rest") {
      if (value < rest - rule.start) {
        state.repPhase = "working";
        state.repExtreme = value;
        state.repHadIssue = confirmed.length > 0;
      }
    } else {
      state.repExtreme = Math.min(state.repExtreme ?? value, value);
      if (confirmed.length > 0) state.repHadIssue = true;
      if (value >= rest) {
        const extreme = state.repExtreme ?? value;
        state.repPhase = "rest";
        state.repExtreme = null;
        if (extreme <= target) {
          state.reps += 1;
          if (!state.repHadIssue) {
            state.goodReps += 1;
            const praise = state.goodReps % t.praiseEveryReps === 0;
            const text = praise ? `${repWord(state.reps)}. ¡Muy bien, sigue así!` : repWord(state.reps);
            if (praise) state.flash = { text: "¡Muy bien, sigue así!", tone: "good", until: now + t.flashMs };
            candidates.push({ key: `rep-${state.reps}`, text, minGap: 1000, repeat: 0 });
          } else {
            candidates.push({ key: `rep-${state.reps}`, text: repWord(state.reps), minGap: 1000, repeat: 0 });
          }
        } else {
          // Repetición corta: no cuenta y se explica por qué.
          const issue = profile.issues[rule.shallowIssue];
          state.tally[rule.shallowIssue] = (state.tally[rule.shallowIssue] ?? 0) + 1;
          if (issue) {
            state.flash = { text: issue.message, tone: "warn", until: now + t.flashMs };
            candidates.unshift({ key: rule.shallowIssue, text: issue.message, minGap: 1000, repeat: 3000, correction: true });
          }
        }
        state.repHadIssue = false;
      }
    }
  }

  if (profile.kind === "hold") {
    const seconds = Math.floor(state.goodMs / 1000);
    const step = t.holdAnnounceSeconds;
    if (seconds >= step && Math.floor(seconds / step) * step > state.holdAnnounced) {
      state.holdAnnounced = Math.floor(seconds / step) * step;
      candidates.push({ key: `hold-${state.holdAnnounced}`, text: `${state.holdAnnounced} segundos. ¡Bien!`, minGap: 1000, repeat: 0 });
    }
  }

  return speak(state, candidates, now);
}

/** Elige como máximo un aviso respetando las pausas, y registra cuándo se dijo. */
function speak(
  state: CoachState,
  candidates: Array<{ key: string; text: string; minGap: number; repeat: number; correction?: boolean }>,
  now: number,
): CoachStep {
  for (const c of candidates) {
    if (now - state.lastSpokenAt < c.minGap) continue;
    const last = state.lastSpokenByKey[c.key];
    if (last !== undefined && now - last < c.repeat) continue;
    state.lastSpokenAt = now;
    state.lastSpokenByKey[c.key] = now;
    if (c.correction) state.lastCorrectionAt = now;
    if (c.key === "praise") state.praiseUntil = 0;
    return { state, cues: [c.text] };
  }
  return { state, cues: [] };
}

export type CoachTone = "good" | "warn" | "bad" | "idle";

/** Mensaje principal que se muestra en pantalla según el estado. */
export function coachMessage(state: CoachState, profile: PostureProfile): { text: string; tone: CoachTone } {
  if (!state.analysis) return { text: "Preparando…", tone: "idle" };
  if (!state.ready) return { text: state.hint ?? "Colócate frente a la cámara.", tone: "warn" };
  const first = state.confirmed[0];
  if (first) return { text: profile.issues[first]!.message, tone: "bad" };
  if (state.flash) return { text: state.flash.text, tone: state.flash.tone === "good" ? "good" : "bad" };
  return { text: "¡Buena técnica!", tone: "good" };
}

/** Porcentaje (0..100) del tiempo en posición sin errores, o null si aún no hubo tiempo en posición. */
export function techniqueScore(state: CoachState): number | null {
  if (state.activeMs < 1000) return null;
  return Math.round((state.goodMs / state.activeMs) * 100);
}

export interface CoachSummary {
  score: number | null;
  reps: number;
  goodReps: number;
  goodSeconds: number;
  activeSeconds: number;
  /** Errores más frecuentes (máx. 3), del más al menos frecuente. */
  tips: Array<{ code: string; message: string; count: number }>;
}

export function summarizeCoach(state: CoachState, profile: PostureProfile): CoachSummary {
  const tips = Object.entries(state.tally)
    .filter(([code, count]) => count > 0 && profile.issues[code])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([code, count]) => ({ code, message: profile.issues[code]!.message, count }));
  return {
    score: techniqueScore(state),
    reps: state.reps,
    goodReps: state.goodReps,
    goodSeconds: Math.floor(state.goodMs / 1000),
    activeSeconds: Math.floor(state.activeMs / 1000),
    tips,
  };
}
