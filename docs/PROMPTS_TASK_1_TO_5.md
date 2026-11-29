# Panduan Prompt Eksekusi AntiGravity (Pola: Rule + 1 Task + Skill QA)

**Aturan Main Wajib:**
1. Ekstrak folder `.agent/` dan `ARCHITECTURE.md` ke root proyek Club AKL Anda.
2. Isi bagian `[ISI ...]` di `ARCHITECTURE.md` terlebih dahulu (cukup 2 menit).
3. Jalankan **1 Task per 1 sesi chat baru** di AntiGravity agar konteks tetap bersih.
4. Setelah satu Task selesai dan lolos verifikasi skill `pre-deploy-qa`, uji lokal lalu lakukan `git commit` sebelum masuk ke Task berikutnya.

---

## TASK 1 (P0) — Pembersihan Mock State & Implementasi Auth Guard
**Fokus Rules:** `01-engineering-discipline.md` & `03-mobile-accounting-ui.md`  
**Skill Penutup:** `pre-deploy-qa`

```text
Baca ARCHITECTURE.md dan patuhi seluruh aturan aktif di `.agent/rules/` (terutama `01-engineering-discipline.md` dan `03-mobile-accounting-ui.md`).

TUGAS (TASK 1 — Auth Guard & Pembersihan Mock State):
1. Tampilkan dulu rencana langkah kerja dan daftar file yang akan diubah sebelum mulai mengedit kode.
2. Audit seluruh kode frontend lalu hapus semua hardcoded mock data (Streak 14 Hari, Freeze 2, 2.840 XP, dan jam statis 13:45:00).
3. Implementasikan Auth Guard yang bersih: jika status user belum login (`session === null`), JANGAN render dashboard progres, bottom nav, maupun sidebar internal. Tampilkan halaman Landing/Login yang minimalis monokrom (dark-mode ready) dengan tombol Login.
4. Pastikan saat user baru pertama kali login, sistem menginisialisasi record user di database dengan nilai default valid (`xp: 0`, `streak: 0`, `freeze: 0`) dan merender data asli dari backend.
5. Jangan ubah fitur Keep List (PWA, tema monokrom, dual-navigation, Admin CMS Parser).

VERIFIKASI PENUTUP:
Setelah selesai mengedit dan menjalankan build, jalankan skill `pre-deploy-qa` khususnya untuk memeriksa Auth & Mock Leak Check dan Build Verification, lalu berikan ringkasan file yang diubah dan saran pesan git commit.
```

---

## TASK 2 (P0) — Implementasi RBAC Penuh (Frontend + Backend) & Pembersihan Navigasi
**Fokus Rules:** `01-engineering-discipline.md` & `02-security-and-gamification.md`  
**Skill Wajib:** `safe-schema-migration` + `pre-deploy-qa`

```text
Baca ARCHITECTURE.md dan patuhi seluruh aturan aktif di `.agent/rules/` (terutama `01-engineering-discipline.md` dan `02-security-and-gamification.md`). Gunakan skill `safe-schema-migration` untuk setiap perubahan skema database atau policy keamanan.

TUGAS (TASK 2 — RBAC Penuh & Pembersihan Navigasi Siswa):
1. Tampilkan dulu rencana perubahan file, skema database, dan aturan RLS/API sebelum mengedit kode.
2. Pastikan tabel profil user memiliki kolom `role` (`'student'` | `'admin'`, default wajib `'student'`) dan mekanisme assignment admin aman berbasis environment variable `ADMIN_EMAILS`.
3. Di UI navigasi: HAPUS 'Admin CMS' dari mobile bottom navigation bar sepenuhnya dan ganti slot ke-5 tersebut dengan menu 'Profil' (menampilkan ringkasan akun & progres bab siswa). Tampilkan tautan 'Admin CMS & Parser' HANYA di sidebar desktop atau halaman Profil ketika user terautentikasi memiliki `role === 'admin'`.
4. Lindungi rute `/admin` dengan route/middleware guard yang mengalihkan non-admin kembali ke Beranda.
5. Kunci seluruh API endpoint dan/atau Database RLS untuk operasi tulis/ubah/hapus materi, parser, dan bank soal agar hanya mengizinkan `role === 'admin'` dan mengembalikan HTTP 403 Forbidden untuk selain admin.

VERIFIKASI PENUTUP:
Setelah selesai, jalankan skill `pre-deploy-qa` untuk mengaudit RBAC Enforcement Check, Auth Check, dan Build Verification, lalu laporkan hasil PASS/FAIL beserta saran pesan git commit.
```

---

## TASK 3 (P1) — Migrasi Logika Gamifikasi, Anti-Cheat & Reset 00:00 WIB ke Server
**Fokus Rules:** `01-engineering-discipline.md` & `02-security-and-gamification.md`  
**Skill Wajib:** `safe-schema-migration` + `pre-deploy-qa`

