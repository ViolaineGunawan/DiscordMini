# API CONTRACT — DISCORD MINI

**Versi:** 1.0  
**Status:** Acuan integrasi frontend–backend  
**Backend:** Python, FastAPI, SQLAlchemy, MySQL  
**Frontend:** HTML, CSS, JavaScript  
**Realtime:** WebSocket  
**Voice call:** WebRTC audio 1-to-1

> Dokumen ini menetapkan format komunikasi yang harus diikuti frontend dan backend. Endpoint yang belum dibuat ditandai sebagai **Rencana**. Perubahan kontrak harus dibicarakan bersama agar frontend dan backend tetap kompatibel.

---

## 1. Aturan utama aplikasi

1. Homepage dapat dibuka tanpa login.
2. Client tidak memiliki akun, tidak perlu registrasi, dan tidak perlu login.
3. Hanya admin yang login. Tidak ada fitur Sign Up admin dari halaman publik; akun admin dibuat melalui proses setup backend.
4. Client melihat daftar room aktif, memilih room, lalu memasukkan username untuk bergabung.
5. Tidak ada kode invite. Client masuk melalui daftar room yang tersedia di homepage.
6. Username harus unik secara global di seluruh room selama sedang aktif. Pengecekan tidak membedakan huruf besar/kecil dan mengabaikan spasi di awal/akhir. Contoh: `Sia`, `sia`, dan ` Sia ` dianggap username yang sama.
7. Saat koneksi client terputus atau client meninggalkan room, username dilepaskan dan dapat digunakan kembali.
8. Hanya admin yang dapat membuat, mengubah, dan menonaktifkan room.
9. Room dinonaktifkan dengan mengubah `status_aktif` menjadi `0`, bukan menghapus permanen. Riwayat pesan room tetap dipertahankan.
10. Client hanya dapat mengedit dan menghapus pesan miliknya sendiri. Username bukan bukti kepemilikan pesan; backend memakai token identitas client.
11. Voice call untuk ruang lingkup awal adalah audio 1-to-1. Tidak ada video call dan group voice call pada versi awal.

## 2. Konvensi komunikasi

### 2.1 Base URL

Pengembangan pada komputer server:

```text
API_BASE_URL = http://127.0.0.1:8000
WS_BASE_URL  = ws://127.0.0.1:8000
```

Jika frontend dibuka dari laptop lain dalam jaringan lokal, `127.0.0.1` harus diganti dengan IP LAN laptop server, misalnya:

```text
API_BASE_URL = http://192.168.1.10:8000
WS_BASE_URL  = ws://192.168.1.10:8000
```

Alamat IP di atas hanya contoh. Gunakan IP laptop yang benar-benar menjalankan FastAPI. `127.0.0.1` pada laptop client menunjuk ke laptop client itu sendiri, bukan laptop server.

### 2.2 Format data

- REST API menggunakan JSON, kecuali endpoint upload file yang menggunakan `multipart/form-data`.
- Nama properti JSON menggunakan `snake_case` dan mengikuti nama field yang ditetapkan di dokumen ini.
- Waktu dikirim sebagai string ISO 8601 dengan zona waktu yang jelas, misalnya `2026-11-22T08:30:00Z`.
- Backend tidak boleh mengirim `pengirim_token_hash` kepada frontend.
- Password, JWT, dan `client_token` tidak boleh ditulis ke log aplikasi.

### 2.3 Format error REST

Gunakan format standar FastAPI:

```json
{
  "detail": "Pesan kesalahan"
}
```

Status umum:

