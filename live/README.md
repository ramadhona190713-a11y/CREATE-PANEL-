# tiktok-pp-live

Tampilan live yang memantau komentar live TikTok dan menggambar foto profil
setiap pengomentar secara otomatis sebagai **SVG**.

Default target: `@maramadhona` (ubah lewat `TIKTOK_USER`).

## Jalankan (Linux, Node.js >= 18)

```bash
npm install
npm start
```

Buka http://localhost:3000

Tes tanpa live: `npm run demo`

## Pengaturan (environment variable)

| Variabel      | Default       | Keterangan                                   |
|---------------|---------------|----------------------------------------------|
| `TIKTOK_USER` | `maramadhona` | Username TikTok yang sedang live             |
| `PORT`        | `3000`        | Port web server                              |
| `MODE`        | `pixel`       | `pixel` (kotak SVG) atau `photo` (foto + SVG)|
| `GRID`        | `24`          | Resolusi mode pixel                          |
| `DEMO`        | -             | `1` = komentar palsu untuk tes               |

## OBS

Browser Source: `http://localhost:3000/?bg=transparent`

## Catatan

Memakai library tidak resmi [`tiktok-live-connector`](https://github.com/zerodytrash/TikTok-Live-Connector).
Bisa berhenti bekerja kalau TikTok mengubah sistemnya.
