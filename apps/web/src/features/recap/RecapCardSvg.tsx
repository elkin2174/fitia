import { forwardRef } from "react";
import type { RecapMetrics } from "../../shared/api/types";

export type RecapTemplateId = "energetic" | "dark_pro" | "minimal" | "univalle";

export interface RecapTemplateMeta {
  id: RecapTemplateId;
  name: string;
  description: string;
  swatch: string;
}

export const RECAP_TEMPLATES: RecapTemplateMeta[] = [
  {
    id: "energetic",
    name: "Energía FITIA",
    description: "Degradado coral vibrante",
    swatch: "linear-gradient(135deg, #FF5A36, #FF8A3D)",
  },
  {
    id: "dark_pro",
    name: "Nocturno Pro",
    description: "Obsidiana con acento neón",
    swatch: "linear-gradient(135deg, #0F172A, #22C55E)",
  },
  {
    id: "minimal",
    name: "Minimalista",
    description: "Editorial limpio y claro",
    swatch: "linear-gradient(135deg, #FAF8F5, #E2E8F0)",
  },
  {
    id: "univalle",
    name: "Orgullo Univalle",
    description: "Carmesí y dorado universitario",
    swatch: "linear-gradient(135deg, #7F1D1D, #FBBF24)",
  },
];

interface ThemePalette {
  bgStart: string;
  bgEnd: string;
  accent: string;
  accentSoft: string;
  cardBg: string;
  cardBorder: string;
  ink: string;
  inkMuted: string;
  pillBg: string;
  pillText: string;
  quoteBg: string;
}

const PALETTES: Record<RecapTemplateId, ThemePalette> = {
  energetic: {
    bgStart: "#FF5A36",
    bgEnd: "#FF8F3F",
    accent: "#FFFFFF",
    accentSoft: "rgba(255,255,255,0.18)",
    cardBg: "rgba(255,255,255,0.16)",
    cardBorder: "rgba(255,255,255,0.28)",
    ink: "#FFFFFF",
    inkMuted: "rgba(255,255,255,0.85)",
    pillBg: "#FFFFFF",
    pillText: "#C83E1D",
    quoteBg: "rgba(17,24,39,0.22)",
  },
  dark_pro: {
    bgStart: "#0B1120",
    bgEnd: "#1E293B",
    accent: "#4ADE80",
    accentSoft: "rgba(74,222,128,0.14)",
    cardBg: "rgba(255,255,255,0.06)",
    cardBorder: "rgba(74,222,128,0.28)",
    ink: "#F8FAFC",
    inkMuted: "#94A3B8",
    pillBg: "#4ADE80",
    pillText: "#052E16",
    quoteBg: "rgba(74,222,128,0.10)",
  },
  minimal: {
    bgStart: "#FAF8F5",
    bgEnd: "#F1EFEA",
    accent: "#D94E28",
    accentSoft: "rgba(217,78,40,0.10)",
    cardBg: "#FFFFFF",
    cardBorder: "#E2DFD7",
    ink: "#18181B",
    inkMuted: "#52525B",
    pillBg: "#18181B",
    pillText: "#FFFFFF",
    quoteBg: "#FFFFFF",
  },
  univalle: {
    bgStart: "#6E0E17",
    bgEnd: "#B91C1C",
    accent: "#FBBF24",
    accentSoft: "rgba(251,191,36,0.18)",
    cardBg: "rgba(0,0,0,0.24)",
    cardBorder: "rgba(251,191,36,0.38)",
    ink: "#FFFFFF",
    inkMuted: "rgba(255,255,255,0.85)",
    pillBg: "#FBBF24",
    pillText: "#450A0A",
    quoteBg: "rgba(0,0,0,0.28)",
  },
};

function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

interface RecapCardSvgProps {
  metrics: RecapMetrics;
  quote: string;
  template: RecapTemplateId;
  aiBackgroundUrl?: string | null;
  className?: string;
}

