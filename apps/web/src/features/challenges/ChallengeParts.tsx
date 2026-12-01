import type { ChallengeAttempt } from "../../shared/api/types";
import { formatDateFromTimestamp } from "../../shared/lib/dates";

export function formatReps(reps: number): string {
  return `${reps} ${reps === 1 ? "dominada" : "dominadas"}`;
}

export function RecentAttempts({ attempts }: { attempts: ChallengeAttempt[] }) {
  return (
    <section aria-labelledby="recent-attempts">
      <h2 id="recent-attempts" className="font-display text-xl font-bold">
        Tus últimos intentos
      </h2>
      {attempts.length === 0 ? (
        <p className="mt-2 text-muted">Todavía no hay intentos. Tu primer resultado aparecerá aquí.</p>
      ) : (
        <ol className="mt-3 divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
          {attempts.map((attempt) => (
            <li key={attempt.id} className="flex items-center justify-between px-4 py-3">
              <span>{formatDateFromTimestamp(attempt.created_at)}</span>
              <span className="font-bold">
                {formatReps(attempt.reps)} <span className="font-normal text-muted">· {attempt.duration_seconds} s</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
