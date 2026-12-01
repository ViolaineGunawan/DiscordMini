from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.admin import Admin
from app.schemas.auth import AdminLogin, TokenResponse
from app.core.security import verify_password, create_access_token
from app.core.config import ACCESS_TOKEN_EXPIRE_MINUTES


# Membuat router khusus untuk autentikasi admin
router = APIRouter(
    prefix="/auth",
    tags=["Authentication"]
)


# Memproses login admin menggunakan username dan password
@router.post("/login", response_model=TokenResponse)
def login_admin(data: AdminLogin, db: Session = Depends(get_db)):

    # Mencari akun admin berdasarkan username
    admin = db.query(Admin).filter(
        Admin.username == data.username
    ).first()

    # Menolak login jika username tidak ditemukan
    if not admin:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Username atau password salah",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # Memeriksa password dengan hash yang tersimpan di database
    if not verify_password(data.password, admin.admin_pw):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Username atau password salah",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # Membuat JWT setelah username dan password berhasil diverifikasi
    access_token = create_access_token(
        data={"sub": str(admin.admin_id)}
    )

    # Mengirim token dan informasi admin kepada frontend
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        admin_id=admin.admin_id,
        username=admin.username,
        nama_admin=admin.nama_admin
    )