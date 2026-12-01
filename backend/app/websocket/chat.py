from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from app.db.database import SessionLocal
from app.models.room import Room
from app.websocket.manager import manager

router = APIRouter()

# Mengirim pesan error ketika client gagal bergabung
async def send_join_error(websocket: WebSocket, code: str, message: str):
    await websocket.send_json({
        "type": "join_error",
        "data": {
            "code": code,
            "message": message
        }
    })

# Menangani koneksi WebSocket client
@router.websocket("/ws/chat")
async def websocket_chat(websocket: WebSocket):

    await websocket.accept()

    client_id = None
    room_id = None
    username = None

    try:
        # Menerima event pertama dari client
        request = await websocket.receive_json()

        if not isinstance(request, dict) or request.get("type") != "join":
            await send_join_error(
                websocket,
                "INVALID_JOIN_REQUEST",
                "Permintaan bergabung tidak valid."
            )
            await websocket.close()
            return

        data = request.get("data")

        if not isinstance(data, dict):
            await send_join_error(
                websocket,
                "INVALID_JOIN_REQUEST",
                "Data join tidak valid."
            )
            await websocket.close()
            return

        room_id = data.get("room_id")
        username = data.get("username")
        client_token = data.get("client_token")

        # Memvalidasi format data join
        if isinstance(room_id, bool) or not isinstance(room_id, int) or room_id <= 0:
            await send_join_error(
                websocket,
                "ROOM_NOT_FOUND",
                "Room tidak ditemukan."
            )
            await websocket.close()
            return

        if not isinstance(username, str) or not username.strip() or len(username.strip()) > 255:
            await send_join_error(
                websocket,
                "INVALID_USERNAME",
                "Username tidak valid."
            )
            await websocket.close()
            return

        if client_token is not None and not isinstance(client_token, str):
            await send_join_error(
                websocket,
                "INVALID_CLIENT_TOKEN",
                "Token client tidak valid."
            )
            await websocket.close()
            return

        username = username.strip()

        # Memeriksa keberadaan dan status room di MySQL
        db = SessionLocal()

        try:
            room = db.query(Room).filter(
                Room.room_id == room_id
            ).first()

            if room is None:
                await send_join_error(
                    websocket,
                    "ROOM_NOT_FOUND",
                    "Room tidak ditemukan."
                )
                await websocket.close()
                return

            if not room.status_aktif:
                await send_join_error(
                    websocket,
                    "ROOM_INACTIVE",
                    "Room sudah dinonaktifkan."
                )
                await websocket.close()
                return

        finally:
            db.close()

        # Mendaftarkan client ke ConnectionManager
        result = await manager.connect(
            websocket=websocket,
            room_id=room_id,
            username=username,
            client_token=client_token
        )

        if result is None:
            await send_join_error(
                websocket,
                "INVALID_CLIENT_TOKEN",
                "Token client tidak valid atau tidak sesuai dengan username."
            )
            await websocket.close()
            return

        client_id = result["client_id"]

        # Mengambil daftar anggota room setelah client bergabung
        members = []

        for member_id in manager.room_members.get(room_id, set()):
            member = manager.active_connections.get(member_id)

            if member is not None:
                members.append({
                    "client_id": member_id,
                    "username": member["username"],
                    "sender_tag": member["sender_tag"]
                })

        # Mengirim konfirmasi join kepada client yang baru bergabung
        await websocket.send_json({
            "type": "joined",
            "data": {
                "client_id": client_id,
                "client_token": result["client_token"],
                "sender_tag": result["sender_tag"],
                "room_id": room_id,
                "username": username,
                "member_count": manager.get_room_member_count(room_id),
                "members": members
            }
        })

        # Memberitahu anggota lain bahwa client baru bergabung
        await manager.broadcast(
            {
                "type": "member_joined",
                "data": {
                    "client_id": client_id,
                    "username": username,
                    "sender_tag": result["sender_tag"],
                    "member_count": manager.get_room_member_count(room_id)
                }
            },
            room_id=room_id,
            exclude=client_id
        )

        # Menunggu event berikutnya dari client
        while True:
            message = await websocket.receive_json()

            if not isinstance(message, dict):
                continue

            if message.get("type") == "leave":
                break

            # Event message_send akan ditambahkan pada tahap berikutnya
            await websocket.send_json({
                "type": "error",
                "data": {
                    "message": "Event belum didukung."
                }
            })

    except WebSocketDisconnect:
        pass

    finally:
        # Membersihkan koneksi ketika client keluar atau terputus
        if client_id is not None:

            # Memeriksa apakah client benar-benar baru saja dikeluarkan
            disconnected = await manager.disconnect(client_id)

            # Mengirim notifikasi hanya jika client berhasil dikeluarkan
            if disconnected:
                await manager.broadcast(
                    {
                        "type": "member_left",
                        "data": {
                            "client_id": client_id,
                            "username": username,
                            "member_count": manager.get_room_member_count(room_id)
                        }
                    },
                    room_id=room_id
                )