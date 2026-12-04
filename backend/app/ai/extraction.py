"""Grounded keyword extraction for CVs and job descriptions (docs/PLAN.md §5).

  layer 1  taxonomy matcher         deterministic, always runs (also when the LLM is down)
  layer 2  LLM extraction           finds skills outside the taxonomy + context (years, titles, dates)
  layer 3  grounding verifier       drops anything that is not literally in the document
  layer 4  normalize + merge        one canonical key per skill, shared by CVs and JDs

The AI layer never writes to the database: services persist the results.
"""

import logging
import re
from dataclasses import dataclass, field
from datetime import date

from app.ai.grounding import locate_term, text_contains, verbatim_evidence, verified_years
from app.ai.llm_gateway import LLMGateway
from app.ai.llm_schemas import LlmCvExperience, LlmCvExtraction, LlmJdExtraction
from app.ai.normalizer import SkillNormalizer
from app.ai.prompts import cv_extraction, jd_extraction
from app.ai.taxonomy import Taxonomy
from app.ai.text_utils import clean_text, flatten, snippet, truncate
from app.core.config import Settings
from app.core.exceptions import LLMUnavailableError
from app.entities.cv_profile import Education, ProfileSkill
from app.entities.job import DEFAULT_WEIGHT, Requirement

logger = logging.getLogger(__name__)

MAX_PROFILE_SKILLS = 80
MAX_REQUIREMENTS = 30

# --- education keywords (deterministic check of the LLM's answer) -----------
_EDU_PATTERNS: dict[str, re.Pattern] = {
    "phd": re.compile(r"\b(ph\.?\s?d|doctorate|doctor of philosophy|dphil)\b", re.I),
    "master": re.compile(r"\b(master'?s?|m\.?\s?sc|msc|mba|m\.?\s?eng|m\.?\s?tech|m\.?\s?phil|m\.?\s?a\.)\b", re.I),
    "bachelor": re.compile(
        r"\b(bachelor'?s?|b\.?\s?sc|bsc|b\.?\s?eng|beng|b\.?\s?tech|btech|b\.?\s?a\.|b\.?\s?s\.|undergraduate degree)\b",
        re.I,
    ),
    "diploma": re.compile(r"\b(diploma|hnd|higher national|associate degree)\b", re.I),
}
_EDU_RANK = {"none": 0, "diploma": 1, "bachelor": 2, "master": 3, "phd": 4}

_NICE_RE = re.compile(r"nice[\s-]to[\s-]have|preferred|\bbonus\b|\bplus\b|advantage|desirable|good to have|optional", re.I)
_MUST_RE = re.compile(r"require|must|mandatory|essential|qualification|responsibilit|what you.?ll need", re.I)
_SENIORITY_RE: list[tuple[str, re.Pattern]] = [
    ("intern", re.compile(r"\bintern(ship)?\b", re.I)),
    ("lead", re.compile(r"\b(lead|principal|staff|head of)\b", re.I)),
    ("senior", re.compile(r"\b(senior|sr\.?)\b", re.I)),
    ("junior", re.compile(r"\b(junior|jr\.?|entry[\s-]level|graduate|trainee|associate)\b", re.I)),
    ("mid", re.compile(r"\b(mid[\s-]?level|intermediate)\b", re.I)),
]
_YEARS_EXP_RE = re.compile(r"(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)", re.I)
_PRESENT = {"present", "current", "now", "ongoing", "to date", "till date", "today"}


# --- shared helpers -----------------------------------------------------------
def detect_education(flat: str) -> Education | None:
    best = None
    for level, pattern in _EDU_PATTERNS.items():
        if pattern.search(flat) and (best is None or _EDU_RANK[level] > _EDU_RANK[best]):
            best = level
    return Education(level=best) if best else None  # type: ignore[arg-type]


def _parse_month(value: str | None, *, is_end: bool, today: date) -> date | None:
    if not value:
        return None
    v = value.strip().lower()
    if v in _PRESENT:
        return today
    m = re.fullmatch(r"(\d{4})[-/.](\d{1,2})", v)
    if m and 1 <= int(m.group(2)) <= 12:
        return date(int(m.group(1)), int(m.group(2)), 1)
    m = re.fullmatch(r"(\d{4})", v)
    if m:
        return date(int(m.group(1)), 12 if is_end else 1, 1)
    return None


def total_years_from_experiences(experiences: list[LlmCvExperience], flat: str, today: date | None = None) -> float | None:
    """Merge overlapping date ranges (never sum overlaps). Each year must appear in the CV text."""
    today = today or date.today()
    ranges: list[tuple[date, date]] = []
    for exp in experiences:
        start = _parse_month(exp.start, is_end=False, today=today)
        end = _parse_month(exp.end, is_end=True, today=today)
        if not start or not end or start > end or start.year < 1970 or end > today:
            continue
        if str(start.year) not in flat:
            continue
        if (exp.end or "").strip().lower() not in _PRESENT and str(end.year) not in flat:
            continue
        ranges.append((start, end))
    if not ranges:
        return None
    ranges.sort()
    merged = [list(ranges[0])]
    for start, end in ranges[1:]:
        if start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    months = sum((e.year - s.year) * 12 + (e.month - s.month) + 1 for s, e in merged)
    return round(months / 12, 1)


