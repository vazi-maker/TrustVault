import concurrent.futures
import os
import tempfile
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Configure isolated test environment BEFORE importing app modules
_TEST_TMP_DIR = tempfile.TemporaryDirectory(prefix="trustvault_test_")
_TEST_ROOT = Path(_TEST_TMP_DIR.name)
_TEST_DB_PATH = _TEST_ROOT / "test_trustvault.db"
_TEST_UPLOAD_DIR = _TEST_ROOT / "uploads"
_TEST_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

os.environ["ENVIRONMENT"] = "development"
os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL",
    f"sqlite:///{_TEST_DB_PATH}",
)
os.environ["JWT_SECRET_KEY"] = "test-jwt-secret-key-for-security-suite-1234567890"
os.environ["UPLOAD_DIR"] = str(_TEST_UPLOAD_DIR)
os.environ["CORS_ORIGINS"] = "http://localhost:5173"

from sqlalchemy import text  # noqa: E402
from sqlalchemy.exc import DBAPIError  # noqa: E402

from app.audit import record_audit_event, verify_audit_chain  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.migrations import run_idempotent_migrations  # noqa: E402
from app.models import AuditLog, Document, User  # noqa: E402
from app.routers.documents import UPLOAD_DIR as APP_UPLOAD_DIR  # noqa: E402
from app.security import create_access_token, hash_password  # noqa: E402

SAMPLE_PDF_BYTES = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF\n"


@pytest.fixture(autouse=True)
def reset_database_and_uploads():
    if engine.dialect.name == "postgresql":
        with engine.begin() as conn:
            conn.execute(text("DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs"))
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    run_idempotent_migrations(engine)

    for item in APP_UPLOAD_DIR.iterdir():
        if item.is_file():
            item.unlink()

    yield


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


def register_and_login(client: TestClient, name: str, email: str, password: str = "StrongPass123!") -> dict:
    reg_res = client.post(
        "/auth/register",
        json={"name": name, "email": email, "password": password},
    )
    assert reg_res.status_code == 200, reg_res.text
    user_data = reg_res.json()
    assert "password" not in user_data
    assert "hashed_password" not in user_data
    assert "password_hash" not in user_data

    login_res = client.post(
        "/auth/login",
        json={"email": email, "password": password},
    )
    assert login_res.status_code == 200, login_res.text
    token = login_res.json()["access_token"]
    return {
        "id": user_data["id"],
        "name": name,
        "email": email.lower(),
        "token": token,
        "headers": {"Authorization": f"Bearer {token}"},
    }


def upload_sample_pdf(client: TestClient, headers: dict, filename: str = "secret.pdf") -> dict:
    res = client.post(
        "/documents/upload",
        headers=headers,
        files={"file": (filename, SAMPLE_PDF_BYTES, "application/pdf")},
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert "file_path" not in data
    assert "stored_filename" not in data
    return data


# =========================================================
# TEST 1 - Private document isolation
# =========================================================
def test_01_private_document_cannot_be_accessed_by_others(client: TestClient):
    user_a = register_and_login(client, "User A", "usera@example.com")
    user_b = register_and_login(client, "User B", "userb@example.com")
    user_c = register_and_login(client, "User C", "userc@example.com")

    doc = upload_sample_pdf(client, user_a["headers"], "private_a.pdf")
    doc_id = doc["document_id"]

    for unauthorized in (user_b, user_c):
        assert client.get(f"/documents/view/{doc_id}", headers=unauthorized["headers"]).status_code == 403
        assert client.get(f"/documents/download/{doc_id}", headers=unauthorized["headers"]).status_code == 403
        assert client.get(f"/documents/access-check/{doc_id}", headers=unauthorized["headers"]).status_code == 403
        assert client.get("/documents/shared-with-me", headers=unauthorized["headers"]).json() == []
        assert client.get("/documents/my", headers=unauthorized["headers"]).json() == []


# =========================================================
# TEST 2 - Share with VIEW permission
# =========================================================
def test_02_share_with_view_permission_allows_view(client: TestClient):
    user_a = register_and_login(client, "User A", "usera@example.com")
    user_b = register_and_login(client, "User B", "userb@example.com")

    doc = upload_sample_pdf(client, user_a["headers"], "viewable.pdf")
    doc_id = doc["document_id"]

    share_res = client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={
            "document_id": doc_id,
            "recipient_email": user_b["email"],
            "permission": "view",
        },
    )
    assert share_res.status_code == 200, share_res.text

    view_res = client.get(f"/documents/view/{doc_id}", headers=user_b["headers"])
    assert view_res.status_code == 200
    assert view_res.content == SAMPLE_PDF_BYTES
    assert "inline" in view_res.headers.get("content-disposition", "")

    shared_list = client.get("/documents/shared-with-me", headers=user_b["headers"]).json()
    assert len(shared_list) == 1
    assert shared_list[0]["id"] == doc_id
    assert shared_list[0]["permission"] == "view"


