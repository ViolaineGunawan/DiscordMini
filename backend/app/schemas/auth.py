from pydantic import BaseModel, Field


# Menentukan format data login yang dikirim frontend
class AdminLogin(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=1, max_length=128)


# Menentukan format respons ketika admin berhasil login
class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    admin_id: int
    username: str
    # Nama tampilan admin, bisa kosong jika belum diisi
    nama_admin: str | None = None