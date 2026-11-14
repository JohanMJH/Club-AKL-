# Club AKL — Portal Belajar & Kuis Harian Akuntansi SMK PL Tarcisius

Portal pembelajaran digital terpadu khusus siswa **Program Keahlian Akuntansi dan Keuangan Lembaga (AKL) — SMK PL Tarcisius**, dibangun berdasarkan spesifikasi **Product Requirement Document (PRD) v1.0** dengan referensi UX **Ruangguru** dan **Zenius** (**100% Akses Gratis Siswa tanpa Paywall/Membership**).

---

## Fitur Utama Sesuai PRD v1.0

1. **Autentikasi Google OAuth 2.0, Onboarding Siswa & RBAC (`BAB 2 & BAB 3.1`)**
   - Gerbang autentikasi wajib via Google OAuth 2.0 (`FR-AUTH-01`).
   - Layar **First-Time Student Onboarding** (`FR-AUTH-02`) untuk mengisi Nama Lengkap, Tingkat Kelas (`X`, `XI`, `XII`), Status Keanggotaan (`Siswa Reguler` / `Tim Lomba`), dan Nomor Induk Siswa (NIS).
   - Bilah **Simulasi Peran (RBAC)** di bagian atas halaman untuk menguji langsung hak akses `Guest`, `Siswa`, `Siswa Baru (Onboarding)`, `Mentor / Admin CMS`, dan `Super Admin`.

2. **Modul Materi Belajar 4 Jalur Kurikulum (`BAB 3.2`)**
   - Terbagi ke dalam 4 tab jalur: **Kelas X**, **Kelas XI**, **Kelas XII**, dan **Modul Khusus Perlombaan (LKS & Olimpiade Akuntansi)** (`FR-MAT-01`).
   - Sesuai keputusan desain konten PRD, fokus penuh pada **Dokumen Modul PDF** (dilengkapi *In-App PDF Reader* bertabel jurnal akuntansi & tombol *Direct Download*) serta **Video Pembahasan YouTube** dengan **Chapter Timestamps** interaktif (`00:00`, `04:15`, `10:30`, dst.) ala Zenius (`FR-MAT-02`, `FR-MAT-03`).
   - Klaim progres belajar **+20 XP** secara idempoten (1x per modul) (`FR-MAT-04`).

3. **Mesin Kuis Harian 24-Jam (`BAB 3.3 & BAB 7.1`)**
   - **10 Soal Pilihan Ganda (A–E)** dalam 1 paket seragam harian (reset otomatis setiap pukul `00:00 WIB` / `Asia/Jakarta` UTC+7).
   - **Strict Server-Side Countdown Timer** (15 menit / `900 detik`) berbasis `expires_at` yang tetap berjalan meskipun halaman di-refresh, disertai indikator kritis merah (`#DC2626` / `#EF4444`) saat sisa waktu `< 60 detik`.
   - **Auto-Save Lokal & Server** setiap kali siswa memilih opsi A–E, lengkap dengan tombol simulasi putus sinyal seluler (`BAB 7.1`).
   - **Pembahasan Instan & Ilustrasi Jurnal Debit/Kredit** langkah demi langkah ala Zenius yang baru terbuka setelah jawaban dikumpulkan (`FR-QUIZ-05`).

4. **Sistem Gamifikasi: Daily Streak, Streak Freeze, XP Engine & Leaderboard (`BAB 3.4`)**
   - Perhitungan **Daily Streak** dengan kalender 7 hari dan pemberian **Streak Freeze** otomatis setiap kelipatan 7 hari beruntun.
   - Mesin XP akurat: `+100 XP` Base, `+15 XP` per jawaban benar, `+50 XP` Bonus Nilai Sempurna (100%), `+25 XP` Bonus Kecepatan (`<50%` durasi dengan akurasi `>=80%`), dan `+20 XP` per modul selesai.
   - **Leaderboard Real-Time** dengan Podium Top 3 dan 3 filter (**Mingguan**, **Sepanjang Waktu / All-Time**, serta **Filter Per Kelas X / XI / XII / Tim Lomba**) dengan *tie-breaker* rata-rata durasi pengerjaan tercepat.

5. **Admin CMS Dashboard & Multi-Document Question Parser (`BAB 3.5`)**
   - **Multi-Document Upload & AI Normalization Pipeline**: Mendukung file `.docx`, `.pdf`, dan `.xlsx` beserta 3 tombol sampel dokumen instan untuk menguji alur 5 langkah (*Upload -> Text & Table Extraction -> Gemini 2.5 Flash JSON Normalization -> Interactive Staging Preview -> Publish*).
   - **Interactive Staging & Review Table**: Edit teks soal, opsi A–E, kunci jawaban, serta fitur **Sisipkan Gambar / Tabel Neraca** (`BAB 7.1 #4`).
   - **Kalender Kuis Harian 30 Hari** dengan tombol **Auto-Generate 10 Soal Campuran**.

6. **Identitas Visual Monokrom + Aksen Semantik + Dark Mode & PWA (`BAB 4 & BAB 5`)**
   - Menggunakan token warna PRD secara presisi (`#FAFAFA` / `#0B0B0C`, `#FFFFFF` / `#161618`, `#111111` / `#F4F4F5`, Emerald `#0F766E` / `#10B981`, Amber `#B45309` / `#F59E0B`, Crimson/Coral `#DC2626` / `#EF4444`).
   - Properti `font-variant-numeric: tabular-nums` pada seluruh angka nominal akuntansi, tabel jurnal, timer, dan skor.
   - Dilengkapi `manifest.webmanifest`, `sw.js` (PWA), dan skema database PostgreSQL produksi di `supabase/schema.sql`.

---

## Struktur Direktori Proyek

- `index.html` — Antarmuka utama aplikasi (Landing Page Guest, Dashboard Siswa, Katalog Materi, Arena Kuis 24-Jam, Leaderboard, Admin CMS, dan Cetak Biru Arsitektur).
- `styles.css` — Sistem desain Monokrom + Aksen Semantik, Dark Mode, tabel jurnal `tabular-nums`, Left Sidebar Desktop (`>= 1024px`), dan Bottom Navigation Bar Mobile (`< 768px`).
- `data.js` — Dataset kurikulum 4 jalur (12 bab lengkap dengan isi PDF & chapter video), 10 soal Kuis Harian berlampiran tabel & jurnal pembahasan, data Leaderboard, dan sampel ekstraksi dokumen `.docx`/`.pdf`/`.xlsx`.
- `app.js` — Logika interaktif penuh, timer kuis berbasis `expires_at`, kalkulator XP & Streak, parser staging editor, serta penyimpanan state `localStorage`.
- `manifest.webmanifest` & `sw.js` — Konfigurasi Progressive Web App (PWA) & offline caching.
- `supabase/schema.sql` — Skema PostgreSQL relasional lengkap (8 tabel utama PRD BAB 6.1 + fungsi waktu `Asia/Jakarta` + `pg_cron` rotasi kuis pukul `00:00 WIB`).
- `assets/` — Logo resmi Akuntansi SMK PL Tarcisius (`logo-akl.png`, `logo-akl.svg`) dan diagram arsitektur PRD (`diagram-parser-quiz.png`, `diagram-architecture.png`).
