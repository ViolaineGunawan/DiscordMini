from getpass import getpass

from app.db.database import SessionLocal
from app.models.admin import Admin
from app.core.security import hash_password


# Membuka koneksi database
db = SessionLocal()

try:
    # Mencari akun admin berdasarkan username
    username = input("Username admin: ")
    admin = db.query(Admin).filter(
        Admin.username == username
    ).first()

    if not admin:
        print("Akun admin tidak ditemukan.")
    else:
        # Meminta password baru secara tersembunyi
        new_password = getpass("Password baru: ")
        confirm_password = getpass("Konfirmasi password: ")

        # Memeriksa ketentuan password
        if len(new_password) < 8:
            print("Password minimal 8 karakter.")
        elif new_password != confirm_password:
            print("Konfirmasi password tidak cocok.")
        else:
            # Mengubah password menjadi hash sebelum disimpan
            admin.admin_pw = hash_password(new_password)
            db.commit()

            print("Password admin berhasil diperbarui.")

except Exception as error:
    db.rollback()
    print("Gagal memperbarui password:", error)

finally:
    # Menutup koneksi database
    db.close()