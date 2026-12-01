import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PoseLandmark } from "../../features/challenges/pose/pullUpCounter";
import { POSTURE_PROFILES } from "../../features/posture/profiles";
import { ME, exerciseFixture, planDayDetailFixture, todayPlanFixture } from "../fixtures";
import { renderRoute } from "../render";
import { API, http, ok, server } from "../server";

/**
 * HU 18 — Corrección postural con feedback visual y por voz. jsdom no tiene cámara, WebGL ni voz,
 * así que se simulan la cámara, el detector de pose (con un guion de poses) y la voz del navegador.
 * El análisis de técnica (profiles + postureCoach) y la página sí son los de producción.
 */

const camera = vi.hoisted(() => ({ open: vi.fn() }));
const detector = vi.hoisted(() => ({ frames: 0, script: [] as Array<{ pose: "stand" | "squat" | "lean"; frames: number }> }));
const voice = vi.hoisted(() => ({ speak: vi.fn(), cancel: vi.fn() }));

vi.mock("../../features/challenges/camera", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../features/challenges/camera")>();
  return { ...actual, openCamera: camera.open, stopCamera: vi.fn() };
});

vi.mock("../../features/challenges/voiceCue", () => ({ speakCue: voice.speak, cancelCues: voice.cancel }));

vi.mock("../../features/challenges/pose/poseDetector", () => ({
  loadPoseDetector: () =>
    Promise.resolve({
      detect: () => {
        let frame = detector.frames;
        detector.frames += 1;
        for (const step of detector.script) {
          if (frame < step.frames) return pose(step.pose);
          frame -= step.frames;
        }
        return pose("stand");
      },
      close: vi.fn(),
    }),
}));

/** Sentadilla de perfil (lado izquierdo a la cámara): de pie, abajo con buena técnica o abajo con el tronco muy inclinado. */
function pose(kind: "stand" | "squat" | "lean"): PoseLandmark[] {
  const points: PoseLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  const rad = (d: number) => (d * Math.PI) / 180;
  const [shin, thigh, torso] = kind === "stand" ? [0, 0, 5] : kind === "squat" ? [30, 62, 35] : [30, 62, 60];
  const ankle = { x: 0.5, y: 0.9 };
  const knee = { x: ankle.x + 0.2 * Math.sin(rad(shin)), y: ankle.y - 0.2 * Math.cos(rad(shin)) };
  const hip = { x: knee.x - 0.2 * Math.sin(rad(thigh)), y: knee.y - 0.2 * Math.cos(rad(thigh)) };
  const shoulder = { x: hip.x + 0.3 * Math.sin(rad(torso)), y: hip.y - 0.3 * Math.cos(rad(torso)) };
  const set = (i: number, p: { x: number; y: number }) => (points[i] = { ...p, visibility: 0.95 });
  set(11, shoulder);
  set(23, hip);
  set(25, knee);
  set(27, ankle);
  set(29, { x: 0.46, y: 0.92 });
  set(31, { x: 0.56, y: 0.92 });
  return points;
}

beforeEach(() => {
  detector.frames = 0;
  detector.script = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
});

afterEach(() => {
  camera.open.mockReset();
  voice.speak.mockReset();
});

