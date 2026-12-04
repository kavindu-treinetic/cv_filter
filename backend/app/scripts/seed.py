"""Seed demo data: one recruiter, one applicant, ~15 open jobs (no LLM needed).

    python -m app.scripts.seed            # idempotent: skips jobs that already exist
    python -m app.scripts.seed --reset    # deletes the demo recruiter's jobs first

Demo logins (local only):
    recruiter@example.com / Demo@12345
    applicant@example.com / Demo@12345
"""

import argparse
import asyncio

from app.ai.normalizer import SkillNormalizer
from app.ai.taxonomy import Taxonomy
from app.core.config import get_settings
from app.core.security import hash_password
from app.db.indexes import ensure_indexes
from app.db.mongo import Mongo
from app.entities.job import DEFAULT_WEIGHT, Job, Requirement
from app.entities.user import User
from app.repositories.base_repository import to_object_id
from app.repositories.job_repository import JobRepository
from app.repositories.user_repository import UserRepository

PASSWORD = "Demo@12345"

# title, company, location, type, seniority, min_years, must-have, nice-to-have, summary
JOBS = [
    ("Senior Java Backend Engineer", "Nimbus Fintech", "Colombo", "full_time", "senior", 5,
     ["Java", "Spring Boot", "Microservices", "PostgreSQL", "Docker", "REST APIs"], ["Kubernetes", "Apache Kafka", "AWS"],
     "Design and build high-throughput payment microservices."),
    ("Python Backend Developer", "DataLeaf", "Remote", "full_time", "mid", 3,
     ["Python", "FastAPI", "PostgreSQL", "REST APIs", "Docker"], ["Redis", "AWS", "pytest"],
     "Build APIs that power our analytics platform."),
    ("Frontend Engineer (React)", "PixelCraft", "Colombo", "full_time", "mid", 2,
     ["React", "TypeScript", "HTML", "CSS"], ["Next.js", "Redux", "Jest", "Figma"],
     "Create fast, accessible user interfaces for our SaaS product."),
    ("Full Stack JavaScript Developer", "Lanka Commerce", "Kandy", "full_time", "mid", 3,
     ["JavaScript", "Node.js", "React", "MongoDB", "REST APIs"], ["TypeScript", "Docker", "GraphQL"],
     "Own features end-to-end across our e-commerce stack."),
    ("DevOps Engineer", "CloudOps Asia", "Remote", "full_time", "mid", 3,
     ["Docker", "Kubernetes", "CI/CD", "Linux", "AWS"], ["Terraform", "Ansible", "Prometheus", "Grafana"],
     "Automate infrastructure and keep our platforms reliable."),
    ("Data Engineer", "InsightWorks", "Colombo", "full_time", "mid", 3,
     ["Python", "SQL", "Apache Spark", "ETL", "Apache Airflow"], ["Apache Kafka", "Snowflake", "AWS"],
     "Build batch and streaming data pipelines."),
    ("Machine Learning Engineer", "Cognitiv Labs", "Remote", "full_time", "senior", 4,
     ["Python", "Machine Learning", "PyTorch", "Docker"], ["LLMs", "MLOps", "Kubernetes", "NLP"],
     "Train, evaluate and ship ML models to production."),
    ("Flutter Mobile Developer", "AppNest", "Colombo", "contract", "mid", 2,
     ["Flutter", "Dart", "REST APIs", "Git"], ["Firebase", "iOS", "Android"],
     "Build cross-platform mobile apps for our clients."),
    ("Android Developer", "MoveIt", "Galle", "full_time", "junior", 1,
     ["Android", "Kotlin", "Git"], ["Java", "Firebase", "REST APIs"],
     "Develop and maintain our Android ride-sharing app."),
    ("QA Automation Engineer", "QualityFirst", "Colombo", "full_time", "mid", 2,
     ["Test Automation", "Selenium", "Java", "CI/CD"], ["Cypress", "Postman", "Jira"],
     "Automate regression testing for web and API products."),
    ("Data Analyst", "RetailIQ", "Colombo", "full_time", "junior", 1,
     ["SQL", "Excel", "Power BI", "Data Analysis"], ["Python", "Tableau", "Statistics"],
     "Turn sales data into insights for business teams."),
    ("Cloud Solutions Architect", "SkyBridge", "Remote", "full_time", "lead", 7,
     ["AWS", "System Design", "Terraform", "Microservices", "Kubernetes"], ["Azure", "Google Cloud", "Leadership"],
     "Design secure, scalable cloud architectures for enterprise clients."),
    (".NET Developer", "FinServe", "Colombo", "full_time", "mid", 3,
     ["C#", ".NET", "Microsoft SQL Server", "REST APIs"], ["Azure", "Angular", "Docker"],
     "Build and maintain core banking services."),
    ("UI/UX Designer", "PixelCraft", "Colombo", "full_time", "mid", 2,
     ["Figma", "UI/UX", "Communication"], ["Adobe XD", "HTML", "CSS"],
     "Design intuitive product experiences from research to prototype."),
    ("Software Engineering Intern", "Nimbus Fintech", "Colombo", "internship", "intern", None,
     ["Java", "OOP", "Git"], ["Spring Boot", "SQL", "Problem Solving"],
     "Learn by shipping real features with a senior mentor."),
]


