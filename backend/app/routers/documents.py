import logging
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Optional

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse
from pydantic import BaseModel, EmailStr, model_validator
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.audit import record_audit_event, verify_audit_chain
from app.database import get_db, settings
from app.dependencies import get_current_user, require_admin
from app.models import Document, DocumentShare, User
from app.realtime import connection_manager

logger = logging.getLogger("trustvault.documents")

router = APIRouter(
    prefix="/documents",
    tags=["Documents"],
)

UPLOAD_DIR = (
    Path(settings.UPLOAD_DIR).resolve()
    if settings.UPLOAD_DIR
    else (Path(__file__).resolve().parents[2] / "uploads").resolve()
)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

MAX_FILE_SIZE = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
CHUNK_SIZE = 1024 * 1024

ALLOWED_MIME_BY_EXTENSION = {
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".csv": "text/csv",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
}

NO_CACHE_SECURITY_HEADERS = {
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    "Pragma": "no-cache",
    "Expires": "0",
    "X-Content-Type-Options": "nosniff",
}


def _validate_and_sanitize_filename(raw_filename: str) -> str:
    if not raw_filename or not raw_filename.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Filename is required",
        )

    if "\x00" in raw_filename or "/" in raw_filename or "\\" in raw_filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid filename: path separators and null bytes are not allowed",
        )

    cleaned = raw_filename.strip()
    if cleaned in (".", "..") or ".." in Path(cleaned).parts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid filename",
        )

    # Strip control characters and double quotes
    cleaned = re.sub(r'[\x00-\x1f\x7f"]', "", cleaned)
    if not cleaned or len(cleaned) > 255:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid filename length",
        )

    return cleaned


def _validate_magic_bytes(extension: str, header_bytes: bytes) -> bool:
    if extension == ".pdf":
        return header_bytes.startswith(b"%PDF-")
    if extension == ".png":
        return header_bytes.startswith(b"\x89PNG\r\n\x1a\n")
    if extension in (".jpg", ".jpeg"):
        return header_bytes.startswith(b"\xff\xd8\xff")
    if extension == ".gif":
        return header_bytes.startswith((b"GIF87a", b"GIF89a"))
    if extension == ".webp":
        return (
            len(header_bytes) >= 12
            and header_bytes[:4] == b"RIFF"
            and header_bytes[8:12] == b"WEBP"
        )
    if extension in (".docx", ".xlsx", ".pptx"):
        return header_bytes.startswith((b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08"))
    if extension in (".doc", ".xls", ".ppt"):
        return header_bytes.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
    if extension in (".txt", ".csv"):
        if b"\x00" in header_bytes:
            return False
        # Trim up to 3 trailing bytes in case a multi-byte UTF-8 sequence was cut at the slice boundary
        for trim in range(4):
            candidate = header_bytes[: len(header_bytes) - trim] if trim else header_bytes
            try:
                candidate.decode("utf-8")
                return True
            except UnicodeDecodeError:
                continue
        return False
    return False


def create_required_audit(
    db: Session,
    actor_user_id: int,
    action: str,
    document_id: int = None,
    target_user_id: int = None,
    details: dict = None,
    commit: bool = True,
):
    return record_audit_event(
        db=db,
        actor_user_id=actor_user_id,
        document_id=document_id,
        target_user_id=target_user_id,
        action=action,
        details=details or {},
        commit=commit,
    )


def get_authorized_document(
    document_id: int,
    current_user: User,
    db: Session,
):
    """
    G1/G2: Verify document exists (not deleted) and current user is either
    the owner or has an active (revoked_at IS NULL) share in the database.
    """
    document = (
        db.query(Document)
        .filter(
            Document.id == document_id,
            Document.deleted_at.is_(None),
        )
        .first()
    )

    if not document:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found",
        )

    if document.owner_id == current_user.id:
        return document, None

    share = (
        db.query(DocumentShare)
        .filter(
            DocumentShare.document_id == document_id,
            DocumentShare.shared_with_user_id == current_user.id,
            DocumentShare.revoked_at.is_(None),
        )
        .order_by(DocumentShare.id.desc())
        .first()
    )

    if not share:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied",
        )

    return document, share


def _ensure_owner_or_admin(document: Document, current_user: User, detail: str) -> None:
    if document.owner_id != current_user.id and current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=detail,
        )


