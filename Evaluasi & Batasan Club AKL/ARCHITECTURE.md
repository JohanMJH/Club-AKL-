# ARCHITECTURE.md — Club AKL (SMK PL Tarcisius)

> **Instruksi untuk AI AntiGravity:** Baca dokumen ini sebelum memodifikasi struktur folder, skema database, autentikasi, atau API. Isi bagian `[ISI ...]` sesuai kondisi repositori lokal Anda agar agen tidak menebak-nebak.

## 1. Ringkasan Produk
- **Nama Aplikasi:** Club AKL — Portal Belajar & Kuis Harian Akuntansi SMK PL Tarcisius
- **URL Produksi:** `https://clubakl.vercel.app/`
- **Target Pengguna:** Siswa SMK jurusan AKL (Kelas X, XI, XII & persiapan Olimpiade Akuntansi) + Admin/Pengajar.
- **Keep List (Jangan Rusak):**
  1. PWA installable (`Pasang Aplikasi (PWA HP)`) & offline-ready shell
  2. Tema minimalis monokrom dengan dukungan dark mode
  3. Dual-navigation (Sidebar Desktop + Bottom Navigation Bar Mobile)
  4. Habit loop harian (Kuis Harian, Reset `00:00 WIB`, Streak + Freeze, XP, Peringkat)
  5. Integrasi `Admin CMS & Parser`

## 2. Tech Stack Aktual
- **Framework Frontend / Full-Stack:** `[ISI: mis. Next.js 15 App Router / React + Vite]`
- **Styling & UI:** `[ISI: mis. Tailwind CSS + Lucide Icons]`
- **Backend / API Layer:** `[ISI: mis. Next.js Route Handlers / Express / Supabase Edge Functions]`
- **Database:** `[ISI: mis. Supabase PostgreSQL / Firebase Firestore / Neon + Prisma]`
- **Autentikasi:** `[ISI: mis. Google OAuth via Supabase Auth / NextAuth / Firebase Auth]`
- **File Storage (PDF/Word):** `[ISI: mis. Supabase Storage / Cloudflare R2 / Vercel Blob]`
- **Hosting & Deployment:** Vercel

## 3. Peta Direktori Penting
Sesuaikan path berikut dengan repositori Anda:
```text
/
├── .agent/
│   ├── rules/                  # Aturan permanen AntiGravity (selalu aktif)
│   └── skills/                 # SOP spesialis (dipanggil sesuai konteks)
├── src/ (atau app/)
│   ├── components/             # UI components, navigation, skeleton loaders
│   ├── lib/auth.[ts/js]        # Helper sesi & verifikasi role (Single Source of Truth)
│   ├── lib/db.[ts/js]          # Koneksi database / client SDK
│   ├── lib/time.[ts/js]        # Helper zona waktu server Asia/Jakarta (WIB)
│   └── api/ (atau app/api/)    # Endpoint server (quiz, submit, admin CMS, parser)
├── public/
│   ├── manifest.json           # Konfigurasi PWA
│   └── sw.js (atau Workbox)    # Service Worker caching
└── ARCHITECTURE.md
```

## 4. Skema Database Inti (Target Produksi)
- **`users` / `profiles`:** `id`, `email`, `name`, `grade` (`X` | `XI` | `XII`), `role` (`'student'` | `'admin'`, default `'student'`), `xp` (default `0`), `streak` (default `0`), `freeze_count` (default `0`), `last_quiz_date_wib`
- **`materials`:** `id`, `topic_id`, `title`, `grade`, `content_markdown` (tampilan utama mobile-first), `pdf_url` (unduhan sekunder), `youtube_url` (embed adaptif), `created_at`
- **`questions`:** `id`, `topic_id`, `question_text`, `options_json`, `correct_answer` (**SERVER-ONLY saat GET kuis**), `explanation` (**SERVER-ONLY sebelum submit**), `xp_value`
- **`daily_quiz_attempts`:** `id`, `user_id`, `quiz_date_wib` (`YYYY-MM-DD`), `score`, `xp_awarded`, `submitted_at` — **UNIQUE `(user_id, quiz_date_wib)`**

## 5. Environment Variables Wajib
> Jangan pernah commit nilai asli ke Git. Pastikan seluruh variabel berikut terdaftar di `.env.local` dan Vercel Project Settings.
- `ADMIN_EMAILS` — Daftar email admin dipisahkan koma (mis. `admin@domain.com`)
- `[ISI: NEXT_PUBLIC_SUPABASE_URL / FIREBASE_CONFIG / DATABASE_URL]`
- `[ISI: SUPABASE_SERVICE_ROLE_KEY / AUTH_SECRET]`

## 6. Perintah Verifikasi Lokal
- Install: `npm install`
- Dev Server: `npm run dev`
- Typecheck / Lint: `npm run lint` (atau `npx tsc --noEmit`)
- Production Build: `npm run build`
