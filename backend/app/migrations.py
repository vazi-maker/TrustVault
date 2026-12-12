import logging

from sqlalchemy import inspect, text

from app.audit import ensure_audit_immutability_triggers

logger = logging.getLogger("trustvault.migrations")


def run_idempotent_migrations(engine) -> None:
    """
    Safely upgrade an existing PostgreSQL or SQLite schema in-place without
    dropping tables or deleting existing records.
    """
    inspector = inspect(engine)
    dialect = engine.dialect.name
    tables = set(inspector.get_table_names())

    if "documents" in tables:
        doc_cols = {col["name"] for col in inspector.get_columns("documents")}
        with engine.begin() as conn:
            if "file_size" not in doc_cols:
                conn.execute(
                    text("ALTER TABLE documents ADD COLUMN file_size INTEGER")
                )
            if "content_type" not in doc_cols:
                conn.execute(
                    text(
                        "ALTER TABLE documents ADD COLUMN content_type VARCHAR(120)"
                    )
                )
            if "deleted_at" not in doc_cols:
                col_type = (
                    "TIMESTAMP WITH TIME ZONE"
                    if dialect == "postgresql"
                    else "DATETIME"
                )
                conn.execute(
                    text(
                        f"ALTER TABLE documents ADD COLUMN deleted_at {col_type}"
                    )
                )

    if dialect == "postgresql":
        _apply_postgres_constraints_and_indexes(engine, tables)

    ensure_audit_immutability_triggers(engine)


def _apply_postgres_constraints_and_indexes(engine, tables: set[str]) -> None:
    statements = []

    if "documents" in tables:
        statements.extend(
            [
                "CREATE INDEX IF NOT EXISTS ix_documents_owner_id ON documents (owner_id)",
                "CREATE INDEX IF NOT EXISTS ix_documents_deleted_at ON documents (deleted_at)",
            ]
        )

    if "document_shares" in tables:
        statements.extend(
            [
                "CREATE INDEX IF NOT EXISTS ix_document_shares_document_id ON document_shares (document_id)",
                "CREATE INDEX IF NOT EXISTS ix_document_shares_shared_with_user_id ON document_shares (shared_with_user_id)",
                "CREATE INDEX IF NOT EXISTS ix_document_shares_revoked_at ON document_shares (revoked_at)",
                "CREATE INDEX IF NOT EXISTS ix_document_shares_doc_user_revoked ON document_shares (document_id, shared_with_user_id, revoked_at)",
                """
                DO $$
                BEGIN
                    ALTER TABLE document_shares
                    ADD CONSTRAINT ck_document_shares_permission
                    CHECK (permission IN ('view', 'download'));
                EXCEPTION
                    WHEN duplicate_object THEN NULL;
                END $$;
                """,
            ]
        )

    if "users" in tables:
        statements.append(
            """
            DO $$
            BEGIN
                ALTER TABLE users
                ADD CONSTRAINT ck_users_role
                CHECK (role IN ('user', 'admin'));
            EXCEPTION
                WHEN duplicate_object THEN NULL;
            END $$;
            """
        )

    if "audit_logs" in tables:
        statements.extend(
            [
                "CREATE INDEX IF NOT EXISTS ix_audit_logs_actor_user_id ON audit_logs (actor_user_id)",
                "CREATE INDEX IF NOT EXISTS ix_audit_logs_document_id ON audit_logs (document_id)",
                "CREATE INDEX IF NOT EXISTS ix_audit_logs_target_user_id ON audit_logs (target_user_id)",
                "CREATE INDEX IF NOT EXISTS ix_audit_logs_action ON audit_logs (action)",
                "CREATE INDEX IF NOT EXISTS ix_audit_logs_created_at ON audit_logs (created_at)",
                """
                DO $$
                BEGIN
                    ALTER TABLE audit_logs
                    ADD CONSTRAINT ck_audit_logs_action
                    CHECK (action IN ('LOGIN', 'UPLOAD', 'SHARE', 'REVOKE', 'VIEW', 'DOWNLOAD', 'DELETE'));
                EXCEPTION
                    WHEN duplicate_object THEN NULL;
                END $$;
                """,
            ]
        )

    with engine.begin() as conn:
        for stmt in statements:
            conn.execute(text(stmt))

    # Partial unique index for active shares (kept separate in case legacy duplicates exist)
    if "document_shares" in tables:
        try:
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "CREATE UNIQUE INDEX IF NOT EXISTS uq_document_shares_active "
                        "ON document_shares (document_id, shared_with_user_id) "
                        "WHERE revoked_at IS NULL"
                    )
                )
        except Exception as exc:
            logger.warning(
                "Could not create unique active share index uq_document_shares_active: %s",
                exc,
            )