def _recency(exp: LlmCvExperience) -> tuple[bool, str, str]:
    end = (exp.end or "").strip().lower()
    return end in _PRESENT, end, (exp.start or "")


# --- results ----------------------------------------------------------------
@dataclass
class CvExtractionResult:
    skills: list[ProfileSkill]
    total_years_experience: float | None
    job_titles: list[str]
    highest_education: Education | None
    certifications: list[str]
    degraded: bool
    dropped_terms: list[str] = field(default_factory=list)


@dataclass
class JdExtractionResult:
    title: str | None
    seniority: str | None
    min_total_years: float | None
    requirements: list[Requirement]
    degraded: bool
    dropped_terms: list[str] = field(default_factory=list)


# --- CV -------------------------------------------------------------------------
class CvExtractor:
    def __init__(self, llm: LLMGateway, taxonomy: Taxonomy, settings: Settings) -> None:
        self.llm = llm
        self.taxonomy = taxonomy
        self.normalizer = SkillNormalizer(taxonomy)
        self.settings = settings

    async def extract(self, raw_text: str) -> CvExtractionResult:
        text = clean_text(raw_text)
        flat = flatten(text)
        flat_lower = flat.lower()

        # layer 1: taxonomy
        skills: dict[str, ProfileSkill] = {}
        for hit in self.taxonomy.find_all(flat):
            if hit.key in skills:
                skills[hit.key].mentions += 1
                continue
            skill = self.taxonomy.get(hit.key)
            skills[hit.key] = ProfileSkill(
                key=hit.key, name=skill.name, raw=hit.raw, category=skill.category,  # type: ignore[union-attr]
                evidence=snippet(flat, hit.start, hit.end), sources=["taxonomy"], mentions=1,
            )

        # layer 2: LLM
        try:
            llm = await self.llm.generate(
                task="cv_extraction",
                system=cv_extraction.SYSTEM,
                user=cv_extraction.build_user(truncate(text, self.settings.max_cv_chars)),
                schema=LlmCvExtraction,
                temperature=0.0,
            )
        except LLMUnavailableError as exc:
            logger.warning("CV extraction degraded: %s", exc)
            return CvExtractionResult(
                skills=self._sorted(skills), total_years_experience=None, job_titles=[],
                highest_education=detect_education(flat), certifications=[], degraded=True,
            )

        # layers 3 + 4: ground, normalize, merge
        dropped: list[str] = []
        for item in llm.skills[: MAX_PROFILE_SKILLS * 2]:
            norm = self.normalizer.normalize(item.raw)
            if norm is None:
                dropped.append(item.raw)
                continue
            spans = locate_term(flat, self.normalizer.clean(item.raw), norm.key, self.taxonomy)
            if not spans:
                dropped.append(item.raw)
                continue
            evidence = verbatim_evidence(flat, item.evidence, spans)
            years = verified_years(evidence, item.years)
            existing = skills.get(norm.key)
            if existing:
                if "llm" not in existing.sources:
                    existing.sources.append("llm")
                if years is not None and existing.years is None:
                    existing.years = years
                    existing.evidence = evidence
                continue
            skills[norm.key] = ProfileSkill(
                key=norm.key, name=norm.name if norm.known else self.normalizer.clean(item.raw),
                raw=flat[spans[0][0] : spans[0][1]], category=norm.category, years=years,
                evidence=evidence, sources=["llm"], mentions=len(spans),
            )

        experiences = [e for e in llm.experiences if e.title and text_contains(flat_lower, e.title)]
        titles: list[str] = []
        for exp in sorted(experiences, key=_recency, reverse=True):
            title = flatten(exp.title)
            if title.lower() not in {t.lower() for t in titles}:
                titles.append(title)

        education = detect_education(flat)
        if llm.highest_education and llm.highest_education.level != "none":
            pattern = _EDU_PATTERNS.get(llm.highest_education.level)
            if pattern and pattern.search(flat):
                field_ = llm.highest_education.field
                education = Education(
                    level=llm.highest_education.level,
                    field=flatten(field_) if field_ and text_contains(flat_lower, field_) else None,
                )

        certifications = []
        for cert in llm.certifications:
            cert = flatten(cert)
            if cert and len(cert) <= 120 and text_contains(flat_lower, cert) and cert not in certifications:
                certifications.append(cert)

        if dropped:
            logger.info("Dropped %d ungrounded CV terms: %s", len(dropped), dropped[:10])
        return CvExtractionResult(
            skills=self._sorted(skills),
            total_years_experience=total_years_from_experiences(experiences, flat),
            job_titles=titles[:5],
            highest_education=education,
            certifications=certifications[:10],
            degraded=False,
            dropped_terms=dropped,
        )

    @staticmethod
    def _sorted(skills: dict[str, ProfileSkill]) -> list[ProfileSkill]:
        ordered = sorted(skills.values(), key=lambda s: (-len(s.sources), -s.mentions, s.name.lower()))
        return ordered[:MAX_PROFILE_SKILLS]


