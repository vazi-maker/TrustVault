-- TrustVault Non-Destructive Schema Hardening & Append-Only Audit Migration
-- Safe to run multiple times against an existing PostgreSQL database.

BEGIN;

-- 1. Documents metadata & soft-delete support (preserves audit_logs FK integrity)
ALTER TABLE documents ADD COLUMN IF NOT EXISTS file_size INTEGER;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS content_type VARCHAR(120);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS ix_documents_owner_id ON documents (owner_id);
CREATE INDEX IF NOT EXISTS ix_documents_deleted_at ON documents (deleted_at);

-- 2. Share constraints and lookup indexes
CREATE INDEX IF NOT EXISTS ix_document_shares_document_id ON document_shares (document_id);
CREATE INDEX IF NOT EXISTS ix_document_shares_shared_with_user_id ON document_shares (shared_with_user_id);
CREATE INDEX IF NOT EXISTS ix_document_shares_revoked_at ON document_shares (revoked_at);
CREATE INDEX IF NOT EXISTS ix_document_shares_doc_user_revoked
    ON document_shares (document_id, shared_with_user_id, revoked_at);

CREATE UNIQUE INDEX IF NOT EXISTS uq_document_shares_active
    ON document_shares (document_id, shared_with_user_id)
    WHERE revoked_at IS NULL;

DO $$
BEGIN
    ALTER TABLE document_shares
    ADD CONSTRAINT ck_document_shares_permission
    CHECK (permission IN ('view', 'download'));
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- 3. User role constraint
DO $$
BEGIN
    ALTER TABLE users
    ADD CONSTRAINT ck_users_role
    CHECK (role IN ('user', 'admin'));
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- 4. Audit log constraints, indexes, and append-only trigger
CREATE INDEX IF NOT EXISTS ix_audit_logs_actor_user_id ON audit_logs (actor_user_id);
CREATE INDEX IF NOT EXISTS ix_audit_logs_document_id ON audit_logs (document_id);
CREATE INDEX IF NOT EXISTS ix_audit_logs_target_user_id ON audit_logs (target_user_id);
CREATE INDEX IF NOT EXISTS ix_audit_logs_action ON audit_logs (action);
CREATE INDEX IF NOT EXISTS ix_audit_logs_created_at ON audit_logs (created_at);

DO $$
BEGIN
    ALTER TABLE audit_logs
    ADD CONSTRAINT ck_audit_logs_action
    CHECK (action IN ('LOGIN', 'UPLOAD', 'SHARE', 'REVOKE', 'VIEW', 'DOWNLOAD', 'DELETE'));
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION prevent_audit_log_modification()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only: % operations are prohibited', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_log_modification();

COMMIT;

-- Optional Production Role Hardening (run as PostgreSQL superuser):
-- Create a dedicated application role that has SELECT/INSERT only on audit_logs
-- and cannot ALTER/DROP triggers or tables.
--
-- CREATE ROLE trustvault_app LOGIN PASSWORD 'REPLACE_WITH_STRONG_PASSWORD';
-- GRANT SELECT, INSERT, UPDATE, DELETE ON users, documents, document_shares TO trustvault_app;
-- GRANT SELECT, INSERT ON audit_logs TO trustvault_app;
-- GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO trustvault_app;
-- REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM trustvault_app;
