# Desain ALI Chat

Aplikasi tanya jawab mirip ChatGPT. Mesinnya Claude, sumber dokumennya folder `DOC/` di repo privat [wibiar279-sketch/ALI](https://github.com/wibiar279-sketch/ALI/tree/main/DOC).

## 1. Tujuan

| Kebutuhan | Ukuran berhasil |
|---|---|
| Bisa ditanya apa saja | Pertanyaan umum tetap dijawab, dan diberi label bukan dari dokumen |
| Tidak mengarang soal dokumen | Setiap klaim dari dokumen punya kutipan asli dan nomor halaman yang bisa dibuka |
| Jujur saat tidak tahu | Bila tidak ada di dokumen, jawabannya "Tidak ditemukan di dokumen" |
| Dokumen tetap rahasia | Isi dokumen tidak pernah masuk repo publik ini |

Tidak ada sistem yang bisa menjamin nol kesalahan. Desain ini membuat kesalahan **mudah terlihat**: jawaban tanpa bukti ditandai, dan jawaban dengan bukti bisa diperiksa dalam satu klik.

## 2. Arsitektur

```mermaid
flowchart LR
  U["Browser pengguna"] -->|"kata sandi, pertanyaan"| S["Server ALI Chat"]
  S -->|"baca DOC, token hanya-baca"| G["Repo privat ALI"]
  S -->|"dokumen dan pertanyaan, kunci API"| C["Claude API"]
  C -->|"jawaban dan kutipan"| S
  S -->|"jawaban, label sumber"| U
  P["Repo publik AI-Mandiri"] -.->|"kode saja"| S
```

Kunci API dan token GitHub hanya ada di server. Karena itu aplikasi ini **tidak bisa** dipasang di GitHub Pages: halaman statis akan membocorkan kunci ke semua pengunjung. Yang ada di GitHub Pages hanya demo: dokumennya fiktif, jawabannya sudah ditulis sebelumnya, dan tidak terhubung ke Claude.

## 3. Alur proses

```mermaid
flowchart TD
  A["Buka aplikasi"] --> B{"Sudah masuk?"}
  B -->|"Belum"| B1["Masukkan kata sandi"] --> B
  B -->|"Sudah"| D["Tulis pertanyaan"]
  D --> E{"Dokumen termuat?"}
  E -->|"Tidak"| E1["Tolak dengan pesan jelas, tidak menjawab tanpa dokumen"]
  E -->|"Ya"| F["Claude membaca semua dokumen dan pertanyaan"]
  F --> H{"Jenis pertanyaan"}
  H -->|"Isi dokumen, ada"| I["Jawab dengan kutipan dan halaman"]
  H -->|"Isi dokumen, tidak ada"| J["Tidak ditemukan di dokumen"]
  H -->|"Umum"| K["Jawab, awali dengan label pengetahuan umum"]
  I --> L{"Server: ada kutipan?"}
  J --> L
  K --> L
  L -->|"Ada"| M["Label hijau: ada kutipan dokumen"]
  L -->|"Tidak ada"| N["Label kuning: tanpa kutipan dokumen"]
  M --> O["Klik nomor halaman, buka PDF asli"]
```

## 4. Alur data

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant G as GitHub (privat)
  participant C as Claude API
  S->>G: Daftar file DOC
  G-->>S: Nama, ukuran, dan sidik jari (SHA)
  S->>G: Unduh file yang baru atau berubah
  G-->>S: Isi file, disimpan di memori saja
  B->>S: Riwayat percakapan dan pertanyaan
  S->>C: Instruksi, semua dokumen, riwayat, pertanyaan
  C-->>S: Teks jawaban dan kutipan, mengalir
  S-->>B: Teks, kutipan, lalu label sumber
  B->>S: Buka PDF di halaman kutipan
  S-->>B: File PDF (hanya bila sudah masuk)
```

| Data | Disimpan di | Umur |
|---|---|---|
| Isi dokumen | Memori server; dikirim ke Claude API di setiap pertanyaan | Hilang saat server mati; di Claude mengikuti kebijakan retensi Anthropic |
| Riwayat percakapan | Browser pengguna | Sampai dihapus atau pengguna keluar |
| Kunci API, token, kata sandi | Pengaturan server | Sampai diganti |
| Log server | Penyedia hosting | Hanya jumlah token dan kode error, tanpa isi pertanyaan |

Dokumen baru di `DOC/` terbaca otomatis paling lambat 5 menit kemudian, tanpa memasang ulang aplikasi.

## 5. Lapisan anti-halusinasi

1. **Semua dokumen dibaca setiap kali.** Tidak ada tahap pencarian yang bisa melewatkan pasal penting.
2. **Kutipan diambil API dari teks dokumen**, bukan diketik ulang oleh model. Halamannya ikut dari API.
3. **Halaman dibaca sebagai gambar dan teks.** Berguna untuk dokumen pindai yang teksnya rusak.
4. **Instruksi tegas:** tidak ada di dokumen berarti bilang tidak ada; dua bagian bertentangan berarti tampilkan keduanya; lampiran yang tidak ada tidak boleh dikarang.
5. **Label sumber dihitung oleh kode**, bukan oleh model. Model tidak bisa mengaku punya sumber bila tidak ada kutipan.
6. **Gagal dengan jelas.** Dokumen gagal dimuat berarti aplikasi menolak menjawab.
7. **File yang tidak terbaca ditampilkan**, dan model diberi tahu bahwa file itu ada tetapi isinya tidak tersedia.

## 6. Keputusan dan trade-off

| Keputusan | Yang didapat | Yang dikorbankan |
|---|---|---|
| Semua dokumen masuk konteks, tanpa database vektor | Akurasi, sistem sederhana | Batas 600 halaman. Di atas itu perlu tahap pencarian |
| PDF dikirim utuh, bukan hasil ekstraksi teks | Pindaian tetap terbaca benar | Token lebih banyak daripada teks saja |
| Cache dokumen 1 jam di Claude API | Pertanyaan berikutnya jauh lebih murah | Pertanyaan pertama setelah jeda lebih mahal |
| Model cadangan bila model utama menolak | Pertanyaan sah lebih jarang gagal | Jawaban bisa datang dari model Claude lain |
| Tanpa pencarian web | Isi dokumen tidak ikut terkirim sebagai kata kunci pencarian | Tidak tahu berita dan perubahan terbaru |
| Satu kata sandi bersama | Cepat dipasang | Tidak tahu siapa bertanya apa. Untuk pemakaian resmi perlu akun per orang |
| Riwayat di browser | Tanpa database berisi percakapan sensitif | Tidak tersinkron antarperangkat |

## 7. Batasan yang perlu diketahui

- PDF hasil pindai **tanpa lapisan teks** masih bisa dibaca, tetapi tidak bisa dikutip. Jalankan OCR dulu.
- Hanya PDF dan file teks (`.md`, `.txt`, dan sejenisnya) yang didukung. Word dan Excel muncul sebagai "belum terbaca".
- Label hijau berarti ada kutipan, bukan berarti setiap kalimat terbukti. Kalimat tanpa nomor halaman tetap perlu diperiksa.
- Batas pertanyaan harian dihitung di memori dan kembali ke nol bila server dimulai ulang. Pasang juga batas belanja di Claude Console.
