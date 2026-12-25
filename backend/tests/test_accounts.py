"""Optional sign-in and workspace ownership (ADR-0091)."""

import json
import threading
import time
from uuid import uuid4

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy import func, select

from app import auth, database
from app.main import app
from app.models import CareEvent, Garden, Workspace
from tests.conftest import requires_postgres
from tests.test_api import workspace_payload

PROJECT = "https://project.supabase.test"
ISSUER = f"{PROJECT}/auth/v1"
ANA, BEN = str(uuid4()), str(uuid4())
KEY = ec.generate_private_key(ec.SECP256R1())
OTHER_KEY = ec.generate_private_key(ec.SECP256R1())
WORKSPACE = "/workspaces/local-workspace-1"


def key_set(**keys) -> dict:
    return {"keys": [
        {**json.loads(jwt.algorithms.ECAlgorithm.to_jwk(key.public_key())), "kid": name, "alg": "ES256", "use": "sig"}
        for name, key in keys.items()
    ]}


class FakeSupabase:
    def __init__(self) -> None:
        self.keys = key_set(main=KEY)
        self.key_requests = 0
        self.keys_fail = False
        self.delete_status = 200
        self.deleted: list[tuple[str, dict]] = []

    def get(self, url, **_):
        assert url == f"{ISSUER}/.well-known/jwks.json"
        self.key_requests += 1
        if self.keys_fail:
            raise httpx.ConnectError("offline")
        return httpx.Response(200, json=self.keys, request=httpx.Request("GET", url))

    def delete(self, url, headers, **_):
        self.deleted.append((url, headers))
        return httpx.Response(self.delete_status, request=httpx.Request("DELETE", url))


@pytest.fixture(autouse=True)
def supabase(monkeypatch):
    fake = FakeSupabase()
    monkeypatch.setenv("SUPABASE_URL", PROJECT + "/")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "test-secret")
    monkeypatch.delenv("PORTFOLIO_DEMO_MODE", raising=False)
    monkeypatch.setattr(auth, "signing_keys", auth.SigningKeys())
    monkeypatch.setattr(auth.httpx, "get", fake.get)
    monkeypatch.setattr(auth.httpx, "delete", fake.delete)
    return fake


def token(account=ANA, *, key=KEY, kid="main", algorithm="ES256", **changes) -> str:
    claims = {"sub": account, "aud": "authenticated", "iss": ISSUER, "exp": int(time.time()) + 3600, **changes}
    return jwt.encode({k: v for k, v in claims.items() if v is not None}, key, algorithm=algorithm, headers={"kid": kid})


def signed_in(account=ANA) -> dict:
    return {"Authorization": f"Bearer {token(account)}"}


def import_trial(client, workspace_id="local-workspace-1", headers=None):
    payload = {**workspace_payload(), "workspaceId": workspace_id}
    return client.put(f"/workspaces/{workspace_id}/import", json=payload, headers=headers)


def owner_of(workspace_id="local-workspace-1"):
    with database.SessionLocal() as session:
        return session.scalar(select(Workspace.owner_id).where(Workspace.id == workspace_id))


def test_a_trial_workspace_works_without_an_account_and_with_any_account(client):
    assert import_trial(client).status_code == 201
    assert owner_of() is None
    for headers in (None, signed_in(ANA), signed_in(BEN)):
        assert client.get(WORKSPACE, headers=headers).status_code == 200


def test_claiming_gives_the_workspace_to_one_account_only(client):
    import_trial(client)

    claimed = client.post(f"{WORKSPACE}/claim", headers=signed_in(ANA))
    repeated = client.post(f"{WORKSPACE}/claim", headers=signed_in(ANA))

    assert claimed.status_code == repeated.status_code == 200
    assert claimed.json() == repeated.json() == client.get("/me/workspace", headers=signed_in(ANA)).json()
    assert client.post(f"{WORKSPACE}/claim", headers=signed_in(BEN)).status_code == 404
    assert client.get("/me/workspace", headers=signed_in(BEN)).status_code == 404
    assert owner_of() == ANA


