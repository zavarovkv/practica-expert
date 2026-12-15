"""Short-lived publishing credentials and read-only checks for practica.expert."""
import base64
import json
import os
import re
import time
from urllib import error, parse, request
from xml.etree import ElementTree

HOST = "practica.expert"
WWW = "www." + HOST
AUDIENCE = f"https://{HOST}/github-actions"
STORAGE = f"https://storage.yandexcloud.net/{HOST}/"
DNS = "https://dns.api.cloud.yandex.net/dns/v1/zones/"
CERT = "https://certificate-manager.api.cloud.yandex.net/certificate-manager/v1/certificates/"


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def storage_error(response):
    # Return diagnostic identifiers, never request headers, tokens or server messages.
    try:
        root = ElementTree.fromstring(response.read(8192))
    except ElementTree.ParseError:
        return ""
    return " ".join(re.sub(r"[^a-zA-Z0-9_-]", "", root.findtext(key, ""))[:40]
                    for key in ("Code", "RequestId"))


def send(url, *, token=None, data=None, method=None, headers=None):
    if parse.urlsplit(url).scheme != "https":
        raise ValueError("HTTPS required")
    req = request.Request(url, data, headers or {}, method=method)
    if token:
        req.add_header("Authorization", "Bearer " + token)
    for n in range(4):
        try:
            with request.build_opener(NoRedirect).open(req, timeout=30) as reply:
                return reply.read()
        except error.HTTPError as ex:
            if ex.code not in (429, 500, 502, 503, 504) or n == 3:
                reason = storage_error(ex) if url.startswith(STORAGE) else ""
                raise RuntimeError(f"{req.get_method()} {req.host} returned HTTP {ex.code} {reason}") from None
        except (error.URLError, TimeoutError):
            if n == 3:
                raise RuntimeError(f"{req.host} unreachable") from None
        time.sleep(2**n)


def oidc():
    url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
    jwt = json.loads(send(url + "&" + parse.urlencode({"audience": AUDIENCE}),
                          token=os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]))["value"]
    claims = json.loads(base64.urlsafe_b64decode(jwt.split(".")[1] + "==="))
    expected = {"repository": "zavarovkv/practica-expert", "ref": "refs/heads/main",
                "iss": "https://token.actions.githubusercontent.com", "aud": AUDIENCE}
    if any(claims.get(k) != v for k, v in expected.items()):
        raise RuntimeError("Unexpected deployment identity")
    return jwt


def exchange(jwt, account):
    body = parse.urlencode({
        "grant_type": "urn:ietf:params:oauth:grant-type:token-exchange",
        "requested_token_type": "urn:ietf:params:oauth:token-type:access_token",
        "audience": account, "subject_token": jwt,
        "subject_token_type": "urn:ietf:params:oauth:token-type:id_token"
    }).encode()
    return json.loads(send("https://auth.yandex.cloud/oauth/token", data=body))["access_token"]


def resource(name):
    value = os.environ.get(name, "")
    if not re.fullmatch(r"[a-z0-9-]{10,64}", value):
        raise ValueError(f"Check {name}")
    return value


def records(zone, token):
    seen = set()
    query = {}
    while True:
        response = json.loads(send(zone + ":listRecordSets?" + parse.urlencode(query), token=token))
        yield from response.get("recordSets", [])
        cursor = response.get("nextPageToken")
        if not cursor:
            return
        if cursor in seen:
            raise RuntimeError("Repeated Cloud DNS page token")
        seen.add(cursor)
        query["pageToken"] = cursor


def check_dns(rows):
    expected = {
        (HOST, "ANAME"): [HOST + ".website.yandexcloud.net"],
        (WWW, "CNAME"): [WWW + ".website.yandexcloud.net"],
    }
    found = {}
    for row in rows:
        name, kind = row["name"].lower().rstrip("."), row["type"]
        if name in (HOST, WWW) and kind in ("A", "AAAA", "ANAME", "CNAME", "ALIAS"):
            if (name, kind) in found:
                raise ValueError("Duplicate DNS record set")
            found[name, kind] = [s.lower().rstrip(".") for s in row["data"]]
    if found != expected:
        raise ValueError("DNS does not point to the expected website buckets")


def preflight():
    account, zone, cert = (resource(key) for key in ("SERVICE_ACCOUNT", "ZONE_ID", "CERT_ID"))
    token = exchange(oidc(), account)
    info = json.loads(send(DNS + zone, token=token))
    if info["zone"].lower().rstrip(".") != HOST or "publicVisibility" not in info:
        raise ValueError("Unexpected DNS zone")
    check_dns(records(DNS + zone, token))
    certificate = json.loads(send(CERT + cert, token=token))
    if set(certificate["domains"]) != {HOST, WWW} or certificate["status"] not in ("ISSUED", "RENEWING"):
        raise ValueError("Expected an issued certificate for both hosts")
    print("Cloud DNS confirmed. Certificate Manager:", certificate["status"], certificate.get("notAfter", ""))
    return token
