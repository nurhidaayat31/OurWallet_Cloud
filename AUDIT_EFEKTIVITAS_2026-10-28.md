# Audit efektivitas OurWallet — 28 Oktober 2026

Versi diperiksa: Gmail BCA 2.20.0, berdasarkan Dropdown Fix 2.19.1. Hasil perbaikan: 2.20.1. Audit mencakup pemeriksaan kode, pengujian regresi lokal, dan dokumentasi primer BCA, Google, Cloudflare, Turso, SQLite, serta OWASP. Ini bukan sertifikasi keamanan atau audit deployment produksi.

## Kesimpulan

OurWallet layak digunakan sebagai bantuan pencatatan pengeluaran QRIS dengan mode tinjau pada tahap awal. Sistem belum dapat menjamin kelengkapan seluruh mutasi rekening. Data hanya tersedia ketika bank mengirim notifikasi, Gmail menerima pesan yang cocok, script berjalan, dan parser mendukung format tersebut. Nominal pemasukan, biaya administrasi, transaksi kartu, transaksi tanpa email, dan transfer antarrekening dengan dua notifikasi masih memerlukan validasi sesuai format masing-masing.

Belum ada dasar untuk memberi persentase akurasi, skor keamanan, atau jaminan waktu pencatatan. Satu contoh tangkapan layar dan tes sintetis tidak cukup untuk menghitung ketepatan parser terhadap populasi email riil.

## Temuan dan tindakan

| Prioritas | Temuan versi 2.20.0 | Bukti/implikasi | Tindakan 2.20.1 |
| --- | --- | --- | --- |
| Tinggi | Penolakan impor dan penyimpanan transaksi dapat bersinggungan | Interleaving setelah pemeriksaan penolakan, disertai kegagalan update status pencatatan, dapat menghasilkan transaksi yang tersimpan tetapi impor berstatus ditolak. Berhasil direproduksi dengan tes sebelum perbaikan. | Penolakan memeriksa ketiadaan transaksi di dalam SQL UPDATE yang sama. Jika transaksi telah disimpan atau status berubah, server mengembalikan konflik. ID transaksi tetap stabil untuk pemulihan. |
| Tinggi | Satu email terlalu panjang atau rusak menghentikan seluruh batch | Throw di dalam loop menghentikan pemrosesan pesan berikutnya; pesan bermasalah terus ditemukan. | Kesalahan dipisahkan per pesan. Pesan kosong/terlalu panjang atau permintaan permanen tidak valid dipisahkan ke label OurWallet-Error; pesan lain dilanjutkan. Error sementara tidak diberi label sukses. |
| Tinggi | Tidak ada pembatasan percobaan login di Worker | Endpoint login menjalankan pemeriksaan kredensial setiap permintaan. | Ditambahkan dua binding rate limit: 10 percobaan per pasangan akun/IP per menit dan 60 per IP per menit. Kunci di-hash. Ini pembatasan perkiraan per lokasi Cloudflare, bukan batas global yang ketat. |
| Tinggi | Mata uang tidak eksplisit masih dapat lolos otomatis | Nominal tanpa prefiks bisa dibaca sebagai angka meskipun rupiah belum terkonfirmasi. | Pencatatan otomatis mensyaratkan IDR/Rp; nominal tanpa identifikasi rupiah tetap dapat ditinjau. |
| Sedang | Ukuran JSON hanya diperiksa melalui Content-Length atau sesudah seluruh badan dibaca | Header bisa tidak ada; Unicode memiliki ukuran byte berbeda dari panjang karakter. | Pembacaan stream dibatasi berdasarkan byte yang benar-benar diterima: 16.000 byte untuk API umum dan 40.000 byte untuk API email. |
| Sedang | Gangguan HTTP sementara langsung menggagalkan eksekusi | Tidak ada retry/backoff eksplisit pada 429/5xx. | Retry maksimal tiga percobaan dengan jeda meningkat dan jitter; error izin tidak diulang secara membabi buta. Jeda kuota panjang ditunda ke jadwal berikutnya. |
| Sedang | Tidak ada indikator sinkronisasi | Pengguna sulit membedakan tidak ada transaksi, script berhenti, atau API gagal. | Tampil laporan terakhir, keberhasilan terakhir, kendala, jumlah pesan dalam batch, dan taksiran antrean. Peringatan jika laporan lebih dari 20 menit. |
| Sedang | Daftar riwayat terbaru bisa menyembunyikan antrean peninjauan lama | Daftar gabungan 50 pesan pertama dapat dipenuhi pesan yang sudah selesai. | Filter status, jumlah per status, dan tampilan awal Perlu ditinjau. Pagination tetap mempertahankan pesan dengan timestamp yang sama. |
| Sedang | Pencarian transaksi serupa dan riwayat belum mempunyai indeks yang sesuai seluruh pola akses | Query melibatkan rekening, tanggal, jenis, nominal, serta urutan pagination. | Ditambahkan indeks gabungan; EXPLAIN QUERY PLAN lokal memastikan query pencocokan memakai indeks yang dituju. |
| Sedang | Header keamanan tidak ditetapkan pada aset maupun API | Pertahanan browser belum mencakup CSP/frame policy secara eksplisit. | Ditambahkan CSP, nosniff, frame denial, referrer policy, dan permissions policy. Aset memakai _headers, respons Worker memakai wrapper tersendiri. |
| Rendah | Banyak permintaan label Gmail | Setiap pesan diberi label dengan panggilan terpisah dan daftar label dibaca ulang setiap putaran. | Cache ID label dan batchModify untuk sekumpulan pesan yang telah diterima. Cache dihapus jika penandaan gagal sehingga dapat dipulihkan. |
| Rendah | Lampiran teks dapat ikut dianggap badan notifikasi | MIME text/plain/text/html dapat berupa lampiran, bukan isi pesan bank. | Bagian MIME dengan filename diabaikan; elemen script/style pada fallback HTML dibuang. |

