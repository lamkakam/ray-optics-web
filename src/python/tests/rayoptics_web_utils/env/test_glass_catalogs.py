"""Test the prebuilt glass catalogs that replace spreadsheet parsing in the browser.

OpticalGlass builds its catalogs once per interpreter, so every scenario runs in a
fresh subprocess. The package resource is supplied through a patched resource path
instead of being written into the installed ``opticalglass`` package.
"""

from pathlib import Path
import subprocess
import sys
import textwrap

import pytest

_FINGERPRINT = textwrap.dedent(
    """
    import hashlib, json

    def fingerprint():
        from rayoptics_web_utils.glass.glass import get_all_glass_catalogs_data
        from opticalglass.glassfactory import create_glass
        data = get_all_glass_catalogs_data()
        text = json.dumps(
            data,
            sort_keys=True,
            default=lambda v: v.tolist() if hasattr(v, "tolist") else str(v),
        )
        indices = [
            float(create_glass(name, catalog).rindex(587.56))
            for name, catalog in [
                ("N-BK7", "Schott"), ("S-FPL53", "Ohara"), ("FCD1", "Hoya"),
            ]
        ]
        return hashlib.sha256((text + repr(indices)).encode()).hexdigest()
    """
)


def _run(script: str) -> str:
    """Run a script in a fresh interpreter and return its final output line."""
    result = subprocess.run(
        [sys.executable, "-c", _FINGERPRINT + textwrap.dedent(script)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    return result.stdout.strip().splitlines()[-1]


@pytest.fixture(scope="module")
def prebuilt_path(tmp_path_factory) -> Path:
    """Build the prebuilt catalogs once in a clean interpreter."""
    path = tmp_path_factory.mktemp("catalogs") / "catalogs.pickle"
    _run(
        f"""
        from pathlib import Path
        from rayoptics_web_utils.env.glass_catalogs import build_prebuilt_glass_catalogs
        Path({str(path)!r}).write_bytes(build_prebuilt_glass_catalogs())
        print("built")
        """
    )
    return path


def test_prebuilt_catalogs_match_parsed_catalogs_without_reading_sources(
    prebuilt_path,
):
    parsed = _run(
        """
        from rayoptics_web_utils.env import init
        init()
        print(fingerprint())
        """
    )
    prebuilt = _run(
        f"""
        from pathlib import Path
        import pandas as pd
        import ZemaxGlass.ZemaxGlass as zg
        from rayoptics_web_utils.env import glass_catalogs, init

        def unexpected(*args, **kwargs):
            raise AssertionError("glass source files were parsed")

        pd.read_excel = unexpected
        zg.read_library = unexpected
        glass_catalogs.prebuilt_glass_catalogs_path = lambda: Path({str(prebuilt_path)!r})
        init()
        print(fingerprint())
        """
    )
    assert prebuilt == parsed


def test_missing_prebuilt_catalogs_leave_opticalglass_unchanged():
    assert _run(
        """
        from opticalglass import agf_glass, xls_glass
        from rayoptics_web_utils.env.glass_catalogs import use_prebuilt_glass_catalogs
        readers = (xls_glass.xls_to_df, agf_glass.zg.read_library)
        used = use_prebuilt_glass_catalogs()
        print(used, readers == (xls_glass.xls_to_df, agf_glass.zg.read_library))
        """
    ) == "False True"


def test_other_sources_still_use_the_original_readers(prebuilt_path, tmp_path):
    (tmp_path / "custom.agf").write_text("CC custom\n", encoding="utf-8")
    assert _run(
        f"""
        from pathlib import Path
        from types import SimpleNamespace
        from opticalglass import agf_glass, xls_glass
        from rayoptics_web_utils.env import glass_catalogs
        calls = []
        xls_glass.xls_to_df = lambda pmd: calls.append(pmd.file_name)
        agf_glass.zg.read_library = lambda path, catalog="all": calls.append(str(path))
        glass_catalogs.prebuilt_glass_catalogs_path = lambda: Path({str(prebuilt_path)!r})
        assert glass_catalogs.use_prebuilt_glass_catalogs()
        xls_glass.xls_to_df(SimpleNamespace(file_name="custom.xlsx"))
        agf_glass.zg.read_library(Path({str(tmp_path)!r}))
        print(calls == ["custom.xlsx", {str(tmp_path)!r}])
        """
    ) == "True"


def test_build_is_deterministic(prebuilt_path):
    again = _run(
        """
        import hashlib
        from rayoptics_web_utils.env.glass_catalogs import build_prebuilt_glass_catalogs
        print(hashlib.sha256(build_prebuilt_glass_catalogs()).hexdigest())
        """
    )
    import hashlib

    assert hashlib.sha256(prebuilt_path.read_bytes()).hexdigest() == again
