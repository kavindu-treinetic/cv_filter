"""Grounding verifier (layer 3): nothing reaches the database unless it is in the source text.

* a skill is kept only if the term (or one of its taxonomy aliases) occurs in the document
* evidence is always a verbatim slice of the document (never the LLM's paraphrase)
* numbers (years) are kept only if the verbatim evidence states them
"""

import re

from rapidfuzz import fuzz

from app.ai.taxonomy import Taxonomy, norm_term, term_regex
from app.ai.text_utils import flatten, snippet

_YEARS_RE = re.compile(r"(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\b", re.IGNORECASE)


def locate_term(flat: str, raw: str, key: str, taxonomy: Taxonomy) -> list[tuple[int, int]]:
    """Spans where the skill occurs in `flat`. Empty list = not grounded."""
    skill = taxonomy.get(key)
    terms: dict[str, bool] = {}  # term -> case_sensitive
    if raw:
        ambiguous = skill is not None and not skill.match_name and norm_term(raw) == norm_term(skill.name)
        terms[raw] = ambiguous  # 'Go' / 'C' / 'R' only count when written exactly like that
    if skill is not None:
        for term in skill.match_terms:
            terms.setdefault(term, False)
    spans: set[tuple[int, int]] = set()
    for term, case_sensitive in terms.items():
        for m in term_regex(term, case_sensitive).finditer(flat):
            spans.add((m.start(), m.end()))
    return sorted(spans)


def verbatim_evidence(flat: str, llm_evidence: str | None, spans: list[tuple[int, int]], max_len: int = 160) -> str:
    """Use the LLM's evidence only if it is literally in the text and contains the skill; otherwise
    cut a snippet around the first occurrence. Either way the result is verbatim."""
    first = spans[0]
    ev = flatten(llm_evidence or "").strip(" .\"'")
    if len(ev) >= 8:
        idx = flat.lower().find(ev.lower())
        if idx >= 0:
            inside = [s for s in spans if s[0] >= idx and s[1] <= idx + len(ev)]
            if inside:
                if len(ev) <= max_len:
                    return flat[idx : idx + len(ev)]
                return snippet(flat, inside[0][0], inside[0][1], max_len)
    return snippet(flat, first[0], first[1], max_len)


def verified_years(evidence: str, years: float | None) -> float | None:
    """Keep a years value only when the verbatim evidence states that number of years."""
    if years is None or years <= 0 or years > 50:
        return None
    for m in _YEARS_RE.finditer(evidence):
        if abs(float(m.group(1)) - years) < 0.01:
            return float(m.group(1))
    return None


def text_contains(flat_lower: str, phrase: str, threshold: int = 90) -> bool:
    """Fuzzy containment for short phrases (titles, certifications, degree fields)."""
    phrase = flatten(phrase).lower()
    if len(phrase) < 2:
        return False
    if phrase in flat_lower:
        return True
    return len(phrase) >= 6 and fuzz.partial_ratio(phrase, flat_lower) >= threshold


def foreign_skills(text: str, allowed_keys: set[str], taxonomy: Taxonomy) -> list[str]:
    """Taxonomy skills mentioned in generated text that are not in the allowed set.

    Used to reject LLM explanations that bring in skills from nowhere."""
    found = taxonomy.keys_in(flatten(text))
    return sorted(taxonomy.name_of(k) for k in found - allowed_keys)
