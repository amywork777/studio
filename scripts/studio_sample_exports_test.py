"""Check sample exports in a scratch copy without loading the CAD engine."""
import runpy
import shutil
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch


class MotorExportsTest(unittest.TestCase):
    def test_exports_preserve_single_imported_motor(self):
        sample = Path(__file__).resolve().parents[1] / 'studio-sample/motor-mount'
        with tempfile.TemporaryDirectory() as folder:
            project = Path(folder) / 'motor-mount'
            shutil.copytree(sample, project)
            source = project / 'parts/imported/stepper_motor_nema17_l0040_single_shaft.step'
            original = source.read_bytes()
            modules = {name: types.ModuleType(name) for name in ('cad', 'motor_plate', 'motor_mount', 'nema17')}
            for name in ('motor_plate', 'motor_mount', 'nema17'):
                setattr(modules[name], name, object())
            modules['cad'].model = types.SimpleNamespace(export=lambda model, path: path.write_text('exported'))
            with patch.dict(sys.modules, modules), patch.object(sys, 'path', sys.path.copy()):
                runpy.run_path(str(project / 'exports.py'), run_name='__main__')
            self.assertEqual(source.read_bytes(), original)
            self.assertEqual(sorted(p.relative_to(project).as_posix() for p in project.rglob('*nema17*.step')),
                             ['parts/imported/stepper_motor_nema17_l0040_single_shaft.step'])
            for path in ('parts/motor_plate.step', 'assemblies/motor_mount.step'):
                self.assertEqual((project / path).read_text(), 'exported')


if __name__ == '__main__':
    unittest.main()
