from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from app.api.auth import router as auth_router
from app.api.rooms import router as rooms_router, admin_rooms_router
from app.websocket.chat import router as chat_router
from app.core.config import UPLOAD_DIR, MESSAGE_FILE_DIR
from app.api.profile import router as profile_router
from fastapi.middleware.cors import CORSMiddleware
from app.api.messages import router as messages_router

# Membuat aplikasi FastAPI
app = FastAPI(
    title="Discord Mini API",
    description="Backend aplikasi Discord Mini",
    version="1.0.0"
)

# Mengizinkan frontend mengakses backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:3000",
        "http://localhost:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Menyediakan akses URL untuk file yang diunggah
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MESSAGE_FILE_DIR.mkdir(parents=True, exist_ok=True)

app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

# Mendaftarkan router autentikasi dan pengelolaan room
app.include_router(auth_router)
app.include_router(profile_router)
app.include_router(messages_router)
app.include_router(rooms_router)
app.include_router(admin_rooms_router)
app.include_router(chat_router)

# Endpoint untuk memeriksa status backend
@app.get("/")
def root():
    return {"message": "Discord Mini API berjalan"}