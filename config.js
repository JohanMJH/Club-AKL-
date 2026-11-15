/* ============================================================================
   CLUB AKL — SMK PL TARCISIUS
   Konfigurasi Produksi: Google OAuth 2.0 & Supabase Cloud (Free Tier Rp 0/bln)
   ============================================================================
   TERHUBUNG OTOMATIS KE PROYEK SUPABASE & GOOGLE CLOUD ANDA:
   Supabase Project ID : wzcskgqsxgpcqddvaule (Region: ap-southeast-1 Singapore)
   Google Client ID    : 181275742183-o2um5iuje9cullf1sdn3j2unacl5ilev.apps.googleusercontent.com
   ============================================================================ */

window.CLUB_AKL_CONFIG = {
  // 1. Database Terpusat Supabase (Untuk Leaderboard, XP, Streak & Proteksi Admin):
  SUPABASE_URL: 'https://wzcskgqsxgpcqddvaule.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_t5eqi3kHFMPPibr2M2qLCA_ARVrWqyw',

  // 2. Google OAuth 2.0 Client ID Resmi (Direct Google Account Chooser Pop-up):
  GOOGLE_CLIENT_ID: '181275742183-o2um5iuje9cullf1sdn3j2unacl5ilev.apps.googleusercontent.com',

  // 3. Email Google Admin Utama (Hanya akun Anda sendiri yang diizinkan masuk lewat Jalur Login Admin).
  //    Jika dikosongkan [], sistem otomatis mengunci 1 akun Google pertama yang login lewat Jalur Admin di database Supabase.
  ADMIN_EMAILS: [],

  // 4. Batasan Domain Email Siswa (Kosongkan array [] agar semua @gmail.com & @belajar.id murid bisa masuk)
  ALLOWED_EMAIL_DOMAINS: []
};
