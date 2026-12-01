from pydantic import BaseModel, Field

# Data untuk mengisi atau mengubah nama tampilan admin
class AdminProfileUpdate(BaseModel):
    nama_admin: str = Field(min_length=1, max_length=100)


# Data profil admin yang dikirim ke frontend
class AdminProfileResponse(BaseModel):
    admin_id: int
    username: str
    nama_admin: str | None
    display_name: str

# Data untuk mengubah password admin
class AdminPasswordUpdate(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)