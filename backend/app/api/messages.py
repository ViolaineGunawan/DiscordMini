
from fastapi import (
    APIRouter,
    Depends,
    Header,
    HTTPException,
    Query,
    UploadFile,
    File,
    Form,
    status
)
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from typing import List
from pathlib import Path
from uuid import uuid4
from datetime import datetime
import jwt

from app.db.database import get_db
from app.models.room import Room
from app.models.message import Message
from app.models.message_file import MessageFile
from app.core.client_identity import (
    verify_client_token,
    hash_client_token
)
from app.core.config import (
    SECRET_KEY,
    ALGORITHM,
    MESSAGE_FILE_DIR
)
from app.utils.message_file_validator import (
    validate_message_file,
    MAX_TOTAL_FILE_SIZE
)
from app.websocket.manager import manager
from pydantic import BaseModel, Field


router = APIRouter(prefix="/messages", tags=["Messages"])

MAX_FILES_PER_MESSAGE = 5


class MessageUpdate(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)


# Memvalidasi token client dan mengambil identitas pengirim
def get_current_client(
    x_client_token: str = Header(..., alias="X-Client-Token")
):
    try:
        payload = jwt.decode(
            x_client_token,
            SECRET_KEY,
            algorithms=[ALGORITHM]
        )

        username = payload.get("sub")

        if (
            payload.get("type") != "client"
            or not username
            or not payload.get("jti")
            or not verify_client_token(x_client_token, username)
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token client tidak valid"
            )

        return {
            "username": username,
            "token_hash": hash_client_token(x_client_token)
        }

    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token client tidak valid atau kedaluwarsa"
        )


# Memeriksa apakah client sedang aktif di room tertentu
def is_active_room_member(room_id: int, token_hash: str):
    return any(
        member["room_id"] == room_id
        and member["client_token_hash"] == token_hash
        for member in manager.active_connections.values()
    )


# Mengirim pesan beserta lampiran melalui HTTP
@router.post("/{room_id}/send")
async def send_message_with_files(
    room_id: int,
    text: str | None = Form(default=None),
    files: List[UploadFile] = File(default=[]),
    client: dict = Depends(get_current_client),
    db: Session = Depends(get_db)
):
    # Memastikan client sedang aktif dalam room
    if not is_active_room_member(room_id, client["token_hash"]):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Kamu bukan anggota aktif room ini."
        )

    # Memeriksa keberadaan dan status room
    room = db.query(Room).filter(
        Room.room_id == room_id,
        Room.status_aktif == True
    ).first()

    if room is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room tidak ditemukan atau sudah tidak aktif."
        )

    # Membersihkan teks pesan
    text = text.strip() or None if text else None

    if text and len(text) > 5000:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pesan maksimal 5000 karakter."
        )

    # Memeriksa jumlah lampiran
    if len(files) > MAX_FILES_PER_MESSAGE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Maksimal 5 file dalam satu pesan."
        )

    if not text and not files:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pesan harus berisi teks atau lampiran."
        )

    # Memvalidasi seluruh file sebelum menyimpannya
    prepared_files = []
    total_file_size = 0

    for file in files:
        contents = await validate_message_file(file)

        total_file_size += len(contents)

        if total_file_size > MAX_TOTAL_FILE_SIZE:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Total ukuran seluruh lampiran maksimal 25 MB."
            )

        original_name = (
            (file.filename or "").replace("\\", "/").split("/")[-1]
        )

        extension = Path(original_name).suffix.lower()
        stored_name = f"{uuid4().hex}{extension}"

        prepared_files.append({
            "contents": contents,
            "original_name": original_name,
            "stored_name": stored_name,
            "content_type": file.content_type or "application/octet-stream",
            "size": len(contents)
        })

    # Menyimpan file dan data pesan ke database
    saved_paths = []

    try:
        MESSAGE_FILE_DIR.mkdir(parents=True, exist_ok=True)

        for item in prepared_files:
            file_path = MESSAGE_FILE_DIR / item["stored_name"]
            saved_paths.append(file_path)

            with open(file_path, "wb") as destination:
                destination.write(item["contents"])

        new_message = Message(
            room_id=room_id,
            username=client["username"],
            pengirim_token_hash=client["token_hash"],
            isi_pesan=text
        )

        db.add(new_message)
        db.flush()

        for item in prepared_files:
            db.add(MessageFile(
                pesan_id=new_message.pesan_id,
                nama_asli=item["original_name"],
                nama_simpan=item["stored_name"],
                jenis_file=item["content_type"],
                ukr_file=item["size"],
                lokasi_file=f"message_files/{item['stored_name']}"
            ))

        db.flush()
        db.refresh(new_message)

        message_files = (
            db.query(MessageFile)
            .filter(MessageFile.pesan_id == new_message.pesan_id)
            .all()
        )

        db.commit()

    except Exception:
        db.rollback()

        for file_path in saved_paths:
            file_path.unlink(missing_ok=True)

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Gagal menyimpan pesan atau lampiran."
        )

    # Menyiapkan data pesan untuk dikirim ke client
    message_data = {
        "message_id": new_message.pesan_id,
        "room_id": room_id,
        "username": new_message.username,
        "sender_tag": client["token_hash"][:8].upper(),
        "text": new_message.isi_pesan,
        "timestamp": (
            new_message.waktu_pesan.isoformat()
            if new_message.waktu_pesan else None
        ),
        "edited": False,
        "deleted": False,
        "files": [
            {
                "file_id": file.pesan_file_id,
                "name": file.nama_asli,
                "type": file.jenis_file,
                "size": file.ukr_file,
                "url": f"/messages/files/{file.pesan_file_id}/download"
            }
            for file in message_files
        ]
    }

    # Mencari koneksi WebSocket milik pengirim
    sender_client_id = next(
        (
            client_id
            for client_id, member in manager.active_connections.items()
            if member["room_id"] == room_id
            and member["client_token_hash"] == client["token_hash"]
        ),
        None
    )

    # Memberitahu anggota room lainnya tentang pesan baru
    await manager.broadcast(
        {
            "type": "new_message",
            "data": message_data
        },
        room_id=room_id,
        exclude=sender_client_id
    )

    return {
        "message": "Pesan berhasil dikirim.",
        "data": message_data
    }