```text
Baca ARCHITECTURE.md dan patuhi seluruh aturan aktif di `.agent/rules/` (terutama `02-security-and-gamification.md`). Gunakan skill `safe-schema-migration` saat menambahkan tabel atau constraint unik untuk percobaan kuis harian.

TUGAS (TASK 3 — Server-Side Quiz Grading, Anti-Cheat & Reset 00:00 WIB):
1. Tampilkan dulu rencana arsitektur endpoint, perubahan skema database, dan daftar file yang akan diubah sebelum menulis kode.
2. Audit API GET soal kuis: pastikan field kunci jawaban (`correctAnswer`) dan pembahasan (`explanation`) dihapus/difilter di server sebelum payload dikirim ke browser.
3. Buat/perbarui endpoint server `POST /api/quiz/submit` untuk menerima jawaban siswa, memvalidasinya dengan kunci jawaban di database, menghitung skor/XP, dan memperbarui Streak/Freeze secara atomik di sisi server, lalu mengembalikan skor + pembahasan ke klien.
4. Gunakan waktu server zona `Asia/Jakarta` (WIB / UTC+7) sebagai satu-satunya acuan tanggal kuis dan reset `00:00 WIB`. Tambahkan constraint unik `(user_id, quiz_date_wib)` agar siswa tidak bisa klaim XP kuis harian dua kali di hari yang sama.
5. Kirim `serverTime` dari backend agar timer countdown `Reset Kuis 00:00` di header disinkronkan dengan selisih waktu server, bukan jam lokal perangkat siswa.

VERIFIKASI PENUTUP:
Setelah selesai, jalankan skill `pre-deploy-qa` khususnya untuk memeriksa Quiz Anti-Cheat Check, Timezone & Idempotency Check, serta Build Verification, lalu laporkan hasil PASS/FAIL dan saran pesan git commit.
```

---

## TASK 4 (P1) — Optimasi Materi Mobile-First (HTML Parser + Adaptive Video + Mini-Kuis)
**Fokus Rules:** `01-engineering-discipline.md` & `03-mobile-accounting-ui.md`  
**Skill Wajib:** `accounting-content-pipeline` + `pre-deploy-qa`

```text
Baca ARCHITECTURE.md dan patuhi seluruh aturan aktif di `.agent/rules/` (terutama `03-mobile-accounting-ui.md`). Ikuti seluruh standar pada skill `accounting-content-pipeline` selama pengerjaan tugas ini.

TUGAS (TASK 4 — Optimasi Materi Akuntansi Mobile-First & Jembatan Latihan):
1. Tampilkan dulu rencana perubahan struktur modul, komponen renderer materi, dan Admin CMS Parser sebelum mengedit kode.
2. Perbarui Admin CMS Parser dan tampilan modul agar setiap materi menampilkan konten ringkasan terstruktur (Markdown/HTML responsif) sebagai tampilan utama di dalam aplikasi, sedangkan file PDF diposisikan sebagai tombol sekunder 'Unduh PDF / Cetak'.
3. Pastikan seluruh tabel akuntansi (jurnal umum, buku besar, neraca lajur) di dalam renderer materi dibungkus container `overflow-x-auto`, tidak merusak lebar viewport 360px, dan seluruh kolom nominal Rupiah/Debit/Kredit menggunakan `tabular-nums` serta rata kanan.
4. Untuk video penjelasan, gunakan komponen embed YouTube Unlisted (`youtube-nocookie.com`) dengan `loading="lazy"` dan rasio `aspect-video` responsif—jangan simpan file `.mp4` mentah di hosting statis.
5. Tambahkan tombol CTA 'Latihan Soal Topik Ini' di bagian akhir setiap halaman materi yang mengarah langsung ke halaman kuis dengan filter bab/topik terkait.

VERIFIKASI PENUTUP:
Setelah selesai, jalankan skill `pre-deploy-qa` khususnya untuk Mobile Accounting UI & Media Check dan Build Verification, lalu laporkan hasil PASS/FAIL beserta saran pesan git commit.
```

---

## TASK 5 (P2) — Performa Muat Awal, Skeleton Loader & PWA Offline Caching
**Fokus Rules:** `01-engineering-discipline.md` & `03-mobile-accounting-ui.md`  
**Skill Penutup:** `pre-deploy-qa`

```text
Baca ARCHITECTURE.md dan patuhi seluruh aturan aktif di `.agent/rules/` (terutama `01-engineering-discipline.md` dan `03-mobile-accounting-ui.md`).

TUGAS (TASK 5 — Skeleton Loader, Client Caching & PWA Offline Resilience):
1. Tampilkan dulu rencana perubahan komponen loading, strategi caching data, dan konfigurasi Service Worker sebelum mengedit kode.
2. Tambahkan komponen Skeleton Loader monokrom (selaras dengan dark mode) pada Beranda (kartu Streak/XP/Ringkasan), daftar Materi, dan Peringkat agar tidak pernah muncul layar kosong saat data sedang diambil.
3. Terapkan client-side caching (`stale-while-revalidate` via library yang sudah ada atau lightweight cache) pada fetch daftar materi dan leaderboard agar perpindahan antar menu terasa instan tanpa refetch berulang.
4. Konfigurasikan Service Worker PWA agar men-cache App Shell dan konten materi teks yang sudah pernah dibuka siswa sehingga tetap bisa dibaca saat sinyal sekolah terputus (offline), lengkap dengan indikator/banner kecil saat status browser offline.
5. Pastikan fitur `Pasang Aplikasi (PWA HP)` dan manifest tetap berfungsi normal.

VERIFIKASI PENUTUP:
Setelah selesai, jalankan skill `pre-deploy-qa` secara menyeluruh (semua 5 kategori audit) untuk memastikan aplikasi Club AKL siap di-deploy ke Vercel, lalu berikan laporan final PASS/FAIL dan saran pesan git commit.
```
