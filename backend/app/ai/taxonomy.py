"""Skill taxonomy: canonical skills, aliases, related skills and a word-boundary matcher.

Loaded once at startup from data/skill_taxonomy.json (static, versioned with the code).
"""

import json
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from rapidfuzz import fuzz, process

DEFAULT_PATH = Path(__file__).parent / "data" / "skill_taxonomy.json"

# A term must not be glued to letters/digits on the left, nor letters/digits/+/# on the right.
# This makes "Java" not match inside "JavaScript", and "C" not match inside "C++".
_LEFT = r"(?<![A-Za-z0-9])"
_RIGHT = r"(?![A-Za-z0-9+#])"


def norm_term(term: str) -> str:
    return re.sub(r"\s+", " ", term.strip().lower())


def term_body(term: str) -> str:
    return r"\s+".join(re.escape(part) for part in term.split())


@lru_cache(maxsize=4096)
def term_regex(term: str, case_sensitive: bool = False) -> re.Pattern:
    flags = 0 if case_sensitive else re.IGNORECASE
    return re.compile(_LEFT + term_body(term) + _RIGHT, flags)


@dataclass(frozen=True)
class SkillDef:
    key: str
    name: str
    category: str
    aliases: tuple[str, ...]
    related: frozenset[str]
    match_name: bool

    @property
    def match_terms(self) -> list[str]:
        """Terms matched in free text (the bare name is skipped when ambiguous)."""
        return ([self.name] if self.match_name else []) + list(self.aliases)


@dataclass(frozen=True)
class TermHit:
    key: str
    raw: str      # matched text exactly as in the source
    start: int
    end: int


class Taxonomy:
    def __init__(self, data: dict) -> None:
        self.version: int = data.get("version", 1)
        raw_related: dict[str, set[str]] = {}
        defs: list[tuple[str, dict]] = []
        for item in data["skills"]:
            key = norm_term(item["name"])
            defs.append((key, item))
            raw_related.setdefault(key, set()).update(norm_term(r) for r in item.get("related", []))
        # make "related" symmetric
        for key, rel in list(raw_related.items()):
            for other in rel:
                raw_related.setdefault(other, set()).add(key)

        self.skills: dict[str, SkillDef] = {}
        for key, item in defs:
            self.skills[key] = SkillDef(
                key=key,
                name=item["name"],
                category=item["category"],
                aliases=tuple(item.get("aliases", [])),
                related=frozenset(r for r in raw_related.get(key, set()) if r != key),
                match_name=item.get("match_name", True),
            )

        # lookup: every name and alias -> key (used to normalize LLM output)
        self._lookup: dict[str, str] = {}
        # match: terms safe to search for in free text -> key
        self._match: dict[str, str] = {}
        for skill in self.skills.values():
            for term in [skill.name, *skill.aliases]:
                self._lookup[norm_term(term)] = skill.key
            for term in skill.match_terms:
                self._match[norm_term(term)] = skill.key

        bodies = [term_body(t) for t in sorted(self._match, key=len, reverse=True)]
        self._pattern = re.compile(_LEFT + "(?:" + "|".join(bodies) + ")" + _RIGHT, re.IGNORECASE)
        self._fuzzy_choices = [t for t in self._lookup if len(t) >= 4]

    @classmethod
    def load(cls, path: Path = DEFAULT_PATH) -> "Taxonomy":
        with open(path, encoding="utf-8") as fh:
            return cls(json.load(fh))

    # --- queries ----------------------------------------------------------
    def get(self, key: str) -> SkillDef | None:
        return self.skills.get(key)

    def name_of(self, key: str, default: str | None = None) -> str:
        skill = self.skills.get(key)
        return skill.name if skill else (default or key)

    def category_of(self, key: str, default: str = "Other") -> str:
        skill = self.skills.get(key)
        return skill.category if skill else default

    def related(self, key: str) -> frozenset[str]:
        skill = self.skills.get(key)
        return skill.related if skill else frozenset()

    def lookup(self, term: str) -> str | None:
        return self._lookup.get(norm_term(term))

    def fuzzy_lookup(self, term: str, threshold: int = 92) -> str | None:
        t = norm_term(term)
        if len(t) < 4:
            return None
        best = process.extractOne(t, self._fuzzy_choices, scorer=fuzz.ratio, score_cutoff=threshold)
        return self._lookup[best[0]] if best else None

    def find_all(self, flat_text: str) -> list[TermHit]:
        """All taxonomy term occurrences in the text (deterministic layer 1)."""
        hits: list[TermHit] = []
        for m in self._pattern.finditer(flat_text):
            key = self._match.get(norm_term(m.group(0)))
            if key:
                hits.append(TermHit(key=key, raw=m.group(0), start=m.start(), end=m.end()))
        return hits

    def keys_in(self, text: str) -> set[str]:
        return {hit.key for hit in self.find_all(text)}
