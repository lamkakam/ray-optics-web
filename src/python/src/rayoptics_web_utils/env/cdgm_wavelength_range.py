"""Let opticalglass report the wavelength range of CDGM glasses.

REMOVE WHEN FIXED UPSTREAM. This module works around an opticalglass 2.0.3 bug
that is pinned by ``tests/rayoptics_web_utils/env/test_cdgm_wavelength_range.py``.
When ``test_upstream_rejects_cdgm_wavelength_labels`` there fails after an
opticalglass upgrade, delete this module, its
``WORKAROUND(opticalglass 2.0.3 CDGM wavelength-range bug)`` call site in
``env/env.py`` and that pinning test.

CDGM's spreadsheet labels some refractive-index columns with a wavelength in
nanometres, such as ``"2325.42"``, instead of a spectral line.
``GlassPandas.get_wl_range`` looks the first and last labels up as spectral
lines and raises ``KeyError`` for every CDGM glass. Since RayOptics 0.9.11,
element colours depend on that range, so a single CDGM element made the whole
lens layout fail.
"""

from __future__ import annotations

from opticalglass.cdgm import CDGMGlass
from opticalglass.spectral_lines import get_wavelength

#: opticalglass' own method, kept so its bug can be pinned by a test.
_upstream_get_wl_range = CDGMGlass.get_wl_range


def _label_wavelength(label: str) -> float:
    """Return the wavelength in nm of a spectral-line or numeric column label."""
    try:
        return float(label)
    except ValueError:
        return float(get_wavelength(label))


def _cdgm_wavelength_range(glass: CDGMGlass) -> tuple[float, float]:
    """Return the shortest and longest tabulated wavelengths of a CDGM glass.

    Args:
        glass: CDGM glass whose catalog row is read.

    Returns:
        ``(minimum, maximum)`` wavelength in nanometres.
    """
    labels = glass.glass_data()["refractive indices"].index
    first, last = _label_wavelength(labels[0]), _label_wavelength(labels[-1])
    return min(first, last), max(first, last)


def install_cdgm_wavelength_range() -> None:
    """Replace ``CDGMGlass.get_wl_range`` with a version that reads numeric labels.

    Other vendors' glasses keep opticalglass' method. Repeated calls leave the
    replacement unchanged.

    Args:
        None.

    Returns:
        None.
    """
    CDGMGlass.get_wl_range = _cdgm_wavelength_range  # pyright: ignore[reportAttributeAccessIssue]  # receives the glass as `self`