# Mengunduh lampiran pesan secara privat
@router.get("/files/{file_id}/download")
def download_message_file(
    file_id: int,
    client: dict = Depends(get_current_client),
    db: Session = Depends(get_db)
):
    result = (
        db.query(MessageFile, Message)
        .join(Message, MessageFile.pesan_id == Message.pesan_id)
        .filter(MessageFile.pesan_file_id == file_id)
        .first()
    )

    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lampiran tidak ditemukan."
        )

    file, message = result

    if message.status_dihapus:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lampiran tidak tersedia."
        )

    room = db.query(Room).filter(
        Room.room_id == message.room_id,
        Room.status_aktif == True
    ).first()

    if room is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room tidak ditemukan atau sudah tidak aktif."
        )

    if not is_active_room_member(message.room_id, client["token_hash"]):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Kamu bukan anggota aktif room ini."
        )

    storage_dir = MESSAGE_FILE_DIR.resolve()
    file_path = (storage_dir / file.nama_simpan).resolve()

    if file_path.parent != storage_dir or not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="File tidak ditemukan di penyimpanan."
        )

    return FileResponse(
        path=file_path,
        filename=file.nama_asli,
        media_type="application/octet-stream"
    )


# Mengambil riwayat pesan dalam sebuah room
@router.get("/{room_id}")
def get_message_history(
    room_id: int,
    limit: int = Query(default=50, ge=1, le=100),
    client: dict = Depends(get_current_client),
    db: Session = Depends(get_db)
):
    room = db.query(Room).filter(
        Room.room_id == room_id,
        Room.status_aktif == True
    ).first()

    if room is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room tidak ditemukan atau sudah tidak aktif"
        )

    messages = (
        db.query(Message)
        .filter(Message.room_id == room_id)
        .order_by(Message.waktu_pesan.desc(), Message.pesan_id.desc())
        .limit(limit)
        .all()
    )

    messages.reverse()

    # Mengambil seluruh file pesan sekaligus
    message_ids = [message.pesan_id for message in messages]

    files = (
        db.query(MessageFile)
        .filter(MessageFile.pesan_id.in_(message_ids))
        .all()
        if message_ids else []
    )

    # Mengelompokkan file berdasarkan ID pesan
    files_by_message = {}

    for file in files:
        files_by_message.setdefault(file.pesan_id, []).append(file)

    result = []

    for message in messages:
        message_files = (
            []
            if message.status_dihapus
            else files_by_message.get(message.pesan_id, [])
        )

        result.append({
            "message_id": message.pesan_id,
            "room_id": message.room_id,
            "username": message.username,
            "sender_tag": message.pengirim_token_hash[:8].upper(),
            "text": None if message.status_dihapus else message.isi_pesan,
            "timestamp": (
                message.waktu_pesan.isoformat()
                if message.waktu_pesan else None
            ),
            "edited": message.waktu_diubah is not None,
            "deleted": message.status_dihapus,
            "files": [
                {
                    "file_id": file.pesan_file_id,
                    "name": file.nama_asli,
                    "type": file.jenis_file,
                    "size": file.ukr_file,
                    "url": f"/messages/files/{file.pesan_file_id}/download"
                }
                for file in message_files
            ]
        })

    return {
        "room_id": room_id,
        "limit": limit,
        "count": len(result),
        "messages": result
    }


