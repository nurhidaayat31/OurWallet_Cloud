# OurWallet Shortcut iPhone

## A. Pengelola: buat sekali saja (di iPhone)

Di aplikasi **Shortcuts**, buat pintasan `OurWallet` berisi:

1. **Text** — kosongkan (tempat token).
2. **Ask for Input** — Text, pertanyaan `Catat apa?` (bisa diketik atau didikte).
3. **Get Contents of URL** — `https://ourwallet.dayatnur96.workers.dev/api/shortcut/quick-expense`
   - Method `POST`
   - Header `Authorization` = `Bearer ` + variabel **Text** (ada satu spasi)
   - Request Body `JSON`, field `text` = **Provided Input**
4. **Get Dictionary Value** — key `message`.
5. **Show Notification** — isi dengan **Dictionary Value**.

Lalu:

- Buka info pintasan (**ⓘ**) → **Setup → Add Question** → pilih aksi **Text**, pertanyaan `Tempel token OurWallet`. Pastikan jawaban bawaannya **kosong**.
- **Share → Copy iCloud Link**.
- Di Cloudflare, tambahkan Secret `SHORTCUT_URL` berisi tautan itu.

## B. Pengguna

1. **Pengaturan → Shortcut iPhone**, pilih **rekening default**, lalu **Buat token iPhone**.
2. Tekan **Salin token & pasang Shortcut**.
3. **Add Shortcut**, lalu tempel token saat diminta.

Jika tidak muncul notifikasi "Tersimpan", cek rekening default dan token. Token yang hilang bisa dicabut lalu dibuat ulang.

---

# Lanjutan (opsional): menu suara, keyboard, dan foto struk

## 3. Suara dan Keyboard

Kedua cabang menghasilkan variable yang sama: `ExpenseText`.

```text
Choose from Menu
├─ Suara
│  ├─ Dictate Text
│  └─ Set Variable ExpenseText = Dictated Text
│
└─ Keyboard
   ├─ Ask for Text
   └─ Set Variable ExpenseText = Provided Input
```

Setelah `End Menu`, gunakan URL:

`https://ourwallet.dayatnur96.workers.dev/api/shortcut/quick-expense`

`Get Contents of URL`:

- Method: `POST`
- Header `Authorization`: `Bearer [OurWalletToken]`
- Request Body: `JSON`
- Field `text`: `[ExpenseText]`

Pastikan ada satu spasi setelah `Bearer`.

## 4. Tambahkan menu Foto Struk

Tambahkan item ketiga pada `Choose from Menu`:

`Foto Struk`

Di dalam cabang tersebut tambahkan:

```text
Take Photo
↓
Extract Text from Image
↓
Set Variable ReceiptText = Text from Image
```

Nama action OCR dapat tampil sebagai `Extract Text from Image` atau `Extract Text from Images`, tergantung versi iOS.

## 5. Preview struk sebelum menyimpan

Setelah `ReceiptText`, tambahkan action `URL`:

`https://ourwallet.dayatnur96.workers.dev/api/shortcut/receipt/preview`

Tambahkan `Get Contents of URL`:

- Method: `POST`
- Header `Authorization`: `Bearer [OurWalletToken]`
- Request Body: `JSON`
- Field `text`: `[ReceiptText]`

Output endpoint ini berupa Dictionary JSON. Tambahkan action `Get Dictionary Value`:

- Key: `message`
- Dictionary: output dari `Get Contents of URL`

Lalu tambahkan `Show Alert`:

- Title: `Periksa struk`
- Message: hasil `Get Dictionary Value`
- Aktifkan tombol Cancel bila tersedia.

Preview menampilkan merchant, total, kategori, tanggal, rekening, dan baris struk yang dipakai sebagai sumber total.

Jika tanggal OCR tidak terbaca, preview memakai tanggal hari pemindaian dan memberi peringatan untuk diperiksa. Jika satu baris TOTAL memuat dua nominal berbeda, preview menolak struk agar nominal tidak dipilih sembarangan. Gunakan menu Keyboard jika hasil OCR belum sesuai.

