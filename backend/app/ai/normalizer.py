"""Map a skill term (as written by a person or the LLM) to one canonical key."""

import re
from dataclasses import dataclass

from app.ai.taxonomy import Taxonomy, norm_term

_SUFFIXES = (
    " programming language", " programming", " language", " framework", " frameworks",
    " development", " developer", " skills", " skill", " basics", " fundamentals",
)
_STRIP_CHARS = " \t\"'`,;:()[]{}*"
MAX_UNKNOWN_WORDS = 4
MAX_UNKNOWN_CHARS = 40


@dataclass(frozen=True)
class NormalizedSkill:
    key: str
    name: str
    category: str
    known: bool  # True = in the taxonomy


class SkillNormalizer:
    def __init__(self, taxonomy: Taxonomy) -> None:
        self.taxonomy = taxonomy

    @staticmethod
    def clean(raw: str) -> str:
        text = re.sub(r"\s+", " ", raw or "").strip(_STRIP_CHARS)
        return text.rstrip(".") if not text.lower().endswith((".js", ".net")) else text

    def normalize(self, raw: str) -> NormalizedSkill | None:
        clean = self.clean(raw)
        if not clean:
            return None
        key = self.taxonomy.lookup(clean)
        if key is None:
            lower = clean.lower()
            for suffix in _SUFFIXES:
                if lower.endswith(suffix):
                    key = self.taxonomy.lookup(clean[: -len(suffix)])
                    if key:
                        break
        if key is None:
            key = self.taxonomy.fuzzy_lookup(clean)
        if key is not None:
            skill = self.taxonomy.get(key)
            return NormalizedSkill(key=key, name=skill.name, category=skill.category, known=True)  # type: ignore[union-attr]

        # unknown term: keep it only if it looks like a keyword, not a sentence
        if len(clean) > MAX_UNKNOWN_CHARS or len(clean.split()) > MAX_UNKNOWN_WORDS:
            return None
        return NormalizedSkill(key=norm_term(clean), name=clean, category="Other", known=False)