# --- JD -------------------------------------------------------------------------
class JdExtractor:
    def __init__(self, llm: LLMGateway, taxonomy: Taxonomy, settings: Settings) -> None:
        self.llm = llm
        self.taxonomy = taxonomy
        self.normalizer = SkillNormalizer(taxonomy)
        self.settings = settings

    def _taxonomy_requirements(self, text: str) -> dict[str, Requirement]:
        """Deterministic requirements with importance from section headings / line wording."""
        found: dict[str, Requirement] = {}
        section_nice = False
        for line in text.split("\n"):
            stripped = line.strip()
            if not stripped:
                continue
            is_heading = len(stripped) < 70 and (stripped.endswith(":") or not re.search(r"[.,;]", stripped))
            if is_heading and _NICE_RE.search(stripped):
                section_nice = True
            elif is_heading and _MUST_RE.search(stripped):
                section_nice = False
            nice = section_nice or bool(_NICE_RE.search(stripped))
            for hit in self.taxonomy.find_all(flatten(stripped)):
                importance = "nice_to_have" if nice else "must_have"
                current = found.get(hit.key)
                if current and (current.importance == "must_have" or importance == "nice_to_have"):
                    continue
                skill = self.taxonomy.get(hit.key)
                found[hit.key] = Requirement(
                    key=hit.key, name=skill.name, category=skill.category,  # type: ignore[union-attr]
                    importance=importance, weight=DEFAULT_WEIGHT[importance],
                )
        return found

    async def extract(self, raw_text: str) -> JdExtractionResult:
        text = clean_text(raw_text)
        flat = flatten(text)
        flat_lower = flat.lower()
        requirements = self._taxonomy_requirements(text)

        try:
            llm: LlmJdExtraction | None = await self.llm.generate(
                task="jd_extraction",
                system=jd_extraction.SYSTEM,
                user=jd_extraction.build_user(truncate(text, self.settings.max_jd_chars)),
                schema=LlmJdExtraction,
                temperature=0.0,
            )
        except LLMUnavailableError as exc:
            logger.warning("JD extraction degraded: %s", exc)
            llm = None

        dropped: list[str] = []
        title = seniority = None
        min_total_years = None
        if llm:
            for item in llm.requirements[: MAX_REQUIREMENTS * 2]:
                norm = self.normalizer.normalize(item.raw)
                if norm is None:
                    dropped.append(item.raw)
                    continue
                spans = locate_term(flat, self.normalizer.clean(item.raw), norm.key, self.taxonomy)
                if not spans:
                    dropped.append(item.raw)
                    continue
                evidence = verbatim_evidence(flat, item.evidence, spans)
                min_years = verified_years(evidence, item.min_years)
                requirements[norm.key] = Requirement(
                    key=norm.key, name=norm.name if norm.known else self.normalizer.clean(item.raw),
                    category=norm.category, importance=item.importance, min_years=min_years,
                    weight=DEFAULT_WEIGHT[item.importance],
                )
            if llm.title and text_contains(flat_lower, llm.title):
                title = flatten(llm.title)[:120]
            if llm.seniority and re.search(llm.seniority, flat_lower):
                seniority = llm.seniority
            if llm.min_total_years and any(
                abs(float(m.group(1)) - llm.min_total_years) < 0.01 for m in _YEARS_EXP_RE.finditer(flat)
            ):
                min_total_years = llm.min_total_years

        if title is None:
            first_line = next((ln.strip() for ln in text.split("\n") if ln.strip()), "")
            title = first_line[:120] if 0 < len(first_line) <= 120 else None
        if seniority is None:
            probe = title or flat[:300]
            seniority = next((lvl for lvl, rx in _SENIORITY_RE if rx.search(probe)), None)
        if llm is None and min_total_years is None:
            m = _YEARS_EXP_RE.search(flat)
            min_total_years = float(m.group(1)) if m and float(m.group(1)) <= 30 else None

        ordered = sorted(requirements.values(), key=lambda r: (r.importance != "must_have", r.name.lower()))
        return JdExtractionResult(
            title=title, seniority=seniority, min_total_years=min_total_years,
            requirements=ordered[:MAX_REQUIREMENTS], degraded=llm is None, dropped_terms=dropped,
        )
