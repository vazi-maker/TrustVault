# AI Assistance & Development Log (`PROMPTS.md`)

This file honestly documents the AI assistance used while completing, securing, debugging, and testing the existing TrustVault project.

---

## 1. What AI Was Asked To Do

- Inspect the existing TrustVault FastAPI + PostgreSQL + React codebase without replacing the project structure or UI design.
- Identify security gaps, duplicated code, missing audit events, and missing frontend integrations against the Snovasys Fresher Hiring Challenge 2026 requirements (`G1`–`G5`).
- Complete and harden:
  - Authentication & JWT validation (`LOGIN` audit events, canonical `get_current_user`, strict `401` handling).
  - Document upload validation (extension allowlist, magic bytes, 10 MB limit, path traversal rejection).
  - Immediate revocation (`revoked_at IS NULL`, `Cache-Control: no-store`), `VIEW` vs `DOWNLOAD` enforcement, and owner-only sharing/revoking/deleting.
  - Tamper-evident SHA-256 audit logging with concurrency locking, PostgreSQL append-only triggers, and verification.
  - Non-destructive schema migrations and constraints.
  - React dashboard updates (stats, recent activity, email-based sharing, active share listing/revocation, owner document actions, and audit dashboard integration).
  - Automated security test suite (`backend/tests/test_security.py`), documentation (`README.md`, `THREATS.md`, `PROMPTS.md`), and deployment configuration.

---

## 2. Issues Discovered in the Existing Code & Corrections Made

1. **Duplicated Application & Router Definitions**:
   - `backend/app/main.py` contained two copies of `app = FastAPI(...)` and router registrations. Consolidated into a single `FastAPI` instance with `lifespan` startup handling and a global exception handler.
   - `backend/app/routers/audit.py` declared `router = APIRouter(...)` twice. Removed the duplicate.
   - `backend/app/database.py` had 112 lines of commented-out old code. Cleaned up and added production secret/CORS validation.
2. **Inconsistent Authentication Dependency & Missing `LOGIN` Audit**:
   - `get_current_user` was duplicated in both `backend/app/dependencies.py` and `backend/app/routers/auth.py` (with `documents.py` importing from `auth.py` and `audit.py` importing from `dependencies.py`), and `HTTPBearer()` could return `403` instead of `401` when the `Authorization` header was omitted. Unified on `app.dependencies.get_current_user` using `HTTPBearer(auto_error=False)` returning `401`.
   - `POST /auth/login` did not record a `LOGIN` audit event. Added transactional `LOGIN` audit logging before issuing the JWT.
3. **Document Deletion & Foreign Key Integrity with Audit Logs**:
   - `AuditLog.document_id` references `documents.id`. Hard-deleting a `Document` row would fail with a foreign-key violation or require cascading/nulling `audit_logs` (which would destroy or break the SHA-256 audit hash chain). Implemented soft-deletion (`Document.deleted_at`) combined with immediate revocation of active shares and physical file deletion from `backend/uploads/`.
4. **Upload Validation Gaps**:
   - `upload_document` previously checked size only and stripped path separators silently via `Path(...).name`. Added explicit rejection of path traversal characters (`400`), extension allowlist (`415`), and magic-byte header validation (`415`).
5. **Audit Trail Concurrency, Naive Timestamp Edge Case, and Access Control**:
   - `record_audit_event` had no lock around reading `last_log` and inserting the next record, creating a race condition under concurrent requests. Added `pg_advisory_xact_lock` (PostgreSQL) and `threading.RLock`.
   - `generate_event_hash` called `.astimezone(timezone.utc)` directly without checking `tzinfo is None`, which shifts naive timestamps by local system timezone. Normalized naive datetimes to UTC before hashing and removed `print("AUDIT DEBUG")` statements.
   - `/documents/audit/verify` lacked an admin role check, and `/audit/logs` returned `200 []` instead of `403` to unauthorized users with no owned documents. Enforced `require_admin` on full verification endpoints and `403` for unauthorized `/audit/logs` callers, plus explicit `403` handlers rejecting `PUT`/`PATCH`/`DELETE` on `/audit/logs`.