# =========================================================
# TEST 3 - VIEW-only user cannot download
# =========================================================
def test_03_view_only_user_cannot_download(client: TestClient):
    user_a = register_and_login(client, "User A", "usera@example.com")
    user_b = register_and_login(client, "User B", "userb@example.com")

    doc = upload_sample_pdf(client, user_a["headers"])
    doc_id = doc["document_id"]

    client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={
            "document_id": doc_id,
            "shared_with_user_id": user_b["id"],
            "permission": "view",
        },
    )

    dl_res = client.get(f"/documents/download/{doc_id}", headers=user_b["headers"])
    assert dl_res.status_code == 403


# =========================================================
# TEST 4 & TEST 5 - IDOR & URL ID tampering
# =========================================================
def test_04_and_05_idor_and_url_document_id_tampering_blocked(client: TestClient):
    user_a = register_and_login(client, "User A", "usera@example.com")
    user_c = register_and_login(client, "User C", "userc@example.com")

    doc = upload_sample_pdf(client, user_a["headers"], "confidential.pdf")
    doc_id = doc["document_id"]

    # Direct ID access by User C
    assert client.get(f"/documents/view/{doc_id}", headers=user_c["headers"]).status_code == 403
    assert client.get(f"/documents/download/{doc_id}", headers=user_c["headers"]).status_code == 403

    # Guessing / changing document IDs in URL
    for guessed_id in (doc_id + 1, doc_id + 100, 999999):
        res = client.get(f"/documents/view/{guessed_id}", headers=user_c["headers"])
        assert res.status_code in (403, 404)


# =========================================================
# TEST 6 - DOWNLOAD permission allows view & download
# =========================================================
def test_06_download_permission_allows_view_and_download(client: TestClient):
    user_a = register_and_login(client, "User A", "usera@example.com")
    user_b = register_and_login(client, "User B", "userb@example.com")

    doc = upload_sample_pdf(client, user_a["headers"], "downloadable.pdf")
    doc_id = doc["document_id"]

    share_res = client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={
            "document_id": doc_id,
            "recipient_email": user_b["email"],
            "permission": "download",
        },
    )
    assert share_res.status_code == 200

    view_res = client.get(f"/documents/view/{doc_id}", headers=user_b["headers"])
    assert view_res.status_code == 200
    assert view_res.content == SAMPLE_PDF_BYTES

    dl_res = client.get(f"/documents/download/{doc_id}", headers=user_b["headers"])
    assert dl_res.status_code == 200
    assert dl_res.content == SAMPLE_PDF_BYTES
    assert "attachment" in dl_res.headers.get("content-disposition", "")


# =========================================================
# TEST 7 & TEST 8 - Immediate revocation & old URL failure
# =========================================================
def test_07_and_08_immediate_revocation_stops_old_urls(client: TestClient):
    user_a = register_and_login(client, "User A", "usera@example.com")
    user_b = register_and_login(client, "User B", "userb@example.com")

    doc = upload_sample_pdf(client, user_a["headers"], "revocable.pdf")
    doc_id = doc["document_id"]
    view_url = f"/documents/view/{doc_id}"
    dl_url = f"/documents/download/{doc_id}"

    client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={
            "document_id": doc_id,
            "shared_with_user_id": user_b["id"],
            "permission": "download",
        },
    )

    first_view = client.get(view_url, headers=user_b["headers"])
    assert first_view.status_code == 200
    assert "no-store" in first_view.headers.get("cache-control", "")

    revoke_res = client.post(
        "/documents/revoke",
        headers=user_a["headers"],
        json={
            "document_id": doc_id,
            "shared_with_user_id": user_b["id"],
        },
    )
    assert revoke_res.status_code == 200

    # Immediate denial on all endpoints using the same token and old URLs
    assert client.get(view_url, headers=user_b["headers"]).status_code == 403
    assert client.get(dl_url, headers=user_b["headers"]).status_code == 403
    assert client.get(f"/documents/access-check/{doc_id}", headers=user_b["headers"]).status_code == 403
    assert client.get("/documents/shared-with-me", headers=user_b["headers"]).json() == []


