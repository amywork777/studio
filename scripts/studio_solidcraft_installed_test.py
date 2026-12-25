"""Marks the tests that build real parts, which need SolidCraft and the CAD tools. CI's runner has neither."""
import importlib.util
from pathlib import Path
import unittest

INSTALLED = all(importlib.util.find_spec(name) for name in ('cad', 'build123d')) and any(
    (Path.home() / '.local/share/studio/solidcraft-occt' / name).is_file() for name in ('solidcraft-cli', 'solidcraft-cli.exe'))
NEEDS = 'needs SolidCraft and the CAD tools on this machine'
needs_solidcraft = unittest.skipUnless(INSTALLED, NEEDS)


def skip_module():
    if not INSTALLED:
        raise unittest.SkipTest(NEEDS)
