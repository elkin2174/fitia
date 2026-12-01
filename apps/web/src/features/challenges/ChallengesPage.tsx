import { useQuery } from "@tanstack/react-query";
import { Page } from "../../app/AppLayout";
import { ButtonLink } from "../../shared/ui/Button";
import { Card, EmptyState, ErrorState, PageSkeleton } from "../../shared/ui/Feedback";
import { challengesApi, challengesKey } from "./api";
import { formatReps } from "./ChallengeParts";

/** HU 17: catálogo de retos con el récord y los intentos del estudiante. */
export function ChallengesPage() {
  const challenges = useQuery({ queryKey: challengesKey, queryFn: challengesApi.list });

  return (
    <Page>
      <h1 className="text-3xl font-extrabold">Retos</h1>
      <p className="mt-2 text-muted">Ponte a prueba. La cámara cuenta tus repeticiones con visión artificial.</p>

      <div className="mt-6 flex flex-col gap-4">
        {challenges.isPending && <PageSkeleton label="Cargando los retos…" rows={2} />}
        {challenges.isError && <ErrorState message={challenges.error.message} onRetry={() => challenges.refetch()} />}
        {challenges.isSuccess && challenges.data.items.length === 0 && (
          <EmptyState title="No hay retos disponibles">Vuelve pronto: estamos preparando nuevos retos.</EmptyState>
        )}
        {challenges.isSuccess &&
          challenges.data.items.map((item) => (
            <Card key={item.code} as="article" aria-labelledby={`challenge-${item.code}`}>
              <h2 id={`challenge-${item.code}`} className="font-display text-xl font-bold">
                {item.title}
              </h2>
              <p className="mt-1 text-muted">{item.description}</p>
              <p className="mt-3 font-bold">
                {item.best_reps !== null
                  ? `Tu récord: ${formatReps(item.best_reps)} · ${item.attempts_count} ${item.attempts_count === 1 ? "intento" : "intentos"}`
                  : "Aún no lo has intentado"}
              </p>
              <p className="mt-1 text-sm text-muted">Cada repetición por encima de tu récord suma 10 puntos al ranking.</p>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <ButtonLink to={`/retos/${item.slug}`} fullWidth>
                  Empezar reto
                </ButtonLink>
                <ButtonLink to={`/ranking?tab=${item.slug}`} variant="secondary" fullWidth>
                  Ver ranking
                </ButtonLink>
              </div>
            </Card>
          ))}

        {/* HU 18: la corrección postural también usa la cámara y la visión artificial. */}
        <Card as="article" aria-labelledby="posture-entry">
          <h2 id="posture-entry" className="font-display text-xl font-bold">
            Corrección postural
          </h2>
          <p className="mt-1 text-muted">
            Sentadillas, flexiones, plancha y más: la IA revisa tu técnica en vivo y te corrige con indicaciones visuales y por voz.
          </p>
          <ButtonLink to="/postura" variant="secondary" className="mt-4" fullWidth>
            Revisar mi técnica
          </ButtonLink>
        </Card>
      </div>
    </Page>
  );
}