describe("HU 18 — Corrección postural con feedback visual y por voz", () => {
  it("AC-18-1: la explicación de un ejercicio soportado ofrece corregir la postura con la cámara", async () => {
    const squat = exerciseFixture({ id: "e1", name: "Sentadilla con peso corporal" });
    const bench = exerciseFixture({ id: "e2", position: 2, name: "Press banca con mancuernas" });
    server.use(http.get(`${API}/plan/today`, () => ok(todayPlanFixture({ day: planDayDetailFixture({ exercises: [squat, bench] }) }))));

    const { user } = renderRoute("/hoy", { me: ME });

    await user.click(await screen.findByRole("button", { name: /Sentadilla con peso corporal/ }, { timeout: 8000 }));
    expect(within(screen.getByRole("dialog")).getByRole("link", { name: "Corregir mi postura con la cámara" })).toHaveAttribute(
      "href",
      "/postura/sentadilla?nombre=Sentadilla%20con%20peso%20corporal",
    );

    await user.click(screen.getByRole("button", { name: "Cerrar explicación" }));
    await user.click(screen.getByRole("button", { name: /Press banca con mancuernas/ }));
    expect(within(screen.getByRole("dialog")).queryByRole("link", { name: /corregir mi postura/i })).not.toBeInTheDocument();
  }, 30_000);

  it("AC-18-1: la lista de corrección postural muestra los ejercicios soportados", async () => {
    renderRoute("/postura", { me: ME });

    expect(await screen.findByRole("heading", { name: "Corrección postural" }, { timeout: 8000 })).toBeInTheDocument();
    for (const profile of Object.values(POSTURE_PROFILES)) {
      expect(screen.getByRole("link", { name: `Corregir mi postura: ${profile.name}` })).toHaveAttribute("href", `/postura/${profile.id}`);
    }
  }, 30_000);

  it("AC-18-2: sin permiso de cámara se explica cómo activarla y se puede reintentar", async () => {
    const { CameraError } = await import("../../features/challenges/camera");
    camera.open.mockRejectedValue(new CameraError("denied"));

    const { user } = renderRoute("/postura/sentadilla", { me: ME });
    await user.click(await screen.findByRole("button", { name: "Activar cámara" }, { timeout: 8000 }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/no diste permiso para usar la cámara/i);
    expect(screen.getByRole("button", { name: "Intentar de nuevo" })).toBeInTheDocument();
  });

  it("AC-18-3/4/5: corrige en vivo por voz y en pantalla, cuenta repeticiones y muestra el resumen", async () => {
    camera.open.mockResolvedValue({ getTracks: () => [] } as unknown as MediaStream);
    // De pie → sentadilla limpia → de pie → sentadilla con el tronco muy inclinado (sostenida) → de pie.
    detector.script = [
      { pose: "stand", frames: 15 },
      { pose: "squat", frames: 25 },
      { pose: "stand", frames: 25 },
      { pose: "lean", frames: 200 },
      { pose: "stand", frames: 40 },
    ];

    const { user } = renderRoute({ pathname: "/postura/sentadilla", search: "?nombre=Sentadilla%20con%20peso%20corporal" }, { me: ME });
    expect(await screen.findByRole("heading", { name: "Sentadilla con peso corporal" }, { timeout: 8000 })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Activar cámara" }));

    const espalda = POSTURE_PROFILES.sentadilla.issues.espalda!.message;
    await waitFor(() => expect(voice.speak).toHaveBeenCalledWith("Una"), { timeout: 8000 });
    await waitFor(() => expect(voice.speak).toHaveBeenCalledWith(espalda), { timeout: 8000 });
    await waitFor(() => expect(screen.getByText("2 repeticiones")).toBeInTheDocument(), { timeout: 8000 });

    await user.click(screen.getByRole("button", { name: "Terminar y ver resumen" }));

    const summary = await screen.findByRole("region", { name: "Resumen de tu técnica" });
    expect(within(summary).getByText(/2 repeticiones · 1 sin errores/)).toBeInTheDocument();
    expect(within(summary).getByText(espalda, { exact: false })).toBeInTheDocument();
    expect(within(summary).getByRole("button", { name: "Repetir" })).toBeInTheDocument();
  }, 30_000);

  it("AC-18-6: se pueden apagar las correcciones por voz", async () => {
    camera.open.mockResolvedValue({ getTracks: () => [] } as unknown as MediaStream);
    detector.script = [{ pose: "stand", frames: 60 }, { pose: "squat", frames: 25 }, { pose: "stand", frames: 400 }];

    const { user } = renderRoute("/postura/sentadilla", { me: ME });
    await user.click(await screen.findByRole("button", { name: "Activar cámara" }, { timeout: 8000 }));
    const toggle = await screen.findByRole("switch", { name: "Correcciones por voz" });
    await user.click(toggle);
    voice.speak.mockClear();

    await waitFor(() => expect(screen.getByText("1 repetición")).toBeInTheDocument(), { timeout: 8000 });
    expect(voice.speak).not.toHaveBeenCalled();
  }, 30_000);

  it("un ejercicio sin perfil muestra cómo volver a la lista", async () => {
    renderRoute("/postura/press-banca", { me: ME });
    expect(await screen.findByRole("heading", { name: "Ejercicio no disponible" }, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver ejercicios disponibles" })).toHaveAttribute("href", "/postura");
  });
});
