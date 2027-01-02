"""Prepare the headless Pyodide environment for RayOptics."""

from __future__ import annotations

import sys
import types
from typing import TYPE_CHECKING, TypedDict

from rayoptics_web_utils.env.glass_catalogs import use_prebuilt_glass_catalogs
from rayoptics_web_utils.env.rii import use_empty_refractiveindex_database

if TYPE_CHECKING:
    from opticalglass.rindexinfo import RIIMedium

    from rayoptics_web_utils.glass.user_defined_materials import UserDefinedMaterial


class SharedMaterials(TypedDict):
    """Bundled media and the user-defined-material registry returned by ``init``."""

    caf2: RIIMedium
    fused_silica: RIIMedium
    water: RIIMedium
    d263teco: RIIMedium
    user_defined: UserDefinedMaterial


def init() -> SharedMaterials:
    """Initialize RayOptics for use in Pyodide and return shared materials.

    Call this before importing analysis or plotting modules. It first points
    opticalglass at an empty RefractiveIndex.INFO database so importing
    `opticalglass.glassfactory` never downloads one, then stubs unavailable GUI
    and networking packages, selects matplotlib's headless `Agg` backend, uses the
    prebuilt glass catalogs when the browser bundle provides them, corrects the
    wavelength range of CDGM glasses so lens layouts can colour them, routes
    wide-angle chief-ray aiming through
    `env.wide_angle.find_real_enp_with_fallback`, and loads the bundled CaF2,
    fused-silica, water, and D263TECO media plus one stateful
    user-defined-material registry.

    Repeated calls overwrite the stubs harmlessly. Calling it after dependent
    modules are cached cannot retroactively affect their imports. Bundled YAML is
    loaded through package resources so zip-installed wheels are supported.

    Args:
        None.

    Returns:
        Shared bundled and user-defined optical materials.
    """
    use_empty_refractiveindex_database()

    for m in [
        'PySide6', 'PySide6.QtWidgets', 'PySide6.QtCore',
        'PySide6.QtGui', 'psutil', 'zmq', 'pyzmq',
        'tornado', 'tornado.ioloop',
    ]:
        sys.modules[m] = types.ModuleType(m)

    fake_qtgui = types.ModuleType('rayoptics.qtgui')
    fake_guiappcmds = types.ModuleType('rayoptics.qtgui.guiappcmds')
    sys.modules['rayoptics.qtgui'] = fake_qtgui
    sys.modules['rayoptics.qtgui.guiappcmds'] = fake_guiappcmds
    fake_qtgui.guiappcmds = fake_guiappcmds  # pyright: ignore[reportAttributeAccessIssue]  # stub module attribute

    # We don't do `from rayoptics.environment import *` here because that would
    # only affect this module's namespace. The worker will do its own import.

    import matplotlib
    matplotlib.use('Agg')

    # Must precede the first `opticalglass.glassfactory` import below.
    use_prebuilt_glass_catalogs()

    # WORKAROUND(opticalglass 2.0.3 CDGM wavelength-range bug): remove once
    # tests/rayoptics_web_utils/env/test_cdgm_wavelength_range.py::test_upstream_rejects_cdgm_wavelength_labels fails.
    from rayoptics_web_utils.env.cdgm_wavelength_range import (
        install_cdgm_wavelength_range,
    )
    install_cdgm_wavelength_range()

    # Imported only after the GUI stubs above; it loads narrow tracing modules.
    from rayoptics_web_utils.env.wide_angle import (
        install_wide_angle_pupil_fallback,
    )
    install_wide_angle_pupil_fallback()

    from rayoptics_web_utils.glass.custom_materials import load_custom_material

    caf2 = load_custom_material('CaF2_Malitson.yml', 'CaF2')
    fused_silica = load_custom_material('FusedSilica_Malitson.yml', 'Fused Silica')
    water = load_custom_material('Water_Daimon-20.0C.yml', 'Water')
    d263teco = load_custom_material('D263TECO.yml', 'D263TECO')

    from rayoptics_web_utils.glass.user_defined_materials import UserDefinedMaterial
    user_defined_materials = UserDefinedMaterial()

    return {
        'caf2': caf2,
        'fused_silica': fused_silica,
        'water': water,
        'd263teco': d263teco,
        'user_defined': user_defined_materials,
    }
