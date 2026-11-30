# Checklist & Urutan Rilis Produksi — Club AKL (Tahap A + Tahap B)

Dokumen ini mengatur urutan rilis **database**, **Edge Function**, dan **frontend** untuk migrasi baseline (`20261130070000`) serta pengerasan keamanan & aturan kuis (`20261130080500`).

> **PERINGATAN:** Signature RPC `save_quiz_draft_answers` dan `submit_daily_quiz` berubah menambah parameter wajib `p_attempt_id UUID` (dan menghapus overload lama 1-arg). Rilis database, Edge Function `quiz-api`, dan frontend **wajib dilakukan serentak di dalam satu jendela pemeliharaan singkat** agar sesi siswa tidak mengalami error signature.

---

## 0. Prasyarat & Verifikasi Lokal (Wajib Lulus Sebelum Rilis)

Jalankan dari direktori proyek (Docker Desktop aktif, tanpa `--remote`/`--linked`):

```powershell
# 1. Reset DB lokal (menerapkan baseline + migrasi Tahap B)
npx supabase db reset

# 2. Jalankan seluruh tes pgTAP via Docker (wajib pada DB lokal bersih / pasca db reset)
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
   - Tidak menyimpan fallback key/JWT maupun kata sandi literal di kode sumber; kredensial diambil saat runtime dari env atau `supabase status -o json`, dan kata sandi acak per sesi disinkronkan ulang via GoTrue Admin API lokal.
   - Endpoint `/__local/login` hanya menerima koneksi loopback (`127.0.0.1` / `::1`).
   - `/config.js` di-override di memori ke Supabase lokal, `/sw.js` di-override no-op di memori, dan `/api/quiz/*` diblokir (`403 LOCAL_REWRITE_BLOCKED`) agar rewrite `vercel.json` tidak pernah menyentuh produksi.

---

## 1. Backup Dump Penuh, Cek Wajib `question_bank >= 10` & Audit Baca-Saja (Produksi)

1. **Ambil Backup Dump Database Produksi (di luar Git / folder `_audit/` yang ter-ignore):**
   Simpan minimal 4 berkas dump sebelum melakukan perubahan apa pun di produksi (penting terutama bila proyek berada di paket tanpa snapshot/PITR otomatis):
   - `backup_schema.sql` (DDL skema `public` & `private`)
   - `backup_data.sql` (data tabel; **mengandung PII siswa — jangan pernah commit atau bagikan mentah**)
   - `backup_roles.sql` (konfigurasi role)
   - `backup_migration_history.sql` (isi tabel `supabase_migrations.schema_migrations`)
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

## 2. Rekonsiliasi Riwayat Migrasi Remote (`--linked` / `--remote`)

> **Catatan Versi Supabase CLI (`npx supabase --version`):**
> - Pada **Supabase CLI v2.x**, target remote memakai flag **`--linked`** (dan `--project-ref <PROJECT_REF>` untuk `functions deploy`).
> - Pada **Supabase CLI v3.x** (mis. `3.4.0`), cek `npx supabase migration repair --help` / `npx supabase functions deploy --help`; bila `--linked` / `--project-ref` diganti **`--remote`** / **`--remote=<PROJECT_REF>`**, gunakan padanannya.
> - **Status uji:** Seluruh perintah remote pada bagian ini **[BELUM DIUJI di remote]** (tidak dijalankan selama tahap persiapan lokal).

Remote produksi saat ini memiliki **11 versi migrasi historis** yang tidak lagi ada di `supabase/migrations/` lokal (sudah disatukan ke baseline `20261130070000`):
`20261114083711`, `20261114083911`, `20261115055156`, `20261129133815`, `20261129133855`, `20261129133917`, `20261129134842`, `20261129135355`, `20261129140055`, `20261129141205`, `20261129143244`.

1. **Periksa status tabel riwayat migrasi antara lokal dan remote:**
   ```powershell
   npx supabase migration list --linked
   # (CLI v3.x: npx supabase migration list --remote)
   ```
2. **Tandai 11 versi remote lama sebagai `reverted`** *(hanya menghapus catatan di `supabase_migrations.schema_migrations`; TIDAK mengubah DDL/data produksi)*:
   ```powershell
   npx supabase migration repair --status reverted 20261114083711 20261114083911 20261115055156 20261129133815 20261129133855 20261129133917 20261129134842 20261129135355 20261129140055 20261129141205 20261129143244 --linked
   # (CLI v3.x: ganti --linked menjadi --remote)
   ```
3. **Tandai baseline `20261130070000` sebagai `applied`** *(karena skema produksi sudah sesuai baseline — jangan mengeksekusi ulang DDL baseline)*:
   ```powershell
   npx supabase migration repair --status applied 20261130070000 --linked
   # (CLI v3.x: ganti --linked menjadi --remote)
   ```
4. **Verifikasi ulang bahwa HANYA `20261130080500` yang berstatus pending:**
   ```powershell
   npx supabase migration list --linked
   # (CLI v3.x: npx supabase migration list --remote)
   ```

### Perintah Membatalkan `migration repair` (Undo Sebelum `db push` Dijalankan)

Jika rilis dibatalkan sebelum `db push` atau terjadi kekeliruan pada tahap rekonsiliasi riwayat migrasi:

```powershell
# 1. Batalkan status applied untuk baseline 20261130070000
npx supabase migration repair --status reverted 20261130070000 --linked

# 2. Kembalikan 11 versi remote lama ke status applied
npx supabase migration repair --status applied 20261114083711 20261114083911 20261115055156 20261129133815 20261129133855 20261129133917 20261129134842 20261129135355 20261129140055 20261129141205 20261129143244 --linked

# 3. Verifikasi tabel riwayat kembali seperti semula
npx supabase migration list --linked
# (CLI v3.x: ganti --linked menjadi --remote pada ketiga perintah di atas)
```

> **Catatan:** `migration repair --status applied` mengembalikan nomor versi di `supabase_migrations.schema_migrations` tanpa kolom `statements`/`name` asli. Jika ingin mengembalikan isi kolom historis secara utuh, gunakan berkas dump `backup_migration_history.sql` dari Langkah 1 (**[BELUM DIUJI di remote]**).

---

## 3. Jendela Pemeliharaan (Maintenance Window: 5–10 Menit)

Pilih waktu sepi (pastikan tidak ada sesi kuis `in_progress` aktif: `SELECT COUNT(*) FROM public.quiz_attempts WHERE submitted_at IS NULL AND expires_at > NOW();` dan `question_bank >= 10` sudah terkonfirmasi):

1. **Dry-run migrasi database:**
   ```powershell
   npx supabase db push --linked --dry-run
   # (CLI v3.x: npx supabase db push --remote --dry-run)
   ```
   Pastikan **hanya** `20261130080500_quiz_and_rbac_hardening.sql` yang akan dieksekusi.
2. **Terapkan migrasi database Tahap B:**
   ```powershell
   npx supabase db push --linked
   # (CLI v3.x: npx supabase db push --remote)
   ```
   *(Migrasi ini juga otomatis menyesuaikan `users.avg_duration_sec` ke default `0` dan menghitung ulang rata-rata durasi sebenarnya dari `quiz_attempts` yang sudah disubmit.)*
3. **Deploy Edge Function `quiz-api`** (segera setelah `db push` selesai):
   ```powershell
   npx supabase functions deploy quiz-api --project-ref <PROJECT_REF>
   # (CLI v3.x: bila --project-ref tidak dikenali, gunakan --remote=<PROJECT_REF>)
   ```
4. **Deploy Frontend ke Produksi** (merge branch `fix/baseline-and-quiz-rbac-hardening` ke `main` / deploy Vercel):
   - Pastikan [config.js](../config.js) dan [vercel.json](../vercel.json) tetap mengarah ke proyek produksi yang benar.
   - Pastikan [.vercelignore](../.vercelignore) ikut ter-commit sehingga `scripts/`, `tests/`, `supabase/`, dan `_audit/` tidak pernah terunggah ke deploy produksi.
   - Pastikan versi cache bust `v9.2` pada `index.html`, `app.js`, dan `sw.js` ikut terdeploy agar browser siswa mengambil klien `attemptId` terbaru.

---

## 4. Verifikasi Pasca-Rilis

1. **Verifikasi ulang `question_bank >= 10` & paket hari ini lengkap:**
   ```sql
   SELECT COUNT(*) AS total_question_bank FROM public.question_bank;
   ```
2. **Cek `pg_cron` aktif:**
   ```sql
   SELECT jobid, jobname, schedule, command
   FROM cron.job
   WHERE jobname = 'reset-weekly-leaderboard-monday-wib';
   ```
3. **Cek RLS eksplisit & keamanan `practice_questions`:**
   ```sql
   SELECT relname, relrowsecurity
   FROM pg_class
   WHERE relnamespace = 'public'::regnamespace
     AND relname = 'practice_questions';
   -- Harus relrowsecurity = true dan COUNT(*) = 0 (soal question_bank tetap utuh)
   ```
4. **Uji fungsional ringan:**
   - Buka halaman Kuis Harian sebelum menekan Mulai: pastikan `GET /api/quiz/daily?autostart=false` mengembalikan `status: "idle"`, `questions: []`, dan `package.question_count: 10`.
   - Pastikan bilah login lokal (`/__local_dev_auth.js`) **tidak ada** di halaman produksi.
   - Login sebagai Admin -> Tab 4 (`Keamanan Admin & Siswa`): pastikan daftar siswa tampil (RLS `private.is_admin()` berjalan) dan tombol toggle Tim Lomba bekerja.
   - Uji Admin mempublikasikan 1 soal latihan ke `practice_questions` dengan `topic_id` valid dan pastikan soal tanpa kunci ditolak.

---

## 5. Rencana Rollback Realistis Tanpa Snapshot (Per Titik Gagal & Pemulihan dari Dump)

Karena proyek pada paket standar/gratis umumnya **tidak memiliki PITR / snapshot instan**, rollback mengandalkan kombinasi: (a) pembatalan riwayat migrasi, (b) roll-forward/re-deploy kode sebelumnya, dan (c) pemulihan terarah dari 4 berkas dump Langkah 1 (`backup_schema.sql`, `backup_data.sql`, `backup_roles.sql`, `backup_migration_history.sql`).

### Ringkasan Status Pengujian Prosedur Rollback

| Prosedur / Komponen | Status Pengujian | Catatan Hasil |
| :--- | :--- | :--- |
| Gladi bersih lokal: baseline -> muat `backup_data.sql` (`supabase_admin`) -> migrasi `20261130080500` (`postgres`) | **SUDAH DIUJI LOKAL (LULUS)** | Exit 0; 0 error migrasi; jumlah baris terjaga utuh. |
| Muat `backup_data.sql` mentah memakai role `postgres` (`-v ON_ERROR_STOP=1`) | **SUDAH DIUJI LOKAL (GAGAL DI `storage.buckets_vectors`)** | `ERROR: permission denied for table buckets_vectors` (role `postgres` bukan pemilik tabel sistem Storage tersebut). |
| Perintah `migration repair` & pembatalannya di remote | **BELUM DIUJI** | Belum dijalankan terhadap produksi. |
| Rollback `quiz-api` & Vercel ke commit pra-Tahap B | **BELUM DIUJI** | Prosedur standar Git + Vercel Instant Rollback. |
| Rollback DB in-place dari `backup_schema.sql` + `backup_data.sql` (Opsi E1) | **BELUM DIUJI** | Wajib diverifikasi di proyek uji/lokal bila akan dipakai. |
| Pemulihan DB penuh terfilter dari dump ke proyek/DB baru (Opsi E2) | **BELUM DIUJI** | Wajib menyaring tabel sistem `storage.*` yang tidak dimiliki `postgres`. |

### Langkah Penanganan Per Titik Gagal

#### Titik Gagal A — Gagal pada Bagian 2 (`migration repair`, sebelum `db push`)
- **Dampak:** Skema, data, Edge Function, dan frontend produksi **belum tersentuh**.
- **Tindakan:**
  1. Hentikan proses rilis (jangan lanjut ke `db push`).
  2. Jalankan blok **Perintah Membatalkan `migration repair`** di Bagian 2.
  3. Pastikan `npx supabase migration list --linked` kembali cocok dengan kondisi awal.
- **Status uji:** **[BELUM DIUJI di remote]**.

#### Titik Gagal B — Gagal pada Bagian 3 Langkah 2 (`npx supabase db push`)
- **Dampak:** `db push` mengeksekusi berkas migrasi dalam transaksi sehingga kegagalan SQL biasanya membatalkan perubahan DDL secara atomik, namun status aktual tetap wajib diverifikasi.
- **Tindakan:**
  1. Jangan deploy Edge Function maupun frontend.
  2. Periksa di SQL Editor produksi apakah objek baru sempat tercipta:
     ```sql
     SELECT to_regclass('public.practice_questions') AS has_practice_table,
            EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                    WHERE n.nspname = 'public' AND p.proname = 'submit_daily_quiz'
                      AND pg_get_function_identity_arguments(p.oid) = 'p_attempt_id uuid, p_answers jsonb') AS has_new_submit,
            EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20261130080500') AS has_mig_row;
     ```
  3. Jika seluruh nilai `false`/`NULL`: jalankan pembatalan `migration repair` (Titik Gagal A) dan tunda rilis.
  4. Jika ada perubahan parsial yang telanjur masuk: jalankan **Prosedur Pemulihan dari Dump (Titik Gagal E)**.
- **Status uji:** Jalur sukses `20261130080500` **SUDAH DIUJI LOKAL**; pemulihan gagal parsial **[BELUM DIUJI]**.

#### Titik Gagal C — `db push` Sukses, tetapi Deploy Edge Function `quiz-api` Gagal
- **Dampak (KRITIS):** Overload lama 1-arg `submit_daily_quiz(jsonb)` dan `save_quiz_draft_answers(jsonb)` sudah dihapus di DB, sedangkan Edge Function produksi lama masih memanggil signature 1-arg -> pengiriman kuis akan gagal sampai diselaraskan.
- **Tindakan (Utamakan Roll-Forward):**
  1. Jangan deploy frontend dulu.
  2. Segera perbaiki kendala CLI/autentikasi (mis. `npx supabase login`) lalu ulangi:
     ```powershell
     npx supabase functions deploy quiz-api --project-ref <PROJECT_REF> --use-api
     # (CLI v3.x: ganti --project-ref <PROJECT_REF> menjadi --remote=<PROJECT_REF>)
     ```
  3. **Hanya jika** deploy Function tetap gagal melewati batas jendela pemeliharaan (> 10–15 menit) dan layanan harus dikembalikan ke versi lama: jalankan **Prosedur Pemulihan dari Dump (Titik Gagal E)** untuk mengembalikan fungsi & signature 1-arg pra-Tahap B.
- **Status uji:** **[BELUM DIUJI]**.

#### Titik Gagal D — `db push` & `quiz-api` Sukses, tetapi Deploy Frontend (Vercel) Gagal / Rusak
- **Dampak:** Frontend produksi lama belum mengirim `attemptId` sehingga panggilan ke `quiz-api` baru akan mengembalikan `400 SESSION_NOT_STARTED`.
- **Tindakan:**
  1. **Pilihan tercepat (Roll-Forward):** Perbaiki kesalahan deploy Vercel (cek log build & pastikan tidak ada konflik merge) lalu deploy ulang frontend dari commit Tahap B.
  2. **Pilihan mundur total (Rollback 3 Lapis — wajib serentak!):**
     - **Lapis 1 (Frontend):** Lakukan **Instant Rollback** di Vercel Dashboard ke deployment produksi sebelum rilis.
     - **Lapis 2 (Edge Function):** Dari worktree/folder bersih pada commit pra-Tahap B (`a0d5fdd` atau `462ba81`), deploy ulang `quiz-api` versi lama:
       ```powershell
       npx supabase functions deploy quiz-api --project-ref <PROJECT_REF>
       ```
     - **Lapis 3 (Database):** Jalankan **Prosedur Pemulihan dari Dump (Titik Gagal E)** agar signature RPC 1-arg & policy pra-Tahap B pulih.
- **Status uji:** **[BELUM DIUJI]**.

#### Titik Gagal E — Pemulihan Database dari File Dump Tanpa Snapshot (`backup_schema.sql` + `backup_data.sql`)

> **TEMUAN PENTING DARI GLADI BERSIH LOKAL:**
> Di Supabase Cloud, koneksi `psql` menggunakan role **`postgres`** (bukan superuser `supabase_admin`). Pada gladi bersih lokal, menjalankan `psql -U postgres -v ON_ERROR_STOP=1 -f backup_data.sql` **GAGAL** dengan `ERROR: permission denied for table buckets_vectors` karena tabel sistem `storage.buckets_vectors` bukan milik `postgres`. **Jangan pernah menjalankan `DROP SCHEMA auth/storage CASCADE` atau memuat blok `COPY "storage".*` mentah memakai role `postgres` di produksi!**

##### Opsi E1 — Rollback In-Place Skema, Fungsi, Policy, & Grant Aplikasi (Disarankan jika data baru belum korup) — **[BELUM DIUJI]**
1. Pastikan Frontend & Edge Function sudah/sedang dikembalikan ke versi pra-Tahap B agar tidak ada tulis paralel.
2. Di SQL Editor produksi (atau `psql` ke URL DB produksi di dalam transaksi `BEGIN; ... COMMIT;`), cabut objek baru yang hanya ada di `20261130080500`:
   ```sql
   -- 1. Hentikan jadwal pg_cron yang ditambahkan Tahap B
   SELECT cron.unschedule(jobid)
   FROM cron.job
   WHERE jobname = 'reset-weekly-leaderboard-monday-wib';

   -- 2. Hapus objek baru khusus Tahap B (pastikan practice_questions masih kosong/terbackup)
   DROP TABLE IF EXISTS public.practice_questions;
   DROP FUNCTION IF EXISTS public.admin_set_competition_team(UUID, BOOLEAN);
   DROP FUNCTION IF EXISTS public.effective_active_streak(INTEGER, DATE, INTEGER, DATE);
   DROP FUNCTION IF EXISTS public.save_quiz_draft_answers(UUID, JSONB);
   DROP FUNCTION IF EXISTS public.submit_daily_quiz(UUID, JSONB);

   -- 3. Kembalikan default kolom avg_duration_sec ke nilai pra-Tahap B
   ALTER TABLE public.users ALTER COLUMN avg_duration_sec SET DEFAULT 420;
   ```
3. Ambil bagian fungsi (`CREATE OR REPLACE FUNCTION`), policy (`DROP/CREATE POLICY`), serta `GRANT`/`REVOKE`/`ALTER DEFAULT PRIVILEGES` dari berkas **`_audit/backup_schema.sql`** (termasuk overload 1-arg `save_quiz_draft_answers(jsonb)` dan `submit_daily_quiz(jsonb)`, serta `submit_topic_practice(uuid[], jsonb)`) lalu terapkan ulang.
4. *(Hanya bila nilai data tabel `public.*` — seperti `avg_duration_sec` — wajib dikembalikan persis ke titik pra-rilis)*:
   - Ekstrak **hanya** blok `COPY "private"."admin_emails"` dan `COPY "public".*` dari `_audit/backup_data.sql` (buang blok `COPY "auth".*` dan `COPY "storage".*`).
   - Dalam satu transaksi, `TRUNCATE` tabel `public.*` & `private.admin_emails` (tanpa menyentuh `auth.users`), muat blok `COPY` tersebut dengan `SET session_replication_role = replica;` (atau pastikan trigger tidak menggandakan baris), lalu `COMMIT`.
5. Kembalikan riwayat migrasi remote:
   ```powershell
   npx supabase migration repair --status reverted 20261130080500 20261130070000 --linked
   npx supabase migration repair --status applied 20261114083711 20261114083911 20261115055156 20261129133815 20261129133855 20261129133917 20261129134842 20261129135355 20261129140055 20261129141205 20261129143244 --linked
   # (CLI v3.x: ganti --linked menjadi --remote)
   ```
   *(Atau pulihkan isi lengkap tabel `supabase_migrations.schema_migrations` dari `_audit/backup_migration_history.sql` bila diperlukan.)*

##### Opsi E2 — Pemulihan dari Dump ke Proyek/Database Supabase Baru (Darurat jika DB utama rusak berat) — **[BELUM DIUJI]**
1. Buat proyek Supabase baru (atau reset proyek target) dengan versi Postgres mayor yang sama (`17`).
2. Terapkan hanya DDL skema aplikasi (`private` & `public`) + trigger `on_auth_user_created` dari `_audit/backup_schema.sql` (jangan mengeksekusi ulang ekstensi/skema sistem yang sudah dibuat Supabase).
3. Saring `_audit/backup_data.sql` sebelum dijalankan lewat `psql -U postgres`:
   - **Hapus seluruh blok `COPY "storage".*`** yang kosong atau memicu `permission denied` (khususnya `storage.buckets_vectors`).
   - Muat `auth.*`, `private.*`, dan `public.*` dengan `-v ON_ERROR_STOP=1` (jika `auth.*` memiliki perbedaan kolom antar versi GoTrue, sesuaikan kolom `COPY` atau migrasikan hanya tabel aplikasi + re-link `auth.users`).
4. Terapkan `_audit/backup_roles.sql` dan `_audit/backup_migration_history.sql`.
5. Arahkan env/config aplikasi dan Edge Functions ke proyek pemulihan tersebut serta lakukan verifikasi login, kuis, dan leaderboard.
