import type { PoseLandmark } from "../challenges/pose/pullUpCounter";
import { isVisible, SKELETON } from "./geometry";
import { coachMessage, techniqueScore, type CoachState, type CoachTone } from "./postureCoach";
import type { PostureProfile } from "./profiles";

/**
 * Feedback visual de la corrección postural (HU 18): frame en espejo, esqueleto completo con
 * los segmentos del error activo en rojo (y el resto en verde si la técnica va bien), el ángulo
 * principal junto a la articulación, el panel de repeticiones/tiempo y técnica, y el mensaje actual.
 */
export interface PostureOverlayInfo {
  profile: PostureProfile;
  state: CoachState;
  landmarks: readonly PoseLandmark[] | null;
}

const COLORS = {
  panel: "rgba(16, 24, 40, 0.78)",
  bone: "rgba(255, 255, 255, 0.55)",
  good: "#22c55e",
  bad: "#ef4444",
  warn: "#f59e0b",
  joint: "#ffffff",
  muted: "rgba(255, 255, 255, 0.7)",
  white: "#ffffff",
};

const TONE_BG: Record<CoachTone, string> = {
  good: "rgba(22, 163, 74, 0.88)",
  bad: "rgba(220, 38, 38, 0.9)",
  warn: "rgba(217, 119, 6, 0.9)",
  idle: "rgba(16, 24, 40, 0.78)",
};

const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

export function drawPostureOverlay(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, info: PostureOverlayInfo): void {
  const { width: w, height: h } = ctx.canvas;
  const unit = Math.max(w, h) / 100;
  const { state, profile, landmarks } = info;

  ctx.save();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, w, h);
  ctx.restore();

  const px = (p: PoseLandmark) => [(1 - p.x) * w, p.y * h] as const;

  if (landmarks) {
    const side = state.analysis?.side ?? null;
    const bad = new Set<string>();
    if (side) {
      for (const code of state.confirmed) {
        for (const [a, b] of profile.issues[code]?.segments(side) ?? []) bad.add(key(a, b));
      }
    }
    const sideJoints = side ? new Set(Object.values(side).filter((v): v is number => typeof v === "number")) : null;
    const tracked = state.ready && state.confirmed.length === 0;

    ctx.lineCap = "round";
    for (const [a, b] of SKELETON) {
      const pa = landmarks[a];
      const pb = landmarks[b];
      if (!isVisible(pa) || !isVisible(pb)) continue;
      const isBad = bad.has(key(a, b));
      const onSide = sideJoints?.has(a) && sideJoints.has(b);
      ctx.strokeStyle = isBad ? COLORS.bad : tracked && onSide ? COLORS.good : COLORS.bone;
      ctx.lineWidth = unit * (isBad ? 1.4 : onSide ? 1 : 0.6);
      ctx.beginPath();
      ctx.moveTo(...px(pa));
      ctx.lineTo(...px(pb));
      ctx.stroke();
    }
    for (const index of sideJoints ?? []) {
      const p = landmarks[index];
      if (!isVisible(p)) continue;
      const [x, y] = px(p);
      ctx.fillStyle = COLORS.joint;
      ctx.beginPath();
      ctx.arc(x, y, unit * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    const joint = state.analysis?.metricJoint;
    const jointPoint = joint !== null && joint !== undefined ? landmarks[joint] : undefined;
    if (state.ready && state.metric !== null && isVisible(jointPoint)) {
      const [x, y] = px(jointPoint);
      drawText(ctx, `${Math.round(state.metric)}°`, x + unit * 2, y, unit * 3.2, COLORS.white, "left");
    }
  }

  // Panel superior: repeticiones (o segundos) y técnica.
  const panelH = unit * 15;
  ctx.fillStyle = COLORS.panel;
  roundRect(ctx, unit * 2, unit * 2, unit * 46, panelH, unit * 2);
  ctx.fill();
  const isHold = profile.kind === "hold";
  drawText(ctx, isHold ? "SEGUNDOS" : "REPS", unit * 5, unit * 6.5, unit * 2.6, COLORS.muted, "left");
  drawText(
    ctx,
    String(isHold ? Math.floor(state.goodMs / 1000) : state.reps),
    unit * 5,
    unit * 14,
    unit * 7.5,
    COLORS.white,
    "left",
  );
  const score = techniqueScore(state);
  drawText(ctx, "TÉCNICA", unit * 24, unit * 6.5, unit * 2.6, COLORS.muted, "left");
  drawText(
    ctx,
    score === null ? "—" : `${score}%`,
    unit * 24,
    unit * 13.5,
    unit * 5.5,
    score === null ? COLORS.white : score >= 80 ? COLORS.good : score >= 50 ? COLORS.warn : COLORS.bad,
    "left",
  );

  // Mensaje actual en la parte inferior.
  const message = coachMessage(state, profile);
  const size = unit * 3;
  ctx.font = `800 ${Math.round(size)}px system-ui, sans-serif`;
  const lines = wrap(ctx, message.text, w - unit * 10);
  const boxH = lines.length * size * 1.3 + unit * 3;
  ctx.fillStyle = TONE_BG[message.tone];
  roundRect(ctx, unit * 2, h - boxH - unit * 2, w - unit * 4, boxH, unit * 2);
  ctx.fill();
  lines.forEach((line, i) => {
    drawText(ctx, line, w / 2, h - boxH - unit * 2 + unit * 1.5 + size * (i + 1) * 1.15, size, COLORS.white, "center");
  });
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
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
