from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.admin import Admin
from app.api.dependencies import get_current_admin
from app.core.security import verify_password, hash_password
from app.schemas.profile import (
    AdminProfileUpdate,
    AdminProfileResponse,
    AdminPasswordUpdate
)

router = APIRouter(
    prefix="/profile",
    tags=["Admin Profile"]
)

# Menyiapkan data profil admin beserta nama tampilan
def build_admin_profile_response(admin: Admin):
    return {
        "admin_id": admin.admin_id,
        "username": admin.username,
        "nama_admin": admin.nama_admin,
        "display_name": admin.nama_admin or admin.username
    }

# Mengambil profil admin yang sedang login
@router.get("/", response_model=AdminProfileResponse)
def get_admin_profile(
    current_admin: Admin = Depends(get_current_admin)
):
    return build_admin_profile_response(current_admin)

# Mengubah nama tampilan admin
@router.put("/", response_model=AdminProfileResponse)
def update_admin_profile(
    data: AdminProfileUpdate,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    nama_admin = data.nama_admin.strip()

    if not nama_admin:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Nama tampilan tidak boleh kosong"
        )

    current_admin.nama_admin = nama_admin

    db.commit()
    db.refresh(current_admin)

    return build_admin_profile_response(current_admin)

# Mengubah password admin
@router.put("/password")
def update_admin_password(
    data: AdminPasswordUpdate,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    # Memeriksa password lama
    if not verify_password(data.current_password, current_admin.admin_pw):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password lama tidak sesuai"
        )

    # Memastikan password baru berbeda dari password lama
    if data.current_password == data.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password baru harus berbeda dari password lama"
        )

    # Mengenkripsi dan menyimpan password baru
    current_admin.admin_pw = hash_password(data.new_password)

    db.commit()

    return {
        "message": "Password berhasil diperbarui"
    }