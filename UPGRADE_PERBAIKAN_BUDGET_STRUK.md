# Perbaikan Budget, Goals, dan foto struk

## Yang diperbaiki

- Migrasi database menambah kolom lama yang dibutuhkan oleh Budget dan Goals sebelum membuat indeks Goals. Isi tabel lama tetap dipertahankan.
- Preview foto struk menolak baris TOTAL yang memuat dua nominal berbeda, alih-alih memilih nominal pertama secara diam-diam.
- Bila tanggal tidak terbaca dari OCR, preview menandainya sebagai perkiraan dan meminta Anda memeriksa tanggal sebelum menyimpan.

## Pemasangan

1. Buat backup database Turso produksi.
2. Dari folder proyek, jalankan `npm install`, `npm test`, kemudian `npm run deploy` dengan akun Cloudflare dan secret yang sudah dipakai aplikasi Anda.
3. Buka ulang aplikasi, periksa halaman Budget dan Goals. Coba preview struk dengan tanggal yang jelas dan struk tanpa tanggal.

Paket ZIP ini belum diterapkan ke Worker atau database produksi Anda. Jika pesan `Permintaan gagal diproses. Kode: ...` masih muncul setelah deploy, catat kode tersebut dan ambil baris `API error [kode]` dari log Worker (`npx wrangler tail`). Log itu menunjukkan penyebab tepat di lingkungan produksi tanpa perlu membagikan kata sandi atau token.

## Akurasi foto struk

Foto dibaca oleh fitur OCR di iPhone Shortcut; aplikasi menerima teksnya saja. Pastikan bagian merchant, tanggal, dan TOTAL tampak tajam serta utuh, lalu periksa preview sebelum menyetujui. Bila nominal tidak terbaca atau tampak keliru, gunakan input Keyboard. Pemrosesan AI gambar di server memerlukan pengiriman foto, penyedia model, biaya, dan pengaturan privasi tersendiri; paket ini belum menambahkannya.
