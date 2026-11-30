import base64
import json
import logging
import uuid
from collections import Counter
from datetime import date
from typing import Any

from google import genai
from google.genai import types
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock
from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import RateLimiter
from app.modules.auth.models import User
from app.modules.exercises.catalog import ExerciseCatalog
from app.modules.plan.models import STATUS_READY, PlanDay, PlanExercise, WeeklyPlan
from app.modules.profile.models import PhysicalMeasurement, Profile
from app.modules.recap.schemas import (
    ImageStyle,
    QuoteSource,
    QuoteTone,
    RecapImageRequest,
    RecapImageResponse,
    RecapMetricsOut,
    RecapQuoteRequest,
    RecapQuoteResponse,
    RecapResponse,
)

logger = logging.getLogger("fitia.recap.service")

_BODY_PART_ES: dict[str, str] = {
    "chest": "Pecho",
    "back": "Espalda",
    "upper legs": "Piernas",
    "lower legs": "Pantorrillas",
    "shoulders": "Hombros",
    "upper arms": "Brazos",
    "lower arms": "Antebrazos",
    "waist": "Core",
    "cardio": "Cardio",
    "neck": "Cuello",
}

_GOAL_ES: dict[str, str] = {
    "lose_weight": "Bajar de peso",
    "gain_muscle": "Ganar músculo",
    "endurance": "Resistencia",
    "general_health": "Salud general",
}

_LEVEL_ES: dict[str, str] = {
    "beginner": "Principiante",
    "intermediate": "Intermedio",
    "advanced": "Avanzado",
}

_FALLBACK_QUOTES: dict[QuoteTone, list[str]] = {
    "energico": [
        "Cada serie completada es un voto a favor de tu mejor versión. ¡Sigue sumando!",
        "La constancia convierte el esfuerzo de hoy en la fuerza de mañana.",
        "No entrenas solo por hoy: estás construyendo disciplina para toda la semana.",
    ],
    "reflexivo": [
        "El progreso real se nota cuando miras atrás y ves que no te rendiste.",
        "Respirar, controlar el movimiento y avanzar a tu ritmo también es victoria.",
        "Cuidar tu cuerpo hoy es el mejor regalo que le haces a tu futuro.",
    ],
    "competitivo": [
        "Tu único rival es la versión de ayer, y hoy ya le llevas ventaja.",
        "Cada minuto y cada repetición cuentan en el marcador. ¡A por el siguiente nivel!",
        "Los números hablan claro: disciplina arriba, excusas abajo.",
    ],
}

_QUOTE_SCHEMA = types.Schema(
    type=types.Type.OBJECT,
    properties={
        "frase": types.Schema(
            type=types.Type.STRING,
            description="Frase motivacional corta (máximo 140 caracteres) en español, sin emojis excesivos ni datos personales.",
        ),
    },
    required=["frase"],
)


