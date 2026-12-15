import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch

import site_cloud as cloud


class CutoverTests(unittest.TestCase):
    def setUp(self):
        self.old = [
            {"name": "practica.expert.", "type": "A", "ttl": "300",
             "data": [f"185.199.{n}.153" for n in range(108, 112)]},
            cloud.record("www.practica.expert", "CNAME", "zavarovkv.github.io")
        ]
        self.mail = {"name": "practica.expert.", "type": "MX", "data": ["10 example.org."]}

    def test_only_pages_records_are_replaced(self):
        delete, add = cloud.plan(self.old + [self.mail])
        self.assertEqual(self.old, delete)
        self.assertEqual(cloud.plan(add + [self.mail]), ([], []))
        with self.assertRaises(ValueError):
            cloud.plan(self.old + [{"name": "practica.expert.", "type": "AAAA", "data": ["::1"]}])

    def test_guarded_update(self):
        zone = json.dumps({"zone": "practica.expert."})
        cert = json.dumps({"domains": ["practica.expert", "www.practica.expert"], "status": "ISSUED"})
        for event, switch, count in [("push", "true", 2), ("workflow_dispatch", "false", 2),
                                     ("workflow_dispatch", "true", 3)]:
            with patch.dict(os.environ, GITHUB_EVENT_NAME=event, SWITCH_DNS=switch), \
                    patch.object(cloud, "exchange"), patch.object(cloud, "oidc"), \
                    patch.object(cloud, "resource", return_value="test"), patch.object(cloud, "verify") as verify, \
                    patch.object(cloud.time, "sleep"), \
                    patch.object(cloud, "records", side_effect=[self.old, cloud.plan(self.old)[1]]), \
                    patch.object(cloud, "send", side_effect=[zone, cert, "{}"]) as send:
                cloud.main(Path("public"))
                verify.assert_called_once()
                self.assertEqual(send.call_count, count)
                if count == 3:
                    self.assertEqual(json.loads(send.call_args.kwargs["data"])["deletions"], self.old)