# =========================================================
# TEST 9, 10, 11 - Non-owner cannot share, revoke, or delete
# =========================================================
def test_09_10_11_non_owner_cannot_share_revoke_or_delete(client: TestClient):
    user_a = register_and_login(client, "User A", "usera@example.com")
    user_b = register_and_login(client, "User B", "userb@example.com")
    user_c = register_and_login(client, "User C", "userc@example.com")

    doc = upload_sample_pdf(client, user_a["headers"], "owned_by_a.pdf")
    doc_id = doc["document_id"]

    # Share with User B (download)
    client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={
            "document_id": doc_id,
            "shared_with_user_id": user_b["id"],
            "permission": "download",
        },
    )

    # TEST 9: User B tries to share User A's document with User C
    res_share = client.post(
        "/documents/share",
        headers=user_b["headers"],
        json={
            "document_id": doc_id,
            "shared_with_user_id": user_c["id"],
            "permission": "view",
        },
    )
    assert res_share.status_code == 403

    # TEST 10: User B tries to revoke share or list shares
    res_revoke = client.post(
        "/documents/revoke",
        headers=user_b["headers"],
        json={
            "document_id": doc_id,
            "shared_with_user_id": user_b["id"],
        },
    )
    assert res_revoke.status_code == 403
    assert client.get(f"/documents/{doc_id}/shares", headers=user_b["headers"]).status_code == 403

    # TEST 11: User B tries to delete User A's document
    res_delete = client.delete(f"/documents/{doc_id}", headers=user_b["headers"])
    assert res_delete.status_code == 403

    # Verify owner CAN delete their document cleanly
    owner_del = client.delete(f"/documents/{doc_id}", headers=user_a["headers"])
    assert owner_del.status_code == 200
    assert client.get(f"/documents/view/{doc_id}", headers=user_a["headers"]).status_code == 404


# =========================================================
# TEST 12 - Unauthorized user cannot access audit log
# =========================================================
def test_12_unauthorized_user_cannot_access_audit_logs(client: TestClient):
    user_a = register_and_login(client, "User A", "usera@example.com")
    user_b = register_and_login(client, "User B", "userb@example.com")
    user_c = register_and_login(client, "User C", "userc@example.com")

    doc = upload_sample_pdf(client, user_a["headers"], "audited.pdf")
    doc_id = doc["document_id"]

    # User C has no documents -> 403
    assert client.get("/audit/logs", headers=user_c["headers"]).status_code == 403
    assert client.get("/audit/status", headers=user_c["headers"]).status_code == 403

    # User B owns their own doc, still cannot inspect User A's document audit logs
    upload_sample_pdf(client, user_b["headers"], "userb_own.pdf")
    assert client.get(f"/audit/logs?document_id={doc_id}", headers=user_b["headers"]).status_code == 403

    # Non-admins cannot call admin full verification endpoints
    assert client.get("/audit/verify", headers=user_a["headers"]).status_code == 403
    assert client.get("/documents/audit/verify", headers=user_a["headers"]).status_code == 403


