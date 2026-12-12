# TrustVault – Secure Document Sharing System

TrustVault is a full-stack secure document sharing platform built with **FastAPI**, **SQLAlchemy**, **PostgreSQL**, and **React (Vite)**. It enforces backend-only document authorization, immediate permission revocation (`revoked_at IS NULL`), strict `VIEW` vs `DOWNLOAD` permission separation, owner-only sharing/deletion controls, and a cryptographic SHA-256 hash-chained append-only audit trail.

---

## Technology Stack

- **Frontend**: React 19, Vite 8, Lucide Icons, custom CSS
- **Backend**: Python 3, FastAPI, SQLAlchemy 2, Pydantic v2, Pydantic Settings
- **Authentication & Crypto**: `passlib[bcrypt]`, `python-jose[cryptography]` (HS256 JWT), `hashlib` (SHA-256)
- **Database**: PostgreSQL (with idempotent in-place migrations & PL/pgSQL append-only audit trigger)
- **Storage**: Local filesystem (`backend/uploads` or configured `UPLOAD_DIR`) with UUID-generated filenames

---

## Architecture

```
React SPA (frontend/)
   │  Authorization: Bearer <JWT>
   ▼
FastAPI API (backend/app/main.py)
   ├── /auth/*       -> backend/app/routers/auth.py      (register, login + LOGIN audit, /me)
   ├── /documents/*  -> backend/app/routers/documents.py (upload, my, share, revoke, view, download, delete, shared-with-me)
   └── /audit/*      -> backend/app/routers/audit.py     (owner/admin logs, admin chain verify, owner status, immutable rejections)
   │
   ├── Auth Dependency -> backend/app/dependencies.py    (strict JWT + DB user verification)
   ├── Audit Engine    -> backend/app/audit.py           (SHA-256 chain + pg_advisory_xact_lock + threading.RLock)
   ├── Migrations      -> backend/app/migrations.py      (non-destructive schema upgrades + triggers)
   └── Persistence     -> PostgreSQL + backend/uploads/
```

---

## Folder Structure

```text
trustvault/
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── audit.py            # SHA-256 hash-chaining, concurrency locks, chain verifier, DB trigger setup
│   │   ├── database.py         # Settings, SQLAlchemy engine & SessionLocal
│   │   ├── dependencies.py     # Canonical Bearer JWT auth & admin dependencies
│   │   ├── main.py             # FastAPI app, CORS, lifespan migrations, /health
│   │   ├── migrations.py       # Idempotent non-destructive schema & trigger migrations
│   │   ├── models.py           # User, Document, DocumentShare, AuditLog ORM models
│   │   ├── realtime.py         # Thread-safe WebSocket ConnectionManager per user ID
│   │   ├── schemas.py          # Pydantic request/response schemas with validation
│   │   ├── security.py         # bcrypt hashing & JWT creation/verification
│   │   └── routers/
│   │       ├── auth.py         # /auth/register, /auth/login, /auth/me
│   │       ├── documents.py    # Document upload, share, revoke, view, download, delete
│   │       ├── audit.py        # Audit log viewing, verification, and mutation blocking
│   │       └── ws.py           # Authenticated /ws endpoint for real-time revocation
│   ├── migrations/
│   │   ├── 001_security_hardening.sql
│   │   └── 002_timestamp_utc_plan.sql
│   ├── tests/
│   │   ├── test_realtime_revocation.py # Real-time WebSocket revocation & reconnect tests
│   │   └── test_security.py            # Automated 20+ security test suite
│   ├── uploads/                # Persistent document storage (UUID filenames, ignored in Git)
│   ├── .dockerignore
│   ├── .env.example
│   ├── Dockerfile
│   ├── requirements.txt
│   └── requirements-dev.txt
├── frontend/
│   ├── src/
│   │   ├── App.jsx             # Auth, dashboard stats, upload, my docs, shared with me, sharing & revocation
│   │   ├── AuditDashboard.jsx  # Tamper-evident audit viewer & chain integrity status
│   │   ├── DocumentViewer.jsx  # Same-tab secure document viewer with live revocation cleanup
│   │   ├── App.css
│   │   ├── index.css
│   │   └── main.jsx
│   ├── .dockerignore
│   ├── .env.example
│   ├── Dockerfile
│   ├── nginx.conf
│   └── package.json
├── .env.example                # Docker Compose environment template
├── .gitignore
├── deploy/
│   └── Caddyfile               # Production HTTPS reverse proxy config
├── docker-compose.yml
├── PROMPTS.md
├── README.md
└── THREATS.md
```

---

## Installation & Local Setup

### 1. Environment Configuration

Backend (`backend/.env` from `backend/.env.example`):
```bash
cp backend/.env.example backend/.env
```
Edit `backend/.env`:
- Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` for your PostgreSQL database.
- Set a strong random `JWT_SECRET_KEY` (at least 32 chars, e.g., `openssl rand -hex 32`).
- Set `CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173`.

Frontend (`frontend/.env` from `frontend/.env.example`):
```bash
cp frontend/.env.example frontend/.env
```

### 2. Database Setup (PostgreSQL)

Ensure PostgreSQL is running and the `trustvault` database exists:
```bash
sudo service postgresql start
psql -U postgres -c "CREATE DATABASE trustvault;"
```
On application startup (`lifespan` in `backend/app/main.py`), `Base.metadata.create_all` and `run_idempotent_migrations(engine)` automatically create missing tables, add new columns/indexes/constraints non-destructively, and install the `trg_audit_logs_immutable` append-only trigger. You can also run `backend/migrations/001_security_hardening.sql` directly via `psql`.

### 3. Backend Startup

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 4. Frontend Startup

```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

