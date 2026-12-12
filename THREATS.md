# TrustVault Threat Model & Security Analysis

This document details the security threats addressed in TrustVault, how each attack works, the architectural defense, exact code/database enforcement, and the automated test verifying protection.

---

## 1. Insecure Direct Object Reference (IDOR)

1. **Attack Scenario**: An authenticated attacker (User C) iterates sequential integer document IDs (`/documents/view/1`, `/documents/download/2`) to read or download documents uploaded by User A.
2. **Security Prevention**: Never authorize based solely on possession of a document ID or client-supplied metadata. Enforce ownership or active share checks in the backend on every single request.
3. **Implemented Protection**:
   - `get_authorized_document()` in `backend/app/routers/documents.py` queries `Document` (`deleted_at IS NULL`) and allows access only if `document.owner_id == current_user.id` or an active `DocumentShare` (`revoked_at IS NULL`) exists for `current_user.id`. Otherwise raises `HTTP 403`.
   - `get_audit_logs()` in `backend/app/routers/audit.py` enforces ownership or admin role before returning document audit trails.
4. **Test Case**: `test_01_private_document_cannot_be_accessed_by_others`, `test_04_and_05_idor_and_url_document_id_tampering_blocked` in `backend/tests/test_security.py`.

---

## 2. Unauthorized Access & Unauthenticated Requests

1. **Attack Scenario**: An unauthenticated client calls `/documents/upload`, `/documents/view/{id}`, `/documents/share`, or `/audit/logs` without a token, with a malformed token, or with an expired JWT.
2. **Security Prevention**: Enforce strict JWT authentication on every protected route via a single centralized dependency returning `HTTP 401` on missing/invalid/expired tokens.
3. **Implemented Protection**:
   - `get_current_user()` in `backend/app/dependencies.py` uses `HTTPBearer(auto_error=False)` and `decode_access_token()` (`require_exp=True`, `require_sub=True`, HS256 verification), raising `HTTP 401` if absent, invalid, expired, or if the user ID no longer exists in PostgreSQL.
4. **Test Case**: `test_19_unauthenticated_and_expired_token_requests_return_401` in `backend/tests/test_security.py`.

---

## 3. Permission Escalation (VIEW vs DOWNLOAD & Owner-Only Actions)

1. **Attack Scenario**:
   - User B is granted `view` permission and calls `GET /documents/download/{id}` directly (or inspects frontend code and sends API requests).
   - User B calls `POST /documents/share`, `POST /documents/revoke`, or `DELETE /documents/{id}` on User A's document.
   - An attacker passes `"role": "admin"` in `POST /auth/register` or supplies a forged `owner_id`.
2. **Security Prevention**: Treat the frontend as untrusted UI only. Enforce permission levels (`view` vs `download`) and owner/admin checks server-side using `current_user.id` from the verified JWT.
3. **Implemented Protection**:
   - `download_document()` checks `if share is not None and share.permission != "download": raise HTTPException(403)`.
   - `share_document()`, `revoke_document_access()`, `delete_document()`, and `get_document_shares()` call `_ensure_owner_or_admin()`.
   - `UserRegister` schema omits `role`, and `register()` forces `role="user"`.
4. **Test Case**: `test_03_view_only_user_cannot_download`, `test_09_10_11_non_owner_cannot_share_revoke_or_delete`, `test_admin_verify_and_no_role_escalation_on_register` in `backend/tests/test_security.py`.

---

## 4. Revocation Bypass & Old Document URLs

