import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('gem36',Path(__file__).resolve().parents[1]/'scripts'/'studio-gemini36-rollout.py')
gem = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gem)


class RolloutTest(unittest.TestCase):
    def test_only_the_model_is_excluded_and_remaining_settings_are_copied(self):
        for model in (gem.OLD,gem.NEW):
            original = {'function':{'environmentVariables':{gem.KEY:model,'MASTER':'existing'}},
                        'runRevision':{'containers':[{'env':[{'name':gem.KEY,'value':model},
                            {'name':'SECRET','valueSource':{'secretKeyRef':{'secret':'example'}}}]}]},
                        'runIam':{'bindings':['unchanged']}}
            with patch.object(gem.studio,'config_projection',return_value=original):
                filtered,updated = gem.checked_settings(None,model)
                self.assertEqual(updated,{'MASTER':'existing'})
                self.assertEqual(filtered['runIam'],original['runIam'])
                self.assertEqual(filtered['runRevision']['containers'][0]['env'],original['runRevision']['containers'][0]['env'][1:])
                self.assertEqual(original['function']['environmentVariables'][gem.KEY],model)
                with self.assertRaises(gem.studio.Stop):
                    gem.checked_settings(None,'different')


if __name__=='__main__':
    unittest.main()