---

## API Documentation

### Authentication (`/auth`)
- `POST /auth/register` — Register a new account (`name`, `email`, `password` >= 8 chars). Role is always forced to `"user"`.
- `POST /auth/login` — Authenticate credentials, record `LOGIN` audit event, and issue HS256 JWT (`exp`, `iat`, `jti`, `type=access`).
- `GET /auth/me` — Return the authenticated user's profile.

### Documents (`/documents`)
- `POST /documents/upload` — Upload an allowed file (<= 10 MB, magic-byte & extension verified, UUID stored filename) and record `UPLOAD`.
- `GET /documents/my` (alias: `GET /documents/my-documents`) — List non-deleted documents owned by the current user with active share counts.
- `GET /documents/shared-with-me` — List non-deleted documents actively shared (`revoked_at IS NULL`) with the current user.
- `GET /documents/{document_id}/shares` — Owner/admin-only list of active shares for a document.
- `POST /documents/share` — Owner/admin-only sharing or permission update (`view` or `download`) by `recipient_email` or `shared_with_user_id`; records `SHARE`.
- `POST /documents/revoke` — Owner/admin-only immediate revocation (`revoked_at = NOW()`); records `REVOKE`.
- `GET /documents/view/{document_id}` — Authorized `owner`, `view`, or `download` access; records `VIEW`; streams inline with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- `GET /documents/download/{document_id}` — Authorized `owner` or `download` permission only (returns `403` for `view`-only); records `DOWNLOAD`; streams as attachment with `Cache-Control: no-store`.
- `DELETE /documents/{document_id}` — Owner/admin-only soft delete (`deleted_at = NOW()`), revokes active shares, unlinks file from disk, and records `DELETE` while keeping `audit_logs` foreign keys valid.
- `GET /documents/access-check/{document_id}` — Real-time DB authorization check.

### Audit (`/audit`)
- `GET /audit/logs` (optional `?document_id=<id>`) — Returns audit events to `admin` (all logs) or document owners (logs for their owned documents). Returns `403` to unauthorized users.
- `GET /audit/verify` — Admin-only full SHA-256 hash chain verification (`valid`, `total_records`, `invalid_records`, `checked_at`).
- `GET /audit/status` — Authorized owner/admin chain integrity status check.
- `PUT`/`PATCH`/`DELETE /audit/logs` and `/audit/logs/{log_id}` — Explicitly rejected with `403 Forbidden`.

### Real-Time Revocation (`/ws`)
- `WS /ws` — Authenticated WebSocket endpoint. Expects first frame `{"type": "AUTH", "token": "<JWT>"}`, validates the JWT and database user, registers the socket by `user_id`, supports `PING`/`PONG` keep-alive, and pushes `{"type": "DOCUMENT_ACCESS_REVOKED", "document_id": <id>}` immediately after a `REVOKE` or `DELETE` commits to PostgreSQL.

---

## Security Mechanisms

1. **Zero-Trust Backend Authorization**: Every request resolves identity from a signed JWT (`sub`) and checks DB ownership or `DocumentShare.revoked_at IS NULL` in PostgreSQL.
2. **Immediate Revocation**: Revocation sets `revoked_at = NOW()` in the database, and `view`/`download` responses include `Cache-Control: no-store, no-cache, must-revalidate, private`.
3. **Permission Separation**: `VIEW` allows `/documents/view/{id}` only; `/documents/download/{id}` strictly checks `share.permission == "download"` on the backend.
4. **Upload & Path Traversal Hardening**: Rejects `/`, `\`, `..`, and null bytes in filenames; validates extension allowlist + magic bytes (`415`); enforces 10 MB limit (`413`); stores files using UUID filenames inside resolved `UPLOAD_DIR` verified with `is_relative_to`.
5. **Tamper-Evident Audit Chain**: Each `AuditLog` hashes `{actor_user_id, document_id, target_user_id, action, details, created_at, previous_hash}` with SHA-256, serialized via `pg_advisory_xact_lock` + `threading.RLock`, and protected in PostgreSQL by `trg_audit_logs_immutable` (`BEFORE UPDATE OR DELETE`). Note: a privileged PostgreSQL superuser can still alter triggers or rewrite the table, which is why `verify_audit_chain` is provided for independent verification and `001_security_hardening.sql` includes a restricted DB role template.

---

## Testing Instructions

Install test dependencies (`pytest`, `httpx`) or run with system packages:
```bash
cd backend
PYTHONPATH=/home/satan/mineproject/trustvault/backend:/usr/lib/python3/dist-packages \
  ./venv/bin/python -m pytest tests/test_security.py -v
```

Frontend lint and build verification:
```bash
cd frontend
npm run lint
npm run build
```

---

## Deployment Instructions

1. Copy `.env.example` in the project root to `.env` (for Docker Compose) and fill in strong production values:
   - `ENVIRONMENT=production`
   - Strong `DB_PASSWORD`
   - Strong `JWT_SECRET_KEY` (`openssl rand -hex 32`)
   - Exact production `CORS_ORIGINS` (e.g., `https://trustvault.example.com`)
2. Launch with Docker Compose behind an HTTPS reverse proxy (see `deploy/Caddyfile` for Caddy TLS termination, or configure Nginx/Certbot):
   ```bash
   docker compose up -d --build
   ```
3. Persistent Docker volumes `postgres_data` and `uploads_data` preserve PostgreSQL data and uploaded files across restarts.
4. Apply the restricted database role snippet in `backend/migrations/001_security_hardening.sql` so the runtime database user has `SELECT, INSERT` only on `audit_logs` (no `UPDATE`, `DELETE`, or `TRUNCATE`).
