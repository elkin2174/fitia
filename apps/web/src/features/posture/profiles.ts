import type { PoseLandmark } from "../challenges/pose/pullUpCounter";
import {
  angleAt,
  distance,
  isVisible,
  offsetBelowLine,
  pickSide,
  SIDES,
  tiltFromVertical,
  type BodySide,
} from "./geometry";

/**
 * Perfiles de corrección postural (HU 18). Cada perfil sabe, para un ejercicio:
 * - Qué articulaciones necesita ver y desde dónde poner la cámara.
 * - Su ángulo principal (para contar repeticiones o medir el tiempo en posición).
 * - Los errores de técnica que detecta en cada frame, con el mensaje que se muestra y se dice en voz alta.
 *
 * Los umbrales son orientativos y deliberadamente tolerantes: la idea es corregir errores claros,
 * no exigir una técnica "de laboratorio" con una cámara de celular.
 */

export type PostureProfileId = "sentadilla" | "flexiones" | "plancha" | "zancadas" | "puente" | "sentadilla_pared" | "curl";

export interface PostureIssue {
  /** Mensaje corto que se muestra en pantalla y se dice en voz alta. */
  message: string;
  /** Segmentos (pares de landmarks) que se pintan de rojo mientras el error está activo. */
  segments: (side: BodySide) => ReadonlyArray<readonly [number, number]>;
}

export interface FrameAnalysis {
  /** true si la persona está en la posición del ejercicio y se ven los puntos necesarios. */
  ready: boolean;
  /** Indicación para colocarse cuando ready es false. */
  hint: string | null;
  side: BodySide | null;
  /** Ángulo principal en grados (rodilla, codo, cadera…), o null si no se puede medir. */
  metric: number | null;
  /** Landmark donde se dibuja el ángulo principal. */
  metricJoint: number | null;
  /** Errores presentes en este frame (códigos de `issues`). */
  issues: string[];
}

export interface RepRule {
  /** true: en reposo el ángulo es alto y baja al hacer la repetición (sentadilla). false: al revés (puente). */
  restIsHigh: boolean;
  /** Ángulo a partir del cual se considera que volvió a la posición inicial. */
  rest: number;
  /** Ángulo que hay que alcanzar para que la repetición sea completa. */
  target: number;
  /** Cuánto debe alejarse del reposo para empezar a contar una repetición (evita contar temblores). */
  start: number;
  /** Error que se reporta si la repetición se queda corta (debe existir en `issues`). */
  shallowIssue: string;
}

export interface PostureProfile {
  id: PostureProfileId;
  name: string;
  description: string;
  /** Cómo ubicar la cámara y el cuerpo. */
  setup: string[];
  kind: "reps" | "hold";
  reps?: RepRule;
  /** Errores en orden de prioridad (el primero activo es el que se muestra y se dice). */
  issues: Record<string, PostureIssue>;
  analyze(points: readonly PoseLandmark[]): FrameAnalysis;
}

const notReady = (hint: string, side: BodySide | null = null): FrameAnalysis => ({
  ready: false,
  hint,
  side,
  metric: null,
  metricJoint: null,
  issues: [],
});

const SIDE_HINT = "Ponte de lado a la cámara y aléjate hasta que se vea todo tu cuerpo.";

// Segmentos de uso común.
const torso = (s: BodySide) => [[s.shoulder, s.hip]] as const;
const leg = (s: BodySide) => [[s.hip, s.knee], [s.knee, s.ankle]] as const;
const bodyLine = (s: BodySide) => [[s.shoulder, s.hip], [s.hip, s.knee], [s.knee, s.ankle]] as const;
const upperArm = (s: BodySide) => [[s.shoulder, s.elbow]] as const;
const arm = (s: BodySide) => [[s.shoulder, s.elbow], [s.elbow, s.wrist]] as const;
const foot = (s: BodySide) => [[s.ankle, s.heel], [s.heel, s.foot]] as const;

/** Extremo inferior del cuerpo para la línea recta: tobillo si se ve, si no la rodilla (flexiones apoyando rodillas). */
function lowerEnd(points: readonly PoseLandmark[], side: BodySide): PoseLandmark | null {
  if (isVisible(points[side.ankle])) return points[side.ankle]!;
  if (isVisible(points[side.knee])) return points[side.knee]!;
  return null;
}

/** Cadera caída o levantada respecto a la línea hombro → pies, para flexiones y plancha. */
function bodyLineIssues(points: readonly PoseLandmark[], side: BodySide, minAngle: number): string[] {
  const shoulder = points[side.shoulder]!;
  const hip = points[side.hip]!;
  const end = lowerEnd(points, side)!;
  if (angleAt(shoulder, hip, end) >= minAngle) return [];
  return offsetBelowLine(hip, shoulder, end) > 0 ? ["cadera_caida"] : ["cadera_alta"];
}