## Mengapa pendekatan ini dipilih

Google merekomendasikan exponential backoff untuk kegagalan kuota dan server [R2, R3]. Apps Script memiliki batas durasi eksekusi dan kuota harian [R1]. Script karena itu berhenti memulai pesan baru mendekati anggaran waktu empat menit, menyisakan waktu untuk penandaan dan laporan. Ini anggaran lunak: satu permintaan jaringan yang lambat tetap dapat melampauinya.

Gmail menyediakan batchModify untuk menambahkan label ke banyak ID pesan dalam satu permintaan [R4]. Respons sukses yang kosong juga ditangani. Label sukses diberikan sesudah respons server menyatakan pesan diterima; jika label gagal, pengiriman ulang tetap dilindungi ID pesan, referensi bank, dan ID transaksi stabil.

Cloudflare menyatakan aturan _headers untuk aset tidak berlaku otomatis pada respons yang dibuat Worker [R7]. Karena itu kebijakan keamanan ditetapkan pada kedua jalur, termasuk respons penolakan login dan koneksi database belum tersedia.

CSP membatasi script ke origin aplikasi. Style inline tetap diizinkan karena tampilan aplikasi sekarang memakai atribut style dinamis; font Google yang sudah digunakan tetap diizinkan. Ini pertahanan tambahan, bukan pengganti escaping output atau pengujian XSS [R10].

## Efisiensi: apa yang dapat dihitung

Angka berikut merupakan model jumlah panggilan dari kode dengan cache label sudah terisi, tidak ada retry, tidak ada email error, dan batch selesai dalam anggaran waktu. Ini bukan benchmark latensi atau tagihan produksi.

| Skenario | Versi 2.20.0 | Versi 2.20.1 | Implikasi |
| --- | --- | --- | --- |
| Batch 40 email sukses | 122 panggilan jaringan: 2 persiapan + 3 per pesan | 83: 1 pencarian + 40 pengambilan + 40 pengiriman + 1 batch label + 1 laporan | Sekitar 32% lebih sedikit panggilan dalam model ini |
| Sehari tanpa email, jadwal 5 menit | 576 panggilan Gmail | Sekitar 288 panggilan Gmail + 96 laporan OurWallet | Sekitar 384 total, di luar pengisian cache awal; laporan idle maksimal setiap 15 menit |
| Penandaan 40 pesan | 40 permintaan label | 1 permintaan batch label | Lebih sedikit perjalanan jaringan |
| Pencocokan duplikat manual | Indeks belum spesifik pada seluruh filter | Indeks gabungan rekening/tanggal/jenis/nominal | Rencana query lokal memakai indeks; pengurangan waktu produksi belum diukur |

Laporan kesehatan menambah penyimpanan kecil ke database. Saat idle normal, sampai sekitar 96 laporan per hari per integrasi berarti sekitar 192 eksekusi SQL untuk autentikasi token dan UPSERT status, di luar migrasi pada cold start dan aktivitas aplikasi. Penghematan panggilan Gmail tidak berarti biaya database pasti turun. Frekuensi laporan dipilih agar status berhenti berjalan dapat terdeteksi tanpa menulis setiap lima menit.

Polling lima menit dipertahankan untuk aplikasi keluarga dengan pemasangan sederhana. Pub/Sub dan Gmail watch dapat mengurangi polling dan latensi, tetapi memerlukan konfigurasi tambahan, pembaruan watch, penanganan notifikasi ganda, serta fallback jika notifikasi tertunda/hilang [R5, R6]. Tidak dipaksakan dalam rilis ini.

