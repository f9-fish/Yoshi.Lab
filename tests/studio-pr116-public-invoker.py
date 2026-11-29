import importlib.util
from pathlib import Path
import unittest
from unittest.mock import Mock

path=Path(__file__).resolve().parents[1]/'scripts/studio-pr116-public-invoker.py'
spec=importlib.util.spec_from_file_location('invoker',path)
invoker=importlib.util.module_from_spec(spec)
spec.loader.exec_module(invoker)


class Invoker(unittest.TestCase):
    def test_removes_only_public_member_and_preserves_source_policy(self):
        original={'etag':'old','version':3,'bindings':[
            {'role':'roles/run.invoker','members':['allUsers','serviceAccount:invoker@example.test']},
            {'role':'roles/run.invoker','members':['group:staff@example.test'],'condition':{'expression':'true'}},
        ]}
        paused=invoker.paused_policy(original)
        self.assertEqual(paused['bindings'][0]['members'],['serviceAccount:invoker@example.test'])
        self.assertEqual(paused['bindings'][1],original['bindings'][1])
        self.assertIn('allUsers',original['bindings'][0]['members'])
        client=Mock()
        invoker.write_policy(client,original,{**paused,'etag':'fresh'})
        client.json.assert_called_once_with(invoker.SERVICE_POLICY,'POST',{
            'policy':{**original,'etag':'fresh'},'updateMask':'bindings,etag'})

    def test_unexpected_public_grants_or_missing_etag_are_refused(self):
        for binding in [{'role':'roles/run.invoker','members':['allUsers'],'condition':{'expression':'true'}},
                        {'role':'roles/run.admin','members':['allUsers']},
                        {'role':'roles/run.invoker','members':['allUsers','allAuthenticatedUsers']}]:
            with self.assertRaises(invoker.studio.Stop):
                invoker.paused_policy({'bindings':[binding]})
        client=Mock()
        with self.assertRaises(invoker.studio.Stop):
            invoker.write_policy(client,{}, {})
        client.json.assert_not_called()

    def test_preserves_known_direct_endpoints_and_rejects_unexpected_urls(self):
        valid='https://studioapi-543561154900.asia-northeast1.run.app'
        urls=invoker.endpoints(({'url':invoker.FUNCTION_URL},{'uri':invoker.studio.HOST,'urls':[valid]}))
        self.assertIn(valid,urls)
        self.assertIn(invoker.FUNCTION_URL,urls)
        with self.assertRaises(invoker.studio.Stop):
            invoker.endpoints(({'url':'https://example.com'},{'uri':invoker.studio.HOST}))


if __name__=='__main__':
    unittest.main()
