from sqlalchemy import create_engine
from sqlalchemy.engine import URL
from sqlalchemy.orm import declarative_base, sessionmaker

from app.core.config import (
    DB_HOST,
    DB_PORT,
    DB_NAME,
    DB_USER,
    DB_PASSWORD
)

# Membentuk alamat koneksi ke database MySQL
DATABASE_URL = URL.create(
    drivername="mysql+pymysql",
    username=DB_USER,
    password=DB_PASSWORD,
    host=DB_HOST,
    port=DB_PORT,
    database=DB_NAME,
    query={"charset": "utf8mb4"}
)

# Membuat engine sebagai penghubung aplikasi dengan MySQL
engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True
)

# Membuat session untuk menjalankan operasi database
SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

# Menjadi dasar bagi seluruh model tabel database
Base = declarative_base()

# Menyediakan koneksi database untuk setiap proses API
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()