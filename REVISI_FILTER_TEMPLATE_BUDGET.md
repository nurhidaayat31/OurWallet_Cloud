# Revisi OurWallet 2.19.0

## Perubahan sesuai permintaan

- Transaksi: bulan kembali ke baris yang sama dengan Semua jenis, Semua rekening, dan Semua kategori. Kartu bulan terpisah dan panah navigasi dihapus dari tampilan.
- Filter tetap menggunakan kontrol native. Semua filter mempunyai handler aktif dan hasil transaksi diuji berubah sesuai pilihannya. Refresh latar belakang ditunda saat input/dropdown aktif; refresh yang sudah berjalan tidak mengganti DOM ketika kontrol sedang digunakan. Toolbar tidak lagi sticky agar tidak tertutup header; filter bisa membungkus ke baris berikutnya sehingga tidak perlu menggulir horizontal untuk mengakses pilihan.
- Budget: tampilan awal dikembalikan, termasuk input Periode biasa. Kartu Pakai budget bulan lain dihapus.
- Tombol Gunakan template membuka pilihan Template default atau Template editan bulan sebelumnya. Pilihan kedua menampilkan bulan sumber, dengan bulan sebelumnya sebagai nilai awal. Hanya bulan sebelum bulan tujuan yang dapat dipilih. Semua pengaturan scope tersebut disalin, sementara pemakaian dihitung dari transaksi bulan tujuan.
- Jika salah template, pilih Hapus budget bulan ini pada kartu scope yang sedang dipilih. Dialog menyebut nama scope dan periode yang akan dihapus. Transaksi, pemasukan keluarga, budget scope lain, dan bulan lain tetap tersimpan. Setelah hapus, tombol Gunakan template kembali muncul.
- Salinan template bulan lain tetap memerlukan scope tujuan yang kosong. Gunakan tombol hapus terlebih dahulu jika ingin mengganti template yang salah.
- Perbaikan database dan notifikasi dari versi audit sebelumnya tetap dipertahankan.

## Validasi

Seluruh 56 tes lulus, termasuk handler filter, pengiriman pilihan template, penghapusan per bulan/scope, penjagaan transaksi saat budget dihapus, dan penggunaan template kembali setelah penghapusan. Pemeriksaan sintaks public/app.js dan src/api.js lulus.

Tiga screenshot pengguna sudah diperiksa untuk mengembalikan susunan tampilan. Pemeriksaan native dropdown di Safari iPhone belum dilakukan. Penyebab spesifik pada perangkat pengguna belum bisa dipastikan; jalur refresh yang dapat memutus interaksi sudah direproduksi dalam uji JavaScript dan diperbaiki. Uji antarmuka menggunakan Node VM, bukan browser yang dirender.

## Deploy ulang

Dari folder proyek yang berisi package.json:

```bash
npm ci
npm test
npm run deploy
```

Gunakan akun Cloudflare dan nama Worker yang sama. Secret dan database lama tetap digunakan. Setelah deploy, muat ulang aplikasi agar CSS/JS versi 2.19.0 terbaca. Paket belum dideploy ke aplikasi online.
