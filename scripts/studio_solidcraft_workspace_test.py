import json
from pathlib import Path
import tempfile
import unittest

from studio_solidcraft_installed_test import needs_solidcraft
from unittest.mock import patch
import studio_solidcraft_workspace as workspace


@needs_solidcraft
class Workspace(unittest.TestCase):
    def test_persistence_hash_conflict_and_source_drift(self):
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder)/'part.py'
            script.write_text('source')
            from cad.edit import service
            with patch.object(service, 'script_for', return_value=script), patch.object(service, 'project_root', return_value=Path(folder)), patch.object(service, '_hash_inside', return_value='a'):
                files = {'part.py': 'a'}
                self.assertIsNone(workspace.state('part', files)['workspace'])
                saved = workspace.save('part', files, None, {'drawings': [{'id': 'sheet'}]})
                self.assertEqual(workspace.state('part', files)['workspace']['drawings'][0]['id'], 'sheet')
                with self.assertRaisesRegex(ValueError, 'another editor'):
                    workspace.save('part', files, None, {'drawings': []})
                with self.assertRaisesRegex(ValueError, 'source changed'):
                    workspace.save('part', {'part.py': 'old'}, saved['revision'], {'drawings': []})
                self.assertEqual(script.read_text(), 'source')
                self.assertEqual(json.loads(script.with_suffix('.solidcraft.json').read_text())['sourceFiles'], files)

    def test_rejects_geometry_payload_and_symlink(self):
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder)/'part.py'; script.write_text('source')
            from cad.edit import service
            with patch.object(service, 'script_for', return_value=script), patch.object(service, 'project_root', return_value=Path(folder)), patch.object(service, '_hash_inside', return_value='a'):
                with self.assertRaisesRegex(ValueError, 'replace source geometry'):
                    workspace.save('part', {'part.py': 'a'}, None, {'assembly': {'features': []}})
                script.with_suffix('.solidcraft.json').symlink_to(script)
                with self.assertRaisesRegex(ValueError, 'symbolic'):
                    workspace.state('part', {'part.py': 'a'})

    def test_export_targets_only_existing_owned_regular_siblings(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            script = root/'part.py'; script.write_text('source')
            script.with_suffix('.step').write_text('old')
            (root/'unrelated.stl').write_text('keep')
            script.with_suffix('.stl').symlink_to(root/'unrelated.stl')
            from cad.edit import service
            with patch.object(service, 'script_for', return_value=script), patch.object(service, 'project_root', return_value=root), patch.object(service, '_hash_inside', return_value='a'):
                self.assertEqual(workspace.export_targets('doc-id', {'part.py': 'a'}), {
                    'cwd': str(root.resolve()), 'source': 'doc-id', 'destinations': ['part.step']})
                with self.assertRaisesRegex(ValueError, 'source changed'):
                    workspace.export_targets('doc-id', {'part.py': 'old'})
