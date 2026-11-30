from datetime import date
from typing import Literal

from pydantic import BaseModel, Field


RecapScope = Literal["day", "week"]
QuoteTone = Literal["energico", "reflexivo", "competitivo"]
QuoteSource = Literal["ai", "fallback"]
ImageStyle = Literal["neon_fit", "cyberpunk", "acuarela", "comic", "minimal_3d", "custom"]


class RecapMetricsOut(BaseModel):
    scope: RecapScope
    period_label: str
    plan_date: date | None = None
    day_title: str | None = None
    nickname: str
    level: int = Field(..., ge=1)
    points: int = Field(..., ge=0)
    ranking_position: int | None = None
    goal: str
    fitness_level: str
    training_days_count: int = Field(..., ge=0)
    total_minutes: int = Field(..., ge=0)
    total_exercises: int = Field(..., ge=0)
    total_sets: int = Field(..., ge=0)
    total_reps: int = Field(..., ge=0)
    top_muscles: list[str] = Field(default_factory=list)
    plans_count: int = Field(..., ge=0)
    weight_kg: float | None = None
    weight_delta_kg: float | None = None


class RecapResponse(BaseModel):
    metrics: RecapMetricsOut
    motivational_quote: str
    quote_source: QuoteSource


class RecapQuoteRequest(BaseModel):
    plan_date: date | None = None
    tone: QuoteTone = "energico"


class RecapQuoteResponse(BaseModel):
    motivational_quote: str
    quote_source: QuoteSource


class RecapImageRequest(BaseModel):
    plan_date: date | None = None
    style: ImageStyle = "neon_fit"
    custom_prompt: str | None = Field(default=None, max_length=300)


class RecapImageResponse(BaseModel):
    image_data_url: str
    style: ImageStyle
    image_source: QuoteSource