def test_an_owned_workspace_looks_missing_to_everyone_else(client):
    import_trial(client, headers=signed_in(ANA))
    save = {**workspace_payload(), "revision": 0}
    save["gardens"][0]["name"] = "Changed"
    missing = client.get("/workspaces/unknown")

    for headers in (None, signed_in(BEN)):
        assert client.put(WORKSPACE, json=save, headers=headers).status_code == 404
        read = client.get(WORKSPACE, headers=headers)
        assert (read.status_code, read.json()) == (missing.status_code, missing.json())
        # The same import payload once returned the stored copy to anyone who held it.
        assert import_trial(client, headers=headers).status_code == 404

    saved = client.put(WORKSPACE, json=save, headers=signed_in(ANA))
    assert saved.status_code == 200
    assert saved.json()["gardens"][0]["name"] == "Changed"


def test_every_workspace_route_refuses_a_stranger(client):
    """A new route with a workspace ID fails here until it checks the owner."""
    import_trial(client, headers=signed_in(ANA))
    today = time.strftime("%Y-%m-%d", time.gmtime())
    bodies = {
        "/workspaces/{workspace_id}/import": workspace_payload(),
        "/workspaces/{workspace_id}": {**workspace_payload(), "revision": 0},
        "/workspaces/{workspace_id}/ai/care-note-drafts": {"note": "Watered.", "today": today},
        "/workspaces/{workspace_id}/gardens/{garden_id}/ai/care-note-draft": {"note": "Watered.", "today": today},
        "/workspaces/{workspace_id}/gardens/{garden_id}/rotation-guidance": {"growingAreaId": "bed-1", "cropFamily": "legume", "plantingDate": today},
        "/workspaces/{workspace_id}/gardens/{garden_id}/ai/plant-health-assessment": {"symptoms": "Yellow leaves", "severity": "low", "photoCount": 0},
        "/workspaces/{workspace_id}/plant-knowledge/answer": {"question": "When should I water?"},
        "/workspaces/{workspace_id}/gardens/{garden_id}/ai/season-allocation": {"crops": ["Tomato"], "preference": ""},
    }
    checked = 0
    for route in app.routes:
        if "{workspace_id}" not in getattr(route, "path", ""):
            continue
        url = route.path.format(workspace_id="local-workspace-1", garden_id="garden-1")
        for method in route.methods:
            body = {"files": {"photo": ("leaf.png", b"image", "image/png")}} if route.path.endswith("/photos") else {"json": bodies.get(route.path)}
            for headers, expected in ((None, {404}), (signed_in(BEN), {404}), ({"Authorization": "Bearer broken"}, {401})):
                if route.path.endswith("/claim") and headers is None:
                    expected = {401, 404}
                response = client.request(method, url, headers=headers, **body)
                assert response.status_code in expected, (method, route.path, headers, response.text)
            checked += 1
    assert checked >= 10


def test_an_account_has_at_most_one_workspace(client):
    import_trial(client, headers=signed_in(ANA))
    import_trial(client, "second")

    assert client.post("/workspaces/second/claim", headers=signed_in(ANA)).status_code == 409
    assert import_trial(client, "third", headers=signed_in(ANA)).status_code == 409
    assert owner_of("second") is None
    assert client.get("/workspaces/third").status_code == 404
    # Repeating the import whose response was lost is not a second workspace.
    assert import_trial(client, headers=signed_in(ANA)).status_code == 201


def test_claiming_an_unknown_workspace_or_without_an_account_fails(client):
    assert client.post("/workspaces/unknown/claim", headers=signed_in()).status_code == 404
    import_trial(client)
    assert client.post(f"{WORKSPACE}/claim").status_code == 401
    assert client.get("/me/workspace").status_code == 401
    assert client.delete("/me").status_code == 401
    assert owner_of() is None


@pytest.mark.parametrize("bad", [
    lambda: token(exp=int(time.time()) - 60),
    lambda: token(key=OTHER_KEY),
    lambda: token(kid="unknown"),
    lambda: token(iss="https://other.supabase.test/auth/v1"),
    lambda: token(aud="anon"),
    lambda: token(exp=None),
    lambda: token(sub=None),
    lambda: token(account="not-a-uuid"),
    lambda: token(key="shared-secret-that-is-long-enough-for-hs256", algorithm="HS256"),
    lambda: token(key=None, algorithm="none"),
    lambda: token()[:-4] + "AAAA",
    lambda: "not-a-token",
    lambda: "",
])
def test_a_bad_token_is_refused_and_never_treated_as_signed_out(client, bad):
    import_trial(client)
    headers = {"Authorization": f"Bearer {bad()}"}

    response = client.get(WORKSPACE, headers=headers)

    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"
    assert client.get("/me/workspace", headers=headers).status_code == 401


