# Referensi format email transaksi bank Indonesia

Direktori OJK digunakan sebagai acuan cakupan bank umum. Dokumen resmi bank menunjukkan kanal notifikasi. Untuk membuat parser yang bisa mencatat otomatis, diperlukan contoh badan email dengan label nominal, biaya, tanggal, referensi, dan rekening sumber. Contoh publik digunakan untuk bentuk kolom. Data uji dibuat dengan nominal, rekening, dan referensi sintetis.

| Bank dan kanal | Temuan dan penggunaan |
| --- | --- |
| BCA / myBCA | [Panduan notifikasi resmi BCA](https://www.bca.co.id/id/informasi/edukatips/2026/04/15/09/53/mudahnya-mengatur-notifikasi-transaksi-email-di-mybca). [Contoh jurnal myBCA IDR → IDR](https://id.scribd.com/document/882245223/Thomas-Ari-Negara-250301-250331-Expense-Report) menunjukkan kedua mata uang dan nominal pada kolom tujuan. [Contoh BI-FAST myBCA](https://id.scribd.com/document/973835073/Bukti-Bayar-Penjilidan-Lukman) menunjukkan nominal, biaya, layanan dan referensi. Format yang didukung dapat langsung dicatat. |
| Mandiri / Livin’ | [Pengaturan email resmi](https://www.bankmandiri.co.id/en/livin/edukasi/cara-merubah-email-livin). Tangkapan layar pengguna memberi struktur QRIS, sesama Mandiri, OVO, dan e-money. Contoh publik [pembayaran Pajak/PNBP/Cukai](https://id.scribd.com/document/1013602857/Gmail-Pembayaran-Berhasil) dan [Transferpay](https://id.scribd.com/document/874483250/Gmail-Pembayaran-Berhasil) menunjukkan penerima, tanggal, nominal, biaya, total, sumber dana, dan referensi. Alamat pengirim pada contoh publik disamarkan. |
| BRI / BRI Notifikasi | [BRI mengonfirmasi kanal email](https://www.bri.co.id/en/web/promo/detail-promo?_BriPromoDetailPortlet_contentRef=5944742&p_p_id=BriPromoDetailPortlet&p_p_lifecycle=0). Dokumen tersebut belum memberi format lengkap untuk impor. |
| BNI / Internet Banking dan wondr | [Ketentuan BNI Internet Banking](https://ibank.bni.co.id/corp/HTML/tnc-ID.html) menjelaskan notifikasi transaksi. [Contoh bukti wondr di repositori UNSRI](https://repository.unsri.ac.id/176007/1/Bukti%20Korespondensi_IJMS_Heavy%20Metal%20Accumulation%20and%20Ecological%20Risk%5B1%5D.pdf) merupakan bukti dari aplikasi. Header dan badan notifikasi email masih perlu diverifikasi. |
| BSI / BYOND dan BSI Net Banking | [Informasi produk resmi BSI](https://www.bankbsi.co.id/storage/file_manager/BmUKtQsTNl1Vo7hq27ulH6oAnSeJKjtW1zSeAUfe.pdf) membahas kanal notifikasi. Format email transfer ritel belum dikonfirmasi. |
| CIMB Niaga / OCTO | [FAQ resmi OCTO](https://www.cimbniaga.co.id/id/personal/bantuan/faq/faq-aplikasi-octo/transaksi) membahas pendaftaran email untuk notifikasi transaksi. Format dan pengirim belum dikonfirmasi. |
| Bank Jago | [FAQ resmi Jago Bisnis](https://www.jago.com/id/jago-bisnis/support/faq/transaksi/transfer/notifikasi-transaksi) menyebut email sesuai matriks otorisasi. Cakupan format email ritel belum dikonfirmasi. |
| Jenius | [Panduan notifikasi Jenius](https://www.jenius.com/article/detail/mengenal-menu-pengaturan-notifikasi-di-jenius) memberi contoh teks notifikasi kartu. Contoh tersebut belum menetapkan header dan format email transfer. |
| SeaBank | [Panduan resmi SeaBank](https://www.seabank.co.id/blog/waspada-transaksi-masuk-tapi-fiktif) membahas verifikasi bukti transfer. Sumber tersebut belum memberi template notifikasi. |
| PermataBank | [Panduan resmi pemesanan SBN](https://www.permatabank.com/sites/default/files/2023-08/Pembelian%20SBN%20di%20PermataMobile%20X.pdf) menyebut notifikasi pemesanan melalui email. Format email transaksi debit ritel belum dikonfirmasi. |

[Direktori Perbankan Indonesia, OJK](https://ojk.go.id/id/kanal/perbankan/data-dan-statistik/direktori-perbankan-indonesia/default.aspx)

Untuk memperluas dukungan, cek pengirim dan subjek, bentuk email teks/HTML, status berhasil dan gagal, format rekening sumber, mata uang, nominal pokok, biaya, total, serta referensi. Pakai data sintetis untuk pengujian ulang dan uji satu notifikasi asli sebelum menyalakan pencatatan otomatis.

Untuk mengambil contoh dari Gmail, jalankan `collectTemplateSamples` dari kode Apps Script di paket ini. Lihat bagian **Kumpulkan struktur email bank lain** pada [panduan Gmail](PANDUAN_GMAIL_BCA.md).


## Acuan untuk nominal Livin’

- [QR Bayar Bank Mandiri](https://www.bankmandiri.co.id/web/guest/livin/edukasi/qr-bayar) menyebut QR domestik bebas biaya tambahan. Parser memerlukan penanda QRIS dan referensi bank sebelum menggunakan nominal transaksi sebagai debit.
- [Transfer Rupiah di Livin’](https://www.bankmandiri.co.id/livin/edukasi/transfer) membedakan transfer gratis sesama Mandiri dari layanan antarbank berbiaya. Parser mengambil biaya antarbank dari email jika ada.
- [Rilis Bank Mandiri tentang layanan Livin’](https://www.bankmandiri.co.id/press-detail?backUrl=%2Fen%2Fpress&primaryKey=568129859) menjelaskan top-up kartu e-money gratis. [FAQ biaya ShopeePay](https://www.bankmandiri.co.id/en/faq-penyesuaian-biaya-top-up-dan-payment-shopee-di-livin-by-mandiri) menunjukkan biaya top-up e-wallet dapat berbeda. Parser e-wallet tetap memeriksa nominal, biaya, dan total yang tercantum.
