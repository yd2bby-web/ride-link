# RIDE LINK Backend - Sprint 2 / Tahap 1

Backend awal untuk API tema touring dan pintu masuk anggota. Frontend Sprint 1 tidak diubah pada paket ini.

## Isi tahap ini
- FastAPI + SQLite (database lokal otomatis dibuat saat server pertama kali berjalan).
- API publik untuk daftar tema dan tema aktif.
- API Admin untuk membuat, mengedit, dan mengaktifkan tema.
- Kunci Admin diperiksa di server melalui header `X-Admin-Key`.
- API login anggota hanya menerima tema yang sedang aktif.

## Menjalankan di Windows (PowerShell)
1. Buka terminal di folder `RIDE_LINK_MVP_V1\backend`.
2. Buat virtual environment:
   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```
   Jika PowerShell memblokir aktivasi, gunakan Command Prompt atau jalankan `.venv\Scripts\python.exe` secara langsung.
3. Install dependensi:
   ```powershell
   py -m pip install -r requirements.txt
   ```
4. Salin `.env.example` menjadi `.env`, lalu ganti `RIDE_LINK_ADMIN_KEY` dengan kunci rahasia panjang milik Admin. Jangan bagikan kunci ini dan jangan masukkan ke frontend.
5. Jalankan server:
   ```powershell
   py -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
   ```
6. Buka dokumentasi API: http://127.0.0.1:8000/docs

## Endpoint
- `GET /api/health`
- `GET /api/themes`
- `GET /api/themes/active`
- `GET /api/admin/themes` (Admin)
- `POST /api/admin/themes` (Admin; JSON `{ "name": "TOURING ..." }`)
- `PATCH /api/admin/themes/{id}` (Admin; JSON `{ "name": "..." }`)
- `POST /api/admin/themes/{id}/activate` (Admin)
- `POST /api/member/login` (JSON `{ "member_name": "Aris", "theme_id": 1 }`)

Untuk endpoint Admin, kirim header `X-Admin-Key` dengan nilai yang sama seperti `RIDE_LINK_ADMIN_KEY` di `.env`.

## Catatan keamanan dan cakupan
Ini backend Sprint 2 tahap awal, belum sistem produksi. Login anggota saat ini membuat token sesi MVP, tetapi belum ada akun/password anggota, refresh-token, rate limiting, TLS termination, audit log, atau manajemen grup. Jangan membuka port server ini ke internet publik sebelum lapisan keamanan produksi ditambahkan. Hak akses Officer Room dan Private Room tetap harus ditegakkan di server pada tahap room authorization.
