import { api } from "../../shared/api/client";
import type {
  AdjustParametersRequest,
  ExtractedExercise,
  ExtractedRoutineResponse,
  SaveRoutineRequest,
  SaveRoutineResponse,
} from "../../shared/api/types";

export const routinesApi = {
  extractFromVideo: (url: string) =>
    api.post<ExtractedRoutineResponse>("/routines/extract-from-video", { url }),

  adjustParameters: (data: AdjustParametersRequest) =>
    api.post<ExtractedExercise[]>("/routines/adjust-parameters", data),

  saveRoutine: (data: SaveRoutineRequest) =>
    api.post<SaveRoutineResponse>("/routines/save", data),
};