class RecapService:
    def __init__(
        self,
        session: AsyncSession,
        settings: Settings,
        clock: Clock,
        limiter: RateLimiter | None = None,
        genai_client: Any = None,
    ) -> None:
        self._session = session
        self._settings = settings
        self._clock = clock
        self._limiter = limiter
        self._genai_client = genai_client

    async def get_recap(
        self, user_id: uuid.UUID, plan_date: date | None = None
    ) -> RecapResponse:
        metrics = await self._collect_metrics(user_id, plan_date)
        quote, source = await self._generate_quote(metrics, tone="energico")
        return RecapResponse(
            metrics=metrics,
            motivational_quote=quote,
            quote_source=source,
        )

    async def regenerate_quote(
        self, user_id: uuid.UUID, request: RecapQuoteRequest
    ) -> RecapQuoteResponse:
        if self._limiter is not None:
            self._limiter.hit(
                key=f"user:{user_id}:recap_quote",
                limit=self._settings.RATE_LIMIT_RECAP_QUOTE_PER_USER,
                window_seconds=self._settings.RATE_LIMIT_RECAP_QUOTE_WINDOW_MINUTES * 60,
            )

        metrics = await self._collect_metrics(user_id, request.plan_date)
        quote, source = await self._generate_quote(metrics, tone=request.tone)
        return RecapQuoteResponse(motivational_quote=quote, quote_source=source)

    async def generate_background(
        self, user_id: uuid.UUID, request: RecapImageRequest
    ) -> RecapImageResponse:
        clean_custom = (request.custom_prompt or "").strip()
        if request.style == "custom" and not clean_custom:
            raise AppError(
                422,
                "CUSTOM_PROMPT_REQUIRED",
                "Escribe una descripción para generar tu fondo personalizado.",
            )

        if self._limiter is not None:
            self._limiter.hit(
                key=f"user:{user_id}:recap_image",
                limit=self._settings.RATE_LIMIT_RECAP_IMAGE_PER_USER,
                window_seconds=self._settings.RATE_LIMIT_RECAP_IMAGE_WINDOW_MINUTES * 60,
            )

        metrics = await self._collect_metrics(user_id, request.plan_date)
        data_url, source = await self._generate_image(
            metrics, style=request.style, custom_prompt=clean_custom
        )
        return RecapImageResponse(image_data_url=data_url, style=request.style, image_source=source)

    async def _collect_metrics(
        self, user_id: uuid.UUID, plan_date: date | None
    ) -> RecapMetricsOut:
        user = await self._session.scalar(select(User).where(User.id == user_id))
        profile = await self._session.scalar(select(Profile).where(Profile.user_id == user_id))
        if user is None or profile is None:
            raise AppError(404, "PROFILE_NOT_FOUND", "No se encontró tu perfil para generar el resumen.")

        # Posición en el ranking público si participa
        ranking_position: int | None = None
        if profile.is_public_ranking:
            ahead = await self._session.scalar(
                select(func.count())
                .select_from(Profile)
                .where(
                    Profile.is_public_ranking.is_(True),
                    Profile.user_id != user_id,
                    or_(
                        Profile.points > profile.points,
                        (Profile.points == profile.points) & (Profile.updated_at < profile.updated_at),
                    ),
                )
            )
            ranking_position = int(ahead or 0) + 1

        # Cambio de peso si hay al menos 2 mediciones con peso
        measurements = (
            await self._session.scalars(
                select(PhysicalMeasurement)
                .where(
                    PhysicalMeasurement.user_id == user_id,
                    PhysicalMeasurement.weight_kg.is_not(None),
                )
                .order_by(PhysicalMeasurement.recorded_at.asc())
            )
        ).all()
        weight_delta_kg: float | None = None
        if len(measurements) >= 2 and measurements[0].weight_kg is not None and measurements[-1].weight_kg is not None:
            weight_delta_kg = round(measurements[-1].weight_kg - measurements[0].weight_kg, 1)

        # Total de planes generados listos
        plans_count = int(
            (
                await self._session.scalar(
                    select(func.count())
                    .select_from(WeeklyPlan)
                    .where(WeeklyPlan.user_id == user_id, WeeklyPlan.status == STATUS_READY)
                )
            )
            or 0
        )

        # Último plan listo (o el plan que contenga plan_date)
        latest_plan = await self._session.scalar(
            select(WeeklyPlan)
            .where(WeeklyPlan.user_id == user_id, WeeklyPlan.status == STATUS_READY)
            .order_by(WeeklyPlan.week_start.desc(), WeeklyPlan.generation_number.desc())
            .limit(1)
        )

        days: list[PlanDay] = []
        exercises: list[PlanExercise] = []
        scope: str = "week"
        day_title: str | None = None
        period_label = "Resumen semanal"

        if latest_plan is not None:
            if plan_date is not None:
                day_row = await self._session.scalar(
                    select(PlanDay).where(
                        PlanDay.plan_id == latest_plan.id,
                        PlanDay.plan_date == plan_date,
                    )
                )
                if day_row is not None:
                    scope = "day"
                    days = [day_row]
                    day_title = day_row.title
                    period_label = f"Sesión · {plan_date.strftime('%d/%m/%Y')}"
                    exercises = list(
                        (
                            await self._session.scalars(
                                select(PlanExercise)
                                .where(
                                    PlanExercise.plan_id == latest_plan.id,
                                    PlanExercise.plan_date == plan_date,
                                )
                                .order_by(PlanExercise.position)
                            )
                        ).all()
                    )

            if scope == "week":
                days = list(
                    (
                        await self._session.scalars(
                            select(PlanDay)
                            .where(PlanDay.plan_id == latest_plan.id)
                            .order_by(PlanDay.plan_date)
                        )
                    ).all()
                )
                exercises = list(
                    (
                        await self._session.scalars(
                            select(PlanExercise)
                            .where(PlanExercise.plan_id == latest_plan.id)
                            .order_by(PlanExercise.plan_date, PlanExercise.position)
                        )
                    ).all()
                )
                period_label = f"Semana del {latest_plan.week_start.strftime('%d/%m/%Y')}"

        total_minutes = sum(d.estimated_minutes for d in days)
        total_exercises = len(exercises)
        total_sets = sum(ex.sets for ex in exercises)
        total_reps = sum((ex.sets * ex.reps) for ex in exercises if ex.reps is not None)

        # Grupos musculares principales vía catálogo oficial
        catalog = ExerciseCatalog.get_instance()
        muscle_counts: Counter[str] = Counter()
        for ex in exercises:
            if ex.exercise_id:
                cat_ex = catalog.get(ex.exercise_id)
                if cat_ex and cat_ex.body_part:
                    label = _BODY_PART_ES.get(cat_ex.body_part.lower(), cat_ex.body_part.title())
                    muscle_counts[label] += 1
        top_muscles = [m for m, _ in muscle_counts.most_common(3)]

        return RecapMetricsOut(
            scope="day" if scope == "day" else "week",
            period_label=period_label,
            plan_date=plan_date if scope == "day" else None,
            day_title=day_title,
            nickname=user.nickname,
            level=profile.level,
            points=profile.points,
            ranking_position=ranking_position,
            goal=profile.goal,
            fitness_level=profile.fitness_level,
            training_days_count=len(days),
            total_minutes=total_minutes,
            total_exercises=total_exercises,
            total_sets=total_sets,
            total_reps=total_reps,
            top_muscles=top_muscles,
            plans_count=plans_count,
            weight_kg=profile.weight_kg,
            weight_delta_kg=weight_delta_kg,
        )

    async def _generate_quote(
        self, metrics: RecapMetricsOut, tone: QuoteTone
    ) -> tuple[str, QuoteSource]:
        if self._settings.AI_PROVIDER == "fake" or (
            not self._settings.GEMINI_API_KEY and self._genai_client is None
        ):
            return self._fallback_quote(metrics, tone), "fallback"

        try:
            client = self._genai_client or genai.Client(api_key=self._settings.GEMINI_API_KEY)
            model_name = self._settings.GEMINI_MODEL or self._settings.GEMINI_VIDEO_MODEL or "gemini-2.5-flash"

            # Zero-PII: solo métricas anonimizadas, nunca nickname, email ni IDs.
            anon_stats = {
                "alcance": "sesión del día" if metrics.scope == "day" else "semana de entrenamiento",
                "objetivo": _GOAL_ES.get(metrics.goal, metrics.goal),
                "nivel_fisico": _LEVEL_ES.get(metrics.fitness_level, metrics.fitness_level),
                "nivel_app": metrics.level,
                "puntos": metrics.points,
                "dias_entrenamiento": metrics.training_days_count,
                "minutos_totales": metrics.total_minutes,
                "ejercicios": metrics.total_exercises,
                "series_totales": metrics.total_sets,
                "grupos_musculares": metrics.top_muscles,
                "tono_deseado": tone,
            }

            prompt = (
                "Genera UNA sola frase motivacional corta en español (máximo 135 caracteres) para una tarjeta "
                "visual compartible de entrenamiento deportivo (Workout Recap). "
                f"Usa un tono {tone}. Basate en estas métricas reales del entrenamiento (sin mencionar datos personales):\n"
                f"{json.dumps(anon_stats, ensure_ascii=False)}"
            )

            config = types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=_QUOTE_SCHEMA,
                temperature=0.8,
                max_output_tokens=150,
                http_options=types.HttpOptions(timeout=8000),
            )

            response = await client.aio.models.generate_content(
                model=model_name,
                contents=prompt,
                config=config,
            )
            raw_text = (getattr(response, "text", None) or "").strip()
            if not raw_text:
                return self._fallback_quote(metrics, tone), "fallback"

            parsed = json.loads(raw_text)
            frase = str(parsed.get("frase", "")).strip()
            if not frase:
                return self._fallback_quote(metrics, tone), "fallback"

            return frase[:160], "ai"
        except Exception as exc:
            logger.warning("Fallo al generar frase motivacional con Gemini, usando fallback: %s", exc)
            return self._fallback_quote(metrics, tone), "fallback"

    def _fallback_quote(self, metrics: RecapMetricsOut, tone: QuoteTone) -> str:
        options = _FALLBACK_QUOTES.get(tone, _FALLBACK_QUOTES["energico"])
        idx = (metrics.total_sets + metrics.level + metrics.total_minutes) % len(options)
        return options[idx]

    async def _generate_image(
        self, metrics: RecapMetricsOut, style: ImageStyle, custom_prompt: str = ""
    ) -> tuple[str, QuoteSource]:
        if self._settings.AI_PROVIDER == "fake" or (
            not self._settings.GEMINI_API_KEY and self._genai_client is None
        ):
            return self._fallback_background_svg(style), "fallback"

        style_prompts: dict[ImageStyle, str] = {
            "neon_fit": "dark athletic studio background with glowing coral-orange and electric cyan dynamic light trails, sleek modern fitness energy",
            "cyberpunk": "futuristic cyberpunk gym aesthetic, deep violet and neon magenta synthwave grid, moody atmospheric lighting",
            "acuarela": "artistic warm watercolor wash texture in deep terracotta, amber and indigo ink splashes, clean organic paper feel",
            "comic": "bold pop-art comic book halftone dots and dynamic speed lines in deep crimson, navy and gold",
            "minimal_3d": "clean 3D abstract matte geometric spheres and soft studio shadows in warm slate and charcoal tones",
            "custom": f"custom athletic fitness visual concept inspired by: {custom_prompt}",
        }
        muscles_hint = ", ".join(metrics.top_muscles) if metrics.top_muscles else "full body athletic training"
        goal_hint = _GOAL_ES.get(metrics.goal, "entrenamiento físico")

        # Zero-PII: no se envían nombres, correos ni IDs.
        prompt = (
            f"Create a vertical 4:5 artistic background artwork for a fitness workout summary card. "
            f"Visual style: {style_prompts[style]}. "
            f"Subtle thematic inspiration: {goal_hint} ({muscles_hint}). "
            "CRITICAL RULES: NO text, NO words, NO numbers, NO letters, NO watermarks, NO logos. "
            "Keep the center area dark or visually calm with high-contrast depth so white overlay text remains legible."
        )

        try:
            client = self._genai_client or genai.Client(api_key=self._settings.GEMINI_API_KEY)
            model_name = self._settings.GEMINI_IMAGE_MODEL or "gemini-2.5-flash-image"
            config = types.GenerateContentConfig(
                response_modalities=["IMAGE"],
                http_options=types.HttpOptions(timeout=20000),
            )
            response = await client.aio.models.generate_content(
                model=model_name,
                contents=prompt,
                config=config,
            )

            candidates = getattr(response, "candidates", None) or []
            for cand in candidates:
                parts = getattr(getattr(cand, "content", None), "parts", None) or []
                for part in parts:
                    inline = getattr(part, "inline_data", None)
                    if inline and getattr(inline, "data", None):
                        raw = inline.data
                        b64 = base64.b64encode(raw).decode("ascii") if isinstance(raw, bytes) else str(raw)
                        mime = getattr(inline, "mime_type", None) or "image/png"
                        return f"data:{mime};base64,{b64}", "ai"

            return self._fallback_background_svg(style), "fallback"
        except Exception as exc:
            logger.warning("Fallo al generar fondo con Gemini Image, usando fallback: %s", exc)
            return self._fallback_background_svg(style), "fallback"

    def _fallback_background_svg(self, style: ImageStyle) -> str:
        palettes: dict[ImageStyle, tuple[str, str, str]] = {
            "neon_fit": ("#0F172A", "#FF5A36", "#22D3EE"),
            "cyberpunk": ("#1A0B2E", "#F43F5E", "#A855F7"),
            "acuarela": ("#2C1810", "#EA580C", "#FACC15"),
            "comic": ("#111827", "#EF4444", "#FBBF24"),
            "minimal_3d": ("#18181B", "#3F3F46", "#A1A1AA"),
            "custom": ("#0F172A", "#10B981", "#38BDF8"),
        }
        bg, c1, c2 = palettes[style]
        svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 675">'
            f'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
            f'<stop offset="0%" stop-color="{bg}"/><stop offset="100%" stop-color="#090D16"/></linearGradient></defs>'
            f'<rect width="540" height="675" fill="url(#g)"/>'
            f'<circle cx="460" cy="110" r="180" fill="{c1}" opacity="0.28"/>'
            f'<circle cx="90" cy="560" r="200" fill="{c2}" opacity="0.24"/>'
            f'<path d="M0 440 Q270 360 540 460 L540 675 L0 675 Z" fill="{c1}" opacity="0.14"/>'
            f"</svg>"
        )
        b64 = base64.b64encode(svg.encode("utf-8")).decode("ascii")
        return f"data:image/svg+xml;base64,{b64}"
