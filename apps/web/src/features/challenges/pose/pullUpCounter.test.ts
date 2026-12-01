import { describe, expect, it } from "vitest";
import {
  calculateAngle,
  createPullUpState,
  LANDMARK,
  PULL_UP_THRESHOLDS,
  stepPullUp,
  type PoseLandmark,
  type PullUpState,
} from "./pullUpCounter";

/**
 * Pose sintética de una persona colgada de una barra, vista de frente.
 * Las manos están fijas en la barra (y = 0.2); el cuerpo sube o baja.
 * Coordenadas del brazo izquierdo (x < 0.5); el derecho es su espejo.
 * - "hang": brazos extendidos (180°), nariz muy por debajo de las manos.
 * - "top": codos flexionados (~26°), nariz a la altura de las manos.
 * - "half": codos a ~110° (media repetición): nunca baja de 90°.
 * - "bentNoChin": codos flexionados pero la nariz queda por debajo de las manos.
 */
type Pose = "hang" | "top" | "half" | "bentNoChin";
type Point = [x: number, y: number];

const SHAPES: Record<Pose, { shoulder: Point; elbow: Point; wrist: Point; noseY: number }> = {
  hang: { wrist: [0.3, 0.2], elbow: [0.3, 0.4], shoulder: [0.3, 0.6], noseY: 0.55 },
  top: { wrist: [0.3, 0.2], elbow: [0.18, 0.32], shoulder: [0.38, 0.25], noseY: 0.18 },
  half: { wrist: [0.3, 0.2], elbow: [0.2, 0.35], shoulder: [0.38, 0.6], noseY: 0.5 },
  bentNoChin: { wrist: [0.3, 0.2], elbow: [0.18, 0.32], shoulder: [0.38, 0.25], noseY: 0.4 },
};

function pose(kind: Pose, visibility = 0.9): PoseLandmark[] {
  const points: PoseLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  const set = (index: number, [x, y]: Point, mirror: boolean) => {
    points[index] = { x: mirror ? 1 - x : x, y, visibility };
  };
  const s = SHAPES[kind];
  for (const mirror of [false, true]) {
    set(mirror ? LANDMARK.RIGHT_WRIST : LANDMARK.LEFT_WRIST, s.wrist, mirror);
    set(mirror ? LANDMARK.RIGHT_ELBOW : LANDMARK.LEFT_ELBOW, s.elbow, mirror);
    set(mirror ? LANDMARK.RIGHT_SHOULDER : LANDMARK.LEFT_SHOULDER, s.shoulder, mirror);
  }
  set(LANDMARK.NOSE, [0.5, s.noseY], false);
  return points;
}

/** Repite cada pose varios frames (como un video a ~30 fps) y devuelve el estado final. */
function run(sequence: Array<Pose | null>, framesPerPose = 6, start: PullUpState = createPullUpState()): PullUpState {
  let state = start;
  for (const kind of sequence) {
    for (let i = 0; i < framesPerPose; i++) state = stepPullUp(state, kind ? pose(kind) : null);
  }
  return state;
}

describe("calculateAngle", () => {
  it("brazo extendido ~180° y en escuadra 90°", () => {
    expect(calculateAngle({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 })).toBeCloseTo(180);
    expect(calculateAngle({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })).toBeCloseTo(90);
  });
});

describe("HU 17 — conteo de dominadas (stepPullUp)", () => {
  it("las poses sintéticas cumplen los umbrales", () => {
    const hang = stepPullUp(createPullUpState(), pose("hang"));
    const top = stepPullUp(createPullUpState(), pose("top"));
    expect(hang.angle!).toBeGreaterThan(PULL_UP_THRESHOLDS.downAngle);
    expect(top.angle!).toBeLessThan(PULL_UP_THRESHOLDS.upAngle);
    expect(top.chinOverBar).toBe(true);
    expect(hang.chinOverBar).toBe(false);
    const half = stepPullUp(createPullUpState(), pose("half"));
    expect(half.angle!).toBeGreaterThan(PULL_UP_THRESHOLDS.upAngle);
    expect(half.angle!).toBeLessThan(PULL_UP_THRESHOLDS.downAngle);
  });

  it("cuenta 3 dominadas completas", () => {
    const state = run(["hang", "top", "hang", "top", "hang", "top", "hang"]);
    expect(state.reps).toBe(3);
    expect(state.stage).toBe("down");
    expect(state.tracking).toBe(true);
  });

  it("no cuenta medias repeticiones (codos sin flexionar lo suficiente)", () => {
    expect(run(["hang", "half", "hang", "half", "hang"]).reps).toBe(0);
  });

  it("no cuenta si los codos se doblan pero la nariz no llega a las manos", () => {
    expect(run(["hang", "bentNoChin", "hang"]).reps).toBe(0);
  });

  it("empezar arriba no cuenta: primero hay que colgarse", () => {
    const state = run(["top", "top", "hang", "top"]);
    expect(state.reps).toBe(1);
  });

  it("quedarse arriba varios frames cuenta una sola vez", () => {
    expect(run(["hang", "top"], 40).reps).toBe(1);
  });

  it("sin persona o con baja visibilidad no cuenta ni rompe el estado", () => {
    let state = run(["hang", "top"]);
    expect(state.reps).toBe(1);
    state = stepPullUp(state, null);
    expect(state).toMatchObject({ reps: 1, tracking: false });
    state = stepPullUp(state, pose("hang", 0.2));
    expect(state).toMatchObject({ reps: 1, tracking: false });
    state = run(["hang", "top"], 6, state);
    expect(state.reps).toBe(2);
  });

  it("un solo frame ruidoso arriba no cuenta (suavizado)", () => {
    let state = run(["hang"]);
    state = stepPullUp(state, pose("top"));
    expect(state.reps).toBe(0);
    state = run(["hang"], 6, state);
    expect(state.reps).toBe(0);
  });

  it("funciona con un solo brazo visible", () => {
    const oneArm = (kind: Pose) => {
      const points = pose(kind);
      points[LANDMARK.RIGHT_WRIST] = { ...points[LANDMARK.RIGHT_WRIST]!, visibility: 0.1 };
      return points;
    };
    let state = createPullUpState();
    for (const kind of ["hang", "top", "hang", "top"] as Pose[]) {
      for (let i = 0; i < 6; i++) state = stepPullUp(state, oneArm(kind));
    }
    expect(state.reps).toBe(2);
  });
});
