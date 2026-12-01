import importlib.util
import io
from pathlib import Path
import unittest
import zipfile

spec = importlib.util.spec_from_file_location('addon',Path(__file__).resolve().parents[1]/'scripts/studio-addon-install-preflight.py')
addon = importlib.util.module_from_spec(spec)
spec.loader.exec_module(addon)


class AddonInstallPreflight(unittest.TestCase):
    def test_bundle_has_only_reviewed_addon_files_and_no_token(self):
        reviewed = addon.rollout.SHEET_MANUAL.after
        with zipfile.ZipFile(io.BytesIO(addon.bundle(reviewed))) as archive:
            self.assertEqual(set(archive.namelist()),{'Code.gs','appsscript.json'})
            self.assertIn(b'createAddonMenu',archive.read('Code.gs'))
            self.assertNotIn(b'private_key',archive.read('appsscript.json'))

    def test_runtime_check_refuses_enablement_or_drift(self):
        rev = 'studioapi-00018-baz'
        state = {'revision':rev,'phase':'check','sheet-manualDeployed':True,
                 'editorAddonEnabled':False,'sourceChanges':[],'environmentChanges':[],
                 'sharedPublicationConfigured':True,'trafficPercent':100}
        addon.check_disabled(state,rev)
        for change in ({'editorAddonEnabled':True},{'sourceChanges':['index.js']},
                       {'trafficPercent':90},{'revision':'other'},{'sharedPublicationConfigured':False}):
            with self.assertRaises(addon.rollout.studio.Stop):
                addon.check_disabled({**state,**change},rev)


if __name__=='__main__':
    unittest.main()
