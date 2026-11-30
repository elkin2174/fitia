import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ExtractedRoutineResponse } from "../../shared/api/types";
import { ME } from "../fixtures";
import { pathOf, renderRoute } from "../render";
import { API, http, ok, server } from "../server";

const mockExtractedRoutine: ExtractedRoutineResponse = {
  title: "Rutina Funcional Torso y Pierna",
  description: "Circuito de fuerza y acondicionamiento extraído de video.",
  estimated_minutes: 25,
  source_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  exercises: [
    {
      name: "bodyweight squat",
      original_name: "Sentadillas libres",
      is_custom: false,
      exercise_id: "0514",
      sets: 3,
      reps: 12,
      work_seconds: null,
      rest_seconds: 60,
      technical_description: "Espalda recta y rodillas estables.",
      steps: ["Inicia de pie.", "Flexiona caderas y rodillas."],
      target: "upper legs",
      equipment: "body weight",
    },
    {
      name: "push-up",
      original_name: "Flexiones de pecho",
      is_custom: false,
      exercise_id: "0662",
      sets: 3,
      reps: 10,
      work_seconds: null,
      rest_seconds: 60,
      technical_description: "Codos a 45 grados del torso.",
      steps: ["En posición de plancha, desciende el pecho."],
      target: "chest",
      equipment: "body weight",
    },
    {
      name: "Salto tijera personalizado",
      original_name: "Salto tijera personalizado",
      is_custom: true,
      exercise_id: null,
      sets: 3,
      reps: 15,
      work_seconds: null,
      rest_seconds: 45,
      technical_description: "Coordinación de brazos y piernas.",
      steps: ["Salta abriendo piernas y brazos al mismo tiempo."],
      target: null,
      equipment: null,
    },
  ],
};

describe("HU 15 — Extracción y Previsualización de Rutinas desde Video", () => {
  it("muestra la rutina desglosada con badges de Verificado y Personalizado", async () => {
    renderRoute(
      {
        pathname: "/rutinas/previsualizacion",
        state: { routine: mockExtractedRoutine },
      },
      { me: ME }
    );

    // Título y duración estimada
    expect(await screen.findByDisplayValue("Rutina Funcional Torso y Pierna")).toBeInTheDocument();
    expect(screen.getByText(/~25 min estimados/i)).toBeInTheDocument();

    // Badges correspondientes
    expect(screen.getAllByText("Verificado")).toHaveLength(2);
    expect(screen.getByText("Personalizado")).toBeInTheDocument();

    // Nombres y subtítulos
    expect(screen.getByText("bodyweight squat")).toBeInTheDocument();
    expect(screen.getByText("En video: Sentadillas libres")).toBeInTheDocument();
    expect(screen.getByText("Salto tijera personalizado")).toBeInTheDocument();
  });

  it("permite ajustar tiempos y volumen por nivel con el Asistente IA", async () => {
    server.use(
      http.post(`${API}/routines/adjust-parameters`, () =>
        ok([
          {
            ...mockExtractedRoutine.exercises[0],
            sets: 4,
            reps: 15,
            rest_seconds: 45,
          },
          {
            ...mockExtractedRoutine.exercises[1],
            sets: 4,
            reps: 15,
            rest_seconds: 45,
          },
          {
            ...mockExtractedRoutine.exercises[2],
            sets: 4,
            reps: 15,
            rest_seconds: 45,
          },
        ])
      )
    );

    const { user } = renderRoute(
      {
        pathname: "/rutinas/previsualizacion",
        state: { routine: mockExtractedRoutine },
      },
      { me: ME }
    );

    expect(await screen.findByDisplayValue("Rutina Funcional Torso y Pierna")).toBeInTheDocument();

    // Seleccionar nivel Avanzado
    const advancedBtn = screen.getByRole("button", { name: "Avanzado" });
    await user.click(advancedBtn);

    // Clic en botón "Ajustar tiempos con IA"
    const aiBtn = screen.getByRole("button", { name: /ajustar tiempos con ia/i });
    await user.click(aiBtn);

    // Notificación de éxito y valores actualizados
    expect(await screen.findByText(/adaptados automáticamente para nivel Avanzado/i)).toBeInTheDocument();
    const setInputs = screen.getAllByRole("spinbutton");
    // El primer input numérico (series del primer ejercicio) debe tener 4
    expect(setInputs[0]).toHaveValue(4);
  });

  it("permite reordenar y eliminar ejercicios de la previsualización", async () => {
    const { user } = renderRoute(
      {
        pathname: "/rutinas/previsualizacion",
        state: { routine: mockExtractedRoutine },
      },
      { me: ME }
    );

    expect(await screen.findByDisplayValue("Rutina Funcional Torso y Pierna")).toBeInTheDocument();

    // Eliminar el último ejercicio
    const deleteButtons = screen.getAllByRole("button", { name: /eliminar ejercicio/i });
    expect(deleteButtons).toHaveLength(3);
    const deleteBtn = deleteButtons[2];
    expect(deleteBtn).toBeDefined();
    await user.click(deleteBtn!);

    // Ahora solo deben quedar 2 ejercicios
    expect(screen.getAllByRole("button", { name: /eliminar ejercicio/i })).toHaveLength(2);
    expect(screen.queryByText("Salto tijera personalizado")).not.toBeInTheDocument();
  });

  it("guarda la rutina en la base de datos y redirige al plan de entrenamiento", async () => {
    server.use(
      http.post(`${API}/routines/save`, () =>
        ok({
          plan_id: "12345678-1234-1234-1234-123456789012",
          plan_date: "2026-11-23",
          redirect_url: "/plan/dia/2026-11-23",
          exercise_count: 3,
          message: "Rutina guardada exitosamente",
        })
      )
    );

    const { user, router } = renderRoute(
      {
        pathname: "/rutinas/previsualizacion",
        state: { routine: mockExtractedRoutine },
      },
      { me: ME }
    );

    expect(await screen.findByDisplayValue("Rutina Funcional Torso y Pierna")).toBeInTheDocument();

    const saveBtn = screen.getByRole("button", { name: /guardar en mi plan/i });
    await user.click(saveBtn);

    // Redirección confirmada al endpoint del plan
    await waitFor(() => {
      expect(pathOf(router)).toBe("/plan/dia/2026-11-23");
    });
  });

  it("abre el modal de importación desde Inicio y valida URL vacía", async () => {
    server.use(
      http.get(`${API}/plan/current`, () =>
        ok({
          status: "ready",
          regenerating: false,
          week_start: "2026-11-23",
          start_date: "2026-11-23",
          generation_number: 1,
          outdated: false,
          can_regenerate: true,
          failure: null,
          days: [
            {
              date: "2026-11-23",
              weekday: 1,
              status: "training",
              title: "Día de Fuerza",
              estimated_minutes: 30,
            },
          ],
        })
      )
    );

    const { user } = renderRoute("/inicio", { me: ME });

    const openImportBtn = await screen.findByRole("button", { name: /importar video/i });
    await user.click(openImportBtn);

    // Modal abierto
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /importar rutina desde video/i })).toBeInTheDocument();

    // Intentar analizar con campo vacío
    const analyzeBtn = screen.getByRole("button", { name: "Analizar Rutina" });
    expect(analyzeBtn).toBeDisabled();
  });
});
