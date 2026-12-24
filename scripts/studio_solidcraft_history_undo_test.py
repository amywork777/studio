from pathlib import Path
import tempfile
import unittest

from studio_solidcraft_installed_test import needs_solidcraft
from unittest.mock import patch
import studio_solidcraft_history_undo as history

@needs_solidcraft
class NativeUndo(unittest.TestCase):
    def test_undo_redo_validate_real_source_and_do_not_replace_agent_edits(self):
        global history
        from cad.edit import tracer, commands
        source = 'import build123d as bd\nfrom cad import model\n@model\ndef part():\n    return bd.Box(10,10,5)\n'
        changed = source.replace('10,10,5', '10,10,8')
        a = {'features':[{'id':1,'type':'box','height':'5'}]}
        b = {'features':[{'id':1,'type':'box','height':'8'}]}
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder).resolve()/'part.py';script.write_text(source)
            req = {'script':str(script), 'root':str(script.parent), 'mesh':False}
            def location(document, files):
                # The production helper additionally checks all hashes/root scope.
                return script, script.with_suffix('.solidcraft.json')
            def call(name, *args):
                import studio_solidcraft_workspace as current_workspace
                with patch.object(current_workspace, 'location', location), patch('cad.edit.service.project_root', return_value=script.parent):
                    return getattr(history, name)(*args)
            trace = tracer.trace(req)
            tx = call('begin', 'part', trace, a, b)
            reply = tracer.edit({**req,'files':trace['files'],'native_splice':{'file':'part.py','hunks':commands.hunks(source,changed)}})
            self.assertTrue(reply['ok'],reply)
            import studio_solidcraft as runtime
            history = runtime.local_module("studio_solidcraft_history_undo")  # actual eviction/reload retains transaction
            call('commit', tx['token'],'part',reply)
            undo = call('begin', 'part',reply,b,a)
            self.assertIn('change',undo)
            reply = tracer.edit({**req,'files':reply['files'],**undo['change']})
            self.assertTrue(reply['ok'],reply);self.assertEqual(script.read_text(),source)
            call('commit', undo['token'],'part',reply)
            redo = call('begin', 'part',reply,a,b)
            self.assertIn('change',redo)
            reply = tracer.edit({**req,'files':reply['files'],**redo['change']})
            self.assertTrue(reply['ok'],reply);self.assertEqual(script.read_text(),changed)
            call('commit', redo['token'],'part',reply)
            script.write_text(changed+'\n# agent kept this\n')
            trace = tracer.trace(req)
            self.assertNotIn('change',call('begin', 'part',trace,b,a))
            self.assertIn('agent kept this',script.read_text())
