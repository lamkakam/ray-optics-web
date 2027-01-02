"""Load preprocessed OpticalGlass catalogs instead of parsing vendor source files.

Importing ``opticalglass.glassfactory`` parses six vendor spreadsheets through
pandas/openpyxl and every bundled Zemax ``.agf`` file, which takes seconds under
Pyodide. The browser bundle build (``scripts/build-pyodide-bundle.js``) calls
``build_prebuilt_glass_catalogs()`` once, stores the result inside the bundled
``opticalglass`` package, and omits the source files. ``init()`` then calls
``use_prebuilt_glass_catalogs()`` before the first ``glassfactory`` import.

Ordinary CPython environments have no prebuilt resource and keep parsing the
source files, so local tests exercise the same upstream readers as the build.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path
import pickle
from typing import TYPE_CHECKING, Any, TypedDict

if TYPE_CHECKING:
    import pandas as pd

#: Resource path relative to the ``opticalglass`` package directory. The bundle
#: build writes the prebuilt catalogs to this location.
PREBUILT_GLASS_CATALOGS_RESOURCE = "data/rayoptics_web_catalogs.pickle"


class _PrebuiltGlassCatalogs(TypedDict):
    """Parsed vendor data keyed as OpticalGlass requests it."""

    spreadsheets: dict[str, pd.DataFrame]
    agf_library: dict[str, Any]


def prebuilt_glass_catalogs_path() -> Path:
    """Return where the bundled ``opticalglass`` package stores prebuilt catalogs.

    Args:
        None.

    Returns:
        The resource path, which exists only in the browser bundle.

    Raises:
        ModuleNotFoundError: If ``opticalglass`` is not installed.
    """
    spec = importlib.util.find_spec("opticalglass")
    if spec is None or spec.origin is None:
        raise ModuleNotFoundError("opticalglass is not installed")
    return Path(spec.origin).parent / PREBUILT_GLASS_CATALOGS_RESOURCE


def _bundled_agf_directory() -> Path:
    """Return the ZemaxGlass ``.agf`` directory that OpticalGlass reads by default."""
    from opticalglass import agf_glass

    return Path(agf_glass.zg.__file__).parent / "AGF_files"


def build_prebuilt_glass_catalogs() -> bytes:
    """Parse every default vendor catalog and serialize the parsed data.

    Uses OpticalGlass' own readers, so the serialized data is exactly what
    ``opticalglass.glassfactory`` would have parsed. Run it in a fresh interpreter
    that has not built the OpticalGlass catalogs yet, because OpticalGlass caches
    them per process, and with the same pandas version that will load the result.

    Args:
        None.

    Returns:
        Pickled catalogs for ``use_prebuilt_glass_catalogs``.

    Raises:
        RuntimeError: If no spreadsheet was parsed because the catalogs were cached.
    """
    from opticalglass import agf_glass, xls_glass

    spreadsheets: dict[str, pd.DataFrame] = {}
    parse_spreadsheet = xls_glass.xls_to_df

    def capture(pmd: xls_glass.PandasMappingDef) -> pd.DataFrame:
        frame = parse_spreadsheet(pmd)
        spreadsheets[pmd.file_name] = frame
        return frame

    xls_glass.xls_to_df = capture
    try:
        xls_glass.get_xls_lib()
    finally:
        xls_glass.xls_to_df = parse_spreadsheet
    if not spreadsheets:
        raise RuntimeError("OpticalGlass catalogs were already built in this process")

    catalogs: _PrebuiltGlassCatalogs = {
        "spreadsheets": spreadsheets,
        "agf_library": agf_glass.zg.read_library(
            _bundled_agf_directory(), catalog="all"
        ),
    }
    return pickle.dumps(catalogs, protocol=5)


def use_prebuilt_glass_catalogs() -> bool:
    """Make OpticalGlass read the prebuilt catalogs when they are available.

    Replaces the spreadsheet and ``.agf`` readers with lookups for the default
    vendor files. Requests for any other file or directory still reach the
    original readers. Call this before the first ``opticalglass.glassfactory``
    import. The resource is a pickle and is only ever loaded from the installed
    package, never from user input.

    Args:
        None.

    Returns:
        Whether prebuilt catalogs were found and installed.
    """
    path = prebuilt_glass_catalogs_path()
    if not path.is_file():
        return False

    from opticalglass import agf_glass, xls_glass

    catalogs: _PrebuiltGlassCatalogs = pickle.loads(path.read_bytes())
    parse_spreadsheet = xls_glass.xls_to_df
    read_library = agf_glass.zg.read_library
    agf_directory = _bundled_agf_directory()

    def load_spreadsheet(pmd: xls_glass.PandasMappingDef) -> pd.DataFrame:
        frame = catalogs["spreadsheets"].get(pmd.file_name)
        return parse_spreadsheet(pmd) if frame is None else frame.copy()

    def load_library(glassdir: str | Path, catalog: str = "all") -> dict[str, Any]:
        if Path(glassdir) == agf_directory and catalog == "all":
            return catalogs["agf_library"]
        return read_library(glassdir, catalog=catalog)

    xls_glass.xls_to_df = load_spreadsheet
    agf_glass.zg.read_library = load_library
    return True
