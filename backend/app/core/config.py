import os
from dotenv import load_dotenv
# Konfigurasi lokasi penyimpanan file upload
from pathlib import Path

# Membaca seluruh konfigurasi dari file .env
load_dotenv()

# Konfigurasi koneksi database MySQL
DB_HOST = os.getenv("DB_HOST")
DB_PORT = int(os.getenv("DB_PORT", "3306"))
DB_NAME = os.getenv("DB_NAME")
DB_USER = os.getenv("DB_USER")
DB_PASSWORD = os.getenv("DB_PASSWORD")

# Konfigurasi keamanan autentikasi JWT
SECRET_KEY = os.getenv("SECRET_KEY")
ALGORITHM = os.getenv("ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(
    os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60")
)

# Memastikan kunci rahasia sudah dikonfigurasi
if not SECRET_KEY:
    raise RuntimeError("SECRET_KEY belum dikonfigurasi di .env")

BASE_DIR = Path(__file__).resolve().parents[2]
UPLOAD_DIR = BASE_DIR / "uploads"
ROOM_PHOTO_DIR = UPLOAD_DIR / "rooms"
MESSAGE_FILE_DIR = BASE_DIR / "message_files"