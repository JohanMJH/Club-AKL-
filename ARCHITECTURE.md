# ARCHITECTURE.md - Club AKL (SMK PL Tarcisius)

> **Instruksi untuk AI AntiGravity:** Baca dokumen ini sebelum memodifikasi struktur folder, skema database, autentikasi, atau API. Seluruh detail di bawah mencerminkan arsitektur produksi aktual repositori ini.

## 1. Ringkasan Produk
- **Nama Aplikasi:** Club AKL - Portal Belajar & Kuis Harian Akuntansi SMK PL Tarcisius
- **URL Produksi:** `https://clubakl.vercel.app/`
- **Repositori GitHub:** `https://github.com/JohanMJH/Club-AKL-.git` (branch `main`)
- **Target Pengguna:** Siswa SMK jurusan AKL (Kelas X, XI, XII & persiapan LKS/Olimpiade Akuntansi) + Admin/Pengajar.
- **Keep List (Jangan Rusak):**
  1. PWA installable (`Pasang Aplikasi (PWA HP)`) & offline-ready shell (`manifest.webmanifest` + `sw.js`)
  2. Tema minimalis monokrom dengan dukungan dark mode (`data-theme="light" | "dark"`)
  3. Dual-navigation (Sidebar Desktop + Bottom Navigation Bar Mobile)
  4. Habit loop harian (Kuis Harian, Reset `00:00 WIB`, Streak + Freeze, XP, Peringkat)
  5. Integrasi `Admin CMS & Parser` (PDF via `pdf.js` & Word `.docx` via `mammoth.js`)

## 2. Tech Stack Aktual
- **Framework Frontend:** Vanilla HTML5 + Modern ES6+ JavaScript SPA (`index.html`, `app.js`, `data.js`, `config.js`) tanpa bundler berat — ringan untuk smartphone Android kelas menengah.
- **Styling & UI:** Custom CSS Design System (`styles.css`) — Monochrome Editorial + Semantic Emerald/Amber/Danger tokens, Dark Mode, Container/Media Queries, `tabular-nums`, dan SVG Icons inline.
- **Backend / API Layer:** Supabase Data API (PostgREST) + PostgreSQL RPC Functions (`SECURITY DEFINER` terisolasi dengan pengecekan `auth.uid()` dan `search_path = ''`) + Row Level Security (RLS).
- **Database:** Supabase PostgreSQL 17 (`wzcskgqsxgpcqddvaule`, Region `ap-southeast-1` Singapore).
- **Autentikasi:** Google OAuth 2.0 via Google Identity Services (`signInWithIdToken` ke Supabase Auth) dan fallback `supabase.auth.signInWithOAuth({ provider: 'google' })` sehingga setiap request database membawa JWT Supabase (`auth.uid()`).
- **File Parsing & Dokumen:** Client-side `pdf.js` & `mammoth.js` untuk ekstraksi soal/materi ke Markdown terstruktur di database; unduhan PDF sekunder dihasilkan/ditautkan dari metadata modul.
- **Hosting & Deployment:** Vercel Static Hosting + SPA Rewrites (`vercel.json`).

## 3. Peta Direktori Penting
```text
/
├── .agent/
│   ├── rules/
│   │   ├── 01-engineering-discipline.md
│   │   ├── 02-security-and-gamification.md
│   │   └── 03-mobile-accounting-ui.md
│   └── skills/
│       ├── accounting-content-pipeline/SKILL.md
│       ├── pre-deploy-qa/SKILL.md
│       └── safe-schema-migration/SKILL.md
├── assets/                   # Logo resmi & ilustrasi arsitektur
├── docs/                     # Dokumentasi evaluasi & referensi prompt
├── supabase/
│   ├── schema.sql            # Baseline skema database
│   └── migrations/           # Migrasi SQL aditif (RBAC, Server Quiz, Materi)
├── index.html                # App Shell, Auth Gate container, Dual-Navigation
├── styles.css                # Monochrome Design System, Mobile-First & Skeleton
├── config.js                 # Konfigurasi publik (Supabase URL, Publishable Key, Google Client ID)
├── data.js                   # Katalog materi baseline (TANPA kunci jawaban kuis maupun data dummy user)
├── app.js                    # Engine SPA: Auth, RBAC, Materi Markdown, Server Quiz RPC, Admin CMS, SWR Cache
├── manifest.webmanifest      # Konfigurasi PWA Installable
├── sw.js                     # Service Worker (App Shell + Stale-While-Revalidate Offline)
├── vercel.json               # Header keamanan, cache control, dan SPA route rewrites (/admin, dll.)
└── ARCHITECTURE.md           # Dokumen arsitektur ini
```

