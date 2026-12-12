import os
import tempfile
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from starlette.websockets import WebSocketDisconnect

# Configure isolated test environment BEFORE importing app modules
_TEST_TMP_DIR = tempfile.TemporaryDirectory(prefix="trustvault_rt_test_")
_TEST_ROOT = Path(_TEST_TMP_DIR.name)
_TEST_DB_PATH = _TEST_ROOT / "test_realtime.db"
_TEST_UPLOAD_DIR = _TEST_ROOT / "uploads"
_TEST_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

os.environ["ENVIRONMENT"] = "development"
os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL",
    f"sqlite:///{_TEST_DB_PATH}",
)
os.environ["JWT_SECRET_KEY"] = "test-jwt-secret-key-for-realtime-suite-1234567890"
os.environ["UPLOAD_DIR"] = str(_TEST_UPLOAD_DIR)
os.environ["CORS_ORIGINS"] = "http://localhost:5173,http://127.0.0.1:5173"

from app.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.migrations import run_idempotent_migrations  # noqa: E402
from app.realtime import connection_manager  # noqa: E402
from app.security import create_access_token  # noqa: E402

SAMPLE_PDF_BYTES = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF\n"


@pytest.fixture(autouse=True)
def reset_database_and_uploads():
    if engine.dialect.name == "postgresql":
        with engine.begin() as conn:
            conn.execute(text("DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs"))
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    run_idempotent_migrations(engine)

    for item in _TEST_UPLOAD_DIR.iterdir():
        if item.is_file():
            item.unlink()

    yield


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def register_and_login(client: TestClient, name: str, email: str, password: str = "StrongPass123!") -> dict:
    reg = client.post(
        "/auth/register",
        json={"name": name, "email": email, "password": password},
    )
    assert reg.status_code == 200, reg.text
    login = client.post(
        "/auth/login",
        json={"email": email, "password": password},
    )
    assert login.status_code == 200, login.text
    token = login.json()["access_token"]
    return {
        "id": reg.json()["id"],
        "email": email.lower(),
        "token": token,
        "headers": {"Authorization": f"Bearer {token}"},
    }


def upload_pdf(client: TestClient, headers: dict, filename: str = "rt.pdf") -> int:
    res = client.post(
        "/documents/upload",
        headers=headers,
        files={"file": (filename, SAMPLE_PDF_BYTES, "application/pdf")},
    )
    assert res.status_code == 200, res.text
    return res.json()["document_id"]


def test_ws_authentication_and_origin_security(client: TestClient):
    user_a = register_and_login(client, "User A", "wsa@example.com")

    # Invalid JWT rejected with 4001
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "AUTH", "token": "invalid.jwt.token"})
        msg = ws.receive_json()
        assert msg["type"] == "AUTH_ERROR"
        with pytest.raises(WebSocketDisconnect) as exc_info:
            ws.receive_text()
        assert exc_info.value.code == 4001

    # Expired JWT rejected with 4001
    expired = create_access_token({"sub": str(user_a["id"])}, expires_delta=timedelta(seconds=-10))
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "AUTH", "token": expired})
        msg = ws.receive_json()
        assert msg["type"] == "AUTH_ERROR"
        with pytest.raises(WebSocketDisconnect) as exc_info:
            ws.receive_text()
        assert exc_info.value.code == 4001

    # Untrusted origin rejected with 4003
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with client.websocket_connect("/ws", headers={"origin": "https://evil.example.com"}) as ws:
            ws.receive_text()
    assert exc_info.value.code == 4003

    # Valid JWT authenticates and supports PING/PONG
    with client.websocket_connect("/ws", headers={"origin": "http://localhost:5174"}) as ws:
        ws.send_json({"type": "AUTH", "token": user_a["token"]})
        auth_ok = ws.receive_json()
        assert auth_ok == {"type": "AUTH_OK", "user_id": user_a["id"]}
        ws.send_json({"type": "PING"})
        assert ws.receive_json() == {"type": "PONG"}


def test_scenarios_1_to_7_realtime_revocation_and_reconnect(client: TestClient):
    user_a = register_and_login(client, "User A", "owner@example.com")
    user_b = register_and_login(client, "User B", "recipient@example.com")

    # Scenario 1: Upload and share with VIEW permission
    doc_id = upload_pdf(client, user_a["headers"], "contract.pdf")
    share_res = client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={"document_id": doc_id, "recipient_email": user_b["email"], "permission": "view"},
    )
    assert share_res.status_code == 200

    # User B views document (no-store headers)
    view_res = client.get(f"/documents/view/{doc_id}", headers=user_b["headers"])
    assert view_res.status_code == 200
    assert view_res.content == SAMPLE_PDF_BYTES
    assert "no-store" in view_res.headers.get("cache-control", "")

    # Scenario 2: VIEW-only user cannot download
    assert client.get(f"/documents/download/{doc_id}", headers=user_b["headers"]).status_code == 403

    # Scenario 3 & 6: Independent authenticated WS sessions for User A and User B
    with client.websocket_connect("/ws") as ws_a, client.websocket_connect("/ws") as ws_b:
        ws_a.send_json({"type": "AUTH", "token": user_a["token"]})
        assert ws_a.receive_json()["type"] == "AUTH_OK"

        ws_b.send_json({"type": "AUTH", "token": user_b["token"]})
        assert ws_b.receive_json()["type"] == "AUTH_OK"

        # User A revokes User B while User B has active session
        rev_res = client.post(
            "/documents/revoke",
            headers=user_a["headers"],
            json={"document_id": doc_id, "recipient_email": user_b["email"]},
        )
        assert rev_res.status_code == 200

        # User B immediately receives revocation event
        event_b = ws_b.receive_json()
        assert event_b["type"] == "DOCUMENT_ACCESS_REVOKED"
        assert event_b["document_id"] == doc_id
        assert "Access revoked" in event_b["reason"]

        # Confirm User A did NOT receive User B's revocation event
        ws_a.send_json({"type": "PING"})
        assert ws_a.receive_json() == {"type": "PONG"}

    # Scenario 4 & 5: Refreshing view / access-check / download URLs after revocation returns 403
    assert client.get(f"/documents/view/{doc_id}", headers=user_b["headers"]).status_code == 403
    assert client.get(f"/documents/download/{doc_id}", headers=user_b["headers"]).status_code == 403
    assert client.get(f"/documents/access-check/{doc_id}", headers=user_b["headers"]).status_code == 403
    assert client.get("/documents/shared-with-me", headers=user_b["headers"]).json() == []

    # Scenario 7: User B reconnects WebSocket -> backend still rejects access
    with client.websocket_connect("/ws") as ws_b_reconnected:
        ws_b_reconnected.send_json({"type": "AUTH", "token": user_b["token"]})
        assert ws_b_reconnected.receive_json()["type"] == "AUTH_OK"
        assert client.get(f"/documents/access-check/{doc_id}", headers=user_b["headers"]).status_code == 403


