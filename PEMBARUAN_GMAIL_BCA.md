# Pembaruan OurWallet 2.20.1 — audit keandalan

Ditambahkan pemisahan pesan bermasalah, retry/backoff terbatas, batas waktu kerja, penandaan email dalam batch, cache label, dan laporan kesehatan sinkronisasi. Antrean peninjauan diprioritaskan melalui filter dan jumlah per status. Penolakan transaksi yang berjalan bersamaan dengan pencatatan dibuat konsisten; mata uang rupiah wajib terkonfirmasi untuk mode otomatis. Ditambahkan pembatasan ukuran stream, indeks database, dua binding rate limit login, dan header keamanan aset/API.

Validasi: 95 tes lokal lulus. OAuth Gmail riil, deployment Cloudflare/Turso, dan tampilan browser belum diuji. Temuan terbuka pada model sesi dan operasi rekening lama dijelaskan dalam AUDIT_EFEKTIVITAS_2026-10-28.md. Nomor versi aset adalah 2.20.1; metadata package.json lama tetap dipertahankan sesuai pola proyek sebelumnya.

Untuk memperbarui, deploy aplikasi dan ganti Code.gs pada proyek Apps Script lama. Pertahankan token, IMPORT_AFTER, dan label sukses. Tidak perlu membuat ruang keluarga atau integrasi baru.

---

# Pembaruan OurWallet 2.20.0

Dasar: OurWallet_Dropdown_Fix 2.19.1. Fitur dan perbaikan versi dasar tetap disertakan.

Ditambahkan pengaturan integrasi Gmail/BCA per pengguna dan rekening, mode tinjau/otomatis QRIS, impor dengan token terbatas, deduplikasi ID email/referensi, peninjauan/persetujuan/penolakan, pencatatan pemasukan dan transfer melalui peninjauan, serta pengambilan email melalui Apps Script setiap 5 menit. Integrasi dapat dijeda atau token dicabut. Parser otomatis hanya mendukung format pembayaran QRIS pada contoh yang diberikan; parser pemasukan otomatis menunggu contoh email transfer masuk.

Berkas baru: `src/email.js`, `src/email-parser.js`, `integrations/gmail/Code.gs`, `integrations/gmail/appsscript.json`, tiga berkas tes email/Gmail, serta panduan `PANDUAN_GMAIL_BCA.md`. API utama memanggil modul email dengan pemeriksaan autentikasi yang terpisah. Aset frontend ditingkatkan ke 2.20.0. Nomor versi package.json lama dipertahankan; versi UI mengikuti index.html sebagaimana versi sebelumnya.

Tabel baru dibuat secara tambahan dan hanya saat fitur email digunakan. Tidak ada migrasi destruktif. Integrasi belum aktif sebelum deployment dan pemasangan Apps Script oleh pemilik Gmail. File plaintext `api turso.txt` dari arsip sumber tidak disertakan; gunakan secrets deployment yang sudah ada.

Validasi: 76/76 tes Node lulus. Pengujian OAuth/Gmail riil, Cloudflare/Turso produksi, dan pemeriksaan visual browser belum dilakukan.
