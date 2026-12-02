
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.db.database import SessionLocal
from app.models.room import Room
from app.models.message import Message
from app.websocket.manager import manager
from app.websocket.signaling import call_manager


router = APIRouter()


# Mengirim error ketika client gagal bergabung.
async def send_join_error(websocket: WebSocket, code: str, message: str):
    await websocket.send_json({
        "type": "join_error",
        "data": {
            "code": code,
            "message": message
        }
    })


# Mengirim error ketika aksi panggilan tidak valid.
async def send_call_error(websocket: WebSocket, code: str, message: str):
    await websocket.send_json({
        "type": "call_error",
        "data": {
            "code": code,
            "message": message
        }
    })


# Mengirim event kepada peserta panggilan tertentu.
async def send_to_call_participants(participant_ids: list, event: dict):
    for participant_id in participant_ids:
        await manager.send_to_client(participant_id, event)


# Memvalidasi SDP Offer atau Answer.
def validate_sdp(payload, expected_type: str):
    if not isinstance(payload, dict):
        return False

    if payload.get("type") != expected_type:
        return False

    sdp = payload.get("sdp")

    if not isinstance(sdp, str):
        return False

    if not sdp or len(sdp) > 200_000:
        return False

    return True


# Memvalidasi ICE Candidate.
def validate_ice_candidate(payload):
    if not isinstance(payload, dict):
        return False

    candidate = payload.get("candidate")
    sdp_mid = payload.get("sdpMid")
    sdp_mline_index = payload.get("sdpMLineIndex")
    username_fragment = payload.get("usernameFragment")

    if not isinstance(candidate, str) or len(candidate) > 8_192:
        return False

    if sdp_mid is not None and not isinstance(sdp_mid, str):
        return False

    if sdp_mline_index is not None:
        if isinstance(sdp_mline_index, bool):
            return False

        if not isinstance(sdp_mline_index, int):
            return False

        if sdp_mline_index < 0:
            return False

    if username_fragment is not None:
        if not isinstance(username_fragment, str):
            return False

    return True


# Menyimpan pesan teks ke database.
def save_message(room_id: int, username: str, token_hash: str, text: str):
    db = SessionLocal()

    try:
        new_message = Message(
            room_id=room_id,
            username=username,
            pengirim_token_hash=token_hash,
            isi_pesan=text
        )

        db.add(new_message)
        db.commit()
        db.refresh(new_message)

        return {
            "message_id": new_message.pesan_id,
            "room_id": new_message.room_id,
            "username": new_message.username,
            "sender_tag": token_hash[:8].upper(),
            "text": new_message.isi_pesan,
            "timestamp": new_message.waktu_pesan.isoformat(),
            "edited": False,
            "deleted": False
        }

    except Exception:
        db.rollback()
        raise

    finally:
        db.close()


# Mengirim signaling WebRTC ke peserta tujuan.
async def relay_webrtc_signal(
    websocket: WebSocket,
    room_id: int,
    client_id: str,
    username: str,
    target_id,
    event_type: str,
    payload_key: str,
    payload,
    expected_sdp_type: str | None = None
):
    if (
        not isinstance(target_id, str)
        or not target_id
        or target_id == client_id
    ):
        await send_call_error(
            websocket,
            "INVALID_SIGNAL_TARGET",
            "Target signaling tidak valid."
        )
        return

    if expected_sdp_type:
        if not validate_sdp(payload, expected_sdp_type):
            await send_call_error(
                websocket,
                "INVALID_WEBRTC_SIGNAL",
                "Struktur SDP tidak valid."
            )
            return
    elif not validate_ice_candidate(payload):
        await send_call_error(
            websocket,
            "INVALID_ICE_CANDIDATE",
            "Struktur ICE Candidate tidak valid."
        )
        return

    call = await call_manager.get_call(room_id)

    if (
        call is None
        or client_id not in call["participants"]
        or target_id not in call["participants"]
    ):
        await send_call_error(
            websocket,
            "INVALID_CALL_PARTICIPANT",
            "Pengirim dan penerima harus menjadi peserta panggilan."
        )
        return

    target = await manager.get_client(target_id)

    if target is None or target["room_id"] != room_id:
        await send_call_error(
            websocket,
            "TARGET_UNAVAILABLE",
            "Peserta tujuan tidak tersedia."
        )
        return

    await manager.send_to_client(
        target_id,
        {
            "type": event_type,
            "data": {
                "from_id": client_id,
                "from_username": username,
                payload_key: payload
            }
        }
    )


