from sqlalchemy import (
    Column, BigInteger, Integer, String, Text,
    DateTime, ForeignKey, CHAR, Boolean, func
)
from app.db.database import Base


# Menghubungkan class Message dengan tabel pesan di MySQL
class Message(Base):
    __tablename__ = "pesan"

    # Identitas unik setiap pesan
    pesan_id = Column(BigInteger, primary_key=True, autoincrement=True)

    # Menghubungkan pesan dengan room tempat pesan dikirim
    room_id = Column(
        Integer,
        ForeignKey("rooms.room_id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False
    )

    # Menyimpan username pengirim sebagai identitas pada riwayat pesan
    username = Column(String(255), nullable=False)

    # Menyimpan hash token untuk memverifikasi pemilik pesan
    pengirim_token_hash = Column(CHAR(64), nullable=False)

    # Menyimpan isi pesan teks; boleh kosong untuk pesan yang hanya berisi file
    isi_pesan = Column(Text, nullable=True)

    # Mencatat waktu pesan dikirim secara otomatis
    waktu_pesan = Column(DateTime, server_default=func.current_timestamp())

    # Mencatat waktu terakhir pesan diedit
    waktu_diubah = Column(DateTime, nullable=True)

    # Menandai apakah pesan sudah dihapus
    status_dihapus = Column(Boolean, nullable=False, server_default="0")