from fastapi import UploadFile, HTTPException

# Batas ukuran foto maksimal 2 MB
MAX_IMAGE_SIZE = 2 * 1024 * 1024

# Signature awal setiap format gambar yang diperbolehkan
IMAGE_SIGNATURES = {
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/png": (b"\x89PNG\r\n\x1a\n",),
    "image/webp": (b"RIFF",)
}


# Memvalidasi format dan ukuran foto room
async def validate_room_photo(file: UploadFile):

    # Membaca maksimal 2 MB + 1 byte
    contents = await file.read(MAX_IMAGE_SIZE + 1)

    # Memastikan ukuran file tidak melebihi 2 MB
    if len(contents) > MAX_IMAGE_SIZE:
        await file.seek(0)
        raise HTTPException(
            status_code=400,
            detail="Ukuran foto maksimal 2 MB."
        )

    # Memeriksa signature file berdasarkan isi sebenarnya
    valid_type = None

    for content_type, signatures in IMAGE_SIGNATURES.items():
        for signature in signatures:
            if contents.startswith(signature):
                valid_type = content_type
                break

        if valid_type:
            break

    # Memastikan file benar-benar menggunakan format yang diizinkan
    if valid_type is None:
        await file.seek(0)
        raise HTTPException(
            status_code=400,
            detail="File harus berupa gambar JPG, PNG, atau WEBP yang valid."
        )

    # Memeriksa konsistensi MIME type dengan isi file
    if file.content_type != valid_type:
        await file.seek(0)
        raise HTTPException(
            status_code=400,
            detail="Tipe file tidak sesuai dengan isi gambar."
        )

    # Mengembalikan posisi pembacaan file ke awal
    await file.seek(0)

    return contents