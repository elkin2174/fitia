from __future__ import annotations

import logging
import uuid
from datetime import date, timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock
from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import RateLimiter
from app.modules.plan.models import (
    STATUS_READY,
    PlanDay,
    PlanExercise,
    WeeklyPlan,
)
from app.modules.routines.analyzer import GeminiRoutineAnalyzer, GeminiVideoAnalyzer
from app.modules.routines.downloader import VideoDownloader
from app.modules.routines.matcher import ExerciseMatcher
from app.modules.routines.schemas import (
    AdjustParametersRequest,
    AdjustParametersResponse,
    ExtractRoutineRequest,
    ExtractedExercise,
    ExtractedRoutineResponse,
    SaveRoutineRequest,
    SaveRoutineResponse,
)

logger = logging.getLogger("fitia.routines.service")


class RoutineService:
    def __init__(
        self,
        session: AsyncSession,
        settings: Settings,
        clock: Clock,
        limiter: RateLimiter | None = None,
        downloader: VideoDownloader | None = None,
        analyzer: GeminiVideoAnalyzer | None = None,
        matcher: ExerciseMatcher | None = None,
    ) -> None:
        self._session = session
        self._settings = settings
        self._clock = clock
        self._limiter = limiter
        self._downloader = downloader or VideoDownloader(
            max_duration_seconds=settings.VIDEO_EXTRACTION_MAX_DURATION_SECONDS,
            max_size_bytes=settings.VIDEO_EXTRACTION_MAX_FILESIZE_MB * 1024 * 1024,
        )
        self._analyzer = analyzer or GeminiVideoAnalyzer(settings)
        self._matcher = matcher or ExerciseMatcher()

    async def extract_from_video(
        self, user_id: uuid.UUID, request: ExtractRoutineRequest
    ) -> ExtractedRoutineResponse:
        # Rate limit por usuario — check() lanza AppError(429) si excede el límite
        if self._limiter is not None:
            self._limiter.hit(
                key=f"user:{user_id}:video_extract",
                limit=self._settings.RATE_LIMIT_ROUTINE_EXTRACT_PER_USER,
                window_seconds=self._settings.RATE_LIMIT_ROUTINE_EXTRACT_WINDOW_MINUTES * 60,
            )

        logger.info("Iniciando extracción de rutina desde video para usuario %s: %s", user_id, request.url)

        if not self._analyzer.is_live:
            raw_analysis = await self._analyzer.analyze_video("")
        else:
            async with self._downloader.download_video(request.url) as local_video_path:
                raw_analysis = await self._analyzer.analyze_video(local_video_path)

        # Mapeo y enriquecimiento contra el catálogo oficial
        raw_exercises = raw_analysis.get("exercises") or []
        enriched_exercises: list[ExtractedExercise] = []

        for item in raw_exercises:
            detected_name = str(item.get("nombre_detectado") or "").strip()
            if not detected_name:
                continue
            enriched = self._matcher.enrich_exercise(
                detected_name=detected_name,
                sets=int(item.get("series") or 3),
                reps=item.get("repeticiones"),
                work_seconds=item.get("tiempo_trabajo_segundos"),
                rest_seconds=int(item.get("descanso_segundos") or 60),
                technical_description=str(item.get("descripcion_tecnica") or "").strip(),
            )
            enriched_exercises.append(enriched)

        if not enriched_exercises:
            raise AppError(
                422,
                "NO_EXERCISES_DETECTED",
                "No se detectaron ejercicios válidos en el video analizado.",
            )

        title = str(raw_analysis.get("title") or "Rutina Importada de Video").strip()[:60]
        desc = str(raw_analysis.get("description") or "Rutina desglosada automáticamente con IA.").strip()[:500]
        est_min = int(raw_analysis.get("estimated_minutes") or 30)
        est_min = max(5, min(120, est_min))

        return ExtractedRoutineResponse(
            title=title,
            description=desc,
            estimated_minutes=est_min,
            source_url=request.url,
            exercises=enriched_exercises,
        )

    async def adjust_parameters(self, request: AdjustParametersRequest) -> AdjustParametersResponse:
        adjusted = await self._analyzer.adjust_parameters_by_level(
            fitness_level=request.fitness_level,
            exercises=request.exercises,
        )
        return AdjustParametersResponse(
            fitness_level=request.fitness_level,
            exercises=adjusted,
        )

    async def save_routine(
        self, user_id: uuid.UUID, request: SaveRoutineRequest
    ) -> SaveRoutineResponse:
        today = self._clock.today_date()
        target_date = request.plan_date or today

        # Validación de día hábil (lunes a viernes, 1..5) requerido por la base de datos
        weekday = target_date.isoweekday()
        if weekday > 5:
            if request.plan_date is not None:
                raise AppError(
                    400,
                    "INVALID_PLAN_DATE",
                    "Las rutinas solo pueden programarse de lunes a viernes.",
                )
            # Si el usuario no especificó fecha y hoy es fin de semana, se programa para el próximo lunes
            target_date = today + timedelta(days=8 - weekday)
            weekday = 1

        week_start = target_date - timedelta(days=weekday - 1)

        # 1. Obtener o crear WeeklyPlan listo (status='ready')
        plan = await self._session.scalar(
            select(WeeklyPlan).where(
                WeeklyPlan.user_id == user_id,
                WeeklyPlan.week_start == week_start,
                WeeklyPlan.status == STATUS_READY,
            )
        )

        now = self._clock.now()
        if plan is None:
            plan = WeeklyPlan(
                id=uuid.uuid4(),
                user_id=user_id,
                week_start=week_start,
                start_date=target_date,
                status=STATUS_READY,
                generation_number=1,
                profile_snapshot={"source": "video_import"},
                prompt_version="video_v1",
                created_at=now,
                ready_at=now,
            )
            self._session.add(plan)
            await self._session.flush()

        # 2. Calcular minutos estimados de la rutina
        total_seconds = sum(
            ex.sets * (ex.work_seconds or 35) + max(0, ex.sets - 1) * ex.rest_seconds
            for ex in request.exercises
        )
        estimated_minutes = max(10, min(60, (total_seconds // 60) + 5))

        # 3. Obtener o crear PlanDay
        plan_day = await self._session.scalar(
            select(PlanDay).where(
                PlanDay.plan_id == plan.id,
                PlanDay.plan_date == target_date,
            )
        )

        if plan_day is None:
            plan_day = PlanDay(
                plan_id=plan.id,
                plan_date=target_date,
                title=request.title[:60],
                estimated_minutes=estimated_minutes,
            )
            self._session.add(plan_day)
            await self._session.flush()
        else:
            plan_day.title = request.title[:60]
            plan_day.estimated_minutes = estimated_minutes
            # Borrar ejercicios anteriores de ese día para reemplazar limpiamente
            await self._session.execute(
                delete(PlanExercise).where(
                    PlanExercise.plan_id == plan.id,
                    PlanExercise.plan_date == target_date,
                )
            )
            await self._session.flush()

        # 4. Insertar los ejercicios nuevos de la rutina
        for idx, ex in enumerate(request.exercises):
            requires_machine = (
                ex.equipment is not None
                and ex.equipment.lower() not in ("body weight", "none", "")
            )
            exercise_row = PlanExercise(
                id=uuid.uuid4(),
                plan_id=plan.id,
                plan_date=target_date,
                position=idx + 1,  # BD exige position >= 1
                name=ex.name,
                sets=ex.sets,
                reps=ex.reps,
                work_seconds=ex.work_seconds,
                rest_seconds=ex.rest_seconds,
                requires_machine=requires_machine,
                steps=ex.steps or [ex.technical_description or "Ejecuta con técnica controlada."],
                exercise_id=ex.exercise_id,  # None si es personalizado
            )
            self._session.add(exercise_row)

        await self._session.commit()

        redirect_url = f"/plan/dia/{target_date.isoformat()}"
        return SaveRoutineResponse(
            plan_id=plan.id,
            plan_date=target_date,
            redirect_url=redirect_url,
            exercise_count=len(request.exercises),
            message=f"Rutina guardada con éxito para el {target_date.strftime('%d/%m/%Y')}.",
        )
