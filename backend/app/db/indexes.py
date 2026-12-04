"""Idempotent index creation, run at startup (same path with or without Compose).

See docs/DATABASE.md for the reasoning behind each index.
"""

from pymongo import ASCENDING, DESCENDING, TEXT
from pymongo.asynchronous.database import AsyncDatabase

LLM_CALL_TTL_SECONDS = 7 * 24 * 3600


async def ensure_indexes(db: AsyncDatabase) -> None:
    await db.users.create_index([("email", ASCENDING)], unique=True, name="uniq_email")

    await db.files.create_index([("owner_id", ASCENDING), ("created_at", DESCENDING)], name="owner_recent")
    await db.files.create_index([("owner_id", ASCENDING), ("sha256", ASCENDING)], unique=True, name="uniq_owner_sha")

    await db.cv_profiles.create_index(
        [("file_id", ASCENDING), ("extractor_version", ASCENDING)], unique=True, name="uniq_file_version"
    )
    await db.cv_profiles.create_index([("owner_id", ASCENDING), ("created_at", DESCENDING)], name="owner_recent")
    await db.cv_profiles.create_index([("skill_keys", ASCENDING)], name="skill_keys")

    await db.jobs.create_index(
        [("visibility", ASCENDING), ("status", ASCENDING), ("created_at", DESCENDING)], name="listing"
    )
    await db.jobs.create_index([("requirement_keys", ASCENDING)], name="requirement_keys")
    await db.jobs.create_index([("created_by", ASCENDING)], name="created_by")
    await db.jobs.create_index([("title", TEXT), ("description", TEXT)], name="text_search")

    await db.match_results.create_index(
        [("profile_id", ASCENDING), ("job_id", ASCENDING)], unique=True, name="uniq_profile_job"
    )
    await db.match_results.create_index([("job_id", ASCENDING), ("score", DESCENDING)], name="job_ranking")
    await db.match_results.create_index([("profile_id", ASCENDING), ("score", DESCENDING)], name="profile_ranking")

    await db.gap_analyses.create_index([("applicant_id", ASCENDING), ("created_at", DESCENDING)], name="owner_recent")
    await db.gap_analyses.create_index([("match_id", ASCENDING)], name="match")

    await db.roadmaps.create_index([("applicant_id", ASCENDING), ("created_at", DESCENDING)], name="owner_recent")
    await db.roadmaps.create_index([("gap_analysis_id", ASCENDING)], name="gap")

    await db.evaluations.create_index([("job_id", ASCENDING), ("created_at", DESCENDING)], name="job_recent")
    await db.evaluations.create_index([("recruiter_id", ASCENDING)], name="recruiter")

    await db.applications.create_index(
        [("job_id", ASCENDING), ("applicant_id", ASCENDING)], unique=True, name="uniq_job_applicant"
    )
    await db.applications.create_index([("applicant_id", ASCENDING), ("created_at", DESCENDING)], name="applicant")

    await db.llm_calls.create_index(
        [("created_at", ASCENDING)], expireAfterSeconds=LLM_CALL_TTL_SECONDS, name="ttl_created_at"
    )
