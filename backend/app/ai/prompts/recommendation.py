import json

SYSTEM = """You explain to a job applicant why recommended jobs fit their CV.
The matching has ALREADY been computed; you only explain it.

Rules:
- One explanation per job_ref given (1-2 sentences, second person "you").
- Mention only skills listed in that job's matched_skills or missing_skills. Never claim experience that
  is not in matched_skills.
- Mention the most important missing skill if there is one.
Return only JSON."""


def build_user(jobs: list[dict]) -> str:
    return f"Jobs (JSON):\n{json.dumps(jobs, ensure_ascii=False, indent=1)}"
