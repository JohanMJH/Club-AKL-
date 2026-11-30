# Club AKL — Portal Belajar & Kuis Harian Akuntansi SMK PL Tarcisius

Portal pembelajaran digital khusus siswa **Program Keahlian Akuntansi dan Keuangan Lembaga (AKL) — SMK PL Tarcisius**, menyediakan materi per bab, latihan soal bab, kuis harian, dan papan peringkat secara gratis untuk siswa.

---

## Fitur Utama

1. **Autentikasi Google & Profil Siswa**
   - Login dengan akun Google untuk siswa dan pengajar/admin.
   - Pengisian data akun awal siswa (Nama Lengkap, Kelas `X` / `XI` / `XII`, dan NIS) serta status keanggotaan (`Siswa Reguler` / `Tim Lomba`) yang dikelola oleh admin.

2. **Materi Belajar Per Bab**
   - Materi disusun berurutan (`Bab 1`, `Bab 2`, dst.) dengan tampilan baca ringkasan & tabel jurnal yang ramah layar ponsel, video pembahasan YouTube, serta tombol buka/unduh PDF jika bab memiliki tautan PDF asli.
   - Penandaan bab selesai memberikan `+20 XP` satu kali per bab.
   - Latihan soal khusus per bab dari bank soal latihan terpisah.

3. **Kuis Harian**
   - Paket soal seragam harian (reset otomatis pukul `00:00 WIB`) dengan satu percobaan untuk tiap kuis harian. Sesi yang dimulai sebelum `00:00 WIB` tetap boleh diselesaikan sesuai sisa waktunya.
   - Timer berjalan terus selama sesi berlangsung. Jawaban tersimpan otomatis dan dikumpulkan saat aplikasi terbuka jika waktu habis.
   - Kunci jawaban serta pembahasan langkah demi langkah terbuka setelah kuis dikumpulkan.

4. **XP, Streak Harian & Papan Peringkat**
   - **XP Kuis Harian** diberikan jika minimal 1 soal terjawab (A–E): `+100 XP` dasar, `+15 XP` per jawaban benar, `+50 XP` bonus nilai sempurna (100%), dan `+25 XP` bonus kecepatan jika selesai kurang dari separuh durasi dengan minimal 60% jawaban benar (dibulatkan ke atas) serta bukan penilaian dari draf karena terlambat.
   - **Streak Harian (+1)** dihitung jika semua soal paket terjawab (A–E). Cadangan **Streak Freeze** didapat otomatis setiap kelipatan 7 hari beruntun dan terpakai otomatis saat bolong 1 hari.
   - Papan peringkat mingguan (reset Senin `00:00 WIB`) dan sepanjang waktu, dengan filter per kelas serta Tim Lomba.

5. **Panel Admin**
   - Unggah dokumen soal (`.pdf`, `.docx`, `.txt`, `.csv`, `.json`) atau input manual ke Bank Soal Kuis Harian maupun Latihan Bab.
   - Pantau status bank soal dan riwayat paket kuis harian dari database.
   - Kelola daftar bab materi, status Tim Lomba siswa, serta tindakan sensitif reset papan peringkat dengan konfirmasi eksplisit.

6. **Tampilan Monokrom, Mode Gelap & PWA**
   - Mendukung Mode Terang / Gelap, angka akuntansi sejajar (`tabular-nums`), sidebar desktop (`>= 1024px`), navigasi bawah seluler (`< 1024px`), serta dukungan PWA (`manifest.webmanifest` & `sw.js`).

---

## Struktur Direktori Proyek

- `index.html` — Kerangka antarmuka aplikasi (Beranda, Materi, Kuis Harian, Peringkat, Profil, dan Panel Admin).
- `styles.css` — Gaya visual Monokrom + aksen semantik, Mode Gelap, tabel jurnal `tabular-nums`, dan tata letak responsif.
- `data.js` — Struktur awal data klien (seluruh materi, soal, dan peringkat dimuat dari Supabase).
- `app.js` — Logika tampilan, navigasi, pembaca materi, kuis harian, papan peringkat, dan Panel Admin.
- `manifest.webmanifest` & `sw.js` — Konfigurasi pemasangan aplikasi di HP (PWA) dan cache offline materi.
- `supabase/` — Migration skema PostgreSQL, Edge Functions (`quiz-api`, `google-auth-exchange`), dan tes pgTAP.
- `tests/` & `scripts/` — Pengujian integrasi lokal dan server pengembangan lokal.
- `assets/` — Logo resmi Akuntansi SMK PL Tarcisius (`logo-akl.png`, `logo-akl.svg`).
