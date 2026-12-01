import uuid
from pathlib import Path

from fastapi import UploadFile

from app.core.config import ROOM_PHOTO_DIR
from app.utils.file_validator import validate_room_photo


# Menyimpan foto profil room
async def save_room_photo(file: UploadFile, room_id: int):

    # Memvalidasi format dan ukuran foto
    contents = await validate_room_photo(file)

    # Menentukan ekstensi berdasarkan format gambar yang sudah divalidasi
    extension = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp"
    }[file.content_type]
    filename = f"room_{room_id}_{uuid.uuid4().hex}{extension}"

    # Memastikan folder penyimpanan tersedia
    ROOM_PHOTO_DIR.mkdir(parents=True, exist_ok=True)

    # Menentukan lokasi penyimpanan foto
    file_path = ROOM_PHOTO_DIR / filename

    # Menyimpan isi foto ke dalam folder
    with open(file_path, "wb") as image:
        image.write(contents)

    # Mengembalikan lokasi relatif foto untuk database
    return f"uploads/rooms/{filename}"


# Menghapus foto profil room dari penyimpanan
def delete_room_photo(photo_path: str | None):

    # Tidak melakukan apa pun jika room belum memiliki foto
    if not photo_path:
        return

    # Menentukan lokasi file berdasarkan path yang tersimpan
    filename = Path(photo_path).name
    file_path = ROOM_PHOTO_DIR / filename

    # Menghapus file jika memang tersedia
    if file_path.exists() and file_path.is_file():
        file_path.unlink()