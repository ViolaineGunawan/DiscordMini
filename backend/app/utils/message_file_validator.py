from fastapi import UploadFile, HTTPException
from pathlib import Path
import io
import zipfile

MAX_FILE_SIZE = 10 * 1024 * 1024
MAX_TOTAL_FILE_SIZE = 25 * 1024 * 1024

ALLOWED_EXTENSIONS = {
    ".jpg", ".jpeg", ".png", ".webp",
    ".pdf", ".doc", ".docx",
    ".xls", ".xlsx", ".txt", ".zip"
}

ALLOWED_CONTENT_TYPES = {
    ".jpg": {"image/jpeg", "image/pjpeg", "application/octet-stream"},
    ".jpeg": {"image/jpeg", "image/pjpeg", "application/octet-stream"},
    ".png": {"image/png", "application/octet-stream"},
    ".webp": {"image/webp", "application/octet-stream"},
    ".pdf": {"application/pdf", "application/octet-stream"},
    ".doc": {"application/msword", "application/octet-stream"},
    ".docx": {
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/zip",
        "application/octet-stream"
    },
    ".xls": {"application/vnd.ms-excel", "application/octet-stream"},
    ".xlsx": {
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/zip",
        "application/octet-stream"
    },
    ".txt": {"text/plain", "application/octet-stream"},
    ".zip": {"application/zip", "application/x-zip-compressed",
             "application/octet-stream"}
}

async def validate_message_file(file: UploadFile):
    original_filename = (file.filename or "").replace("\\", "/")
    filename = original_filename.split("/")[-1]
    extension = Path(filename).suffix.lower()

    if not filename or extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Format file tidak diperbolehkan."
        )

    if len(filename) > 255:
        raise HTTPException(
            status_code=400,
            detail="Nama file maksimal 255 karakter."
        )

    content_type = (file.content_type or "").lower()

    if content_type not in ALLOWED_CONTENT_TYPES[extension]:
        raise HTTPException(
            status_code=400,
            detail="Tipe file tidak sesuai dengan ekstensi file."
        )

    contents = await file.read(MAX_FILE_SIZE + 1)

    if len(contents) > MAX_FILE_SIZE:
        await file.seek(0)
        raise HTTPException(
            status_code=400,
            detail="Ukuran setiap file maksimal 10 MB."
        )

    if not contents:
        raise HTTPException(
            status_code=400,
            detail="File tidak boleh kosong."
        )

    signatures = {
        ".jpg": b"\xff\xd8\xff",
        ".jpeg": b"\xff\xd8\xff",
        ".png": b"\x89PNG\r\n\x1a\n",
        ".doc": b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1",
        ".xls": b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
    }

    if extension in signatures:
        if not contents.startswith(signatures[extension]):
            raise HTTPException(
                status_code=400,
                detail="Isi file tidak sesuai dengan format yang dipilih."
            )

    if extension == ".webp":
        if contents[:4] != b"RIFF" or contents[8:12] != b"WEBP":
            raise HTTPException(
                status_code=400,
                detail="Isi file bukan gambar WEBP yang valid."
            )

    if extension == ".pdf":
        if b"%PDF-" not in contents[:1024]:
            raise HTTPException(
                status_code=400,
                detail="Isi file bukan dokumen PDF yang valid."
            )

    if extension in {".docx", ".xlsx", ".zip"}:
        try:
            with zipfile.ZipFile(io.BytesIO(contents)) as archive:
                if len(archive.infolist()) > 1000:
                    raise ValueError()

                if extension == ".docx":
                    if "word/document.xml" not in archive.namelist():
                        raise ValueError()

                elif extension == ".xlsx":
                    if "xl/workbook.xml" not in archive.namelist():
                        raise ValueError()

        except (zipfile.BadZipFile, ValueError):
            raise HTTPException(
                status_code=400,
                detail="Struktur file tidak valid."
            )

    if extension == ".txt":
        try:
            contents.decode("utf-8-sig")
        except UnicodeDecodeError:
            raise HTTPException(
                status_code=400,
                detail="File TXT harus menggunakan encoding UTF-8."
            )

    await file.seek(0)

    return contents