## Batas kelengkapan email BCA

Dokumentasi BCA menjelaskan pengaturan notifikasi email di myBCA per kategori transaksi, termasuk QRIS dan transfer [R11]. Pastikan kategori yang diperlukan aktif pada myBCA: Pengaturan → Notifikasi → Email.

Dokumentasi tersebut tidak membuktikan bahwa setiap dana masuk ke rekening Anda akan selalu mempunyai format email yang sama dengan QRIS pada tangkapan layar. Rilis ini tidak menebak pemasukan dari nominal, nama pengirim, atau kata transfer semata. Parser otomatis pemasukan tetap menunggu contoh email dana masuk riil yang telah disamarkan.

Filter bridge saat ini hanya menangani pengirim bca@bca.co.id dan subjek Internet Transaction Journal. Alamat/subjek lain, termasuk format masa depan, tidak tercakup. Ini harus diperluas berdasarkan contoh yang diverifikasi, bukan daftar alamat dugaan.

## Temuan yang masih terbuka

| Prioritas lanjutan | Kondisi | Langkah berikutnya |
| --- | --- | --- |
| Tinggi | Koreksi saldo dan hapus rekening permanen pada API lama terdiri dari beberapa SQL terpisah. Perubahan utama dapat tersimpan sementara catatan audit/pembersihan berikutnya gagal. Ini terlihat dari kode; simulasi kegagalan produksi belum dilakukan. | Bangun dukungan transaksi database yang benar, lalu uji rollback dan retry. Adapter Turso sekarang menutup stream setiap exec; menambahkan BEGIN/COMMIT sebagai dua exec biasa tidak cukup. Turso mendokumentasikan baton/koneksi untuk operasi yang perlu berbagi transaksi [R8]. |
| Tinggi | Logout menghapus cookie di browser, sedangkan token sesi bertanda tangan yang telah disalin tetap dapat diverifikasi sampai masa berlaku habis. | Tambahkan revokasi sesi per perangkat, pengelolaan sesi, dan alur ganti/reset kata sandi. Perubahan model sesi belum diterapkan pada rilis ini. |
| Sedang | Dedup manual/Shortcut menggunakan kesamaan rekening/tanggal/jenis/nominal; belum ada referensi bank di semua jalur. | Pertahankan peninjauan untuk kecocokan ambigu. Tambahkan hubungan eksplisit dengan catatan manual/Shortcut dan rekonsiliasi mutasi; dua pembelian dengan harga sama bisa berbeda transaksi. |
| Sedang | Bridge memakai satu token yang menunjuk satu rekening. Lebih dari satu rekening BCA dalam satu Gmail belum diarahkan otomatis. | Tambahkan pemetaan multi-rekening berdasarkan nomor tersamar yang telah diverifikasi. Sementara gunakan peninjauan untuk sumber yang tidak cocok. |
| Sedang | Penghapusan transaksi email dari halaman Transaksi tidak membatalkan status impor posted; pengiriman ulang tidak otomatis mengembalikannya. | Tentukan kebijakan hapus/pulihkan dan tampilkan hubungan impor dengan transaksi. Perilaku sekarang sengaja tidak memulihkan transaksi yang sudah dihapus pengguna. |
| Sedang | Isi body email tidak diarsipkan, sehingga parser baru tidak dapat mengulang impor lama dari database saja. | Gunakan pesan asli di Gmail dan fasilitas impor ulang dengan persetujuan serta dedup yang jelas. Jangan menghapus label sukses untuk mencoba ulang secara massal tanpa rekonsiliasi. |
| Sedang | Backup/restore dan pemulihan saat database/akun cloud gagal belum diverifikasi. | Uji ekspor, restore database uji, serta pembatasan akses secrets pada akun deployment. |

Tidak ada autentikasi langsung ke sistem bank dalam fitur ini. DMARC diperiksa bridge berdasarkan header yang diterima Gmail; backend mempercayai bridge yang memegang token integrasi. Ini bukan verifikasi transaksi langsung dari API BCA. Token yang bocor tetap dapat dipakai mengirim payload palsu, sehingga pencabutan token dan pembatasan akses proyek Apps Script tetap diperlukan.

## Pengujian yang selesai

95 tes Node lulus: 76 tes sebelum audit dan 19 tes tambahan. Pengujian mencakup parser, retry, mata uang, email rusak tidak menghalangi pesan berikutnya, pengakuan batch, respons Gmail kosong, penolakan bersamaan dengan penyimpanan, pemulihan saat pembaruan status gagal, pembatasan byte stream, rate limit login, filtering/counts, hash token, pemisahan pengguna, saldo, kategori, dan rencana query indeks.

