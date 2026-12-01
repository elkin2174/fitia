import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PoseLandmark } from "../../features/challenges/pose/pullUpCounter";
import type { ChallengeAttemptResult, ChallengeSummary } from "../../shared/api/types";
import { ME } from "../fixtures";
import { renderRoute } from "../render";
import { API, http, ok, sent, server } from "../server";

/**
 * HU 17 — Reto de dominadas. jsdom no tiene cámara, WebGL ni MediaRecorder, así que se simulan
 * la cámara, el detector de pose (con un guion de poses) y la grabación. El conteo real
 * (pullUpCounter) y la página sí son los de producción.
 */

const camera = vi.hoisted(() => ({ open: vi.fn() }));
const detector = vi.hoisted(() => ({ frames: 0, script: [] as Array<"hang" | "top">, close: vi.fn() }));

vi.mock("../../features/challenges/camera", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../features/challenges/camera")>();
  return { ...actual, openCamera: camera.open, stopCamera: vi.fn() };
});

vi.mock("../../features/challenges/timing", () => ({ COUNTDOWN_SECONDS: 0 }));

vi.mock("../../features/challenges/recorder", () => ({
  extensionFor: () => "webm",
  startCanvasRecording: () => ({ stop: () => Promise.resolve(new Blob(["video"], { type: "video/webm" })) }),
}));

vi.mock("../../features/challenges/pose/poseDetector", () => ({
  loadPoseDetector: () =>
    Promise.resolve({
      detect: () => {
        const kind = detector.script[detector.frames] ?? "hang";
        detector.frames += 1;
        return pose(kind);
      },
      close: detector.close,
    }),
}));

/** Pose de frente colgado de la barra (manos en y = 0.2): "hang" brazos extendidos, "top" barbilla en la barra. */
function pose(kind: "hang" | "top"): PoseLandmark[] {
  const points: PoseLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  const left =
    kind === "hang"
      ? { wrist: [0.3, 0.2], elbow: [0.3, 0.4], shoulder: [0.3, 0.6], noseY: 0.55 }
      : { wrist: [0.3, 0.2], elbow: [0.18, 0.32], shoulder: [0.38, 0.25], noseY: 0.18 };
  const ids = [
    [15, 13, 11],
    [16, 14, 12],
  ] as const;
  ids.forEach(([wrist, elbow, shoulder], side) => {
    const at = ([x, y]: number[]) => ({ x: side ? 1 - x! : x!, y: y!, visibility: 0.9 });
    points[wrist] = at(left.wrist);
    points[elbow] = at(left.elbow);
    points[shoulder] = at(left.shoulder);
  });
  points[0] = { x: 0.5, y: left.noseY, visibility: 0.9 };
  return points;
}

const summary = (overrides: Partial<ChallengeSummary> = {}): ChallengeSummary => ({
  code: "pull_ups_60s",
  slug: "dominadas",
  title: "Dominadas en 60 segundos",
  description: "Haz todas las dominadas que puedas en un minuto. La cámara cuenta tus repeticiones.",
  exercise_id: "0652",
  duration_seconds: 60,
  max_reps: 100,
  best_reps: null,
  attempts_count: 0,
  recent_attempts: [],
  leaderboard_position: null,
  is_public_ranking: true,
  ...overrides,
});

beforeEach(() => {
  detector.frames = 0;
  detector.script = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  URL.createObjectURL = vi.fn(() => "blob:reto-dominadas");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  camera.open.mockReset();
});

describe("HU 17 — Reto de dominadas con visión artificial", () => {
  it("AC-17-1: la lista de retos muestra el reto de dominadas con el récord", async () => {
    server.use(http.get(`${API}/challenges`, () => ok({ items: [summary({ best_reps: 9, attempts_count: 3 })] })));

    renderRoute("/retos", { me: ME });

    expect(await screen.findByRole("heading", { name: "Dominadas en 60 segundos" })).toBeInTheDocument();
    expect(screen.getByText(/tu récord: 9 dominadas · 3 intentos/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Empezar reto" })).toHaveAttribute("href", "/retos/dominadas");
    expect(screen.getByRole("link", { name: /retos/i, current: "page" })).toBeInTheDocument();
  });

  it("AC-17-2: sin permiso de cámara se explica cómo activarla y se puede reintentar", async () => {
    const { CameraError } = await import("../../features/challenges/camera");
    camera.open.mockRejectedValue(new CameraError("denied"));
    server.use(http.get(`${API}/challenges/pull_ups_60s`, () => ok(summary())));

    const { user } = renderRoute("/retos/dominadas", { me: ME });
    await user.click(await screen.findByRole("button", { name: "Activar cámara" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/no diste permiso para usar la cámara/i);
    expect(screen.getByRole("button", { name: "Intentar de nuevo" })).toBeInTheDocument();
    expect(sent("POST", "/challenges/pull_ups_60s/attempts")).toHaveLength(0);
  });

  it("AC-17-3/4: cuenta las dominadas en vivo, guarda el intento y ofrece el video", async () => {
    camera.open.mockResolvedValue({ getTracks: () => [] } as unknown as MediaStream);
    const result: ChallengeAttemptResult = {
      attempt: { id: "a1", reps: 2, duration_seconds: 2, created_at: "2026-12-01T15:00:00Z" },
      best_reps: 2,
      previous_best_reps: null,
      is_new_record: true,
      points_awarded: 20,
      total_points: 20,
      level: 1,
    };
    server.use(
      http.get(`${API}/challenges/pull_ups_60s`, () => ok(summary({ duration_seconds: 2 }))),
      http.post(`${API}/challenges/pull_ups_60s/attempts`, () => ok(result, 201)),
    );

    const { user } = renderRoute("/retos/dominadas", { me: ME });
    await user.click(await screen.findByRole("button", { name: "Activar cámara" }));
    const start = await screen.findByRole("button", { name: "Empezar reto (2 s)" });

    // Guion desde que empieza el reto: colgado → arriba → colgado → arriba → colgado.
    detector.frames = 0;
    detector.script = [...Array(8).fill("hang"), ...Array(8).fill("top"), ...Array(8).fill("hang"), ...Array(8).fill("top")];
    await user.click(start);

    expect(await screen.findByRole("heading", { name: "Resultado" }, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => expect(sent("POST", "/challenges/pull_ups_60s/attempts")).toHaveLength(1));
    const [request] = sent("POST", "/challenges/pull_ups_60s/attempts");
    expect(request!.body).toEqual({ reps: 2, duration_seconds: 2 });
    expect(request!.headers["x-requested-with"]).toBe("fitia");

    expect(await screen.findByText("¡Nuevo récord personal!")).toBeInTheDocument();
    expect(screen.getByText("+20 pts · Nivel 1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver ranking del reto" })).toHaveAttribute("href", "/ranking?tab=dominadas");
    expect(await screen.findByRole("link", { name: "Descargar video" })).toHaveAttribute("href", "blob:reto-dominadas");
    expect(screen.getByRole("button", { name: "Intentar de nuevo" })).toBeInTheDocument();
  });
});
