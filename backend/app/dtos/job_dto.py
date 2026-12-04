from datetime import datetime

from pydantic import BaseModel, Field, model_validator

from app.entities.job import EmploymentType, Importance, Job, JobStatus, JobVisibility, Requirement, Seniority


class CreateJobRequest(BaseModel):
    title: str | None = Field(default=None, max_length=120, description="Optional: extracted from the JD if omitted")
    company: str | None = Field(default=None, max_length=120)
    location: str | None = Field(default=None, max_length=120)
    employment_type: EmploymentType | None = None
    description: str | None = Field(default=None, min_length=30, max_length=15_000, description="JD text")
    jd_file_id: str | None = Field(default=None, description="Alternative to description: an uploaded JD file")
    status: JobStatus = "open"

    @model_validator(mode="after")
    def _one_source(self) -> "CreateJobRequest":
        if bool(self.description) == bool(self.jd_file_id):
            raise ValueError("Provide exactly one of 'description' or 'jd_file_id'")
        return self


class UpdateJobRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    company: str | None = Field(default=None, max_length=120)
    location: str | None = Field(default=None, max_length=120)
    employment_type: EmploymentType | None = None
    seniority: Seniority | None = None
    min_total_years: float | None = Field(default=None, ge=0, le=40)
    status: JobStatus | None = None


class RequirementInput(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    importance: Importance
    min_years: float | None = Field(default=None, ge=0, le=40)
    weight: float | None = Field(default=None, gt=0, le=10, description="Defaults: must_have 2, nice_to_have 1")


class UpdateRequirementsRequest(BaseModel):
    requirements: list[RequirementInput] = Field(min_length=1, max_length=50)


class JobResponse(BaseModel):
    id: str
    visibility: JobVisibility
    title: str
    company: str | None
    location: str | None
    employment_type: EmploymentType | None
    description: str
    seniority: Seniority | None
    min_total_years: float | None
    requirements: list[Requirement]
    status: JobStatus
    version: int
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_entity(cls, j: Job) -> "JobResponse":
        return cls(**j.model_dump(exclude={"created_by", "requirement_keys"}))


class JobBrief(BaseModel):
    id: str
    title: str
    company: str | None
    location: str | None
    employment_type: EmploymentType | None
    seniority: Seniority | None

    @classmethod
    def from_entity(cls, j: Job) -> "JobBrief":
        return cls(id=j.id, title=j.title, company=j.company, location=j.location,  # type: ignore[arg-type]
                   employment_type=j.employment_type, seniority=j.seniority)
