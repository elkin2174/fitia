import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { Page } from "../../app/AppLayout";
import { isApiError } from "../../shared/api/client";
import type { CurrentPlan } from "../../shared/api/types";
import { formatDayLong, formatDayMonth, todayInBogota } from "../../shared/lib/dates";
import { describeWait, describeWaitUntilDay } from "../../shared/lib/retryAfter";
import { useMe } from "../../shared/session/session";
import { Banner } from "../../shared/ui/Banner";
import { Button } from "../../shared/ui/Button";
import { EmptyState, ErrorState, PageSkeleton } from "../../shared/ui/Feedback";
import { planApi, planKey } from "./api";
import { VideoImportModal } from "../routines/VideoImportModal";
import { GeneratingPanel } from "./GeneratingPanel";
import {
  POLL_INTERVAL_MS,
  SLOW_GENERATION_MS,
  failureText,
  usePlanGeneration,
  useSlowFlag,
} from "./usePlanGeneration";
import { WeekLanes } from "./WeekLanes";

export { POLL_INTERVAL_MS, SLOW_GENERATION_MS };

const isBusy = (plan: CurrentPlan | undefined) => Boolean(plan && (plan.status === "generating" || plan.regenerating));

export function HomePage() {
  const me = useMe();
  const location = useLocation();
  const [importModalOpen, setImportModalOpen] = useState(false);
  const { generate } = usePlanGeneration();
  const plan = useQuery({
    queryKey: planKey,
    queryFn: planApi.current,
    // Sondeo solo mientras se genera; nunca bloquea el resto de la app.
    refetchInterval: (query) => (isBusy(query.state.data) ? POLL_INTERVAL_MS : false),
    staleTime: 0,
  });

  // Decisión 8: la generación automática se mantiene SOLO cuando el usuario llega justo después del diagnóstico.
  // En cualquier otro caso (none en semana nueva), muestra EmptyState con "Generar mi plan".
  const autoStarted = useRef(false);
  const fromDiagnostic = Boolean(
    (location.state as { fromDiagnostic?: boolean } | null)?.fromDiagnostic
  );

  useEffect(() => {
    if (plan.data?.status === "none" && !autoStarted.current && fromDiagnostic) {
      autoStarted.current = true;
      generate.mutate();
    }
  }, [plan.data?.status, fromDiagnostic, generate]);

  const busy = isBusy(plan.data);
  const slow = useSlowFlag(busy, SLOW_GENERATION_MS);

  if (plan.isPending) {
    return (
      <Page>
        <PageSkeleton label="Cargando tu plan…" rows={5} />
      </Page>
    );
  }
  if (plan.isError) {
    return (
      <Page>
        <ErrorState message={plan.error.message} onRetry={() => plan.refetch()} />
      </Page>
    );
  }

  const data = plan.data;
  const today = todayInBogota();
  const nextWeek = data.week_start > today;
  const hasReady = data.status === "ready";
  const trainingDays = data.days.filter((d) => d.status === "training");

  return (
    <Page>
      <p className="font-bold text-primary-text">Hola, {me.data?.nickname}</p>
      <h1 className="mt-1 text-3xl font-extrabold">
        {nextWeek ? `Tu plan para la semana del ${formatDayMonth(data.week_start)}` : "Tu semana"}
      </h1>
      <p className="mt-1 text-muted">
        {nextWeek ? "Este fin de semana preparamos la siguiente." : `Hoy es ${formatDayLong(today)}.`}
      </p>

      <div className="mt-6 flex flex-col gap-4">
        <GenerateFeedback error={generate.error} />

        {(data.status === "generating" || (data.status === "none" && generate.isPending)) && (
          <GeneratingPanel
            slow={slow.reached}
            onKeepWaiting={slow.reset}
            onRetry={() => generate.mutate()}
            retrying={generate.isPending}
          />
        )}

        {data.status === "none" && !generate.isPending && (
          <EmptyState
            title="Aún no tienes plan para esta semana"
            action={<Button onClick={() => generate.mutate()} loading={generate.isPending} loadingText="Generando…">Generar mi plan</Button>}
          >
            Tus respuestas del diagnóstico ya están guardadas.
          </EmptyState>
        )}

        {data.status === "failed" && data.failure && (
          <Banner
            tone="danger"
            title={failureText(data.failure.code)}
            live="assertive"
            actions={<Button onClick={() => generate.mutate()} loading={generate.isPending} loadingText="Reintentando…">Reintentar</Button>}
          >
            Tus respuestas están guardadas. Intenta de nuevo; si sigue fallando, vuelve en unos minutos.
          </Banner>
        )}

        {hasReady && data.regenerating && (
          <Banner tone="info" title="Estamos actualizando tu plan…">
            Mientras tanto, este sigue siendo tu plan de la semana.
            {slow.reached && (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={slow.reset}>Seguir esperando</Button>
                <Button variant="ghost" onClick={() => generate.mutate()}>Reintentar</Button>
              </div>
            )}
          </Banner>
        )}

        {hasReady && data.failure && !data.regenerating && (
          <Banner
            tone="warn"
            title="No pudimos actualizar tu plan."
            actions={data.can_regenerate && <Button variant="secondary" onClick={() => generate.mutate()} loading={generate.isPending}>Reintentar</Button>}
          >
            {failureText(data.failure.code)} Tu plan anterior sigue vigente.
          </Banner>
        )}

        {hasReady && data.outdated && !data.regenerating && !data.failure && (
          <Banner
            tone="info"
            title="Cambiaste tu diagnóstico. ¿Quieres actualizar tu plan?"
            actions={
              data.can_regenerate && (
                <Button onClick={() => generate.mutate()} loading={generate.isPending} loadingText="Enviando…">
                  Actualizar mi plan
                </Button>
              )
            }
          >
            {data.can_regenerate
              ? "Tu plan actual no cambia hasta que lo actualices."
              : "Ya usaste las actualizaciones de esta semana. El lunes podrás generar un plan con tus nuevas respuestas."}
          </Banner>
        )}

        {hasReady && trainingDays.length === 0 && (
          <EmptyState title="No quedan días de entrenamiento esta semana">
            Los días que elegiste ya pasaron. El próximo lunes armamos tu plan de la nueva semana.
          </EmptyState>
        )}

        {/* Banner para importar rutina desde video externo */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border-2 border-line bg-surface p-4 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
            </div>
            <div>
              <p className="text-sm font-bold text-ink">¿Viste una rutina en redes?</p>
              <p className="text-xs text-muted">Importa desde YouTube, Reels o Facebook con IA</p>
            </div>
          </div>
          <Button variant="secondary" onClick={() => setImportModalOpen(true)} className="text-xs shrink-0">
            Importar video
          </Button>
        </div>

        {hasReady && <WeekLanes days={data.days} today={today} />}

        <VideoImportModal
          isOpen={importModalOpen}
          onClose={() => setImportModalOpen(false)}
        />
      </div>
    </Page>
  );
}

function GenerateFeedback({ error }: { error: Error | null }) {
  if (!error || isApiError(error, "PLAN_UP_TO_DATE")) return null;
  if (isApiError(error, "REGENERATION_LIMIT")) {
    return (
      <Banner tone="warn" live="assertive">
        Ya usaste tus actualizaciones de esta semana; podrás generar uno nuevo{" "}
        {error.retryAfter ? describeWaitUntilDay(error.retryAfter) : "el lunes"}.
      </Banner>
    );
  }
  if (isApiError(error, "RATE_LIMITED")) {
    return (
      <Banner tone="warn" live="assertive">
        Hiciste varios intentos seguidos. Intenta de nuevo {describeWait(error.retryAfter ?? 60)}.
      </Banner>
    );
  }
  return (
    <Banner tone="danger" live="assertive">
      {error.message}
    </Banner>
  );
}

