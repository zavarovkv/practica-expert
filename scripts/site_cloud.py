"""Verify the Yandex origin. Only an explicit manual dispatch may change DNS."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import urlencode

from publish_site import BUCKET, exchange, oidc, send

WWW = "www." + BUCKET
DNS = "https://dns.api.cloud.yandex.net/dns/v1/zones/"
CERT = "https://certificate-manager.api.cloud.yandex.net/certificate-manager/v1/certificates/"


def resource(name):
    value = os.environ[name]
    if not re.fullmatch(r"[a-z0-9-]{10,64}", value):
        raise ValueError(f"Check {name}")
    return value


def fqdn(name):
    return name.rstrip(".").lower() + "."


def record(host, typ, val):
    return dict(name=fqdn(host), type=typ, ttl="300", data=[fqdn(val)])


def plan(rows):
    live = [r for r in rows if (fqdn(r["name"]) == fqdn(BUCKET) and
            r["type"] in ("A", "AAAA", "ANAME", "CNAME", "ALIAS")) or fqdn(r["name"]) == fqdn(WWW)]
    new = [record(BUCKET, "ANAME", BUCKET + ".website.yandexcloud.net"),
           record(WWW, "CNAME", WWW + ".website.yandexcloud.net")]

    def keys(rr):
        return {(fqdn(r["name"]), r["type"], tuple(sorted(fqdn(s) for s in r["data"]))) for r in rr}

    if keys(live) == keys(new):
        return [], []
    old = [dict(name=BUCKET, type="A", data=[f"185.199.{i}.153" for i in range(108, 112)]),
           record(WWW, "CNAME", "zavarovkv.github.io")]
    if keys(live) != keys(old):
        raise ValueError("Unexpected DNS configuration. Nothing will be replaced.")
    return live, new


def records(zone, token):
    rows = []
    query = {}
    while True:
        result = json.loads(send(zone + ":listRecordSets?" + urlencode(query), token=token))
        rows.extend(result.get("recordSets", []))
        if not result.get("nextPageToken"):
            return rows
        query["pageToken"] = result["nextPageToken"]


def fetch(host, path="/", scheme="https"):
    port = 443 if scheme == "https" else 80
    result = subprocess.run([
        "curl", "-q", "-4", "-sS", "--max-time", "12",
        "--connect-to", f"{host}:{port}:{host}.website.yandexcloud.net:{port}",
        "-w", "\n%{http_code} %{redirect_url}", scheme + "://" + host + path
    ], capture_output=True, check=True)
    data, _, summary = result.stdout.rpartition(b"\n")
    code, _, dest = summary.decode().partition(" ")
    print(f"Yandex {scheme} {host}{path} HTTP {code}", flush=True)
    return code, dest.rstrip("/"), data


def verify(root):
    code, _, page = fetch(BUCKET)
    if code != "200" or page != (root / "index.html").read_bytes():
        raise ValueError("Origin does not serve this exact build")
    for host, scheme in [(WWW, "https"), (BUCKET, "http")]:
        code, dest, _ = fetch(host, scheme=scheme)
        if code not in ("301", "302", "307", "308") or dest != "https://" + BUCKET:
            raise ValueError(f"Wrong redirect on {host}")
    for path in root.iterdir():
        if path.suffix in (".css", ".js", ".svg"):
            code, _, data = fetch(BUCKET, "/" + path.name)
            if code != "200" or data != path.read_bytes():
                raise ValueError(f"Unexpected origin object {path.name}")


def main(root):
    token = exchange(oidc(), resource("SERVICE_ACCOUNT"))
    zone = DNS + resource("ZONE_ID")
    if fqdn(json.loads(send(zone, token=token))["zone"]) != fqdn(BUCKET):
        raise ValueError("Unexpected DNS zone")
    old, new = plan(records(zone, token))
    print("Cloud DNS confirmed:", "Pages" if old else "Object Storage")
    cert = json.loads(send(CERT + resource("CERT_ID"), token=token))
    print("Certificate Manager:", cert["status"], cert.get("notAfter", ""))
    if set(cert["domains"]) != {BUCKET, WWW} or cert["status"] not in ("ISSUED", "RENEWING"):
        raise ValueError("Expected an issued certificate for both hosts")
    for attempt in range(12):
        try:
            verify(root)
            break
        except (ValueError, subprocess.CalledProcessError) as err:
            if attempt == 11:
                raise
            print("Waiting for the origin:", err, flush=True)
            time.sleep(15)
    if old and os.environ.get("SWITCH_DNS") == "true" and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch":
        # Atomic compare-and-swap. No other records are submitted.
        payload = json.dumps({"deletions": old, "additions": new}).encode()
        operation = json.loads(send(zone + ":updateRecordSets", method="POST", token=token,
                                    data=payload, headers={"Content-Type": "application/json"}))
        if operation.get("error"):
            raise RuntimeError("DNS update was rejected")
        for _ in range(20):
            time.sleep(3)
            if plan(records(zone, token)) == ([], []):
                print("Verified DNS switch to Yandex Object Storage")
                return
        raise RuntimeError("DNS change not confirmed")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
