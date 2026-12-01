import { useQuery } from "@tanstack/react-query";
import type { KeyboardEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { Page } from "../../app/AppLayout";
import { cx } from "../../shared/lib/cx";
import { useMe } from "../../shared/session/session";
import { ButtonLink } from "../../shared/ui/Button";
import { Card, EmptyState, ErrorState, PageSkeleton } from "../../shared/ui/Feedback";
import { PULL_UPS_CODE, challengeKey, challengesApi, leaderboardKey } from "../challenges/api";
import { formatReps } from "../challenges/ChallengeParts";
import { profileApi, profileKey } from "../profile/api";
import { rankingApi } from "./api";

type Tab = "general" | "dominadas";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "general", label: "General" },
  { id: "dominadas", label: "Dominadas" },
];

export function RankingPage() {
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("tab") === "dominadas" ? "dominadas" : "general";
  // Con sesión y diagnóstico se consultan los datos propios (sin redirigir si falla).
  const withProfile = Boolean(me.data?.onboarding_completed);

  function select(next: Tab) {
    setParams(next === "general" ? {} : { tab: next }, { replace: true });
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + 1) % TABS.length]!.id;
    select(next);
    document.getElementById(`ranking-tab-${next}`)?.focus();
  }

  return (
    <Page>
      <h1 className="text-3xl font-extrabold">Ranking</h1>
      <p className="mt-2 text-muted">Constancia que se nota. Cada récord en los retos suma puntos.</p>

      <div role="tablist" aria-label="Tipo de ranking" className="mt-6 grid grid-cols-2 gap-1 rounded-[var(--radius-control)] bg-surface-2 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`ranking-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`ranking-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => select(t.id)}
            onKeyDown={onTabKeyDown}
            className={cx(
              "min-h-11 rounded-[var(--radius-control)] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
              tab === t.id ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {me.data === null && (
        <p className="mt-4">
          <Link to="/registro" className="font-bold text-primary-text underline">
            Crea tu cuenta
          </Link>{" "}
          para aparecer en el ranking.
        </p>
      )}

      <div role="tabpanel" id={`ranking-panel-${tab}`} aria-labelledby={`ranking-tab-${tab}`}>
        {tab === "general" ? (
          <GeneralRanking withProfile={withProfile} signedIn={Boolean(me.data)} />
        ) : (
          <PullUpsRanking withProfile={withProfile} signedIn={Boolean(me.data)} />
        )}
      </div>
    </Page>
  );
}

function HiddenNote() {
  return (
    <p className="mt-2">
      Estás oculto del ranking público. Solo tú ves tu posición.{" "}
      <Link to="/perfil#privacidad" className="font-bold text-primary-text underline">
        Cambiar privacidad
      </Link>
    </p>
  );
}

function GeneralRanking({ withProfile, signedIn }: { withProfile: boolean; signedIn: boolean }) {
  const ranking = useQuery({ queryKey: ["ranking"], queryFn: () => rankingApi.list(100) });
  const profile = useQuery({
    queryKey: profileKey,
    queryFn: () => profileApi.get({ silentAuth: true }),
    enabled: withProfile,
  });
  const own = profile.data?.profile;

  return (
    <>
      {withProfile && own && (
        <Card className="mt-6" aria-labelledby="own-position">
          <h2 id="own-position" className="font-bold">
            Tu posición: <span className="font-display text-2xl">{own.ranking_position ? `#${own.ranking_position}` : "—"}</span>
          </h2>
          <p className="text-muted">
            {own.points} puntos, nivel {own.level}
          </p>
          {!own.is_public_ranking && <HiddenNote />}
        </Card>
      )}

      <div className="mt-6">
        {ranking.isPending && <PageSkeleton label="Cargando el ranking…" rows={4} />}
        {ranking.isError && <ErrorState message={ranking.error.message} onRetry={() => ranking.refetch()} />}
        {ranking.isSuccess && ranking.data.items.length === 0 && (
          <EmptyState
            title="El ranking está por arrancar"
            action={!signedIn && <ButtonLink to="/registro">Crear mi cuenta</ButtonLink>}
          >
            Todavía nadie aparece aquí. Supera tus récords en los retos para sumar puntos.
          </EmptyState>
        )}
        {ranking.isSuccess && ranking.data.items.length > 0 && (
          <RankingList
            label="ranking"
            rows={ranking.data.items.map((i) => ({ position: i.position, nickname: i.nickname, level: i.level, value: `${i.points} pts` }))}
            highlight={own?.is_public_ranking ? own.ranking_position : null}
          />
        )}
      </div>
    </>
  );
}

function PullUpsRanking({ withProfile, signedIn }: { withProfile: boolean; signedIn: boolean }) {
  const leaderboard = useQuery({
    queryKey: leaderboardKey(PULL_UPS_CODE),
    queryFn: () => challengesApi.leaderboard(PULL_UPS_CODE, 100),
  });
  const mine = useQuery({
    queryKey: challengeKey(PULL_UPS_CODE),
    queryFn: () => challengesApi.get(PULL_UPS_CODE, { silentAuth: true }),
    enabled: withProfile,
  });
  const own = mine.data;

  return (
    <>
      {withProfile && own && (
        <Card className="mt-6" aria-labelledby="own-pullups">
          {own.best_reps ? (
            <>
              <h2 id="own-pullups" className="font-bold">
                Tu marca: <span className="font-display text-2xl">{formatReps(own.best_reps)}</span>
              </h2>
              <p className="text-muted">
                {own.leaderboard_position ? `Posición #${own.leaderboard_position} en el reto` : ""}
              </p>
              {!own.is_public_ranking && <HiddenNote />}
            </>
          ) : (
            <>
              <h2 id="own-pullups" className="font-bold">
                Aún no tienes marca en este reto
              </h2>
              <p className="text-muted">Cada dominada por encima de tu récord suma 10 puntos al ranking general.</p>
            </>
          )}
          <ButtonLink to="/retos/dominadas" variant={own.best_reps ? "secondary" : "primary"} className="mt-3">
            {own.best_reps ? "Superar mi marca" : "Hacer el reto"}
          </ButtonLink>
        </Card>
      )}

      <div className="mt-6">
        {leaderboard.isPending && <PageSkeleton label="Cargando el ranking del reto…" rows={4} />}
        {leaderboard.isError && <ErrorState message={leaderboard.error.message} onRetry={() => leaderboard.refetch()} />}
        {leaderboard.isSuccess && leaderboard.data.items.length === 0 && (
          <EmptyState
            title="Nadie ha hecho el reto todavía"
            action={signedIn ? <ButtonLink to="/retos/dominadas">Hacer el reto</ButtonLink> : <ButtonLink to="/registro">Crear mi cuenta</ButtonLink>}
          >
            Sé el primero en marcar dominadas en 60 segundos.
          </EmptyState>
        )}
        {leaderboard.isSuccess && leaderboard.data.items.length > 0 && (
          <RankingList
            label="ranking del reto"
            rows={leaderboard.data.items.map((i) => ({
              position: i.position,
              nickname: i.nickname,
              level: i.level,
              value: formatReps(i.best_reps),
            }))}
            highlight={own?.is_public_ranking ? own.leaderboard_position : null}
            wideValue
          />
        )}
      </div>
    </>
  );
}

interface RankingRow {
  position: number;
  nickname: string;
  level: number;
  /** Texto ya formateado: "120 pts" o "15 dominadas". */
  value: string;
}

function RankingList({
  rows,
  highlight,
  label,
  wideValue = false,
}: {
  rows: RankingRow[];
  highlight: number | null | undefined;
  label: string;
  wideValue?: boolean;
}) {
  const podium = rows.slice(0, 3);
  const rest = rows.slice(3);
  return (
    <div className="flex flex-col gap-4">
      <ol className="grid grid-cols-3 items-end gap-2" aria-label="Podio">
        {[podium[1], podium[0], podium[2]].map((item, i) =>
          item ? (
            <li
              key={item.position}
              className={cx(
                "flex flex-col items-center rounded-t-[var(--radius-card)] px-2 pb-3 pt-4 text-center",
                item.position === 1 ? "bg-primary text-on-primary lane-stripes min-h-40" : "bg-surface-2 min-h-32",
                item.position === highlight && "ring-3 ring-focus",
              )}
            >
              <span className="font-display text-3xl font-extrabold" aria-label={`Posición ${item.position}`}>{item.position}</span>
              <span className="mt-1 w-full truncate font-bold">{item.nickname}</span>
              <span className="text-sm">{item.value}</span>
            </li>
          ) : (
            <li key={`empty-${i}`} aria-hidden="true" />
          ),
        )}
      </ol>
      {rest.length > 0 && (
        <Card as="div" className="p-0 sm:p-0">
          <ol aria-label={`Resto del ${label}`} className="divide-y divide-line">
            {rest.map((item) => (
              <li
                key={item.position}
                aria-current={item.position === highlight ? "true" : undefined}
                className={cx("flex items-center gap-4 px-5 py-3", item.position === highlight && "bg-info-soft")}
              >
                <span className="w-10 font-display text-xl font-bold text-muted">{item.position}</span>
                <span className="flex-1 truncate font-bold">{item.nickname}</span>
                <span className="text-sm text-muted">Nivel {item.level}</span>
                <span className={cx("text-right font-bold tabular-nums", wideValue ? "w-28" : "w-16")}>{item.value}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}