| HTTP status | Arti | Contoh penggunaan |
|---|---|---|
| `200 OK` | Permintaan berhasil | Login, mengambil data, edit status |
| `201 Created` | Data berhasil dibuat | Membuat room |
| `400 Bad Request` | Data atau alur permintaan tidak valid | Isi pesan kosong |
| `401 Unauthorized` | Belum login atau token admin tidak valid | Mengakses fitur admin tanpa JWT |
| `403 Forbidden` | Identitas dikenali tetapi tidak berhak melakukan tindakan | Mengedit pesan milik client lain |
| `404 Not Found` | Data tidak ditemukan | Room atau pesan tidak tersedia |
| `409 Conflict` | Bertentangan dengan keadaan saat ini | Username sedang digunakan |
| `413 Content Too Large` | File melebihi batas ukuran | Upload file terlalu besar |
| `415 Unsupported Media Type` | Jenis file tidak didukung | Upload tipe file yang tidak diizinkan |
| `422 Unprocessable Entity` | Format input tidak sesuai validasi | Field wajib kosong atau tipe salah |

## 3. Identitas dan autentikasi

### 3.1 Admin

Admin menggunakan JWT. Semua endpoint di bawah `/admin/...` harus menyertakan header:

```http
Authorization: Bearer <access_token>
```

JWT diperoleh dari `POST /auth/login`. Masa berlaku mengikuti konfigurasi backend, saat ini direncanakan 60 menit.

### 3.2 Client

Client tidak login. Saat pertama kali berhasil bergabung melalui WebSocket, backend membuat `client_token` acak dan mengirimkannya pada event `joined`.

Frontend harus:

- Menyimpan token pada `sessionStorage`, misalnya dengan key `discord_mini_client_token`.
- Menyertakan token tersebut ketika melakukan join ulang setelah refresh atau koneksi terputus.
- Menggunakan token pada header `X-Client-Token` untuk REST API yang memerlukan identitas client.
- Tidak mengirim token di URL, tidak menampilkan token kepada pengguna, dan tidak menyimpan hash token.

Contoh header:

```http
X-Client-Token: <client_token>
```

Token ini adalah kredensial kepemilikan pesan. Siapa pun yang mendapatkan token dapat berpotensi bertindak sebagai pemiliknya. Jangan membagikannya.

### 3.3 Perbedaan `client_id` dan `client_token`

| Identitas | Fungsi | Masa berlaku |
|---|---|---|
| `client_id` | Mengidentifikasi satu koneksi WebSocket yang sedang aktif; dipakai untuk daftar anggota dan tujuan signaling voice call | Dibuat ulang setiap koneksi |
| `client_token` | Mengidentifikasi pemilik pesan; backend menyimpan hash SHA-256-nya pada `pesan.pengirim_token_hash` | Dipakai kembali oleh tab browser selama sesi client |

Frontend sebaiknya juga menyimpan username sesi pada `sessionStorage`, misalnya `discord_mini_username`, dan mengirim username yang sama ketika memakai kembali token. Jika pengguna ingin berganti identitas, frontend harus menghapus token dan username sesi, lalu bergabung sebagai identitas baru. Identitas baru tidak dapat mengedit pesan milik token lama.

## 4. Endpoint REST

### 4.1 Autentikasi admin

#### `POST /auth/login`

**Akses:** publik  
**Status implementasi:** sudah ditulis di backend; perlu diuji end-to-end.

Request:

```json
{
  "username": "admin1_visqya",
  "password": "password_admin"
}
```

Response `200 OK`:

```json
{
  "access_token": "<jwt>",
  "token_type": "bearer",
  "expires_in": 3600,
  "admin_id": 1,
  "username": "admin1_visqya"
}
```

Jika username atau password salah, kembalikan `401` dengan pesan umum `Username atau password salah`.

### 4.2 Daftar room untuk homepage client

#### `GET /rooms`

**Akses:** publik  
**Status implementasi:** rencana.

Hanya mengembalikan room dengan `status_aktif = 1`.

Response `200 OK`:

```json
[
  {
    "room_id": 1,
    "nama_room": "Diskusi Informatika",
    "deskripsi": "Tempat diskusi mahasiswa Informatika",
    "status_aktif": true,
    "waktu_dibuat": "2026-11-22T08:30:00Z"
  }
]
```