Jika pengguna memilih Cancel, transaksi tidak disimpan.

## 6. Simpan setelah konfirmasi

Setelah `Show Alert`, tambahkan URL kedua:

`https://ourwallet.dayatnur96.workers.dev/api/shortcut/receipt`

Tambahkan `Get Contents of URL`:

- Method: `POST`
- Header `Authorization`: `Bearer [OurWalletToken]`
- Request Body: `JSON`
- Field `text`: `[ReceiptText]`
- Field `confirm`: `true`

`confirm` boleh dikirim sebagai Boolean `true` atau teks `true`.

Setelah request berhasil, tambahkan `Show Notification`:

`Struk tersimpan di OurWallet`

Karena Shortcut Anda saat ini masih memiliki request `quick-expense` bersama setelah `End Menu`, tambahkan `Stop This Shortcut` (atau `Stop and Output` tanpa output pada versi iOS yang menamainya demikian) tepat setelah notifikasi di cabang Foto Struk. Ini mencegah teks OCR dikirim lagi ke endpoint quick-expense.

## 7. Struktur final Shortcut

```text
Text token
↓
Set OurWalletToken
↓
Choose from Menu
│
├─ Suara
│  ├─ Dictate Text
│  └─ Set ExpenseText
│
├─ Keyboard
│  ├─ Ask for Text
│  └─ Set ExpenseText
│
└─ Foto Struk
   ├─ Take Photo
   ├─ Extract Text from Image
   ├─ Set ReceiptText
   ├─ POST /api/shortcut/receipt/preview
   ├─ Get Dictionary Value: message
   ├─ Show Alert (OK / Cancel)
   ├─ POST /api/shortcut/receipt
   │    text = ReceiptText
   │    confirm = true
   ├─ Show Notification
   └─ Stop This Shortcut

End Menu
↓
POST /api/shortcut/quick-expense
   text = ExpenseText
↓
Show Notification
```

Dengan susunan ini, alur Suara dan Keyboard Anda yang sekarang tidak perlu dipindah. Hanya cabang Foto Struk yang berhenti lebih awal setelah berhasil menyimpan struk.

## 8. Cara parser struk bekerja

Backend tidak mengambil angka terbesar secara sembarang. Ia hanya menerima total yang ditemukan pada label kuat seperti:

- `GRAND TOTAL`
- `TOTAL BAYAR`
- `TOTAL PEMBAYARAN`
- `AMOUNT DUE`
- `TOTAL`
- `JUMLAH`

Baris seperti `SUBTOTAL`, `DISKON`, `PPN`, `TUNAI`, dan `KEMBALI` tidak dipakai sebagai total akhir.

Jika terdapat dua nilai `TOTAL` dengan tingkat prioritas sama tetapi nilainya berbeda, server menolak struk sebagai ambigu dan tidak menyimpan transaksi.

Rekening tidak ditebak dari teks OCR. Server memakai rekening default yang melekat pada token Shortcut, kecuali `accountId` dikirim secara eksplisit. Ini mencegah nama bank atau terminal pembayaran pada struk mengubah rekening secara tidak sengaja.

## 9. Data yang disimpan

Transaksi foto struk menyimpan:

- merchant/judul hasil OCR,
- nominal total,
- kategori,
- tanggal struk bila terbaca,
- rekening default Shortcut,
- catatan bahwa transaksi berasal dari pemindaian struk.

Teks OCR lengkap tidak disimpan di kolom transaksi.

## 10. Contoh

OCR:

```text
INDOMARET
SUSU 18.500
ROTI 12.000
AIR MINERAL 6.500
SUBTOTAL 37.000
TOTAL 37.000
TUNAI 50.000
KEMBALI 13.000
26/09/2026
```

Preview:

```text
INDOMARET
Rp37.000 · Belanja
Tanggal 26/09/2026
Rekening BCA

Total terbaca dari: TOTAL 37.000
```

