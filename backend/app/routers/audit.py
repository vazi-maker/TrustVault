from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.audit import verify_audit_chain
from app.database import get_db
from app.dependencies import get_current_user, require_admin
from app.models import AuditLog, Document, User

router = APIRouter(
    prefix="/audit",
    tags=["Audit Dashboard"],
)


def _user_owns_any_document(db: Session, user_id: int) -> bool:
    return (
        db.query(Document.id)
        .filter(Document.owner_id == user_id)
        .first()
        is not None
    )


def _serialize_audit_log(log: AuditLog) -> dict:
    return {
        "id": log.id,
        "actor_user_id": log.actor_user_id,
        "actor_name": log.actor.name if log.actor else None,
        "actor_email": log.actor.email if log.actor else None,
        "document_id": log.document_id,
        "document_filename": (
            log.document.original_filename if log.document else None
        ),
        "target_user_id": log.target_user_id,
        "target_user_email": (
            log.target_user.email if log.target_user else None
        ),
        "action": log.action,
        "details": log.details,
        "created_at": log.created_at,
        "previous_hash": log.previous_hash,
        "event_hash": log.event_hash,
    }


@router.get("/logs")
def get_audit_logs(
    document_id: Optional[int] = Query(default=None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(AuditLog)

    if document_id is not None:
        doc = db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Document not found",
            )
        if current_user.role != "admin" and doc.owner_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the document owner or administrator can access these audit logs",
            )
        logs = (
            query.filter(AuditLog.document_id == document_id)
            .order_by(AuditLog.id.desc())
            .all()
        )
        return [_serialize_audit_log(log) for log in logs]

    if current_user.role == "admin":
        logs = query.order_by(AuditLog.id.desc()).all()
        return [_serialize_audit_log(log) for log in logs]

    if not _user_owns_any_document(db, current_user.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only document owners or administrators can access audit logs",
        )

    logs = (
        query.join(Document, AuditLog.document_id == Document.id)
        .filter(Document.owner_id == current_user.id)
        .order_by(AuditLog.id.desc())
        .all()
    )

    return [_serialize_audit_log(log) for log in logs]


@router.get("/verify")
def verify_audit_logs(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    return verify_audit_chain(db)


@router.get("/status")
def get_audit_chain_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Allow administrators and document owners to check chain integrity status
    without exposing other users' record metadata to non-admins.
    """
    if current_user.role != "admin" and not _user_owns_any_document(
        db, current_user.id
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only document owners or administrators can check audit chain status",
        )

    result = verify_audit_chain(db)
    if current_user.role == "admin":
        return result

    return {
        "valid": result["valid"],
        "total_records": result["total_records"],
        "invalid_count": len(result["invalid_records"]),
        "checked_at": result["checked_at"],
    }


def _reject_audit_mutation():
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Audit logs are append-only and cannot be modified or deleted",
    )


@router.put("/logs")
@router.patch("/logs")
@router.delete("/logs")
def reject_bulk_audit_mutation(
    current_user: User = Depends(get_current_user),
):
    _reject_audit_mutation()


@router.put("/logs/{log_id}")
@router.patch("/logs/{log_id}")
@router.delete("/logs/{log_id}")
def reject_single_audit_mutation(
    log_id: int,
    current_user: User = Depends(get_current_user),
):
    _reject_audit_mutation()