Frontend menampilkan daftar tersebut pada homepage. `admin_id` tidak perlu ditampilkan kepada client.

### 4.3 Daftar room untuk dashboard admin

#### `GET /admin/rooms`

**Akses:** admin dengan JWT  
**Status implementasi:** rencana.

Mengembalikan seluruh room, termasuk room yang sudah dinonaktifkan.

Response `200 OK` menggunakan format array room seperti `GET /rooms`, tetapi menyertakan `status_aktif` untuk setiap room.

### 4.4 Membuat room

#### `POST /admin/rooms`

**Akses:** admin dengan JWT  
**Status implementasi:** rencana.

Request:

```json
{
  "nama_room": "Diskusi Informatika",
  "deskripsi": "Tempat diskusi mahasiswa Informatika"
}
```

`admin_id` diambil dari JWT oleh backend. Frontend tidak mengirim `admin_id`.

Response `201 Created`:

```json
{
  "room_id": 1,
  "nama_room": "Diskusi Informatika",
  "deskripsi": "Tempat diskusi mahasiswa Informatika",
  "admin_id": 1,
  "status_aktif": true,
  "waktu_dibuat": "2026-11-22T08:30:00Z"
}
```

### 4.5 Melihat detail room admin

#### `GET /admin/rooms/{room_id}`

**Akses:** admin dengan JWT  
**Status implementasi:** rencana.

Mengembalikan detail satu room, termasuk room nonaktif. Jika ID tidak ditemukan, kembalikan `404`.

### 4.6 Mengubah informasi room

#### `PATCH /admin/rooms/{room_id}`

**Akses:** admin dengan JWT  
**Status implementasi:** rencana.

Request dapat berisi satu atau kedua field berikut:

```json
{
  "nama_room": "Diskusi Backend",
  "deskripsi": "Diskusi pemrograman backend"
}
```

Hanya field yang dikirim yang diubah. Response berisi objek room terbaru.

### 4.7 Mengaktifkan atau menonaktifkan room

#### `PATCH /admin/rooms/{room_id}/status`

**Akses:** admin dengan JWT  
**Status implementasi:** rencana.

Request untuk menonaktifkan:

```json
{
  "status_aktif": false
}
```

Request untuk mengaktifkan kembali:

```json
{
  "status_aktif": true
}
```

Room nonaktif tidak muncul pada `GET /rooms` dan tidak menerima client baru. Client yang sedang berada di room tersebut diputus saat room dinonaktifkan, lalu username aktif mereka dilepaskan. Riwayat pesan tidak dihapus. Tidak disediakan endpoint hapus permanen room pada versi awal.

### 4.8 Mengambil riwayat pesan

#### `GET /rooms/{room_id}/messages`

**Akses:** client yang sudah bergabung aktif ke room tersebut dan mengirim `X-Client-Token`  
**Status implementasi:** rencana.

Query parameter:

| Parameter | Wajib | Ketentuan |
|---|---|---|
| `limit` | Tidak | Default 50, maksimum 100 |
| `before_id` | Tidak | Mengambil pesan yang ID-nya lebih kecil dari nilai ini untuk pagination |

Contoh:

```http
GET /rooms/1/messages?limit=50
X-Client-Token: <client_token>
```

Response `200 OK`:

```json
{
  "items": [
    {
      "pesan_id": 105,
      "room_id": 1,
      "username": "Sia",
      "isi_pesan": "Halo semuanya",
      "waktu_pesan": "2026-11-22T08:30:00Z",
      "waktu_diubah": null,
      "status_dihapus": false,
      "files": []
    }
  ],
  "has_more": false,
  "next_before_id": null
}
```

Urutkan pesan yang dikirim ke frontend dari paling lama ke paling baru. Pesan yang sudah dihapus tetap dapat muncul sebagai penanda dengan `status_dihapus: true` dan `isi_pesan: null`.

