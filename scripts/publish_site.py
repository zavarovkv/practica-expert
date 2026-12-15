"""Validate the Hugo output offline, then upload verified assets before HTML."""
import argparse
import base64
import hashlib
from html.parser import HTMLParser
import mimetypes
from pathlib import Path
import re
from urllib.parse import quote

from site_cloud import STORAGE, preflight, send

FINGERPRINT = re.compile(r"\.([a-f0-9]{64})\.[^.]+$")
REQUIRED = {"index.html", "404.html", "mark.svg", "robots.txt", "sitemap.xml"}
IMMUTABLE = "public, max-age=31536000, immutable"


class AssetLinks(HTMLParser):
    """Match the browser's script and stylesheet checksums against the actual files."""

    def __init__(self, checksums):
        super().__init__()
        self.checksums = checksums
        self.types = set()

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "link" and values.get("rel") == "stylesheet":
            url = values["href"]
        elif tag == "script" and "src" in values:
            url = values["src"]
        else:
            return
        if not url.startswith("/") or url[1:] not in self.checksums:
            raise ValueError(f"Missing fingerprinted asset {url}")
        if values.get("integrity") != self.checksums[url[1:]]:
            raise ValueError(f"Incorrect integrity attribute for {url}")
        self.types.add(tag)


def files(root):
    paths = {}
    checksums = {}
    for path in root.rglob("*"):
        if path.is_symlink() or path.name.startswith("."):
            raise ValueError(f"Unexpected release path {path.name}")
        if not path.is_file():
            continue
        key = path.relative_to(root).as_posix()
        if path.stat().st_size == 0:
            raise ValueError(f"Empty file {key}")
        match = FINGERPRINT.search(path.name)
        if match:
            digest = hashlib.sha256(path.read_bytes())
            if digest.hexdigest() != match[1]:
                raise ValueError(f"Incorrect fingerprint for {key}")
            checksums[key] = "sha256-" + base64.b64encode(digest.digest()).decode()
        paths[key] = path

    if not REQUIRED <= paths.keys():
        raise ValueError(f"Incomplete release, missing {sorted(REQUIRED - paths.keys())}")
    for key, path in paths.items():
        if path.suffix == ".html":
            links = AssetLinks(checksums)
            links.feed(path.read_text(encoding="utf-8"))
            links.close()
            if key == "index.html" and links.types != {"link", "script"}:
                raise ValueError("Missing home styles or scripts")
    return sorted(paths.items(), key=lambda item: (item[0] == "index.html", item[0].endswith(".html"), item[0]))


def upload(entries, token):
    for key, path in entries:
        payload = path.read_bytes()
        content_type = mimetypes.guess_type(key)[0] or "application/octet-stream"
        cache = IMMUTABLE if FINGERPRINT.search(path.name) else "no-cache"
        obj = STORAGE + quote(key)
        send(obj, token=token, data=payload, method="PUT", headers={
            "Content-Type": content_type, "Cache-Control": cache,
            "Content-MD5": base64.b64encode(hashlib.md5(payload).digest()).decode()
        })
        if send(obj, token=token) != payload:
            raise RuntimeError(f"Object verification failed for {key}")
        print("Verified", key, hashlib.sha256(payload).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--publish", action="store_true", help="Write to the production bucket from main")
    args = parser.parse_args()
    release = files(args.directory)
    print(f"Validated {len(release)} files")
    if args.publish:
        upload(release, preflight())
