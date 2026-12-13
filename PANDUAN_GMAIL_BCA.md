## Pembaruan 2.20.17 — Subjek email tarik tunai BCA

Notifikasi tarik tunai menggunakan subjek **Tarik Tunai Berhasil**, berbeda dari **Internet Transaction Journal**. Pencarian Gmail dan endpoint impor sekarang menerima kedua subjek dari bca@bca.co.id. Tarik tunai dicatat sebagai pengeluaran kategori Tarik Tunai.

Pemasangan: ganti src/email.js dan src/email-parser.js pada proyek deployment lama, lalu deploy ulang. Di proyek Apps Script lama, ganti seluruh Code.gs dengan integrations/gmail/Code.gs dari paket ini, simpan, dan jalankan syncBcaEmails. Token, properti, dan trigger lama tetap digunakan. Pesan yang belum berlabel akan diproses jika tercakup IMPORT_AFTER. Periksa Transaksi → Impor Email → Semua status. Jangan menjalankan installBcaSync untuk pembaruan ini.

## Pembaruan 2.20.16 — Tarik tunai myBCA sebagai pengeluaran

Email `Cardless - Tarik Tunai` dikenali sebagai pengeluaran berkategori **Tarik Tunai**. Nominal mengurangi saldo rekening BCA tanpa rekening tujuan. Mode otomatis tetap memeriksa autentikasi, pemetaan rekening, status berhasil, tanggal, referensi, kecukupan saldo, dan duplikasi.

Deploy ulang aplikasi. `Code.gs` tidak perlu diganti untuk perbaikan parser ini. Untuk email yang sudah masuk antrean, pilih jenis Pengeluaran dan kategori Tarik Tunai lalu setujui. Untuk membaca ulang pesan lama, lepas label **OurWallet-Processed** hanya dari pesan terkait dan jalankan `syncBcaEmails`; pesan harus tercakup `IMPORT_AFTER`. Pembaruan detail impor lama tetap memerlukan peninjauan. Email baru yang valid langsung tercatat jika integrasi memakai mode otomatis.

# OurWallet 2.20.15 — Gmail dan notifikasi bank

Versi 2.20.15 mendukung notifikasi myBCA dan format email Livin’ yang didokumentasikan di [REFERENSI_EMAIL_BANK.md](REFERENSI_EMAIL_BANK.md). Pilih **Otomasi Gmail · Bank** di Pengaturan.

| Notifikasi | Pencatatan dalam mode otomatis |
| --- | --- |
| QRIS, top-up GoPay/ShopeePay/OVO via BCA Virtual Account, konversi IDR ke MYR | Pengeluaran sebesar debit IDR yang terbaca. |
| Transfer myBCA IDR ke IDR | Pengeluaran, termasuk saat nominal ditulis sebagai `Nominal Tujuan`. |
| Transfer keluar BCA dengan nominal dan biaya eksplisit, termasuk format BI-FAST yang didukung | Pengeluaran sebesar nominal ditambah biaya. |
| Livin’ pembayaran dengan nominal, biaya, dan total | Catat total jika rincian cocok, termasuk contoh pembayaran Pajak/PNBP/Cukai dan Transferpay. |
| Livin’ QRIS domestik | Catat nominal transaksi apabila ciri QRIS dan referensi bank dikenali. Nama merchant menjadi judul dan lokasi ditampilkan jika ada. |
| Transfer Livin’ | Transfer sesama Mandiri dapat memakai Jumlah Transfer tanpa kolom biaya. Transfer ke bank lain perlu bank tujuan dan biaya yang jelas. |
| Top-up Livin’ | Top-up OVO dan dompet yang dikenali memakai Total Transaksi. Top-up kartu e-money dalam format khusus dapat memakai Nominal Top-up. |

Untuk Livin’, isi nomor tersamar dari blok **Rekening Sumber** atau **Sumber Dana**. Digit dalam blok **Penyedia Jasa** adalah identitas tujuan top-up. Pastikan `OURWALLET_BANK=mandiri`. Setelah deploy dan mengganti `Code.gs`, jalankan `syncBcaEmails` dan periksa **Transaksi → Impor Email** dengan filter **Semua status**. Untuk satu pesan lama yang sudah berlabel, lepas **OurWallet-Processed** hanya dari pesan itu. Pesan lama juga harus berada dalam cakupan `IMPORT_AFTER`. Memundurkan batas tersebut membuka semua email yang sesuai setelah batas baru, jadi gunakan mode tinjau saat sengaja menguji rentang historis.

