"""Upload the tested Hugo artifact to one bucket, using GitHub OIDC and Yandex IAM."""
import base64
import hashlib
import json
import mimetypes
import os
from pathlib import Path
import re
import sys
import time
from urllib import error, parse, request
from xml.etree import ElementTree

BUCKET = "practica.expert"
AUDIENCE = "https://practica.expert/github-actions"
STORAGE = "https://storage.yandexcloud.net/" + BUCKET + "/"


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def storage_error(response):
    # Include the S3 error code and request ID, never credentials or raw response bodies.
    try:
        root = ElementTree.fromstring(response.read(8192))
    except ElementTree.ParseError:
        return ""
    fields = [root.findtext(key, "") for key in ("Code", "Message", "RequestId")]
    return " ".join(re.sub(r"[A-Za-z0-9._~-]{50,}", "[redacted]", s)[:175] for s in fields)


def send(url, *, token=None, data=None, method=None, headers=None):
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
    if (claims["repository"] != "zavarovkv/practica-expert" or
            claims["ref"] != "refs/heads/main" or claims["aud"] != AUDIENCE):
        raise RuntimeError("Unexpected deployment identity")
    print("Deployment subject:", claims["sub"])
    return jwt


def exchange(jwt, account):
    body = parse.urlencode({
        "grant_type": "urn:ietf:params:oauth:grant-type:token-exchange",
        "requested_token_type": "urn:ietf:params:oauth:token-type:access_token",
        "audience": account, "subject_token": jwt,
        "subject_token_type": "urn:ietf:params:oauth:token-type:id_token"
    }).encode()
    return json.loads(send("https://auth.yandex.cloud/oauth/token", data=body))["access_token"]


def files(root):
    paths = {}
    for path in root.rglob("*"):
        if path.is_symlink():
            raise ValueError("Unexpected link in the release")
        key = path.relative_to(root).as_posix()
        if path.is_file() and key not in {"CNAME", ".nojekyll"}:
            if any(part.startswith(".") for part in Path(key).parts):
                raise ValueError("Unexpected hidden file in the release")
            paths[key] = path
    if not {"index.html", "404.html", "mark.svg"} <= paths.keys():
        raise ValueError("Incomplete site")
    return sorted(paths.items(), key=lambda item: (item[0] == "index.html", item[0].endswith(".html"), item[0]))


def upload(entries, token):
    for key, path in entries:
        payload = path.read_bytes()
        content_type = mimetypes.guess_type(key)[0] or "application/octet-stream"
        cache = "public, max-age=31536000, immutable" if re.search(r"\.[a-f0-9]{64}\.", key) else "no-cache"
        obj = STORAGE + parse.quote(key)
        send(obj, token=token, data=payload, method="PUT", headers={
            "Content-Type": content_type, "Cache-Control": cache,
            "Content-MD5": base64.b64encode(hashlib.md5(payload).digest()).decode()
        })
        if send(obj, token=token) != payload:
            raise RuntimeError(f"Object verification failed for {key}")
        print("Verified", key, hashlib.sha256(payload).hexdigest())


if __name__ == "__main__":
    release = files(Path(sys.argv[1]))
    identity = oidc()
    sa = os.environ.get("SERVICE_ACCOUNT")
    if sa:
        upload(release, exchange(identity, sa))
    elif os.environ.get("ACTIVE") == "true":
        sys.exit("Missing PRACTICA_DEPLOY_SA")
    else:
        print("::notice::Preflight only. No bucket writes until PRACTICA_DEPLOY_SA is configured.")