const sentadilla: PostureProfile = {
  id: "sentadilla",
  name: "Sentadilla",
  description: "Profundidad, espalda y apoyo de los pies.",
  setup: [
    "Pon el celular de lado a ti, a unos 2 o 3 metros y a la altura de la cadera.",
    "Que se vea todo tu cuerpo, de la cabeza a los pies.",
  ],
  kind: "reps",
  reps: { restIsHigh: true, rest: 160, target: 100, start: 15, shallowIssue: "profundidad" },
  issues: {
    espalda: { message: "Pecho arriba: no inclines tanto el tronco hacia adelante.", segments: torso },
    talones: { message: "Apoya todo el pie: no levantes los talones.", segments: foot },
    rodillas: { message: "Lleva la cadera hacia atrás: tus rodillas se adelantan mucho a la punta del pie.", segments: leg },
    profundidad: { message: "Baja un poco más, hasta que los muslos queden paralelos al piso.", segments: leg },
  },
  analyze(points) {
    const side = pickSide(points, ["shoulder", "hip", "knee", "ankle"]);
    if (!side) return notReady(SIDE_HINT);
    const [shoulder, hip, knee, ankle] = [side.shoulder, side.hip, side.knee, side.ankle].map((i) => points[i]!);
    if (tiltFromVertical(hip!, shoulder!) > 70) return notReady("Ponte de pie, de lado a la cámara.", side);
    const kneeAngle = angleAt(hip!, knee!, ankle!);
    const issues: string[] = [];
    if (kneeAngle < 150) {
      if (tiltFromVertical(hip!, shoulder!) > 55) issues.push("espalda");
      const heel = points[side.heel];
      const toe = points[side.foot];
      const shin = distance(knee!, ankle!);
      if (isVisible(heel) && isVisible(toe) && shin > 0) {
        if (toe.y - heel.y > 0.15 * shin) issues.push("talones");
        const facing = Math.sign(toe.x - heel.x) || 1;
        if (((knee!.x - toe.x) * facing) / shin > 0.5) issues.push("rodillas");
      }
    }
    return { ready: true, hint: null, side, metric: kneeAngle, metricJoint: side.knee, issues };
  },
};

const flexiones: PostureProfile = {
  id: "flexiones",
  name: "Flexiones de pecho",
  description: "Cuerpo en línea recta y codos a 90°.",
  setup: [
    "Pon el celular en el piso, de lado a ti, a unos 2 metros.",
    "Que se vean tus hombros, brazos, cadera y pies (o rodillas si las apoyas).",
  ],
  kind: "reps",
  reps: { restIsHigh: true, rest: 150, target: 100, start: 15, shallowIssue: "profundidad" },
  issues: {
    cadera_caida: { message: "Aprieta el abdomen y los glúteos: tu cadera se está cayendo.", segments: bodyLine },
    cadera_alta: { message: "Baja la cadera: tu cuerpo debe formar una línea recta.", segments: bodyLine },
    profundidad: { message: "Baja más el pecho, hasta doblar los codos a unos 90 grados.", segments: arm },
  },
  analyze(points) {
    const side = pickSide(points, ["shoulder", "elbow", "wrist", "hip"]);
    const end = side ? lowerEnd(points, side) : null;
    if (!side || !end) return notReady(SIDE_HINT);
    const shoulder = points[side.shoulder]!;
    if (tiltFromVertical(shoulder, end) < 55) return notReady("Ponte en posición de flexión, de lado a la cámara.", side);
    const elbowAngle = angleAt(shoulder, points[side.elbow]!, points[side.wrist]!);
    return {
      ready: true,
      hint: null,
      side,
      metric: elbowAngle,
      metricJoint: side.elbow,
      issues: bodyLineIssues(points, side, 160),
    };
  },
};

const plancha: PostureProfile = {
  id: "plancha",
  name: "Plancha",
  description: "Mantén el cuerpo recto el mayor tiempo posible.",
  setup: [
    "Pon el celular en el piso, de lado a ti, a unos 2 metros.",
    "Que se vean tus hombros, cadera y pies.",
  ],
  kind: "hold",
  issues: {
    cadera_caida: { message: "Sube un poco la cadera y aprieta el abdomen.", segments: bodyLine },
    cadera_alta: { message: "Baja la cadera: hombros, cadera y talones en línea recta.", segments: bodyLine },
  },
  analyze(points) {
    const side = pickSide(points, ["shoulder", "hip"]);
    const end = side ? lowerEnd(points, side) : null;
    if (!side || !end) return notReady(SIDE_HINT);
    const shoulder = points[side.shoulder]!;
    if (tiltFromVertical(shoulder, end) < 55) return notReady("Ponte en posición de plancha, de lado a la cámara.", side);
    const hipAngle = angleAt(shoulder, points[side.hip]!, end);
    return {
      ready: true,
      hint: null,
      side,
      metric: hipAngle,
      metricJoint: side.hip,
      issues: bodyLineIssues(points, side, 160),
    };
  },
};