## 4. Skema Database Inti (Target Produksi Supabase)
- **`private.admin_emails`:** Whitelist email admin di skema privat (tidak terekspos ke Data API publik) — menggantikan environment variable server pada arsitektur static hosting.
- **`public.users`:** `id` (`auth.uid()`), `google_id`, `email`, `full_name`, `nis`, `grade` (`'X' | 'XI' | 'XII'`), `is_competition_team`, `role` (`'student' | 'admin'`, default `'student'`), `total_xp` (default `0`), `weekly_xp` (default `0`), `current_streak` (default `0`), `longest_streak` (default `0`), `streak_freezes` (default `0`), `last_quiz_date`, `avg_duration_sec` (default `0`), `is_onboarded`. Kolom `role`, `total_xp`, `weekly_xp`, `current_streak`, `longest_streak`, `streak_freezes`, `last_quiz_date` dikunci dari UPDATE klien langsung.
- **`public.learning_modules`:** `id`, `topic_id`, `title`, `description`, `track`, `chapter_order`, `duration_minutes`, `content_markdown` (tampilan baca utama mobile-first), `pdf_url` (unduhan sekunder), `youtube_url` / `youtube_video_id` (embed `youtube-nocookie.com` adaptif), `video_chapters`, `xp_reward`, `is_published`. Operasi tulis dikunci RLS khusus `role = 'admin'`.
- **`public.question_bank`:** `id`, `track`, `topic_id`, `topic_tag`, `question_text`, `table_data`, `options`, `correct_option` (**SERVER-ONLY — dilarang dikirim saat GET kuis**), `explanation_text` (**SERVER-ONLY sebelum submit**), `journal_illustration`. Tabel tidak bisa di-SELECT langsung oleh siswa; soal kuis hanya disajikan lewat RPC yang memfilter kunci jawaban.
- **`public.quiz_attempts`:** `id`, `user_id`, `daily_quiz_id`, `quiz_date_wib` (`YYYY-MM-DD` zona `Asia/Jakarta`), `started_at`, `expires_at`, `submitted_at`, `answers`, `score`, `xp_earned`, `duration_used_sec` — **UNIQUE `(user_id, quiz_date_wib)`** untuk mencegah klaim XP ganda.

## 5. Konfigurasi Publik & Keamanan
- Hanya key publik (`SUPABASE_URL`, `SUPABASE_ANON_KEY` publishable, `GOOGLE_CLIENT_ID`) yang berada di `config.js`.
- **DILARANG KERAS** menaruh `service_role` key atau rahasia admin di kode klien.
- Whitelist email admin dikelola di tabel `private.admin_emails` pada PostgreSQL Supabase dan diverifikasi oleh trigger `handle_new_google_user()` serta helper `private.is_admin()`.

## 6. Perintah Verifikasi Lokal
- Cek Sintaks JavaScript:
  - `node --check app.js`
  - `node --check data.js`
  - `node --check config.js`
  - `node --check sw.js`
- Audit Keamanan Database: Supabase MCP `get_advisors` (`security` & `performance`) + uji query SQL RLS/RPC.
- Audit Pre-Deploy: Jalankan checklist `.agent/skills/pre-deploy-qa/SKILL.md`.
