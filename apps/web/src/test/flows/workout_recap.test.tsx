import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { RecapResponse } from "../../shared/api/types";
import { ME } from "../fixtures";
import { pathOf, renderRoute } from "../render";
import { API, http, ok, server } from "../server";

const mockRecap: RecapResponse = {
  metrics: {
    scope: "week",
    period_label: "Semana del 30/11/2026",
    plan_date: null,
    day_title: null,
    nickname: "CamilaFit",
    level: 3,
    points: 420,
    ranking_position: 5,
    goal: "gain_muscle",
    fitness_level: "intermediate",
    training_days_count: 4,
    total_minutes: 165,
    total_exercises: 16,
    total_sets: 52,
    total_reps: 540,
    top_muscles: ["Pecho", "Espalda", "Piernas"],
    plans_count: 2,
    weight_kg: 64.0,
    weight_delta_kg: -1.5,
  },
  motivational_quote: "La constancia convierte el esfuerzo de hoy en la fuerza de mañana.",
  quote_source: "ai",
};

describe("HU 16 — Resúmenes visuales compartibles (Workout Recaps)", () => {
  it("muestra las métricas del usuario, la tarjeta SVG y la frase motivacional", async () => {
    server.use(http.get(`${API}/recap`, () => ok(mockRecap)));

    renderRoute("/resumen", { me: ME });

    expect(await screen.findByRole("heading", { name: /tu workout recap/i })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /tarjeta resumen de camilafit/i })).toBeInTheDocument();
    expect(screen.getByText(/165/)).toBeInTheDocument();
    expect(screen.getByText(/la constancia convierte/i)).toBeInTheDocument();
  });

  it("permite cambiar entre las 4 plantillas visuales", async () => {
    server.use(http.get(`${API}/recap`, () => ok(mockRecap)));

    const { user } = renderRoute("/resumen", { me: ME });

    const darkBtn = await screen.findByRole("radio", { name: /nocturno pro/i });
    const univalleBtn = screen.getByRole("radio", { name: /orgullo univalle/i });
    const minimalBtn = screen.getByRole("radio", { name: /minimalista/i });
    const energeticBtn = screen.getByRole("radio", { name: /energía fitia/i });

    expect(energeticBtn).toHaveAttribute("aria-checked", "true");

    await user.click(darkBtn);
    expect(darkBtn).toHaveAttribute("aria-checked", "true");
    expect(energeticBtn).toHaveAttribute("aria-checked", "false");

    await user.click(univalleBtn);
    expect(univalleBtn).toHaveAttribute("aria-checked", "true");

    await user.click(minimalBtn);
    expect(minimalBtn).toHaveAttribute("aria-checked", "true");
  });

  it("permite regenerar la frase motivacional con IA según el tono elegido", async () => {
    server.use(
      http.get(`${API}/recap`, () => ok(mockRecap)),
      http.post(`${API}/recap/quote`, async ({ request }) => {
        const body = (await request.json()) as { tone: string };
        return ok({
          motivational_quote: `Tono ${body.tone}: ¡Nadie te frena esta semana!`,
          quote_source: "ai",
        });
      })
    );

    const { user } = renderRoute("/resumen", { me: ME });

    expect(await screen.findByRole("heading", { name: /tu workout recap/i })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Frase IA" }));
    const compBtn = screen.getByRole("button", { name: "Competitivo" });
    await user.click(compBtn);

    const regenBtn = screen.getByRole("button", { name: /nueva frase con ia/i });
    await user.click(regenBtn);

    expect(await screen.findByText(/tono competitivo: ¡nadie te frena esta semana!/i)).toBeInTheDocument();
  });

  it("navega al resumen compartible desde el perfil", async () => {
    server.use(
      http.get(`${API}/profile`, () =>
        ok({
          profile: {
            goal: "gain_muscle",
            term_weeks: 12,
            fitness_level: "intermediate",
            session_minutes: 45,
            training_days: [1, 3, 5],
            has_machine_access: true,
            weight_kg: 64,
            height_cm: 168,
            physical_updated_at: null,
            is_public_ranking: true,
            points: 420,
            level: 3,
            ranking_position: 5,
            updated_at: "2026-11-30T12:00:00Z",
          },
        })
      ),
      http.get(`${API}/recap`, () => ok(mockRecap))
    );

    const { user, router } = renderRoute("/perfil", { me: ME });

    const recapLink = await screen.findByRole("link", { name: /crear resumen compartible/i });
    await user.click(recapLink);

    await waitFor(() => {
      expect(pathOf(router)).toBe("/resumen");
    });
  });

  it("guarda temporalmente estilos generados con IA y permite prompt personalizado", async () => {
    sessionStorage.clear();
    let calls = 0;
    server.use(
      http.get(`${API}/recap`, () => ok(mockRecap)),
      http.post(`${API}/recap/image`, async ({ request }) => {
        calls += 1;
        const body = (await request.json()) as { style: string; custom_prompt?: string };
        return ok({
          image_data_url: `data:image/png;base64,${body.style.toUpperCase()}`,
          style: body.style,
          image_source: "ai",
        });
      })
    );

    const { user } = renderRoute("/resumen", { me: ME });

    expect(await screen.findByRole("heading", { name: /tu workout recap/i })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Estilo IA" }));

    // 1. Generar Cyberpunk
    await user.click(screen.getByRole("button", { name: /cyberpunk/i }));
    await user.click(screen.getByRole("button", { name: /generar fondo con ia/i }));
    expect(await screen.findByText(/arte gemini ia/i)).toBeInTheDocument();
    expect(calls).toBe(1);

    // 2. Quitar fondo y volver a seleccionar Cyberpunk: debe restaurar desde caché sin llamar a la API
    await user.click(screen.getByRole("button", { name: /quitar fondo ia/i }));
    expect(screen.queryByText(/arte gemini ia/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /cyberpunk/i }));
    expect(await screen.findByText(/arte gemini ia/i)).toBeInTheDocument();
    expect(calls).toBe(1);

    // 3. Generar fondo personalizado con prompt
    await user.click(screen.getByRole("button", { name: /personalizado/i }));
    const promptInput = screen.getByLabelText(/describe tu fondo personalizado/i);
    await user.type(promptInput, "Montañas al amanecer");
    await user.click(screen.getByRole("button", { name: /generar fondo con ia/i }));

    await waitFor(() => {
      expect(calls).toBe(2);
    });
  });
});
