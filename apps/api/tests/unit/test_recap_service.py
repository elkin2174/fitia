import json
import uuid
from datetime import UTC, date, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.clock import Clock
from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import RateLimiter
from app.modules.auth.models import User
from app.modules.plan.models import STATUS_READY, PlanDay, PlanExercise, WeeklyPlan
from app.modules.profile.models import PhysicalMeasurement, Profile
from app.modules.recap.schemas import RecapImageRequest, RecapQuoteRequest
from app.modules.recap.service import RecapService


def _make_session_mock(
    *,
    user: User | None,
    profile: Profile | None,
    ranking_ahead: int = 2,
    measurements: list[PhysicalMeasurement] | None = None,
    plans_count: int = 1,
    latest_plan: WeeklyPlan | None = None,
    days: list[PlanDay] | None = None,
    exercises: list[PlanExercise] | None = None,
    day_row: PlanDay | None = None,
) -> AsyncMock:
    session = AsyncMock()
    # Orden de llamadas scalar: user, profile, (ahead si public), plans_count, latest_plan, (day_row si plan_date)
    scalar_values: list[object] = [user, profile]
    if profile is not None and profile.is_public_ranking:
        scalar_values.append(ranking_ahead)
    scalar_values.append(plans_count)
    scalar_values.append(latest_plan)
    if day_row is not None:
        scalar_values.append(day_row)

    session.scalar = AsyncMock(side_effect=scalar_values)

    scalars_calls: list[list[object]] = [measurements or []]
    if latest_plan is not None:
        if day_row is not None:
            scalars_calls.append(exercises or [])
        else:
            scalars_calls.append(days or [])
            scalars_calls.append(exercises or [])

    def _make_scalars_result(items: list[object]) -> MagicMock:
        res = MagicMock()
        res.all.return_value = items
        return res

    session.scalars = AsyncMock(side_effect=[_make_scalars_result(c) for c in scalars_calls])
    return session


def _sample_user_and_profile(user_id: uuid.UUID) -> tuple[User, Profile]:
    now = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)
    user = User(
        id=user_id,
        email="atleta@correounivalle.edu.co",
        nickname="CamilaFit",
        password_hash="hash",
        program_code="3743",
        email_verified_at=now,
        created_at=now,
    )
    profile = Profile(
        user_id=user_id,
        goal="gain_muscle",
        term_weeks=12,
        fitness_level="intermediate",
        session_minutes=45,
        has_machine_access=True,
        weight_kg=64.0,
        height_cm=168.0,
        is_public_ranking=True,
        points=420,
        level=3,
        created_at=now,
        updated_at=now,
    )
    return user, profile