def get_safe_file_path(document: Document) -> Path:
    """
    Prevent path traversal and access outside UPLOAD_DIR.
    """
    try:
        file_path = Path(document.file_path).resolve(strict=True)
        if not file_path.is_relative_to(UPLOAD_DIR):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid document storage path",
            )
        if not file_path.is_file():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Document file not found",
            )
        return file_path
    except FileNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document file not found",
        )


# ==========================================
# UPLOAD DOCUMENT
# ==========================================

@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    original_filename = _validate_and_sanitize_filename(file.filename or "")
    extension = Path(original_filename).suffix.lower()

    if extension not in ALLOWED_MIME_BY_EXTENSION:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=(
                f"Unsupported file type '{extension or 'unknown'}'. "
                f"Allowed types: {', '.join(sorted(ALLOWED_MIME_BY_EXTENSION))}"
            ),
        )

    stored_filename = f"{uuid.uuid4().hex}{extension}"
    file_path = (UPLOAD_DIR / stored_filename).resolve()

    if not file_path.is_relative_to(UPLOAD_DIR):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid storage path",
        )

    total_size = 0
    first_chunk_checked = False

    try:
        with file_path.open("wb") as destination:
            while True:
                chunk = await file.read(CHUNK_SIZE)
                if not chunk:
                    break

                if not first_chunk_checked:
                    first_chunk_checked = True
                    if not _validate_magic_bytes(extension, chunk[:64]):
                        raise HTTPException(
                            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                            detail="File content does not match the allowed file format",
                        )

                total_size += len(chunk)
                if total_size > MAX_FILE_SIZE:
                    raise HTTPException(
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        detail=f"File size must not exceed {settings.MAX_UPLOAD_SIZE_MB} MB",
                    )

                destination.write(chunk)

        if total_size == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="File is empty",
            )

        content_type = ALLOWED_MIME_BY_EXTENSION[extension]

        document = Document(
            original_filename=original_filename,
            stored_filename=stored_filename,
            file_path=str(file_path),
            file_size=total_size,
            content_type=content_type,
            owner_id=current_user.id,
        )

        db.add(document)
        db.flush()

        create_required_audit(
            db=db,
            actor_user_id=current_user.id,
            document_id=document.id,
            action="UPLOAD",
            details={
                "filename": original_filename,
                "size": total_size,
                "content_type": content_type,
            },
            commit=True,
        )

        db.refresh(document)

        return {
            "message": "Document uploaded successfully",
            "document_id": document.id,
            "filename": document.original_filename,
            "file_size": document.file_size,
            "content_type": document.content_type,
            "owner_id": document.owner_id,
            "uploaded_at": document.uploaded_at,
        }

    except HTTPException:
        db.rollback()
        if file_path.exists():
            file_path.unlink()
        raise

    except Exception:
        db.rollback()
        if file_path.exists():
            file_path.unlink()
        logger.exception("Document upload or audit recording failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Document upload or audit recording failed",
        )

    finally:
        await file.close()


# ==========================================
# GET MY DOCUMENTS
# ==========================================

def _fetch_owned_documents(db: Session, current_user: User) -> list[dict]:
    documents = (
        db.query(Document)
        .filter(
            Document.owner_id == current_user.id,
            Document.deleted_at.is_(None),
        )
        .order_by(Document.id.desc())
        .all()
    )

    doc_ids = [doc.id for doc in documents]
    share_counts = {}
    if doc_ids:
        rows = (
            db.query(DocumentShare.document_id, func.count(DocumentShare.id))
            .filter(
                DocumentShare.document_id.in_(doc_ids),
                DocumentShare.revoked_at.is_(None),
            )
            .group_by(DocumentShare.document_id)
            .all()
        )
        share_counts = {doc_id: count for doc_id, count in rows}

    return [
        {
            "id": doc.id,
            "filename": doc.original_filename,
            "file_size": doc.file_size,
            "content_type": doc.content_type,
            "uploaded_at": doc.uploaded_at,
            "active_share_count": share_counts.get(doc.id, 0),
        }
        for doc in documents
    ]


