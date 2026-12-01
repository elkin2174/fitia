import { api } from "../../shared/api/client";
import type {
  ChallengeAttemptRequest,
  ChallengeAttemptResult,
  ChallengeListResponse,
  ChallengeSummary,
} from "../../shared/api/types";

export const PULL_UPS_CODE = "pull_ups_60s";

export const challengesKey = ["challenges"] as const;
export const challengeKey = (code: string) => ["challenges", code] as const;

export const challengesApi = {
  list: () => api.get<ChallengeListResponse>("/challenges"),
  get: (code: string) => api.get<ChallengeSummary>(`/challenges/${encodeURIComponent(code)}`),
  createAttempt: (code: string, payload: ChallengeAttemptRequest) =>
    api.post<ChallengeAttemptResult>(`/challenges/${encodeURIComponent(code)}/attempts`, payload),
};
