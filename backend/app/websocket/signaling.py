
import time

from app.websocket.manager import manager


class CallManager:

    def __init__(self):
        self.active_calls = {}

    # Membuat panggilan baru dan menetapkan host.
    async def start_call(self, room_id: int, host_id: str):
        async with manager.lock:
            host = manager.active_connections.get(host_id)

            if host is None or host["room_id"] != room_id:
                return None

            if room_id in self.active_calls:
                return None

            started_at = int(time.time() * 1000)

            call = {
                "host_id": host_id,
                "participants": {host_id},

                # Status mute setiap peserta.
                "muted": {
                    host_id: False
                },

                "started_at": started_at
            }

            self.active_calls[room_id] = call

            return {
                "room_id": room_id,
                "host_id": host_id,
                "participants": [host_id],
                "muted": dict(call["muted"]),
                "started_at": started_at
            }

    # Menambahkan client ke panggilan aktif.
    async def join_call(self, room_id: int, client_id: str):
        async with manager.lock:
            client = manager.active_connections.get(client_id)

            if client is None or client["room_id"] != room_id:
                return None

            call = self.active_calls.get(room_id)

            if call is None:
                return None

            joined = client_id not in call["participants"]

            existing_participants = sorted(
                participant_id
                for participant_id in call["participants"]
                if participant_id != client_id
            )

            call["participants"].add(client_id)

            # Peserta baru otomatis belum mute.
            call["muted"].setdefault(client_id, False)

            return {
                "room_id": room_id,
                "host_id": call["host_id"],
                "client_id": client_id,
                "joined": joined,
                "participants": sorted(call["participants"]),
                "existing_participants": existing_participants,
                "muted": dict(call["muted"]),
                "started_at": call["started_at"]
            }

    # Mengubah status mute peserta.
    async def set_muted(
        self,
        room_id: int,
        client_id: str,
        muted: bool
    ):
        async with manager.lock:
            call = self.active_calls.get(room_id)

            if call is None:
                return None

            if client_id not in call["participants"]:
                return None

            if client_id not in manager.active_connections:
                return None

            call["muted"][client_id] = muted

            return {
                "room_id": room_id,
                "client_id": client_id,
                "muted": muted,
                "participants": sorted(call["participants"])
            }

    # Mengeluarkan peserta biasa dari panggilan.
    async def leave_call(self, room_id: int, client_id: str):
        async with manager.lock:
            call = self.active_calls.get(room_id)

            if call is None:
                return "CALL_NOT_FOUND", []

            if client_id == call["host_id"]:
                return "HOST_MUST_END_CALL", sorted(call["participants"])

            if client_id not in call["participants"]:
                return "NOT_PARTICIPANT", sorted(call["participants"])

            call["participants"].remove(client_id)
            call["muted"].pop(client_id, None)

            return "LEFT", sorted(call["participants"])

    # Hanya host yang boleh mengakhiri panggilan.
    async def end_call(self, room_id: int, client_id: str):
        async with manager.lock:
            call = self.active_calls.get(room_id)

            if call is None:
                return None

            if client_id != call["host_id"]:
                return None

            participants = sorted(call["participants"])

            del self.active_calls[room_id]

            return participants

    # Mengambil informasi panggilan aktif.
    async def get_call(self, room_id: int):
        async with manager.lock:
            call = self.active_calls.get(room_id)

            if call is None:
                return None

            return {
                "room_id": room_id,
                "host_id": call["host_id"],
                "participants": sorted(call["participants"]),
                "muted": dict(call["muted"]),
                "started_at": call["started_at"]
            }

    # Membersihkan koneksi dan status panggilan.
    async def disconnect_client(self, client_id: str):
        async with manager.lock:
            client = manager.active_connections.pop(client_id, None)

            if client is None:
                return {
                    "client": None,
                    "call_results": []
                }

            room_id = client["room_id"]

            if room_id in manager.room_members:
                manager.room_members[room_id].discard(client_id)

                if not manager.room_members[room_id]:
                    del manager.room_members[room_id]

            call_results = []
            call = self.active_calls.get(room_id)

            if call is not None:

                # Jika host terputus, akhiri panggilan.
                if client_id == call["host_id"]:
                    call_results.append({
                        "room_id": room_id,
                        "ended": True,
                        "host_id": client_id,
                        "participants": sorted(call["participants"])
                    })

                    del self.active_calls[room_id]

                # Jika peserta biasa terputus.
                elif client_id in call["participants"]:
                    call["participants"].remove(client_id)

                    # Hapus status mute peserta yang terputus.
                    call["muted"].pop(client_id, None)

                    call_results.append({
                        "room_id": room_id,
                        "ended": False,
                        "host_id": call["host_id"],
                        "participants": sorted(call["participants"])
                    })

            return {
                "client": client,
                "call_results": call_results
            }


call_manager = CallManager()