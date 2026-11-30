import asyncio
import os
import tempfile
import uuid
from datetime import date
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from pydantic import ValidationError

from app.core.clock import Clock
from app.core.config import Settings
from app.core.errors import AppError
from app.modules.exercises.catalog import ExerciseCatalog
from app.modules.plan.models import PlanDay, PlanExercise, WeeklyPlan
from app.modules.routines.gemini_analyzer import GeminiVideoAnalyzer
from app.modules.routines.video_downloader import (
    MAX_VIDEO_DURATION_SECONDS,
    VideoDownloader,
    VideoDownloadError,
)
from app.modules.routines.matcher import ExerciseMatcher
from app.modules.routines.schemas import (
    AdjustParametersRequest,
    ExtractedExerciseOut,
    SaveRoutineRequest,
    VideoExtractRequest,
)
from app.modules.routines.service import RoutineService


# --- 1. Tests de Validación de Schemas ---

def test_video_extract_request_valid_platforms() -> None:
    valid_urls = [
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://youtu.be/dQw4w9WgXcQ",
        "https://www.youtube.com/shorts/abcdef12345",
        "https://www.instagram.com/reel/C123456789/",
        "https://instagram.com/p/C123456789/",
        "https://www.facebook.com/watch/?v=1234567890",
        "https://fb.watch/abcdef123/",
    ]
    for url in valid_urls:
        req = VideoExtractRequest(url=url)
        assert req.url == url


def test_video_extract_request_invalid_platforms() -> None:
    invalid_urls = [
        "",
        "   ",
        "https://tiktok.com/@user/video/123",
        "https://twitter.com/user/status/123",
        "https://vimeo.com/123456",
        "https://sitiodesconocido.com/video.mp4",
    ]
    for url in invalid_urls:
        with pytest.raises((ValidationError, ValueError)):
            VideoExtractRequest(url=url)


# --- 2. Tests de Descargador de Video ---

@pytest.mark.asyncio
async def test_video_downloader_duration_limit() -> None:
    downloader = VideoDownloader(max_duration_seconds=300)
    mock_ydl = MagicMock()
    mock_ydl.__enter__.return_value = mock_ydl
    mock_ydl.__exit__.return_value = None
    mock_ydl.extract_info.return_value = {"duration": 600}

    with patch("yt_dlp.YoutubeDL", return_value=mock_ydl):
        with pytest.raises(VideoDownloadError) as exc_info:
            await asyncio.to_thread(downloader._sync_download, "https://youtube.com/watch?v=123", "dummy_dir")
        assert exc_info.value.code == "VIDEO_TOO_LONG"


@pytest.mark.asyncio
async def test_video_downloader_private_video() -> None:
    import yt_dlp
    downloader = VideoDownloader()
    mock_ydl = MagicMock()
    mock_ydl.__enter__.return_value = mock_ydl
    mock_ydl.__exit__.return_value = None
    mock_ydl.extract_info.side_effect = yt_dlp.utils.DownloadError("Private video. Sign in if you've been granted access to this video")

    with patch("yt_dlp.YoutubeDL", return_value=mock_ydl):
        with pytest.raises(VideoDownloadError) as exc_info:
            await asyncio.to_thread(downloader._sync_download, "https://youtube.com/watch?v=123", "dummy_dir")
        assert exc_info.value.code == "VIDEO_PRIVATE"


# --- 3. Tests de Matching con Catálogo ---

def test_exercise_matcher_high_confidence_catalog_match() -> None:
    matcher = ExerciseMatcher()

    # Probar que 'Sentadilla con peso corporal' se mapea a '0514' con catálogo oficial
    result = matcher.match_exercise({
        "nombre_detectado": "Sentadilla libre",
        "series": 4,
        "repeticiones": 12,
        "tiempo_trabajo_segundos": None,
        "descanso_segundos": 60,
        "descripcion_tecnica": "Descender manteniendo espalda recta y rodillas estables.",
    })

    assert result.is_custom is False
    assert result.exercise_id == "0514"
    assert result.original_name == "Sentadilla libre"
    assert result.sets == 4
    assert result.reps == 12
    assert result.rest_seconds == 60
    assert result.image_url is not None
    assert result.gif_url is not None
    assert len(result.steps) >= 2


def test_exercise_matcher_unmatched_custom_exercise() -> None:
    matcher = ExerciseMatcher()

    # Ejercicio que no existe en el catálogo
    result = matcher.match_exercise({
        "nombre_detectado": "Rotación tibetana de muñecas con salto",
        "series": 3,
        "repeticiones": 15,
        "tiempo_trabajo_segundos": None,
        "descanso_segundos": 45,
        "descripcion_tecnica": "Codos pegados al cuerpo.",
    })

    assert result.is_custom is True
    assert result.exercise_id is None
    assert result.name == "Rotación tibetana de muñecas con salto"
    assert result.original_name == "Rotación tibetana de muñecas con salto"
    assert result.sets == 3
    assert result.reps == 15
    assert result.image_url is None
    assert result.gif_url is None
    assert any("Codos pegados" in step for step in result.steps)


# --- 4. Tests de Gemini Video Analyzer ---

