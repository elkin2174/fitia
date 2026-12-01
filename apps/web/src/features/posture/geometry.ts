import { calculateAngle, type PoseLandmark } from "../challenges/pose/pullUpCounter";

/**
 * Geometría de pose para la corrección postural (HU 18).
 * Índices del modelo de pose de MediaPipe (33 puntos) y utilidades para medir ángulos
 * con la proporción real de la imagen (los landmarks vienen normalizados por ancho y alto).
 */
export const POSE = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT: 31,
  RIGHT_FOOT: 32,
} as const;

export interface BodySide {
  name: "izquierdo" | "derecho";
  shoulder: number;
  elbow: number;
  wrist: number;
  hip: number;
  knee: number;
  ankle: number;
  heel: number;
  foot: number;
}

export type Joint = Exclude<keyof BodySide, "name">;

export const SIDES: readonly BodySide[] = [
  {
    name: "izquierdo",
    shoulder: POSE.LEFT_SHOULDER,
    elbow: POSE.LEFT_ELBOW,
    wrist: POSE.LEFT_WRIST,
    hip: POSE.LEFT_HIP,
    knee: POSE.LEFT_KNEE,
    ankle: POSE.LEFT_ANKLE,
    heel: POSE.LEFT_HEEL,
    foot: POSE.LEFT_FOOT,
  },
  {
    name: "derecho",
    shoulder: POSE.RIGHT_SHOULDER,
    elbow: POSE.RIGHT_ELBOW,
    wrist: POSE.RIGHT_WRIST,
    hip: POSE.RIGHT_HIP,
    knee: POSE.RIGHT_KNEE,
    ankle: POSE.RIGHT_ANKLE,
    heel: POSE.RIGHT_HEEL,
    foot: POSE.RIGHT_FOOT,
  },
];

/** Conexiones del esqueleto que se dibujan en pantalla. */
export const SKELETON: ReadonlyArray<readonly [number, number]> = [
  [POSE.LEFT_SHOULDER, POSE.RIGHT_SHOULDER],
  [POSE.LEFT_HIP, POSE.RIGHT_HIP],
  ...SIDES.flatMap(
    (s) =>
      [
        [s.shoulder, s.elbow],
        [s.elbow, s.wrist],
        [s.shoulder, s.hip],
        [s.hip, s.knee],
        [s.knee, s.ankle],
        [s.ankle, s.heel],
        [s.heel, s.foot],
        [s.ankle, s.foot],
      ] as const,
  ),
];

/** Confianza mínima para usar un punto. */
export const MIN_VISIBILITY = 0.5;

export function isVisible(point: PoseLandmark | undefined, min = MIN_VISIBILITY): point is PoseLandmark {
  return Boolean(point) && (point!.visibility ?? 1) >= min;
}

/**
 * Lado del cuerpo que mejor ve la cámara con todas las articulaciones pedidas visibles,
 * o null si ningún lado las tiene. De perfil, el lado cercano a la cámara suele ser el más confiable.
 */
export function pickSide(landmarks: readonly PoseLandmark[], joints: readonly Joint[], min = MIN_VISIBILITY): BodySide | null {
  let best: BodySide | null = null;
  let bestScore = -1;
  for (const side of SIDES) {
    const points = joints.map((joint) => landmarks[side[joint]]);
    if (!points.every((p) => isVisible(p, min))) continue;
    const score = points.reduce((sum, p) => sum + (p!.visibility ?? 1), 0);
    if (score > bestScore) {
      best = side;
      bestScore = score;
    }
  }
  return best;
}

/** Puntos con la proporción real de la imagen (x escalado por ancho/alto) para que los ángulos no se deformen. */
export function toImageSpace(landmarks: readonly PoseLandmark[], aspect: number): PoseLandmark[] {
  return landmarks.map((p) => ({ ...p, x: p.x * aspect }));
}

/** Ángulo ABC en grados (0..180). */
export function angleAt(a: PoseLandmark, b: PoseLandmark, c: PoseLandmark): number {
  return calculateAngle(a, b, c);
}

/** Inclinación (0..90°) del segmento a→b respecto a la vertical: 0 = vertical, 90 = horizontal. */
export function tiltFromVertical(a: PoseLandmark, b: PoseLandmark): number {
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  if (dx === 0 && dy === 0) return 0;
  return (Math.atan2(dx, dy) * 180) / Math.PI;
}

export function distance(a: PoseLandmark, b: PoseLandmark): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Distancia con signo de p a la recta a→b, en la dirección "hacia abajo" de la imagen
 * (positivo = p está por debajo de la recta; y crece hacia abajo).
 */
export function offsetBelowLine(p: PoseLandmark, a: PoseLandmark, b: PoseLandmark): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return 0;
  // Normal unitaria de la recta orientada hacia +y.
  let nx = -dy / length;
  let ny = dx / length;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  return (p.x - a.x) * nx + (p.y - a.y) * ny;
}