const zancadas: PostureProfile = {
  id: "zancadas",
  name: "Zancadas",
  description: "Tronco erguido y rodillas a 90° al bajar.",
  setup: [
    "Pon el celular de lado a ti, a unos 2 o 3 metros y a la altura de la cadera.",
    "Que se vean tus dos piernas completas mientras das el paso.",
  ],
  kind: "reps",
  reps: { restIsHigh: true, rest: 160, target: 105, start: 15, shallowIssue: "profundidad" },
  issues: {
    tronco: { message: "Mantén el tronco erguido, no te inclines hacia adelante.", segments: torso },
    profundidad: { message: "Baja más, hasta que ambas rodillas queden cerca de 90 grados.", segments: leg },
  },
  analyze(points) {
    const side = pickSide(points, ["shoulder", "hip"]);
    if (!side) return notReady(SIDE_HINT);
    // La rodilla más flexionada entre las piernas visibles (la de adelante al bajar).
    const knees = SIDES.filter((s) => [s.hip, s.knee, s.ankle].every((i) => isVisible(points[i]))).map((s) => ({
      side: s,
      angle: angleAt(points[s.hip]!, points[s.knee]!, points[s.ankle]!),
    }));
    if (knees.length === 0) return notReady(SIDE_HINT, side);
    const lead = knees.reduce((a, b) => (b.angle < a.angle ? b : a));
    const lean = tiltFromVertical(points[side.hip]!, points[side.shoulder]!);
    if (lean > 70) return notReady("Ponte de pie, de lado a la cámara.", side);
    const issues = lead.angle < 150 && lean > 25 ? ["tronco"] : [];
    return { ready: true, hint: null, side: lead.side, metric: lead.angle, metricJoint: lead.side.knee, issues };
  },
};

const puente: PostureProfile = {
  id: "puente",
  name: "Puente de glúteos",
  description: "Cadera arriba y rodillas a 90°.",
  setup: [
    "Acuéstate boca arriba con el celular en el piso, de lado a ti, a unos 2 metros.",
    "Que se vean tus hombros, cadera, rodillas y pies.",
  ],
  kind: "reps",
  reps: { restIsHigh: false, rest: 145, target: 162, start: 8, shallowIssue: "profundidad" },
  issues: {
    pies: { message: "Acerca o aleja los pies: las rodillas deben quedar dobladas a unos 90 grados arriba.", segments: leg },
    profundidad: { message: "Sube más la cadera y aprieta los glúteos arriba.", segments: (s) => [[s.shoulder, s.hip], [s.hip, s.knee]] as const },
  },
  analyze(points) {
    const side = pickSide(points, ["shoulder", "hip", "knee"]);
    if (!side) return notReady(SIDE_HINT);
    const [shoulder, hip, knee] = [side.shoulder, side.hip, side.knee].map((i) => points[i]!);
    if (tiltFromVertical(shoulder!, hip!) < 45) return notReady("Acuéstate boca arriba, de lado a la cámara.", side);
    const hipAngle = angleAt(shoulder!, hip!, knee!);
    const issues: string[] = [];
    const ankle = points[side.ankle];
    if (hipAngle > 155 && isVisible(ankle)) {
      const kneeAngle = angleAt(hip!, knee!, ankle);
      if (kneeAngle < 60 || kneeAngle > 115) issues.push("pies");
    }
    return { ready: true, hint: null, side, metric: hipAngle, metricJoint: side.hip, issues };
  },
};

