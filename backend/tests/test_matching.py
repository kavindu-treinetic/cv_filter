from app.entities.cv_profile import CvProfile, ProfileSkill
from app.entities.job import Job, Requirement
from app.services.matching_service import compute_match


def skill(key, name, years=None):
    return ProfileSkill(key=key, name=name, raw=name, category="x", years=years, evidence=name, sources=["taxonomy"])


def req(key, name, importance="must_have", min_years=None):
    return Requirement(key=key, name=name, category="x", importance=importance, min_years=min_years,
                       weight=2.0 if importance == "must_have" else 1.0)


def make(profile_skills, requirements, cv_years=None, job_years=None):
    profile = CvProfile(_id="0" * 24, file_id="1" * 24, owner_id="2" * 24, source="applicant", label="C",
                        extractor_version=1, status="ready", skills=profile_skills,
                        skill_keys=[s.key for s in profile_skills], total_years_experience=cv_years)
    job = Job(_id="3" * 24, created_by="4" * 24, visibility="public", title="Dev", description="d" * 40,
              requirements=requirements, requirement_keys=[r.key for r in requirements], min_total_years=job_years)
    return profile, job


def test_full_match_scores_100(taxonomy):
    p, j = make([skill("java", "Java"), skill("docker", "Docker")], [req("java", "Java"), req("docker", "Docker")])
    m = compute_match(p, j, taxonomy)
    assert m.score == 100 and m.must_have_coverage == 1
    assert all(i.status == "match" for i in m.items)


def test_related_skill_is_partial(taxonomy):
    p, j = make([skill("docker", "Docker")], [req("kubernetes", "Kubernetes")])
    item = compute_match(p, j, taxonomy).items[0]
    assert item.status == "partial" and item.reason_code == "related" and item.cv_skill_key == "docker"


def test_years_below_minimum_is_partial(taxonomy):
    p, j = make([skill("java", "Java", years=2)], [req("java", "Java", min_years=5)])
    assert compute_match(p, j, taxonomy).items[0].reason_code == "years_below_min"


def test_missing_must_haves_are_penalised(taxonomy):
    p, j = make([skill("git", "Git")],
                [req("java", "Java"), req("spring boot", "Spring Boot"), req("git", "Git", "nice_to_have")])
    m = compute_match(p, j, taxonomy)
    assert m.must_have_coverage == 0
    # skill 1/5 weight -> 0.2*0.75 + 0.25 = 0.4 -> 40 * 0.6 penalty = 24
    assert m.score == 24.0


def test_experience_fit(taxonomy):
    p, j = make([skill("java", "Java")], [req("java", "Java")], cv_years=2, job_years=4)
    assert compute_match(p, j, taxonomy).experience_fit == 0.5
    p, j = make([skill("java", "Java")], [req("java", "Java")], cv_years=None, job_years=4)
    assert compute_match(p, j, taxonomy).experience_fit == 0.5


def test_breakdown_parts_sum_to_score(taxonomy):
    from app.dtos.match_dto import score_breakdown
    cases = [
        make([skill("java", "Java"), skill("docker", "Docker")],
             [req("java", "Java"), req("docker", "Docker"), req("aws", "AWS", "nice_to_have")], cv_years=3, job_years=5),
        make([skill("git", "Git")],  # must-have penalty applies
             [req("java", "Java"), req("spring boot", "Spring Boot"), req("git", "Git", "nice_to_have")]),
    ]
    for profile, job in cases:
        m = compute_match(profile, job, taxonomy)
        b = score_breakdown(m, job)
        assert abs(b.must_have + b.nice_to_have + b.experience - m.score) < 0.2
        assert b.must_have_total + b.nice_to_have_total == len(job.requirements)
    assert b.penalty > 0 and b.must_have_matched == 0 and b.nice_to_have_matched == 1