def test_without_sign_in_settings_tokens_are_refused_and_trials_still_work(client, monkeypatch):
    monkeypatch.delenv("SUPABASE_URL")
    assert import_trial(client).status_code == 201
    assert client.get(WORKSPACE).status_code == 200
    assert client.get(WORKSPACE, headers=signed_in()).status_code == 401


def test_signing_keys_are_cached_and_invented_key_ids_do_not_cause_repeated_requests(client, supabase):
    import_trial(client)
    for _ in range(3):
        assert client.get(WORKSPACE, headers=signed_in()).status_code == 200
    for name in ("a", "b", "c"):
        assert client.get(WORKSPACE, headers={"Authorization": f"Bearer {token(kid=name)}"}).status_code == 401
    assert supabase.key_requests == 1


def test_a_rotated_key_is_picked_up(client, supabase, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(auth.time, "monotonic", lambda: clock[0])
    import_trial(client)
    assert client.get(WORKSPACE, headers=signed_in()).status_code == 200
    supabase.keys = key_set(next=OTHER_KEY)
    clock[0] += 31
    assert client.get(WORKSPACE, headers={"Authorization": f"Bearer {token(key=OTHER_KEY, kid='next')}"}).status_code == 200
    # The retired key stops working with the same refresh.
    assert client.get(WORKSPACE, headers=signed_in()).status_code == 401


def test_unreachable_signing_keys_report_an_outage_instead_of_a_bad_token(client, supabase):
    supabase.keys_fail = True
    import_trial(client)
    assert client.get(WORKSPACE, headers=signed_in()).status_code == 503
    assert client.get(WORKSPACE).status_code == 200


def test_deleting_an_account_removes_its_gardens_and_its_sign_in(client, supabase):
    import_trial(client, headers=signed_in(ANA))
    import_trial(client, "ben", headers=signed_in(BEN))

    assert client.delete("/me", headers=signed_in(ANA)).status_code == 204

    assert supabase.deleted == [(f"{ISSUER}/admin/users/{ANA}", {"apikey": "test-secret"})]
    with database.SessionLocal() as session:
        assert session.scalars(select(Workspace.id)).all() == ["ben"]
        assert session.scalar(select(func.count()).select_from(Garden)) == 1
        assert session.scalar(select(func.count()).select_from(CareEvent)) == 1
    # A retry after a lost response still succeeds.
    supabase.delete_status = 404
    assert client.delete("/me", headers=signed_in(ANA)).status_code == 204


def test_a_failed_account_deletion_deletes_nothing(client, supabase, monkeypatch):
    import_trial(client, headers=signed_in(ANA))
    supabase.delete_status = 500
    assert client.delete("/me", headers=signed_in(ANA)).status_code == 502
    monkeypatch.delenv("SUPABASE_SECRET_KEY")
    assert client.delete("/me", headers=signed_in(ANA)).status_code == 503
    assert client.get("/me/workspace", headers=signed_in(ANA)).status_code == 200


def test_the_browser_may_send_a_token_and_delete_the_account(client):
    response = client.options("/me", headers={
        "Origin": "http://localhost:3000", "Access-Control-Request-Method": "DELETE", "Access-Control-Request-Headers": "authorization",
    })
    assert response.status_code == 200
    assert "DELETE" in response.headers["access-control-allow-methods"]


def test_the_public_note_demo_does_not_depend_on_sign_in(client, monkeypatch):
    monkeypatch.setenv("PORTFOLIO_DEMO_MODE", "true")
    monkeypatch.delenv("CARE_NOTE_BATCH_PUBLIC_ENABLED", raising=False)
    response = client.post(
        f"{WORKSPACE}/ai/care-note-drafts", headers={"Authorization": "Bearer broken"},
        json={"note": "Watered.", "today": time.strftime("%Y-%m-%d", time.gmtime())},
    )
    assert response.status_code == 503


@requires_postgres
def test_two_accounts_racing_for_one_workspace_only_one_wins(client):
    import_trial(client)
    results: dict[str, int] = {}

    def claim(account):
        results[account] = client.post(f"{WORKSPACE}/claim", headers=signed_in(account)).status_code

    workers = [threading.Thread(target=claim, args=(account,)) for account in (ANA, BEN)]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join()

    assert sorted(results.values()) == [200, 404]
    assert results[owner_of()] == 200
