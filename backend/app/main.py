
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware

# Database
from app.db.database import Base, engine

# Import seluruh model agar terdaftar di SQLAlchemy
import app.models

# API routers
from app.api.auth import router as auth_router
from app.api.rooms import router as rooms_router, admin_rooms_router
from app.websocket.chat import router as chat_router
from app.api.profile import router as profile_router
from app.api.messages import router as messages_router

# Config
from app.core.config import UPLOAD_DIR, MESSAGE_FILE_DIR


app = FastAPI(
    title="Discord Mini API",
    description="Backend aplikasi Discord Mini",
    version="1.0.0"
)


# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:3000",
        "http://localhost:3000",
        "https://gracious-dedication-production-388c257e.up.railway.app",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Membuat seluruh tabel yang belum tersedia
@app.on_event("startup")
def initialize_database():
    print("========== DATABASE INITIALIZATION ==========")

    try:
        print("Database URL:", engine.url.render_as_string(hide_password=True))
        print("Models terdaftar:", list(Base.metadata.tables.keys()))

        Base.metadata.create_all(bind=engine)

        print("TABEL BERHASIL DIPERIKSA / DIBUAT")

        with engine.connect() as connection:
            result = connection.exec_driver_sql("SHOW TABLES")
            print("HASIL SHOW TABLES:", result.fetchall())

    except Exception as e:
        print("DATABASE INITIALIZATION ERROR:", repr(e))
        raise

    
# Direktori upload
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MESSAGE_FILE_DIR.mkdir(parents=True, exist_ok=True)

app.mount(
    "/uploads",
    StaticFiles(directory=UPLOAD_DIR),
    name="uploads"
)


# Registrasi router
app.include_router(auth_router)
app.include_router(profile_router)
app.include_router(messages_router)
app.include_router(rooms_router)
app.include_router(admin_rooms_router)
app.include_router(chat_router)


# Status backend
@app.get("/")
def root():
    return {
        "message": "Discord Mini API berjalan",
        "database": "connected"
    }
