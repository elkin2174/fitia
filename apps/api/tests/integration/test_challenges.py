"""HU 17 - Reto de dominadas con conteo de repeticiones por visión artificial.

El conteo ocurre en el navegador (MediaPipe); la API solo guarda el resultado de cada intento.

Criterios de Aceptación:
- AC-17-1: El catálogo lista el reto de dominadas con el récord y los intentos del estudiante.
- AC-17-4: Al terminar, el intento se guarda (201) e indica si es un nuevo récord.
- AC-17-5: El historial reciente y el récord son personales (no se ven los de otro estudiante).
- AC-17-6: Validación (reps 0..100, reto existente) y rate limit por usuario.
- Seguridad: 401 sin sesión, 403 sin perfil, CSRF en la mutación.
"""
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import httpx
import pytest

from app.core.clock import FrozenClock
from app.core.config import Settings
from tests.conftest import Student, with_session

LIST_URL = "/api/v1/challenges"
PULL_UPS = "pull_ups_60s"
DETAIL_URL = f"{LIST_URL}/{PULL_UPS}"
ATTEMPTS_URL = f"{DETAIL_URL}/attempts"


@pytest.fixture
def attempt(client: httpx.AsyncClient) -> Callable[..., Any]:
    async def _attempt(token: str, reps: int, duration_seconds: int = 60, url: str = ATTEMPTS_URL) -> httpx.Response:
        return await client.post(
            url, json={"reps": reps, "duration_seconds": duration_seconds}, headers=with_session(token)
        )

    return _attempt


async def test_ac_17_1_catalogo_lista_reto_de_dominadas_sin_intentos(
    client: httpx.AsyncClient, student_with_profile: Student
) -> None:
    response = await client.get(LIST_URL, headers=with_session(student_with_profile.token))

    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    items = response.json()["items"]
    assert [i["code"] for i in items] == [PULL_UPS]
    pull_ups = items[0]
    assert pull_ups["slug"] == "dominadas"
    assert pull_ups["duration_seconds"] == 60
    assert pull_ups["exercise_id"] == "0652"
    assert pull_ups["best_reps"] is None
    assert pull_ups["attempts_count"] == 0
    assert pull_ups["recent_attempts"] == []


async def test_ac_17_4_primer_intento_es_record_y_se_guarda(
    client: httpx.AsyncClient, student_with_profile: Student, attempt: Callable[..., Any]
) -> None:
    response = await attempt(student_with_profile.token, 7)

    assert response.status_code == 201
    data = response.json()
    assert data["attempt"]["reps"] == 7
    assert data["attempt"]["duration_seconds"] == 60
    assert data["best_reps"] == 7
    assert data["previous_best_reps"] is None
    assert data["is_new_record"] is True

    detail = (await client.get(DETAIL_URL, headers=with_session(student_with_profile.token))).json()
    assert detail["best_reps"] == 7
    assert detail["attempts_count"] == 1
    assert [a["reps"] for a in detail["recent_attempts"]] == [7]


async def test_ac_17_4_record_se_mantiene_si_el_intento_es_menor(
    client: httpx.AsyncClient,
    student_with_profile: Student,
    attempt: Callable[..., Any],
    clock: FrozenClock,
) -> None:
    token = student_with_profile.token
    await attempt(token, 10)
    clock.advance(timedelta(minutes=5))
    lower = (await attempt(token, 6)).json()
    clock.advance(timedelta(minutes=5))
    higher = (await attempt(token, 12)).json()

    assert lower["is_new_record"] is False
    assert lower["best_reps"] == 10
    assert lower["previous_best_reps"] == 10
    assert higher["is_new_record"] is True
    assert higher["best_reps"] == 12
    assert higher["previous_best_reps"] == 10

    detail = (await client.get(DETAIL_URL, headers=with_session(token))).json()
    assert detail["best_reps"] == 12
    assert detail["attempts_count"] == 3
    assert [a["reps"] for a in detail["recent_attempts"]] == [12, 6, 10]  # más reciente primero


async def test_ac_17_4_cero_repeticiones_no_es_record(
    student_with_profile: Student, attempt: Callable[..., Any]
) -> None:
    data = (await attempt(student_with_profile.token, 0)).json()

    assert data["is_new_record"] is False
    assert data["best_reps"] == 0


async def test_ac_17_5_intentos_son_personales(
    client: httpx.AsyncClient,
    student_with_profile: Student,
    make_student: Callable[..., Any],
    complete_diagnostic: Callable[..., Any],
    attempt: Callable[..., Any],
) -> None:
    other = await make_student("otro.estudiante@correounivalle.edu.co")
    assert (await complete_diagnostic(other.token)).status_code == 201
    await attempt(other.token, 20)

    mine = (await client.get(DETAIL_URL, headers=with_session(student_with_profile.token))).json()
    assert mine["best_reps"] is None
    assert mine["attempts_count"] == 0

    first = (await attempt(student_with_profile.token, 5)).json()
    assert first["is_new_record"] is True


@pytest.mark.parametrize("reps", [-1, 101])
async def test_ac_17_6_reps_fuera_de_rango_422(
    student_with_profile: Student, attempt: Callable[..., Any], reps: int
) -> None:
    response = await attempt(student_with_profile.token, reps)

    assert response.status_code == 422


async def test_ac_17_6_reto_inexistente_404(
    client: httpx.AsyncClient, student_with_profile: Student, attempt: Callable[..., Any]
) -> None:
    token = student_with_profile.token
    detail = await client.get(f"{LIST_URL}/no_existe", headers=with_session(token))
    post = await attempt(token, 3, url=f"{LIST_URL}/no_existe/attempts")

    assert detail.status_code == 404
    assert detail.json()["error"]["code"] == "CHALLENGE_NOT_FOUND"
    assert post.status_code == 404


async def test_ac_17_6_rate_limit_por_usuario_429(
    student_with_profile: Student, attempt: Callable[..., Any], settings: Settings
) -> None:
    settings.RATE_LIMIT_CHALLENGE_ATTEMPTS_PER_USER = 2
    token = student_with_profile.token

    assert (await attempt(token, 1)).status_code == 201
    assert (await attempt(token, 2)).status_code == 201
    limited = await attempt(token, 3)

    assert limited.status_code == 429
    assert limited.json()["error"]["code"] == "RATE_LIMITED"
    assert "Retry-After" in limited.headers


async def test_seguridad_sin_sesion_401(client: httpx.AsyncClient) -> None:
    assert (await client.get(LIST_URL)).status_code == 401
    assert (await client.post(ATTEMPTS_URL, json={"reps": 3, "duration_seconds": 60})).status_code == 401


async def test_seguridad_sin_perfil_403(client: httpx.AsyncClient, student: Student) -> None:
    response = await client.get(LIST_URL, headers=with_session(student.token))

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "ONBOARDING_REQUIRED"


async def test_seguridad_mutacion_sin_csrf_403(client: httpx.AsyncClient, student_with_profile: Student) -> None:
    response = await client.post(
        ATTEMPTS_URL,
        json={"reps": 3, "duration_seconds": 60},
        headers={**with_session(student_with_profile.token), "X-Requested-With": ""},
    )

    assert response.status_code == 403
