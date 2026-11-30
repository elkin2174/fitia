from __future__ import annotations

import re
import uuid
from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator

SUPPORTED_PLATFORMS_REGEX = re.compile(
    r"^(https?://)?(www\.|m\.)?(youtube\.com/(watch\?v=|shorts/|embed/)|youtu\.be/|"
    r"instagram\.com/(p|reel|tv|share/reel)/|instagr\.am/|"
    r"facebook\.com/.*(videos/|watch/|reel/)|fb\.watch/|fb\.com/)",
    re.IGNORECASE,
)


class ExtractRoutineRequest(BaseModel):
    url: str = Field(..., description="URL del video en YouTube, Instagram o Facebook")

    @field_validator("url")
    @classmethod
    def validate_platform_url(cls, v: str) -> str:
        clean = v.strip()
        if not clean:
            raise ValueError("La URL no puede estar vacía")
        if not SUPPORTED_PLATFORMS_REGEX.search(clean):
            raise ValueError(
                "La URL debe ser un video o reel válido de YouTube, Instagram o Facebook."
            )
        return clean


class ExtractedExercise(BaseModel):
    name: str = Field(..., max_length=150)
    original_name: str = Field(..., max_length=150)
    is_custom: bool = Field(default=False)
    exercise_id: str | None = Field(default=None, max_length=10)
    sets: int = Field(default=3, ge=1, le=10)
    reps: int | None = Field(default=10, ge=1, le=100)
    work_seconds: int | None = Field(default=None, ge=5, le=300)
    rest_seconds: int = Field(default=60, ge=10, le=300)
    technical_description: str = Field(default="", max_length=500)
    steps: list[str] = Field(default_factory=list)
    target: str | None = Field(default=None, max_length=50)
    equipment: str | None = Field(default=None, max_length=50)
    image_url: str | None = Field(default=None, max_length=255)
    gif_url: str | None = Field(default=None, max_length=255)


class ExtractedRoutineResponse(BaseModel):
    title: str = Field(..., max_length=60)
    description: str = Field(default="", max_length=500)
    estimated_minutes: int = Field(default=30, ge=5, le=120)
    source_url: str
    exercises: list[ExtractedExercise] = Field(..., min_length=1, max_length=15)


class AdjustParametersRequest(BaseModel):
    fitness_level: Literal["beginner", "intermediate", "advanced"] = Field(
        ..., description="Nivel del usuario para calcular volumen e intervalos ideales"
    )
    exercises: list[ExtractedExercise] = Field(..., min_length=1, max_length=15)


class AdjustParametersResponse(BaseModel):
    fitness_level: Literal["beginner", "intermediate", "advanced"]
    exercises: list[ExtractedExercise]


class SaveRoutineRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=60)
    plan_date: date | None = Field(
        default=None, description="Fecha de entrenamiento (lunes a viernes). Por defecto, hoy o siguiente día hábil."
    )
    exercises: list[ExtractedExercise] = Field(..., min_length=1, max_length=15)


class SaveRoutineResponse(BaseModel):
    plan_id: uuid.UUID
    plan_date: date
    redirect_url: str
    exercise_count: int
    message: str = "Rutina guardada exitosamente en tu plan"


# Aliases para compatibilidad y semántica de API
ExtractedExerciseOut = ExtractedExercise
VideoExtractRequest = ExtractRoutineRequest
VideoExtractResponse = ExtractedRoutineResponse

