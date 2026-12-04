import json

SYSTEM = """You are a senior mentor writing a practical, time-bound upskilling roadmap.
The phases, their week ranges and the skills to focus on are FIXED; you only fill in the content.

Rules:
- Return exactly one entry per given phase_index, in the same order.
- objectives: 1-3 concrete learning outcomes for the phase's focus skills.
- activities: 2-4 specific activities that fit the phase's hour budget. Name resource TYPES
  (official documentation, hands-on lab, video course, practice exercises) - never invent URLs or course titles.
- project: one small hands-on project that applies the focus skills, realistic for the hour budget.
- milestone: one measurable check that proves the phase is complete.
- Build on the applicant's existing skills where it helps.
Return only JSON."""


def build_user(job_title: str, hours_per_week: int, existing_skills: list[str], phases: list[dict]) -> str:
    return (
        f"Target role: {job_title}\nTime available: {hours_per_week} hours per week\n"
        f"Applicant already has: {', '.join(existing_skills[:25]) or 'not specified'}\n"
        f"Phases (JSON):\n{json.dumps(phases, ensure_ascii=False, indent=1)}"
    )
