"""Guard RayOptics' chief-ray aiming for object-angle fields without wide-angle mode.

RayOptics 0.9.9 and 0.9.10 returned object points of the opposite sign for these
fields, so each chief ray was aimed with the pupil aberration of the opposite
field and missed the stop centre: by 0.42 mm at 20 degrees on the Cooke triplet.
RayOptics 0.9.11 restored the sign. A failure here after an upgrade means that
ray fans, OPD, spots and vignetting of ordinary models are wrong again.
"""

import numpy as np
import pytest


def _object_angle_model(make_cooke_triplet, object_distance):
    """Return a Cooke triplet with fields on both sides of each axis."""
    from rayoptics.raytr.opticalspec import FieldSpec

    opm = make_cooke_triplet()
    osp = opm["optical_spec"]
    osp["fov"] = FieldSpec(
        osp,
        key=["object", "angle"],
        value=14.0,
        flds=[0.0, 0.7, 1.0, -1.0],
        is_relative=True,
    )
    osp["fov"].fields[1].x = 0.5
    opm["seq_model"].gaps[0].thi = object_distance
    opm.update_model()
    return opm


@pytest.mark.parametrize("object_distance", [1e10, 500.0], ids=["infinite", "finite"])
def test_object_angle_chief_rays_cross_the_stop_center(make_cooke_triplet, object_distance):
    """Configured chief rays of ordinary angle fields pass through the stop centre."""
    import rayoptics.optical.model_constants as mc
    from rayoptics.raytr import trace

    opm = _object_angle_model(make_cooke_triplet, object_distance)
    stop_surface = opm["seq_model"].stop_surface
    wavelength = opm["optical_spec"]["wvls"].central_wvl

    for field in opm["optical_spec"]["fov"].fields:
        chief_ray, _ = trace.trace_chief_ray(opm, field, wavelength, 0.0)
        stop_point = chief_ray.ray[stop_surface][mc.p]
        assert np.hypot(stop_point[0], stop_point[1]) < 1e-5, (field.x, field.y)


def test_object_point_lies_on_the_side_the_chief_ray_comes_from(make_cooke_triplet):
    """A ray travelling upwards starts below the axis, as in wide-angle mode."""
    opm = _object_angle_model(make_cooke_triplet, 1e10)
    field_of_view = opm["optical_spec"]["fov"]

    point, direction = field_of_view.obj_coords(field_of_view.fields[2])

    assert direction[1] > 0.0
    assert point[1] < 0.0