@pytest.mark.asyncio
async def test_recap_week_metrics_and_fake_quote() -> None:
    user_id = uuid.uuid4()
    plan_id = uuid.uuid4()
    user, profile = _sample_user_and_profile(user_id)
    now = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)

    plan = WeeklyPlan(
        id=plan_id,
        user_id=user_id,
        week_start=date(2026, 11, 30),
        start_date=date(2026, 11, 30),
        status=STATUS_READY,
        generation_number=1,
        profile_snapshot={},
        created_at=now,
        ready_at=now,
    )
    days = [
        PlanDay(plan_id=plan_id, plan_date=date(2026, 11, 30), title="Empuje superior", estimated_minutes=40),
        PlanDay(plan_id=plan_id, plan_date=date(2026, 12, 2), title="Pierna y core", estimated_minutes=45),
    ]
    exercises = [
        PlanExercise(
            id=uuid.uuid4(),
            plan_id=plan_id,
            plan_date=date(2026, 11, 30),
            position=1,
            name="Push-up",
            sets=4,
            reps=12,
            work_seconds=None,
            rest_seconds=60,
            requires_machine=False,
            steps=["Paso 1", "Paso 2"],
            exercise_id="0662",
        ),
        PlanExercise(
            id=uuid.uuid4(),
            plan_id=plan_id,
            plan_date=date(2026, 12, 2),
            position=1,
            name="Bodyweight squat",
            sets=4,
            reps=15,
            work_seconds=None,
            rest_seconds=60,
            requires_machine=False,
            steps=["Paso 1", "Paso 2"],
            exercise_id="0514",
        ),
    ]
    measurements = [
        PhysicalMeasurement(id=uuid.uuid4(), user_id=user_id, weight_kg=66.0, height_cm=168.0, recorded_at=now),
        PhysicalMeasurement(id=uuid.uuid4(), user_id=user_id, weight_kg=64.0, height_cm=168.0, recorded_at=now),
    ]

    session = _make_session_mock(
        user=user,
        profile=profile,
        ranking_ahead=4,
        measurements=measurements,
        plans_count=2,
        latest_plan=plan,
        days=days,
        exercises=exercises,
    )

    service = RecapService(session, Settings(AI_PROVIDER="fake"), Clock())
    res = await service.get_recap(user_id)

    assert res.metrics.scope == "week"
    assert res.metrics.nickname == "CamilaFit"
    assert res.metrics.ranking_position == 5
    assert res.metrics.training_days_count == 2
    assert res.metrics.total_minutes == 85
    assert res.metrics.total_exercises == 2
    assert res.metrics.total_sets == 8
    assert res.metrics.total_reps == 108  # 4*12 + 4*15
    assert res.metrics.weight_delta_kg == -2.0
    assert res.metrics.plans_count == 2
    assert len(res.metrics.top_muscles) >= 1
    assert res.quote_source == "fallback"
    assert len(res.motivational_quote) > 10


@pytest.mark.asyncio
async def test_recap_day_scope_and_ai_quote_zero_pii() -> None:
    user_id = uuid.uuid4()
    plan_id = uuid.uuid4()
    target_date = date(2026, 11, 30)
    user, profile = _sample_user_and_profile(user_id)
    now = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)

    plan = WeeklyPlan(
        id=plan_id,
        user_id=user_id,
        week_start=target_date,
        start_date=target_date,
        status=STATUS_READY,
        generation_number=1,
        profile_snapshot={},
        created_at=now,
        ready_at=now,
    )
    day_row = PlanDay(plan_id=plan_id, plan_date=target_date, title="Fuerza de torso", estimated_minutes=35)
    exercises = [
        PlanExercise(
            id=uuid.uuid4(),
            plan_id=plan_id,
            plan_date=target_date,
            position=1,
            name="Push-up",
            sets=3,
            reps=10,
            work_seconds=None,
            rest_seconds=60,
            requires_machine=False,
            steps=["Paso 1", "Paso 2"],
            exercise_id="0662",
        ),
    ]

    session = _make_session_mock(
        user=user,
        profile=profile,
        latest_plan=plan,
        day_row=day_row,
        exercises=exercises,
    )

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(
        return_value=SimpleNamespace(
            text=json.dumps({"frase": "Tres series más cerca de tu mejor versión."})
        )
    )

    service = RecapService(
        session,
        Settings(AI_PROVIDER="gemini", GEMINI_API_KEY="test-key"),
        Clock(),
        genai_client=mock_client,
    )
    res = await service.get_recap(user_id, plan_date=target_date)

    assert res.metrics.scope == "day"
    assert res.metrics.day_title == "Fuerza de torso"
    assert res.metrics.total_minutes == 35
    assert res.metrics.total_sets == 3
    assert res.quote_source == "ai"
    assert res.motivational_quote == "Tres series más cerca de tu mejor versión."

    # Verificar Zero-PII: ni el nickname ni el email deben viajar en el prompt a Gemini
    call_kwargs = mock_client.aio.models.generate_content.call_args.kwargs
    assert "CamilaFit" not in call_kwargs["contents"]
    assert "atleta@correounivalle.edu.co" not in call_kwargs["contents"]
    assert str(user_id) not in call_kwargs["contents"]


