import { describe, expect, it } from "vitest";
import type { PoseLandmark } from "../challenges/pose/pullUpCounter";
import { POSE } from "./geometry";
import { COACH_TIMING, coachMessage, createCoachState, stepCoach, summarizeCoach, type CoachState } from "./postureCoach";
import { matchPostureProfile, POSTURE_PROFILES, type PostureProfile } from "./profiles";

/**
 * HU 18 — Corrección postural. Poses sintéticas vistas de perfil (lado izquierdo hacia la cámara,
 * lado derecho casi oculto), con la misma forma que entrega MediaPipe (x, y normalizados, y hacia abajo).
 */

const FRAME_MS = 33;
const rad = (deg: number) => (deg * Math.PI) / 180;

function emptyPose(): PoseLandmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
}

function setLeft(points: PoseLandmark[], parts: Partial<Record<"shoulder" | "elbow" | "wrist" | "hip" | "knee" | "ankle" | "heel" | "foot", [number, number]>>) {
  const ids = {
    shoulder: POSE.LEFT_SHOULDER,
    elbow: POSE.LEFT_ELBOW,
    wrist: POSE.LEFT_WRIST,
    hip: POSE.LEFT_HIP,
    knee: POSE.LEFT_KNEE,
    ankle: POSE.LEFT_ANKLE,
    heel: POSE.LEFT_HEEL,
    foot: POSE.LEFT_FOOT,
  };
  for (const [name, value] of Object.entries(parts)) {
    points[ids[name as keyof typeof ids]] = { x: value![0], y: value![1], visibility: 0.95 };
  }
  return points;
}

/** Sentadilla de perfil mirando a +x. Ángulo de rodilla = 180 − shin − thigh. */
function squat({ shin = 0, thigh = 0, torso = 5, heelLift = 0 } = {}): PoseLandmark[] {
  const ankle: [number, number] = [0.5, 0.9];
  const knee: [number, number] = [ankle[0] + 0.2 * Math.sin(rad(shin)), ankle[1] - 0.2 * Math.cos(rad(shin))];
  const hip: [number, number] = [knee[0] - 0.2 * Math.sin(rad(thigh)), knee[1] - 0.2 * Math.cos(rad(thigh))];
  const shoulder: [number, number] = [hip[0] + 0.3 * Math.sin(rad(torso)), hip[1] - 0.3 * Math.cos(rad(torso))];
  return setLeft(emptyPose(), {
    ankle,
    knee,
    hip,
    shoulder,
    // Brazos colgando a los lados.
    elbow: [shoulder[0], shoulder[1] + 0.13],
    wrist: [shoulder[0] + 0.02, shoulder[1] + 0.25],
    heel: [0.46, 0.92 - heelLift],
    foot: [0.56, 0.92],
  });
}

const standing = () => squat();
const deepSquat = (overrides: { torso?: number; heelLift?: number } = {}) => squat({ shin: 30, thigh: 62, torso: 35, ...overrides });
const halfSquat = () => squat({ shin: 20, thigh: 30, torso: 20 });

/** Flexión de perfil: cuerpo horizontal; hipOffset > 0 baja la cadera (se cae), < 0 la sube. */
function pushUp({ elbow = 175, hipOffset = 0 } = {}): PoseLandmark[] {
  const shoulder: [number, number] = [0.3, 0.5];
  const phi = rad((180 - elbow) / 2);
  const elbowPt: [number, number] = [shoulder[0] + 0.13 * Math.sin(phi), shoulder[1] + 0.13 * Math.cos(phi)];
  const wrist: [number, number] = [elbowPt[0] - 0.13 * Math.sin(phi), elbowPt[1] + 0.13 * Math.cos(phi)];
  return setLeft(emptyPose(), {
    shoulder,
    elbow: elbowPt,
    wrist,
    hip: [0.55, 0.525 + hipOffset],
    knee: [0.68, 0.54],
    ankle: [0.8, 0.55],
  });
}

interface Run {
  state: CoachState;
  cues: string[];
  now: number;
}

