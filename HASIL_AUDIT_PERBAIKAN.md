# Hasil audit dan perbaikan OurWallet 2.18.0

Tanggal pemeriksaan: 1 Oktober 2026.

## Hasil

Ditemukan bug yang dapat direproduksi pada source. Perbaikan diuji pada database SQLite lokal dan adapter Turso yang dimock. Seluruh 49 tes lulus, tanpa tes gagal atau dilewati. Pemeriksaan sintaks seluruh source JavaScript lulus.

Ini bukan jaminan bahwa aplikasi bebas dari semua bug. Log Cloudflare, skema database Turso aktif, dan aplikasi online pengguna belum diakses. Penyebab notifikasi pada server aktif belum dapat dipastikan karena kode lengkap belum tersedia.

## Penyebab notifikasi Budget yang direproduksi

1. **Inisialisasi modul saling menghambat.** Sebelumnya Budget memanggil migrasi semua tabel finance, termasuk Goals dan recurring. Tabel recurring lama tanpa kolom `active` menghasilkan `no such column: active`; endpoint Budget ikut gagal dengan HTTP 500. Migrasi sekarang dipisahkan per modul.
2. **Struktur Budget lama.** Tabel lama bernama `budgets` berisi `category` dan `monthly_limit`, sedangkan versi baru membaca `month` dan kolom budget bulanan. Ini menghasilkan `no such column: month`. Format yang dikenali sekarang dipindah menjadi `budgets_legacy_category`; sumber asli dipertahankan dan item diimpor sekali ke budget keluarga pada bulan server saat migrasi. Kategori lama umum dipetakan ke kategori aktif. Karena sumber tersebut tidak memiliki bulan, riwayat per bulan tidak dibuat-buat. Item yang berbenturan dengan pengaturan kategori yang sudah ada tidak ditimpa.
3. **Kode error acak membuat toast berulang.** Server membuat referensi error berbeda untuk setiap kegagalan. Frontend menganggapnya kegagalan baru saat refresh otomatis. Identitas error sekarang dibandingkan tanpa referensi acak, sementara kode asli tetap tersedia dalam detail kendala.

## Perubahan lain

- Refresh otomatis saat interval dan saat jendela mendapat fokus tidak lagi memunculkan toast berulang. Jika fitur benar-benar gagal, panel peringatan tetap terlihat dengan tombol **Coba lagi** dan detail kode terakhir. Panel hilang saat data berhasil dimuat.
- Data fitur yang gagal dibersihkan, sehingga data lama tidak ditampilkan seolah-olah pemuatan terbaru berhasil. Form Budget tidak ditampilkan saat data Budget belum tersedia.
- Memilih bulan Transaksi tetap berhasil meskipun modul Budget gagal. Pengambilan data transaksi inti tetap harus berhasil.
- Respons refresh yang terlambat tidak menimpa bulan yang baru dipilih. Refresh yang berjalan bersamaan juga digabungkan.
- Migrasi kolom inti menangani dua Worker yang memperbarui database lama secara bersamaan tanpa gagal karena kolom duplikat.
- Progres Goals dari kolom lama `saved_amount` dipertahankan pada `current_amount`. Edit nama/metadata Goals tidak lagi mengosongkan progres yang tidak dikirim dalam PATCH.
- Kolom recurring dimigrasikan sebelum indeks dibuat. Jadwal lama yang belum memiliki data penting atau flag aktif dibuat tidak aktif agar tidak menghasilkan tagihan yang tidak valid.
- Pembuatan tanggal tagihan dilakukan satu operasi SQL untuk semua jadwal, bukan satu permintaan Turso per tanggal. Uji 30 jadwal menghasilkan 120 instance dan tetap berada dalam batas 50 operasi database per permintaan.
- Pembayaran recurring memakai ID transaksi tetap per instance dan pemeriksaan saldo/status dalam INSERT. Retry setelah pencatatan transaksi berhasil tetapi pembaruan status gagal tidak lagi mendebit dua kali. Skip tidak diterapkan pada tagihan yang transaksinya sudah tercatat.
- Pilihan bulan Transaksi dan salinan budget dari pembaruan sebelumnya tetap tersedia.
- Aset CSS/JS memakai versi 2.18.0 untuk menghindari cache lama.

Referensi platform yang diperiksa: https://developers.cloudflare.com/workers/platform/limits/ dan https://docs.turso.tech/sdk/http/reference . Cloudflare Free membatasi subrequest eksternal per invocation; semua operasi Turso dalam adapter ini menggunakan fetch eksternal. Jumlah operasi diuji secara lokal, bukan di server produksi.

## Cakupan pengujian

Pengujian mencakup login/penyiapan dan password Workers, anggota keluarga, rekening dan saldo, pemasukan/pengeluaran/transfer, edit transaksi, koreksi saldo dan jejak audit, penghapusan rekening, Budget bulanan/keluarga/pribadi, salinan Budget, Goals, recurring, Shortcut dan pembatasan aksesnya, pembacaan struk, kategori otomatis, adapter Turso, migrasi database lama, cache handler Worker, privasi saldo, ukuran tulisan, serta perilaku form dan navigasi bulan.

Sepuluh tes audit tambahan memeriksa kegagalan schema, preservasi data lama, jadwal dalam jumlah banyak, notifikasi berubah kode, kegagalan modul Budget, respons terlambat, retry pembayaran yang terputus, edit Goals parsial, dan migrasi bersamaan. Empat tes dari pembaruan bulan/Budget sebelumnya juga tetap lulus.

Tes usang yang masih memakai `/budgets`, `saved_amount`, dan endpoint deposit yang sudah tidak digunakan diperbarui ke API aktif `/budget-items` dan `/goals`. Tes layout V2.16 yang mengharapkan class layout yang tidak ada diselaraskan dengan panel peringatan yang benar-benar dipakai. Pemeriksaan layout desktop yang sudah ada tetap dijalankan. Hasil lulus berasal dari seluruh suite setelah penyelarasan ini.

Pemeriksaan visual desktop/ponsel dan Safari belum dilakukan: executable Chromium tidak tersedia. Uji JavaScript antarmuka memakai Node VM; ini tidak memverifikasi hasil render CSS. Database dan konfigurasi server aktif juga belum diuji.

## Memakai pembaruan

1. Ekstrak ZIP dan gunakan source ini pada proyek Cloudflare Worker yang sudah ada.
2. Jalankan `npm ci`, kemudian `npm test`.
3. Deploy melalui alur biasa (`npm run deploy`) menggunakan konfigurasi dan secret yang sudah ada. Tidak memerlukan secret baru.
4. Buka ulang aplikasi. Migrasi modul dijalankan otomatis ketika fitur terkait diakses. Tidak perlu menghapus atau membuat ulang database.
5. Jika peringatan masih ada setelah deployment, buka **Detail kendala**, catat kode lengkap, dan cocokkan dengan log Worker. Pesan berasal dari kegagalan yang masih aktif, bukan toast refresh yang berulang.

Versi ini belum dideploy ke aplikasi online.