# =========================================================
# TEST 13 - Audit log modification/deletion rejected via API
# =========================================================
def test_13_audit_log_cannot_be_modified_or_deleted_via_api(client: TestClient, db):
    user_a = register_and_login(client, "User A", "usera@example.com")
    upload_sample_pdf(client, user_a["headers"])

    first_log = db.query(AuditLog).order_by(AuditLog.id.asc()).first()
    assert first_log is not None
    original_count = db.query(AuditLog).count()

    for method in ("PUT", "PATCH", "DELETE"):
        kwargs = {"headers": user_a["headers"]}
        if method in ("PUT", "PATCH"):
            kwargs["json"] = {"action": "TAMPERED"}

        res_single = client.request(
            method,
            f"/audit/logs/{first_log.id}",
            **kwargs,
        )
        assert res_single.status_code == 403

        res_bulk = client.request(
            method,
            "/audit/logs",
            headers=user_a["headers"],
        )
        assert res_bulk.status_code == 403

    assert db.query(AuditLog).count() == original_count


# =========================================================
# TEST 14 - Tampered audit hash detected by verification
# =========================================================
def test_14_tampered_audit_hash_detected(client: TestClient, db):
    user_a = register_and_login(client, "User A", "usera@example.com")
    upload_sample_pdf(client, user_a["headers"], "chain_doc.pdf")

    assert verify_audit_chain(db)["valid"] is True

    target_log = db.query(AuditLog).order_by(AuditLog.id.asc()).first()

    if engine.dialect.name == "postgresql":
        # Verify append-only trigger blocks direct SQL tampering
        with pytest.raises(DBAPIError):
            db.execute(
                text("UPDATE audit_logs SET event_hash = :h WHERE id = :id"),
                {"h": "0" * 64, "id": target_log.id},
            )
            db.commit()
        db.rollback()

        # Simulate privileged DBA bypassing trigger to confirm hash verification detects it
        db.execute(text("ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable"))
        db.execute(
            text("UPDATE audit_logs SET event_hash = :h WHERE id = :id"),
            {"h": "0" * 64, "id": target_log.id},
        )
        db.execute(text("ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable"))
        db.commit()
        db.expire_all()
    else:
        target_log.event_hash = "0" * 64
        db.commit()

    result = verify_audit_chain(db)
    assert result["valid"] is False
    assert any(item["id"] == target_log.id for item in result["invalid_records"])


# =========================================================
# TEST 15 - Oversized or invalid file upload rejected
# =========================================================
def test_15_oversized_or_invalid_file_rejected(client: TestClient):
    user_a = register_and_login(client, "User A", "usera@example.com")

    # Executable / disallowed extension -> 415
    exe_res = client.post(
        "/documents/upload",
        headers=user_a["headers"],
        files={"file": ("malware.exe", b"MZ\x90\x00", "application/octet-stream")},
    )
    assert exe_res.status_code == 415

    # HTML / SVG stored-XSS vector -> 415
    html_res = client.post(
        "/documents/upload",
        headers=user_a["headers"],
        files={"file": ("xss.html", b"<script>alert(1)</script>", "text/html")},
    )
    assert html_res.status_code == 415

    # Spoofed extension (PDF extension with non-PDF bytes) -> 415
    spoof_res = client.post(
        "/documents/upload",
        headers=user_a["headers"],
        files={"file": ("fake.pdf", b"not actually a pdf", "application/pdf")},
    )
    assert spoof_res.status_code == 415

    # Empty file -> 400
    empty_res = client.post(
        "/documents/upload",
        headers=user_a["headers"],
        files={"file": ("empty.txt", b"", "text/plain")},
    )
    assert empty_res.status_code == 400

    # Oversized file (> 10 MB) -> 413
    oversized_bytes = b"%PDF-1.4\n" + (b"A" * (10 * 1024 * 1024 + 1024))
    big_res = client.post(
        "/documents/upload",
        headers=user_a["headers"],
        files={"file": ("huge.pdf", oversized_bytes, "application/pdf")},
    )
    assert big_res.status_code == 413


# =========================================================
# TEST 16 - Path traversal via malicious filename blocked
# =========================================================
def test_16_path_traversal_filename_blocked(client: TestClient, db):
    user_a = register_and_login(client, "User A", "usera@example.com")

    malicious_names = [
        "../../etc/passwd.pdf",
        "..\\..\\windows\\win.ini.pdf",
        "subdir/evil.pdf",
        "..",
    ]

    for bad_name in malicious_names:
        res = client.post(
            "/documents/upload",
            headers=user_a["headers"],
            files={"file": (bad_name, SAMPLE_PDF_BYTES, "application/pdf")},
        )
        assert res.status_code == 400, f"Expected 400 for {bad_name}, got {res.status_code}"

    # Verify legitimate upload stores safe UUID filename inside UPLOAD_DIR
    ok_res = upload_sample_pdf(client, user_a["headers"], "safe_doc.pdf")
    stored_doc = db.query(Document).filter(Document.id == ok_res["document_id"]).first()
    assert stored_doc.stored_filename != "safe_doc.pdf"
    assert Path(stored_doc.file_path).resolve().is_relative_to(APP_UPLOAD_DIR.resolve())


