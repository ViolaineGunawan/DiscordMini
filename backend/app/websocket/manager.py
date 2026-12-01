import asyncio
import secrets
from fastapi import WebSocket
from app.core.client_identity import (
    generate_client_token,
    verify_client_token,
    hash_client_token
)

# Mengelola koneksi dan client yang sedang aktif
class ConnectionManager:

    def __init__(self):
        # Menyimpan seluruh koneksi client yang sedang aktif
        self.active_connections = {}

        # Menyimpan daftar anggota berdasarkan room
        self.room_members = {}

        # Mengunci perubahan data koneksi agar tidak bertabrakan
        self.lock = asyncio.Lock()

    # Mendaftarkan client baru ke dalam room
    async def connect(
        self,
        websocket: WebSocket,
        room_id: int,
        username: str,
        client_token: str | None = None
    ):

        async with self.lock:

            username = username.strip()

            # Membuat token baru jika client belum memilikinya
            token = client_token or generate_client_token(username)

            # Memastikan token valid dan sesuai dengan username
            if not verify_client_token(token, username):
                return None

            # Membuat hash token sebagai identitas permanen client
            token_hash = hash_client_token(token)

            # Membuat ID client sementara untuk koneksi WebSocket
            client_id = secrets.token_urlsafe(16)

            # Membuat ID pengirim 8 karakter berdasarkan hash token
            sender_tag = token_hash[:8].upper()

            # Menyimpan koneksi client
            self.active_connections[client_id] = {
                "websocket": websocket,
                "room_id": room_id,
                "username": username,
                "client_token_hash": token_hash,
                "sender_tag": sender_tag
            }

            # Mendaftarkan client sebagai anggota room
            self.room_members.setdefault(room_id, set()).add(client_id)

            return {
                "client_id": client_id,
                "client_token": token,
                "sender_tag": sender_tag
            }

    # Menghapus koneksi client dari ConnectionManager
    async def disconnect(self, client_id: str):

        async with self.lock:

            # Mengambil dan menghapus data koneksi client
            client = self.active_connections.pop(client_id, None)

            # Mengembalikan False jika client sudah tidak terdaftar
            if client is None:
                return False

            # Menghapus client dari daftar anggota room
            room_id = client["room_id"]

            if room_id in self.room_members:
                self.room_members[room_id].discard(client_id)

                # Menghapus room dari daftar jika tidak memiliki anggota
                if not self.room_members[room_id]:
                    del self.room_members[room_id]

            # Menandakan bahwa client berhasil dikeluarkan
            return True

    # Memutus seluruh koneksi client dalam satu room
    async def disconnect_room(self, room_id: int, event_type: str):

        # Mengambil daftar client yang berada dalam room
        async with self.lock:
            client_ids = list(self.room_members.get(room_id, set()))

            connections = [
                (client_id, self.active_connections[client_id]["websocket"])
                for client_id in client_ids
                if client_id in self.active_connections
            ]

        # Memberi pemberitahuan dan menutup koneksi setiap client
        for client_id, websocket in connections:

            # Mengirim pemberitahuan kepada client
            try:
                await websocket.send_json({
                    "type": event_type,
                    "data": {
                        "room_id": room_id
                    }
                })
            except Exception:
                pass

            # Tetap mencoba menutup koneksi jika pengiriman gagal
            try:
                await websocket.close(code=4000, reason=event_type)
            except Exception:
                pass

            finally:
                # Membersihkan data client dari manager
                await self.disconnect(client_id)

    # Mengirim pesan kepada anggota room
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
                if client_id != exclude and client_id in self.active_connections
            ]

        # Mengirim pesan kepada setiap client
        for client_id, websocket in connections:
            try:
                await websocket.send_json(message)
            except Exception:
                await self.disconnect(client_id)

    # Menghitung jumlah anggota dalam room
    def get_room_member_count(self, room_id: int):
        return len(self.room_members.get(room_id, set()))

# Membuat satu instance ConnectionManager
manager = ConnectionManager()