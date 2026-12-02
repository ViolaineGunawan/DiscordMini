from pydantic import BaseModel, Field, ConfigDict, computed_field
from datetime import datetime


# Validasi data ketika admin membuat room
class RoomCreate(BaseModel):
    nama_room: str = Field(min_length=1, max_length=255)
    deskripsi: str | None = None


# Validasi data ketika admin mengubah room
class RoomUpdate(BaseModel):
    nama_room: str | None = Field(default=None, min_length=1, max_length=255)
    deskripsi: str | None = None


# Format data room yang dikirim backend ke frontend
class RoomResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    room_id: int
    nama_room: str
    deskripsi: str | None
    foto_room: str | None
    admin_id: int
    status_aktif: bool
    waktu_dibuat: datetime | None
    waktu_diubah: datetime | None

    # Jumlah koneksi WebSocket aktif dalam room
    jumlah_online: int = 0

    # Menghasilkan URL foto khusus atau foto default
    @computed_field
    @property
    def foto_room_url(self) -> str:
        if self.foto_room:
            return f"/{self.foto_room}"

        return "/uploads/default_room.jpg"