def build_description(title: str, company: str, summary: str, must: list[str], nice: list[str],
                      min_years: float | None) -> str:
    lines = [f"{title} - {company}", "", summary, "", "Requirements:"]
    if min_years:
        lines.append(f"- {min_years:g}+ years of professional experience")
    lines += [f"- Experience with {skill}" for skill in must]
    lines += ["", "Nice to have:"] + [f"- {skill}" for skill in nice]
    return "\n".join(lines)


async def _user(users: UserRepository, email: str, role: str, name: str, company: str | None) -> User:
    existing = await users.get_by_email(email)
    if existing:
        return existing
    return await users.insert(User(email=email, password_hash=hash_password(PASSWORD), role=role,  # type: ignore[arg-type]
                                   full_name=name, company_name=company))


async def main(reset: bool) -> None:
    settings = get_settings()
    mongo = Mongo(settings.mongo_uri, settings.mongo_db)
    await ensure_indexes(mongo.db)
    users, jobs = UserRepository(mongo.db), JobRepository(mongo.db)
    normalizer = SkillNormalizer(Taxonomy.load())

    recruiter = await _user(users, "recruiter@example.com", "recruiter", "Demo Recruiter", "Demo Talent Co")
    await _user(users, "applicant@example.com", "applicant", "Demo Applicant", None)

    if reset:
        deleted = await jobs.delete_many({"created_by": to_object_id(recruiter.id)})
        print(f"Deleted {deleted} demo job(s)")

    existing = {j.title for j in await jobs.list_by_creator(recruiter.id)}  # type: ignore[arg-type]
    created = 0
    for title, company, location, etype, seniority, min_years, must, nice, summary in JOBS:
        if title in existing:
            continue
        requirements = []
        for names, importance in ((must, "must_have"), (nice, "nice_to_have")):
            for name in names:
                norm = normalizer.normalize(name)
                assert norm and norm.known, f"'{name}' is not in the taxonomy"
                requirements.append(Requirement(key=norm.key, name=norm.name, category=norm.category,
                                                importance=importance, weight=DEFAULT_WEIGHT[importance]))
        await jobs.insert(Job(
            created_by=recruiter.id, visibility="public", title=title, company=company, location=location,  # type: ignore[arg-type]
            employment_type=etype, seniority=seniority, min_total_years=min_years,  # type: ignore[arg-type]
            description=build_description(title, company, summary, must, nice, min_years),
            requirements=requirements, requirement_keys=[r.key for r in requirements], status="open",
        ))
        created += 1

    print(f"Seed complete: {created} job(s) created, {len(existing)} already existed.")
    print(f"Logins: recruiter@example.com / {PASSWORD}   applicant@example.com / {PASSWORD}")
    await mongo.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--reset", action="store_true", help="delete the demo recruiter's jobs first")
    asyncio.run(main(parser.parse_args().reset))
