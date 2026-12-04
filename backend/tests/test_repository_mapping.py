from bson import ObjectId

from app.entities.evaluation import Evaluation, RankingEntry
from app.entities.job import Job
from app.repositories.base_repository import to_mongo

OID = "6b1263044b5ba944998634e3"


def test_every_reference_field_is_stored_as_objectid():
    job = Job(created_by=OID, visibility="public", title="t", description="d" * 40)
    doc = to_mongo(job.model_dump(by_alias=True))
    assert isinstance(doc["created_by"], ObjectId)

    ev = Evaluation(job_id=OID, recruiter_id=OID, job_version=1, profile_ids=[OID],
                    ranking=[RankingEntry(profile_id=OID, match_id=OID, rank=1, score=1.0)])
    doc = to_mongo(ev.model_dump(by_alias=True))
    assert all(isinstance(doc[k], ObjectId) for k in ("job_id", "recruiter_id"))
    assert isinstance(doc["profile_ids"][0], ObjectId)
    assert isinstance(doc["ranking"][0]["profile_id"], ObjectId)


def test_non_reference_strings_are_untouched():
    doc = to_mongo({"requirement_key": OID, "sha256": OID, "title": OID})
    assert all(isinstance(v, str) for v in doc.values())
