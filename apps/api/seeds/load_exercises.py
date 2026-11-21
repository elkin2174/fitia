"""Carga idempotente de data/exercises.json (Exercises Dataset) en la base de datos (ADR-06).

Uso: python -m seeds.load_exercises
"""
import asyncio
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.config import get_settings
from app.core.db import create_engine
from app.modules.exercises.models import Exercise

DATA_FILE = Path(__file__).resolve().parents[1] / "data" / "exercises.json"


def read_exercises(path: Path = DATA_FILE) -> list[dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    records: list[dict[str, Any]] = []
    for item in data:
        img_name = Path(item.get("image", "")).name
        gif_name = Path(item.get("gif_url", "")).name
        raw_created_at = item.get("created_at")
        if raw_created_at:
            try:
                created_at = datetime.fromisoformat(raw_created_at.replace("Z", "+00:00"))
            except ValueError:
                created_at = datetime.now(timezone.utc)
        else:
            created_at = datetime.now(timezone.utc)

        records.append({
            "id": str(item["id"]),
            "name": str(item["name"]),
            "category": str(item.get("category", "")),
            "body_part": str(item.get("body_part", "")),
            "equipment": str(item.get("equipment", "")),
            "target": str(item.get("target", "")),
            "muscle_group": str(item.get("muscle_group", "")),
            "secondary_muscles": list(item.get("secondary_muscles", [])),
            "instructions_es": str(item.get("instructions", {}).get("es", "")),
            "steps_es": list(item.get("instruction_steps", {}).get("es", [])),
            "image_url": f"/api/v1/exercises/media/images/{img_name}" if img_name else "",
            "gif_url": f"/api/v1/exercises/media/videos/{gif_name}" if gif_name else "",
            "attribution": str(item.get("attribution", "© Gym visual — https://gymvisual.com/")),
            "created_at": created_at,
        })
    return records


async def load_exercises(connection: AsyncConnection, exercises: list[dict[str, Any]], batch_size: int = 250) -> int:
    """Inserta en lotes para optimizar la memoria y el rendimiento en PostgreSQL."""
    total = 0
    for i in range(0, len(exercises), batch_size):
        batch = exercises[i : i + batch_size]
        stmt = insert(Exercise).values(batch)
        stmt = stmt.on_conflict_do_update(
            index_elements=[Exercise.id],
            set_={
                "name": stmt.excluded.name,
                "category": stmt.excluded.category,
                "body_part": stmt.excluded.body_part,
                "equipment": stmt.excluded.equipment,
                "target": stmt.excluded.target,
                "muscle_group": stmt.excluded.muscle_group,
                "secondary_muscles": stmt.excluded.secondary_muscles,
                "instructions_es": stmt.excluded.instructions_es,
                "steps_es": stmt.excluded.steps_es,
                "image_url": stmt.excluded.image_url,
                "gif_url": stmt.excluded.gif_url,
                "attribution": stmt.excluded.attribution,
            },
        )
        await connection.execute(stmt)
        total += len(batch)
    return total


async def main() -> None:
    engine = create_engine(get_settings().DATABASE_URL_DIRECT)
    async with engine.begin() as connection:
        exercises = read_exercises()
        count = await load_exercises(connection, exercises)
    await engine.dispose()
    print(f"exercises: {count} ejercicios cargados/actualizados")


if __name__ == "__main__":
    asyncio.run(main())