Transaksi baru dibuat hanya setelah konfirmasi.

## 11. Shortcut pintar: kategori otomatis dan perpindahan saldo

Endpoint `quick-expense` pada versi V2.5 tetap kompatibel dengan Shortcut lama, tetapi sekarang bertindak sebagai pencatat transaksi pintar.

Contoh pengeluaran yang otomatis dikategorikan:

- `beli skincare 20rb` → **Perawatan Diri**
- `isi bensin 100rb` → **Transportasi**
- `kopi 25rb` → **Makanan**, menggunakan rekening bank default Shortcut
- `beli paket data 50rb` → **Internet & Pulsa**
- `bayar listrik 300rb` → **Tagihan**
- `beli obat 75rb` → **Kesehatan**
- `bayar SPP 500rb` → **Pendidikan**
- `netflix 65rb` → **Langganan Digital**
- `beli sepatu 350rb` → **Fashion**
- `sedekah 100rb` → **Donasi & Sosial**

Perpindahan saldo tidak dihitung sebagai pengeluaran:

- `top up GoPay 100rb dari BCA` → **Pengeluaran / Top Up E-Wallet** dari **BCA**
- `top up OVO 50rb` → **Pengeluaran / Top Up E-Wallet** dari rekening bank default Shortcut
- `transfer 200rb dari BCA ke DANA` → transfer **BCA → DANA**
- `tarik tunai 300rb dari BCA` → **Pengeluaran / Tarik Tunai** dari **BCA**

OurWallet versi ini hanya melacak **rekening bank**. Anda tidak perlu membuat akun GoPay, OVO, DANA, ShopeePay, atau Tunai. Top up dan tarik tunai langsung mengurangi saldo rekening bank dan tercatat sebagai pengeluaran.

## 9. Smart Categorization V2.7

Shortcut sekarang memakai mesin kategorisasi yang sama dengan form transaksi di web app. Pengguna cukup menyebut barang, makanan, brand, merchant, atau aktivitas; kategori tidak perlu disebutkan manual.

Contoh:

- `beli micellar water 45rb` → `Skincare & Kosmetik`
- `beli COSRX 180rb` → `Skincare & Kosmetik`
- `Wardah sunscreen 65rb` → `Skincare & Kosmetik`
- `nasi goreng 25rb` → `Makanan & Minuman`
- `ayam geprek dan es teh 35rb` → `Makanan & Minuman`
- `Indomaret beras telur 150rb` → `Groceries`
- `isi Pertamax 100rb` → `BBM`
- `GrabCar 75rb` → `Transportasi Online`
- `ganti oli motor 120rb` → `Servis Kendaraan`
- `paket data Telkomsel 80rb` → `Internet & Pulsa`
- `bayar listrik PLN 500rb` → `Tagihan Rumah`
- `beli Pampers 180rb` → `Anak & Bayi`
- `Netflix 65rb` → `Langganan Digital`
- `top up GoPay 200rb` → `Top Up E-Wallet`
- `tarik tunai 300rb` → `Tarik Tunai`

Klasifikasi memprioritaskan nama produk sebelum nama merchant. Contoh `micellar water di Alfamart 45rb` tetap masuk `Skincare & Kosmetik`, bukan `Groceries`.

## Opsional: catat sebagai pengeluaran keluarga

Endpoint Shortcut `quick-expense` dan `receipt` sekarang menerima field `person` opsional. Isi dengan `__family__` jika transaksi merupakan kebutuhan bersama keluarga. Jika field ini tidak dikirim, transaksi tetap dicatat atas nama pemilik token Shortcut seperti sebelumnya.

Contoh body tambahan:

```json
{
  "text": "belanja bulanan 350rb",
  "person": "__family__"
}
```

Di aplikasi web, pilihan ini tampil sebagai **Keluarga (bersama)**. Nilai `__family__` hanya identifier internal API.