function start(): Run {
  return { state: createCoachState(), cues: [], now: 0 };
}

/** Pasa `ms` milisegundos con la misma pose (un frame cada 33 ms). */
function hold(run: Run, profile: PostureProfile, pose: PoseLandmark[] | null, ms: number): Run {
  let { state, now } = run;
  const cues = [...run.cues];
  const end = now + ms;
  while (now < end) {
    now += FRAME_MS;
    const step = stepCoach(state, profile, pose, now);
    state = step.state;
    cues.push(...step.cues);
  }
  return { state, cues, now };
}

describe("HU 18 — matchPostureProfile: ejercicios del plan con corrección postural", () => {
  it.each([
    ["Sentadilla con peso corporal", "sentadilla"],
    ["Sentadilla isométrica en pared", "sentadilla_pared"],
    ["Sentadilla búlgara", "zancadas"],
    ["Zancadas alternas", "zancadas"],
    ["Flexiones de brazos", "flexiones"],
    ["Lagartijas", "flexiones"],
    ["Plancha frontal", "plancha"],
    ["Puente de glúteos", "puente"],
    ["Curl de bíceps con mancuernas", "curl"],
  ])("%s → %s", (name, id) => {
    expect(matchPostureProfile(name)?.id).toBe(id);
  });

  it.each(["Press banca con mancuernas", "Curl femoral en máquina", "Plancha lateral", "Flexión de cadera", "", null])(
    "%s no tiene corrección postural",
    (name) => {
      expect(matchPostureProfile(name)).toBeNull();
    },
  );
});

describe("HU 18 — Entrenador de postura: sentadilla", () => {
  const profile = POSTURE_PROFILES.sentadilla;

  it("cuenta una repetición completa y limpia, y la dice en voz alta", () => {
    let run = hold(start(), profile, standing(), 500);
    run = hold(run, profile, deepSquat(), 800);
    run = hold(run, profile, standing(), 800);

    expect(run.state.reps).toBe(1);
    expect(run.state.goodReps).toBe(1);
    expect(run.cues).toContain("Una");
    expect(coachMessage(run.state, profile)).toEqual({ text: "¡Buena técnica!", tone: "good" });
  });

  it("una sentadilla corta no cuenta y pide bajar más", () => {
    let run = hold(start(), profile, standing(), 500);
    run = hold(run, profile, halfSquat(), 800);
    run = hold(run, profile, standing(), 300);

    expect(run.state.reps).toBe(0);
    expect(run.cues).toContain(profile.issues.profundidad!.message);
    expect(run.state.tally.profundidad).toBe(1);
    expect(coachMessage(run.state, profile).text).toBe(profile.issues.profundidad!.message);
  });

  it("detecta el tronco muy inclinado tras medio segundo, lo dice una vez y la repetición no queda limpia", () => {
    let run = hold(start(), profile, standing(), 500);
    run = hold(run, profile, deepSquat({ torso: 65 }), 1500);

    expect(run.state.confirmed).toContain("espalda");
    expect(coachMessage(run.state, profile)).toEqual({ text: profile.issues.espalda!.message, tone: "bad" });
    expect(run.cues.filter((c) => c === profile.issues.espalda!.message)).toHaveLength(1);

    run = hold(run, profile, standing(), 800);
    expect(run.state.reps).toBe(1);
    expect(run.state.goodReps).toBe(0);
  });

  it("repite la corrección si el error sigue después de 6 segundos", () => {
    let run = hold(start(), profile, standing(), 300);
    run = hold(run, profile, deepSquat({ torso: 65 }), COACH_TIMING.repeatMs + 1500);
    expect(run.cues.filter((c) => c === profile.issues.espalda!.message)).toHaveLength(2);
  });

  it("un frame ruidoso no dispara una corrección", () => {
    let run = hold(start(), profile, deepSquat(), 400);
    run = hold(run, profile, deepSquat({ torso: 65 }), FRAME_MS);
    run = hold(run, profile, deepSquat(), 1000);

    expect(run.state.confirmed).toEqual([]);
    expect(run.state.tally.espalda).toBeUndefined();
    expect(run.cues).toEqual([]);
  });

  it("detecta los talones levantados", () => {
    let run = hold(start(), profile, standing(), 300);
    run = hold(run, profile, deepSquat({ heelLift: 0.06 }), 1000);
    expect(run.state.confirmed).toContain("talones");
  });

  it("felicita cuando se corrige el error que se acaba de señalar", () => {
    let run = hold(start(), profile, standing(), 300);
    run = hold(run, profile, deepSquat({ torso: 65 }), 1000);
    run = hold(run, profile, deepSquat(), 2600);
    expect(run.cues).toContain("¡Así, muy bien!");
  });

  it("si no se ve el cuerpo, explica cómo colocarse (sin repetirlo antes de 10 s)", () => {
    let run = hold(start(), profile, null, 3000);
    expect(run.state.ready).toBe(false);
    expect(run.cues).toEqual(["No te vemos: ponte frente a la cámara."]);
    run = hold(run, profile, emptyPose(), 3000);
    expect(coachMessage(run.state, profile).tone).toBe("warn");
    expect(run.cues).toHaveLength(2);
    expect(run.cues[1]).toMatch(/ponte de lado a la cámara/i);
  });

  it("el porcentaje de técnica refleja el tiempo con errores y el resumen lista los más frecuentes", () => {
    let run = hold(start(), profile, deepSquat(), 2000);
    run = hold(run, profile, deepSquat({ torso: 65 }), 2500);
    run = hold(run, profile, standing(), 500);
    run = hold(run, profile, halfSquat(), 600);
    run = hold(run, profile, standing(), 500);

    const summary = summarizeCoach(run.state, profile);
    expect(summary.score).toBeGreaterThan(50);
    expect(summary.score).toBeLessThan(90);
    expect(summary.tips.map((t) => t.code)).toEqual(expect.arrayContaining(["espalda", "profundidad"]));
  });
});

