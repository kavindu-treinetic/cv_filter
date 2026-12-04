from datetime import date

from app.ai.extraction import detect_education, total_years_from_experiences
from app.ai.llm_schemas import LlmCvExperience as E

TEXT = "Engineer 2018-01 to 2020-12. Senior Engineer 2020 - present. Consultant 2019-2019. BSc Computer Science"


def test_overlapping_ranges_are_merged_not_summed():
    exps = [E(title="Engineer", start="2018-01", end="2020-12"), E(title="Senior", start="2020-06", end="present"),
            E(title="Consultant", start="2019", end="2019")]
    assert total_years_from_experiences(exps, TEXT, today=date(2024, 12, 1)) == 7.0


def test_years_not_in_text_are_ignored():
    exps = [E(title="Ghost", start="2005-01", end="2010-01")]
    assert total_years_from_experiences(exps, TEXT, today=date(2024, 12, 1)) is None


def test_education_detection():
    assert detect_education(TEXT).level == "bachelor"
    assert detect_education("MSc in Data Science and BSc in Physics").level == "master"
    assert detect_education("no degree mentioned") is None
