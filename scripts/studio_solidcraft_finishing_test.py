import json
from pathlib import Path
import tempfile
import unittest

from studio_solidcraft_finishing import finishing_command


class Finishing(unittest.TestCase):
    def test_round_trip_through_real_occt_and_source(self):
        import build123d as bd
        from cad.edit import tracer
        from studio_solidcraft import cli, invoke, export_native_document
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

class DeleteFace(unittest.TestCase):
    def test_round_trip_healed_finishing_faces_with_real_occt(self):
        import build123d as bd
        from cad.edit import tracer
        from studio_solidcraft import cli, invoke, export_native_document
        from studio_solidcraft_native import projection
        from studio_solidcraft_finishing import delete_face_command
        source = '''from cad import model
from cad.sketch import Sketch
import build123d as bd
@model
def part():
    s = Sketch("Base", plane="Top")
    s.rectangle((0,0),(20,10))
    part = bd.extrude(s.face(), amount=6)
    return part
'''
        for kind, size_field, pick in [('fillet','radius',[10,9+2**-.5,5+2**-.5]), ('chamfer','distance',[10,9.5,5.5]), ('hole','diameter',[11,5,3])]:
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as folder:
                root=Path(folder).resolve();script=root/'part.py';script.write_text(source)
                request={'script':str(script),'root':str(root),'mesh':False}
                trace=tracer.trace(request)
                batch=root/'commands.json';native=root/'native.json';step=root/'native.step'
                commands=projection(trace,tracer.STATE[str(script)]['steps'])['commands']
                native_params = {'position':[10,5,6],'direction':[0,0,-1],'diameter':2,'targets':['Part']} if kind == 'hole' else {'edges':[[10,10,6]],size_field:1,'tangent_chain':False,'body':'Part'}
                commands.append({'command':'solid.'+kind,'params':native_params})
                batch.write_text(json.dumps(commands));invoke(cli(),'run',str(batch),'--save',str(native))
                finishing=json.loads(native.read_text())['features'][-1]
                from studio_solidcraft_changes import hole_command
                adapter = hole_command if kind == 'hole' else finishing_command
                trace=tracer.command({**request,'files':trace['files'],'command':adapter(finishing,tracer.STATE[str(script)]['shape'])})
                self.assertTrue(trace['ok'],trace.get('error'))
                commands.append({'command':'face.delete','params':{'faces':[pick],'body':'Part'}})
                batch.write_text(json.dumps(commands));invoke(cli(),'run',str(batch),'--save',str(native),'--out',str(step))
                document=json.loads(native.read_text());feature=document['features'][-1]
                command=delete_face_command(feature,tracer.STATE[str(script)]['shape'],document,export_native_document)
                if kind == 'fillet':
                    mismatched = {**document, 'features': document['features'][:-1]}
                    before_source = script.read_text()
                    with self.assertRaisesRegex(ValueError, 'healing differs'):
                        delete_face_command(feature, tracer.STATE[str(script)]['shape'], mismatched, export_native_document)
                    self.assertEqual(script.read_text(), before_source)
                trace=tracer.command({**request,'files':trace['files'],'command':command})
                self.assertTrue(trace['ok'],trace.get('error'))
                self.assertEqual(trace['features'][-1]['kind'],'Delete Face')
                state=tracer.STATE[str(script)];shape=state['shape'];expected=bd.import_step(step)
                self.assertLess((shape-expected).volume+(expected-shape).volume,1e-6)
                self.assertAlmostEqual(shape.volume,1200,places=5)
                batch.write_text(json.dumps(projection(trace,state['steps'])['commands']))
                rebuilt=root/'reopened.step';invoke(cli(),'run',str(batch),'--out',str(rebuilt))
                actual=bd.import_step(rebuilt)
                self.assertLess((shape-actual).volume+(actual-shape).volume,1e-6)

    def test_face_mapping_uses_exact_point_normal_not_native_index(self):
        import build123d as bd
        from studio_solidcraft_finishing import face_selection
        shape=bd.Box(20,10,6,align=(bd.Align.MIN,)*3)
        with self.assertRaisesRegex(ValueError,'unambiguous'):
            face_selection(shape,[[0,0,0]])
        selected, faces=face_selection(shape,[{'point':[0,0,0],'normal':[0,0,-1]}])
        self.assertEqual(len(selected),1)
        self.assertEqual(selected[0]['type'],'plane')
        self.assertAlmostEqual(faces[0].area,200)
        with self.assertRaisesRegex(ValueError,'unambiguous'):
            face_selection(shape,[{'point':[10,5,6],'normal':[0,0,-1]}])

    def test_bidirectional_selection_keeps_source_identity_and_supports_clear(self):
        import build123d as bd
        from unittest.mock import patch
        from studio_solidcraft_finishing import map_selection
        shape=bd.Box(20,10,6,align=(bd.Align.MIN,)*3)
        trace={'files':{'part.py':'scoped-hash'}}
        with patch('studio_solidcraft_changes.source_shape',return_value=shape) as read:
            mapped=map_selection('document-A',trace,picks=[{'point':[10,5,6],'normal':[0,0,1]}])
            self.assertEqual(mapped['document'],'document-A')
            self.assertEqual(mapped['files'],trace['files'])
            reverse=map_selection('document-A',trace,selectors=[mapped['selection'][0]['selector']])
            self.assertEqual(reverse['selection'],mapped['selection'])
            self.assertEqual(reverse['picks'][0]['normal'],[0,0,1])
            self.assertEqual(map_selection('document-A',trace,picks=[])['selection'],[])
            with self.assertRaisesRegex(ValueError,'selectors'):
                map_selection('document-A',trace,selectors=['native-face-1'])
            read.assert_called_with(trace,'document-A')
