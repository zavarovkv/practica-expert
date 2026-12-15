"""Check DNS and certificate guards without live credentials."""
import json
import os
import unittest
from unittest.mock import patch

import site_cloud as cloud


def record(name, kind, value):
    return {"name": name + ".", "type": kind, "data": [value]}


APEX = record(cloud.HOST, "ANAME", "practica.expert.website.yandexcloud.net.")
WWW = record(cloud.WWW, "CNAME", "www.practica.expert.website.yandexcloud.net.")
ZONE = {"zone": "practica.expert.", "publicVisibility": {}}
CERT = {"domains": [cloud.WWW, cloud.HOST], "status": "ISSUED"}


class PreflightTests(unittest.TestCase):
    def test_dns_ignores_mail_but_rejects_conflicting_addresses(self):
        cloud.check_dns([APEX, WWW, record(cloud.HOST, "MX", "10 mail.example.org.")])
        for rows in ([APEX], [WWW, APEX, APEX], [APEX, WWW, record(cloud.HOST, "A", "192.0.2.1")],
                     [APEX, record(cloud.WWW, "CNAME", "example.org.")]):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                cloud.check_dns(rows)

    def test_repeated_page_token_stops(self):
        with patch.object(cloud, "send", return_value='{"nextPageToken":"same"}'):
            with self.assertRaisesRegex(RuntimeError, "Repeated"):
                list(cloud.records("zone", "test"))

    def preflight(self, zone=ZONE, cert=CERT):
        responses = [zone, {"recordSets": [APEX], "nextPageToken": "more"}, {"recordSets": [WWW]}, cert]
        with patch.dict(os.environ, SERVICE_ACCOUNT="test-account", ZONE_ID="test-zone-id", CERT_ID="test-cert-id"), \
                patch.object(cloud, "oidc", return_value="jwt"), \
                patch.object(cloud, "exchange", return_value="test"), \
                patch.object(cloud, "send", side_effect=map(json.dumps, responses)) as send:
            self.assertEqual(cloud.preflight(), "test")
            self.assertEqual(send.call_count, 4)
            self.assertIn("pageToken=more", send.call_args_list[2].args[0])
            for call in send.call_args_list:
                self.assertEqual(call.kwargs, {"token": "test"})

    def test_read_only_paginated_preflight(self):
        self.preflight()

    def test_missing_configuration_stops_before_auth(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(cloud, "oidc") as oidc:
            with self.assertRaisesRegex(ValueError, "SERVICE_ACCOUNT"):
                cloud.preflight()
            oidc.assert_not_called()

    def test_wrong_zone_or_certificate_rejected(self):
        for config in ({"zone": {"zone": "practica.expert."}},
                       {"zone": {**ZONE, "zone": "other.example."}},
                       {"cert": {**CERT, "status": "REVOKED"}},
                       {"cert": {**CERT, "domains": [cloud.HOST]}}):
            with self.subTest(config=config), self.assertRaises(ValueError):
                self.preflight(**config)
