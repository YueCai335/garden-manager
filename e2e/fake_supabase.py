"""A stand-in for Supabase Auth in the end-to-end run (ADR-0091). Never deployed.

It serves the few endpoints the app and the API use: the provider page, the PKCE
code exchange, refresh, sign-out, the public keys, and account deletion. The key
pair is made at startup, so its tokens are worthless anywhere else.
"""

import base64
import hashlib
import html
import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlencode, urlsplit
from uuid import NAMESPACE_URL, uuid4, uuid5

import jwt
from cryptography.hazmat.primitives.asymmetric import ec

PORT = 8200
ISSUER = f"http://127.0.0.1:{PORT}/auth/v1"
SECRET_KEY = "e2e-secret"
KEY = ec.generate_private_key(ec.SECP256R1())
PUBLIC_KEY = {**json.loads(jwt.algorithms.ECAlgorithm.to_jwk(KEY.public_key())), "kid": "e2e", "alg": "ES256", "use": "sig"}
codes: dict[str, tuple[str, str]] = {}
refresh_tokens: dict[str, str] = {}
deleted: set[str] = set()


def session(email: str) -> dict:
    account_id = str(uuid5(NAMESPACE_URL, email))
    expires_at = int(time.time()) + 3600
    refresh_token = uuid4().hex
    refresh_tokens[refresh_token] = email
    claims = {"sub": account_id, "aud": "authenticated", "role": "authenticated", "iss": ISSUER, "exp": expires_at, "email": email}
    return {
        "access_token": jwt.encode(claims, KEY, algorithm="ES256", headers={"kid": "e2e"}),
        "token_type": "bearer", "expires_in": 3600, "expires_at": expires_at, "refresh_token": refresh_token,
        "user": {"id": account_id, "aud": "authenticated", "email": email, "app_metadata": {}, "user_metadata": {}, "created_at": "2026-12-24T00:00:00Z"},
    }


class Handler(BaseHTTPRequestHandler):
    def reply(self, status: int, body: object = None, content_type: str = "application/json") -> None:
        data = b"" if body is None else body.encode() if isinstance(body, str) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", self.headers.get("Access-Control-Request-Headers", "*"))
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self) -> None:
        self.reply(204)

    def do_GET(self) -> None:
        url = urlsplit(self.path)
        query = {name: values[0] for name, values in parse_qs(url.query).items()}
        if url.path == "/health":
            self.reply(200, {"status": "ok"})
        elif url.path == "/auth/v1/.well-known/jwks.json":
            self.reply(200, {"keys": [PUBLIC_KEY]})
        elif url.path == "/auth/v1/authorize" and query.get("provider") == "google" and query.get("code_challenge"):
            links = []
            for email in ("ana@example.com", "ben@example.com", "cleo@example.com", "dan@example.com"):
                code = uuid4().hex
                codes[code] = (email, query["code_challenge"])
                links.append((f"{query['redirect_to']}?{urlencode({'code': code})}", email))
            links.append((f"{query['redirect_to']}?{urlencode({'error': 'access_denied'})}", "Cancel"))
            links.append((f"{query['redirect_to']}?{urlencode({'code': 'unknown'})}", "Broken sign-in"))
            page = "".join(f'<p><a href="{html.escape(href)}">{html.escape(label)}</a></p>' for href, label in links)
            self.reply(200, f"<h1>Test sign-in</h1>{page}", "text/html")
        else:
            self.reply(404, {"message": "not found"})

    def do_POST(self) -> None:
        url = urlsplit(self.path)
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        grant = parse_qs(url.query).get("grant_type", [""])[0]
        if url.path == "/auth/v1/logout":
            self.reply(204)
        elif url.path == "/auth/v1/token" and grant == "pkce":
            email, challenge = codes.pop(body.get("auth_code"), (None, None))
            verifier = hashlib.sha256(body.get("code_verifier", "").encode()).digest()
            if email is None or base64.urlsafe_b64encode(verifier).rstrip(b"=").decode() != challenge:
                self.reply(400, {"error_code": "bad_code_verifier", "msg": "invalid code"})
            else:
                self.reply(200, session(email))
        elif url.path == "/auth/v1/token" and body.get("refresh_token") in refresh_tokens:
            self.reply(200, session(refresh_tokens.pop(body["refresh_token"])))
        else:
            self.reply(400, {"error_code": "refresh_token_not_found", "msg": "invalid request"})

    def do_DELETE(self) -> None:
        account_id = urlsplit(self.path).path.removeprefix("/auth/v1/admin/users/")
        if self.headers.get("apikey") != SECRET_KEY:
            self.reply(401, {"message": "secret key required"})
        elif account_id in deleted:
            self.reply(404, {"message": "user not found"})
        else:
            deleted.add(account_id)
            self.reply(200, {})

    def log_message(self, *_: object) -> None:
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