export const RecapCardSvg = forwardRef<SVGSVGElement, RecapCardSvgProps>(
  function RecapCardSvg({ metrics, quote, template, aiBackgroundUrl, className }, ref) {
    // Si hay un fondo generado por IA, forzamos alto contraste claro sobre velo oscuro
    const p: ThemePalette = aiBackgroundUrl
      ? {
          bgStart: "#0B1120",
          bgEnd: "#0F172A",
          accent: "#FDE047",
          accentSoft: "rgba(255,255,255,0.10)",
          cardBg: "rgba(15,23,42,0.62)",
          cardBorder: "rgba(255,255,255,0.28)",
          ink: "#FFFFFF",
          inkMuted: "rgba(241,245,249,0.88)",
          pillBg: "#FFFFFF",
          pillText: "#0F172A",
          quoteBg: "rgba(15,23,42,0.72)",
        }
      : PALETTES[template];
    const gradId = `fitia-recap-bg-${template}`;

    const fourthTile =
      metrics.scope === "day"
        ? { label: "REPETICIONES", value: String(metrics.total_reps || metrics.total_sets * 10) }
        : { label: "DÍAS ACTIVOS", value: String(metrics.training_days_count) };

    const tiles = [
      { label: "MINUTOS", value: String(metrics.total_minutes) },
      { label: "EJERCICIOS", value: String(metrics.total_exercises) },
      { label: "SERIES", value: String(metrics.total_sets) },
      fourthTile,
    ];

    const quoteLines = wrapText(`“${quote}”`, 40, 4);
    const headline =
      metrics.scope === "day" && metrics.day_title
        ? metrics.day_title
        : metrics.scope === "day"
          ? "Entrenamiento del día"
          : "Resumen semanal";

    const musclesText =
      metrics.top_muscles.length > 0
        ? metrics.top_muscles.slice(0, 3).join(" · ")
        : "Cuerpo completo";

    const subStats = [
      `Nivel ${metrics.level}`,
      `${metrics.points} pts`,
      metrics.ranking_position ? `Top #${metrics.ranking_position}` : null,
      metrics.weight_delta_kg !== null
        ? `${metrics.weight_delta_kg > 0 ? "+" : ""}${metrics.weight_delta_kg} kg`
        : null,
    ]
      .filter(Boolean)
      .join("  •  ");

    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 540 675"
        role="img"
        aria-label={`Tarjeta resumen de ${metrics.nickname}: ${headline}`}
        className={className}
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={p.bgStart} />
            <stop offset="100%" stopColor={p.bgEnd} />
          </linearGradient>
          <clipPath id="fitia-recap-clip">
            <rect width="540" height="675" rx="28" />
          </clipPath>
        </defs>

        {/* Fondo principal (arte IA o degradado de plantilla) */}
        {aiBackgroundUrl ? (
          <g clipPath="url(#fitia-recap-clip)">
            <image
              href={aiBackgroundUrl}
              x="0"
              y="0"
              width="540"
              height="675"
              preserveAspectRatio="xMidYMid slice"
            />
            <rect width="540" height="675" fill="rgba(9, 13, 22, 0.42)" />
          </g>
        ) : (
          <rect width="540" height="675" rx="28" fill={`url(#${gradId})`} />
        )}

        {/* Decoración geométrica sutil */}
        <circle cx="485" cy="55" r="110" fill={p.accentSoft} />
        <circle cx="55" cy="625" r="85" fill={p.accentSoft} />

        {/* Marco fino en plantilla minimalista */}
        {template === "minimal" && (
          <rect
            x="16"
            y="16"
            width="508"
            height="643"
            rx="20"
            fill="none"
            stroke={p.cardBorder}
            strokeWidth="2"
          />
        )}

        {/* Cabecera: Marca + Badge de alcance */}
        <text
          x="36"
          y="58"
          fill={p.ink}
          fontSize="20"
          fontWeight="900"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing="1.5"
        >
          FITIA
        </text>
        <rect x="332" y="34" width="172" height="32" rx="16" fill={p.pillBg} />
        <text
          x="418"
          y="55"
          textAnchor="middle"
          fill={p.pillText}
          fontSize="11"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing="0.8"
        >
          {metrics.scope === "day" ? "WORKOUT RECAP" : "WEEKLY RECAP"}
        </text>

        {/* Periodo y Título */}
        <text
          x="36"
          y="108"
          fill={p.inkMuted}
          fontSize="13"
          fontWeight="700"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing="0.8"
        >
          {metrics.period_label.toUpperCase()}
        </text>
        <text
          x="36"
          y="148"
          fill={p.ink}
          fontSize="30"
          fontWeight="900"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          {headline.length > 26 ? `${headline.slice(0, 25)}…` : headline}
        </text>

        {/* Identidad y gamificación */}
        <text
          x="36"
          y="182"
          fill={p.accent}
          fontSize="15"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          @{metrics.nickname}
        </text>
        <text
          x="36"
          y="206"
          fill={p.inkMuted}
          fontSize="13"
          fontWeight="600"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          {subStats}
        </text>

        {/* Grid 2x2 de métricas clave */}
        {tiles.map((tile, idx) => {
          const col = idx % 2;
          const row = Math.floor(idx / 2);
          const x = 36 + col * 240;
          const y = 234 + row * 124;
          return (
            <g key={tile.label}>
              <rect
                x={x}
                y={y}
                width="228"
                height="110"
                rx="18"
                fill={p.cardBg}
                stroke={p.cardBorder}
                strokeWidth="1.5"
              />
              <text
                x={x + 20}
                y={y + 34}
                fill={p.inkMuted}
                fontSize="11"
                fontWeight="800"
                fontFamily="system-ui, -apple-system, sans-serif"
                letterSpacing="1"
              >
                {tile.label}
              </text>
              <text
                x={x + 20}
                y={y + 84}
                fill={p.ink}
                fontSize="44"
                fontWeight="900"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {tile.value}
              </text>
            </g>
          );
        })}

        {/* Foco muscular */}
        <rect
          x="36"
          y="490"
          width="468"
          height="40"
          rx="12"
          fill={p.cardBg}
          stroke={p.cardBorder}
          strokeWidth="1"
        />
        <text
          x="52"
          y="515"
          fill={p.inkMuted}
          fontSize="12"
          fontWeight="700"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          FOCO:
        </text>
        <text
          x="102"
          y="515"
          fill={p.ink}
          fontSize="13"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          {musclesText}
        </text>

        {/* Caja de frase motivacional generada con IA */}
        <rect
          x="36"
          y="546"
          width="468"
          height="96"
          rx="16"
          fill={p.quoteBg}
          stroke={p.cardBorder}
          strokeWidth="1"
        />
        <text
          x="54"
          y="574"
          fill={p.ink}
          fontSize="15"
          fontWeight="700"
          fontStyle="italic"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          {quoteLines.map((line, i) => (
            <tspan key={i} x="54" dy={i === 0 ? 0 : 20}>
              {line}
            </tspan>
          ))}
        </text>

        {/* Pie de tarjeta */}
        <text
          x="270"
          y="660"
          textAnchor="middle"
          fill={p.inkMuted}
          fontSize="10"
          fontWeight="700"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing="0.8"
        >
          GENERADO CON IA · FITIA UNIVALLE
        </text>
      </svg>
    );
  }
);

export async function svgElementToPngBlob(svg: SVGSVGElement): Promise<Blob> {
  const serializer = new XMLSerializer();
  const svgStr = serializer.serializeToString(svg);
  const svgBlob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("No se pudo renderizar la imagen del resumen."));
      image.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D no disponible.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("No se pudo exportar el PNG."))),
        "image/png"
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
