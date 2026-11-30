# Checklist & Urutan Rilis Produksi — Club AKL (Tahap A + Tahap B)

Dokumen ini mengatur urutan rilis **database**, **Edge Function**, dan **frontend** untuk migrasi baseline (`20261130070000`) serta pengerasan keamanan & aturan kuis (`20261130080500`).

> **PERINGATAN:** Signature RPC `save_quiz_draft_answers` dan `submit_daily_quiz` berubah menambah parameter wajib `p_attempt_id UUID` (dan menghapus overload lama 1-arg). Rilis database, Edge Function `quiz-api`, dan frontend **wajib dilakukan serentak di dalam satu jendela pemeliharaan singkat** agar sesi siswa tidak mengalami error signature.

---

## 0. Prasyarat & Verifikasi Lokal (Wajib Lulus Sebelum Rilis)

Jalankan dari direktori proyek (Docker Desktop aktif, tanpa `--remote`/`--linked`):

```powershell
# 1. Reset DB lokal (menerapkan baseline + migrasi Tahap B)
npx supabase db reset

# 2. Jalankan seluruh tes pgTAP via Docker
npx supabase test db

# 3. Jalankan uji integrasi lokal (HTTP/REST/Auth/Edge Function, submit paralel, parser, local dev login)
node tests/integration_local.test.mjs

# 4. Uji frontend manual hanya terhadap Supabase lokal (tanpa mengubah config.js / vercel.json)
node scripts/serve-local.mjs
```

### Cara Login Siswa & Admin di Browser Lokal (Hanya Aktif Lokal, Tidak Ikut ke Produksi)

1. Pastikan stack Supabase Docker lokal aktif (`npx supabase start` atau `npx supabase db reset`).
2. Jalankan server frontend lokal:
   ```powershell
   node scripts/serve-local.mjs
   ```
3. Buka **`http://127.0.0.1:4173`** di browser.
4. Di sudut kanan bawah muncul bilah **`LOKAL ONLY`** *(disuntikkan di memori oleh `scripts/serve-local.mjs`; tidak ada di `index.html`/`app.js` produksi dan seluruh folder `scripts/` diabaikan `.vercelignore`)*:
   - Klik **`Login Siswa Lokal`** untuk otomatis membuat/masuk sebagai `siswa-local@example.invalid` (JWT lokal asli dari GoTrue `127.0.0.1:25421`, role `student`).
   - Klik **`Login Admin Lokal`** untuk otomatis mendaftarkan `admin-local@example.invalid` ke `private.admin_emails`, menerbitkan JWT lokal asli dengan role `admin`, dan membuka `/admin`.
   - Klik **`Logout`** untuk menghapus sesi lokal dan kembali ke halaman tamu.
5. Guard otomatis pada `scripts/serve-local.mjs`:
   - Menolak berjalan bila `NODE_ENV=production` atau `VERCEL` terdeteksi, atau bila target Supabase bukan `127.0.0.1`/`localhost`.
   - Endpoint `/__local/login` hanya menerima koneksi loopback (`127.0.0.1` / `::1`).
   - `/config.js` di-override di memori ke Supabase lokal dan `/api/quiz/*` diblokir (`403 LOCAL_REWRITE_BLOCKED`) agar rewrite `vercel.json` tidak pernah menyentuh produksi.

---

## 1. Backup Penuh, Cek Wajib `question_bank >= 10` & Audit Baca-Saja (Produksi)

1. **Ambil Backup Database Produksi** melalui Supabase Dashboard (`Database -> Backups`) atau dump baca-saja ke lokasi aman di luar repositori Git.
2. **SYARAT WAJIB (BLOCKING GATE) — Cek `question_bank >= 10` sebelum migrasi `20261130080500`**:
   Migrasi `20261130080500` mewajibkan bank soal kuis harian memiliki minimal **10 soal valid** dan menolak membentuk paket parsial (`INSUFFICIENT_QUESTION_BANK`). Jalankan query baca-saja berikut pada database produksi **sebelum `db push`**:
   ```sql
   -- Cek jumlah total soal & soal berkunci valid (A-E) di question_bank
   SELECT
     COUNT(*) AS total_question_bank,
     COUNT(*) FILTER (WHERE TRIM(correct_option) IN ('A','B','C','D','E')) AS valid_key_count,
     (COUNT(*) >= 10 AND COUNT(*) = COUNT(*) FILTER (WHERE TRIM(correct_option) IN ('A','B','C','D','E'))) AS ready_for_phase_b
   FROM public.question_bank;

   -- Cek juga apakah paket hari ini (WIB) sudah terlanjur terbentuk dengan < 10 item parsial
   SELECT
     dq.id,
     dq.quiz_date,
     COUNT(dqi.question_id) AS item_count,
     (COUNT(dqi.question_id) >= 10) AS today_package_complete
   FROM public.daily_quizzes dq
   LEFT JOIN public.daily_quiz_items dqi ON dqi.daily_quiz_id = dq.id
   WHERE dq.quiz_date = (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE
   GROUP BY dq.id, dq.quiz_date;
   ```
   - **Kriteria lolos:** `total_question_bank >= 10`, `ready_for_phase_b = true`, dan bila paket hari ini sudah ada maka `item_count >= 10`.
   - **Jika `total_question_bank < 10`:** **BERHENTI (tunda rilis DB)**. Tambahkan soal berkunci valid (A–E) ke `public.question_bank` lewat Admin CMS hingga minimal 10 soal terlebih dahulu, lalu ulangi pemeriksaan di atas.
