import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ME, PROFILE } from "../fixtures";
import { pathOf, renderRoute } from "../render";
import { API, http, ok, sent, server } from "../server";

const ITEMS = [
  { position: 1, nickname: "Gacela", points: 120, level: 3 },
  { position: 2, nickname: "Pantera", points: 90, level: 2 },
  { position: 3, nickname: "Cóndor", points: 60, level: 2 },
  { position: 4, nickname: "Tortuga", points: 10, level: 1 },
];

describe("ranking público", () => {
  it("es público: sin sesión muestra el podio y la lista, sin consultar el perfil", async () => {
    server.use(http.get(`${API}/ranking`, () => ok({ items: ITEMS })));
    renderRoute("/ranking");
    expect(await screen.findByRole("list", { name: "Podio" })).toBeInTheDocument();
    expect(screen.getByText("Gacela")).toBeInTheDocument();
    expect(screen.getByText("Tortuga")).toBeInTheDocument();
    expect(sent("GET", "/profile")).toHaveLength(0);
  });

  it("con sesión y oculto, explica que solo él ve su posición", async () => {
    server.use(
      http.get(`${API}/ranking`, () => ok({ items: [] })),
      http.get(`${API}/profile`, () => ok({ profile: { ...PROFILE, is_public_ranking: false, ranking_position: 7, points: 15 } })),
    );
    renderRoute("/ranking", { me: ME });
    expect(await screen.findByText(/Estás oculto del ranking público/)).toBeInTheDocument();
    expect(screen.getByText("#7")).toBeInTheDocument();
    expect(screen.getByText("El ranking está por arrancar")).toBeInTheDocument();
  });
});

const LEADERBOARD = {
  code: "pull_ups_60s",
  title: "Dominadas en 60 segundos",
  items: [
    { position: 1, nickname: "Gacela", best_reps: 18, level: 2 },
    { position: 2, nickname: "Cóndor", best_reps: 15, level: 2 },
    { position: 3, nickname: "Tortuga", best_reps: 11, level: 1 },
    { position: 4, nickname: "Pantera", best_reps: 9, level: 1 },
  ],
};

const MY_CHALLENGE = {
  code: "pull_ups_60s",
  slug: "dominadas",
  title: "Dominadas en 60 segundos",
  description: "",
  exercise_id: "0652",
  duration_seconds: 60,
  max_reps: 100,
  best_reps: 9,
  attempts_count: 2,
  recent_attempts: [],
  leaderboard_position: 4,
  is_public_ranking: true,
};

describe("HU 17 — ranking del reto de dominadas (AC-17-8)", () => {
  it("la pestaña Dominadas muestra las mejores marcas y deja la URL compartible", async () => {
    server.use(
      http.get(`${API}/ranking`, () => ok({ items: ITEMS })),
      http.get(`${API}/challenges/pull_ups_60s/leaderboard`, () => ok(LEADERBOARD)),
    );
    const { user, router } = renderRoute("/ranking");

    expect(await screen.findByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("tab", { name: "Dominadas" }));

    expect(screen.getByRole("tab", { name: "Dominadas" })).toHaveAttribute("aria-selected", "true");
    const podium = await screen.findByRole("list", { name: "Podio" });
    expect(within(podium).getByText("18 dominadas")).toBeInTheDocument();
    expect(screen.getByText("9 dominadas")).toBeInTheDocument();
    expect(pathOf(router)).toBe("/ranking?tab=dominadas");
    expect(sent("GET", "/challenges/pull_ups_60s")).toHaveLength(0); // visitante: sin datos propios
  });

  it("con sesión, ?tab=dominadas abre la pestaña con tu marca y resalta tu fila", async () => {
    server.use(
      http.get(`${API}/challenges/pull_ups_60s/leaderboard`, () => ok(LEADERBOARD)),
      http.get(`${API}/challenges/pull_ups_60s`, () => ok(MY_CHALLENGE)),
    );
    renderRoute("/ranking?tab=dominadas", { me: ME });

    expect(await screen.findByText("Tu marca:")).toBeInTheDocument();
    expect(screen.getByText(/posición #4 en el reto/i)).toBeInTheDocument();
    const rest = await screen.findByRole("list", { name: "Resto del ranking del reto" });
    expect(within(rest).getByText("Pantera").closest("li")).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("link", { name: "Superar mi marca" })).toHaveAttribute("href", "/retos/dominadas");
    expect(sent("GET", "/ranking")).toHaveLength(0); // solo se consulta la pestaña visible
  });

  it("sin marcas, invita a hacer el reto", async () => {
    server.use(
      http.get(`${API}/challenges/pull_ups_60s/leaderboard`, () => ok({ ...LEADERBOARD, items: [] })),
      http.get(`${API}/challenges/pull_ups_60s`, () =>
        ok({ ...MY_CHALLENGE, best_reps: null, attempts_count: 0, leaderboard_position: null }),
      ),
    );
    renderRoute("/ranking?tab=dominadas", { me: ME });

    expect(await screen.findByText("Nadie ha hecho el reto todavía")).toBeInTheDocument();
    expect(await screen.findByText("Aún no tienes marca en este reto")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Hacer el reto" })[0]).toHaveAttribute("href", "/retos/dominadas");
  });
});
