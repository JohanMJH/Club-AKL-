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

  // 2. Google OAuth Client ID (Opsional jika ingin Direct Google Pop-up tanpa lewat Supabase Redirect):
  GOOGLE_CLIENT_ID: localStorage.getItem('club_akl_google_client_id') || '',

  // 3. Daftar Email Guru / Mentor yang otomatis menjadi Admin / Super Admin saat login:
  SUPER_ADMIN_EMAILS: [
    'kaprodi.akl@smkpltarcisius.sch.id'
  ],
  MENTOR_ADMIN_EMAILS: [
    'hendra.wijaya@smkpltarcisius.sch.id',
    'guru.akuntansi@smkpltarcisius.sch.id'
  ],

  // 4. Batasan Domain Email (Kosongkan array [] agar semua @gmail.com & @belajar.id murid bisa masuk)
  ALLOWED_EMAIL_DOMAINS: []
};
