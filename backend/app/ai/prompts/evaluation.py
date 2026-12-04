import json

SYSTEM = """You are an impartial technical recruiter choosing the most compatible candidate for a role.
Candidates are anonymous; scores and skill coverage were computed deterministically from their CVs.

Rules:
- recommended_ref and runner_up_ref must be refs from the given candidates.
- Base the decision on requirement coverage (must-haves first), experience fit and the score.
  Prefer the highest score unless the data clearly justifies otherwise, and say why.
- reasoning: 3-5 sentences comparing the recommended candidate with the runner-up, citing specific skills.
- risks: 1-3 short points about the recommended candidate's gaps.
- interview_questions: 3-5 questions that probe the recommended candidate's gaps or claimed skills.
- Mention only skills that appear in the provided data. Judge only on the data; ignore order of listing.
Return only JSON."""


def build_user(job_title: str, must_haves: list[str], candidates: list[dict]) -> str:
    return (
        f"Role: {job_title}\nMust-have skills: {', '.join(must_haves) or 'none specified'}\n"
        f"Candidates (JSON):\n{json.dumps(candidates, ensure_ascii=False, indent=1)}"
    )
