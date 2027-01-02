"""Analyses of a finite-image field whose chief ray does not reach the image.

RayOptics 0.9.11 and later report such a field with a reference sphere and an
exit-pupil segment of ``None``. Ray errors, spots and OPD are all measured from
the chief ray, so they have no defined value: results must be blank, or the
optimizer's penalty, rather than an exception or a number measured from a
truncated ray.
"""

import json

import numpy as np
import pytest

CENTRAL = 1
EDGE_FIELD = 2
PENALTY = 1e6
ZERNIKE_TERMS = [(0, 0), (1, 1), (1, -1), (2, 0)]


def _set_edge_field_angle(opm, angle):
    opm["optical_spec"]["fov"].value = angle
    opm.update_model()
    for interface in opm["seq_model"].ifcs:
        interface.max_aperture = 50.0


@pytest.fixture(params=["every_ray", "chief_ray_only"])
def blocked_chief_model(request, make_cooke_triplet):
    """Return a Cooke triplet whose edge-field chief ray fails at the central wavelength.

    At 45 degrees no edge-field ray reaches the image. At 33.5 degrees the chief
    ray is totally internally reflected at surface 6 while a few others pass.
    """
    from rayoptics.raytr import trace

    opm = make_cooke_triplet()
    _set_edge_field_angle(opm, 45.0 if request.param == "every_ray" else 33.5)

    field = opm["optical_spec"]["fov"].fields[EDGE_FIELD]
    wavelength = opm["optical_spec"]["wvls"].central_wvl

    def fails(pupil):
        return trace.trace_ray(opm, pupil, field, wavelength, rayerr_filter="full").err is not None

    samples = np.linspace(-0.9, 0.9, 7)
    passing = sum(not fails([x, y]) for x in samples for y in samples)
    assert fails([0.0, 0.0])
    assert (passing > 0) is (request.param == "chief_ray_only")
    return opm


def _assert_blank_fan(fan):
    for axis in ("Sagittal", "Tangential"):
        assert len(fan[axis]["x"]) == 21
        assert fan[axis]["y"] == [None] * 21


def test_ray_and_opd_fans_are_blank_at_every_wavelength(blocked_chief_model):
    """The shared central-wavelength reference is missing for all wavelengths."""
    from rayoptics_web_utils.analysis import get_opd_fan_data, get_ray_fan_data

    for get_data in (get_ray_fan_data, get_opd_fan_data):
        fans = get_data(blocked_chief_model, EDGE_FIELD)

        assert [fan["wvlIdx"] for fan in fans] == [0, 1, 2]
        for fan in fans:
            _assert_blank_fan(fan)
        json.dumps(fans)


def test_other_fields_are_unaffected(blocked_chief_model):
    from rayoptics_web_utils.analysis import get_opd_fan_data, get_ray_fan_data

    for get_data in (get_ray_fan_data, get_opd_fan_data):
        values = get_data(blocked_chief_model, 0)[CENTRAL]["Tangential"]["y"]
        assert any(value is not None for value in values)


def test_spot_diagram_is_empty(blocked_chief_model):
    from rayoptics_web_utils.analysis import get_spot_data

    spot = get_spot_data(blocked_chief_model, EDGE_FIELD)[CENTRAL]

    assert spot["x"] == []
    assert spot["y"] == []


def test_wavefront_map_is_blank(blocked_chief_model):
    from rayoptics_web_utils.analysis import get_wavefront_data

    wavefront = get_wavefront_data(blocked_chief_model, EDGE_FIELD, CENTRAL, num_rays=9)

    assert wavefront["z"] == [[None] * 9] * 9
    json.dumps(wavefront)


def test_refocused_opd_stays_blank(blocked_chief_model):
    from rayoptics_web_utils.raygrid import make_ray_grid

    wavelength = blocked_chief_model["optical_spec"]["wvls"].central_wvl
    grid = make_ray_grid(blocked_chief_model, EDGE_FIELD, wavelength, num_rays=9)

    assert grid.ref_sphere is None
    assert np.all(np.isnan(grid.refocused_opd(0.1)))


@pytest.mark.parametrize(
    ("pupil_space", "message"),
    [("entrance", "Insufficient valid samples"), ("exit", "no chief ray")],
)
def test_zernike_fit_reports_why_it_is_unavailable(blocked_chief_model, pupil_space, message):
    from rayoptics_web_utils.zernike import get_zernike_coefficients

    with pytest.raises(ValueError, match=message):
        get_zernike_coefficients(
            blocked_chief_model, EDGE_FIELD, CENTRAL, ZERNIKE_TERMS, num_rays=9, pupil_space=pupil_space
        )


def test_centroid_wavefront_reports_the_missing_rays(blocked_chief_model):
    from rayoptics_web_utils.analysis import get_wavefront_data

    with pytest.raises(ValueError, match="No valid rays|no exit-pupil segment"):
        get_wavefront_data(blocked_chief_model, EDGE_FIELD, CENTRAL, image_point="centroid", num_rays=9)


def test_optimization_operands_return_the_penalty(blocked_chief_model):
    from rayoptics_web_utils.optimization.operands import (
        compute_opd_difference,
        compute_rms_spot_size,
        compute_rms_wavefront_error,
    )

    options = {"num_rays": 9}

    for operand in (compute_rms_spot_size, compute_rms_wavefront_error, compute_opd_difference):
        assert operand(blocked_chief_model, EDGE_FIELD, CENTRAL, options) == PENALTY
