from sqlalchemy import Column, BigInteger, String, DateTime, ForeignKey, func
from app.db.database import Base


# Menghubungkan class MessageFile dengan tabel pesan_file di MySQL
class MessageFile(Base):
    __tablename__ = "pesan_file"

    # Identitas unik setiap file yang dikirim
    pesan_file_id = Column(BigInteger, primary_key=True, autoincrement=True)

    # Menghubungkan file dengan pesan yang menjadi induknya
    pesan_id = Column(
        BigInteger,
        ForeignKey("pesan.pesan_id", onupdate="CASCADE", ondelete="CASCADE"),
        nullable=False
    )

    # Menyimpan nama asli file dari perangkat pengirim
    nama_asli = Column(String(255), nullable=False)

    # Menyimpan nama file baru yang dibuat oleh backend
    # Nama ini harus unik agar file tidak saling menimpa
    nama_simpan = Column(String(255), nullable=False, unique=True)

    # Menyimpan jenis file berdasarkan MIME type
    jenis_file = Column(String(100), nullable=False)

    # Menyimpan ukuran file dalam satuan byte
    ukr_file = Column(BigInteger, nullable=False)

    # Menyimpan lokasi file pada penyimpanan server
    lokasi_file = Column(String(255), nullable=False)

    # Mencatat waktu file dikirim secara otomatis
    waktu_kirim = Column(DateTime, server_default=func.current_timestamp())