@router.get("/my")
def get_my_documents(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _fetch_owned_documents(db, current_user)


@router.get("/my-documents")
def get_my_documents_alias(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _fetch_owned_documents(db, current_user)


# ==========================================
# SHARE / REVOKE REQUEST MODELS
# ==========================================

class ShareDocumentRequest(BaseModel):
    document_id: int
    shared_with_user_id: Optional[int] = None
    recipient_email: Optional[EmailStr] = None
    permission: Literal["view", "download"] = "view"

    @model_validator(mode="after")
    def check_recipient_provided(self):
        if self.shared_with_user_id is None and self.recipient_email is None:
            raise ValueError(
                "Either shared_with_user_id or recipient_email must be provided"
            )
        return self


class RevokeDocumentRequest(BaseModel):
    document_id: int
    shared_with_user_id: Optional[int] = None
    recipient_email: Optional[EmailStr] = None
    permission: Optional[Literal["view", "download"]] = None

    @model_validator(mode="after")
    def check_recipient_provided(self):
        if self.shared_with_user_id is None and self.recipient_email is None:
            raise ValueError(
                "Either shared_with_user_id or recipient_email must be provided"
            )
        return self


def _resolve_recipient_user(
    db: Session,
    shared_with_user_id: Optional[int],
    recipient_email: Optional[EmailStr],
) -> User:
    recipient_by_id = None
    recipient_by_email = None

    if shared_with_user_id is not None:
        recipient_by_id = (
            db.query(User).filter(User.id == shared_with_user_id).first()
        )
        if not recipient_by_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Recipient user not found",
            )

    if recipient_email is not None:
        normalized_email = str(recipient_email).strip().lower()
        recipient_by_email = (
            db.query(User).filter(User.email == normalized_email).first()
        )
        if not recipient_by_email:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Recipient user not found",
            )

    if (
        recipient_by_id is not None
        and recipient_by_email is not None
        and recipient_by_id.id != recipient_by_email.id
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="shared_with_user_id and recipient_email refer to different users",
        )

    return recipient_by_id or recipient_by_email


# ==========================================
# LIST DOCUMENT SHARES (OWNER / ADMIN ONLY)
# ==========================================

@router.get("/{document_id}/shares")
def get_document_shares(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    document = (
        db.query(Document)
        .filter(
            Document.id == document_id,
            Document.deleted_at.is_(None),
        )
        .first()
    )
    if not document:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found",
        )

    _ensure_owner_or_admin(
        document,
        current_user,
        "Only the owner or administrator can view document sharing status",
    )

    shares = (
        db.query(DocumentShare, User)
        .join(User, User.id == DocumentShare.shared_with_user_id)
        .filter(
            DocumentShare.document_id == document_id,
            DocumentShare.revoked_at.is_(None),
        )
        .order_by(DocumentShare.created_at.desc())
        .all()
    )

    return [
        {
            "share_id": share.id,
            "document_id": share.document_id,
            "shared_with_user_id": recipient.id,
            "recipient_name": recipient.name,
            "recipient_email": recipient.email,
            "permission": share.permission,
            "created_at": share.created_at,
        }
        for share, recipient in shares
    ]


# ==========================================
# SHARE DOCUMENT
# ==========================================

@router.post("/share")
def share_document(
    request: ShareDocumentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        document = (
            db.query(Document)
            .filter(
                Document.id == request.document_id,
                Document.deleted_at.is_(None),
            )
            .first()
        )

        if not document:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Document not found",
            )

        _ensure_owner_or_admin(
            document,
            current_user,
            "Only the owner can share this document",
        )

        recipient = _resolve_recipient_user(
            db,
            request.shared_with_user_id,
            request.recipient_email,
        )

        if recipient.id == document.owner_id or recipient.id == current_user.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot share a document with its owner",
            )

        existing_share = (
            db.query(DocumentShare)
            .filter(
                DocumentShare.document_id == request.document_id,
                DocumentShare.shared_with_user_id == recipient.id,
                DocumentShare.revoked_at.is_(None),
            )
            .first()
        )

        if existing_share:
            previous_permission = existing_share.permission
            existing_share.permission = request.permission
            db.flush()

            create_required_audit(
                db=db,
                actor_user_id=current_user.id,
                document_id=document.id,
                target_user_id=recipient.id,
                action="SHARE",
                details={
                    "filename": document.original_filename,
                    "previous_permission": previous_permission,
                    "permission": request.permission,
                    "recipient_email": recipient.email,
                    "operation": "PERMISSION_UPDATE",
                },
                commit=True,
            )

            db.refresh(existing_share)

            connection_manager.notify_user_sync(
                recipient.id,
                {
                    "type": "DOCUMENT_SHARE_UPDATED",
                    "document_id": existing_share.document_id,
                    "permission": existing_share.permission,
                },
            )

            return {
                "message": "Existing sharing permission updated",
                "share_id": existing_share.id,
                "document_id": existing_share.document_id,
                "shared_with_user_id": existing_share.shared_with_user_id,
                "recipient_email": recipient.email,
                "permission": existing_share.permission,
            }

        new_share = DocumentShare(
            document_id=request.document_id,
            shared_with_user_id=recipient.id,
            permission=request.permission,
        )

        db.add(new_share)
        db.flush()

        create_required_audit(
            db=db,
            actor_user_id=current_user.id,
            document_id=document.id,
            target_user_id=recipient.id,
            action="SHARE",
            details={
                "filename": document.original_filename,
                "permission": request.permission,
                "recipient_email": recipient.email,
            },
            commit=True,
        )

        db.refresh(new_share)

        connection_manager.notify_user_sync(
            recipient.id,
            {
                "type": "DOCUMENT_SHARE_UPDATED",
                "document_id": new_share.document_id,
                "permission": new_share.permission,
            },
        )

        return {
            "message": "Document shared successfully",
            "share_id": new_share.id,
            "document_id": new_share.document_id,
            "shared_with_user_id": new_share.shared_with_user_id,
            "recipient_email": recipient.email,
            "permission": new_share.permission,
        }

    except HTTPException:
        db.rollback()
        raise

    except Exception:
        db.rollback()
        logger.exception("Document sharing or audit recording failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Document sharing or audit recording failed",
        )


