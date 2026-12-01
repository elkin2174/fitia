import type { PoseLandmark } from "./pullUpCounter";

/**
 * Envoltorio de MediaPipe PoseLandmarker (el mismo modelo "lite" del prototipo en Python),
 * ejecutado en el navegador con WebAssembly/WebGL. Ningún frame sale del dispositivo.
 * La librería se importa de forma dinámica: solo se descarga al abrir el reto.
 */
export interface PoseDetector {
  /** Landmarks de la persona detectada en el frame actual, o null si no hay nadie (o el video no está listo). */
  detect(video: HTMLVideoElement, timestampMs: number): PoseLandmark[] | null;
  close(): void;
}

/** Debe coincidir con la versión de @mediapipe/tasks-vision en package.json (los binarios WASM van con la librería). */
const MEDIAPIPE_VERSION = "1.2.3";
const WASM_BASE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
export const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

export async function loadPoseDetector(): Promise<PoseDetector> {
  const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(WASM_BASE_URL);
  const create = (delegate: "GPU" | "CPU") =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate },
      runningMode: "VIDEO",
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });

  let landmarker: Awaited<ReturnType<typeof create>>;
  try {
    landmarker = await create("GPU");
  } catch {
    landmarker = await create("CPU"); // equipos sin WebGL2
  }

  let lastTimestamp = -1;
  return {
    detect(video, timestampMs) {
      if (video.readyState < 2 || video.videoWidth === 0) return null;
      // MediaPipe exige timestamps estrictamente crecientes en modo VIDEO.
      const timestamp = Math.max(Math.round(timestampMs), lastTimestamp + 1);
      lastTimestamp = timestamp;
      const result = landmarker.detectForVideo(video, timestamp);
      return result.landmarks[0] ?? null;
    },
    close() {
      landmarker.close();
    },
  };
}