@pytest.mark.asyncio
async def test_gemini_analyzer_mock_mode() -> None:
    settings = Settings(AI_PROVIDER="fake")
    analyzer = GeminiVideoAnalyzer(settings)

    result = await analyzer.analyze_video("dummy_path.mp4")

    assert "title" in result
    assert "description" in result
    assert "estimated_minutes" in result
    assert len(result["exercises"]) >= 3


@pytest.mark.asyncio
async def test_gemini_analyzer_adjust_parameters_by_level() -> None:
    settings = Settings(AI_PROVIDER="fake")
    analyzer = GeminiVideoAnalyzer(settings)

    exercises = [
        ExtractedExerciseOut(
            name="Sentadillas",
            original_name="Sentadillas",
            is_custom=False,
            exercise_id="0514",
            sets=3,
            reps=10,
            work_seconds=None,
            rest_seconds=60,
        ),
        ExtractedExerciseOut(
            name="Plancha abdominal",
            original_name="Plank",
            is_custom=False,
            exercise_id="0464",
            sets=3,
            reps=None,
            work_seconds=30,
            rest_seconds=45,
        ),
    ]

    # Nivel principiante: descansos mayores (75s), repeticiones moderadas
    beginner = await analyzer.adjust_parameters("beginner", exercises)
    assert beginner[0]["sets"] == 3
    assert beginner[0]["reps"] == 10
    assert beginner[0]["rest_seconds"] == 75
    assert beginner[1]["work_seconds"] == 30
    assert beginner[1]["rest_seconds"] == 75

    # Nivel avanzado: descansos menores (45s), series y repeticiones mayores
    advanced = await analyzer.adjust_parameters("advanced", exercises)
    assert advanced[0]["sets"] == 4
    assert advanced[0]["reps"] == 15
    assert advanced[0]["rest_seconds"] == 45
    assert advanced[1]["work_seconds"] == 60
    assert advanced[1]["rest_seconds"] == 45


# --- 5. Tests de Rutina Service y Persistencia en PlanDay ---

@pytest.mark.asyncio
async def test_routine_service_extract_from_video() -> None:
    settings = Settings(AI_PROVIDER="fake")
    clock = Clock()
    session = AsyncMock()

    service = RoutineService(session, settings, clock)
    user_id = uuid.uuid4()
    req = VideoExtractRequest(url="https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    res = await service.extract_from_video(user_id=user_id, request=req)

    assert res.title
    assert len(res.exercises) >= 3
    assert res.source_url == "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
    # Al menos un ejercicio debe haber sido emparejado con catálogo
    catalog_matched = [e for e in res.exercises if not e.is_custom]
    assert len(catalog_matched) >= 1


@pytest.mark.asyncio
async def test_routine_service_save_routine_monday_to_friday() -> None:
    settings = Settings(AI_PROVIDER="fake")
    clock = Clock()
    session = AsyncMock()

    # Simular que no existe plan previo
    session.scalar.return_value = None

    service = RoutineService(session, settings, clock)

    user_id = uuid.uuid4()
    # Fecha válida: 2026-11-02 (lunes)
    plan_date = date(2026, 11, 2)

    req = SaveRoutineRequest(
        title="Rutina de Pecho y Core",
        plan_date=plan_date,
        exercises=[
            ExtractedExerciseOut(
                name="Flexiones de pecho",
                original_name="Push ups",
                is_custom=False,
                exercise_id="0662",
                sets=3,
                reps=12,
                work_seconds=None,
                rest_seconds=60,
                technical_description="Buena técnica",
                steps=["Paso 1", "Paso 2"],
            )
        ],
    )

    resp = await service.save_routine(user_id, req)
    assert resp.plan_date == plan_date
    assert resp.exercise_count == 1
    assert resp.redirect_url == f"/plan/dia/{plan_date.isoformat()}"
    assert session.commit.called


@pytest.mark.asyncio
async def test_routine_service_save_routine_rejects_weekend() -> None:
    settings = Settings(AI_PROVIDER="fake")
    clock = Clock()
    session = AsyncMock()

    service = RoutineService(session, settings, clock)
    user_id = uuid.uuid4()
    # Fecha en sábado: 2026-11-07
    saturday_date = date(2026, 11, 7)

    req = SaveRoutineRequest(
        title="Rutina de Fin de Semana",
        plan_date=saturday_date,
        exercises=[
            ExtractedExerciseOut(
                name="Flexiones",
                original_name="Push ups",
                is_custom=False,
                exercise_id="0662",
                sets=3,
                reps=10,
                rest_seconds=60,
            )
        ],
    )

    with pytest.raises(AppError) as exc_info:
        await service.save_routine(user_id, req)

    assert exc_info.value.code == "INVALID_PLAN_DATE"


def test_plan_exercise_view_custom_without_exercise_id_has_no_gif() -> None:
    from app.modules.plan.service import _exercise_view

    custom_ex = PlanExercise(
        id=uuid.uuid4(),
        plan_id=uuid.uuid4(),
        plan_date=date(2026, 11, 30),
        position=1,
        name="Curl inclinado con mancuernas",
        sets=3,
        reps=10,
        work_seconds=None,
        rest_seconds=60,
        requires_machine=False,
        steps=["Paso del video 1", "Paso del video 2"],
        exercise_id=None,
    )

    view = _exercise_view(custom_ex)
    assert view.exercise_id is None
    assert view.gif_url is None
    assert view.image_url is None
    assert view.steps == ["Paso del video 1", "Paso del video 2"]
