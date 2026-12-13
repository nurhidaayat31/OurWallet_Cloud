# OurWallet

Aplikasi pencatat keuangan rumah tangga di Cloudflare Workers dengan database Turso.

## Menjalankan

Butuh Node.js 22 atau lebih baru.

```bash
npm ci
cp .dev.vars.example .dev.vars   # isi nilainya
npm run dev
npm test
```

## Deploy

Simpan setiap nilai di `.dev.vars.example` sebagai secret, misalnya `npx wrangler secret put TURSO_AUTH_TOKEN`, lalu:

```bash
npm run deploy
```

Jangan menyimpan token di file yang ikut di-commit.

## Struktur

- `src/` : backend Worker
- `public/` : antarmuka web
- `integrations/gmail/` : Apps Script untuk impor email bank
- `test/` : tes

## Panduan

- [Impor email bank lewat Gmail](PANDUAN_GMAIL_BCA.md)
- [Shortcut iPhone](PANDUAN_SHORTCUT_IPHONE.md)
- [Referensi format email bank](REFERENSI_EMAIL_BANK.md)

## Alur perubahan

Commit, push ke `main`, lalu Cloudflare deploy otomatis.
tes baru lagi, untuk pemahaman lebih lanjut;
nah apakah terupdate lagi ?