Tes regresi kondisi bersamaan mula-mula gagal pada kode 2.20.0, kemudian lulus setelah penolakan dibuat bersyarat dalam satu SQL. Tes lainnya tetap lulus. SQLite in-memory dan mock API digunakan; kelulusan tes tidak berarti akurasi semua format BCA atau kinerja produksi telah diukur.

Belum diuji: OAuth Gmail riil, Gmail API dengan akun pengguna, Cloudflare rate limit live, Turso cloud, hasil deployment Wrangler, visual di Chrome/Safari/iPhone, kuota akun riil, beban panjang, dan pengujian penetrasi. Browser Chromium tidak tersedia pada lingkungan pengujian lokal. Tidak ada data riil bank atau kredensial pengguna yang dipakai dalam tes.

## Cara memperbarui dan mengevaluasi efektivitas

1. Simpan backup database melalui sarana deployment Anda sebelum perubahan produksi. Audit ini belum menguji proses backup/restore.
2. Deploy paket 2.20.1 dengan secrets Turso/Cloudflare yang sudah ada. Konfigurasi dua binding rate limit disertakan dalam wrangler.jsonc; jika memakai namespace yang sama pada Worker lain, gunakan namespace tersendiri sesuai kebijakan akun [R9].
3. Ganti Code.gs di proyek Apps Script dengan berkas terbaru dari paket. Manifest tidak berubah. Pertahankan OURWALLET_URL, OURWALLET_TOKEN, IMPORT_AFTER, dan label OurWallet-Processed. Jangan buat integrasi baru bila integrasi lama masih valid.
4. Jalankan installBcaSync. Fungsi memeriksa konfigurasi dan akses Gmail sebelum memasang satu jadwal setiap lima menit. Jalankan syncBcaEmails sekali.
5. Gunakan mode tinjau selama pengujian email riil. Catat jumlah email bank yang seharusnya terproses, jumlah yang diterima OurWallet, kesesuaian nominal/tanggal/rekening, jumlah duplikat, dan lama keterlambatan. Cocokkan juga dengan mutasi rekening, bukan hanya inbox.
6. Periksa label OurWallet-Error bila ada kendala pesan. Setelah diperiksa/diperbaiki, hapus label error pada pesan tertentu untuk mencobanya lagi. Jangan menghapus label sukses pada seluruh inbox.
7. Pindahkan QRIS ke mode otomatis setelah hasil riil konsisten. Pemasukan dan format selain QRIS tetap ditinjau.

Ukuran keberhasilan yang disarankan: tidak ada transaksi ganda; tidak ada salah nominal, tanggal, jenis, atau rekening; setiap email yang cocok berakhir pada tercatat/ditinjau/diabaikan atau error yang terlihat; selisih mutasi dapat dijelaskan. Laporkan juga rasio tinjauan manual dan keterlambatan riil. Sasaran tersebut adalah kriteria penerimaan, bukan hasil yang sudah terbukti.

## Referensi primer

R1. Google Apps Script — Quotas: https://developers.google.com/apps-script/guides/services/quotas

R2. Gmail API — Resolve errors: https://developers.google.com/workspace/gmail/api/guides/handle-errors

R3. Gmail API — Usage limits/backoff: https://developers.google.com/workspace/gmail/api/reference/quota

R4. Gmail API — messages.batchModify: https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/batchModify

R5. Gmail API — Synchronize clients: https://developers.google.com/workspace/gmail/api/guides/sync

R6. Gmail API — Push notifications: https://developers.google.com/workspace/gmail/api/guides/push

R7. Cloudflare Workers — Static asset headers: https://developers.cloudflare.com/workers/static-assets/headers/

R8. Turso — SQL over HTTP, interactive queries: https://docs.turso.tech/sdk/http/reference

R9. Cloudflare Workers — Rate limiting bindings: https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/

R10. OWASP — Content Security Policy: https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html

R11. BCA — Mengatur notifikasi email myBCA: https://www.bca.co.id/id/informasi/edukatips/2026/04/15/09/53/mudahnya-mengatur-notifikasi-transaksi-email-di-mybca

R12. SQLite — Query planner: https://sqlite.org/queryplanner.html

R13. Gmail API — Search/filter, epoch seconds: https://developers.google.com/workspace/gmail/api/guides/filtering

R14. OWASP — Authentication: https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html

Diakses pada 28 Oktober 2026. Batas dan kebijakan layanan dapat berubah. Pemilihan arsitektur dan prioritas temuan dalam laporan ini merupakan penilaian terhadap kode OurWallet; dokumentasi vendor bukan penilaian terhadap aplikasi ini.
