"""Rejected edits can be undone or replaced without reloading a native document."""
import copy
import json
from pathlib import Path
import tempfile
import unittest

from studio_solidcraft_installed_test import needs_solidcraft
from studio_solidcraft_changes import classify, semantic

class RecoveryTests(unittest.TestCase):
    def test_deleted_name_history_is_not_geometry_but_references_are(self):
        before={'features':[], 'params':[]}
        after={**before,'deleted_feature_names':{'2':'Rejected sketch'},'reserved_body_names':['Body1']}
        self.assertEqual(classify({},before,after),{'unchanged':True})
        after['features']=[{'id':4,'type':'extrude','sketch':2}]
        with self.assertRaises(ValueError):classify({},before,after)

    @needs_solidcraft
    def test_real_rejected_feature_delete_and_replace(self):
        from studio_solidcraft import cli,invoke
        base=[{'command':'solid.box','params':{'length':60,'width':40,'height':6}}]
        def sketch(plane,name,depth,operation='join'):return [
            {'command':'sketch.create','params':{'plane':plane,'name':name}},
            {'command':'sketch.rectangle.two_point','params':{'p0':[25,15],'p1':[35,25]}},
            {'command':'sketch.finish','params':{}},
            {'command':'solid.extrude','params':{'distance':depth,'operation':operation}}]
        rejected=sketch({'origin':[0,0,30],'x_dir':[1,0,0],'y_dir':[0,1,0]},'Rejected',5,'new')
        deletion=[{'command':'timeline.delete','params':{'feature':3}},{'command':'timeline.delete','params':{'feature':2}}]
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder)
            def run(seq):
                (p/'commands.json').write_text(json.dumps(seq))
                invoke(cli(),'run',str(p/'commands.json'),'--save',str(p/'result.json'))
                return json.loads((p/'result.json').read_text())
            before=run(base)
            with self.assertRaises(ValueError):
                classify({},before,run(base+rejected))
            deleted=run(base+rejected+deletion)
            self.assertTrue(deleted['reserved_body_names'])
            self.assertEqual(classify({},before,deleted),{'unchanged':True})
            for tail in [[{'command':'edit.undo','params':{}} for _ in range(3)],deletion]:
                restored=run(base+rejected+tail)
                self.assertEqual(classify({},before,restored),{'unchanged':True})
            replaced=run(base+rejected+deletion+sketch('XY','Replacement',11))
            candidate=semantic(replaced);candidate['features']=semantic(before)['features']
            self.assertEqual(candidate,semantic(before))
            # Rejection recovery must not conceal an unrelated real model edit.
            bad=copy.deepcopy(replaced);bad['features'][0]['name']='Changed original body'
            candidate=semantic(bad)
            self.assertNotEqual(candidate['features'][0],semantic(before)['features'][0])

if __name__=='__main__':unittest.main()