# Menangani koneksi WebSocket client.
@router.websocket("/ws/chat")
async def websocket_chat(websocket: WebSocket):

    await websocket.accept()

    client_id = None

    try:
        # Menerima permintaan join pertama.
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

        if (
            isinstance(room_id, bool)
            or not isinstance(room_id, int)
            or room_id <= 0
        ):
            await send_join_error(
                websocket,
                "ROOM_NOT_FOUND",
                "Room tidak ditemukan."
            )
            await websocket.close()
            return

        if (
            not isinstance(username, str)
            or not username.strip()
            or len(username.strip()) > 255
        ):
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

        # Memeriksa keberadaan dan status room.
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

        # Mendaftarkan client.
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
                "Token client tidak valid atau tidak sesuai username."
            )
            await websocket.close()
            return

        client_id = result["client_id"]

        # Mengambil anggota room setelah client terdaftar.
        room_members = await manager.get_room_members(room_id)

        members = [
            {
                "client_id": member["client_id"],
                "username": member["username"],
                "sender_tag": member["sender_tag"]
            }
            for member in room_members
        ]

        # Mengirim konfirmasi join.
        await websocket.send_json({
            "type": "joined",
            "data": {
                "client_id": client_id,
                "client_token": result["client_token"],
                "sender_tag": result["sender_tag"],
                "room_id": room_id,
                "username": username,
                "member_count": len(members),
                "members": members
            }
        })

        # Memberitahu anggota lain.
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

        # Menunggu event berikutnya.
        while True:
            message = await websocket.receive_json()

            if not isinstance(message, dict):
                continue

            event_type = message.get("type")

            # Mengambil status panggilan.
            if event_type == "call_get":

                call = await call_manager.get_call(room_id)

                await websocket.send_json({
                    "type": "call_status",
                    "data": call
                })

                continue

            # Memulai panggilan.
            if event_type == "call_start":

                call = await call_manager.start_call(
                    room_id=room_id,
                    host_id=client_id
                )

                if call is None:
                    await send_call_error(
                        websocket,
                        "CALL_ALREADY_ACTIVE",
                        "Panggilan sudah aktif atau koneksi tidak valid."
                    )
                    continue

                await manager.broadcast(
                    {
                        "type": "call_started",
                        "data": {
                            "room_id": room_id,
                            "host_id": call["host_id"],
                            "participants": call["participants"],
                            "started_at": call["started_at"]
                        }
                    },
                    room_id=room_id
                )

                continue

            # Bergabung ke panggilan.
            if event_type == "call_join":

                call = await call_manager.join_call(
                    room_id=room_id,
                    client_id=client_id
                )

                if call is None:
                    await send_call_error(
                        websocket,
                        "CALL_NOT_FOUND",
                        "Tidak ada panggilan aktif atau koneksi tidak valid."
                    )
                    continue

                # Client sudah menjadi peserta.
                if not call["joined"]:

                    peers = []

                    for peer_id in call["participants"]:
                        peer = await manager.get_client(peer_id)

                        if peer is not None:
                            peers.append({
                                "client_id": peer_id,
                                "username": peer["username"],
                                "muted": call["muted"].get(
                                    peer_id,
                                    False
                                )
                            })

                    await websocket.send_json({
                        "type": "call_already_joined",
                        "data": {
                            "room_id": room_id,
                            "host_id": call["host_id"],
                            "client_id": client_id,
                            "participants": call["participants"],
                            "peers": peers,
                            "started_at": call["started_at"]
                        }
                    })
                    continue

                # Mengambil informasi peserta yang sudah ada.
                peers = []

                for peer_id in call["existing_participants"]:
                    peer = await manager.get_client(peer_id)

                    if peer is not None:
                        peers.append({
                            "client_id": peer_id,
                            "username": peer["username"],
                            "muted": call["muted"].get(
                                peer_id,
                                False
                            )
                })

                # Konfirmasi kepada peserta baru.
                await websocket.send_json({
                    "type": "call_joined",
                    "data": {
                        "room_id": room_id,
                        "host_id": call["host_id"],
                        "client_id": client_id,
                        "participants": call["participants"],
                        "peers": peers,
                        "started_at": call["started_at"]
                    }
                })

                # Memberitahu peserta lama.
                await send_to_call_participants(
                    call["existing_participants"],
                    {
                        "type": "call_participant_joined",
                        "data": {
                            "room_id": room_id,
                            "host_id": call["host_id"],
                            "client_id": client_id,
                            "username": username,
                            "participants": call["participants"],
                            "started_at": call["started_at"]
                        }
                    }
                )

                continue


            # Mengubah dan menyinkronkan status mute peserta.
            if event_type == "call_mute":

                mute_data = message.get("data")

                if not isinstance(mute_data, dict):
                    await send_call_error(
                        websocket,
                        "INVALID_MUTE_DATA",
                        "Data mute tidak valid."
                    )
                    continue

                muted = mute_data.get("muted")

                if not isinstance(muted, bool):
                    await send_call_error(
                        websocket,
                        "INVALID_MUTE_STATUS",
                        "Status mute harus berupa boolean."
                    )
                    continue

                result = await call_manager.set_muted(
                    room_id=room_id,
                    client_id=client_id,
                    muted=muted
                )

                if result is None:
                    await send_call_error(
                        websocket,
                        "INVALID_CALL_PARTICIPANT",
                        "Kamu bukan peserta panggilan aktif."
                    )
                    continue

                participant = await manager.get_client(client_id)

                await send_to_call_participants(
                    result["participants"],
                    {
                        "type": "call_participant_mute_changed",
                        "data": {
                            "room_id": room_id,
                            "client_id": client_id,
                            "username": (
                                participant["username"]
                                if participant else username
                            ),
                            "muted": muted
                        }
                    }
                )

                continue

            # Peserta biasa keluar dari panggilan.
            if event_type == "call_leave":

                status, participants = await call_manager.leave_call(
                    room_id=room_id,
                    client_id=client_id
                )

                if status == "CALL_NOT_FOUND":
                    await send_call_error(
                        websocket,
                        "CALL_NOT_FOUND",
                        "Tidak ada panggilan aktif."
                    )
                    continue

                if status == "HOST_MUST_END_CALL":
                    await send_call_error(
                        websocket,
                        "HOST_MUST_END_CALL",
                        "Host harus mengakhiri panggilan untuk semua peserta."
                    )
                    continue

                if status == "NOT_PARTICIPANT":
                    await send_call_error(
                        websocket,
                        "NOT_PARTICIPANT",
                        "Kamu tidak sedang mengikuti panggilan."
                    )
                    continue

                await websocket.send_json({
                    "type": "call_left",
                    "data": {
                        "room_id": room_id,
                        "client_id": client_id
                    }
                })

                await send_to_call_participants(
                    participants,
                    {
                        "type": "call_participant_left",
                        "data": {
                            "room_id": room_id,
                            "client_id": client_id,
                            "username": username,
                            "participants": participants
                        }
                    }
                )

                continue

            # Host mengakhiri panggilan.
            if event_type == "call_end":

                participants = await call_manager.end_call(
                    room_id=room_id,
                    client_id=client_id
                )

                if participants is None:
                    await send_call_error(
                        websocket,
                        "HOST_ONLY_OR_CALL_NOT_FOUND",
                        "Hanya host yang dapat mengakhiri panggilan aktif."
                    )
                    continue

                await manager.broadcast(
                    {
                        "type": "call_ended",
                        "data": {
                            "room_id": room_id,
                            "host_id": client_id,
                            "reason": "host_ended"
                        }
                    },
                    room_id=room_id
                )

                continue

            # Meneruskan WebRTC Offer.
            if event_type == "webrtc_offer":

                data = message.get("data")

                if not isinstance(data, dict):
                    await send_call_error(
                        websocket,
                        "INVALID_OFFER",
                        "Data Offer tidak valid."
                    )
                    continue

                await relay_webrtc_signal(
                    websocket=websocket,
                    room_id=room_id,
                    client_id=client_id,
                    username=username,
                    target_id=data.get("target_id"),
                    event_type="webrtc_offer",
                    payload_key="offer",
                    payload=data.get("offer"),
                    expected_sdp_type="offer"
                )

                continue

            # Meneruskan WebRTC Answer.
            if event_type == "webrtc_answer":

                data = message.get("data")

                if not isinstance(data, dict):
                    await send_call_error(
                        websocket,
                        "INVALID_ANSWER",
                        "Data Answer tidak valid."
                    )
                    continue

                await relay_webrtc_signal(
                    websocket=websocket,
                    room_id=room_id,
                    client_id=client_id,
                    username=username,
                    target_id=data.get("target_id"),
                    event_type="webrtc_answer",
                    payload_key="answer",
                    payload=data.get("answer"),
                    expected_sdp_type="answer"
                )

                continue

            # Meneruskan ICE Candidate.
            if event_type == "webrtc_ice_candidate":

                data = message.get("data")

                if not isinstance(data, dict):
                    await send_call_error(
                        websocket,
                        "INVALID_ICE_CANDIDATE",
                        "Data ICE Candidate tidak valid."
                    )
                    continue

                await relay_webrtc_signal(
                    websocket=websocket,
                    room_id=room_id,
                    client_id=client_id,
                    username=username,
                    target_id=data.get("target_id"),
                    event_type="webrtc_ice_candidate",
                    payload_key="candidate",
                    payload=data.get("candidate")
                )

                continue

            # Keluar dari room.
            if event_type == "leave":
                break

            # Mengirim pesan teks.
            if event_type == "message_send":

                message_data = message.get("data")

                if not isinstance(message_data, dict):
                    await websocket.send_json({
                        "type": "message_error",
                        "data": {
                            "code": "INVALID_MESSAGE",
                            "message": "Format pesan tidak valid."
                        }
                    })
                    continue

                text = message_data.get("text")

                if not isinstance(text, str) or not text.strip():
                    await websocket.send_json({
                        "type": "message_error",
                        "data": {
                            "code": "EMPTY_MESSAGE",
                            "message": "Pesan tidak boleh kosong."
                        }
                    })
                    continue

                text = text.strip()

                if len(text) > 5000:
                    await websocket.send_json({
                        "type": "message_error",
                        "data": {
                            "code": "MESSAGE_TOO_LONG",
                            "message": "Pesan maksimal 5000 karakter."
                        }
                    })
                    continue

                client = await manager.get_client(client_id)

                if client is None:
                    break

                try:
                    saved_message = save_message(
                        room_id=client["room_id"],
                        username=client["username"],
                        token_hash=client["client_token_hash"],
                        text=text
                    )

                except Exception:
                    await websocket.send_json({
                        "type": "message_error",
                        "data": {
                            "code": "SAVE_FAILED",
                            "message": "Pesan gagal disimpan."
                        }
                    })
                    continue

                await websocket.send_json({
                    "type": "message_sent",
                    "data": saved_message
                })

                await manager.broadcast(
                    {
                        "type": "new_message",
                        "data": saved_message
                    },
                    room_id=room_id,
                    exclude=client_id
                )

                continue

            # Menolak event yang belum didukung.
            await websocket.send_json({
                "type": "error",
                "data": {
                    "message": "Event belum didukung."
                }
            })

    except WebSocketDisconnect:
        pass

    finally:
        # Membersihkan koneksi dan status panggilan.
        if client_id is not None:

            cleanup = await call_manager.disconnect_client(client_id)

            disconnected_client = cleanup["client"]
            call_results = cleanup["call_results"]

            if disconnected_client is not None:

                disconnected_room_id = disconnected_client["room_id"]
                disconnected_username = disconnected_client["username"]

                for call_result in call_results:

                    # Host terputus: akhiri panggilan untuk seluruh room.
                    if call_result["ended"]:

                        await manager.broadcast(
                            {
                                "type": "call_ended",
                                "data": {
                                    "room_id": call_result["room_id"],
                                    "host_id": client_id,
                                    "reason": "host_disconnected"
                                }
                            },
                            room_id=call_result["room_id"]
                        )

                    # Peserta biasa terputus.
                    else:

                        await send_to_call_participants(
                            call_result["participants"],
                            {
                                "type": "call_participant_left",
                                "data": {
                                    "room_id": call_result["room_id"],
                                    "client_id": client_id,
                                    "username": disconnected_username,
                                    "participants": call_result["participants"]
                                }
                            }
                        )

                # Memberitahu anggota room bahwa client keluar.
                await manager.broadcast(
                    {
                        "type": "member_left",
                        "data": {
                            "client_id": client_id,
                            "username": disconnected_username,
                            "member_count": manager.get_room_member_count(
                                disconnected_room_id
                            )
                        }
                    },
                    room_id=disconnected_room_id
                )