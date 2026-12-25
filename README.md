# AI Mandiri: ALI Chat

Aplikasi tanya jawab mirip ChatGPT, bertenaga Claude. Jawaban tentang dokumen disertai kutipan asli dan nomor halaman. Pertanyaan umum juga dijawab, dengan tanda bahwa jawabannya bukan dari dokumen.

Dokumen dibaca dari folder [`DOC/` di repo ALI](https://github.com/wibiar279-sketch/ALI/tree/main/DOC), yang privat. Repo ini publik dan **hanya berisi kode**.

![Jawaban dengan nomor halaman dan daftar kutipan](docs/tampilan.png)

*Gambar memakai dokumen fiktif.*

Desain, alur proses, dan alur data: [docs/DESIGN.md](docs/DESIGN.md)

## Demo

Demo ada di folder `docs/` dan bisa dibuka lewat GitHub Pages: https://wibiar279-sketch.github.io/AI-Mandiri/

Demo **tidak terhubung ke Claude**. Dokumennya fiktif dan jawabannya sudah ditulis sebelumnya, untuk menunjukkan tampilan dan cara kerja kutipan. Untuk mengaktifkannya: **Settings > Pages > Deploy from a branch > `main` dan `/docs` > Save**.

Setelah mengubah `public/` atau `demo/`, bangun ulang dengan `npm run build:demo`.

## Yang perlu disiapkan

| Pengaturan | Cara mendapatkannya |
|---|---|
| `ANTHROPIC_API_KEY` | Buat di [Claude Console](https://platform.claude.com/). Pasang juga batas belanja bulanan |
| `CLAUDE_MODEL` | Pilih ID model dari [daftar model](https://platform.claude.com/docs/en/models/overview) |
| `GITHUB_TOKEN` | [Token fine-grained](https://github.com/settings/personal-access-tokens/new): pilih hanya repo dokumen, izin **Contents: Read-only** |
| `APP_PASSWORD` | Kata sandi masuk aplikasi, minimal 12 karakter |

Jangan pernah menaruh nilai-nilai ini di repo.

## Pasang di Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy)

Klik tombol di atas dari halaman repo ini, isi empat pengaturan tadi, lalu buka alamat yang diberikan. Aplikasi juga bisa dipasang di layanan lain yang mendukung Docker. GitHub Pages tidak bisa dipakai untuk aplikasi aslinya, karena kunci API akan terlihat oleh semua orang.

## Jalankan di komputer sendiri

Perlu Node.js 22 atau lebih baru.

```bash
npm install
```

```bash
cp .env.example .env
```

Isi `.env`, lalu:

```bash
npm run dev
```

Buka http://localhost:3000.

## Pengaturan opsional

| Pengaturan | Bawaan | Kegunaan |
|---|---|---|
| `DOCS_REPO`, `DOCS_BRANCH`, `DOCS_PATH` | `wibiar279-sketch/ALI`, `main`, `DOC` | Lokasi dokumen |
| `CLAUDE_EFFORT` | `medium` | Kedalaman berpikir: `low`, `medium`, `high` |
| `DAILY_QUESTION_LIMIT` | `200` | Batas pertanyaan per hari untuk semua pengguna |

## Sebelum dipakai untuk dokumen rahasia

- Semua dokumen dikirim ke Claude API di setiap pertanyaan. Pastikan pemilik dokumen mengizinkannya.
- Semua orang yang punya kata sandi bisa membuka seluruh dokumen.
- Label hijau berarti jawaban punya kutipan, bukan berarti setiap kalimatnya benar. Periksa halaman aslinya sebelum mengambil keputusan.

## Tes

```bash
npm test
```

Tes memakai GitHub dan Claude tiruan, jadi tidak perlu kunci API.
