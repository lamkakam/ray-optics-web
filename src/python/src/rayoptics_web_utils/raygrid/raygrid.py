"""Construct chief-ray and best-fit-centroid wavefront samples.

Centroid OPD conventions are documented in
``docs/image-reference-conventions.md``.
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import TYPE_CHECKING, Any, Self, cast

import numpy as np
import rayoptics.optical.model_constants as mc
from scipy.optimize import least_squares

from rayoptics.raytr import trace, waveabr
from rayoptics.raytr.analyses import RayGrid

from rayoptics_web_utils._finite_opd import model_view_for_wavelength_opd
from rayoptics_web_utils.raygrid.opd_reference import (
    _resolve_image_point,
    sample_valid_rays,
)

if TYPE_CHECKING:
    from numpy.typing import NDArray
    from rayoptics.coord_geometry_types import Mat3d, Vec3d
    from rayoptics.elem.surface import Surface
    from rayoptics.optical.opticalmodel import OpticalModel

    from rayoptics_web_utils._finite_opd import FirstOrderDataModelView
    from rayoptics_web_utils._rayoptics_types import ChiefRayPkg, RawRayGrid, RefSphere

type PreCalcGrid = list[list[Any]]
"""Rows of RayOptics ``wave_abr_pre_calc`` packages, ``None`` for blocked rays."""


def _reference_sphere(
    opm: OpticalModel | FirstOrderDataModelView,
    chief_ray_pkg: ChiefRayPkg,
    image_point: np.ndarray,
) -> RefSphere:
    """Build a RayOptics sphere from geometry expressed in one global frame.

    Args:
        opm: A RayOptics optical model or compatible wavelength-specific model
            view. Its sequential model supplies global surface transforms.
        chief_ray_pkg: A two-item RayOptics tuple
            ``(chief_ray, chief_exit_pupil_segment)``. The exit-pupil segment
            is a RaySeg-compatible sequence whose point entry is a
            floating-point Cartesian vector with shape ``(3,)``.
        image_point: A numeric array-like Cartesian image point ``[x, y, z]``
            with shape ``(3,)``, in local image-surface coordinates and system
            length units.

    Returns:
        A four-item RayOptics reference-sphere tuple
        ``(image_point, reference_direction, radius, local_transform)``.
        ``image_point`` and the unit ``reference_direction`` are floating-point
        arrays with shape ``(3,)``; ``radius`` is a ``float`` in system length
        units; and ``local_transform`` is the two-item ``(rotation,
        translation)`` transform from the final optical surface to the image
        surface, with array shapes ``(3, 3)`` and ``(3,)`` respectively.

    Raises:
        ValueError: If the chief ray has no exit-pupil segment because it does
            not reach the image, or the sphere geometry is not finite.
    """
    chief_ray, chief_exit_pupil_segment = chief_ray_pkg
    if chief_exit_pupil_segment is None:
        raise ValueError("Chief ray has no exit-pupil segment because it does not reach the image.")
    image_point = np.asarray(image_point, dtype=float)
    if image_point.shape != (3,) or not np.all(np.isfinite(image_point)):
        raise ValueError("Reference-sphere image point must be a finite 3-vector.")
    seq_model = opm.seq_model
    # Global surface transforms always carry a rotation matrix; RayOptics'
    # Tfm3d alias also admits None for local transforms without rotation.
    last_rotation, last_translation = cast("tuple[Mat3d, Vec3d]", seq_model.gbl_tfrms[-2])
    image_rotation, image_translation = cast("tuple[Mat3d, Vec3d]", seq_model.gbl_tfrms[-1])
    sphere_center_global = image_rotation @ image_point + image_translation
    exit_distance = float(chief_exit_pupil_segment[2])
    chief_last_point = np.asarray(chief_ray.ray[-2][mc.p], dtype=float)
    chief_last_direction = np.asarray(chief_ray.ray[-2][mc.d], dtype=float)
    pupil_reference_global = (
        last_rotation @ (chief_last_point + exit_distance * chief_last_direction)
        + last_translation
    )
    radius = float(np.linalg.norm(sphere_center_global - pupil_reference_global))
    if not np.isfinite(radius) or radius <= np.finfo(float).eps:
        raise ValueError("Finite reference sphere has an invalid radius.")

    # RayOptics' Hopkins implementation evaluates p_coord and outgoing
    # directions in the coordinate frame immediately after the final physical
    # surface. Transform the globally resolved centre into that frame so its
    # OPD sphere is exactly the sphere used by projected-pupil sampling.
    sphere_center_last = last_rotation.T @ (
        sphere_center_global - last_translation
    )
    final_physical_interface = chief_exit_pupil_segment[3]
    sphere_center_after, _ = waveabr.transform_after_surface(
        final_physical_interface,
        (sphere_center_last, chief_last_direction),
    )
    sphere_vector_after = sphere_center_after - np.asarray(
        chief_exit_pupil_segment[mc.p], dtype=float
    )
    transformed_radius = float(np.linalg.norm(sphere_vector_after))
    if not np.isclose(transformed_radius, radius, rtol=1.0e-10, atol=1.0e-12):
        raise ValueError("Reference-sphere coordinate transforms are inconsistent.")
    return (
        image_point,
        sphere_vector_after / radius,
        radius,
        seq_model.lcl_tfrms[-2],
    )


def _chief_image_point(chief_ray_pkg: ChiefRayPkg, foc: float) -> np.ndarray:
    """Return the complete chief-ray image point after the requested focus shift."""
    chief_ray, _ = chief_ray_pkg
    point = np.asarray(chief_ray.ray[-1][mc.p], dtype=float).copy()
    direction = np.asarray(chief_ray.ray[-1][mc.d], dtype=float)
    if point.shape != (3,) or direction.shape != (3,) or not np.all(
        np.isfinite(np.concatenate([point, direction]))
    ):
        raise ValueError("Chief ray does not define a finite image reference.")
    if abs(float(direction[2])) <= np.finfo(float).eps:
        raise ValueError("Chief ray is parallel to the focused image surface.")
    return point + (float(foc) / float(direction[2])) * direction


class ChiefRayGrid(RayGrid):
    """Finite RayGrid whose OPD and projected pupil share one reference sphere.

    ``refocused_opd`` re-evaluates OPD for the traced rays at another focus
    shift without retracing or changing the built grid. When the chief ray does
    not reach the image, ``ref_sphere`` is ``None`` and every OPD value is
    ``NaN``, because OPD is measured from that ray.
    """

    def __init__(self, opt_model: OpticalModel, f: int, wl: float, foc: float, num_rays: int):
        """Initialize and immediately build a chief-ray-referenced finite grid."""
        self.opt_model = opt_model
        self.fld = opt_model.optical_spec.field_of_view.fields[f]
        self.wvl = wl
        self.foc = foc
        self.image_pt_2d = None
        self.image_delta = None
        self.num_rays = num_rays
        self.value_if_none = np.nan
        self.rt_kwargs = {
            "check_apertures": True,
            "apply_vignetting": False,
            "output_filter": None,
            "rayerr_filter": None,
        }
        self.update_data()

    def _hopkins_opd(
        self,
        wavelength_model: FirstOrderDataModelView,
        chief_ray_pkg: ChiefRayPkg,
        raw_grid: RawRayGrid,
        foc: float,
    ) -> tuple[np.ndarray, RefSphere | None, PreCalcGrid, NDArray[np.float64]]:
        """Return the chief sphere, preprocessing, and OPD waves for traced rays at ``foc``.

        Ray tracing does not depend on focus; only the chief-ray image point,
        its reference sphere, and the Hopkins OPD evaluation do.

        Args:
            wavelength_model: Wavelength-specific model view for OPD evaluation.
            chief_ray_pkg: Chief ray package from ``setup_pupil_coords``.
            raw_grid: Traced pupil cells from ``sample_valid_rays``.
            foc: Focus shift in system length units.

        Returns:
            ``(image_point, ref_sphere, updated_grid, opd_values)``, where
            ``opd_values`` has shape ``(num_rays, num_rays)`` in
            central-wavelength waves and blocked cells are ``NaN``. Without a
            complete chief ray, ``ref_sphere`` is ``None`` and the image point
            and every OPD value are ``NaN``.
        """
        if chief_ray_pkg[1] is None:
            blank_grid: PreCalcGrid = [[None] * self.num_rays for _ in range(self.num_rays)]
            blank_opd = np.full((self.num_rays, self.num_rays), np.nan, dtype=float)
            return np.full(3, np.nan), None, blank_grid, blank_opd
        image_point = _chief_image_point(chief_ray_pkg, foc)
        ref_sphere = _reference_sphere(wavelength_model, chief_ray_pkg, image_point)
        first_order_data = wavelength_model["analysis_results"]["parax_data"].fod
        updated_grid: PreCalcGrid = []
        opd_values = np.full((self.num_rays, self.num_rays), np.nan, dtype=float)
        central_wavelength = self.opt_model.optical_spec.spectral_region.central_wvl
        waves_scale = 1.0 / self.opt_model.nm_to_sys_units(central_wavelength)
        for row_index, row in enumerate(raw_grid):
            updated_row = []
            for column_index, (_, _, ray_pkg) in enumerate(row):
                if ray_pkg is None:
                    updated_row.append(None)
                    continue
                precomputed = waveabr.wave_abr_pre_calc(
                    first_order_data,
                    self.fld,
                    self.wvl,
                    foc,
                    ray_pkg,
                    chief_ray_pkg,
                    ref_sphere,
                )
                updated_row.append(precomputed)
                opd_values[row_index, column_index] = waves_scale * waveabr.wave_abr_calc(
                    first_order_data,
                    self.fld,
                    self.wvl,
                    foc,
                    ray_pkg,
                    chief_ray_pkg,
                    precomputed,
                    ref_sphere,
                )
            updated_grid.append(updated_row)
        return image_point, ref_sphere, updated_grid, opd_values

    def refocused_opd(self, foc: float) -> np.ndarray:
        """Return OPD waves for the already traced rays at another focus shift.

        The grid, its reference sphere, and the field caches are left unchanged,
        so repeated focus evaluations at one wavelength avoid retracing rays.

        Args:
            foc: Focus shift in system length units.

        Returns:
            OPD with shape ``(num_rays, num_rays)`` in central-wavelength waves,
            ``NaN`` for blocked cells.
        """
        return self._hopkins_opd(
            self._wavelength_model, self.chief_ray_pkg, self.raw_grid, foc
        )[3]

    def update_data(self, **kwargs: Any) -> Self:
        """Rebuild rays and Hopkins OPD against the transformed chief sphere."""
        wavelength_model = model_view_for_wavelength_opd(self.opt_model, self.wvl)
        _, chief_ray_pkg = trace.setup_pupil_coords(
            wavelength_model, self.fld, self.wvl, self.foc
        )
        # Chief-ray aiming is wavelength dependent and must be refreshed before
        # pupil rays are launched from the optical specification.
        self.fld.chief_ray = chief_ray_pkg  # pyright: ignore[reportAttributeAccessIssue]  # declared None upstream
        raw_grid = sample_valid_rays(
            self.opt_model, self.fld, self.wvl, self.foc, self.num_rays
        )
        image_point, ref_sphere, updated_grid, opd_values = self._hopkins_opd(
            wavelength_model, chief_ray_pkg, raw_grid, self.foc
        )

        grid = np.empty((3, self.num_rays, self.num_rays), dtype=float)
        for row_index, row in enumerate(raw_grid):
            for column_index, (pupil_x, pupil_y, _) in enumerate(row):
                grid[0, row_index, column_index] = pupil_x
                grid[1, row_index, column_index] = pupil_y
        grid[2] = opd_values
        self.grid = grid
        self.raw_grid = raw_grid
        self.grid_pkg = (raw_grid, updated_grid)
        self.image_point = image_point
        self.ref_sphere = ref_sphere
        self.chief_ray_pkg = chief_ray_pkg
        self._wavelength_model = wavelength_model
        self.fld.chief_ray = chief_ray_pkg  # pyright: ignore[reportAttributeAccessIssue]  # declared None upstream
        self.fld.ref_sphere = ref_sphere  # pyright: ignore[reportAttributeAccessIssue]  # declared None upstream
        return self


def _linear_opd_coefficients(
    raw_grid: RawRayGrid,
    opd_values: NDArray[np.float64],
    reference_name: str = "Centroid wavefront reference",
) -> np.ndarray:
    """Fit piston and normalized-pupil phase tilts to valid OPD samples.

    Shared by the finite centroid sphere and the afocal centroid plane-wave fits.

    Args:
        raw_grid: A rectangular nested sequence of pupil cells. Each cell is a
            three-item sequence ``(pupil_x, pupil_y, ray_pkg)`` containing two
            normalized-pupil ``float`` coordinates and either a RayOptics ray
            package or ``None`` for an invalid or blocked ray. A ray package is
            ``(ray_segments, optical_path_length, wavelength_nm)``.
        opd_values: A two-dimensional numeric array-like with the same row and
            column shape as ``raw_grid``. Each cell is an OPD sample or a
            non-finite value for an unusable sample.
        reference_name: Reference label that starts each error message.

    Returns:
        A floating-point ``np.ndarray`` with shape ``(3,)`` containing the
        least-squares coefficients ``[piston, x_tilt, y_tilt]`` in the same
        units as ``opd_values``.

    Raises:
        ValueError: If fewer than three valid samples remain or they are collinear.
    """
    coordinates = []
    values = []
    for row, opd_row in zip(raw_grid, opd_values, strict=True):
        for (pupil_x, pupil_y, ray_pkg), opd in zip(row, opd_row, strict=True):
            if ray_pkg is not None and np.isfinite(opd):
                coordinates.append([1.0, float(pupil_x), float(pupil_y)])
                values.append(float(opd))
    if len(values) < 3:
        raise ValueError(f"{reference_name} requires at least three valid rays.")
    design = np.asarray(coordinates, dtype=float)
    if np.linalg.matrix_rank(design) < 3:
        raise ValueError(f"{reference_name} requires non-collinear valid rays.")
    return np.linalg.lstsq(design, np.asarray(values, dtype=float), rcond=None)[0]


class CentroidRayGrid(RayGrid):
    """RayGrid using a shifted/tilted best-fit finite reference sphere.

    Uniform valid pupil cells define the fit. The sphere starts at the
    geometric centroid, shifts transversely until both fitted OPD phase slopes
    vanish, then removes weighted mean OPD as piston. Rebuilds repeat the same
    operation and retain the public ``RayGrid`` attributes and grid schema.
    ``grid_pkg`` follows RayOptics' finite-grid ``(raw_grid, upd_grid)``
    contract: every valid ray has exit-pupil preprocessing data calculated
    against the final centroid reference sphere, while blocked rays remain
    ``None``.
    """

    def __init__(self, opt_model: OpticalModel, f: int, wl: float, foc: float, num_rays: int):
        """Initialize and immediately build a centroid-referenced ray grid.

        Args:
            opt_model: The RayOptics ``OpticalModel`` to sample.
            f: An ``int`` index into the optical model's field list.
            wl: A ``float`` wavelength in nanometres.
            foc: A ``float`` focus shift in system length units.
            num_rays: An ``int`` number of samples along each axis of the
                square pupil grid.

        Returns:
            ``None``. The initialized instance contains the grid data built by
            ``update_data``.
        """
        self.opt_model = opt_model
        self.fld = opt_model.optical_spec.field_of_view.fields[f]
        self.wvl = wl
        self.foc = foc
        self.image_pt_2d = None
        self.image_delta = None
        self.num_rays = num_rays
        self.value_if_none = np.nan
        self.rt_kwargs = {
            "check_apertures": True,
            "apply_vignetting": False,
            "output_filter": None,
            "rayerr_filter": None,
        }
        self.update_data()

    def update_data(self, **kwargs: Any) -> Self:
        """Rebuild the best-fit reference and its piston-free OPD grid.

        Args:
            **kwargs: Keyword options accepted for compatibility with the
                RayOptics ``RayGrid.update_data`` interface. This
                implementation always performs a complete rebuild and ignores
                their values.

        Returns:
            This ``CentroidRayGrid`` instance after updating ``grid`` to a
            floating-point array with shape ``(3, num_rays, num_rays)``. Its
            planes contain pupil x coordinates, pupil y coordinates, and OPD
            values respectively. ``grid_pkg`` is a two-item tuple
            ``(raw_grid, updated_grid)`` of equally shaped nested square grids;
            each updated cell contains RayOptics OPD preprocessing data or
            ``None`` for an invalid ray.
        """
        wavelength_model = model_view_for_wavelength_opd(self.opt_model, self.wvl)
        geometric_point = _resolve_image_point(
            self.opt_model,
            fi=self.opt_model.optical_spec.field_of_view.fields.index(self.fld),
            wavelength_nm=self.wvl,
            foc=self.foc,
            num_rays=self.num_rays,
            image_point="centroid",
        )
        raw_grid = sample_valid_rays(
            self.opt_model, self.fld, self.wvl, self.foc, self.num_rays
        )
        _, chief_ray_pkg = trace.setup_pupil_coords(
            wavelength_model, self.fld, self.wvl, self.foc
        )
        first_order_data = wavelength_model["analysis_results"]["parax_data"].fod
        image_profile = cast("Surface", self.opt_model.seq_model.ifcs[-1]).profile

        def evaluate(transverse: NDArray[np.float64]) -> tuple[NDArray[np.float64], RefSphere, NDArray[np.float64]]:
            sag = float(image_profile.sag(float(transverse[0]), float(transverse[1])))  # pyright: ignore[reportArgumentType]  # SurfaceProfile.sag stub returns None upstream
            image_point = np.array(
                [float(transverse[0]), float(transverse[1]), sag + self.foc]
            )
            ref_sphere = _reference_sphere(
                wavelength_model, chief_ray_pkg, image_point
            )
            opd_rows = []
            for row in raw_grid:
                opd_row = []
                for _, _, ray_pkg in row:
                    opd_row.append(
                        np.nan
                        if ray_pkg is None
                        else waveabr.wave_abr_full_calc(
                            first_order_data,
                            self.fld,
                            self.wvl,
                            self.foc,
                            ray_pkg,
                            chief_ray_pkg,
                            ref_sphere,
                        )
                    )
                opd_rows.append(opd_row)
            return image_point, ref_sphere, np.asarray(opd_rows, dtype=float)

        def residual(transverse: NDArray[np.float64]) -> np.ndarray:
            _, _, opd_values = evaluate(transverse)
            return _linear_opd_coefficients(raw_grid, opd_values)[1:]

        solution = least_squares(
            residual,
            geometric_point[:2],
            xtol=1.0e-12,
            ftol=1.0e-12,
            gtol=1.0e-12,
            max_nfev=100,
        )
        if not solution.success:
            raise ValueError(
                "Centroid reference-sphere solve did not converge: "
                f"{solution.message}"
            )
        image_point, ref_sphere, opd_values = evaluate(solution.x)
        coefficients = _linear_opd_coefficients(raw_grid, opd_values)
        slope_tolerance = 1.0e-10 * max(1.0, np.nanmax(np.abs(opd_values)))
        if np.any(np.abs(coefficients[1:]) > slope_tolerance):
            raise ValueError(
                "Centroid reference-sphere solve retained non-zero phase tilt."
            )
        valid = np.isfinite(opd_values)
        self.piston = float(np.mean(opd_values[valid]))
        opd_values[valid] -= self.piston
        central_wavelength = self.opt_model.optical_spec.spectral_region.central_wvl
        opd_values /= self.opt_model.nm_to_sys_units(central_wavelength)

        grid = np.empty((3, self.num_rays, self.num_rays), dtype=float)
        for row_index, row in enumerate(raw_grid):
            for column_index, (pupil_x, pupil_y, _) in enumerate(row):
                grid[0, row_index, column_index] = pupil_x
                grid[1, row_index, column_index] = pupil_y
        grid[2] = opd_values
        self.grid = grid
        self.raw_grid = raw_grid
        upd_grid = [
            [
                None
                if ray_pkg is None
                else waveabr.wave_abr_pre_calc(
                    first_order_data,
                    self.fld,
                    self.wvl,
                    self.foc,
                    ray_pkg,
                    chief_ray_pkg,
                    ref_sphere,
                )
                for _, _, ray_pkg in row
            ]
            for row in raw_grid
        ]
        self.grid_pkg = (raw_grid, upd_grid)
        self.image_point = image_point
        self.ref_sphere = ref_sphere
        self.chief_ray_pkg = chief_ray_pkg
        self.fld.chief_ray = chief_ray_pkg  # pyright: ignore[reportAttributeAccessIssue]  # declared None upstream
        self.fld.ref_sphere = ref_sphere  # pyright: ignore[reportAttributeAccessIssue]  # declared None upstream
        return self


type FiniteRayGrid = ChiefRayGrid | CentroidRayGrid
"""Finite-conjugate ray grid carrying an explicit chief ray and reference sphere."""

type WavefrontGrid = FiniteRayGrid | SimpleNamespace
"""Finite chief or centroid ray grid, or the afocal RayGrid-compatible namespace."""


def make_ray_grid(
    opm: OpticalModel,
    fi: int,
    wavelength_nm: float,
    foc: float = 0.0,
    num_rays: int = 64,
    image_point: str = "chief_ray",
) -> WavefrontGrid:
    """Create wavefront samples with standard aperture and vignetting semantics.

    ``wavelength_nm`` is a plain float in nm. Finite image space lazily imports
    and subclasses ``RayGrid`` with aperture checks enabled and a second
    vignetting transformation disabled because ``vignetting_bbox`` already
    applies it. During each build/refocus, the subclass delegates
    through a read-only model view containing copied first-order data whose
    object- and image-space indices are evaluated at ``wavelength_nm``; the
    returned object's ``opt_model`` remains the original model. Chief-ray mode
    leaves ``image_pt_2d`` unset. Centroid mode returns ``CentroidRayGrid``,
    fitting a complete shifted reference sphere and removing piston. Infinite
    image space returns a RayGrid-compatible namespace whose centroid OPD plane
    normal is likewise fitted for zero phase tilt. In either mode OPD remains
    in central-wavelength waves for downstream scaling. See
    ``docs/image-reference-conventions.md``.

    Args:
        opm: RayOptics optical model.
        fi: Field index.
        wavelength_nm: Wavelength in nanometres.
        foc: Focus shift in system length units.
        num_rays: Pupil-grid sampling resolution.
        image_point: Image-point reference convention.

    Returns:
        RayGrid-compatible wavefront samples.
    """
    from rayoptics_web_utils.analysis._afocal import (
        is_afocal_image_space,
        make_afocal_ray_grid,
    )

    if is_afocal_image_space(opm):
        return make_afocal_ray_grid(
            opm, fi, wavelength_nm, num_rays=num_rays, image_point=image_point,
        )

    if image_point == "centroid":
        return CentroidRayGrid(opm, fi, wavelength_nm, foc, num_rays)
    return ChiefRayGrid(opm, fi, wavelength_nm, foc, num_rays)
