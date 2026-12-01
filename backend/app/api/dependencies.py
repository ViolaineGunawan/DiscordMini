from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.admin import Admin
from app.core.security import decode_access_token

# Mengambil token Bearer dari header HTTP
security = HTTPBearer(auto_error=False)

# Memeriksa token dan mengambil data admin yang sedang login
def get_current_admin(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db)
):
    # Menolak permintaan jika token tidak disertakan
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token autentikasi diperlukan",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # Memeriksa keabsahan JWT
    payload = decode_access_token(credentials.credentials)

    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token tidak valid atau sudah kedaluwarsa",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # Mengambil ID admin dari payload JWT
    admin_id = payload.get("sub")

    if not admin_id or not str(admin_id).isdigit():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Identitas admin tidak valid",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # Memastikan akun admin masih terdaftar di database
    admin = db.query(Admin).filter(
        Admin.admin_id == int(admin_id)
    ).first()

    if admin is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Akun admin tidak ditemukan",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # Mengembalikan data admin jika seluruh pemeriksaan berhasil
    return admin