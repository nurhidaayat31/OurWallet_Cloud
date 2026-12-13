# Modifikasi Smart Expense Recorder menjadi OurWallet Quick Expense

Dokumen ini dibuat berdasarkan file `Smart Expense Recorder.shortcut` yang dianalisis. Shortcut asli memiliki sekitar 80 action dan memakai Groq untuk transkripsi suara + pemrosesan teks, konversi mata uang, formatting Markdown, lalu menyimpan hasil ke Apple Notes.

Untuk OurWallet, sebagian besar alur itu tidak diperlukan karena parsing nominal, kategori, tanggal, validasi saldo, dan penyimpanan transaksi dilakukan oleh backend OurWallet.

## Bagian dari Shortcut lama yang dipertahankan

- Menu `Catat pengeluaran melalui` dengan pilihan `Suara` dan `Keyboard`.
- Gagasan input bahasa natural, misalnya `beli soto 75 ribu dari BCA`.
- Notifikasi setelah transaksi berhasil.

## Bagian yang dihapus

Hapus blok berikut dari Shortcut lama:

1. API Key Groq dan semua request ke `api.groq.com`.
2. `Record Audio` + request Whisper/Groq untuk transkripsi.
3. Prompt AI untuk menstrukturkan transaksi.
4. Semua request chat-completions Groq.
5. Konversi mata uang dan request `exchangerate-api.com`.
6. Pemrosesan Markdown / Rich Text.
7. `Append to Note` ke Apple Notes.
8. Variabel yang hanya dipakai oleh blok-blok di atas.

## Pengganti yang lebih sederhana

### 1. Token OurWallet

Tambahkan action `Text` dan isi token yang dibuat dari:

`OurWallet > Pengaturan > Shortcut iPhone`

Contoh bentuk token:

`ow_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`

Setelah itu tambahkan `Set Variable` → `OurWalletToken`.

Rekening default sekarang dipilih saat membuat token di web OurWallet. Jadi ID rekening tidak perlu disimpan di Shortcut.

### 2. Pertahankan menu Suara / Keyboard

Gunakan blok `Choose from Menu` yang sudah ada:

`Catat pengeluaran melalui`

Pilihan:

- `Suara`
- `Keyboard`

#### Cabang Suara

Hapus `Record Audio` dan seluruh request Groq.

Ganti dengan satu action bawaan Apple:

`Dictate Text`

Prompt yang disarankan:

`Sebutkan pengeluaran. Contoh: bensin 100 ribu pakai BCA.`

Set hasilnya ke variabel:

`ExpenseText`

#### Cabang Keyboard

Pertahankan `Ask for Input` dari Shortcut lama.

Prompt:

`Ketik pengeluaranmu`

Input Type:

`Text`

Set hasilnya ke variabel:

`ExpenseText`

## 3. Kirim langsung ke OurWallet

Tambahkan action `URL`:

`https://ourwallet.dayatnur96.workers.dev/api/shortcut/quick-expense`

Tambahkan `Get Contents of URL` dengan konfigurasi:

- Method: `POST`
- Request Body: `JSON`
- Header: `Authorization`
- Nilai header: `Bearer [OurWalletToken]`

JSON cukup satu field:

```json
{
  "text": "[ExpenseText]"
}
```

Tidak perlu mengirim tanggal. Server memakai tanggal hari ini.

Tidak perlu mengirim accountId. Rekening default sudah melekat pada token.

## 4. Notifikasi

Setelah `Get Contents of URL`, tambahkan `Show Notification`:

Title:

`💸 Tersimpan di OurWallet`

Body:

`[ExpenseText]`

Untuk mode paling cepat, tidak perlu menambahkan konfirmasi sebelum POST.

Jika ingin mode lebih aman, tambahkan `Show Alert` sebelum `Get Contents of URL`:

`Catat [ExpenseText] ke OurWallet?`

## Susunan final

```text
Text                         ← token ow_...
Set Variable                 ← OurWalletToken

Choose from Menu
├─ Suara
│  ├─ Dictate Text
│  └─ Set Variable           ← ExpenseText
│
└─ Keyboard
   ├─ Ask for Input
   └─ Set Variable           ← ExpenseText

URL                          ← /api/shortcut/quick-expense
Get Contents of URL          ← POST JSON { text: ExpenseText }
Show Notification            ← transaksi tersimpan
```

Secara praktis, Shortcut yang semula sekitar 80 action dapat dipangkas menjadi sekitar 9–11 action.

## Contoh input yang bisa digunakan

- `bensin 100rb`
- `makan 35 ribu`
- `kopi 25k`
- `belanja indomaret 87.500`
- `bayar listrik 550rb`
- `obat 75 ribu`
- `gaji tukang 1,5jt`
- `kopi 25rb dari BCA`
- `bensin 150rb pakai BCA`
- `parkir 10rb cash`

Jika kalimat menyebut nama rekening yang sama dengan nama rekening di OurWallet, server mencoba memakai rekening tersebut. Bila tidak disebutkan, transaksi memakai rekening default token.

## Catatan mengenai file .shortcut

File `.shortcut` asli adalah arsip yang ditandatangani Apple. Mengubah byte/plist di luar aplikasi Shortcuts membatalkan signature sehingga hasilnya tidak bisa dijanjikan dapat diimpor langsung ke iPhone. Karena itu, cara paling aman adalah mengedit Shortcut yang sudah terpasang pada iPhone menggunakan susunan di atas.

## Tambahan: Foto Struk dengan preview aman

Versi terbaru menambahkan opsi `Foto Struk`. Jangan kirim seluruh OCR ke endpoint `quick-expense`, karena struk mengandung banyak angka seperti subtotal, tunai, dan kembalian.

Gunakan alur khusus:

```text
Take Photo
→ Extract Text from Image
→ ReceiptText
→ POST /api/shortcut/receipt/preview
→ Show Alert
→ POST /api/shortcut/receipt dengan confirm=true
```

Preview hanya lolos bila backend menemukan total berlabel kuat. Jika dua nilai total yang sama-sama kuat berbeda, transaksi ditolak sebagai ambigu. Rekening memakai default token dan tidak ditebak dari OCR.

Detail action iPhone ada di `PANDUAN_SHORTCUT_IPHONE.md`.
