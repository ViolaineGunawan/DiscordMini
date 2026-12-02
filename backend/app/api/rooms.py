from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.db.database import get_db
from app.models.room import Room
from app.models.message import Message
from app.schemas.room import RoomCreate, RoomUpdate, RoomResponse
from app.models.admin import Admin
from app.api.dependencies import get_current_admin
from datetime import datetime
from fastapi import UploadFile, File
from app.services.room_service import save_room_photo, delete_room_photo
from app.websocket.manager import manager

router = APIRouter(prefix="/rooms", tags=["Rooms"])

admin_rooms_router = APIRouter(
    prefix="/admin/rooms",
    tags=["Admin Rooms"]
)

# Mengambil seluruh room aktif beserta jumlah anggota online
@router.get("/", response_model=list[RoomResponse])
async def get_rooms(db: Session = Depends(get_db)):
    rooms = db.query(Room).filter(
        Room.status_aktif == True
    ).order_by(Room.waktu_dibuat.desc()).all()

    result = []

    for room in rooms:
        # Mengambil anggota aktif dari WebSocket Manager
        members = await manager.get_room_members(room.room_id)

        # Mengubah data database menjadi format response
        room_data = RoomResponse.model_validate(room).model_dump()

        # Memasukkan jumlah koneksi aktif
        room_data["jumlah_online"] = len(members)

        result.append(room_data)

    return result

# Mengambil seluruh room milik admin beserta jumlah anggota online
@admin_rooms_router.get("/", response_model=list[RoomResponse])
async def get_admin_rooms(
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    rooms = db.query(Room).filter(
        Room.admin_id == current_admin.admin_id
    ).order_by(Room.waktu_dibuat.desc()).all()

    result = []

    for room in rooms:
        # Mengambil jumlah koneksi aktif dari WebSocket Manager
        members = await manager.get_room_members(room.room_id)

        room_data = RoomResponse.model_validate(room).model_dump()
        room_data["jumlah_online"] = len(members)

        result.append(room_data)

    return result

# Membuat room baru khusus untuk admin
@router.post("/", response_model=RoomResponse, status_code=status.HTTP_201_CREATED)
def create_room(
    data: RoomCreate,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    if not data.nama_room.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Nama room tidak boleh kosong"
        )

    new_room = Room(
        nama_room=data.nama_room.strip(),
        deskripsi=data.deskripsi,
        admin_id=current_admin.admin_id
    )

    db.add(new_room)
    db.commit()
    db.refresh(new_room)

    return new_room


# Mengubah informasi room
@router.put("/{room_id}", response_model=RoomResponse)
def update_room(
    room_id: int,
    data: RoomUpdate,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    room = db.query(Room).filter(
        Room.room_id == room_id,
        Room.admin_id == current_admin.admin_id,
        Room.status_aktif == True
    ).first()

    if room is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room tidak ditemukan"
        )

    update_data = data.model_dump(exclude_unset=True)

    if "nama_room" in update_data:
        if not update_data["nama_room"] or not update_data["nama_room"].strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Nama room tidak boleh kosong"
            )

        update_data["nama_room"] = update_data["nama_room"].strip()

    # Memperbarui informasi room
    for key, value in update_data.items():
        setattr(room, key, value)

    # Mencatat waktu perubahan terakhir
    room.waktu_diubah = datetime.now()

    # Menyimpan perubahan ke database
    db.commit()
    db.refresh(room)

    return room

# Mengunggah atau mengganti foto profil room
@router.post("/{room_id}/photo", response_model=RoomResponse)
async def upload_room_photo(
    room_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    # Memastikan room dimiliki admin yang sedang login
    room = db.query(Room).filter(
        Room.room_id == room_id,
        Room.admin_id == current_admin.admin_id,
        Room.status_aktif == True
    ).first()

    if room is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room tidak ditemukan"
        )

    # Menyimpan lokasi foto lama
    old_photo_path = room.foto_room

    # Menyimpan foto baru
    new_photo_path = await save_room_photo(file, room_id)

    try:
        # Memperbarui lokasi foto di database
        room.foto_room = new_photo_path
        room.waktu_diubah = datetime.now()

        db.commit()

    except Exception:
        # Membatalkan perubahan database jika penyimpanan gagal
        db.rollback()

        # Menghapus file baru agar tidak menjadi file yatim
        delete_room_photo(new_photo_path)

        raise

    # Memuat kembali data room setelah perubahan
    db.refresh(room)

    # Menghapus foto lama setelah foto baru berhasil disimpan
    if old_photo_path:
        delete_room_photo(old_photo_path)

    return room

# Menghapus foto profil room dan kembali menggunakan foto default
@router.delete("/{room_id}/photo", response_model=RoomResponse)
def remove_room_photo(
    room_id: int,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    # Memastikan room dimiliki admin yang sedang login
    room = db.query(Room).filter(
        Room.room_id == room_id,
        Room.admin_id == current_admin.admin_id,
        Room.status_aktif == True
    ).first()

    if room is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room tidak ditemukan"
        )

    # Memastikan room memiliki foto khusus
    if not room.foto_room:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room belum memiliki foto profil khusus"
        )

    # Menyimpan lokasi foto lama
    old_photo_path = room.foto_room

    # Menghapus lokasi foto dari database
    room.foto_room = None
    room.waktu_diubah = datetime.now()

    db.commit()
    db.refresh(room)

    # Menghapus file foto dari penyimpanan
    delete_room_photo(old_photo_path)

    return room

# Mengaktifkan atau menonaktifkan room
@router.patch("/{room_id}/status")
async def update_room_status(
    room_id: int,
    data: dict,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    # Memastikan status yang dikirim berupa boolean
    if not isinstance(data.get("status_aktif"), bool):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Status aktif harus berupa true atau false"
        )

    # Mencari room milik admin yang sedang login
    room = db.query(Room).filter(
        Room.room_id == room_id,
        Room.admin_id == current_admin.admin_id
    ).first()

    if room is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room tidak ditemukan"
        )

    new_status = data["status_aktif"]

    # Menyimpan perubahan status room
    room.status_aktif = new_status
    room.waktu_diubah = datetime.now()

    db.commit()

    # Memutus seluruh client jika room dinonaktifkan
    if not new_status:
        await manager.disconnect_room(room_id, "room_deactivated")

    return {
        "message": "Room berhasil diaktifkan" if new_status else "Room berhasil dinonaktifkan",
        "room_id": room.room_id,
        "status_aktif": room.status_aktif
    }

# Menghapus room secara permanen beserta seluruh riwayat pesannya
@router.delete("/{room_id}")
async def delete_room(
    room_id: int,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    # Mencari room milik admin yang sedang login
    room = db.query(Room).filter(
        Room.room_id == room_id,
        Room.admin_id == current_admin.admin_id
    ).first()

    if room is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room tidak ditemukan"
        )

    # Memutus seluruh client yang masih terhubung
    await manager.disconnect_room(room_id, "room_deleted")

    # Menyimpan lokasi foto khusus room
    old_photo_path = room.foto_room

    try:
        # Menghapus seluruh pesan milik room
        db.query(Message).filter(
            Message.room_id == room_id
        ).delete(synchronize_session=False)

        # Menghapus room dari database
        db.delete(room)

        db.commit()

    except Exception:
        # Membatalkan perubahan jika penghapusan database gagal
        db.rollback()
        raise

    # Menghapus foto khusus setelah penghapusan database berhasil
    if old_photo_path:
        delete_room_photo(old_photo_path)

    return {
        "message": "Room berhasil dihapus secara permanen",
        "room_id": room_id
    }