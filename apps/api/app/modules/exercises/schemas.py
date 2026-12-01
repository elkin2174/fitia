from pydantic import BaseModel, ConfigDict


class _Strict(BaseModel):
    model_config = ConfigDict(strict=True, extra="ignore")


class ExerciseCandidate(_Strict):
    """Candidato compacto para el contexto y selección de la IA (cero tokens innecesarios)."""
    id: str
    name: str
    target: str
    equipment: str
    body_part: str


class ExerciseListItemOut(_Strict):
    id: str
    name: str
    category: str
    body_part: str
    equipment: str
    target: str
    muscle_group: str
    secondary_muscles: list[str]
    image_url: str
    gif_url: str
    attribution: str


class ExerciseDetailOut(ExerciseListItemOut):
    instructions_es: str
    steps_es: list[str]


class ExerciseListResponse(_Strict):
    items: list[ExerciseListItemOut]
    total: int
    page: int
    page_size: int