const sentadillaPared: PostureProfile = {
  id: "sentadilla_pared",
  name: "Sentadilla isométrica en pared",
  description: "Rodillas a 90° y espalda pegada a la pared.",
  setup: [
    "Pon el celular de lado a ti, a unos 2 metros y a la altura de la cadera.",
    "Apoya la espalda en la pared y que se vea todo tu cuerpo.",
  ],
  kind: "hold",
  issues: {
    muy_alto: { message: "Baja un poco más: rodillas a 90 grados.", segments: leg },
    muy_bajo: { message: "Sube un poco: no bajes de 90 grados.", segments: leg },
    espalda: { message: "Pega la espalda a la pared y mantén el tronco recto.", segments: torso },
  },
  analyze(points) {
    const side = pickSide(points, ["shoulder", "hip", "knee", "ankle"]);
    if (!side) return notReady(SIDE_HINT);
    const [shoulder, hip, knee, ankle] = [side.shoulder, side.hip, side.knee, side.ankle].map((i) => points[i]!);
    const kneeAngle = angleAt(hip!, knee!, ankle!);
    if (kneeAngle > 140) {
      return notReady("Apoya la espalda en la pared y baja hasta que las rodillas queden a 90 grados.", side);
    }
    const issues: string[] = [];
    if (kneeAngle > 110) issues.push("muy_alto");
    if (kneeAngle < 70) issues.push("muy_bajo");
    if (tiltFromVertical(hip!, shoulder!) > 20) issues.push("espalda");
    return { ready: true, hint: null, side, metric: kneeAngle, metricJoint: side.knee, issues };
  },
};

const curl: PostureProfile = {
  id: "curl",
  name: "Curl de bíceps",
  description: "Codos quietos, sin balanceo y recorrido completo.",
  setup: [
    "Pon el celular de lado a ti, a unos 2 metros y a la altura del pecho.",
    "Que se vean tu hombro, codo, muñeca y cadera del lado de la cámara.",
  ],
  kind: "reps",
  reps: { restIsHigh: true, rest: 150, target: 60, start: 20, shallowIssue: "profundidad" },
  issues: {
    balanceo: { message: "No balancees el tronco: usa un peso que puedas controlar.", segments: torso },
    codo: { message: "Mantén los codos pegados al cuerpo: solo se mueve el antebrazo.", segments: upperArm },
    profundidad: { message: "Completa el movimiento: sube la mano hasta el hombro.", segments: arm },
  },
  analyze(points) {
    const side = pickSide(points, ["shoulder", "elbow", "wrist", "hip"]);
    if (!side) return notReady("Ponte de lado a la cámara: que se vean tu hombro, codo, muñeca y cadera.");
    const [shoulder, elbow, wrist, hip] = [side.shoulder, side.elbow, side.wrist, side.hip].map((i) => points[i]!);
    const lean = tiltFromVertical(hip!, shoulder!);
    if (lean > 60) return notReady("Ponte de pie, de lado a la cámara.", side);
    const issues: string[] = [];
    if (lean > 15) issues.push("balanceo");
    if (tiltFromVertical(shoulder!, elbow!) > 35) issues.push("codo");
    return { ready: true, hint: null, side, metric: angleAt(shoulder!, elbow!, wrist!), metricJoint: side.elbow, issues };
  },
};

export const POSTURE_PROFILES: Record<PostureProfileId, PostureProfile> = {
  sentadilla,
  flexiones,
  plancha,
  zancadas,
  puente,
  sentadilla_pared: sentadillaPared,
  curl,
};

export const POSTURE_PROFILE_LIST: readonly PostureProfile[] = Object.values(POSTURE_PROFILES);

export function getPostureProfile(id: string | undefined | null): PostureProfile | null {
  if (!id) return null;
  return (POSTURE_PROFILES as Record<string, PostureProfile>)[id] ?? null;
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Reglas en orden: la primera que aplica gana (p. ej. "sentadilla en pared" antes que "sentadilla"). */
const MATCHERS: ReadonlyArray<{ id: PostureProfileId; test: (name: string) => boolean }> = [
  { id: "sentadilla_pared", test: (n) => /\b(isometric|pared|wall sit)/.test(n) && /(sentadilla|squat|wall sit)/.test(n) },
  { id: "zancadas", test: (n) => /\b(zancada|desplante|estocada|lunge|bulgara)/.test(n) },
  { id: "sentadilla", test: (n) => /\b(sentadilla|squat)/.test(n) },
  { id: "plancha", test: (n) => /\b(plancha|plank)/.test(n) && !/\blateral|\bside\b/.test(n) },
  { id: "flexiones", test: (n) => /\b(flexion|flexiones|lagartija|push ?up)/.test(n) && !/\b(cadera|rodilla|pierna|mu[nñ]eca|tronco)\b/.test(n) },
  { id: "puente", test: (n) => /\b(puente|glute bridge|hip thrust|elevacion de cadera)/.test(n) },
  { id: "curl", test: (n) => /\bcurl\b/.test(n) && !/\b(femoral|pierna|isquio|hamstring|leg)\b/.test(n) },
];

/** Perfil de corrección postural para un ejercicio del plan (por su nombre), o null si no está soportado. */
export function matchPostureProfile(exerciseName: string | null | undefined): PostureProfile | null {
  if (!exerciseName) return null;
  const name = normalize(exerciseName);
  const match = MATCHERS.find((m) => m.test(name));
  return match ? POSTURE_PROFILES[match.id] : null;
}
