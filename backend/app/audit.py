import hashlib
import hmac
import json
import logging
import threading
from datetime import datetime, timezone

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models import AuditLog

logger = logging.getLogger("trustvault.audit")

VALID_AUDIT_ACTIONS = {
    "LOGIN",
    "UPLOAD",
    "SHARE",
    "REVOKE",
    "VIEW",
    "DOWNLOAD",
    "DELETE",
}

_AUDIT_WRITE_LOCK = threading.RLock()
_PG_AUDIT_LOCK_KEY = 982451653


def _normalize_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def generate_event_hash(
    actor_user_id,
    document_id,
    target_user_id,
    action,
    details,
    created_at,
    previous_hash,
) -> str:
    normalized_ts = _normalize_utc(created_at).isoformat()
    normalized_details = details if details is not None else {}

    event_data = {
        "actor_user_id": actor_user_id,
        "document_id": document_id,
        "target_user_id": target_user_id,
        "action": action,
        "details": normalized_details,
        "created_at": normalized_ts,
        "previous_hash": previous_hash,
    }

    serialized_data = json.dumps(
        event_data,
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )

    return hashlib.sha256(serialized_data.encode("utf-8")).hexdigest()


def _acquire_db_audit_lock(db: Session) -> None:
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        db.execute(
            text("SELECT pg_advisory_xact_lock(:lock_key)"),
            {"lock_key": _PG_AUDIT_LOCK_KEY},
        )


def record_audit_event(
    db: Session,
    actor_user_id: int,
    action: str,
    document_id: int = None,
    target_user_id: int = None,
    details: dict = None,
    commit: bool = True,
) -> AuditLog:
    if action not in VALID_AUDIT_ACTIONS:
        raise ValueError(f"Invalid audit action: {action}")

    with _AUDIT_WRITE_LOCK:
        try:
            _acquire_db_audit_lock(db)

            last_log = (
                db.query(AuditLog)
                .order_by(AuditLog.id.desc())
                .first()
            )

            previous_hash = last_log.event_hash if last_log else "GENESIS"
            created_at = datetime.now(timezone.utc)
            normalized_details = details if details is not None else {}

            event_hash = generate_event_hash(
                actor_user_id=actor_user_id,
                document_id=document_id,
                target_user_id=target_user_id,
                action=action,
                details=normalized_details,
                created_at=created_at,
                previous_hash=previous_hash,
            )

            audit_record = AuditLog(
                actor_user_id=actor_user_id,
                document_id=document_id,
                target_user_id=target_user_id,
                action=action,
                details=normalized_details,
                created_at=created_at,
                previous_hash=previous_hash,
                event_hash=event_hash,
            )

            db.add(audit_record)
            if commit:
                db.commit()
                db.refresh(audit_record)
            else:
                db.flush()

            return audit_record

        except Exception:
            if commit:
                db.rollback()
            raise


def verify_audit_chain(db: Session) -> dict:
    logs = (
        db.query(AuditLog)
        .order_by(AuditLog.id.asc())
        .all()
    )

    expected_previous_hash = "GENESIS"
    previous_timestamp = None
    invalid_records = []

    for log in logs:
        if log.previous_hash != expected_previous_hash:
            invalid_records.append(
                {
                    "id": log.id,
                    "problem": "Previous hash mismatch",
                }
            )

        current_ts = _normalize_utc(log.created_at)
        if previous_timestamp is not None and current_ts < previous_timestamp:
            invalid_records.append(
                {
                    "id": log.id,
                    "problem": "Timestamp ordering anomaly",
                }
            )

        calculated_hash = generate_event_hash(
            actor_user_id=log.actor_user_id,
            document_id=log.document_id,
            target_user_id=log.target_user_id,
            action=log.action,
            details=log.details,
            created_at=log.created_at,
            previous_hash=log.previous_hash,
        )

        if not hmac.compare_digest(calculated_hash, log.event_hash):
            logger.warning("Audit hash mismatch detected on record id=%s", log.id)
            invalid_records.append(
                {
                    "id": log.id,
                    "problem": "Event hash mismatch",
                }
            )

        expected_previous_hash = log.event_hash
        previous_timestamp = current_ts

    return {
        "valid": len(invalid_records) == 0,
        "total_records": len(logs),
        "invalid_records": invalid_records,
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }


def ensure_audit_immutability_triggers(engine) -> None:
    """
    Create PostgreSQL append-only triggers on audit_logs so UPDATE and DELETE
    statements are rejected at the database level.
    """
    if engine.dialect.name != "postgresql":
        return

    trigger_sql = """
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
    """
    with engine.begin() as conn:
        conn.execute(text(trigger_sql))