Varian baru dengan subjek pengeluaran Mandiri yang masih masuk filter dapat dikirim ke **Perlu ditinjau** dengan kolom yang berhasil dibaca. Varian dengan subjek di luar filter memerlukan contoh subjek Gmail dan domain pengirim. Judul di badan email kadang berbeda dari subjek Gmail.

Pencatatan otomatis memerlukan pengirim terautentikasi, rekening sumber yang cocok, status berhasil, tanggal, nominal dan referensi yang dapat dibaca, saldo cukup serta pemeriksaan duplikasi. Jika rekening tujuan milik Anda dan juga tercatat di OurWallet, edit jenis transaksi ke Transfer dan gunakan nominal pokok. Catat biaya bank terpisah jika ada. Mode tinjau tetap tersedia untuk integrasi yang sering memindahkan dana sendiri.

Email lama yang sudah masuk Riwayat email tetap perlu diselesaikan sesuai statusnya. Jika email transfer sesama BCA masih belum bernominal dan belum disetujui, hapus label **OurWallet-Processed** pada **pesan itu saja**, jalankan `syncBcaEmails`, lalu muat ulang Riwayat. Pemrosesan ulang melengkapi nominal pada impor lama untuk diperiksa sekali. Email harus masih dalam cakupan `IMPORT_AFTER`. Transaksi baru yang cocok dapat langsung tercatat.

## Perbarui transaksi yang sudah tercatat

1. Buka **Transaksi → Impor Email** dan pilih filter **Tercatat**.
2. Jika detail yang dibutuhkan belum muncul, cari pesan asli di Gmail, lepas label **OurWallet-Processed** pada pesan itu saja, lalu jalankan **syncBcaEmails** di Apps Script. Pesan harus masih tercakup oleh `IMPORT_AFTER`.
3. Klik **Muat ulang**. Buka entri dan klik **Perbarui dari email**. Bandingkan judul, kategori, dan catatan sebelum menyetujui. Kategori yang sudah spesifik dipertahankan. Nominal, tanggal, jenis, rekening, dan saldo tetap mengikuti transaksi semula.

## Keterangan dan kategori

- Contoh transfer dengan Berita `arisan` menghasilkan judul **Arisan — Nama Penerima**, kategori **Donasi & Sosial**, serta catatan berisi bank tujuan, berita, layanan, tujuan, nominal pokok dan biaya jika tersedia. Gunakan **Sembunyikan penerima di judul** di pengaturan integrasi agar judul otomatis memakai **Arisan**. Nama masih bisa tampil di catatan keluarga atau di judul kustom dari aturan yang sudah dibuat.
- Berita atau Catatan beberapa baris dapat menjadi petunjuk kategori. `bayar kos` masuk **Sewa & Hunian**, `gaji ART` masuk **Upah & Jasa**, dan `bayar listrik` masuk **Tagihan Rumah**. Untuk QRIS, nama merchant dan lokasi bisa ditampilkan. Untuk Virtual Account, produk, nominal, biaya, dan total bisa ditampilkan jika ada. Nama marketplace saja belum cukup untuk menyimpulkan barang yang dibeli.
- Parser menerima beberapa variasi label, status `Success`, tanggal Indonesia dan ISO, jam tanpa detik serta WIB, WITA, dan WIT. Jika tanggal transaksi belum terbaca, tanggal diterima Gmail dalam WIB hanya ditampilkan sebagai petunjuk saat meninjau. Pemasukan yang terdeteksi dari jenis transaksi myBCA tetap perlu disetujui manual.
- Laporan sinkronisasi integrasi menampilkan nama dan jumlah kemunculan label yang belum dikenali pada batch berhasil terakhir yang memproses email, bila format label dapat dikenali. Nilai di samping label tidak dicantumkan.

## Simpan kategori dan keterangan untuk transaksi berikutnya

1. Untuk **Perlu ditinjau**, pilih **Pengeluaran**, sesuaikan judul dan kategori, lalu klik **Simpan aturan dan catat**. Untuk email yang sudah **Tercatat**, klik **Simpan aturan dari pengeluaran ini** setelah judul dan kategorinya sesuai.
2. Khusus transfer, isi **Batas otomatis penerima (rupiah)**. Batas dibandingkan dengan debit termasuk biaya bank bila tersedia. Aturan berlaku pada rekening sumber terintegrasi, bank tujuan, nama, dan rekening tujuan yang sama. Nomor rekening tujuan lengkap dipakai untuk menghasilkan kunci aturan dan tidak disimpan.
3. Aktifkan mode **Otomatis**. Transfer yang cocok dengan aturan memakai judul dan kategori tersimpan. Debit di atas batas masuk tinjauan. QRIS dan Virtual Account mencocokkan merchant atau produk.
4. Di **Pengaturan → Aturan Otomasi**, lihat atau hapus aturan. Untuk mengganti aturan, hapus yang lama lalu simpan ulang dari transaksi yang sesuai.