1. **Attack Scenario**: User A revokes User B's share, and User B immediately replays a previously used `/documents/view/{id}` or `/documents/download/{id}` URL or relies on browser-cached responses.
2. **Security Prevention**: Do not issue long-lived share tokens or rely on client-side state. Query live database share state (`revoked_at IS NULL`) on every request and disable HTTP caching on document responses.
3. **Implemented Protection**:
   - `revoke_document_access()` sets `DocumentShare.revoked_at = datetime.now(timezone.utc)`.
   - Every `view`, `download`, `access-check`, and `shared-with-me` query filters `DocumentShare.revoked_at.is_(None)` and `Document.deleted_at.is_(None)`.
   - `FileResponse` headers include `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, and `Expires: 0`.
4. **Test Case**: `test_07_and_08_immediate_revocation_stops_old_urls`, `test_20_owner_access_remains_after_revoking_shared_user` in `backend/tests/test_security.py`.

---

## 5. Direct URL / Physical Storage Exposure

1. **Attack Scenario**: An attacker tries to guess static file paths (`/uploads/<filename>`) or infer physical server directory structure from API responses or error messages.
2. **Security Prevention**: Never mount `uploads/` as a static directory and never return `file_path` or `stored_filename` in API JSON responses.
3. **Implemented Protection**:
   - `backend/app/main.py` does not expose any static `/uploads` mount; files are streamed solely through authorized `/documents/view/{id}` and `/documents/download/{id}` endpoints.
   - Upload, list, share, and audit endpoints return only `original_filename` and `document_id`, never `file_path` or `stored_filename`.
4. **Test Case**: `upload_sample_pdf` assertions and `test_01` / `test_16` in `backend/tests/test_security.py`.

---

## 6. Path Traversal Attacks

1. **Attack Scenario**: An attacker uploads a file named `../../etc/passwd.pdf` or `..\evil.pdf` attempting to write outside `backend/uploads` or overwrite application files.
2. **Security Prevention**: Reject filenames containing path separators, traversal sequences, or null bytes; generate server-side UUID filenames; verify resolved paths stay within `UPLOAD_DIR`.
3. **Implemented Protection**:
   - `_validate_and_sanitize_filename()` in `backend/app/routers/documents.py` rejects `/`, `\`, `\x00`, `.`, `..`, and `..` path parts with `HTTP 400`.
   - `stored_filename` is generated via `f"{uuid.uuid4().hex}{extension}"`.
   - Both `upload_document()` and `get_safe_file_path()` call `.resolve().is_relative_to(UPLOAD_DIR)`.
4. **Test Case**: `test_16_path_traversal_filename_blocked` in `backend/tests/test_security.py`.

---

## 7. Malicious File Uploads (Spoofed Types, Stored XSS, DoS)

1. **Attack Scenario**: An attacker uploads an `.exe`, `.html`/`.svg` (stored XSS when rendered inline), a disguised file (`fake.pdf` containing arbitrary script bytes), an empty file, or a multi-gigabyte payload to exhaust disk space.
2. **Security Prevention**: Enforce strict extension allowlisting, magic-byte/header validation, streaming chunk size caps, and `X-Content-Type-Options: nosniff`.
3. **Implemented Protection**:
   - `ALLOWED_MIME_BY_EXTENSION` excludes `.html`, `.svg`, `.js`, and executables; disallowed extensions return `HTTP 415`.
   - `_validate_magic_bytes()` validates file signatures (`%PDF-`, PNG/JPEG/GIF/WEBP headers, ZIP/OLE Office headers, valid UTF-8 without null bytes for `.txt`/`.csv`), returning `HTTP 415` on mismatch.
   - Streaming chunk reader enforces `MAX_FILE_SIZE` (10 MB -> `HTTP 413`) and rejects empty files (`HTTP 400`), cleaning up partial temp files on error.
4. **Test Case**: `test_15_oversized_or_invalid_file_rejected` in `backend/tests/test_security.py`.

---

## 8. JWT Attacks (Algorithm Confusion, Missing Claims, Tampered/Expired Tokens)

1. **Attack Scenario**: An attacker sends an expired JWT, a token missing `exp`/`sub`, a token signed with `"alg": "none"` or a weak secret, or reuses a default secret in production.
2. **Security Prevention**: Enforce explicit algorithm pinning (`algorithms=["HS256"]`), require `exp` and `sub`, verify `type == "access"`, and reject insecure default secrets in production.
3. **Implemented Protection**:
   - `decode_access_token()` in `backend/app/security.py` sets `algorithms=[ALGORITHM]` and `options={"require_exp": True, "require_sub": True}`.
   - `backend/app/database.py` raises `RuntimeError` at startup if `ENVIRONMENT=production` uses an insecure or short (< 32 chars) `JWT_SECRET_KEY`.
4. **Test Case**: `test_19_unauthenticated_and_expired_token_requests_return_401` in `backend/tests/test_security.py`.

---

## 9. Audit Log Tampering & Unauthorized Audit Access

1. **Attack Scenario**:
   - An unauthorized user attempts to read audit logs or call verification endpoints.
   - A user attempts to edit or delete audit records via HTTP (`PUT`/`PATCH`/`DELETE`).
   - An attacker with SQL access alters an audit record's `action`, `details`, `created_at`, or hashes.
2. **Security Prevention**:
   - Restrict audit log access to admins and document owners (403 otherwise).
   - Explicitly reject HTTP `PUT`/`PATCH`/`DELETE` on audit routes.
   - Chain every audit event via SHA-256 (`previous_hash` -> `event_hash`) and enforce append-only behavior via PostgreSQL triggers and restricted DB roles.
   - Fail the parent operation if audit recording fails (no silent exception swallowing).
   - **Honest Limitation**: A hash chain plus triggers blocks application-level and standard SQL tampering, but a privileged PostgreSQL superuser/DBA could disable triggers and recompute the entire chain; restricted DB roles (`001_security_hardening.sql`) and external/off-host log shipping are recommended for high-assurance production deployments.
3. **Implemented Protection**:
   - `record_audit_event()` & `verify_audit_chain()` in `backend/app/audit.py`.
   - `trg_audit_logs_immutable` PostgreSQL `BEFORE UPDATE OR DELETE` trigger in `backend/app/audit.py` and `backend/migrations/001_security_hardening.sql`.
   - `reject_bulk_audit_mutation` and `reject_single_audit_mutation` in `backend/app/routers/audit.py`.
4. **Test Case**: `test_12_unauthorized_user_cannot_access_audit_logs`, `test_13_audit_log_cannot_be_modified_or_deleted_via_api`, `test_14_tampered_audit_hash_detected`, `test_17_every_required_operation_creates_exactly_one_audit_event` in `backend/tests/test_security.py`.

---

## 10. Concurrent Audit Writes Forking the Hash Chain

1. **Attack Scenario**: Multiple simultaneous requests (`LOGIN`, `UPLOAD`, `VIEW`, `SHARE`) read the same `last_log.event_hash` concurrently and insert two audit records with the same `previous_hash`, breaking chain continuity.
2. **Security Prevention**: Serialize audit chain read-hash-insert-commit sections at both the process and database transaction levels.
3. **Implemented Protection**:
   - `record_audit_event()` in `backend/app/audit.py` acquires `_AUDIT_WRITE_LOCK` (`threading.RLock`) and, on PostgreSQL, executes `SELECT pg_advisory_xact_lock(982451653)` before querying `last_log` and inserting the new `AuditLog` record.
4. **Test Case**: `test_18_concurrent_audit_writes_preserve_hash_chain` in `backend/tests/test_security.py`.