### 4.9 Mengedit pesan sendiri

#### `PATCH /messages/{pesan_id}`

**Akses:** pemilik pesan dengan `X-Client-Token`  
**Status implementasi:** rencana.

Request:

```json
{
  "isi_pesan": "Teks pesan yang sudah diperbarui"
}
```

Aturan:

- Backend menghitung SHA-256 dari `X-Client-Token` lalu membandingkannya dengan `pengirim_token_hash` pada pesan.
- Jika hash tidak cocok, kembalikan `403`.
- Pesan yang sudah dihapus tidak dapat diedit.
- `username`, `room_id`, `pesan_id`, dan `pengirim_token_hash` tidak boleh diubah melalui endpoint ini.
- Backend memperbarui `waktu_diubah`.

Response `200 OK` berisi objek pesan terbaru. Backend juga mengirim event `message_updated` kepada seluruh client aktif di room yang sama.

### 4.10 Menghapus pesan sendiri

#### `DELETE /messages/{pesan_id}`

**Akses:** pemilik pesan dengan `X-Client-Token`  
**Status implementasi:** rencana.

Aturan:

- Hanya pemilik pesan yang boleh menghapusnya.
- Penghapusan menggunakan soft delete: set `status_dihapus = 1` dan `isi_pesan = NULL`.
- Pesan tetap ada sebagai penanda pada riwayat.
- Jika pesan memiliki lampiran, backend harus menghapus metadata lampiran dan file fisiknya dari folder upload agar tidak menjadi file yatim.
- Backend mengirim event `message_deleted` kepada seluruh client aktif di room tersebut.

Response `200 OK`:

```json
{
  "message": "Pesan berhasil dihapus",
  "pesan_id": 105,
  "status_dihapus": true
}
```

### 4.11 Mengunggah file

#### `POST /rooms/{room_id}/files`

**Akses:** client yang sedang aktif di room, menggunakan `X-Client-Token`  
**Status implementasi:** rencana.

Content-Type: `multipart/form-data`.

Field:

| Field | Jenis | Wajib | Fungsi |
|---|---|---|---|
| `file` | File | Ya | File yang akan dikirim |
| `isi_pesan` | Text | Tidak | Caption atau teks pendamping file |

Ketentuan awal:

- Maksimum ukuran satu file: **25 MB**.
- Tipe yang didukung: gambar JPEG, PNG, GIF, WEBP; video MP4 dan WEBM; audio MP3, WAV, OGG, M4A; dokumen PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, TXT, dan CSV.
- Backend harus memvalidasi ukuran dan tipe file; jangan hanya mempercayai ekstensi nama file dari browser.
- Backend membuat satu pesan untuk unggahan tersebut. Username diambil dari sesi client aktif, bukan dari input frontend.
- Nama file simpan dibuat unik oleh backend. File fisik disimpan di `backend/uploads/`; database menyimpan metadata.

Response `201 Created` berisi objek pesan beserta informasi lampiran, misalnya:

```json
{
  "pesan_id": 106,
  "room_id": 1,
  "username": "Sia",
  "isi_pesan": "Dokumen rapat",
  "waktu_pesan": "2026-11-22T08:35:00Z",
  "waktu_diubah": null,
  "status_dihapus": false,
  "files": [
    {
      "pesan_file_id": 12,
      "nama_asli": "catatan.pdf",
      "jenis_file": "application/pdf",
      "ukr_file": 204800,
      "download_url": "/files/12"
    }
  ]
}
```

Backend menyiarkan event `message_created` ke room setelah file dan metadata berhasil disimpan.

### 4.12 Mengunduh file

#### `GET /files/{pesan_file_id}`

**Akses:** client aktif pada room asal file, menggunakan `X-Client-Token`  
**Status implementasi:** rencana.

Backend memvalidasi token dan room sebelum mengirim file. Nama file yang diunduh sebaiknya menggunakan `nama_asli`, tetapi lokasi penyimpanan memakai nama unik buatan backend.