# Mengedit pesan milik client yang sedang login
@router.patch("/{message_id}")
async def edit_message(
    message_id: int,
    request: MessageUpdate,
    client: dict = Depends(get_current_client),
    db: Session = Depends(get_db)
):
    new_text = request.text.strip()

    if not new_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Isi pesan tidak boleh kosong"
        )

    message = db.query(Message).filter(
        Message.pesan_id == message_id
    ).first()

    if message is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Pesan tidak ditemukan"
        )

    if message.status_dihapus:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pesan sudah dihapus dan tidak dapat diedit"
        )

    if message.pengirim_token_hash != client["token_hash"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Kamu tidak memiliki izin untuk mengedit pesan ini"
        )

    message.isi_pesan = new_text
    message.waktu_diubah = datetime.now()

    try:
        db.commit()
        db.refresh(message)
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Gagal mengedit pesan"
        )

    edited_data = {
        "message_id": message.pesan_id,
        "room_id": message.room_id,
        "username": message.username,
        "sender_tag": message.pengirim_token_hash[:8].upper(),
        "text": message.isi_pesan,
        "timestamp": (
            message.waktu_pesan.isoformat()
            if message.waktu_pesan else None
        ),
        "edited": True,
        "edited_at": message.waktu_diubah.isoformat(),
        "deleted": False
    }

    await manager.broadcast(
        {
            "type": "message_edited",
            "data": edited_data
        },
        room_id=message.room_id
    )

    return {
        "message": "Pesan berhasil diedit",
        "data": edited_data
    }


# Menghapus pesan milik client yang sedang login
@router.delete("/{message_id}")
async def delete_message(
    message_id: int,
    client: dict = Depends(get_current_client),
    db: Session = Depends(get_db)
):
    message = db.query(Message).filter(
        Message.pesan_id == message_id
    ).first()

    if message is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Pesan tidak ditemukan"
        )

    if message.status_dihapus:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pesan sudah dihapus"
        )

    if message.pengirim_token_hash != client["token_hash"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Kamu tidak memiliki izin untuk menghapus pesan ini"
        )

    message.status_dihapus = True
    message.isi_pesan = None

    try:
        db.commit()
        db.refresh(message)
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Gagal menghapus pesan"
        )

    deleted_data = {
        "message_id": message.pesan_id,
        "room_id": message.room_id,
        "username": message.username,
        "sender_tag": message.pengirim_token_hash[:8].upper(),
        "text": None,
        "timestamp": (
            message.waktu_pesan.isoformat()
            if message.waktu_pesan else None
        ),
        "edited": message.waktu_diubah is not None,
        "deleted": True
    }

    await manager.broadcast(
        {
            "type": "message_deleted",
            "data": deleted_data
        },
        room_id=message.room_id
    )

    return {
        "message": "Pesan berhasil dihapus",
        "data": deleted_data
    }