# ==========================================
# VIEW DOCUMENT
# ==========================================

@router.get("/view/{document_id}")
def view_document(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    document, share = get_authorized_document(
        document_id,
        current_user,
        db,
    )

    file_path = get_safe_file_path(document)

    try:
        create_required_audit(
            db=db,
            actor_user_id=current_user.id,
            document_id=document.id,
            action="VIEW",
            details={
                "filename": document.original_filename,
                "access_type": "owner" if share is None else share.permission,
            },
            commit=True,
        )
    except Exception:
        db.rollback()
        logger.exception("Unable to record document view audit event")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to record document view",
        )

    extension = Path(document.original_filename).suffix.lower()
    media_type = (
        document.content_type
        or ALLOWED_MIME_BY_EXTENSION.get(extension)
        or "application/octet-stream"
    )

    return FileResponse(
        path=str(file_path),
        filename=document.original_filename,
        media_type=media_type,
        content_disposition_type="inline",
        headers=NO_CACHE_SECURITY_HEADERS,
    )


# ==========================================
# DOWNLOAD DOCUMENT
# ==========================================

@router.get("/download/{document_id}")
def download_document(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    document, share = get_authorized_document(
        document_id,
        current_user,
        db,
    )

    # G3: Enforce download permission on backend
    if share is not None and share.permission != "download":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have download permission",
        )

    file_path = get_safe_file_path(document)

    try:
        create_required_audit(
            db=db,
            actor_user_id=current_user.id,
            document_id=document.id,
            action="DOWNLOAD",
            details={
                "filename": document.original_filename,
                "access_type": "owner" if share is None else share.permission,
            },
            commit=True,
        )
    except Exception:
        db.rollback()
        logger.exception("Unable to record document download audit event")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to record document download",
        )

    extension = Path(document.original_filename).suffix.lower()
    media_type = (
        document.content_type
        or ALLOWED_MIME_BY_EXTENSION.get(extension)
        or "application/octet-stream"
    )

    return FileResponse(
        path=str(file_path),
        filename=document.original_filename,
        media_type=media_type,
        content_disposition_type="attachment",
        headers=NO_CACHE_SECURITY_HEADERS,
    )


# ==========================================
# REVOKE DOCUMENT ACCESS
# ==========================================

@router.post("/revoke")
def revoke_document_access(
    request: RevokeDocumentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        document = (
            db.query(Document)
            .filter(
                Document.id == request.document_id,
                Document.deleted_at.is_(None),
            )
            .first()
        )

        if not document:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Document not found",
            )

        _ensure_owner_or_admin(
            document,
            current_user,
            "Only the owner can revoke access",
        )

        recipient = _resolve_recipient_user(
            db,
            request.shared_with_user_id,
            request.recipient_email,
        )

        share = (
            db.query(DocumentShare)
            .filter(
                DocumentShare.document_id == request.document_id,
                DocumentShare.shared_with_user_id == recipient.id,
                DocumentShare.revoked_at.is_(None),
            )
            .first()
        )

        if not share:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Active sharing record not found",
            )

        previous_permission = share.permission
        share.revoked_at = datetime.now(timezone.utc)
        db.flush()

        create_required_audit(
            db=db,
            actor_user_id=current_user.id,
            document_id=document.id,
            target_user_id=recipient.id,
            action="REVOKE",
            details={
                "filename": document.original_filename,
                "permission": previous_permission,
                "recipient_email": recipient.email,
            },
            commit=True,
        )

        # Notify affected recipient only AFTER PostgreSQL commit succeeds
        connection_manager.notify_user_sync(
            recipient.id,
            {
                "type": "DOCUMENT_ACCESS_REVOKED",
                "document_id": document.id,
                "reason": "Access revoked by the document owner.",
            },
        )

        return {
            "message": "Document access revoked successfully",
            "document_id": share.document_id,
            "shared_with_user_id": share.shared_with_user_id,
            "recipient_email": recipient.email,
            "revoked": True,
        }

    except HTTPException:
        db.rollback()
        raise

    except Exception:
        db.rollback()
        logger.exception("Document revocation or audit recording failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Document revocation or audit recording failed",
        )


