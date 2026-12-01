from sqlalchemy import Column, Integer, String, Text, Boolean, DateTime, ForeignKey, func
from app.db.database import Base


# Menghubungkan class Room dengan tabel rooms di MySQL
class Room(Base):
    __tablename__ = "rooms"

    # Identitas utama setiap room
    room_id = Column(Integer, primary_key=True, autoincrement=True)

    # Menyimpan nama dan deskripsi room
    nama_room = Column(String(255), nullable=False)
    deskripsi = Column(Text, nullable=True)
    
    # Menyimpan lokasi file foto profil room
    foto_room = Column(String(255), nullable=True)

    # Menghubungkan room dengan admin yang membuatnya
    admin_id = Column(
        Integer,
        ForeignKey("admin.admin_id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False
    )

    # Menentukan apakah room masih aktif atau sudah dinonaktifkan
    status_aktif = Column(Boolean, nullable=False, server_default="1")

    # Mencatat waktu pembuatan room
    waktu_dibuat = Column(DateTime, server_default=func.current_timestamp())

    # Mencatat waktu terakhir informasi room diperbarui
    waktu_diubah = Column(DateTime, nullable=True)