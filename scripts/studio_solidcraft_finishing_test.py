import json
from pathlib import Path
import tempfile
import unittest

from studio_solidcraft_finishing import finishing_command


class Finishing(unittest.TestCase):
    def test_round_trip_through_real_occt_and_source(self):
        import build123d as bd
        from cad.edit import tracer
        from studio_solidcraft import cli, invoke
        from studio_solidcraft_native import projection
        source = '''from cad import model
from cad.sketch import Sketch
import build123d as bd
@model
def part():
    s = Sketch("Base", plane="Top")
    s.polyline((0,0),(20,0),(20,10),(0,10),closed=True)
    part = bd.extrude(s.face(), amount=6)
    return part
'''
        for kind, size_field in [('fillet', 'radius'), ('chamfer', 'distance')]:
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as folder:
                root = Path(folder).resolve()
                script = root/'part.py'; script.write_text(source)
                request = {'script': str(script), 'root': str(root), 'mesh': False}
                initial = tracer.trace(request)
                commands = projection(initial, tracer.STATE[str(script)]['steps'])['commands']
                commands.append({'command': 'solid.'+kind, 'params': {'edges': [[10,10,6]], size_field: 1, 'tangent_chain': False, 'body':'Part'}})
                batch=root/'commands.json'; batch.write_text(json.dumps(commands)); native=root/'native.json'; target=root/'target.step'
                invoke(cli(),'run',str(batch),'--save',str(native),'--out',str(target))
                feature=json.loads(native.read_text())['features'][-1]
                command=finishing_command(feature,tracer.STATE[str(script)]['shape'])
                changed=tracer.command({**request,'files':initial['files'],'command':command})
                self.assertTrue(changed['ok'], changed.get('error'))
                state=tracer.STATE[str(script)]; shape=state['shape']; expected=bd.import_step(target)
                self.assertLess((shape-expected).volume,1e-6)
                self.assertLess((expected-shape).volume,1e-6)
                self.assertEqual(changed['features'][-1]['kind'], kind.capitalize())
                batch.write_text(json.dumps(projection(changed,state['steps'])['commands']))
                reopened=root/'reopened.step';invoke(cli(),'run',str(batch),'--out',str(reopened))
                rebuilt=bd.import_step(reopened)
                self.assertLess((rebuilt-shape).volume,1e-6)
                self.assertLess((shape-rebuilt).volume,1e-6)

    def test_refuses_ambiguous_and_unsupported_options(self):
        import build123d as bd
        shape=bd.Box(20,10,6,align=(bd.Align.MIN,)*3)
        feature={'type':'fillet','edges':[[0,0,0]],'radius':1,'tangent_chain':False}
        with self.assertRaisesRegex(ValueError,'unambiguous'):
            finishing_command(feature,shape)
        feature.update(edges=[[10,10,6]],edge_radii=[1])
        with self.assertRaisesRegex(ValueError,'per-edge'):
            finishing_command(feature,shape)


if __name__ == '__main__':
    unittest.main()
