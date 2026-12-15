import unittest
from unittest.mock import Mock, patch

import yandex_dns as dns


RECORDS = [
    {"name": dns.DOMAIN, "type": "NS", "data": ["ns1.yandexcloud.net.", "ns2.yandexcloud.net."]},
    {"name": dns.DOMAIN, "type": "A", "data": [f"185.199.{i}.153" for i in range(108, 112)]},
    {"name": dns.WWW, "type": "CNAME", "data": ["zavarovkv.github.io."]},
]


class ZoneTests(unittest.TestCase):
    def test_existing_zone_needs_no_writes(self):
        for result in ({"record_sets": RECORDS}, {"recordSets": RECORDS}, RECORDS):
            zone = {"zone": dns.DOMAIN, "public_visibility": {}, "id": "test"}
            with self.subTest(result=result), patch.object(dns, "yc", side_effect=[[zone], result]), \
                    patch.object(dns.subprocess, "check_output", return_value="folder"), \
                    patch.object(dns.subprocess, "run") as write, patch("builtins.input") as prompt:
                with patch("builtins.print"):
                    dns.main()
                write.assert_not_called()
                prompt.assert_not_called()

    def test_all_pages_are_checked(self):
        zone = Mock(side_effect=[
            {"record_sets": RECORDS[:2], "next_page_token": "2"},
            {"record_sets": RECORDS[2:]},
        ])
        self.assertEqual(dns.missing(dns.list_records(zone, "test")), [])
        zone.assert_called_with("list-records", "--id", "test", "--page-token", "2")

    def test_conflicts_and_unexpected_shapes_stop_before_writing(self):
        conflict = {"name": dns.WWW, "type": "A", "data": ["192.0.2.1"]}
        for page in ({"records": []}, {"record_sets": ["invalid"]}, {"record_sets": [conflict]}):
            with self.subTest(page=page), self.assertRaises(SystemExit):
                dns.missing(dns.list_records(Mock(return_value=page), "test"))
