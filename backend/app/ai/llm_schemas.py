"""Output schemas the LLM must satisfy.

Passed to Ollama as `format` (JSON-schema constrained decoding) and validated with Pydantic
afterwards. Kept flat and simple: constrained decoding is more reliable with simple schemas.
"""

from typing import Literal

from pydantic import BaseModel, Field


# --- CV extraction ----------------------------------------------------------
class LlmCvSkill(BaseModel):
    raw: str = Field(description="The skill/technology exactly as written in the CV")
    evidence: str = Field(description="Short verbatim quote from the CV that mentions it")
    years: float | None = Field(default=None, description="Years of experience ONLY if the CV states it")


class LlmCvExperience(BaseModel):
    title: str = Field(description="Job title exactly as written")
    start: str | None = Field(default=None, description="YYYY-MM or YYYY")
    end: str | None = Field(default=None, description="YYYY-MM, YYYY or 'present'")


class LlmEducation(BaseModel):
    level: Literal["none", "diploma", "bachelor", "master", "phd"]
    field: str | None = None


class LlmCvExtraction(BaseModel):
    skills: list[LlmCvSkill]
    experiences: list[LlmCvExperience]
    highest_education: LlmEducation | None = None
    certifications: list[str]


# --- JD extraction ----------------------------------------------------------
class LlmJdRequirement(BaseModel):
    raw: str = Field(description="Skill/technology exactly as written in the job description")
    importance: Literal["must_have", "nice_to_have"]
    min_years: float | None = None
    evidence: str


class LlmJdExtraction(BaseModel):
    title: str | None = None
    seniority: Literal["intern", "junior", "mid", "senior", "lead"] | None = None
    min_total_years: float | None = None
    requirements: list[LlmJdRequirement]


# --- Gap analysis -----------------------------------------------------------
class LlmGapExplanationItem(BaseModel):
    requirement_key: str
    text: str


class LlmGapExplanations(BaseModel):
    summary: str
    explanations: list[LlmGapExplanationItem]


# --- Roadmap ----------------------------------------------------------------
class LlmRoadmapPhase(BaseModel):
    phase_index: int
    objectives: list[str]
    activities: list[str]
    project: str
    milestone: str


class LlmRoadmap(BaseModel):
    phases: list[LlmRoadmapPhase]


# --- Job recommendations ----------------------------------------------------
class LlmJobFit(BaseModel):
    job_ref: str
    explanation: str


class LlmJobFits(BaseModel):
    items: list[LlmJobFit]


# --- Recruiter decision -----------------------------------------------------
class LlmCandidateDecision(BaseModel):
    recommended_ref: str
    runner_up_ref: str | None = None
    reasoning: str
    risks: list[str]
    interview_questions: list[str]