Untuk produk baru seperti top-up DANA via Virtual Account, simpan aturan dari email pertama yang bisa diverifikasi jika produk, total, rekening sumber, dan rincian wajib lain terbaca. Aturan berlaku untuk produk dengan nama yang sama pada integrasi tersebut.

## Kumpulkan struktur email bank lain

1. Di proyek Apps Script akun Gmail penerima, buka **Project Settings → Script Properties**. Tambahkan `OURWALLET_SAMPLE_SENDER` berisi alamat pengirim notifikasi yang persis.
2. Pilih dan jalankan **collectTemplateSamples**. Buka **Execution log**, lalu salin laporan JSON. Fungsi membaca sampai lima contoh yang sesuai dan mencetak pola subjek, label umum, serta bentuk data. Fungsi ini hanya membaca Gmail.
3. Untuk label yang muncul sebagai `<label lain>`, periksa email secara lokal. Jika labelnya aman dibagikan, tambahkan label tersebut dalam `OURWALLET_SAMPLE_EXTRA_LABELS` dipisahkan koma dan jalankan ulang.
4. Kirim laporan strukturnya agar format dapat ditambahkan dan diuji. Cakupan otomatis mengikuti format myBCA dan Livin’ pada tabel.

## 1. Deploy aplikasi

1. Ekstrak paket dan jalankan `npm install` pada folder proyek.
2. Pertahankan konfigurasi Cloudflare/Turso dan secrets dari deployment Anda: `SESSION_SECRET`, `SETUP_SECRET`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`. Tidak ada secret baru yang perlu dimasukkan ke kode frontend.
3. Jalankan `npm test`, lalu `npm run deploy` melalui lingkungan deployment Anda.
4. Buka aplikasi dan muat ulang halaman. Versi aset adalah 2.20.15. Tabel integrasi email dibuat secara tambahan saat fitur pertama diakses; tabel transaksi lama tetap digunakan.

Konfigurasi rate limit login disertakan pada wrangler.jsonc: 10 percobaan per pasangan akun/IP per menit dan 60 per IP per menit. Pembatasan Cloudflare bersifat perkiraan per lokasi, bukan global.

File `api turso.txt` dari arsip asal tidak dimasukkan dalam paket hasil. Gunakan secrets yang sudah tersimpan di deployment Anda.

## 2. Buat integrasi di OurWallet

1. Masuk dan buka **Pengaturan → Otomasi Gmail · Bank**.
2. Pilih **Bank pengirim** dan rekening sumber yang sesuai di OurWallet.
3. Isi nomor tersamar dari kolom **Sumber Dana**, **Dari Rekening**, atau **Source of Fund**, misalnya `1234****56` atau `1234xxxx56` untuk BCA, dan `****1234` untuk Livin’.
4. Pilih **Tinjau semua dahulu** untuk pengujian pertama.
5. Tekan **Buat integrasi Gmail**, lalu salin token yang hanya ditampilkan sekali.

Token ini hanya diizinkan mengirim notifikasi ke endpoint impor. Token tidak dapat membaca saldo, melihat riwayat, atau menyetujui impor. Setiap integrasi terikat pada pengguna dan rekening yang dipilih. Pemilik integrasi meninjau emailnya sendiri; transaksi yang telah dicatat mengikuti visibilitas keluarga OurWallet yang sudah ada.

Jika rekening Anda dan pasangan menerima notifikasi di Gmail yang berbeda, buat satu integrasi per rekening dengan nomor tersamar dan token masing-masing. Pasang proyek Apps Script pada masing-masing akun Gmail penerima. Buat integrasi dari akun OurWallet milik orang yang akan meninjau email tersebut.

## 3. Pasang Apps Script di Gmail

1. Masuk dengan akun Google tempat email bank diterima, kemudian buka https://script.google.com/create.
2. Beri nama proyek **OurWallet BCA Gmail**.
3. Ganti isi `Code.gs` dengan file `integrations/gmail/Code.gs` dari paket ini.
4. Di **Project Settings**, aktifkan penampilan berkas manifest `appsscript.json`. Ganti isinya dengan `integrations/gmail/appsscript.json` dari paket ini, lalu simpan.
5. Di **Editor → Services → +**, pilih **Gmail API** lalu **Add**. Bila memakai Google Cloud project kustom, aktifkan Gmail API juga di Cloud project tersebut.
6. Di **Project Settings → Script Properties**, tambahkan:

| Property | Nilai |
| --- | --- |
| `OURWALLET_URL` | Alamat HTTPS aplikasi Anda, tanpa `/api` dan tanpa parameter URL |
| `OURWALLET_TOKEN` | Token dari integrasi bank yang dipilih, diawali `owe_` |
| `OURWALLET_BANK` | Biarkan kosong untuk BCA. Untuk proyek Livin’, isi `mandiri`. |

Untuk Livin’, buat proyek Apps Script terpisah dan gunakan `Code.gs` dari paket ini. Untuk integrasi yang sudah aktif, ganti `Code.gs` di proyek yang sama. Simpan dan jalankan `syncBcaEmails` sekali. Pemicu, properti, manifest, dan token yang sudah dipasang dapat digunakan kembali.

7. Jalankan fungsi **installBcaSync**, lalu tinjau dan setujui izin pada akun Gmail Anda. Script memerlukan izin Gmail untuk membaca pesan dan menambahkan label, akses ke URL aplikasi, serta pembuatan pemicu terjadwal. Izin Gmail ini berlaku pada mailbox; kode membatasi pencarian ke notifikasi bank yang dipilih dan tidak berisi operasi mengirim atau menghapus email.
8. Fungsi pemasangan membuat jadwal setiap 5 menit. Ini polling berkala, sehingga pencatatan tidak selalu langsung saat email tiba. Jadwal juga bergantung pada ketersediaan dan kuota Apps Script akun Anda.
9. Jalankan **syncBcaEmails** sekali untuk memeriksa koneksi. Lihat **Executions** bila terjadi error. Script ini tidak perlu dipublikasikan sebagai Web App.

Secara default, hanya email yang diterima setelah pemasangan yang dicari. Script menambahkan property `IMPORT_AFTER` berupa epoch detik saat pemasangan. Email lama tidak langsung diimpor sehingga saldo yang sudah Anda catat tidak berubah tanpa peninjauan.

## 4. Uji dan aktifkan otomatis

1. Tunggu notifikasi bank berikutnya atau lakukan pengujian dengan satu email historis seperti di bawah.
2. Jalankan **syncBcaEmails** atau tunggu jadwal berikutnya.
3. Buka **Transaksi → Impor Email → Muat ulang**. Filter awal adalah Perlu ditinjau. Gunakan filter Tercatat atau Semua status untuk melihat email yang sudah selesai.
4. Buka detail email dan periksa rekening, nominal, tanggal, dan jenis. Sesuaikan bidang yang belum lengkap, lalu **Setujui dan catat**, atau **Tolak** bila transaksi sudah dicatat.
5. Periksa catatan di halaman Transaksi dan saldo rekening.
6. Setelah format email riil terbaca dengan benar, tekan **Ubah ke otomatis** pada integrasi. Format yang tercantum pada tabel dukungan dapat tercatat otomatis jika lolos pemeriksaan.

Untuk menguji email lama, tetap gunakan mode tinjau. Ubah `IMPORT_AFTER` di Script Properties menjadi epoch detik sebelum tanggal email yang ingin diuji, lalu jalankan sinkronisasi. Semua email bank yang cocok setelah batas tersebut dapat ikut ditemukan, maksimal 40 pesan per eksekusi. Jangan menggunakan email yang sudah tercatat untuk menguji mode otomatis. Pesan yang berhasil diterima server diberi label **OurWallet-Processed**; biarkan label tersebut agar tidak diproses berulang. Label diterapkan per pesan, sehingga balasan/pesan baru dalam thread yang sama tetap dapat diproses.

Laporan sinkronisasi ditampilkan pada setiap integrasi. Saat tidak ada email baru, laporan dikirim maksimal setiap 15 menit; Gmail tetap diperiksa setiap 5 menit. Saat ada transaksi atau kendala, laporan dikirim pada eksekusi tersebut jika koneksi OurWallet memungkinkan. Peringatan muncul jika laporan lebih dari 20 menit.

Email kosong/terlalu panjang atau format permintaan yang tidak valid dipisahkan ke label **OurWallet-Error** agar tidak menghalangi pesan lain. Periksa pesan tersebut di Gmail. Setelah kendala diperbaiki, hapus label error pada pesan yang dipilih untuk mencoba ulang. Gangguan sementara dicoba ulang secara terbatas, tanpa memberi label sukses.

Setelah pembaruan, cek hasil pada satu notifikasi baru dan di laporan sinkronisasi. Token, `IMPORT_AFTER`, dan label Gmail yang sudah ada dapat digunakan kembali.

Tidak ada tombol sinkronisasi Gmail di OurWallet: tombol Muat ulang hanya membaca data yang sudah diterima server. Pengambilan Gmail dijalankan Apps Script.

## Keamanan dan duplikasi

- Backend tidak menyimpan badan email lengkap, PAN, ID terminal, kata sandi Gmail, atau token OAuth Gmail. Backend menyimpan detail transaksi yang diperlukan serta referensi bank untuk deduplikasi. Token OurWallet disimpan sebagai hash di database.
- Script memeriksa pengirim dan subjek yang sesuai, lalu hasil autentikasi DMARC dari penerima Google. Bila hasil autentikasi tidak tersedia/lolos, transaksi masuk peninjauan. Backend mempercayai hasil pemeriksaan dari script yang memegang token; lindungi token tersebut dan jangan bagikan proyek script.
- Status berhasil saja tidak cukup untuk pencatatan otomatis; rekening, tanggal, nominal, referensi dan format harus sesuai.
- Referensi bank dicek dalam ruang keluarga. ID pesan dicek per integrasi. ID transaksi yang stabil mencegah transaksi tambahan saat pengiriman diulang atau pembaruan status sempat gagal.
- Transaksi manual atau Shortcut tanpa referensi bank tidak dapat dicocokkan secara pasti. Kesamaan rekening/tanggal/jenis/nominal menahan impor di peninjauan, tetapi pencatatan manual setelah impor tetap perlu diperiksa pengguna.
- Transaksi historis yang nominalnya melebihi saldo OurWallet tidak dipaksakan: impor tetap di peninjauan sampai saldo dan periode pencatatan diperiksa.

## Jeda, cabut, dan kendala

- **Jeda** di OurWallet menolak pengiriman sementara; script akan gagal pada pengiriman tanpa memberi label sukses, sehingga bisa dicoba kembali setelah diaktifkan.
- **Cabut token** menghentikan akses token tersebut secara permanen. Buat integrasi baru bila perlu. Jalankan **uninstallBcaSync** di Apps Script untuk menghapus jadwal milik script ini.
- **HTTP 401**: token salah, dicabut, atau integrasi dijeda.
- **Gmail API 403**: periksa aktivasi Gmail API, akun, izin, dan kuota; jalankan fungsi secara manual untuk memperbarui izin bila diperlukan.
- **Tidak ada email**: batas `IMPORT_AFTER`, pengirim, subjek, atau label sudah diproses dapat menyebabkan hasil kosong. Spam dan Trash tidak dicari.
- **Banyak email**: maksimum 40 pesan per eksekusi; sisanya diproses pada jadwal berikutnya.
- **Email tidak terbaca**: format selain contoh tidak dipaksakan. Kirim contoh yang telah disamarkan untuk menambah dukungan parser.

## Validasi paket

`npm test` menguji parser, API dengan SQLite lokal, antarmuka, dan Gmail dengan simulasi. Deploy Cloudflare/Turso dan sinkronisasi akun Gmail asli belum diuji untuk versi ini. Alamat pengirim Livin’ pada contoh publik disamarkan. Skrip menerima keluarga subjek pengeluaran yang didukung dari domain tepat bankmandiri.co.id, dengan DMARC yang cocok untuk pencatatan otomatis. Contoh Livin’ diuji dari struktur publik dan rekonstruksi tangkapan layar. Subjek dan pengirim pada tangkapan layar perlu dikonfirmasi di Gmail asli bila pencarian belum menemukan email.

## Referensi teknis

- Gmail API messages.list: https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list
- Gmail API messages.get: https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get
- Aktivasi Gmail API pada Apps Script: https://developers.google.com/workspace/gmail/api/quickstart/apps-script
- Izin Apps Script: https://developers.google.com/apps-script/concepts/scopes
- Pemicu terjadwal: https://developers.google.com/apps-script/guides/triggers/installable
