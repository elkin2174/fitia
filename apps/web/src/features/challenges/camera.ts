/** Acceso a la cámara frontal (HU 17). Solo video: el reto no necesita micrófono. */
export async function openCamera(): Promise<MediaStream> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new CameraError("unsupported");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    });
  } catch (error) {
    const name = error instanceof DOMException || error instanceof Error ? error.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") throw new CameraError("denied");
    if (name === "NotFoundError" || name === "OverconstrainedError") throw new CameraError("not_found");
    if (name === "NotReadableError") throw new CameraError("busy");
    throw new CameraError("unknown");
  }
}

export function stopCamera(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

export type CameraErrorCode = "unsupported" | "denied" | "not_found" | "busy" | "unknown";

const MESSAGES: Record<CameraErrorCode, string> = {
  unsupported: "Tu navegador no permite usar la cámara aquí. Abre FITIA en Chrome, Edge o Safari actualizados (con https).",
  denied: "No diste permiso para usar la cámara. Actívalo en la configuración del navegador para este sitio e inténtalo de nuevo.",
  not_found: "No encontramos una cámara en este dispositivo.",
  busy: "La cámara está siendo usada por otra aplicación. Ciérrala e inténtalo de nuevo.",
  unknown: "No pudimos abrir la cámara. Inténtalo de nuevo.",
};

export class CameraError extends Error {
  readonly code: CameraErrorCode;

  constructor(code: CameraErrorCode) {
    super(MESSAGES[code]);
    this.name = "CameraError";
    this.code = code;
  }
}
