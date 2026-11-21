from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.ai.use_cases.weekly_plan.rules import normalize

DATA_PATH = Path(__file__).resolve().parents[3] / "data" / "exercises.json"


SPANISH_SYNONYMS: dict[str, str] = {
    # Flexiones y Pecho
    "sentadilla con peso corporal": "0514",
    "sentadillas": "0514",
    "sentadilla": "0514",
    "sentadilla libre": "0514",
    "sentadilla profunda": "0514",
    "sentadillas libres": "0514",
    "squat": "0514",
    "squats": "0514",
    "sentadilla con salto": "0514",
    "sentadillas con salto": "0514",
    "jump squat": "0514",
    "flexiones de brazos": "0259",
    "flexiones": "0662",
    "flexion": "0662",
    "flexiones de pecho": "0662",
    "flexion de pecho": "0662",
    "flexiones clasicas": "0662",
    "flexiones estandar": "0662",
    "flexiones tradicionales": "0662",
    "lagartijas": "0662",
    "push-up": "0662",
    "push up": "0662",
    "pushups": "0662",
    "push-ups": "0662",
    "flexiones diamante": "0259",
    "flexiones cerradas": "0259",
    "close-grip push-up": "0259",
    "flexiones inclinadas": "0499",
    "flexiones declinadas": "0342",
    "flexiones de rodillas": "0546",
    # Piernas
    "zancadas alternas": "3470",
    "zancadas": "3470",
    "zancada": "3470",
    "zancadas hacia adelante": "3470",
    "desplantes": "3470",
    "desplante": "3470",
    "estocadas": "3470",
    "estocada": "3470",
    "forward lunge": "3470",
    "lunges": "3470",
    "lunge": "3470",
    "sentadilla bulgara": "0178",
    "sentadillas bulgaras": "0178",
    "sentadilla isometrica en pared": "3769",
    "sentadilla en pared": "3769",
    "wall sit": "3769",
    "elevacion de talones": "1373",
    "elevaciones de talones": "1373",
    "elevacion de pantorrillas": "1373",
    "elevaciones de pantorrillas": "1373",
    "calf raise": "1373",
    "calf raises": "1373",
    "elevaciones de gemelos": "1373",
    # Glúteos y Cadena Posterior
    "puente de gluteos": "3013",
    "puente de gluteo": "3013",
    "puente para gluteos": "3013",
    "glute bridge": "3013",
    "hip thrust": "3013",
    "elevacion de cadera": "3013",
    "superman": "3293",
    "extensiones lumbares": "3293",
    # Core y Abdomen
    "plancha frontal": "0464",
    "plancha": "0464",
    "plancha abdominal": "0464",
    "plancha isometrica": "0464",
    "plank": "0464",
    "front plank": "0464",
    "plancha lateral": "0722",
    "side plank": "0722",
    "3/4 sit-up": "0001",
    "sit-up": "0001",
    "sit-ups": "0001",
    "sit up": "0001",
    "sit ups": "0001",
    "abdominales": "0001",
    "abdominal": "0001",
    "crunch": "0274",
    "crunches": "0274",
    "crunch abdominal": "0274",
    "encogimientos": "0274",
    "encogimientos abdominales": "0274",
    "abdominales cruzados": "0262",
    "crunches cruzados": "0262",
    "abdominales bicicleta": "0262",
    "bicycle crunch": "0262",
    "elevacion de piernas": "0574",
    "elevaciones de piernas": "0574",
    "leg raise": "0574",
    "leg raises": "0574",
    "escaladores": "0630",
    "escalador": "0630",
    "mountain climbers": "0630",
    "mountain climber": "0630",
    "tijeras": "3224",
    "saltos de tijera": "3224",
    "jumping jacks": "3224",
    "jumping jack": "3224",
    "burpees": "1160",
    "burpee": "1160",
    # Brazos y Hombros (Calistenia)
    "fondos de triceps en silla": "0129",
    "fondos en silla": "0129",
    "fondos en banco": "0139",
    "fondos para triceps": "0129",
    "fondos de pecho": "0251",
    "fondos": "0251",
    "dips": "0251",
    "dip": "0251",
    "dominadas": "0652",
    "dominada": "0652",
    "pull-up": "0652",
    "pull up": "0652",
    "pull-ups": "0652",
    "chin-up": "0253",
    "chin up": "0253",
    "remo invertido": "0498",
    "inverted row": "0498",
    # Gimnasio: Barra y Pesos Libres
    "press de banca con barra": "0025",
    "press de banca": "0025",
    "press de banca plano": "0025",
    "press plano": "0025",
    "press banca": "0025",
    "barbell bench press": "0025",
    "bench press": "0025",
    "press inclinado con barra": "0033",
    "press banca inclinado": "0033",
    "press plano con mancuernas": "0289",
    "press inclinado con mancuernas": "0314",
    "aperturas con mancuernas": "0308",
    "aperturas": "0308",
    "peso muerto": "0032",
    "peso muerto convencional": "0032",
    "peso muerto con barra": "0032",
    "deadlift": "0032",
    "barbell deadlift": "0032",
    "peso muerto rumano": "0034",
    "romanian deadlift": "0034",
    "sentadilla con barra": "0043",
    "sentadilla trasera con barra": "0043",
    "barbell squat": "0043",
    "barbell full squat": "0043",
    "remo con barra": "0027",
    "remo inclinado con barra": "0027",
    "barbell row": "0027",
    "remo con mancuerna": "0292",
    "remo con mancuernas": "0292",
    "dumbbell row": "0292",
    "press militar": "0041",
    "press militar con barra": "0041",
    "press de hombros": "0041",
    "overhead press": "0041",
    "press con mancuernas hombros": "0367",
    "press de hombros con mancuernas": "0367",
    "elevaciones laterales": "0977",
    "elevaciones laterales con mancuernas": "0977",
    "vuelos laterales": "0977",
    "lateral raise": "0977",
    "pajaros": "0335",
    "elevaciones posteriores": "0335",
    "curl de biceps": "0968",
    "curl de biceps con mancuernas": "0968",
    "curl de biceps con barra": "0031",
    "bicep curl": "0968",
    "curl martillo": "0313",
    "hammer curl": "0313",
    "press frances": "0042",
    "skull crusher": "0042",
    # Gimnasio: Máquinas y Poleas
    "prensa de piernas": "2287",
    "prensa": "2287",
    "prensa 45": "2287",
    "leg press": "2287",
    "jalon al pecho en polea": "0007",
    "jalon al pecho": "0007",
    "jalon polea": "0007",
    "lat pulldown": "0007",
    "jalon dorsal": "0007",
    "remo sentado en polea": "0861",
    "remo en polea": "0861",
    "seated cable row": "0861",
    "press de pecho en maquina": "2144",
    "press en maquina": "2144",
    "chest press machine": "2144",
    "extension de piernas en maquina": "0585",
    "extension de piernas": "0585",
    "extension de cuadriceps": "0585",
    "leg extension": "0585",
    "curl femoral en maquina": "3235",
    "curl femoral": "3235",
    "curl de piernas acostado": "3235",
    "leg curl": "3235",
    "extension de triceps en polea": "0172",
    "jalon de triceps en polea": "0172",
    "tricep pushdown": "0172",
    "aperturas en maquina contractora": "0172",
    "contractora": "0172",
    "pec deck": "0172",
    "face pull": "0174",
    "face pull en polea": "0174",
    "eliptica": "3224",
    "cinta de correr": "3224",
    "caminadora": "3224",
    "bicicleta estatica": "3224",
}


