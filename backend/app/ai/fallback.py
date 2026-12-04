"""Deterministic template outputs used when the LLM is unavailable or keeps returning invalid data.

Responses built from these are flagged `degraded: true` so the UI can show a banner.
Every sentence is built only from stored data, so fallbacks cannot hallucinate.
"""

from app.entities.job import Requirement
from app.entities.match_result import MatchItem, MatchResult


def gap_explanation(item: MatchItem, req: Requirement, cv_skill_name: str | None, evidence: str | None) -> str:
    must = req.importance == "must_have"
    if item.status == "match":
        return f"Your CV shows {req.name}: \"{evidence}\"." if evidence else f"Your CV shows {req.name}."
    if item.reason_code == "years_below_min":
        return (
            f"{req.name} is in your CV, but this role asks for at least {req.min_years:g} years of it."
            if req.min_years else f"{req.name} is in your CV, but with less experience than the role asks for."
        )
    if item.status == "partial" and cv_skill_name:
        return (
            f"You have {cv_skill_name}, which is related to {req.name}, but {req.name} itself is not "
            f"mentioned in your CV."
        )
    return f"{req.name} is not mentioned in your CV" + (" and it is a must-have for this role." if must else ".")


def gap_summary(match: MatchResult, job_title: str, total: int) -> str:
    matched = sum(1 for i in match.items if i.status == "match")
    partial = sum(1 for i in match.items if i.status == "partial")
    return (
        f"For the {job_title} role you fully match {matched} of {total} requirements"
        f"{f' and partially match {partial}' if partial else ''}, covering "
        f"{match.must_have_coverage * 100:.0f}% of the must-have skills. Overall score: {match.score:.0f}/100."
    )


def roadmap_phase(skill_names: list[str], hours: int, is_last: bool) -> dict:
    skills = ", ".join(skill_names)
    activities = [
        f"Study the official documentation and getting-started guides for {skills}",
        f"Complete hands-on labs or exercises using {skills}",
        f"Spend about {hours} hours practising and taking notes on what you learn",
    ]
    if is_last:
        activities.append("Review everything from earlier phases and polish your portfolio")
    return {
        "objectives": [f"Understand the core concepts of {name}" for name in skill_names[:3]],
        "activities": activities,
        "project": f"Build a small working project that uses {skills} and publish it on GitHub",
        "milestone": f"You can demonstrate {skills} in a working project and explain the key concepts",
    }


def job_fit(matched: list[str], missing: list[str], total: int) -> str:
    text = f"You match {len(matched)} of {total} requirements"
    if matched:
        text += f", including {', '.join(matched[:3])}"
    text += "."
    if missing:
        text += f" Main gap: {missing[0]}."
    return text


def candidate_decision(best_label: str, best_score: float, best_must: float, runner: tuple[str, float] | None,
                       missing_must: list[str], matched: list[str]) -> dict:
    reasoning = (
        f"{best_label} has the highest compatibility score ({best_score:.0f}/100) and covers "
        f"{best_must * 100:.0f}% of the must-have requirements."
    )
    if runner:
        reasoning += f" The runner-up, {runner[0]}, scored {runner[1]:.0f}/100."
    risks = [f"No evidence of {name} in the CV" for name in missing_must[:3]] or ["No major must-have gaps found"]
    questions = [f"Can you describe any experience you have with {name}?" for name in missing_must[:2]]
    questions += [f"Walk us through a project where you used {name}." for name in matched[:3]]
    return {"reasoning": reasoning, "risks": risks, "interview_questions": questions[:5]}
