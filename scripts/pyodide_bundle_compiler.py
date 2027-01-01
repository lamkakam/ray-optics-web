"""Compile Python archives for the browser bundle.

``scripts/build-pyodide-bundle.js`` runs this module inside Pyodide, so bytecode
always matches the interpreter that imports it and compression does not depend on
the build machine. Output is reproducible: equal input content yields equal bytes,
which keeps content-addressed URLs, and therefore browser caches, valid across
releases that do not change a package.
"""

import base64
import csv
import hashlib
import importlib._bootstrap_external as bootstrap
import io
from pathlib import PurePosixPath
import warnings
import zipfile

# C, Cython, and typing inputs that are useful only when building against a package.
_DEVELOPMENT_SUFFIXES = frozenset(
    {".a", ".c", ".cpp", ".f90", ".h", ".pxd", ".pyi", ".pyx"}
)
_TEST_DIRECTORIES = frozenset({"test", "tests"})
_ARCHIVE_DATE = (1980, 1, 1, 0, 0, 0)


def _is_metadata(path: PurePosixPath) -> bool:
    """Return whether a path belongs to ``*.dist-info``, including licenses."""
    return path.parts[0].endswith(".dist-info")


def _is_omitted(
    path: PurePosixPath, omit_development_files: bool, omit_extensions: set[str]
) -> bool:
    """Return whether the browser bundle does not need a package file."""
    if _is_metadata(path):
        return False
    if path.suffix.lower() in omit_extensions:
        return True
    return omit_development_files and (
        path.suffix in _DEVELOPMENT_SUFFIXES
        or not _TEST_DIRECTORIES.isdisjoint(path.parts[:-1])
    )


def _compile_source(source: bytes, filename: str) -> bytes | None:
    """Return sourceless ``.pyc`` content, or ``None`` for invalid Python.

    CPython merges equal ``frozenset`` constants differently depending on whether
    their strings were interned before, for example by a previously compiled file.
    The first result only keeps those strings interned so that the second one is
    independent of earlier interpreter activity.
    """
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", SyntaxWarning)
            interned = compile(source, filename, "exec", dont_inherit=True)
            code = compile(source, filename, "exec", dont_inherit=True)
            del interned
    except SyntaxError:
        return None
    return bytes(bootstrap._code_to_timestamp_pyc(code))


def _installation_record(files: dict[str, bytes], record_name: str) -> bytes:
    """Return wheel ``RECORD`` content for the rewritten files."""
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\n")
    for name, content in sorted(files.items()):
        digest = base64.urlsafe_b64encode(hashlib.sha256(content).digest())
        writer.writerow(
            [name, f"sha256={digest.rstrip(b'=').decode()}", len(content)]
        )
    writer.writerow([record_name, "", ""])
    return output.getvalue().encode()


def compile_archive(
    source: bytes,
    install_prefix: str,
    omit_development_files: bool,
    omit_extensions: list[str],
    extra_files: dict[str, bytes],
) -> bytes:
    """Rewrite a wheel or library zip with bytecode in place of Python sources.

    Args:
        source: Input zip archive.
        install_prefix: Directory shown before file names in tracebacks.
        omit_development_files: Whether to drop test directories and build inputs.
        omit_extensions: Additional lowercase file extensions to drop.
        extra_files: Files to add, keyed by archive path.

    Returns:
        The rewritten archive. Sources that are not valid Python are kept as is, and
        an existing wheel ``RECORD`` is regenerated.
    """
    files: dict[str, bytes] = {}
    record_name = None
    with zipfile.ZipFile(io.BytesIO(source)) as archive:
        for info in archive.infolist():
            path = PurePosixPath(info.filename)
            if info.is_dir() or _is_omitted(
                path, omit_development_files, set(omit_extensions)
            ):
                continue
            if _is_metadata(path) and path.name == "RECORD":
                record_name = info.filename
                continue
            content = archive.read(info)
            compiled = (
                _compile_source(content, f"{install_prefix}/{path}")
                if path.suffix == ".py"
                else None
            )
            if compiled is None:
                files[info.filename] = content
            else:
                files[f"{info.filename}c"] = compiled
    files.update(extra_files)
    if record_name is not None:
        files[record_name] = _installation_record(files, record_name)

    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        for name, content in sorted(files.items()):
            info = zipfile.ZipInfo(name, _ARCHIVE_DATE)
            info.external_attr = 0o644 << 16
            archive.writestr(info, content, zipfile.ZIP_DEFLATED, compresslevel=9)
    return output.getvalue()
