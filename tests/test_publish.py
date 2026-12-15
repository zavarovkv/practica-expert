"""Exercise release integrity and upload ordering without network access."""
import base64
import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import publish_site as site


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        (self.root / "mark.svg").write_bytes(b"<svg/>")
        (self.root / "404.html").write_bytes(b"404")
        (self.root / "robots.txt").write_text("User-agent: *\nAllow: /\n")
        (self.root / "sitemap.xml").write_text("<urlset/>")
        self.css, css_hash = self.asset("css")
        self.js, js_hash = self.asset("js")
        self.home = self.root / "index.html"
        self.home.write_text(
            f'<link rel="stylesheet" href="/{self.css.name}" integrity="{css_hash}">'
            f'<script src="/{self.js.name}" integrity="{js_hash}"></script>'
        )

    def asset(self, suffix):
        payload = suffix.encode()
        sha = hashlib.sha256(payload)
        path = self.root / f"home.min.{sha.hexdigest()}.{suffix}"
        path.write_bytes(payload)
        return path, "sha256-" + base64.b64encode(sha.digest()).decode()

    def test_missing_and_modified_assets_are_rejected(self):
        self.js.write_bytes(b"altered")
        with self.assertRaisesRegex(ValueError, "fingerprint"):
            site.files(self.root)
        self.js.unlink()
        with self.assertRaisesRegex(ValueError, "Missing fingerprinted asset"):
            site.files(self.root)

    def test_incomplete_or_unexpected_output_is_rejected(self):
        hidden = self.root / ".env"
        hidden.write_bytes(b"hidden")
        with self.assertRaisesRegex(ValueError, "Unexpected"):
            site.files(self.root)
        hidden.unlink()
        link = self.root / "link"
        link.symlink_to(self.home)
        with self.assertRaisesRegex(ValueError, "Unexpected"):
            site.files(self.root)
        link.unlink()
        (self.root / "404.html").unlink()
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            site.files(self.root)

    def test_wrong_integrity_is_rejected(self):
        self.home.write_text(self.home.read_text().replace("sha256-", "sha512-"))
        with self.assertRaisesRegex(ValueError, "integrity"):
            site.files(self.root)

    def test_missing_crawler_files_block_publication(self):
        for name in ("robots.txt", "sitemap.xml"):
            path = self.root / name
            contents = path.read_bytes()
            path.unlink()
            with self.assertRaisesRegex(ValueError, name):
                site.files(self.root)
            path.write_bytes(contents)

    def test_home_last_after_verified_assets(self):
        stored = {}

        def storage(url, *, token, data=None, method=None, headers=None):
            self.assertEqual(token, "test")
            name = url.removeprefix(site.STORAGE)
            if method == "PUT":
                stored[name] = (data, headers)
            else:
                return stored[name][0]

        with patch.object(site, "send", side_effect=storage), patch("builtins.print"):
            site.upload(site.files(self.root), "test")
        self.assertEqual(list(stored)[-2:], ["404.html", "index.html"])
        self.assertEqual(stored[self.css.name][1]["Cache-Control"], site.IMMUTABLE)
        self.assertEqual(stored["index.html"][1]["Cache-Control"], "no-cache")
        self.assertEqual(stored["mark.svg"][1]["Content-Type"], "image/svg+xml")

    def test_bad_readback_stops_before_publishing_html(self):
        with patch.object(site, "send", return_value=b"damaged") as send:
            with self.assertRaisesRegex(RuntimeError, "verification"):
                site.upload(site.files(self.root), "test")
        self.assertEqual(send.call_count, 2)
        self.assertFalse(any(c.args[0].endswith(".html") for c in send.call_args_list))
