/**
 * Grabación opcional del reto: se graba el canvas (video + esqueleto + contador) con MediaRecorder.
 * Todo ocurre en el navegador; el archivo solo se descarga si el estudiante lo pide.
 */
export interface CanvasRecording {
  stop(): Promise<Blob | null>;
}

const MIME_CANDIDATES = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];

export function pickRecorderMimeType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

export function extensionFor(mimeType: string): "mp4" | "webm" {
  return mimeType.startsWith("video/mp4") ? "mp4" : "webm";
}

/** Empieza a grabar el canvas; devuelve null si el navegador no lo soporta (el reto sigue sin grabación). */
export function startCanvasRecording(canvas: HTMLCanvasElement, fps = 30): CanvasRecording | null {
  const mimeType = pickRecorderMimeType();
  if (!mimeType || typeof canvas.captureStream !== "function") return null;
  try {
    const stream = canvas.captureStream(fps);
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.start(1000);
    return {
      stop: () =>
        new Promise<Blob | null>((resolve) => {
          if (recorder.state === "inactive") {
            resolve(chunks.length ? new Blob(chunks, { type: mimeType }) : null);
            return;
          }
          recorder.onstop = () => {
            stream.getTracks().forEach((track) => track.stop());
            resolve(chunks.length ? new Blob(chunks, { type: mimeType }) : null);
          };
          recorder.stop();
        }),
    };
  } catch {
    return null;
  }
}
