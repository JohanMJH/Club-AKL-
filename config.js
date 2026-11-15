/* ============================================================================
   CLUB AKL — SMK PL TARCISIUS
   Konfigurasi Produksi: Google OAuth 2.0 & Supabase Cloud (Free Tier Rp 0/bln)
   ============================================================================
   TERHUBUNG OTOMATIS KE PROYEK SUPABASE ANDA:
   Project ID : wzcskgqsxgpcqddvaule (Region: ap-southeast-1 Singapore)
   ============================================================================ */

window.CLUB_AKL_CONFIG = {
  // 1. Database Terpusat & Supabase Auth (SUDAH TERHUBUNG OTOMATIS):
  SUPABASE_URL: localStorage.getItem('club_akl_supabase_url') || 'https://wzcskgqsxgpcqddvaule.supabase.co',
  SUPABASE_ANON_KEY: localStorage.getItem('club_akl_supabase_anon_key') || 'sb_publishable_t5eqi3kHFMPPibr2M2qLCA_ARVrWqyw',

  // 2. Google OAuth Client ID (Opsional jika ingin Direct Google Pop-up):
  GOOGLE_CLIENT_ID: localStorage.getItem('club_akl_google_client_id') || '',

  // 3. Email Google Admin Utama (Hanya akun Anda sendiri yang diizinkan masuk lewat Jalur Login Admin).
  //    Jika dikosongkan [], sistem otomatis mengunci 1 akun Google pertama yang login lewat Jalur Admin di database Supabase.
  ADMIN_EMAILS: [],

  // 4. Batasan Domain Email Siswa (Kosongkan array [] agar semua @gmail.com & @belajar.id murid bisa masuk)
  ALLOWED_EMAIL_DOMAINS: []
};