6. **Frontend ESLint & Feature Integration**:
   - `App.jsx` originally shared by numeric User ID only, did not list active shares or provide Revoke/Delete/View/Download controls on My Documents, and only showed one button on Shared With Me. Updated `App.jsx` to share by recipient email, show active shares with Revoke buttons, show View/Download/Delete actions appropriately, and display dashboard summary metrics and recent activity.
   - During `npm run lint`, ESLint's `react-hooks/set-state-in-effect` rule flagged synchronous state calls triggered from `useEffect` in `App.jsx` and `AuditDashboard.jsx`. Refactored those effects to use clean async loaders with cleanup flags, resolving all lint errors.

7. **Audit & Edge-Case Refinements**:
   - Fixed a UTF-8 multi-byte boundary edge case in `_validate_magic_bytes()` in `backend/app/routers/documents.py` for `.txt`/`.csv` uploads and stripped double quotes from sanitized filenames.
   - Hardened `backend/Dockerfile` (non-root `appuser`, `HEALTHCHECK`), `frontend/nginx.conf` (security headers), `docker-compose.yml` (service healthcheck dependencies, loopback port binding), and added `deploy/Caddyfile` for TLS termination.
8. **Repository Hygiene & Submission Preparation**:
   - Hardened `.gitignore` to exclude `.env*` (preserving `.env.example` templates), `backend/uploads/*` (keeping `backend/uploads/.gitkeep`), `.pytest_cache/`, `dist/`, and local database/log artifacts.
   - Added root `.env.example` for Docker Compose and `backend/migrations/002_timestamp_utc_plan.sql` documenting the optional `TIMESTAMPTZ` standardization path for legacy timestamp columns.

---

## 3. How the Final Implementation Was Verified

- **Live PostgreSQL Schema, Triggers & Constraints**: Connected to the existing `trustvault` PostgreSQL 18 database; verified all 4 tables, foreign keys, indexes, check constraints (`ck_users_role`, `ck_document_shares_permission`, `ck_audit_logs_action`), partial unique active-share index `uq_document_shares_active`, `pg_advisory_xact_lock`, and `trg_audit_logs_immutable` blocking direct SQL `UPDATE`/`DELETE` while preserving all existing records (`2` users, `3` documents, `2` shares, `8` valid chained `audit_logs`).
- **Backend Security Suite (PostgreSQL & SQLite)**: Executed `pytest tests/test_security.py -v` (`17 passed in 31.28s` against a dedicated temporary PostgreSQL `trustvault_test` database, plus `17 passed` against SQLite).
- **Live Full-Stack E2E Workflow**: Started temporary `uvicorn` (`127.0.0.1:8001`) + Vite (`127.0.0.1:5174`) against a dedicated `trustvault_e2e` PostgreSQL DB and verified the full 3-user registration/login, upload, VIEW-only enforcement (`200` view / `403` download), permission upgrade to DOWNLOAD (`200` view / `200` download), immediate revocation (`403` view & download), audit logging, and CORS preflight. (Note: headless Chromium automation via Debian `python3-playwright` / Chrome DevTools MCP could not attach on this host due to missing `playwright/cli.js` and Chrome remote debugging not being active, so live E2E was verified via HTTP client against the running Vite + FastAPI + PostgreSQL stack.)
- **Docker Container Verification**: Built `backend/Dockerfile` and `frontend/Dockerfile`, verified `ENVIRONMENT=production` rejects weak `JWT_SECRET_KEY`, ran a 3-container PostgreSQL + FastAPI + Nginx stack on a Docker bridge network, and verified `/api/health`, Nginx SPA + security headers, and non-root write access on the `uploads` volume.
- **Frontend**: Executed `npm run lint` (`0` errors, `0` warnings) and `npm run build` (Vite production bundle succeeded).