3. **Audit baca-saja XP/modul tidak sah, anomali attempt, dan status Tim Lomba**:
   ```sql
   -- A) Klaim modul tidak cocok dengan ID learning_modules terbit
   SELECT ump.user_id, u.email, u.full_name, ump.module_slug, ump.xp_awarded, ump.completed_at
   FROM public.user_module_progress ump
   LEFT JOIN public.learning_modules lm
     ON lm.id = ump.module_slug AND lm.is_published = TRUE
   JOIN public.users u ON u.id = ump.user_id
   WHERE lm.id IS NULL
   ORDER BY ump.completed_at DESC;

   -- B) Selisih total_xp user terhadap akumulasi kuis + modul terbit
   WITH quiz_xp AS (
     SELECT user_id, COALESCE(SUM(xp_earned), 0) AS sum_quiz_xp
     FROM public.quiz_attempts
     WHERE submitted_at IS NOT NULL
     GROUP BY user_id
   ),
   valid_mod_xp AS (
     SELECT ump.user_id, COALESCE(SUM(ump.xp_awarded), 0) AS sum_valid_mod_xp
     FROM public.user_module_progress ump
     JOIN public.learning_modules lm
       ON lm.id = ump.module_slug AND lm.is_published = TRUE
     GROUP BY ump.user_id
   )
   SELECT
     u.id, u.email, u.full_name, u.total_xp,
     COALESCE(q.sum_quiz_xp, 0) AS quiz_xp,
     COALESCE(m.sum_valid_mod_xp, 0) AS valid_mod_xp,
     u.total_xp - (COALESCE(q.sum_quiz_xp, 0) + COALESCE(m.sum_valid_mod_xp, 0)) AS xp_discrepancy
   FROM public.users u
   LEFT JOIN quiz_xp q ON q.user_id = u.id
   LEFT JOIN valid_mod_xp m ON m.user_id = u.id
   WHERE u.role = 'student'
     AND u.total_xp <> (COALESCE(q.sum_quiz_xp, 0) + COALESCE(m.sum_valid_mod_xp, 0))
   ORDER BY xp_discrepancy DESC;

   -- C) Anomali quiz_attempts (terlambat > +15s atau durasi tidak wajar)
   SELECT qa.id, u.email, qa.quiz_date_wib, qa.started_at, qa.expires_at, qa.submitted_at,
          qa.score, qa.xp_earned, qa.duration_used_sec,
          EXTRACT(EPOCH FROM (qa.submitted_at - qa.expires_at))::INT AS sec_after_expiry
   FROM public.quiz_attempts qa
   JOIN public.users u ON u.id = qa.user_id
   WHERE qa.submitted_at IS NOT NULL
     AND (qa.submitted_at > qa.expires_at + INTERVAL '15 seconds'
          OR qa.duration_used_sec < 10
          OR qa.submitted_at < qa.started_at)
   ORDER BY qa.submitted_at DESC;

   -- D) Audit daftar siswa berstatus is_competition_team = true
   SELECT id, email, full_name, grade, nis, total_xp, weekly_xp
   FROM public.users
   WHERE role = 'student' AND is_competition_team = TRUE
   ORDER BY grade, full_name;
   ```

---

## 2. Rekonsiliasi Riwayat Migrasi Remote (`--linked`)

> **Catatan Versi Supabase CLI:**
> - Pada **Supabase CLI v2.x**, target remote memakai flag **`--linked`**.
> - Pada **Supabase CLI v3.x** (mis. `3.4.0`), cek `supabase migration list --help`; bila flag `--linked` sudah diganti `--remote`, gunakan `--remote` sebagai padanannya.

