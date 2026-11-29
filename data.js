/* ============================================================================
   CLUB AKL — SMK PL TARCISIUS
   Master Dataset Baseline (Produksi Bersih — Tanpa Data Dummy / Sampel Modul)
   Seluruh Bab Materi, Bank Soal Kuis, dan Leaderboard dimuat dari Supabase Server
   ============================================================================ */

window.CLUB_AKL_DATA = {
  // 1. Daftar Pengguna OAuth Prasetel (Dikosongkan — wajib Login Google OAuth 2.0)
  oauthAccounts: [],

  // 2. Daftar Bab Materi Belajar (Diisi dari Admin CMS / Tabel Supabase learning_modules, urut Bab 1, Bab 2, dst.)
  learningModules: [],

  // 3. Metadata Paket Kuis Harian (Soal & pembahasan diambil dari server tanpa kunci jawaban di klien)
  dailyQuizPackage: {
    id: 'quiz-server-wib',
    package_code: 'PAKET-AKL-SERVER',
    title: 'Kuis Harian Club AKL • Siklus Akuntansi, Penyesuaian, HPP & Rekonsiliasi',
    duration_seconds: 900,
    questions: []
  },

  // 4. Data Leaderboard Siswa (Diambil dari RPC server Supabase public.get_leaderboard)
  leaderboardUsers: [],

  // 5. Batch Dokumen Parser
  sampleParserBatches: {}
};
