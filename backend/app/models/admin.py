from sqlalchemy import Column, Integer, String, DateTime, func
from app.db.database import Base

# Menghubungkan class Admin dengan tabel admin di MySQL
class Admin(Base):
    __tablename__ = "admin"

    # Identitas utama admin
    admin_id = Column(Integer, primary_key=True, autoincrement=True)

    # Username admin harus unik
    username = Column(String(50), nullable=False, unique=True)

    # Menyimpan password admin dalam bentuk hash
    admin_pw = Column(String(255), nullable=False)

    # Menyimpan nama tampilan admin
    nama_admin = Column(String(100), nullable=True)

    # Mencatat waktu pembuatan akun admin
    waktu_dibuat = Column(DateTime, server_default=func.current_timestamp())