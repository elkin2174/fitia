import { ARMS, LANDMARK, PULL_UP_THRESHOLDS, visibleArms, type PoseLandmark, type PullUpState } from "./pullUpCounter";

/**
 * Dibuja en el canvas el frame de la cámara (en espejo, como un selfie), el esqueleto de los brazos
 * y el panel con repeticiones, etapa y tiempo. Es el equivalente a cv2.line/circle/putText del prototipo.
 * Lo que se dibuja aquí es también lo que queda en el video descargable.
 */
export interface OverlayInfo {
  state: PullUpState;
  landmarks: readonly PoseLandmark[] | null;
  /** Segundos restantes del reto, o null fuera del reto. */
  secondsLeft: number | null;
  /** Número grande en el centro (cuenta regresiva o "¡YA!"). */
  banner: string | null;
}

const COLORS = {
  panel: "rgba(16, 24, 40, 0.78)",
  accent: "#3b82f6",
  bone: "rgb(66, 117, 245)",
  joint: "rgb(230, 66, 245)",
  ok: "#22c55e",
  muted: "rgba(255, 255, 255, 0.7)",
  white: "#ffffff",
};

const STAGE_LABEL: Record<PullUpState["stage"], string> = {
  waiting: "CUÉLGATE",
  down: "ABAJO",
  up: "ARRIBA",
};

export function drawOverlay(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, info: OverlayInfo): void {
  const { width: w, height: h } = ctx.canvas;
  const unit = Math.max(w, h) / 100;

  // Frame en espejo.
  ctx.save();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, w, h);
  ctx.restore();

  const px = (p: PoseLandmark) => [(1 - p.x) * w, p.y * h] as const;

  if (info.landmarks) {
    const arms = visibleArms(info.landmarks);
    ctx.lineCap = "round";

    // Línea de la "barra" a la altura de las manos.
    if (arms.length > 0) {
      const wristY = (arms.reduce((sum, arm) => sum + info.landmarks![arm.wrist]!.y, 0) / arms.length) * h;
      ctx.setLineDash([unit * 1.5, unit]);
      ctx.strokeStyle = COLORS.muted;
      ctx.lineWidth = unit * 0.4;
      ctx.beginPath();
      ctx.moveTo(0, wristY);
      ctx.lineTo(w, wristY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    for (const arm of ARMS) {
      if (!arms.includes(arm)) continue;
      const [s, e, wr] = [arm.shoulder, arm.elbow, arm.wrist].map((i) => px(info.landmarks![i]!));
      ctx.strokeStyle = COLORS.bone;
      ctx.lineWidth = unit * 0.9;
      ctx.beginPath();
      ctx.moveTo(...s!);
      ctx.lineTo(...e!);
      ctx.lineTo(...wr!);
      ctx.stroke();
      for (const point of [s, e, wr]) {
        ctx.fillStyle = COLORS.joint;
        ctx.beginPath();
        ctx.arc(point![0], point![1], unit * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const nose = info.landmarks[LANDMARK.NOSE];
    if (nose && (nose.visibility ?? 1) >= PULL_UP_THRESHOLDS.minVisibility) {
      const [x, y] = px(nose);
      ctx.fillStyle = info.state.chinOverBar ? COLORS.ok : COLORS.white;
      ctx.beginPath();
      ctx.arc(x, y, unit * 1.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ángulo del codo junto al primer brazo visible (como en el prototipo).
    const first = arms[0];
    if (first && info.state.angle !== null) {
      const [x, y] = px(info.landmarks[first.elbow]!);
      drawText(ctx, `${Math.round(info.state.angle)}°`, x + unit * 2, y, unit * 3.2, COLORS.white, "left");
    }
  }

  // Panel superior: REPS y ETAPA.
  const panelH = unit * 15;
  ctx.fillStyle = COLORS.panel;
  roundRect(ctx, unit * 2, unit * 2, unit * 46, panelH, unit * 2);
  ctx.fill();
  drawText(ctx, "REPS", unit * 5, unit * 6.5, unit * 2.6, COLORS.muted, "left");
  drawText(ctx, String(info.state.reps), unit * 5, unit * 14, unit * 7.5, COLORS.white, "left");
  drawText(ctx, "ETAPA", unit * 21, unit * 6.5, unit * 2.6, COLORS.muted, "left");
  drawText(ctx, STAGE_LABEL[info.state.stage], unit * 21, unit * 13, unit * 4.4, COLORS.white, "left");

  // Tiempo restante.
  if (info.secondsLeft !== null) {
    ctx.fillStyle = COLORS.panel;
    roundRect(ctx, w - unit * 20, unit * 2, unit * 18, panelH, unit * 2);
    ctx.fill();
    drawText(ctx, "TIEMPO", w - unit * 11, unit * 6.5, unit * 2.6, COLORS.muted, "center");
    drawText(ctx, `${info.secondsLeft}s`, w - unit * 11, unit * 14, unit * 6, info.secondsLeft <= 10 ? COLORS.accent : COLORS.white, "center");
  }

  if (!info.state.tracking) {
    drawText(ctx, "Que se vean tu cabeza, brazos y manos", w / 2, h - unit * 4, unit * 3.2, COLORS.white, "center");
  }

  if (info.banner) {
    drawText(ctx, info.banner, w / 2, h / 2 + unit * 8, unit * 24, COLORS.white, "center");
  }
}

function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  align: CanvasTextAlign,
): void {
  ctx.font = `800 ${Math.round(size)}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.lineWidth = Math.max(2, size / 8);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, width, height, radius);
  } else {
    ctx.rect(x, y, width, height);
  }
}
