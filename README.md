# OurWallet

Aplikasi pencatat keuangan rumah tangga di Cloudflare Workers dengan database Turso (mendukung multi-keluarga, Masuk dengan Google, kode undangan, setup Gmail 1-klik, dan tautan Shortcut iPhone).

```
Masuk dengan Google ─┬─ sudah terdaftar / email lama cocok ─→ dashboard
                     └─ akun baru ─┬─ kode undangan ────────→ gabung keluarga (anggota)
                                   └─ kode pendaftaran ─────→ keluarga baru (pemilik)
```

## Konfigurasi Cloudflare & Google OAuth

1. **Google Cloud Console** (`console.cloud.google.com`):
   - Buat/pilih project → buka **Google Auth Platform** → isi nama aplikasi & email, pilih Audience: **External**.
   - **Clients → Create client → Web application**.
   - **Authorized redirect URIs**: `https://ALAMAT-WEBSITE-ANDA.workers.dev/api/auth/google/callback` (contoh: `https://ourwallet.dayatnur96.workers.dev/api/auth/google/callback`).
   - Salin **Client ID** dan **Client secret**.
   - Di menu **Audience**, klik **Publish app** (atau masukkan email pengguna di daftar Test users).
2. **Cloudflare → Workers & Pages → `ourwallet` → Settings → Variables and Secrets** (bagian Runtime), pastikan Secret berikut terisi:
   - `TURSO_DATABASE_URL` *(tetap pakai database Turso yang sudah ada)*
   - `TURSO_AUTH_TOKEN` *(tetap pakai token yang sudah ada)*
   - `SESSION_SECRET` *(tetap pakai secret yang sudah ada)*
   - `GOOGLE_CLIENT_ID` *(baru — dari Google Cloud Console)*
   - `GOOGLE_CLIENT_SECRET` *(baru — dari Google Cloud Console)*
   - `SIGNUP_CODE` *(baru — kode rahasia bagi orang yang ingin membuat ruang keluarga baru)*
   - `SHORTCUT_URL` *(opsional — tautan iCloud Shortcut `https://www.icloud.com/shortcuts/...`)*
3. **Migrasi otomatis akun lama:** Pengguna lama di database `ourwallet` yang emailnya sama dengan email akun Google akan otomatis tertaut (`google_sub`) saat pertama kali klik **Masuk dengan Google** tanpa kehilangan data rekening atau transaksi.

## Mengundang & mengelola anggota

Pengaturan → Anggota keluarga → **＋ Buat kode undangan** (berlaku 24 jam, sekali pakai). Pemilik ruang juga dapat membatalkan kode atau mengeluarkan anggota.

## Pengembangan lokal

Butuh Node.js 22 atau lebih baru.

```bash
npm ci
cp .dev.vars.example .dev.vars
npm run dev
npm test
```

Untuk uji login lokal, tambahkan redirect URI `http://localhost:8787/api/auth/google/callback`.

## Panduan integrasi

- [Impor email bank lewat Gmail (setup 1-klik)](PANDUAN_GMAIL_BCA.md)
- [Shortcut iPhone & scan struk](PANDUAN_SHORTCUT_IPHONE.md)
- [Referensi format email bank](REFERENSI_EMAIL_BANK.md)
