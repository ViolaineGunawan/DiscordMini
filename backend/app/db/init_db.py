import getpass

from app.db.database import SessionLocal
from app.models.admin import Admin
from app.core.security import hash_password


# Membuat akun admin pertama melalui terminal
def create_admin():
    db = SessionLocal()

    try:
        print("=== PEMBUATAN AKUN ADMIN ===")

        # Meminta username admin
        username = input("Masukkan username admin: ").strip()

        if not username or len(username) > 50:
            print("Username harus berisi 1-50 karakter.")
            return

        # Memeriksa apakah username sudah digunakan
        existing_admin = db.query(Admin).filter(
            Admin.username == username
        ).first()

        if existing_admin:
            print("Username sudah digunakan.")
            return

        # Meminta password tanpa menampilkannya di terminal
        password = getpass.getpass("Masukkan password: ")
        confirm_password = getpass.getpass("Ulangi password: ")

        # Memastikan password memenuhi ketentuan
        if len(password) < 8:
            print("Password minimal 8 karakter.")
            return

        if password != confirm_password:
            print("Password tidak cocok.")
            return

        # Mengubah password menjadi hash sebelum disimpan
        admin = Admin(
            username=username,
            admin_pw=hash_password(password)
        )

        # Menyimpan akun admin ke database
        db.add(admin)
        db.commit()

        print("Akun admin berhasil dibuat!")

    except Exception as error:
        # Membatalkan perubahan jika terjadi kesalahan
        db.rollback()
        print("Gagal membuat akun admin:", error)

    finally:
        # Menutup sesi database setelah proses selesai
        db.close()


# Menjalankan proses ketika file dieksekusi langsung
if __name__ == "__main__":
    create_admin()