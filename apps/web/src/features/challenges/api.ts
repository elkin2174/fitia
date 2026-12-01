import { api, type RequestOptions } from "../../shared/api/client";
import type {
  ChallengeAttemptRequest,
  ChallengeAttemptResult,
  ChallengeLeaderboardResponse,
  ChallengeListResponse,
  ChallengeSummary,
} from "../../shared/api/types";

export const PULL_UPS_CODE = "pull_ups_60s";

export const challengesKey = ["challenges"] as const;
export const challengeKey = (code: string) => ["challenges", code] as const;
export const leaderboardKey = (code: string) => ["challenges", code, "leaderboard"] as const;

export const challengesApi = {
  list: () => api.get<ChallengeListResponse>("/challenges"),
  get: (code: string, options?: Pick<RequestOptions, "silentAuth">) =>
    api.get<ChallengeSummary>(`/challenges/${encodeURIComponent(code)}`, options),
  /** Tabla pública del reto (como /ranking: no requiere sesión). */
  leaderboard: (code: string, limit = 100) =>
    api.get<ChallengeLeaderboardResponse>(`/challenges/${encodeURIComponent(code)}/leaderboard?limit=${limit}`),
  createAttempt: (code: string, payload: ChallengeAttemptRequest) =>
    api.post<ChallengeAttemptResult>(`/challenges/${encodeURIComponent(code)}/attempts`, payload),
};
