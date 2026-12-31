"""Calibration of the optical distributions from catalogue rows."""

import pytest

from lacarte import calibrate, optics

CAL = {
    "generations": {"old": [None, 2015], "new": [2016, None]},
    "min_models": 3,
}
PROVISIONAL = {"doorbell": {"resolution_px": [1280, 2560], "hfov_deg": [140, 180]}}


def row(kind, year, res, lo, hi):
    return {"kind": kind, "release_year": str(year), "resolution_px": str(res),
            "hfov_min_deg": str(lo), "hfov_max_deg": str(hi)}  # fmt: skip


def test_weighted_quantiles():
    assert calibrate.weighted_quantiles([1, 2, 3], [1, 1, 1], (0.5,)) == [2]
    # a heavy value pulls the median
    assert calibrate.weighted_quantiles([1, 2, 3], [1, 1, 10], (0.5,))[0] > 2.5


def test_varifocal_counts_over_its_range_and_ptz_keeps_its_tele_end():
    res, fills, tele = calibrate.model_points(row("fixed", 2020, 1920, 30, 110))
    assert res == 1920 and tele is None
    assert len(fills) == calibrate.VARIFOCAL_SETTINGS
    assert fills[0][0] == pytest.approx(30) and fills[-1][0] == pytest.approx(110)
    _, fills, tele = calibrate.model_points(row("ptz", 2020, 1920, 2.5, 57.6))
    assert fills == [(57.6, 1.0)] and tele == 2.5


def test_cells_fall_back_to_the_pooled_type_and_types_to_provisional():
    rows = [row("dome", y, r, f, f) for y, r, f in
            [(2018, 1920, 90), (2020, 2560, 100), (2021, 2688, 100), (2022, 3840, 90),
             (2012, 1280, 80)]]  # fmt: skip
    rows.append(row("doorbell", 2021, 1920, 150, 150))
    d = calibrate.distributions(rows, CAL, PROVISIONAL)
    assert d["dome"]["pooled"]["models"] == 5
    assert d["dome"]["generations"]["new"]["models"] == 4
    assert "resolution_px" in d["dome"]["generations"]["new"]
    assert d["dome"]["generations"]["old"] == {"models": 1, "use": "pooled"}
    assert d["doorbell"]["pooled"]["resolution_px"] == [1280, 1810, 2560]
    assert "provisional" in d["doorbell"]["pooled"]["source"]


def test_rows_without_optics_are_ignored():
    rows = [row("dome", 2020, 1920, 90, 90) for _ in range(3)]
    rows.append({**row("dome", 2020, 1920, 90, 90), "resolution_px": ""})
    assert calibrate.distributions(rows, CAL, PROVISIONAL)["dome"]["pooled"]["models"] == 3


def test_default_generations_are_marked_estimated_by_default():
    rows = [row("dome", 2020, 1920, 90, 90) for _ in range(3)]
    cal = {**CAL, "default_generations": ["old"]}
    d = calibrate.distributions(rows, cal, PROVISIONAL)
    assert d["dome"]["generations"]["old"] == {"models": 0, "use": "pooled", "certainty": "default"}
    assert "certainty" not in d["dome"]["generations"]["new"]


def panorama(res, lo="", hi="", detect="", design="multi_sensor", setting="outdoor"):
    return {**row("panorama", 2020, res, lo, hi), "detect_m": str(detect), "design": design,
            "setting": setting}  # fmt: skip


def test_a_panorama_counts_by_one_sensor_at_its_wide_end():
    assert calibrate.model_points(panorama(3840, 56, 109))[1] == [(109.0, 1.0)]
    # No angle for one sensor: the one its detection distance implies (25 px/m at 90 m).
    res, [(angle, _)], tele = calibrate.model_points(panorama(3840, detect=90))
    assert (res, tele) == (3840, None)
    assert angle == pytest.approx(80.95, abs=0.01)
    assert optics.level_range(res, angle, 25) == pytest.approx(90)
    # The datasheet's own angle comes first; with neither, or without its pixels, it is left out.
    assert calibrate.model_points(panorama(2592, 108.4, 108.4, 46.1))[1] == [(108.4, 1.0)]
    assert not calibrate.usable(panorama(2592)) and not calibrate.usable(panorama("", detect=88))
    # A detection distance stands for an angle on a panorama only.
    assert not calibrate.usable({**row("dome", 2020, 1920, "", ""), "detect_m": "40"})


def test_a_kind_is_calibrated_on_the_models_its_rule_names():
    cal = {**CAL, "models": {"panorama": {"design": ["multi_sensor"], "setting": ["outdoor"]}}}
    street = [panorama(3840, 100, 100) for _ in range(3)]
    others = [
        panorama(2048, 185, 185, design="fisheye"),
        panorama(2688, 90, 90, design="dual_head"),
        panorama(2592, 100, 100, setting="indoor"),
        panorama(2592, 100, 100, setting=""),
    ]
    domes = [row("dome", 2020, 1920, 90, 90) for _ in range(3)]
    d = calibrate.distributions(street + others + domes, cal, PROVISIONAL)
    assert d["panorama"]["pooled"] == {
        "models": 3, "resolution_px": [3840] * 3, "hfov_deg": [100.0] * 3,
    }  # fmt: skip
    assert d["dome"]["pooled"]["models"] == 3


def test_the_rules_are_the_catalogue_s_calibration_and_a_second_run_changes_no_byte(
    tmp_path, monkeypatch
):
    before = calibrate.RULES.read_bytes()
    copy = tmp_path / "optics.yaml"
    copy.write_bytes(before)
    monkeypatch.setattr(calibrate, "RULES", copy)
    assert calibrate.run() == optics.rules()["distributions"]
    assert copy.read_bytes() == before
    # From the hand-written part alone: the same block again, its date apart.
    copy.write_text(before.decode().split(calibrate.MARKER)[0])
    calibrate.run()
    again = copy.read_text().splitlines()
    kept = [line for line in before.decode().splitlines() if not line.startswith(calibrate.MARKER)]
    assert [line for line in again if not line.startswith(calibrate.MARKER)] == kept


def test_a_panorama_s_reaches_are_those_of_the_datasheets():
    """The sampled distributions give back what the models they come from reach one by one:
    the median model for Standard, the ninth tenth for Prudent, the first for the surest."""
    cal = optics.rules()["calibration"]
    models = [r for r in calibrate.load() if r["kind"] == "panorama" and calibrate.usable(r)
              and calibrate.counts(r, cal)]  # fmt: skip
    detect = []
    for r in models:
        res, [(angle, _)], _ = calibrate.model_points(r)
        detect.append(optics.level_range(res, angle, 25))
    want = calibrate.weighted_quantiles(detect, [1.0] * len(detect))
    assert len(models) == 8
    s = optics.samples("panorama")
    for share, metres in zip((0.9, 0.5, 0.1), want, strict=True):
        assert optics.reach_at_share(s, 25, share) == pytest.approx(metres, rel=0.1)