describe("HU 18 — Entrenador de postura: flexiones y plancha", () => {
  it("flexiones: cuenta repeticiones con los codos a 90°", () => {
    const profile = POSTURE_PROFILES.flexiones;
    let run = hold(start(), profile, pushUp(), 300);
    for (let i = 0; i < 2; i += 1) {
      run = hold(run, profile, pushUp({ elbow: 85 }), 600);
      run = hold(run, profile, pushUp(), 600);
    }
    expect(run.state.reps).toBe(2);
    expect(run.state.goodReps).toBe(2);
    expect(run.cues).toEqual(["Una", "Dos"]);
  });

  it("flexiones: detecta la cadera caída y la cadera muy alta", () => {
    const profile = POSTURE_PROFILES.flexiones;
    const sag = hold(start(), profile, pushUp({ hipOffset: 0.07 }), 1000);
    expect(sag.state.confirmed).toEqual(["cadera_caida"]);
    const pike = hold(start(), profile, pushUp({ hipOffset: -0.07 }), 1000);
    expect(pike.state.confirmed).toEqual(["cadera_alta"]);
  });

  it("flexiones: de pie no está en posición", () => {
    const run = hold(start(), POSTURE_PROFILES.flexiones, standing(), 500);
    expect(run.state.ready).toBe(false);
    expect(run.state.hint).toMatch(/posición de flexión/i);
  });

  it("plancha: solo suma el tiempo con buena técnica y anuncia cada 10 s", () => {
    const profile = POSTURE_PROFILES.plancha;
    let run = hold(start(), profile, pushUp(), 10_500);
    expect(run.cues).toContain("10 segundos. ¡Bien!");
    run = hold(run, profile, pushUp({ hipOffset: 0.07 }), 3000);
    const summary = summarizeCoach(run.state, profile);
    // El error tarda medio segundo en confirmarse: ese medio segundo aún cuenta como buena técnica.
    expect(summary.goodSeconds).toBeGreaterThanOrEqual(10);
    expect(summary.goodSeconds).toBeLessThanOrEqual(11);
    expect(summary.activeSeconds).toBe(13);
    expect(summary.tips[0]?.code).toBe("cadera_caida");
  });
});