# ==========================================
# DELETE DOCUMENT (OWNER / ADMIN ONLY)
# ==========================================

@router.delete("/{document_id}")
def delete_document(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        document = (
            db.query(Document)
            .filter(
                Document.id == document_id,
                Document.deleted_at.is_(None),
            )
            .first()
        )

        if not document:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Document not found",
            )

        _ensure_owner_or_admin(
            document,
            current_user,
            "Only the owner can delete this document",
        )

        now = datetime.now(timezone.utc)

        # Revoke all active shares immediately
        active_shares = (
            db.query(DocumentShare)
            .filter(
                DocumentShare.document_id == document.id,
                DocumentShare.revoked_at.is_(None),
            )
            .all()
        )
        for share in active_shares:
            share.revoked_at = now

        # Soft-delete document record to preserve audit_logs FK integrity
        document.deleted_at = now
        db.flush()

        create_required_audit(
            db=db,
            actor_user_id=current_user.id,
            document_id=document.id,
            action="DELETE",
            details={
                "filename": document.original_filename,
                "revoked_shares_count": len(active_shares),
            },
            commit=True,
        )

        # Unlink physical file only after DB + audit commit succeeds
        try:
            stored_path = Path(document.file_path).resolve()
            if stored_path.is_relative_to(UPLOAD_DIR) and stored_path.is_file():
                stored_path.unlink()
        except Exception:
            logger.warning(
                "Could not remove physical file for deleted document %s",
                document.id,
            )

        # Notify all previously shared recipients after DB commit
        for share in active_shares:
            connection_manager.notify_user_sync(
                share.shared_with_user_id,
                {
                    "type": "DOCUMENT_ACCESS_REVOKED",
                    "document_id": document.id,
                    "reason": "Access revoked by the document owner.",
                },
            )

        return {
            "message": "Document deleted successfully",
            "document_id": document.id,
            "deleted": True,
        }

    except HTTPException:
        db.rollback()
        raise

    except Exception:
        db.rollback()
        logger.exception("Document deletion or audit recording failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Document deletion or audit recording failed",
        )


# ==========================================
# GET SHARED DOCUMENTS
# ==========================================

@router.get("/shared-with-me")
def get_shared_documents(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shared_documents = (
        db.query(Document, DocumentShare, User)
        .join(
            DocumentShare,
            DocumentShare.document_id == Document.id,
        )
        .join(
            User,
            User.id == Document.owner_id,
        )
        .filter(
            DocumentShare.shared_with_user_id == current_user.id,
            DocumentShare.revoked_at.is_(None),
            Document.deleted_at.is_(None),
        )
        .order_by(DocumentShare.created_at.desc())
        .all()
    )

    return [
        {
            "id": doc.id,
            "filename": doc.original_filename,
            "file_size": doc.file_size,
            "content_type": doc.content_type,
            "permission": share.permission,
            "shared_by": owner.name,
            "shared_by_email": owner.email,
            "shared_at": share.created_at,
        }
        for doc, share, owner in shared_documents
    ]


# ==========================================
# VERIFY AUDIT LOGS (ADMIN ONLY)
# ==========================================

@router.get("/audit/verify")
def verify_audit_logs(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    try:
        return verify_audit_chain(db)
    except Exception:
        logger.exception("Audit verification failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Audit verification failed",
        )


# ==========================================
# CHECK ACTIVE DOCUMENT ACCESS
# ==========================================

@router.get("/access-check/{document_id}")
def check_document_access(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    document, share = get_authorized_document(
        document_id,
        current_user,
        db,
    )

    return {
        "access": True,
        "document_id": document.id,
        "permission": "owner" if share is None else share.permission,
    }
