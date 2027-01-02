"""Extract spot-diagram data."""

from __future__ import annotations

from typing import TYPE_CHECKING

from rayoptics.raytr import trace

from rayoptics_web_utils._spot import _transverse_aberration
from rayoptics_web_utils.raygrid.opd_reference import (
    projected_image_points,
    sample_valid_rays,
    weighted_centroid,
)
from rayoptics_web_utils.analysis._afocal import (
    _unit,
    angular_coordinates,
    is_afocal_image_space,
    output_segment,
    reference_direction,
)
from rayoptics_web_utils.utils import _json_float_list, _system_units

if TYPE_CHECKING:
    import numpy as np
    from numpy.typing import NDArray
    from rayoptics.coord_geometry_types import Dir3d
    from rayoptics.optical.opticalmodel import OpticalModel
    from rayoptics.raytr import RayPkg
    from rayoptics.raytr.opticalspec import Field


def get_spot_data(
    opm: OpticalModel,
    fi: int,
    image_point: str = "chief_ray",
    num_rays: int = 21,
) -> list[dict]:
    """Return spot-diagram point clouds for all wavelengths at field index ``fi``.

    Each wavelength entry contains `fieldIdx`, `wvlIdx`, coordinates `x` and
    `y`, and their units. Finite image space uses system dimensions; infinite
    image space uses `arcsec` and is independent of the artificial image gap.

    `image_point="chief_ray"` uses `seq_model.trace_grid` with `num_rays` samples per dimension and the
    historical reference. `"centroid"` uses one valid-ray centroid across all
    wavelengths, with every ray weighted by its configured spectral weight, so
    wavelength-dependent lateral colour is retained. Zero-weight wavelengths
    are reported but do not establish the reference. In afocal mode the shared
    weighted centroid is formed from normalized output directions.

    In finite chief-ray mode, a wavelength whose chief ray does not reach the
    image has no reference point, so its `x` and `y` are empty.

    Args:
        opm: RayOptics optical model.
        fi: Field index.
        image_point: Image-point reference convention.
        num_rays: Samples per grid dimension; defaults to 21.

    Returns:
        Spot-diagram point clouds for all wavelengths at field index ``fi``.
    """
    sm = opm.seq_model
    afocal = is_afocal_image_space(opm)
    references: dict[float, Dir3d] = {}

    def _spot(
        p: NDArray[np.float64], wi: int, ray_pkg: RayPkg | None, fld: Field, wvl: float, foc: float
    ) -> NDArray[np.float64] | None:
        if ray_pkg is not None:
            if afocal:
                if wvl not in references:
                    references[wvl] = reference_direction(opm, fi, wvl, image_point=image_point, num_rays=num_rays)[0]
                reference = references[wvl]
                return angular_coordinates(output_segment(ray_pkg)[1], reference)
            return _transverse_aberration(ray_pkg, fld, foc)
        return None

    if image_point == "chief_ray" and not afocal:
        grids, _ = sm.trace_grid(_spot, fi, wl=None, num_rays=num_rays, form="list", append_if_none=False)
    elif image_point == "centroid":
        osp = opm.optical_spec
        fld = osp.field_of_view.fields[fi]
        foc = osp.defocus.get_focus()
        wavelengths = osp.spectral_region.wavelengths
        spectral_weights = osp.spectral_region.spectral_wts
        raw_grids = [
            sample_valid_rays(opm, fld, wvl, foc, num_rays) for wvl in wavelengths
        ]
        if afocal:
            per_wavelength_values = [
                [
                    output_segment(ray_pkg)[1]
                    for row in raw_grid
                    for _, _, ray_pkg in row
                    if ray_pkg is not None
                ]
                for raw_grid in raw_grids
            ]
            values = [
                direction
                for directions in per_wavelength_values
                for direction in directions
            ]
            weights = [
                weight
                for weight, directions in zip(
                    spectral_weights, per_wavelength_values, strict=True
                )
                for _ in directions
            ]
            reference = _unit(weighted_centroid(values, weights))
            grids = [
                [angular_coordinates(direction, reference) for direction in directions]
                for directions in per_wavelength_values
            ]
        else:
            per_wavelength_points = [
                projected_image_points(raw_grid, foc) for raw_grid in raw_grids
            ]
            points = [
                point
                for wavelength_points in per_wavelength_points
                for point in wavelength_points
            ]
            weights = [
                weight
                for weight, wavelength_points in zip(
                    spectral_weights, per_wavelength_points, strict=True
                )
                for _ in wavelength_points
            ]
            reference = weighted_centroid(points, weights)
            grids = [
                [point[:2] - reference[:2] for point in wavelength_points]
                for wavelength_points in per_wavelength_points
            ]
    else:
        osp = opm.optical_spec
        fld = osp.field_of_view.fields[fi]
        foc = osp.defocus.get_focus()
        grids = []
        for wvl in osp.spectral_region.wavelengths:
            vig_bbox = fld.vignetting_bbox(opm["osp"]["pupil"])
            grid_def = [vig_bbox[0], vig_bbox[1], num_rays]
            ref_sphere, chief_ray = trace.setup_pupil_coords(opm, fld, wvl, foc)
            # RayOptics declares Field.chief_ray/ref_sphere as None.
            fld.chief_ray = chief_ray  # pyright: ignore[reportAttributeAccessIssue]
            fld.ref_sphere = ref_sphere  # pyright: ignore[reportAttributeAccessIssue]
            grids.append(trace.trace_grid(
                opm, grid_def, fld, wvl, foc, form="list",
                append_if_none=False,
                apply_vignetting=False,
                img_filter=lambda p, ray_pkg: _spot(p, 0, ray_pkg, fld, wvl, foc),
            ))

    data: list[dict] = []
    for wvl_idx, grid in enumerate(grids):
        # Rays traced for a field whose chief ray fails have no spot offset.
        points = [point for point in grid if point is not None]
        data.append({
            "fieldIdx": fi,
            "wvlIdx": wvl_idx,
            "x": _json_float_list([point[0] for point in points]),
            "y": _json_float_list([point[1] for point in points]),
            "unitX": "arcsec" if afocal else _system_units(opm),
            "unitY": "arcsec" if afocal else _system_units(opm),
        })
    return data
