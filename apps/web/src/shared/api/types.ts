/** Contratos de la API de FITIA (/api/v1). Reflejan exactamente las respuestas del backend. */

export interface Program {
  code: string;
  name: string;
}

export interface SessionUser {
  id: string;
  nickname: string;
  program: Program;
}

export interface MeResponse extends SessionUser {
  onboarding_completed: boolean;
}

export type NextStep = "onboarding" | "home";

export interface AuthResult {
  user: SessionUser;
  next: NextStep;
}

/** Código de opción tal como viene en el cuestionario: se envía con su tipo JSON original. */
export type OptionCode = string | number | boolean;

export interface QuestionOption {
  code: OptionCode;
  label: string;
}

export interface Question {
  id: string;
  text: string;
  type: "single" | "multi";
  options: QuestionOption[];
}

export interface QuestionnaireResponse {
  questions: Question[];
}

export type PlanStatus = "none" | "generating" | "ready" | "failed";
export type PlanDayStatus = "training" | "rest" | "unplanned" | "completed";
export type PlanFailureCode = "GENERATION_TIMEOUT" | "AI_UNAVAILABLE" | "AI_INVALID_OUTPUT" | "STALE";

export interface PlanDay {
  date: string;
  weekday: number;
  status: PlanDayStatus;
  title: string | null;
  estimated_minutes: number | null;
}

export interface CurrentPlan {
  status: PlanStatus;
  regenerating: boolean;
  week_start: string;
  start_date: string;
  generation_number: number;
  outdated: boolean;
  can_regenerate: boolean;
  failure: { code: PlanFailureCode | string } | null;
  days: PlanDay[];
}

export interface GeneratePlanResponse {
  plan_id: string;
  status: "generating";
}

export interface ExerciseGuide {
  steps: string[];
  disclaimer: string;
}

export interface PlanExercise {
  id: string;
  position: number;
  name: string;
  sets: number;
  reps: number | null;
  work_seconds: number | null;
  rest_seconds: number;
  guide: ExerciseGuide;
  exercise_id?: string | null;
  target?: string | null;
  equipment?: string | null;
  secondary_muscles?: string[] | null;
  image_url?: string | null;
  gif_url?: string | null;
  attribution?: string | null;
}

export interface PlanDayDetail {
  date: string;
  weekday: number;
  status: PlanDayStatus;
  title: string | null;
  estimated_minutes: number | null;
  exercises: PlanExercise[];
}

export interface NextTrainingDay {
  date: string;
  weekday: number;
  title: string | null;
  planned: boolean;
}

export interface TodayPlan {
  date: string;
  is_weekend: boolean;
  plan_status: PlanStatus;
  regenerating: boolean;
  failure: { code: PlanFailureCode | string } | null;
  day: PlanDayDetail | null;
  next_training_day: NextTrainingDay | null;
}

export interface ExerciseGuideResponse {
  exercise_id: string;
  name: string;
  steps: string[];
  disclaimer: string;
}

export interface RankingItem {
  position: number;
  nickname: string;
  points: number;
  level: number;
}

export interface RankingResponse {
  items: RankingItem[];
}

export type FitnessLevel = "beginner" | "intermediate" | "advanced";

export interface ExtractedExercise {
  name: string;
  original_name: string;
  is_custom: boolean;
  exercise_id?: string | null;
  sets: number;
  reps: number | null;
  work_seconds: number | null;
  rest_seconds: number;
  technical_description?: string;
  steps: string[];
  target?: string | null;
  equipment?: string | null;
  secondary_muscles?: string[] | null;
  image_url?: string | null;
  gif_url?: string | null;
  attribution?: string | null;
}

export interface ExtractedRoutineResponse {
  title: string;
  description: string;
  estimated_minutes: number;
  source_url: string;
  exercises: ExtractedExercise[];
}

export interface AdjustParametersRequest {
  fitness_level: FitnessLevel;
  exercises: ExtractedExercise[];
}

export interface SaveRoutineRequest {
  title: string;
  plan_date?: string | null;
  exercises: ExtractedExercise[];
}

export interface SaveRoutineResponse {
  plan_id: string;
  plan_date: string;
  redirect_url: string;
  exercise_count: number;
  message?: string;
}

export type RecapScope = "day" | "week";
export type QuoteTone = "energico" | "reflexivo" | "competitivo";
export type QuoteSource = "ai" | "fallback";
export type ImageStyle = "neon_fit" | "cyberpunk" | "acuarela" | "comic" | "minimal_3d" | "custom";

export interface RecapMetrics {
  scope: RecapScope;
  period_label: string;
  plan_date: string | null;
  day_title: string | null;
  nickname: string;
  level: number;
  points: number;
  ranking_position: number | null;
  goal: string;
  fitness_level: string;
  training_days_count: number;
  total_minutes: number;
  total_exercises: number;
  total_sets: number;
  total_reps: number;
  top_muscles: string[];
  plans_count: number;
  weight_kg: number | null;
  weight_delta_kg: number | null;
}

export interface RecapResponse {
  metrics: RecapMetrics;
  motivational_quote: string;
  quote_source: QuoteSource;
}

export interface RecapQuoteRequest {
  plan_date?: string | null;
  tone: QuoteTone;
}

export interface RecapQuoteResponse {
  motivational_quote: string;
  quote_source: QuoteSource;
}

export interface RecapImageRequest {
  plan_date?: string | null;
  style: ImageStyle;
  custom_prompt?: string | null;
}

export interface RecapImageResponse {
  image_data_url: string;
  style: ImageStyle;
  image_source: QuoteSource;
}




// ---- HU 17: Retos con conteo de repeticiones por visión artificial ----

export interface ChallengeAttempt {
  id: string;
  reps: number;
  duration_seconds: number;
  created_at: string;
}

export interface ChallengeSummary {
  code: string;
  slug: string;
  title: string;
  description: string;
  exercise_id: string | null;
  duration_seconds: number;
  max_reps: number;
  best_reps: number | null;
  attempts_count: number;
  recent_attempts: ChallengeAttempt[];
  /** Posición propia en la tabla del reto (aunque el perfil esté oculto). */
  leaderboard_position: number | null;
  is_public_ranking: boolean;
}

export interface ChallengeListResponse {
  items: ChallengeSummary[];
}

export interface ChallengeAttemptRequest {
  reps: number;
  duration_seconds: number;
}

export interface ChallengeAttemptResult {
  attempt: ChallengeAttempt;
  best_reps: number;
  previous_best_reps: number | null;
  is_new_record: boolean;
  points_awarded: number;
  total_points: number;
  level: number;
}

export interface ChallengeLeaderboardItem {
  position: number;
  nickname: string;
  best_reps: number;
  level: number;
}

export interface ChallengeLeaderboardResponse {
  code: string;
  title: string;
  items: ChallengeLeaderboardItem[];
}