describe("HU 18 — Entrenador de postura: puente, curl, sentadilla en pared y zancadas", () => {
  /** Puente de glúteos acostado de perfil: lift 0 = cadera en el piso, 1 = hombro-cadera-rodilla en línea. */
  function bridge({ lift = 0, ankleX = 0.72 } = {}): PoseLandmark[] {
    const shoulder: [number, number] = [0.3, 0.8];
    const knee: [number, number] = [0.65, 0.6];
    const topY = shoulder[1] + (knee[1] - shoulder[1]) * (0.2 / 0.35);
    return setLeft(emptyPose(), { shoulder, hip: [0.5, 0.8 + (topY - 0.8) * lift], knee, ankle: [ankleX, 0.8] });
  }

  it("puente: cuenta al subir la cadera y pide subir más si se queda a medias", () => {
    const profile = POSTURE_PROFILES.puente;
    let run = hold(start(), profile, bridge(), 300);
    run = hold(run, profile, bridge({ lift: 1 }), 700);
    run = hold(run, profile, bridge(), 700);
    expect(run.state.reps).toBe(1);
    run = hold(run, profile, bridge({ lift: 0.6 }), 700);
    run = hold(run, profile, bridge(), 300);
    expect(run.state.reps).toBe(1);
    expect(run.cues).toContain(profile.issues.profundidad!.message);
  });

  it("puente: avisa si los pies están muy lejos", () => {
    const run = hold(start(), POSTURE_PROFILES.puente, bridge({ lift: 1, ankleX: 1 }), 1000);
    expect(run.state.confirmed).toEqual(["pies"]);
  });

  /** Curl de perfil: elbowAngle 180 = brazo extendido; elbowDrift adelanta el codo. */
  function curlPose({ curled = false, elbowDrift = 0 } = {}): PoseLandmark[] {
    const elbow: [number, number] = [0.5 + elbowDrift, 0.45];
    return setLeft(emptyPose(), {
      shoulder: [0.5, 0.3],
      hip: [0.5, 0.6],
      elbow,
      wrist: curled ? [elbow[0] + 0.06, elbow[1] - 0.09] : [elbow[0], elbow[1] + 0.15],
    });
  }

  it("curl: cuenta el recorrido completo y detecta el codo despegado", () => {
    const profile = POSTURE_PROFILES.curl;
    let run = hold(start(), profile, curlPose(), 300);
    run = hold(run, profile, curlPose({ curled: true }), 600);
    run = hold(run, profile, curlPose(), 600);
    expect(run.state.goodReps).toBe(1);
    run = hold(run, profile, curlPose({ curled: true, elbowDrift: 0.12 }), 1000);
    expect(run.state.confirmed).toContain("codo");
  });

  it("sentadilla en pared: rodillas a 90° es buena técnica; más arriba pide bajar", () => {
    const profile = POSTURE_PROFILES.sentadilla_pared;
    const good = hold(start(), profile, squat({ thigh: 90, torso: 3 }), 1500);
    expect(good.state.ready).toBe(true);
    expect(good.state.confirmed).toEqual([]);
    const high = hold(start(), profile, squat({ thigh: 60, torso: 3 }), 1500);
    expect(high.state.confirmed).toEqual(["muy_alto"]);
    const standingUp = hold(start(), profile, standing(), 500);
    expect(standingUp.state.ready).toBe(false);
  });

  it("zancadas: cuenta la bajada a 90° y corrige el tronco inclinado", () => {
    const profile = POSTURE_PROFILES.zancadas;
    let run = hold(start(), profile, standing(), 300);
    run = hold(run, profile, squat({ shin: 20, thigh: 70, torso: 10 }), 600);
    run = hold(run, profile, standing(), 600);
    expect(run.state.goodReps).toBe(1);
    run = hold(run, profile, squat({ shin: 20, thigh: 70, torso: 40 }), 1000);
    expect(run.state.confirmed).toEqual(["tronco"]);
  });
});