# =========================================================
# TEST 17 - Every security operation creates 1 audit event
# =========================================================
def test_17_every_required_operation_creates_exactly_one_audit_event(client: TestClient, db):
    user_a = register_and_login(client, "User A", "usera@example.com")
    user_b = register_and_login(client, "User B", "userb@example.com")

    # 2 LOGIN events so far
    assert db.query(AuditLog).filter(AuditLog.action == "LOGIN").count() == 2

    # UPLOAD -> +1
    doc = upload_sample_pdf(client, user_a["headers"], "audit_seq.pdf")
    doc_id = doc["document_id"]
    assert db.query(AuditLog).filter(AuditLog.action == "UPLOAD", AuditLog.document_id == doc_id).count() == 1

    # SHARE -> +1
    client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={"document_id": doc_id, "recipient_email": user_b["email"], "permission": "download"},
    )
    assert db.query(AuditLog).filter(AuditLog.action == "SHARE", AuditLog.document_id == doc_id).count() == 1

    # VIEW -> +1
    assert client.get(f"/documents/view/{doc_id}", headers=user_b["headers"]).status_code == 200
    assert db.query(AuditLog).filter(AuditLog.action == "VIEW", AuditLog.document_id == doc_id).count() == 1

    # DOWNLOAD -> +1
    assert client.get(f"/documents/download/{doc_id}", headers=user_b["headers"]).status_code == 200
    assert db.query(AuditLog).filter(AuditLog.action == "DOWNLOAD", AuditLog.document_id == doc_id).count() == 1

    # REVOKE -> +1
    client.post(
        "/documents/revoke",
        headers=user_a["headers"],
        json={"document_id": doc_id, "recipient_email": user_b["email"]},
    )
    assert db.query(AuditLog).filter(AuditLog.action == "REVOKE", AuditLog.document_id == doc_id).count() == 1

    # DELETE -> +1
    assert client.delete(f"/documents/{doc_id}", headers=user_a["headers"]).status_code == 200
    assert db.query(AuditLog).filter(AuditLog.action == "DELETE", AuditLog.document_id == doc_id).count() == 1

    # Total = 2 LOGIN + 6 document actions = 8, and chain is valid
    assert db.query(AuditLog).count() == 8
    verification = verify_audit_chain(db)
    assert verification["valid"] is True
    assert verification["total_records"] == 8


# =========================================================
# TEST 18 - Concurrent audit writes preserve valid hash chain
# =========================================================
def test_18_concurrent_audit_writes_preserve_hash_chain(client: TestClient, db):
    user_a = register_and_login(client, "User A", "usera@example.com")
    initial_count = db.query(AuditLog).count()

    def write_one(idx: int):
        session = SessionLocal()
        try:
            record_audit_event(
                db=session,
                actor_user_id=user_a["id"],
                action="LOGIN",
                details={"worker": idx},
            )
        finally:
            session.close()

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        futures = [pool.submit(write_one, i) for i in range(20)]
        for f in futures:
            f.result()

    assert db.query(AuditLog).count() == initial_count + 20
    verification = verify_audit_chain(db)
    assert verification["valid"] is True
    assert verification["invalid_records"] == []


