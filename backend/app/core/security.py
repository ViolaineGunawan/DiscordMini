import jwt

from datetime import datetime, timedelta, timezone
from pwdlib import PasswordHash

from app.core.config import (
    SECRET_KEY,
    ALGORITHM,
    ACCESS_TOKEN_EXPIRE_MINUTES
)


# Membuat pengelola hashing password menggunakan algoritma Argon2
password_hasher = PasswordHash.recommended()


# Mengubah password asli menjadi hash sebelum disimpan ke database
def hash_password(password: str) -> str:
    return password_hasher.hash(password)


# Memeriksa apakah password yang dimasukkan sesuai dengan hash di database
def verify_password(password: str, hashed_password: str) -> bool:
    return password_hasher.verify(password, hashed_password)


# Membuat JWT sebagai bukti bahwa admin berhasil login
def create_access_token(data: dict, expires_delta: timedelta = None) -> str:

    # Menyalin data agar data asli tidak berubah
    to_encode = data.copy()

    # Menentukan masa berlaku token
    if expires_delta is None:
        expires_delta = timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)

    # Menambahkan waktu kedaluwarsa menggunakan zona waktu UTC
    expire = datetime.now(timezone.utc) + expires_delta
    to_encode.update({"exp": expire})

    # Membuat token JWT menggunakan SECRET_KEY dan algoritma yang ditentukan
    token = jwt.encode(
        to_encode,
        SECRET_KEY,
        algorithm=ALGORITHM
    )

    return token


# Memeriksa dan membaca isi token JWT
def decode_access_token(token: str):

    try:
        # Memverifikasi tanda tangan dan masa berlaku token
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM]
        )

        return payload

    except jwt.InvalidTokenError:
        # Mengembalikan None jika token tidak valid atau sudah kedaluwarsa
        return None