## 5. Protokol WebSocket untuk chat dan presence

### 5.1 Alamat WebSocket

```text
ws://127.0.0.1:8000/ws/chat
```

Gunakan IP LAN laptop server ketika diuji dari laptop client lain. Untuk deployment dengan HTTPS, gunakan `wss://`.

### 5.2 Urutan bergabung ke room

1. Frontend membuka koneksi WebSocket.
2. Setelah koneksi terbuka, frontend mengirim event `join` sebagai pesan pertama.
3. Backend memeriksa room aktif dan username global.
4. Jika diterima, backend mendaftarkan koneksi dan mengirim event `joined`.
5. Frontend menyimpan `client_token` yang diterima pada `sessionStorage`.
6. Frontend mengambil riwayat pesan melalui endpoint REST setelah join berhasil.

Pesan pertama dari frontend:

```json
{
  "type": "join",
  "data": {
    "room_id": 1,
    "username": "Sia",
    "client_token": null
  }
}
```

`client_token` bernilai `null` saat pertama kali bergabung. Pada reconnect, frontend mengirim token yang sebelumnya disimpan.

Response berhasil:

```json
{
  "type": "joined",
  "data": {
    "client_id": "connection-id",
    "client_token": "<client_token>",
    "room_id": 1,
    "username": "Sia",
    "member_count": 1,
    "members": [
      {
        "client_id": "connection-id",
        "username": "Sia"
      }
    ]
  }
}
```

Token asli hanya dikirim kepada client pemilik token melalui koneksi tersebut. Jangan sertakan token dalam broadcast ke anggota room lain.

### 5.3 Join gagal

Jika username sedang digunakan:

```json
{
  "type": "join_error",
  "data": {
    "code": "USERNAME_TAKEN",
    "message": "Username sedang digunakan. Gunakan username lain."
  }
}
```

Kode error join yang disepakati:

| Code | Arti |
|---|---|
| `USERNAME_TAKEN` | Username sedang aktif digunakan di room mana pun |
| `ROOM_NOT_FOUND` | Room tidak ditemukan |
| `ROOM_INACTIVE` | Room sudah dinonaktifkan |
| `INVALID_USERNAME` | Username kosong atau melewati batas panjang |
| `INVALID_CLIENT_TOKEN` | Token client tidak valid |

### 5.4 Mengirim pesan teks

Frontend mengirim:

```json
{
  "type": "message_send",
  "data": {
    "isi_pesan": "Halo semuanya"
  }
}
```

Backend mengambil `username`, `room_id`, dan token pemilik dari koneksi yang telah bergabung. Frontend tidak boleh menentukan sendiri username pengirim pada event ini.

Backend menyimpan pesan ke MySQL, lalu menyiarkan:

```json
{
  "type": "message_created",
  "data": {
    "pesan_id": 107,
    "room_id": 1,
    "username": "Sia",
    "isi_pesan": "Halo semuanya",
    "waktu_pesan": "2026-11-22T08:40:00Z",
    "waktu_diubah": null,
    "status_dihapus": false,
    "files": []
  }
}
```

Pesan hanya disiarkan kepada client yang berada di room yang sama.

### 5.5 Event WebSocket server lainnya

| Event | Arah | Fungsi |
|---|---|---|
| `member_joined` | Server → room | Memberitahu ada client baru |
| `member_left` | Server → room | Memberitahu client keluar/terputus |
| `message_updated` | Server → room | Memberitahu pesan diedit |
| `message_deleted` | Server → room | Memberitahu pesan dihapus |
| `error` | Server → client | Menyampaikan error pada koneksi yang aktif |

Contoh `member_joined`:

```json
{
  "type": "member_joined",
  "data": {
    "client_id": "connection-id-2",
    "username": "Andi",
    "member_count": 2
  }
}
```

Contoh `member_left`:

```json
{
  "type": "member_left",
  "data": {
    "client_id": "connection-id-2",
    "username": "Andi",
    "member_count": 1
  }
}
```

### 5.6 Keluar dari room dan disconnect

Frontend dapat mengirim:

```json
{
  "type": "leave",
  "data": {}
}
```

Koneksi WebSocket juga dapat terputus karena tab ditutup atau jaringan bermasalah. Dalam kedua kondisi, backend harus membersihkan koneksi dari manager, menghapus username dari daftar aktif, memperbarui jumlah anggota, dan menyiarkan `member_left` kepada room.

## 6. Protokol signaling voice call (WebRTC audio 1-to-1)

Audio dikirim langsung antar-browser melalui WebRTC. Backend tidak meneruskan stream audio; backend hanya meneruskan signaling melalui WebSocket.

Semua event voice harus berasal dari client yang sudah join. Backend hanya boleh meneruskan signaling kepada target yang masih aktif dan berada di room yang sama.

### 6.1 Offer

Caller mengirim:

```json
{
  "type": "voice_offer",
  "data": {
    "target_client_id": "client-id-target",
    "sdp": {}
  }
}
```

Server meneruskan `voice_offer` dan data yang sama kepada target.

### 6.2 Answer

Penerima mengirim:

```json
{
  "type": "voice_answer",
  "data": {
    "target_client_id": "client-id-caller",
    "sdp": {}
  }
}
```

### 6.3 ICE candidate

Kedua client dapat saling mengirim candidate:

```json
{
  "type": "voice_ice_candidate",
  "data": {
    "target_client_id": "client-id-tujuan",
    "candidate": {}
  }
}
```

### 6.4 Mengakhiri panggilan

```json
{
  "type": "voice_end",
  "data": {
    "target_client_id": "client-id-tujuan"
  }
}
```

Ruang lingkup versi awal hanya satu caller dan satu penerima dalam satu room. Video call dan group call tidak termasuk.

## 7. Ringkasan endpoint

| Method | Endpoint | Akses | Status |
|---|---|---|---|
| `POST` | `/auth/login` | Publik | Sudah ditulis; perlu diuji |
| `GET` | `/rooms` | Publik | Rencana |
| `GET` | `/admin/rooms` | Admin JWT | Rencana |
| `POST` | `/admin/rooms` | Admin JWT | Rencana |
| `GET` | `/admin/rooms/{room_id}` | Admin JWT | Rencana |
| `PATCH` | `/admin/rooms/{room_id}` | Admin JWT | Rencana |
| `PATCH` | `/admin/rooms/{room_id}/status` | Admin JWT | Rencana |
| `GET` | `/rooms/{room_id}/messages` | Client token + aktif di room | Rencana |
| `PATCH` | `/messages/{pesan_id}` | Pemilik pesan | Rencana |
| `DELETE` | `/messages/{pesan_id}` | Pemilik pesan | Rencana |
| `POST` | `/rooms/{room_id}/files` | Client token + aktif di room | Rencana |
| `GET` | `/files/{pesan_file_id}` | Client token + aktif di room | Rencana |
| `WS` | `/ws/chat` | Join event client | Rencana |

## 8. Checklist implementasi frontend

### Homepage dan client

- [ ] Panggil `GET /rooms` saat homepage dibuka.
- [ ] Tampilkan room aktif saja.
- [ ] Sediakan input username sebelum join.
- [ ] Buka WebSocket ke `/ws/chat` dan kirim event `join`.
- [ ] Tampilkan pesan error jika username sedang digunakan atau room tidak aktif.
- [ ] Simpan `client_token` dan username sesi setelah event `joined` diterima.
- [ ] Ambil riwayat melalui `GET /rooms/{room_id}/messages` setelah join berhasil.
- [ ] Tampilkan pesan masuk dari event `message_created`.
- [ ] Perbarui tampilan ketika menerima `message_updated`, `message_deleted`, `member_joined`, dan `member_left`.
- [ ] Kirim edit/hapus dengan `X-Client-Token`.
- [ ] Unggah file menggunakan `multipart/form-data`.
- [ ] Implementasikan UI voice call 1-to-1 berdasarkan event signaling.