@dataclass(frozen=True)
class CatalogExercise:
    id: str
    name: str
    category: str
    body_part: str
    equipment: str
    target: str
    muscle_group: str
    secondary_muscles: tuple[str, ...]
    instructions_es: str
    steps_es: tuple[str, ...]
    image_url: str
    gif_url: str
    attribution: str
    requires_machine: bool


class ExerciseCatalog:
    _instance: ExerciseCatalog | None = None

    def __init__(self, data_path: Path = DATA_PATH) -> None:
        self._by_id: dict[str, CatalogExercise] = {}
        self._by_norm_name: dict[str, CatalogExercise] = {}
        self._by_body_part: dict[str, list[CatalogExercise]] = {}
        self._by_equipment: dict[str, list[CatalogExercise]] = {}

        if data_path.exists():
            raw_data = json.loads(data_path.read_text(encoding="utf-8"))
            for item in raw_data:
                ex_id = str(item["id"])
                name = str(item["name"])
                img_name = Path(item.get("image", "")).name
                gif_name = Path(item.get("gif_url", "")).name
                equip = str(item.get("equipment", "body weight"))
                bp = str(item.get("body_part", ""))

                steps_raw = item.get("instruction_steps", {}).get("es") or []
                clean_steps = [s.strip()[:200] for s in steps_raw if s.strip()]
                if not clean_steps:
                    instr = item.get("instructions", {}).get("es", "").strip()
                    if instr:
                        sentences = [s.strip()[:200] for s in instr.split(".") if s.strip()]
                        clean_steps = sentences[:4] if len(sentences) >= 2 else [instr[:200], "Mantén el control y la respiración durante todo el recorrido."]
                    else:
                        clean_steps = [
                            "Inicia en posición adecuada con buena alineación corporal.",
                            "Ejecuta el movimiento de forma controlada y regresa a la posición inicial.",
                        ]
                if len(clean_steps) < 2:
                    clean_steps.append("Mantén el control y la respiración durante todo el recorrido.")
                clean_steps = clean_steps[:4]

                entry = CatalogExercise(
                    id=ex_id,
                    name=name,
                    category=str(item.get("category", "")),
                    body_part=bp,
                    equipment=equip,
                    target=str(item.get("target", "")),
                    muscle_group=str(item.get("muscle_group", "")),
                    secondary_muscles=tuple(item.get("secondary_muscles") or ()),
                    instructions_es=str(item.get("instructions", {}).get("es", "")),
                    steps_es=tuple(clean_steps),
                    image_url=f"/api/v1/exercises/media/images/{img_name}" if img_name else "",
                    gif_url=f"/api/v1/exercises/media/videos/{gif_name}" if gif_name else "",
                    attribution=str(item.get("attribution", "© Gym visual — https://gymvisual.com/")),
                    requires_machine=(equip != "body weight"),
                )
                self._by_id[ex_id] = entry
                self._by_norm_name[normalize(name)] = entry
                self._by_body_part.setdefault(bp, []).append(entry)
                self._by_equipment.setdefault(equip, []).append(entry)

    @classmethod
    def get_instance(cls) -> ExerciseCatalog:
        if cls._instance is None:
            cls._instance = ExerciseCatalog()
        return cls._instance

    def get(self, exercise_id: str) -> CatalogExercise | None:
        return self._by_id.get(str(exercise_id).zfill(4)) or self._by_id.get(str(exercise_id))

    def get_by_name(self, name: str) -> CatalogExercise | None:
        return self._by_norm_name.get(normalize(name))

    def resolve(self, query: str) -> CatalogExercise | None:
        """Resuelve un ejercicio por ID, código entre corchetes, nombre exacto, sinónimos o subcadenas."""
        clean = query.strip()
        if not clean:
            return None
        # 1. Búsqueda directa por ID
        if ex := self.get(clean):
            return ex
        # 2. Búsqueda por patrón de 4 dígitos (p. ej. "[0001] 3/4 sit-up" o "0001 - bench press")
        import re
        if match := re.search(r"\b([0-9]{4})\b", clean):
            if ex := self.get(match.group(1)):
                return ex
        # 3. Búsqueda por nombre normalizado exacto en inglés
        if ex := self.get_by_name(clean):
            return ex
        # 4. Búsqueda por sinónimos comunes en español
        norm_clean = normalize(clean)
        if syn_id := SPANISH_SYNONYMS.get(norm_clean):
            if ex := self.get(syn_id):
                return ex
        # 5. Búsqueda por subcadena en sinónimos españoles
        for syn_phrase, syn_id in SPANISH_SYNONYMS.items():
            if syn_phrase in norm_clean or norm_clean in syn_phrase:
                if ex := self.get(syn_id):
                    return ex
        return None

    def find_best_match(self, query: str, *, has_machine_access: bool = False) -> CatalogExercise | None:
        """Fallback inteligente que garantiza mapear cualquier ejercicio a un ejercicio válido del catálogo."""
        if ex := self.resolve(query):
            return ex
        norm = normalize(query)
        keywords_to_body_part = {
            "pecho": "chest", "pectoral": "chest", "push": "chest", "flexion": "chest",
            "espalda": "back", "dorsal": "back", "pull": "back", "remo": "back", "dominada": "back",
            "pierna": "upper legs", "cuadricep": "upper legs", "sentadilla": "upper legs", "squat": "upper legs", "zancada": "upper legs", "lunge": "upper legs",
            "gluteo": "upper legs", "cadera": "upper legs",
            "abdomen": "waist", "core": "waist", "plancha": "waist", "abdominal": "waist", "crunch": "waist",
            "hombro": "shoulders", "deltoide": "shoulders", "militar": "shoulders",
            "brazo": "upper arms", "bicep": "upper arms", "tricep": "upper arms",
            "gemelo": "lower legs", "pantorrilla": "lower legs", "talon": "lower legs",
            "cardio": "cardio", "salto": "cardio",
        }
        for kw, bp in keywords_to_body_part.items():
            if kw in norm:
                candidates = self._by_body_part.get(bp, [])
                if not has_machine_access:
                    candidates = [e for e in candidates if e.equipment == "body weight"]
                if candidates:
                    return candidates[0]

        default_id = "0662" if not has_machine_access else "0025"
        return self.get(default_id)

    def all_exercises(self) -> list[CatalogExercise]:
        return list(self._by_id.values())

    def select_candidates(
        self,
        *,
        has_machine_access: bool,
        fitness_level: str = "beginner",
        goal: str = "general_health",
        target_count: int = 45,
    ) -> list[CatalogExercise]:
        """Selecciona una lista equilibrada y acotada de candidatos del catálogo según el perfil del usuario."""
        if not has_machine_access:
            available = [e for e in self._by_id.values() if e.equipment == "body weight"]
            staple_ids = [
                "0662", "0259", "0499",  # push-ups / rows
                "0514", "3470", "3769",  # squats / lunges / wall sit (legs)
                "3013",  # glute bridges (glutes)
                "0652", "0253", "0498", "3293",  # pull-ups / rows / superman (back)
                "0001", "0274", "0262", "0464", "0722", "0630",  # core
                "0139", "0251",  # dips (arms / chest)
                "1373",  # calf raises
                "3224", "1160",  # jumping jacks / burpees (cardio)
            ]
        else:
            available = list(self._by_id.values())
            staple_ids = [
                "0025", "0033", "0289", "0314", "0172", "2144",  # chest
                "0043", "0034", "2287", "0585", "3235",  # legs
                "0032", "0027", "0292", "0007", "0861", "0174",  # back
                "0041", "0367", "0977", "0335",  # shoulders
                "0968", "0031", "0313", "0042",  # arms
                "0001", "0464", "0262", "0630",  # core
                "0662", "0652", "0251",  # bodyweight compounds
                "3224",  # cardio
            ]

        # Excluir estiramientos y calistenia extrema en principiantes
        available = [e for e in available if "stretch" not in e.name.lower() and e.category != "stretching"]
        if fitness_level == "beginner":
            avoid_keywords = ("archer", "lever", "planche", "flag", "one arm", "single arm pull-up", "handstand")
            available = [e for e in available if not any(k in e.name.lower() for k in avoid_keywords)]

        staples = [self.get(sid) for sid in staple_ids if self.get(sid)]
        if not has_machine_access:
            staples = [s for s in staples if s.equipment == "body weight"]
        staples_set = {s.id for s in staples}

        body_part_priority = [
            "chest",
            "back",
            "upper legs",
            "waist",
            "upper arms",
            "shoulders",
            "cardio",
            "lower legs",
        ]

        by_part: dict[str, list[CatalogExercise]] = {}
        for ex in available:
            if ex.id not in staples_set:
                by_part.setdefault(ex.body_part, []).append(ex)

        selected = list(staples)
        for bp in body_part_priority:
            pool = by_part.get(bp, [])
            for ex in pool:
                if len(selected) >= target_count:
                    break
                selected.append(ex)
            if len(selected) >= target_count:
                break

        return selected[:target_count]

    def format_candidates_for_prompt(
        self,
        *,
        has_machine_access: bool,
        fitness_level: str = "beginner",
        goal: str = "general_health",
        target_count: int = 45,
    ) -> str:
        candidates = self.select_candidates(
            has_machine_access=has_machine_access,
            fitness_level=fitness_level,
            goal=goal,
            target_count=target_count,
        )
        lines = []
        for ex in candidates:
            steps_preview = " // ".join(ex.steps_es[:2])
            lines.append(f"- [{ex.id}] {ex.name} | Músculo: {ex.target} | Equipo: {ex.equipment} | Pasos: {steps_preview}")
        return "\n".join(lines)
