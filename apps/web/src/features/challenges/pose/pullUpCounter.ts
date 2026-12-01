/**
 * Conteo de dominadas a partir de los landmarks de MediaPipe PoseLandmarker (HU 17).
 *
 * Es la misma idea del prototipo de curl de bíceps (ángulo hombro-codo-muñeca y estados
 * "abajo"/"arriba"), adaptada a dominadas:
 * - Se usan ambos brazos (solo los que el modelo ve con confianza) y se promedia el ángulo del codo,
 *   suavizado para que el temblor de un frame no cuente una repetición.
 * - "Abajo" (colgado con brazos extendidos): ángulo > 150°.
 * - "Arriba": ángulo < 90° y la nariz a la altura de las manos o por encima ("barbilla sobre la barra").
 * - Una repetición cuenta al pasar de "abajo" a "arriba". Empezar arriba no cuenta: primero hay que colgarse.
 *
 * Es lógica pura (sin cámara ni DOM) para poder probarla con secuencias sintéticas.
 */

export interface PoseLandmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

/** Índices del modelo de pose de MediaPipe (33 puntos). */
export const LANDMARK = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
} as const;

export const ARMS = [
  { shoulder: LANDMARK.LEFT_SHOULDER, elbow: LANDMARK.LEFT_ELBOW, wrist: LANDMARK.LEFT_WRIST },
  { shoulder: LANDMARK.RIGHT_SHOULDER, elbow: LANDMARK.RIGHT_ELBOW, wrist: LANDMARK.RIGHT_WRIST },
] as const;

export const PULL_UP_THRESHOLDS = {
  /** Confianza mínima para usar un punto. */
  minVisibility: 0.5,
  /** Brazos extendidos: colgado de la barra. */
  downAngle: 150,
  /** Codos flexionados: arriba de la barra. */
  upAngle: 90,
  /** Tolerancia (en alto de imagen normalizado) para "nariz a la altura de las manos". */
  chinMargin: 0.05,
  /** Peso del ángulo nuevo en el suavizado exponencial (1 = sin suavizar). */
  smoothing: 0.5,
};

export type PullUpThresholds = typeof PULL_UP_THRESHOLDS;

/** waiting: aún no se ha colgado; down: colgado; up: arriba (repetición contada). */
export type PullUpStage = "waiting" | "down" | "up";

export interface PullUpState {
  reps: number;
  stage: PullUpStage;
  /** Ángulo del codo suavizado (grados) o null si no hay brazos visibles. */
  angle: number | null;
  /** true si en el último frame se vio al menos un brazo completo. */
  tracking: boolean;
  /** true si en el último frame la nariz estaba a la altura de las manos o por encima. */
  chinOverBar: boolean;
}

/** Ángulo ABC en grados (0..180), igual que `calculate_angle` del prototipo en Python. */
export function calculateAngle(a: PoseLandmark, b: PoseLandmark, c: PoseLandmark): number {
  const radians = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
  let angle = Math.abs((radians * 180) / Math.PI);
  if (angle > 180) angle = 360 - angle;
  return angle;
}

export function createPullUpState(): PullUpState {
  return { reps: 0, stage: "waiting", angle: null, tracking: false, chinOverBar: false };
}

function isVisible(point: PoseLandmark | undefined, min: number): point is PoseLandmark {
  return Boolean(point) && (point!.visibility ?? 1) >= min;
}

/** Brazos completos (hombro, codo y muñeca visibles) del frame. */
export function visibleArms(landmarks: readonly PoseLandmark[], min = PULL_UP_THRESHOLDS.minVisibility) {
  return ARMS.filter(
    (arm) =>
      isVisible(landmarks[arm.shoulder], min) && isVisible(landmarks[arm.elbow], min) && isVisible(landmarks[arm.wrist], min),
  );
}

/** Procesa un frame y devuelve el nuevo estado (no muta el anterior). */
export function stepPullUp(
  state: PullUpState,
  landmarks: readonly PoseLandmark[] | null | undefined,
  thresholds: PullUpThresholds = PULL_UP_THRESHOLDS,
): PullUpState {
  if (!landmarks || landmarks.length === 0) {
    return { ...state, tracking: false, chinOverBar: false };
  }
  const arms = visibleArms(landmarks, thresholds.minVisibility);
  if (arms.length === 0) {
    return { ...state, tracking: false, chinOverBar: false };
  }

  const angles = arms.map((arm) => calculateAngle(landmarks[arm.shoulder]!, landmarks[arm.elbow]!, landmarks[arm.wrist]!));
  const rawAngle = angles.reduce((sum, a) => sum + a, 0) / angles.length;
  const angle = state.angle === null ? rawAngle : state.angle + thresholds.smoothing * (rawAngle - state.angle);

  const wristY = arms.reduce((sum, arm) => sum + landmarks[arm.wrist]!.y, 0) / arms.length;
  const nose = landmarks[LANDMARK.NOSE];
  // En la imagen, y crece hacia abajo: "nariz por encima de las manos" es nose.y menor que wristY.
  const chinOverBar = isVisible(nose, thresholds.minVisibility) && nose.y <= wristY + thresholds.chinMargin;

  let { stage, reps } = state;
  if (angle > thresholds.downAngle) {
    stage = "down";
  } else if (angle < thresholds.upAngle && chinOverBar && stage === "down") {
    stage = "up";
    reps += 1;
  }

  return { reps, stage, angle, tracking: true, chinOverBar };
}
