
import asyncio
import secrets

from fastapi import WebSocket

from app.core.client_identity import (
    generate_client_token,
    verify_client_token,
    hash_client_token
)


class ConnectionManager:

    def __init__(self):
        self.active_connections = {}
        self.room_members = {}

        # Satu lock untuk perubahan koneksi dan status panggilan.
        self.lock = asyncio.Lock()

    async def connect(
        self,
        websocket: WebSocket,
        room_id: int,
        username: str,
        client_token: str | None = None
    ):
        async with self.lock:
            username = username.strip()

            token = client_token or generate_client_token(username)

            if not verify_client_token(token, username):
                return None

            token_hash = hash_client_token(token)
            client_id = secrets.token_urlsafe(16)
            sender_tag = token_hash[:8].upper()

            self.active_connections[client_id] = {
                "websocket": websocket,
                "room_id": room_id,
                "username": username,
                "client_token_hash": token_hash,
                "sender_tag": sender_tag
            }

            self.room_members.setdefault(room_id, set()).add(client_id)

            return {
                "client_id": client_id,
                "client_token": token,
                "sender_tag": sender_tag
            }

    async def get_client(self, client_id: str):
        async with self.lock:
            client = self.active_connections.get(client_id)

            return dict(client) if client is not None else None

    async def get_room_members(self, room_id: int):
        async with self.lock:
            member_ids = list(self.room_members.get(room_id, set()))

            return [
                {
                    "client_id": client_id,
                    **self.active_connections[client_id]
                }
                for client_id in member_ids
                if client_id in self.active_connections
            ]

    async def disconnect(self, client_id: str):
        async with self.lock:
            client = self.active_connections.pop(client_id, None)

            if client is None:
                return None

            room_id = client["room_id"]

            if room_id in self.room_members:
                self.room_members[room_id].discard(client_id)

                if not self.room_members[room_id]:
                    del self.room_members[room_id]

            return client

    async def send_to_client(self, client_id: str, message: dict):
        async with self.lock:
            client = self.active_connections.get(client_id)

            if client is None:
                return False

            websocket = client["websocket"]

        try:
            await websocket.send_json(message)
            return True

        except Exception:
            try:
                await websocket.close(
                    code=4001,
                    reason="Connection send failed"
                )
            except Exception:
                pass

            return False

    async def broadcast(
        self,
        message: dict,
        room_id: int,
        exclude: str | None = None
    ):
        async with self.lock:
            client_ids = list(self.room_members.get(room_id, set()))

            connections = [
                (client_id, self.active_connections[client_id]["websocket"])
                for client_id in client_ids
                if client_id != exclude
                and client_id in self.active_connections
            ]

        failed_ids = []

        for client_id, websocket in connections:
            try:
                await websocket.send_json(message)

            except Exception:
                failed_ids.append((client_id, websocket))

        # Tutup koneksi yang gagal agar endpoint WebSocket
        # menjalankan proses cleanup melalui finally.
        for client_id, websocket in failed_ids:
            try:
                await websocket.close(
                    code=4001,
                    reason="Connection send failed"
                )
            except Exception:
                pass

    async def disconnect_room(self, room_id: int, event_type: str):
        async with self.lock:
            client_ids = list(self.room_members.get(room_id, set()))

            connections = [
                self.active_connections[client_id]["websocket"]
                for client_id in client_ids
                if client_id in self.active_connections
            ]

        for websocket in connections:
            try:
                await websocket.send_json({
                    "type": event_type,
                    "data": {
                        "room_id": room_id
                    }
                })
            except Exception:
                pass

            try:
                await websocket.close(
                    code=4000,
                    reason=event_type
                )
            except Exception:
                pass

    def get_room_member_count(self, room_id: int):
        return len(self.room_members.get(room_id, set()))

manager = ConnectionManager()