### Admin

- [ ] Tampilkan tombol Sign In pada homepage.
- [ ] Kirim login ke `POST /auth/login`.
- [ ] Simpan JWT selama sesi admin dan kirim `Authorization: Bearer ...` pada request admin.
- [ ] Tampilkan dashboard setelah login berhasil.
- [ ] Implementasikan tambah, edit, dan aktif/nonaktif room.
- [ ] Tidak menyediakan Sign Up admin publik.

## 9. Catatan implementasi backend dan pengujian

1. Semua endpoint admin harus memvalidasi JWT di backend. Menyembunyikan tombol pada frontend saja bukan perlindungan akses.
2. Validasi kepemilikan pesan harus dilakukan backend dengan membandingkan hash `X-Client-Token` terhadap `pengirim_token_hash`. Jangan percaya `username` atau `pesan_id` dari frontend sebagai bukti kepemilikan.
3. Pengecekan username dan pendaftaran koneksi harus atomik agar dua client yang join bersamaan tidak memperoleh username yang sama.
4. Manager koneksi saat ini menyimpan data aktif di memori. Untuk proyek demo awal, jalankan satu proses Uvicorn (satu worker). Beberapa worker memerlukan penyimpanan bersama seperti Redis.
5. Pengujian multi konkuren wajib dilakukan: beberapa client join bersamaan, mengirim pesan bersamaan, menerima broadcast hanya dari room masing-masing, dan disconnect tanpa mengganggu client lain.
6. Untuk pengujian dari perangkat lain, buka port backend pada jaringan lokal dan gunakan IP LAN server. Jangan membuka port MySQL `3306` ke internet.
7. Saat deployment, gunakan HTTPS/WSS. WebRTC dapat memerlukan konfigurasi STUN/TURN agar koneksi audio berhasil di berbagai jaringan.
8. Batas file 25 MB dan daftar tipe file pada dokumen ini adalah ketentuan awal MVP. Perubahan harus disepakati sebelum frontend membuat validasi sendiri.

## 10. Status pekerjaan saat dokumen dibuat

**Sudah dibuat pada backend:**

- Database MySQL `discord_mini` dan tabel `admin`, `rooms`, `pesan`, `pesan_file`.
- Koneksi SQLAlchemy dan pemuatan empat model.
- Kolom `pengirim_token_hash`, `waktu_diubah`, dan `status_dihapus` pada tabel `pesan`.
- Fungsi pembuatan dan hashing token client.
- Kerangka `ConnectionManager` untuk koneksi aktif, username, dan anggota room.
- Hashing password Argon2 dan fungsi pembuatan/validasi JWT.
- Pembuatan akun admin pertama melalui terminal.
- Schema dan route `POST /auth/login` serta pendaftaran router di aplikasi FastAPI.

**Belum selesai dan menjadi pekerjaan berikutnya:**

- Menguji login admin secara end-to-end melalui `/docs`.
- Dependency untuk memvalidasi JWT admin pada setiap endpoint admin.
- CRUD room dan endpoint daftar room publik.
- Endpoint WebSocket join/chat/presence yang menggunakan `ConnectionManager`.
- Riwayat pesan, edit, hapus, dan broadcast perubahan.
- Upload/download file dan validasi file.
- Signaling WebRTC audio 1-to-1.
- Integrasi penuh dengan frontend dan pengujian multi konkuren.

---

**Aturan perubahan:** jika salah satu pihak perlu mengubah nama endpoint, field JSON, event WebSocket, atau aturan akses, perubahan harus dikomunikasikan dan dokumen ini diperbarui sebelum kode frontend dan backend dilanjutkan secara terpisah.
