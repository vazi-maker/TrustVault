import asyncio
import logging
import threading
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger("trustvault.realtime")


class ConnectionManager:
    """
    Tracks authenticated WebSocket connections per database user ID and
    safely dispatches real-time revocation/share events from async or
    sync FastAPI handlers.
    """

    def __init__(self) -> None:
        self._connections: dict[int, set[WebSocket]] = {}
        self._lock = threading.RLock()
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_event_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        with self._lock:
            self._loop = loop

    async def register(self, user_id: int, websocket: WebSocket) -> None:
        try:
            running_loop = asyncio.get_running_loop()
            self.set_event_loop(running_loop)
        except RuntimeError:
            pass

        with self._lock:
            self._connections.setdefault(user_id, set()).add(websocket)
            count = len(self._connections[user_id])
        logger.info("WebSocket connected for user_id=%s (active=%s)", user_id, count)

    def unregister(self, user_id: int, websocket: WebSocket) -> None:
        with self._lock:
            sockets = self._connections.get(user_id)
            if not sockets:
                return
            sockets.discard(websocket)
            if not sockets:
                self._connections.pop(user_id, None)
        logger.info("WebSocket disconnected for user_id=%s", user_id)

    def active_connection_count(self, user_id: int | None = None) -> int:
        with self._lock:
            if user_id is not None:
                return len(self._connections.get(user_id, ()))
            return sum(len(s) for s in self._connections.values())

    async def send_to_user(self, user_id: int, payload: dict[str, Any]) -> int:
        with self._lock:
            targets = list(self._connections.get(user_id, ()))

        if not targets:
            return 0

        delivered = 0
        stale: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_json(payload)
                delivered += 1
            except Exception:
                stale.append(ws)

        for ws in stale:
            self.unregister(user_id, ws)

        return delivered

    def notify_user_sync(self, user_id: int, payload: dict[str, Any]) -> None:
        """
        Thread-safe notification helper for synchronous FastAPI endpoints.
        Must be called only AFTER database commit succeeds.
        """
        with self._lock:
            has_targets = bool(self._connections.get(user_id))
            loop = self._loop

        if not has_targets or loop is None or loop.is_closed():
            return

        try:
            current_loop = None
            try:
                current_loop = asyncio.get_running_loop()
            except RuntimeError:
                current_loop = None

            if current_loop is loop:
                loop.create_task(self.send_to_user(user_id, payload))
            else:
                future = asyncio.run_coroutine_threadsafe(
                    self.send_to_user(user_id, payload),
                    loop,
                )
                future.result(timeout=2.0)
        except Exception:
            logger.warning(
                "WebSocket notification delivery failed for user_id=%s",
                user_id,
                exc_info=True,
            )


connection_manager = ConnectionManager()
