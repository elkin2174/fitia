import { api } from "../../shared/api/client";
import type {
  RecapImageRequest,
  RecapImageResponse,
  RecapQuoteRequest,
  RecapQuoteResponse,
  RecapResponse,
} from "../../shared/api/types";

export const recapKey = (planDate: string | null) => ["recap", planDate ?? "week"] as const;

export const recapApi = {
  get: (planDate?: string | null) => {
    const query = planDate ? `?plan_date=${encodeURIComponent(planDate)}` : "";
    return api.get<RecapResponse>(`/recap${query}`);
  },
  regenerateQuote: (payload: RecapQuoteRequest) =>
    api.post<RecapQuoteResponse>("/recap/quote", payload),
  generateImage: (payload: RecapImageRequest) =>
    api.post<RecapImageResponse>("/recap/image", payload),
};
