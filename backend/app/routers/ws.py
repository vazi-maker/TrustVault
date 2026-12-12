import asyncio
import json
import logging
import re

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from jose import JWTError

from app.database import SessionLocal, settings
from app.models import User
from app.realtime import connection_manager
from app.security import decode_access_token

logger = logging.getLogger("trustvault.ws")

router = APIRouter(tags=["Realtime"])

_DEV_ORIGIN_RE = re.compile(r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$")


def _is_allowed_ws_origin(origin: str | None) -> bool:
    if not origin:
        # Allow non-browser / TestClient connections without Origin header
        return True

    allowed = {
        item.strip()
        for item in settings.CORS_ORIGINS.split(",")
        if item.strip()
    }
    if origin in allowed:
        return True

    if settings.ENVIRONMENT.lower() != "production" and _DEV_ORIGIN_RE.match(origin):
        return True

    return False


def _authenticate_ws_token(token: str) -> int | None:
    if not token:
        return None
    try:
        payload = decode_access_token(token)
        user_id_raw = payload.get("sub")
        if user_id_raw is None:
            return None
        user_id = int(user_id_raw)
        if user_id <= 0:
            return None
    except (JWTError, ValueError, TypeError):
        return None

    db = SessionLocal()
    try:
        user = db.query(User).filter(User.id == user_id).first()
        return user.id if user else None
    finally:
        db.close()


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    origin = websocket.headers.get("origin")
    if not _is_allowed_ws_origin(origin):
        await websocket.close(code=4003, reason="Origin not allowed")
        return

    await websocket.accept()
    user_id: int | None = None

    try:
        # Require authenticated JWT via first message so token never appears in URLs/logs
        raw_auth = await asyncio.wait_for(websocket.receive_text(), timeout=10.0)
        try:
            auth_msg = json.loads(raw_auth)
        except json.JSONDecodeError:
            await websocket.send_json(
                {"type": "AUTH_ERROR", "detail": "Invalid authentication payload"}
            )
            await websocket.close(code=4001, reason="Invalid authentication payload")
            return

        if not isinstance(auth_msg, dict) or auth_msg.get("type") != "AUTH":
            await websocket.send_json(
                {"type": "AUTH_ERROR", "detail": "Authentication required"}
            )
            await websocket.close(code=4001, reason="Authentication required")
            return

        token = auth_msg.get("token", "")
        user_id = _authenticate_ws_token(token)
        if user_id is None:
            await websocket.send_json(
                {"type": "AUTH_ERROR", "detail": "Invalid or expired token"}
            )
            await websocket.close(code=4001, reason="Invalid or expired token")
            return

        await connection_manager.register(user_id, websocket)
        await websocket.send_json({"type": "AUTH_OK", "user_id": user_id})

        while True:
            message_text = await websocket.receive_text()
            try:
                msg = json.loads(message_text)
            except json.JSONDecodeError:
                continue

            if isinstance(msg, dict) and msg.get("type") == "PING":
                await websocket.send_json({"type": "PONG"})

    except asyncio.TimeoutError:
        try:
            await websocket.close(code=4001, reason="Authentication timeout")
        except Exception:
            pass
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("WebSocket error for user_id=%s", user_id)
        try:
            await websocket.close(code=1011, reason="Internal server error")
        except Exception:
            pass
    finally:
        if user_id is not None:
            connection_manager.unregister(user_id, websocket)
