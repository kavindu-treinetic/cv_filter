import pytest

from app.services.roadmap_service import plan_phases


@pytest.mark.parametrize("weeks", [1, 3, 4, 5, 12, 13, 26, 52])
def test_grid_covers_every_week_once(weeks):
    phases = plan_phases(weeks, ["a", "b", "c"])
    covered = [w for s, e, _ in phases for w in range(s, e + 1)]
    assert covered == list(range(1, weeks + 1))


def test_more_phases_than_skills_repeats_skills_in_order():
    phases = plan_phases(12, ["k8s", "terraform"])  # 6 two-week phases
    assert [keys for *_, keys in phases] == [["k8s"]] * 3 + [["terraform"]] * 3


def test_more_skills_than_phases_groups_them():
    phases = plan_phases(4, ["a", "b", "c", "d", "e", "f", "g", "h"])  # 4 one-week phases
    assert [keys for *_, keys in phases] == [["a", "b"], ["c", "d"], ["e", "f"], ["g", "h"]]