def test_scenario_8_independent_recipient_keeps_access(client: TestClient):
    user_a = register_and_login(client, "User A", "ownera@example.com")
    user_b = register_and_login(client, "User B", "recb@example.com")
    user_c = register_and_login(client, "User C", "recc@example.com")

    doc_id = upload_pdf(client, user_a["headers"], "multi_share.pdf")
    client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={"document_id": doc_id, "recipient_email": user_b["email"], "permission": "view"},
    )
    client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={"document_id": doc_id, "recipient_email": user_c["email"], "permission": "download"},
    )

    with client.websocket_connect("/ws") as ws_b, client.websocket_connect("/ws") as ws_c:
        ws_b.send_json({"type": "AUTH", "token": user_b["token"]})
        assert ws_b.receive_json()["type"] == "AUTH_OK"
        ws_c.send_json({"type": "AUTH", "token": user_c["token"]})
        assert ws_c.receive_json()["type"] == "AUTH_OK"

        # Revoke only User B
        assert client.post(
            "/documents/revoke",
            headers=user_a["headers"],
            json={"document_id": doc_id, "recipient_email": user_b["email"]},
        ).status_code == 200

        event_b = ws_b.receive_json()
        assert event_b["type"] == "DOCUMENT_ACCESS_REVOKED"
        assert event_b["document_id"] == doc_id

        # User C did NOT receive revocation; send PING to confirm clean channel
        ws_c.send_json({"type": "PING"})
        assert ws_c.receive_json() == {"type": "PONG"}

    assert client.get(f"/documents/view/{doc_id}", headers=user_b["headers"]).status_code == 403
    assert client.get(f"/documents/view/{doc_id}", headers=user_c["headers"]).status_code == 200
    assert client.get(f"/documents/download/{doc_id}", headers=user_c["headers"]).status_code == 200


def test_scenario_9_ws_failure_still_enforces_backend_revocation(client: TestClient, monkeypatch):
    user_a = register_and_login(client, "User A", "fa@example.com")
    user_b = register_and_login(client, "User B", "fb@example.com")

    doc_id = upload_pdf(client, user_a["headers"], "fallback.pdf")
    client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={"document_id": doc_id, "recipient_email": user_b["email"], "permission": "view"},
    )

    # Simulate WebSocket notification failure
    def failing_notify(*_args, **_kwargs):
        raise RuntimeError("Simulated WS failure")

    # Even if notify_user_sync doesn't raise (it catches internally) or no WS connected:
    monkeypatch.setattr(connection_manager, "notify_user_sync", lambda *_a, **_kw: None)

    rev_res = client.post(
        "/documents/revoke",
        headers=user_a["headers"],
        json={"document_id": doc_id, "recipient_email": user_b["email"]},
    )
    assert rev_res.status_code == 200

    # Fallback polling & direct view/download still strictly return 403
    assert client.get(f"/documents/access-check/{doc_id}", headers=user_b["headers"]).status_code == 403
    assert client.get(f"/documents/view/{doc_id}", headers=user_b["headers"]).status_code == 403
    assert client.get(f"/documents/download/{doc_id}", headers=user_b["headers"]).status_code == 403


def test_document_delete_notifies_active_shared_users(client: TestClient):
    user_a = register_and_login(client, "User A", "da@example.com")
    user_b = register_and_login(client, "User B", "db@example.com")

    doc_id = upload_pdf(client, user_a["headers"], "delete_notify.pdf")
    client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={"document_id": doc_id, "recipient_email": user_b["email"], "permission": "view"},
    )

    with client.websocket_connect("/ws") as ws_b:
        ws_b.send_json({"type": "AUTH", "token": user_b["token"]})
        assert ws_b.receive_json()["type"] == "AUTH_OK"

        del_res = client.delete(f"/documents/{doc_id}", headers=user_a["headers"])
        assert del_res.status_code == 200

        event_b = ws_b.receive_json()
        assert event_b["type"] == "DOCUMENT_ACCESS_REVOKED"
        assert event_b["document_id"] == doc_id
