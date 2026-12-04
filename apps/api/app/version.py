"""The API's version, read from the installed package (pyproject.toml), so it lives in one place."""

from importlib.metadata import PackageNotFoundError, version

try:
    __version__ = version("convertit-api")
except PackageNotFoundError:  # Running from a source tree that was never installed.
    __version__ = "0.0.0"