1. Periksa status tabel riwayat migrasi antara lokal dan proyek produksi yang terhubung:
   ```powershell
   supabase migration list --linked
   ```
2. Tandai baseline `20261130070000` sebagai **sudah diterapkan** di remote (karena skema produksi sudah sesuai baseline — **jangan** mengeksekusi ulang DDL baseline):
   ```powershell
   supabase migration repair --status applied 20261130070000 --linked
   ```
   *(Jika pada output langkah 1 masih terdapat versi migrasi lama `002..005` yang tercatat di remote namun kini diarsipkan, evaluasi apakah perlu ditandai `reverted` atau dibiarkan sesuai kebijakan riwayat sebelum `db push`.)*
3. Verifikasi ulang bahwa **hanya** `20261130080500` yang berstatus pending:
   ```powershell
   supabase migration list --linked
   ```

---

## 3. Jendela Pemeliharaan (Maintenance Window: 5–10 Menit)

Pilih waktu sepi (pastikan tidak ada sesi kuis `in_progress` aktif: `SELECT COUNT(*) FROM public.quiz_attempts WHERE submitted_at IS NULL AND expires_at > NOW();` dan `question_bank >= 10` sudah terkonfirmasi):

1. **Dry-run migrasi database**:
   ```powershell
   supabase db push --linked --dry-run
   ```
   Pastikan hanya `20261130080500_quiz_and_rbac_hardening.sql` yang akan dieksekusi.
2. **Terapkan migrasi database Tahap B**:
   ```powershell
   supabase db push --linked
   ```
   *(Migrasi ini juga otomatis menyesuaikan `users.avg_duration_sec` ke default `0` dan menghitung ulang rata-rata durasi sebenarnya dari `quiz_attempts` yang sudah disubmit.)*
3. **Deploy Edge Function `quiz-api`** (segera setelah `db push` selesai):
   ```powershell
   supabase functions deploy quiz-api
   ```
4. **Deploy Frontend ke Produksi** (merge branch `fix/baseline-and-quiz-rbac-hardening` ke `main` / deploy Vercel):
   - Pastikan [config.js](../config.js) dan [vercel.json](../vercel.json) tetap mengarah ke proyek produksi yang benar.
   - Pastikan [.vercelignore](../.vercelignore) ikut ter-commit sehingga `scripts/`, `tests/`, `supabase/`, dan `_audit/` tidak pernah terunggah ke deploy produksi.
   - Pastikan versi cache bust `v9.2` pada `index.html`, `app.js`, dan `sw.js` ikut terdeploy agar browser siswa mengambil klien `attemptId` terbaru.

---

## 4. Verifikasi Pasca-Rilis

1. **Verifikasi ulang `question_bank >= 10` & paket hari ini lengkap**:
   ```sql
   SELECT COUNT(*) AS total_question_bank FROM public.question_bank;
   ```
2. **Cek `pg_cron` aktif**:
   ```sql
   SELECT jobid, jobname, schedule, command
   FROM cron.job
   WHERE jobname = 'reset-weekly-leaderboard-monday-wib';
   ```
3. **Cek RLS eksplisit & keamanan `practice_questions`**:
   ```sql
   SELECT relname, relrowsecurity
   FROM pg_class
   WHERE relnamespace = 'public'::regnamespace
     AND relname = 'practice_questions';
   -- Harus relrowsecurity = true dan COUNT(*) = 0 (soal question_bank tetap utuh)
   ```
4. **Uji fungsional ringan**:
   - Buka halaman Kuis Harian sebelum menekan Mulai: pastikan `GET /api/quiz/daily?autostart=false` mengembalikan `status: "idle"`, `questions: []`, dan `package.question_count: 10`.
   - Pastikan bilah login lokal (`/__local_dev_auth.js`) **tidak ada** di halaman produksi.
   - Login sebagai Admin -> Tab 4 (`Keamanan Admin & Siswa`): pastikan daftar siswa tampil (RLS `private.is_admin()` berjalan) dan tombol toggle Tim Lomba bekerja.
   - Uji Admin mempublikasikan 1 soal latihan ke `practice_questions` dengan `topic_id` valid dan pastikan soal tanpa kunci ditolak.

---

## 5. Rencana Rollback Darurat

Jika ditemukan kendala kritis selama jendela pemeliharaan:
1. Rollback deployment Vercel ke versi sebelumnya dan re-deploy versi sebelumnya dari Edge Function `quiz-api`.
2. Restore database produksi dari snapshot backup Langkah 1 (atau jalankan migrasi kompensasi baru — jangan pernah mengedit migrasi yang sudah diterapkan).