@pytest.mark.asyncio
async def test_recap_quote_fallback_on_ai_error_and_rate_limit() -> None:
    user_id = uuid.uuid4()
    user, profile = _sample_user_and_profile(user_id)

    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(side_effect=RuntimeError("Gemini timeout"))

    limiter = RateLimiter()
    settings = Settings(
        AI_PROVIDER="gemini",
        GEMINI_API_KEY="test-key",
        RATE_LIMIT_RECAP_QUOTE_PER_USER=1,
    )

    session1 = _make_session_mock(user=user, profile=profile)
    service = RecapService(session1, settings, Clock(), limiter=limiter, genai_client=mock_client)

    resp = await service.regenerate_quote(user_id, RecapQuoteRequest(tone="competitivo"))
    assert resp.quote_source == "fallback"
    assert len(resp.motivational_quote) > 10

    # Segundo intento debe disparar 429 por rate limit
    session2 = _make_session_mock(user=user, profile=profile)
    service2 = RecapService(session2, settings, Clock(), limiter=limiter, genai_client=mock_client)
    with pytest.raises(AppError) as exc_info:
        await service2.regenerate_quote(user_id, RecapQuoteRequest(tone="energico"))
    assert exc_info.value.status_code == 429
    assert exc_info.value.code == "RATE_LIMITED"


@pytest.mark.asyncio
async def test_recap_generate_image_ai_zero_pii_and_fallback() -> None:
    user_id = uuid.uuid4()
    user, profile = _sample_user_and_profile(user_id)

    fake_part = SimpleNamespace(
        inline_data=SimpleNamespace(data=b"png-bytes", mime_type="image/png")
    )
    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(
        return_value=SimpleNamespace(
            candidates=[SimpleNamespace(content=SimpleNamespace(parts=[fake_part]))]
        )
    )

    session = _make_session_mock(user=user, profile=profile)
    service = RecapService(
        session,
        Settings(AI_PROVIDER="gemini", GEMINI_API_KEY="test-key"),
        Clock(),
        genai_client=mock_client,
    )
    res = await service.generate_background(user_id, RecapImageRequest(style="cyberpunk"))
    assert res.image_source == "ai"
    assert res.style == "cyberpunk"
    assert res.image_data_url.startswith("data:image/png;base64,")

    call_kwargs = mock_client.aio.models.generate_content.call_args.kwargs
    assert "CamilaFit" not in call_kwargs["contents"]
    assert "atleta@correounivalle.edu.co" not in call_kwargs["contents"]

    # Fallback en modo fake
    session2 = _make_session_mock(user=user, profile=profile)
    service2 = RecapService(session2, Settings(AI_PROVIDER="fake"), Clock())
    res2 = await service2.generate_background(user_id, RecapImageRequest(style="acuarela"))
    assert res2.image_source == "fallback"
    assert res2.image_data_url.startswith("data:image/svg+xml;base64,")

    # Estilo personalizado exige prompt
    with pytest.raises(AppError) as exc_custom:
        await service.generate_background(user_id, RecapImageRequest(style="custom", custom_prompt="   "))
    assert exc_custom.value.code == "CUSTOM_PROMPT_REQUIRED"

    # Estilo personalizado con prompt válido incluye directrices fitness
    session3 = _make_session_mock(user=user, profile=profile)
    service3 = RecapService(
        session3,
        Settings(AI_PROVIDER="gemini", GEMINI_API_KEY="test-key"),
        Clock(),
        genai_client=mock_client,
    )
    res3 = await service3.generate_background(
        user_id, RecapImageRequest(style="custom", custom_prompt="Montañas al amanecer")
    )
    assert res3.style == "custom"
    assert res3.image_source == "ai"
    custom_call = mock_client.aio.models.generate_content.call_args.kwargs["contents"]
    assert "Montañas al amanecer" in custom_call
    assert "NO text" in custom_call
