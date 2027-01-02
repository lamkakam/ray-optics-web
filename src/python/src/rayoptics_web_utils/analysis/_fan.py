from __future__ import annotations

from collections.abc import Callable
from typing import TYPE_CHECKING

import numpy as np
from rayoptics.raytr import trace

from rayoptics_web_utils.raygrid import _resolve_image_point
from rayoptics_web_utils.raygrid.raygrid import _reference_sphere
from rayoptics_web_utils.analysis._afocal import is_afocal_image_space

if TYPE_CHECKING:
    from numpy.typing import ArrayLike, NDArray
    from rayoptics.optical.opticalmodel import OpticalModel
    from rayoptics.raytr import RayPkg
    from rayoptics.raytr.opticalspec import Field

type FanFilter = Callable[[NDArray[np.float64], int, RayPkg, Field, float, float], float | None]
"""Fan ordinate callback ``(pupil, xy, ray_pkg, fld, wavelength_nm, foc)`` matching RayOptics' ``trace_fan``."""


def _trace_fan_series(
    opm: OpticalModel,
    fi: int,
    xy: int,
    fan_filter: FanFilter,
    image_point: str = "chief_ray",
    wvl_idx: int | None = None,
    finite_reference_point: ArrayLike | None = None,
    num_rays: int = 21,
) -> tuple[list[list[float]], list[list[float | None]]]:
    """Trace one pupil fan at one or every configured wavelength.

    - The central wavelength always establishes the shared finite image reference before the requested wavelength set is traced.
    - For afocal systems, skips the artificial image-plane centroid; fan callbacks resolve chief or centroid references directly in direction space.
    - Delegates fan ordinate calculation to the provided `fan_filter` callback.
    - Blocked rays (eg. from annular central-obstruction samples) are represented as `None` ordinates.
    - Fans are measured from the chief ray, so every ordinate of a wavelength whose chief ray fails is `None`. In finite chief-ray mode this applies to all wavelengths when the chief ray fails at the central wavelength, which supplies their shared reference.
    - When `wvl_idx` is supplied, the returned outer lists contain exactly one series for that configured wavelength.
    - ``finite_reference_point`` lets wavefront callers reuse one already-fit
      three-dimensional reference geometry for both fan axes.

    Args:
        opm: RayOptics optical model.
        fi: Field index.
        xy: Fan axis selector.
        fan_filter: Callback that calculates each fan ordinate.
        image_point: Image-point reference convention.
        wvl_idx: Optional configured wavelength index to trace exclusively.
        finite_reference_point: Optional complete finite image reference point.
        num_rays: Samples per fan axis and centroid grid dimension; defaults to 21.

    Returns:
        Tuple of x-axis values and pupil-fan series for the selected wavelength set.
    """
    osp = opm.optical_spec
    fld = osp.field_of_view.fields[fi]
    wavelengths = osp.spectral_region.wavelengths
    if wvl_idx is None:
        selected_wavelengths = wavelengths
    else:
        if not isinstance(wvl_idx, int) or wvl_idx < 0 or wvl_idx >= len(wavelengths):
            raise IndexError(f"wavelength index {wvl_idx} is out of range")
        selected_wavelengths = [wavelengths[wvl_idx]]
    foc = osp.defocus.get_focus()
    chief_reference_point = None
    shared_reference_missing = False
    if not is_afocal_image_space(opm) and image_point == "chief_ray":
        central_wavelength = opm.seq_model.central_wavelength()
        central_sphere, central_chief_ray = trace.setup_pupil_coords(
            opm, fld, central_wavelength, foc
        )
        # RayOptics declares Field.chief_ray/ref_sphere as None; they hold
        # the chief-ray package and reference sphere during analysis.
        fld.chief_ray = central_chief_ray  # pyright: ignore[reportAttributeAccessIssue]
        fld.ref_sphere = central_sphere  # pyright: ignore[reportAttributeAccessIssue]
        shared_reference_missing = central_sphere is None
        if central_sphere is not None:
            chief_reference_point = central_sphere[0]

    fan_start = np.array([0.0, 0.0])
    fan_stop = np.array([0.0, 0.0])
    fan_start[xy] = -1.0
    fan_stop[xy] = 1.0
    fan_def = [fan_start, fan_stop, num_rays]

    fans_x: list[list[float]] = []
    fans_y: list[list[float | None]] = []
    for wavelength_nm in selected_wavelengths:
        image_pt = None
        if not is_afocal_image_space(opm) and image_point == "centroid":
            image_pt = (
                np.asarray(finite_reference_point, dtype=float)
                if finite_reference_point is not None
                else _resolve_image_point(
                opm,
                fi=fi,
                wavelength_nm=wavelength_nm,
                foc=foc,
                num_rays=num_rays,
                image_point=image_point,
            )
            )
        elif chief_reference_point is not None:
            image_pt = chief_reference_point
        ref_sphere, chief_ray = trace.setup_pupil_coords(
            opm,
            fld,
            wavelength_nm,
            foc,
            image_pt=image_pt,
        )
        reference_missing = shared_reference_missing or ref_sphere is None
        if image_pt is not None and not reference_missing:
            # RayOptics accepts only transverse overrides and otherwise replaces
            # the curved-surface axial coordinate with ``foc``.
            ref_sphere = _reference_sphere(opm, chief_ray, image_pt)
        fld.chief_ray = chief_ray  # pyright: ignore[reportAttributeAccessIssue]
        fld.ref_sphere = ref_sphere  # pyright: ignore[reportAttributeAccessIssue]
        wavelength_x: list[float] = []
        wavelength_y: list[float | None] = []
        start = np.array(fan_def[0])
        stop = fan_def[1]
        num = fan_def[2]
        step = (stop - start) / (num - 1)
        for _ in range(num):
            pupil = np.array(start)
            start += step
            wavelength_x.append(float(pupil[xy]))
            if reference_missing:
                wavelength_y.append(None)
                continue
            ray_result = trace.trace_safe(
                opm,
                pupil,
                fld,
                wavelength_nm,
                output_filter=None,
                rayerr_filter="summary",
                check_apertures=True,
            )
            wavelength_y.append(
                None if ray_result.err is not None or ray_result.pkg is None
                else fan_filter(pupil, xy, ray_result.pkg, fld, wavelength_nm, foc)
            )

        fans_x.append(wavelength_x)
        fans_y.append(wavelength_y)

    return fans_x, fans_y