# =========================================================
# TEST 19 - Unauthenticated requests return HTTP 401
# =========================================================
def test_19_unauthenticated_and_expired_token_requests_return_401(client: TestClient):
    endpoints = [
        ("POST", "/documents/upload"),
        ("GET", "/documents/my"),
        ("GET", "/documents/my-documents"),
        ("GET", "/documents/shared-with-me"),
        ("GET", "/documents/view/1"),
        ("GET", "/documents/download/1"),
        ("POST", "/documents/share"),
        ("POST", "/documents/revoke"),
        ("DELETE", "/documents/1"),
        ("GET", "/audit/logs"),
        ("GET", "/audit/verify"),
    ]

    for method, url in endpoints:
        res = getattr(client, method.lower())(url)
        assert res.status_code == 401, f"{method} {url} returned {res.status_code}"

    # Expired token -> 401
    expired_token = create_access_token(
        {"sub": "1"},
        expires_delta=timedelta(seconds=-10),
    )
    res_exp = client.get(
        "/documents/my",
        headers={"Authorization": f"Bearer {expired_token}"},
    )
    assert res_exp.status_code == 401


# =========================================================
# TEST 20 - Owner retains access after revoking another user
# =========================================================
def test_20_owner_access_remains_after_revoking_shared_user(client: TestClient):
    user_a = register_and_login(client, "User A", "usera@example.com")
    user_b = register_and_login(client, "User B", "userb@example.com")

    doc = upload_sample_pdf(client, user_a["headers"], "owner_stays.pdf")
    doc_id = doc["document_id"]

    client.post(
        "/documents/share",
        headers=user_a["headers"],
        json={
            "document_id": doc_id,
            "recipient_email": user_b["email"],
            "permission": "download",
        },
    )

    client.post(
        "/documents/revoke",
        headers=user_a["headers"],
        json={
            "document_id": doc_id,
            "recipient_email": user_b["email"],
        },
    )

    # User B is blocked
    assert client.get(f"/documents/view/{doc_id}", headers=user_b["headers"]).status_code == 403

    # User A still owns and can view & download
    assert client.get(f"/documents/view/{doc_id}", headers=user_a["headers"]).status_code == 200
    assert client.get(f"/documents/download/{doc_id}", headers=user_a["headers"]).status_code == 200
    my_docs = client.get("/documents/my", headers=user_a["headers"]).json()
    assert len(my_docs) == 1
    assert my_docs[0]["active_share_count"] == 0


# =========================================================
# EXTRA - Admin verification & role escalation prevention
# =========================================================
def test_admin_verify_and_no_role_escalation_on_register(client: TestClient, db):
    # Attempt to pass role=admin during register -> ignored, remains 'user'
    res = client.post(
        "/auth/register",
        json={
            "name": "Sneaky User",
            "email": "sneaky@example.com",
            "password": "Password123!",
            "role": "admin",
        },
    )
    assert res.status_code == 200
    assert res.json()["role"] == "user"

    # Seed actual admin in DB
    admin_user = User(
        name="Admin",
        email="admin@example.com",
        hashed_password=hash_password("AdminPass123!"),
        role="admin",
    )
    db.add(admin_user)
    db.commit()

    admin_login = client.post(
        "/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    )
    assert admin_login.status_code == 200
    admin_headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}

    verify_res = client.get("/audit/verify", headers=admin_headers)
    assert verify_res.status_code == 200
    assert verify_res.json()["valid"] is True


# =========================================================
# EXTRA - Login CORS preflight & credential validation flows
# =========================================================
def test_login_cors_and_validation_flows(client: TestClient):
    # Allowed local dev origins (including Vite fallback port 5174)
    for origin in (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ):
        pre = client.options(
            "/auth/login",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        assert pre.status_code == 200, f"Preflight failed for {origin}: {pre.text}"
        assert pre.headers.get("access-control-allow-origin") == origin

    # Untrusted external origin must still be rejected
    bad_pre = client.options(
        "/auth/login",
        headers={
            "Origin": "https://evil.example.com",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert bad_pre.status_code == 400
    assert "access-control-allow-origin" not in bad_pre.headers

    # Register and test valid/invalid/missing login payloads
    user_a = register_and_login(client, "Login User", "loginuser@example.com", "LoginPass123!")
    assert client.get("/auth/me", headers=user_a["headers"]).status_code == 200

    bad_pw = client.post(
        "/auth/login",
        json={"email": "loginuser@example.com", "password": "WrongPassword!"},
    )
    assert bad_pw.status_code == 401

    missing_fields = client.post("/auth/login", json={"email": "", "password": ""})
    assert missing_fields.status_code == 422
