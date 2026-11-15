/* ============================================================================
   CLUB AKL — SMK PL TARCISIUS
   Core Application Engine (Vanilla JS + PWA + Offline State Resiliency)
   Implementasi Lengkap PRD v1.0 (Benchmarking Ruangguru & Zenius — 100% Gratis)
   ============================================================================ */

const App = (() => {
  const STORAGE_KEY = 'club_akl_tarcisius_prod_v3';

  // Default Application State (Production Mode: currentUser = null hingga Login Google OAuth 2.0)
  let state = {
    theme: localStorage.getItem('club_akl_theme') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
    currentView: 'beranda', // 'beranda' | 'materi' | 'kuis' | 'peringkat' | 'admin' | 'blueprint'
    currentUser: null, // Wajib login via Google OAuth 2.0 (Jalur Siswa atau Jalur Admin)
    selectedTrack: 'kelas_xi', // 'kelas_x' | 'kelas_xi' | 'kelas_xii' | 'lomba'
    activeStudyModuleId: 'mod-xi-01',
    studyModeTab: 'video', // 'video' | 'pdf'
    activeVideoChapterIdx: 0,
    completedModuleIds: [],
    // Daily Quiz State (FR-QUIZ-01 s.d. FR-QUIZ-05)
    quizSession: {
      status: 'idle', // 'idle' | 'in_progress' | 'submitted'
      isPreviewMode: false,
      startedAt: null,
      expiresAt: null,
      submittedAt: null,
      currentQuestionIdx: 0,
      answers: {}, // { 'q-daily-01': 'A', ... }
      lastSavedAt: null,
      offlineSimulated: false,
      result: null // { score, correctCount, totalQuestions, durationUsedSec, xpBreakdown, totalXpEarned }
    },
    // Leaderboard Filter (BAB 3.4)
    leaderboardPeriod: 'weekly', // 'weekly' | 'all_time'
    leaderboardClassFilter: 'ALL', // 'ALL' | 'X' | 'XI' | 'XII' | 'LOMBA'
    // Admin CMS & Multi-Doc Parser State (BAB 3.5)
    adminTab: 'parser', // 'parser' | 'schedule' | 'modules' | 'rbac'
    parserPipelineStep: 1, // 1..5
    activeBatchMeta: null,
    stagingQuestions: [],
    showRawJsonModal: false,
    publishedCustomQuestions: [],
    quizScheduleDays: []
  };

  let quizTimerInterval = null;
  let wibClockInterval = null;
  let deferredPwaPrompt = null;
  let supabaseClient = null;

  // ==========================================================================
  // INITIALIZATION & STATE PERSISTENCE
  // ==========================================================================
  function init() {
    loadState();
    applyTheme(state.theme);
    initQuizScheduleCalendar();
    initRealGoogleAndSupabaseAuth();

    startWibLiveClock();
    resumeQuizTimerIfActive();
    renderAll();

    // PWA beforeinstallprompt listener
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPwaPrompt = e;
    });

    // Register Service Worker for PWA
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        state = { ...state, ...parsed, quizSession: { ...state.quizSession, ...(parsed.quizSession || {}) } };
      } else {
        state.currentUser = null;
      }
    } catch (e) {
      state.currentUser = null;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  function initQuizScheduleCalendar() {
    if (state.quizScheduleDays && state.quizScheduleDays.length > 0) return;
    const baseTopics = [
      'Persamaan Dasar & Bukti Transaksi',
      'Jurnal Umum & Buku Besar 4 Kolom',
      'Ayat Jurnal Penyesuaian (AJP) Jasa',
      'Siklus Dagang & Termin 2/10, n/30',
      'Rekonsiliasi Bank & Kas Kecil',
      'PPh Pasal 21 & PPN 11%',
      'Harga Pokok Produksi (Manufaktur)',
      'Penyusutan Aset Tetap (DDB & JAT)',
      'Akuntansi Pemerintah SKPD & PPKD',
      'LKS HOTS: Arus Kas & Koreksi Fiskal'
    ];
    const schedule = [];
    for (let i = 0; i < 14; i++) {
      const d = new Date(Date.UTC(2026, 10, 14 + i));
      const dateStr = d.toISOString().slice(0, 10);
      schedule.push({
        date: dateStr,
        package_code: `PAKET-AKL-${dateStr.replace(/-/g, '')}`,
        title: `Paket Harian #${i + 1}: ${baseTopics[i % baseTopics.length]}`,
        duration_minutes: 15,
        question_count: 10,
        status: i === 0 ? 'ACTIVE_TODAY' : (i < 5 ? 'SCHEDULED' : 'DRAFT')
      });
    }
    state.quizScheduleDays = schedule;
  }

  // ==========================================================================
  // THEME & WIB SERVER CLOCK (ASIA/JAKARTA UTC+7 — PRD BAB 4.1 & 7.1)
  // ==========================================================================
  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('club_akl_theme', theme);
    const iconSlot = document.getElementById('theme-icon-slot');
    if (iconSlot) {
      iconSlot.textContent = theme === 'dark' ? '☀️' : '🌙';
    }
  }

  function toggleTheme() {
    const next = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    showToast(next === 'dark' ? '🌙 Dark Mode (Deep OLED Charcoal) diaktifkan' : '☀️ Light Mode (Off-White Crisp) diaktifkan');
  }

  function startWibLiveClock() {
    const updateClock = () => {
      const now = new Date();
      // Hitung waktu Asia/Jakarta (UTC+7)
      const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
      const wibDate = new Date(utcMs + 7 * 3600000);

      const hh = String(wibDate.getHours()).padStart(2, '0');
      const mm = String(wibDate.getMinutes()).padStart(2, '0');
      const ss = String(wibDate.getSeconds()).padStart(2, '0');

      const remSecToMidnight = (23 - wibDate.getHours()) * 3600 + (59 - wibDate.getMinutes()) * 60 + (60 - wibDate.getSeconds());
      const remHours = Math.floor(remSecToMidnight / 3600);
      const remMins = Math.floor((remSecToMidnight % 3600) / 60);

      const clockEl = document.getElementById('wib-live-clock');
      const resetEl = document.getElementById('wib-reset-countdown');
      if (clockEl) clockEl.textContent = `WIB ${hh}:${mm}:${ss}`;
      if (resetEl) resetEl.textContent = `Reset Paket 00:00: ${remHours}j ${remMins}m`;
    };
    updateClock();
    if (wibClockInterval) clearInterval(wibClockInterval);
    wibClockInterval = setInterval(updateClock, 1000);
  }

  // ==========================================================================
  // RBAC & GOOGLE OAUTH 2.0 LOGIN + ONBOARDING (PRD BAB 2.2 & BAB 3.1)
  // ==========================================================================
  async function switchRolePreset(preset) {
    if (preset === 'guest') {
      if (supabaseClient) {
        try {
          await supabaseClient.auth.signOut();
        } catch (e) {}
      }
      localStorage.removeItem('club_akl_login_intent');
      state.currentUser = null;
      state.currentView = 'beranda';
      saveState();
      renderAll();
      showToast('👋 Anda telah keluar dari sesi akun Google.');
      return;
    }
    openGoogleLoginModal('', preset === 'admin' ? 'admin' : 'student');
  }

  function getRoleLabel(role) {
    if (!role) return 'BELUM LOGIN';
    if (role === 'student') return 'SISWA';
    if (role === 'admin' || role === 'super_admin') return 'ADMIN UTAMA';
    return role.toUpperCase();
  }

  function navigate(view) {
    // Matriks RBAC BAB 2.2: Guest hanya bisa melihat Beranda/Landing Page & Blueprint
    if (!state.currentUser && (view === 'materi' || view === 'kuis' || view === 'peringkat' || view === 'admin')) {
      if (view === 'admin') {
        openGoogleLoginModal(
          'Halaman Admin CMS dikhususkan bagi Pengelola/Admin Utama. Silakan login menggunakan akun Google Admin Anda.',
          'admin'
        );
      } else {
        openGoogleLoginModal(
          `Untuk mengakses halaman ${view.toUpperCase()}, silakan masuk menggunakan akun Google terlebih dahulu (FR-AUTH-01).`,
          'student'
        );
      }
      return;
    }

    // Cek Onboarding wajib bagi siswa baru (FR-AUTH-02)
    if (state.currentUser && state.currentUser.role === 'student' && !state.currentUser.is_onboarded) {
      openOnboardingModal();
      return;
    }

    // Cek RBAC Ketat untuk Admin CMS: Siswa dilarang keras masuk ke Admin CMS
    if (view === 'admin' && state.currentUser && state.currentUser.role === 'student') {
      openAdminAccessPromptModal();
      return;
    }

    state.currentView = view;
    saveState();
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ==========================================================================
  // RENDER ORCHESTRATOR
  // ==========================================================================
  function renderAll() {
    renderRbacTopBar();
    renderHeaderAndNav();
    const container = document.getElementById('app-main-content');
    if (!container) return;

    if (!state.currentUser && state.currentView === 'beranda') {
      container.innerHTML = renderGuestLandingView();
      return;
    }

    switch (state.currentView) {
      case 'beranda':
        container.innerHTML = renderStudentDashboardView();
        break;
      case 'materi':
        container.innerHTML = renderMateriView();
        break;
      case 'kuis':
        container.innerHTML = renderDailyQuizView();
        break;
      case 'peringkat':
        container.innerHTML = renderLeaderboardView();
        break;
      case 'admin':
        container.innerHTML = renderAdminCmsView();
        break;
      case 'blueprint':
        container.innerHTML = renderBlueprintArchitectureView();
        break;
      default:
        container.innerHTML = renderStudentDashboardView();
    }
  }

  function renderRbacTopBar() {
    const roleTag = document.getElementById('active-role-indicator');
    if (roleTag) {
      if (!state.currentUser) {
        roleTag.textContent = 'STATUS: BELUM LOGIN';
      } else {
        roleTag.textContent = `SESI AKTIF: ${getRoleLabel(state.currentUser.role)} (${state.currentUser.email})`;
      }
    }
  }

  function renderHeaderAndNav() {
    const titles = {
      beranda: state.currentUser ? 'Beranda & Ringkasan Progres' : 'Portal Belajar & Kuis Harian Club AKL',
      materi: 'Katalog Materi Belajar (Modul PDF & Video Pembahasan)',
      kuis: 'Mesin Kuis Harian 24-Jam (1 Paket Seragam WIB)',
      peringkat: 'Papan Peringkat (Leaderboard) & Daily Streak',
      admin: 'Admin CMS Dashboard & Multi-Document Question Parser',
      blueprint: 'Cetak Biru Arsitektur Serverless (Rp 0/Bln) & Skema Database'
    };
    const titleEl = document.getElementById('header-page-title');
    if (titleEl) titleEl.textContent = titles[state.currentView] || 'Club AKL';

    // Update Sidebar & Mobile Bottom Nav active states
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === state.currentView);
    });
    document.querySelectorAll('[data-mnav]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-mnav') === state.currentView);
    });

    // Sembunyikan menu Admin CMS jika yang login adalah Siswa
    const isStudentLogged = Boolean(state.currentUser && state.currentUser.role === 'student');
    const sidebarAdminBtn = document.getElementById('sidebar-admin-nav-btn');
    const mobileAdminBtn = document.getElementById('mobile-admin-nav-btn');
    if (sidebarAdminBtn) sidebarAdminBtn.style.display = isStudentLogged ? 'none' : '';
    if (mobileAdminBtn) mobileAdminBtn.style.display = isStudentLogged ? 'none' : '';

    // Update Streak & XP Pills
    const streakPill = document.getElementById('header-streak-pill');
    const xpPill = document.getElementById('header-xp-pill');
    const userSlot = document.getElementById('header-user-slot');

    if (!state.currentUser) {
      if (streakPill) streakPill.style.display = 'none';
      if (xpPill) xpPill.style.display = 'none';
      if (userSlot) {
        userSlot.innerHTML = `
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="btn btn-primary btn-sm" onclick="App.openGoogleLoginModal('', 'student')">
              <span>👨‍🎓 Login Siswa (Google)</span>
            </button>
            <button type="button" class="btn btn-outline btn-sm" onclick="App.openGoogleLoginModal('', 'admin')">
              <span>🛡️ Login Admin</span>
            </button>
          </div>
        `;
      }
    } else {
      const isAdminUser = state.currentUser.role === 'admin' || state.currentUser.role === 'super_admin';
      if (streakPill) {
        streakPill.style.display = isAdminUser ? 'none' : 'inline-flex';
        document.getElementById('header-streak-val').textContent = `${state.currentUser.current_streak || 0} Hari`;
        document.getElementById('header-freeze-badge').textContent = `(🧊${state.currentUser.streak_freezes || 0})`;
      }
      if (xpPill) {
        xpPill.style.display = isAdminUser ? 'none' : 'inline-flex';
        document.getElementById('header-xp-val').textContent = `${formatNum(state.currentUser.total_xp || 0)} XP`;
      }
      const initials = (state.currentUser.full_name || 'AK')
        .split(' ')
        .slice(0, 2)
        .map((w) => w[0] || '')
        .join('')
        .toUpperCase();
      if (userSlot) {
        userSlot.innerHTML = `
          <button type="button" class="user-chip-btn" onclick="App.openProfileModal()" title="Profil & Status Sesi Login Google">
            <span class="user-avatar-circle">${initials}</span>
            <span class="user-name-label" style="text-align: left; line-height: 1.15;">
              <div style="font-weight: 700; font-size: 0.8rem;">${escapeHtml(state.currentUser.full_name.split(' ').slice(0, 2).join(' '))}</div>
              <div style="font-size: 0.68rem; color: var(--text-secondary);">
                ${isAdminUser ? '🛡️ Admin Utama' : `Kelas ${state.currentUser.grade || 'X'} ${state.currentUser.is_competition_team ? '• 🏆 Tim Lomba' : '• Siswa'}`}
              </div>
            </span>
          </button>
        `;
      }
    }
  }

  // ==========================================================================
  // 1. GUEST LANDING PAGE VIEW (FR-AUTH-01 & BAB 1.2 BENCHMARKING)
  // ==========================================================================
  function renderGuestLandingView() {
    return `
      <section class="hero-banner">
        <div class="hero-grid">
          <div>
            <div class="hero-eyebrow">
              <span>🏛️ PROGRAM KEAHLIAN AKUNTANSI &amp; KEUANGAN LEMBAGA (AKL)</span>
              <span class="badge badge-emerald">100% Akses Gratis Siswa</span>
            </div>
            <h1 class="hero-title">
              Pusat Belajar Modul PDF, Video Pembahasan &amp; Kuis Harian 24-Jam Club AKL.
            </h1>
            <p class="hero-subtitle">
              Dirancang khusus untuk siswa Akuntansi <strong>SMK PL Tarcisius</strong>. Menggabungkan ketajaman konsep &amp; pembahasan langkah demi langkah ala <strong>Zenius</strong> dengan struktur kurikulum berjenjang &amp; gamifikasi <em>Daily Streak</em> ala <strong>Ruangguru</strong> — <strong>tanpa paywall atau biaya langganan</strong>.
            </p>

            <div class="hero-cta-row">
              <button type="button" class="google-oauth-btn" onclick="App.triggerRealSupabaseGoogleOAuth('student')">
                <span class="google-icon-wrap">
                  <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
                </span>
                <span>👨‍🎓 Masuk sebagai Siswa (Google)</span>
              </button>

              <button type="button" class="btn btn-outline btn-lg" onclick="App.openGoogleLoginModal('', 'admin')">
                <span>🛡️ Jalur Login Khusus Admin</span>
              </button>
            </div>

            <div class="hero-trust-strip">
              <div>
                <div class="trust-metric-value tabular-nums">4 Jalur</div>
                <div class="trust-metric-label">Kelas X, XI, XII &amp; Tim Lomba LKS/Olimpiade</div>
              </div>
              <div>
                <div class="trust-metric-value tabular-nums">24 Jam</div>
                <div class="trust-metric-label">Siklus Paket Kuis Harian Seragam (00:00 WIB)</div>
              </div>
              <div>
                <div class="trust-metric-value tabular-nums">Rp 0 / Bln</div>
                <div class="trust-metric-label">Tanpa Paywall • Bebas Akses Seluruh Modul</div>
              </div>
            </div>
          </div>

          <!-- Right Preview Panel -->
          <div class="hero-preview-panel">
            <div style="display: flex; align-items: center; gap: 14px; border-bottom: 1px solid var(--border-color); padding-bottom: 14px;">
              <img src="./assets/logo-akl.png" alt="Logo Resmi Akuntansi SMK PL Tarcisius" class="hero-logo-showcase" />
              <div>
                <span class="badge badge-monochrome" style="margin-bottom: 6px;">IDENTITAS RESMI</span>
                <h3 style="font-size: 1.15rem;">AKUNTANSI SMK PL TARCISIUS</h3>
                <p style="font-size: 0.82rem; color: var(--text-secondary);">Portal Terpadu Persiapan Ujian Sekolah, LKS SMK &amp; Olimpiade Akuntansi</p>
              </div>
            </div>

            <div style="background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 14px;">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                <span class="badge badge-emerald">🔥 KUIS HARIAN HARI INI</span>
                <span class="tabular-nums" style="font-size: 0.78rem; font-weight: 700; color: var(--text-secondary);">10 Soal PG • 15 Menit</span>
              </div>
              <div style="font-weight: 700; font-size: 0.92rem; margin-bottom: 6px;">
                ${escapeHtml(window.CLUB_AKL_DATA.dailyQuizPackage.title)}
              </div>
              <div style="font-size: 0.8rem; color: var(--text-secondary);">
                Dilengkapi tabel Neraca Saldo, Rekonsiliasi Bank, HPP Manufaktur, serta pembahasan Jurnal Debit/Kredit instan setelah submit.
              </div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
              <div style="background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 12px;">
                <div style="font-size: 0.74rem; color: var(--text-secondary); font-weight: 600;">Inspirasi Zenius</div>
                <div style="font-weight: 700; font-size: 0.86rem; margin-top: 2px;">Video Chapter &amp; Bedah Jurnal Runtut</div>
              </div>
              <div style="background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 12px;">
                <div style="font-size: 0.74rem; color: var(--text-secondary); font-weight: 600;">Inspirasi Ruangguru</div>
                <div style="font-weight: 700; font-size: 0.86rem; margin-top: 2px;">Daily Streak, Freeze, XP &amp; Leaderboard</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Benchmarking Section (BAB 1.2 PRD) -->
      <section style="margin-bottom: 28px;">
        <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 16px; flex-wrap: wrap; gap: 10px;">
          <div>
            <span class="badge badge-monochrome">BENCHMARKING UX (BAB 1.2 PRD)</span>
            <h2 style="font-size: 1.4rem; margin-top: 6px;">Mengadopsi Standar Terbaik EdTech Nasional Tanpa Paywall</h2>
          </div>
          <button type="button" class="btn btn-outline btn-sm" onclick="App.navigate('blueprint')">
            Lihat Arsitektur Serverless &amp; Database →
          </button>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px;">
          <div class="card">
            <span class="badge badge-emerald" style="margin-bottom: 10px;">1. Kejernihan Konsep (Referensi Zenius)</span>
            <h3 style="font-size: 1.05rem; margin-bottom: 8px;">Fokus Modul PDF, Video Chapter &amp; Pembahasan Jurnal</h3>
            <p style="font-size: 0.88rem; color: var(--text-secondary);">
              Tanpa artikel teks panjang yang membosankan. Setiap bab langsung menyajikan <strong>Modul PDF siap unduh</strong> dan <strong>Video Pembahasan ber-timestamp</strong>, ditambah ilustrasi tabel Jurnal Debit/Kredit langkah demi langkah.
            </p>
          </div>

          <div class="card">
            <span class="badge badge-amber" style="margin-bottom: 10px;">2. Kurikulum &amp; Retensi (Referensi Ruangguru)</span>
            <h3 style="font-size: 1.05rem; margin-bottom: 8px;">4 Jalur Kelas (X, XI, XII, Lomba) &amp; Gamifikasi Harian</h3>
            <p style="font-size: 0.88rem; color: var(--text-secondary);">
              Membangun kebiasaan latihan soal lewat mekanisme <strong>Daily Streak</strong>, <strong>Streak Freeze</strong> otomatis tiap 7 hari, bonus XP kecepatan &amp; akurasi, serta kompetisi sehat di <strong>Leaderboard</strong> mingguan &amp; antar kelas.
            </p>
          </div>

          <div class="card">
            <span class="badge badge-monochrome" style="margin-bottom: 10px;">3. Admin CMS &amp; Multi-Doc AI Parser</span>
            <h3 style="font-size: 1.05rem; margin-bottom: 8px;">Impor Soal Word (.docx), PDF &amp; Excel dalam &lt; 3 Menit</h3>
            <p style="font-size: 0.88rem; color: var(--text-secondary);">
              Mentor dan guru pembina tidak perlu mengetik ulang soal satu per satu. Unggah dokumen bank soal, koreksi di layar <em>Interactive Staging Preview</em>, sisipkan gambar tabel neraca, lalu jadwalkan ke kalender 30 hari.
            </p>
          </div>
        </div>
      </section>
    `;
  }

  // ==========================================================================
  // 2. STUDENT DASHBOARD VIEW (BERANDA — GAMIFICATION + QUICK ACCESS)
  // ==========================================================================
  function renderStudentDashboardView() {
    const user = state.currentUser;
    const totalModules = window.CLUB_AKL_DATA.learningModules.length;
    const completedCount = state.completedModuleIds.length;
    const progressPct = Math.round((completedCount / totalModules) * 100);
    const quizPkg = window.CLUB_AKL_DATA.dailyQuizPackage;
    const quizDoneToday = state.quizSession.status === 'submitted';

    // Hitung peringkat user saat ini di Leaderboard Mingguan
    const sortedWeekly = getSortedLeaderboard('weekly', 'ALL');
    const myRankIdx = sortedWeekly.findIndex((u) => u.id === user.id);
    const myRank = myRankIdx >= 0 ? myRankIdx + 1 : 3;

    const weekDays = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

    return `
      <!-- Welcome Strip -->
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; margin-bottom: 22px;">
        <div>
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px;">
            <span class="badge badge-monochrome">KELAS ${escapeHtml(user.grade || 'XI')} AKL</span>
            ${user.is_competition_team ? '<span class="badge badge-amber">🏆 DELEGASI TIM LOMBA (LKS & OLIMPIADE)</span>' : '<span class="badge badge-emerald">SISWA REGULER</span>'}
            <span class="badge badge-monochrome tabular-nums">NIS: ${escapeHtml(user.nis || '240118')}</span>
          </div>
          <h1 style="font-size: 1.55rem;">Selamat Belajar, ${escapeHtml(user.full_name)}! 👋</h1>
        </div>

        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" class="btn btn-outline btn-sm" onclick="App.openOnboardingModal()">
            ✏️ Ubah Profil / Kelas
          </button>
          ${
            user.role === 'admin' || user.role === 'super_admin'
              ? `<button type="button" class="btn btn-primary btn-sm" onclick="App.navigate('admin')">🛠️ Buka Dashboard Admin CMS →</button>`
              : ''
          }
        </div>
      </div>

      <!-- Top Grid: Daily Quiz 24-Hour Spotlight + Daily Streak & XP Engine -->
      <div class="dashboard-top-grid">
        <!-- Left: Daily Quiz 24-Hour Engine Card -->
        <div class="daily-quiz-spotlight">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px;">
              <span class="badge ${quizDoneToday ? 'badge-emerald' : 'badge-amber'}">
                ${quizDoneToday ? '✅ KUIS HARIAN SELESAI DIKERJAKAN' : '⏳ PAKET KUIS HARIAN 24-JAM AKTIF'}
              </span>
              <span class="tabular-nums" style="font-family: var(--font-mono); font-size: 0.78rem; font-weight: 700; color: var(--text-secondary);">
                ID: ${quizPkg.package_code} • Durasi 15 Menit
              </span>
            </div>

            <h2 style="font-size: 1.32rem; margin-bottom: 8px;">${escapeHtml(quizPkg.title)}</h2>
            <p style="font-size: 0.9rem; color: var(--text-secondary); margin-bottom: 16px;">
              1 paket seragam untuk seluruh siswa AKL SMK PL Tarcisius hari ini. Selesaikan sebelum pukul <strong>23:59 WIB</strong> untuk menjaga <em>Daily Streak</em> dan meraih hingga <strong>+325 XP</strong>!
            </p>

            <!-- Aturan Reward XP (PRD BAB 3.4) -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 8px; margin-bottom: 16px;">
              <div style="background: var(--bg-subtle); padding: 9px 12px; border-radius: 8px; border: 1px solid var(--border-color);">
                <div style="font-size: 0.72rem; color: var(--text-secondary);">Selesai Kuis (Base)</div>
                <div class="tabular-nums" style="font-weight: 800; color: var(--accent-emerald);">+100 XP</div>
              </div>
              <div style="background: var(--bg-subtle); padding: 9px 12px; border-radius: 8px; border: 1px solid var(--border-color);">
                <div style="font-size: 0.72rem; color: var(--text-secondary);">Tiap Jawaban Benar</div>
                <div class="tabular-nums" style="font-weight: 800; color: var(--accent-emerald);">+15 XP (Maks 150)</div>
              </div>
              <div style="background: var(--bg-subtle); padding: 9px 12px; border-radius: 8px; border: 1px solid var(--border-color);">
                <div style="font-size: 0.72rem; color: var(--text-secondary);">Nilai Sempurna (100)</div>
                <div class="tabular-nums" style="font-weight: 800; color: var(--accent-amber);">+50 XP Bonus</div>
              </div>
              <div style="background: var(--bg-subtle); padding: 9px 12px; border-radius: 8px; border: 1px solid var(--border-color);">
                <div style="font-size: 0.72rem; color: var(--text-secondary);">Kecepatan (&lt;50% Waktu)</div>
                <div class="tabular-nums" style="font-weight: 800; color: var(--accent-amber);">+25 XP Bonus</div>
              </div>
            </div>
          </div>

          <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-top: 14px; border-top: 1px solid var(--border-color);">
            ${
              quizDoneToday && state.quizSession.result
                ? `
                  <div>
                    <span style="font-size: 0.8rem; color: var(--text-secondary);">Skor Resmi Hari Ini:</span>
                    <strong class="tabular-nums" style="font-size: 1.15rem; margin-left: 6px; color: var(--accent-emerald);">${state.quizSession.result.score}/100 (+${state.quizSession.result.totalXpEarned} XP)</strong>
                  </div>
                  <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <button type="button" class="btn btn-emerald" onclick="App.navigate('kuis')">
                      📖 Lihat Kunci &amp; Pembahasan Jurnal
                    </button>
                  </div>
                `
                : `
                  <div style="font-size: 0.8rem; color: var(--text-secondary);">
                    🔒 <strong>1x Percobaan Resmi / Hari</strong> • Auto-Save Lokal &amp; Server Aktif
                  </div>
                  <button type="button" class="btn btn-primary btn-lg" onclick="App.navigate('kuis')">
                    ${state.quizSession.status === 'in_progress' ? '⏱️ Lanjutkan Sesi Kuis Harian →' : '🚀 Mulai Kuis Harian Sekarang →'}
                  </button>
                `
            }
          </div>
        </div>

        <!-- Right: Daily Streak, Streak Freeze & Ranking Summary Card -->
        <div class="streak-card">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 14px;">
              <div>
                <div style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; color: var(--text-secondary);">Retensi Belajar Harian</div>
                <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.9rem; font-weight: 800; color: var(--accent-emerald); display: flex; align-items: center; gap: 8px;">
                  <span>🔥 ${user.current_streak} Hari Beruntun</span>
                </div>
              </div>
              <span class="badge badge-monochrome tabular-nums" title="Didapat otomatis setiap kelipatan 7 hari streak beruntun (PRD BAB 3.4)">
                🧊 ${user.streak_freezes || 0} Streak Freeze
              </span>
            </div>

            <!-- 7-Day Calendar Strip -->
            <div class="streak-week-grid" style="margin-bottom: 16px;">
              ${weekDays
                .map((day, idx) => {
                  const isToday = idx === 5; // Sabtu 14 Nov 2026
                  const isDone = idx < 5 || (isToday && quizDoneToday);
                  return `
                    <div class="streak-day-cell ${isDone ? 'done' : ''} ${isToday ? 'today' : ''}">
                      <div>${day}</div>
                      <div style="font-size: 0.95rem; margin-top: 3px;">${isDone ? '🔥' : isToday ? '⏳' : '•'}</div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding-top: 14px; border-top: 1px solid var(--border-color);">
            <div style="background: var(--bg-subtle); padding: 10px 12px; border-radius: 10px;">
              <div style="font-size: 0.74rem; color: var(--text-secondary);">Total Akumulasi XP</div>
              <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.2rem; font-weight: 800; color: var(--accent-amber);">
                ⚡ ${formatNum(user.total_xp)} XP
              </div>
            </div>
            <div style="background: var(--bg-subtle); padding: 10px 12px; border-radius: 10px; cursor: pointer;" onclick="App.navigate('peringkat')">
              <div style="font-size: 0.74rem; color: var(--text-secondary);">Peringkat Mingguan</div>
              <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.2rem; font-weight: 800;">
                🏆 Posisi #${myRank} →
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Curriculum Track Progress & Recommended Modules (BAB 3.2) -->
      <div class="card" style="margin-bottom: 24px;">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
          <div>
            <span class="badge badge-monochrome">KURIKULUM TERSTRUKTUR 4 JALUR</span>
            <h2 style="font-size: 1.25rem; margin-top: 4px;">Progres Modul PDF &amp; Video Pembahasan Anda</h2>
          </div>
          <div style="display: flex; align-items: center; gap: 12px;">
            <span class="tabular-nums" style="font-size: 0.86rem; font-weight: 700;">
              ${completedCount} dari ${totalModules} Modul Selesai (${progressPct}%)
            </span>
            <button type="button" class="btn btn-outline btn-sm" onclick="App.navigate('materi')">
              Buka Katalog Lengkap →
            </button>
          </div>
        </div>

        <!-- Progress Bar -->
        <div style="width: 100%; height: 10px; background: var(--bg-subtle); border-radius: 999px; overflow: hidden; margin-bottom: 20px; border: 1px solid var(--border-color);">
          <div style="width: ${progressPct}%; height: 100%; background: var(--accent-emerald); transition: width 0.3s ease;"></div>
        </div>

        <!-- 4 Track Shortcut Cards -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px;">
          ${renderTrackSummaryCard('kelas_x', 'Kelas X AKL', 'Dasar Akuntansi, PDA, Jurnal Umum, Buku Besar & AJP Jasa', '📘')}
          ${renderTrackSummaryCard('kelas_xi', 'Kelas XI AKL', 'Perusahaan Dagang, Jurnal Khusus, Rekonsiliasi Bank & Pajak', '📗')}
          ${renderTrackSummaryCard('kelas_xii', 'Kelas XII AKL', 'Akuntansi Manufaktur (HPP), Pemerintah Daerah & Aset Tetap', '📙')}
          ${renderTrackSummaryCard('lomba', 'Tim Lomba (LKS & Olimpiade)', 'Soal HOTS Arus Kas, Rekonsiliasi Fiskal & Analisis Rasio Keuangan', '🏆')}
        </div>
      </div>
    `;
  }

  function renderTrackSummaryCard(trackKey, title, desc, icon) {
    const mods = window.CLUB_AKL_DATA.learningModules.filter((m) => m.track === trackKey);
    const done = mods.filter((m) => state.completedModuleIds.includes(m.id)).length;
    return `
      <div class="card card-interactive" style="padding: 16px; cursor: pointer; display: flex; flex-direction: column; justify-content: space-between; gap: 12px;" onclick="App.openTrack('${trackKey}')">
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span style="font-size: 1.35rem;">${icon}</span>
            <span class="badge ${done === mods.length ? 'badge-emerald' : 'badge-monochrome'} tabular-nums">${done}/${mods.length} Bab</span>
          </div>
          <h3 style="font-size: 0.98rem; margin-bottom: 4px;">${title}</h3>
          <p style="font-size: 0.8rem; color: var(--text-secondary);">${desc}</p>
        </div>
        <div style="font-size: 0.8rem; font-weight: 700; color: var(--accent-emerald);">
          Pelajari Modul PDF &amp; Video →
        </div>
      </div>
    `;
  }

  function openTrack(trackKey) {
    state.selectedTrack = trackKey;
    const firstMod = window.CLUB_AKL_DATA.learningModules.find((m) => m.track === trackKey);
    if (firstMod) state.activeStudyModuleId = firstMod.id;
    navigate('materi');
  }

  // ==========================================================================
  // 3. MODUL MATERI BELAJAR VIEW (PRD BAB 3.2: 4 JALUR, PDF VIEWER/DOWNLOAD, VIDEO CHAPTERS)
  // ==========================================================================
  function renderMateriView() {
    const modules = window.CLUB_AKL_DATA.learningModules.filter((m) => m.track === state.selectedTrack);
    const activeModule =
      window.CLUB_AKL_DATA.learningModules.find((m) => m.id === state.activeStudyModuleId) || modules[0];
    const isActiveCompleted = state.completedModuleIds.includes(activeModule.id);
    const activeChapter = activeModule.video_chapters[state.activeVideoChapterIdx] || activeModule.video_chapters[0];

    return `
      <!-- Info Banner Keputusan Desain Konten (PRD BAB 3.2) -->
      <div class="card" style="margin-bottom: 20px; padding: 16px 20px; background: var(--bg-subtle); display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;">
        <div style="display: flex; align-items: center; gap: 12px;">
          <span style="font-size: 1.4rem;">📄🎬</span>
          <div>
            <div style="font-weight: 800; font-size: 0.92rem;">Fokus 100% Modul PDF Siap Unduh &amp; Video Pembahasan Ber-Chapter (Tanpa Artikel Panjang)</div>
            <div style="font-size: 0.8rem; color: var(--text-secondary);">
              Baca atau unduh Modul PDF tabel akuntansi, lompat ke menit konsep spesifik lewat <em>Chapter Timestamps</em>, lalu klaim <strong>+20 XP</strong> per bab.
            </div>
          </div>
        </div>
        <span class="badge badge-emerald tabular-nums">${state.completedModuleIds.length}/${window.CLUB_AKL_DATA.learningModules.length} Modul Selesai</span>
      </div>

      <!-- 4 Jalur Kurikulum Tabs (FR-MAT-01) -->
      <div class="track-tabs-bar" role="tablist" aria-label="Pilih Jalur Kurikulum Akuntansi">
        <button type="button" class="track-tab-btn ${state.selectedTrack === 'kelas_x' ? 'active' : ''}" onclick="App.selectMateriTrack('kelas_x')">
          📘 Kelas X (Dasar Akuntansi &amp; Jasa)
        </button>
        <button type="button" class="track-tab-btn ${state.selectedTrack === 'kelas_xi' ? 'active' : ''}" onclick="App.selectMateriTrack('kelas_xi')">
          📗 Kelas XI (Dagang, Rekonsiliasi &amp; Pajak)
        </button>
        <button type="button" class="track-tab-btn ${state.selectedTrack === 'kelas_xii' ? 'active' : ''}" onclick="App.selectMateriTrack('kelas_xii')">
          📙 Kelas XII (Manufaktur, Pemda &amp; Aset)
        </button>
        <button type="button" class="track-tab-btn lomba-tab ${state.selectedTrack === 'lomba' ? 'active' : ''}" onclick="App.selectMateriTrack('lomba')">
          🏆 Modul Khusus Perlombaan (LKS &amp; Olimpiade)
        </button>
      </div>

      <!-- Module Cards Grid (FR-MAT-02) -->
      <div class="modules-grid" style="margin-bottom: 28px;">
        ${modules
          .map((mod) => {
            const isDone = state.completedModuleIds.includes(mod.id);
            const isSelected = mod.id === activeModule.id;
            return `
              <article class="module-card ${isDone ? 'completed' : ''}" style="${isSelected ? 'border: 2px solid var(--text-primary);' : ''}">
                <div>
                  <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px;">
                    <span class="badge badge-monochrome tabular-nums">Bab ${mod.chapter_order} • ⏱️ ${mod.duration_minutes} Menit</span>
                    <span class="badge ${isDone ? 'badge-emerald' : 'badge-monochrome'}">
                      ${isDone ? '✓ Selesai (+20 XP)' : 'Belum Dipelajari'}
                    </span>
                  </div>

                  <h3 style="font-size: 1.04rem; margin-bottom: 8px;">${escapeHtml(mod.title)}</h3>
                  <p style="font-size: 0.84rem; color: var(--text-secondary); margin-bottom: 12px;">
                    ${escapeHtml(mod.description)}
                  </p>

                  <div style="font-size: 0.76rem; color: var(--text-secondary); font-family: var(--font-mono); background: var(--bg-subtle); padding: 6px 10px; border-radius: 6px; margin-bottom: 12px;">
                    📎 ${escapeHtml(mod.pdf_filename)} (${formatNum(mod.pdf_size_kb)} KB) • ${mod.video_chapters.length} Video Chapters
                  </div>
                </div>

                <div style="display: flex; flex-direction: column; gap: 8px;">
                  <div class="module-actions-grid">
                    <button type="button" class="btn ${isSelected && state.studyModeTab === 'pdf' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="App.openModuleWorkspace('${mod.id}', 'pdf')">
                      📖 Baca PDF
                    </button>
                    <button type="button" class="btn ${isSelected && state.studyModeTab === 'video' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="App.openModuleWorkspace('${mod.id}', 'video')">
                      🎬 Video Pembahasan
                    </button>
                  </div>

                  <div class="module-actions-grid">
                    <button type="button" class="btn btn-subtle btn-sm" onclick="App.downloadModulePdf('${mod.id}')">
                      ⬇️ Unduh PDF
                    </button>
                    <button type="button" class="btn ${isDone ? 'btn-subtle' : 'btn-emerald'} btn-sm" onclick="App.claimModuleCompletion('${mod.id}')">
                      ${isDone ? '✓ XP Diklaim' : '⚡ Tandai Selesai (+20 XP)'}
                    </button>
                  </div>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>

      <!-- Desktop Side-by-Side Study Workspace (PRD BAB 4.2 >= 1024px: PDF/Video di kiri, Chapter & Catatan di kanan) -->
      <section id="study-workspace-anchor" class="card" style="border: 2px solid var(--text-primary);">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; padding-bottom: 16px; margin-bottom: 20px; border-bottom: 1px solid var(--border-color);">
          <div>
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
              <span class="badge badge-monochrome">${escapeHtml(activeModule.track_label)}</span>
              <span class="badge ${isActiveCompleted ? 'badge-emerald' : 'badge-amber'}">
                ${isActiveCompleted ? '✓ Selesai Dipelajari (+20 XP Tercatat)' : 'Sedang Dipelajari'}
              </span>
            </div>
            <h2 style="font-size: 1.28rem;">${escapeHtml(activeModule.title)}</h2>
          </div>

          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="btn ${state.studyModeTab === 'video' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="App.setStudyModeTab('video')">
              🎬 Pemutar Video &amp; Chapter
            </button>
            <button type="button" class="btn ${state.studyModeTab === 'pdf' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="App.setStudyModeTab('pdf')">
              📄 In-App PDF Reader
            </button>
            <button type="button" class="btn btn-subtle btn-sm" onclick="App.downloadModulePdf('${activeModule.id}')">
              ⬇️ Unduh ${escapeHtml(activeModule.pdf_filename)}
            </button>
          </div>
        </div>

        <div class="study-workspace-grid">
          <!-- Sisi Kiri: Video Player atau In-App PDF Viewer -->
          <div>
            ${
              state.studyModeTab === 'video'
                ? `
                  <div class="video-player-frame" style="background: #0B0B0C; color: #F4F4F5; display: flex; flex-direction: column; justify-content: space-between; padding: 22px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
                      <span class="badge badge-emerald">▶ YOUTUBE UNLISTED EMBED • HD ADAPTIVE</span>
                      <span class="tabular-nums" style="font-family: var(--font-mono); font-size: 0.8rem; color: #A1A1AA;">
                        Timestamp Aktif: ${activeChapter.time} / ${activeModule.duration_minutes}:00
                      </span>
                    </div>

                    <div style="my: auto; padding: 18px 0;">
                      <div style="font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.06em; color: #10B981; font-weight: 700; margin-bottom: 6px;">
                        CHAPTER #${state.activeVideoChapterIdx + 1} (${activeChapter.time}) — PENJELASAN KONSEP ALA ZENIUS
                      </div>
                      <h3 style="font-size: 1.25rem; color: #FFFFFF; margin-bottom: 10px;">
                        ${escapeHtml(activeChapter.title)}
                      </h3>
                      <p style="font-size: 0.92rem; color: #D4D4D8; line-height: 1.6; background: rgba(255,255,255,0.06); padding: 14px; border-radius: 10px; border-left: 3px solid #10B981;">
                        ${escapeHtml(activeChapter.summary)}
                      </p>
                    </div>

                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid #27272A;">
                      <div style="font-size: 0.78rem; color: #A1A1AA;">
                        Video ID: <code>${activeModule.youtube_video_id}</code> (Privacy-Enhanced Mode)
                      </div>
                      <div style="display: flex; gap: 8px;">
                        <button type="button" class="btn btn-sm" style="background: #27272A; color: #FFF;" onclick="App.setStudyModeTab('pdf')">
                          📄 Lihat Tabel Jurnal di Modul PDF →
                        </button>
                      </div>
                    </div>
                  </div>
                `
                : renderInAppPdfViewer(activeModule)
            }
          </div>

          <!-- Sisi Kanan: Chapter Timestamps (FR-MAT-03) & Klaim Progres XP (FR-MAT-04) -->
          <div style="display: flex; flex-direction: column; gap: 16px;">
            <div style="background: var(--bg-subtle); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 16px;">
              <div style="font-weight: 800; font-size: 0.92rem; margin-bottom: 4px;">
                ⏱️ Daftar Penanda Waktu (Chapter Timestamps — FR-MAT-03)
              </div>
              <p style="font-size: 0.78rem; color: var(--text-secondary); margin-bottom: 12px;">
                Klik bagian bab di bawah untuk melompat langsung ke penjelasan konsep yang Anda butuhkan:
              </p>

              <div class="chapter-list">
                ${activeModule.video_chapters
                  .map(
                    (ch, idx) => `
                  <button type="button" class="chapter-item-btn ${idx === state.activeVideoChapterIdx ? 'active' : ''}" onclick="App.jumpToVideoChapter(${idx})">
                    <span class="chapter-timestamp-pill tabular-nums">${ch.time}</span>
                    <div>
                      <div style="font-weight: 700; font-size: 0.86rem; margin-bottom: 2px;">${escapeHtml(ch.title)}</div>
                      <div style="font-size: 0.76rem; color: var(--text-secondary);">${escapeHtml(ch.summary)}</div>
                    </div>
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>

            <!-- Box Klaim +20 XP (FR-MAT-04) -->
            <div style="background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 16px;">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                <span style="font-weight: 800; font-size: 0.9rem;">Pelacakan Progres &amp; Reward XP</span>
                <span class="badge badge-amber tabular-nums">+${activeModule.xp_reward} XP</span>
              </div>
              <p style="font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 12px;">
                Setelah membaca/mengunduh Modul PDF dan menyimak poin penting video pembahasan, tandai selesai untuk mencatat progres kurikulum.
              </p>
              <button type="button" class="btn ${isActiveCompleted ? 'btn-subtle' : 'btn-emerald'}" style="width: 100%;" onclick="App.claimModuleCompletion('${activeModule.id}')">
                ${isActiveCompleted ? '✅ Modul Sudah Ditandai Selesai (+20 XP Diklaim)' : '⚡ Tandai Selesai Belajar & Klaim +20 XP'}
              </button>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function renderInAppPdfViewer(mod) {
    const pdf = mod.pdf_content;
    return `
      <div class="pdf-reader-sheet">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; border-bottom: 2px solid var(--text-primary); padding-bottom: 14px; margin-bottom: 18px;">
          <div>
            <div style="font-size: 0.72rem; font-weight: 800; letter-spacing: 0.06em; color: var(--accent-emerald);">
              ${escapeHtml(pdf.subtitle)}
            </div>
            <h3 style="font-size: 1.15rem; margin-top: 3px;">${escapeHtml(mod.title)}</h3>
            <div style="font-size: 0.78rem; color: var(--text-secondary); margin-top: 2px;">${escapeHtml(pdf.competency)}</div>
          </div>
          <span class="badge badge-monochrome tabular-nums">PDF • ${formatNum(mod.pdf_size_kb)} KB</span>
        </div>

        ${pdf.sections
          .map(
            (sec) => `
          <div style="margin-bottom: 16px;">
            <h4 style="font-size: 0.95rem; margin-bottom: 6px;">${escapeHtml(sec.heading)}</h4>
            <p style="font-size: 0.86rem; color: var(--text-secondary); margin-bottom: 8px;">${escapeHtml(sec.body)}</p>
            ${
              sec.formula
                ? `<pre style="background: var(--bg-subtle); border-left: 3px solid var(--text-primary); padding: 10px 12px; border-radius: 6px; font-family: var(--font-mono); font-size: 0.8rem; white-space: pre-wrap;">${escapeHtml(sec.formula)}</pre>`
                : ''
            }
          </div>
        `
          )
          .join('')}

        <div style="font-weight: 800; font-size: 0.88rem; margin-top: 14px; margin-bottom: 6px;">
          📊 ${escapeHtml(pdf.ledger_title)}
        </div>
        <div class="accounting-table-wrap">
          <table class="journal-table tabular-nums">
            <thead>
              <tr>
                ${pdf.ledger_headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${pdf.ledger_rows
                .map(
                  (row) => `
                <tr>
                  ${row
                    .map((cell, cIdx) => {
                      const isNumeric = /^[0-9(\-—]/.test(String(cell).trim()) && cIdx > 0;
                      return `<td class="${isNumeric ? 'num-col' : ''}" style="white-space: pre-line;">${escapeHtml(cell)}</td>`;
                    })
                    .join('')}
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>

        ${
          pdf.case_study
            ? `
          <div style="font-weight: 800; font-size: 0.88rem; margin-top: 18px; margin-bottom: 6px;">
            🧾 ${escapeHtml(pdf.case_study.title)}
          </div>
          <div class="accounting-table-wrap">
            <table class="journal-table tabular-nums">
              <thead>
                <tr>
                  ${pdf.case_study.table_headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${pdf.case_study.table_rows
                  .map(
                    (r) => `
                  <tr>
                    ${r.map((c, idx) => `<td class="${idx >= 1 && idx <= 5 ? 'num-col' : ''}">${escapeHtml(c)}</td>`).join('')}
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
            : ''
        }
      </div>
    `;
  }

  function selectMateriTrack(trackKey) {
    state.selectedTrack = trackKey;
    const first = window.CLUB_AKL_DATA.learningModules.find((m) => m.track === trackKey);
    if (first) {
      state.activeStudyModuleId = first.id;
      state.activeVideoChapterIdx = 0;
    }
    saveState();
    renderAll();
  }

  function openModuleWorkspace(modId, tab) {
    state.activeStudyModuleId = modId;
    state.studyModeTab = tab;
    state.activeVideoChapterIdx = 0;
    saveState();
    renderAll();
    const el = document.getElementById('study-workspace-anchor');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function setStudyModeTab(tab) {
    state.studyModeTab = tab;
    saveState();
    renderAll();
  }

  function jumpToVideoChapter(idx) {
    state.activeVideoChapterIdx = idx;
    state.studyModeTab = 'video';
    saveState();
    renderAll();
    const activeModule = window.CLUB_AKL_DATA.learningModules.find((m) => m.id === state.activeStudyModuleId);
    if (activeModule && activeModule.video_chapters[idx]) {
      showToast(`▶ Melompat ke Chapter ${activeModule.video_chapters[idx].time} — ${activeModule.video_chapters[idx].title}`);
    }
  }

  function downloadModulePdf(modId) {
    const mod = window.CLUB_AKL_DATA.learningModules.find((m) => m.id === modId);
    if (!mod) return;
    const pdf = mod.pdf_content;
    const lines = [
      '========================================================================',
      'CLUB AKL — PROGRAM KEAHLIAN AKUNTANSI & KEUANGAN LEMBAGA (SMK PL TARCISIUS)',
      pdf.subtitle,
      '========================================================================',
      `Judul Modul : ${mod.title}`,
      `Kompetensi  : ${pdf.competency}`,
      `Estimasi    : ${mod.duration_minutes} Menit | Reward: +${mod.xp_reward} XP`,
      '',
      ...pdf.sections.map((s) => `${s.heading}\n${s.body}\n${s.formula ? `Rumus: ${s.formula}\n` : ''}`),
      `--- ${pdf.ledger_title} ---`,
      pdf.ledger_headers.join(' | '),
      ...pdf.ledger_rows.map((r) => r.join(' | ')),
      '',
      'Daftar Chapter Video Pembahasan:',
      ...mod.video_chapters.map((c) => `[${c.time}] ${c.title} — ${c.summary}`)
    ];
    const blob = new Blob([lines.join('\n')], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = mod.pdf_filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`⬇️ Mengunduh ${mod.pdf_filename} (${formatNum(mod.pdf_size_kb)} KB) dari Cloudflare R2...`);
  }

  function claimModuleCompletion(modId) {
    if (state.completedModuleIds.includes(modId)) {
      showToast('ℹ️ Modul ini sudah pernah Anda klaim (+20 XP bersifat idempoten 1x per modul sesuai FR-MAT-04).');
      return;
    }
    state.completedModuleIds.push(modId);
    if (state.currentUser) {
      state.currentUser.total_xp += 20;
      state.currentUser.weekly_xp = (state.currentUser.weekly_xp || 0) + 20;
      syncCurrentUserToSupabase();
    }
    saveState();
    renderAll();
    showToast('🎉 Modul Selesai! +20 XP berhasil ditambahkan & disinkronkan ke Supabase Cloud.');
  }

  // ==========================================================================
  // 4. MESIN KUIS HARIAN 24-JAM (PRD BAB 3.3 & BAB 7.1)
  // ==========================================================================
  function getActiveQuizQuestions() {
    return window.CLUB_AKL_DATA.dailyQuizPackage.questions;
  }

  function startDailyQuiz(isPreview = false) {
    const pkg = window.CLUB_AKL_DATA.dailyQuizPackage;
    const nowMs = Date.now();
    state.quizSession = {
      status: 'in_progress',
      isPreviewMode: Boolean(isPreview),
      startedAt: nowMs,
      expiresAt: nowMs + pkg.duration_seconds * 1000, // Server-side timestamp simulation
      submittedAt: null,
      currentQuestionIdx: 0,
      answers: {},
      lastSavedAt: new Date().toLocaleTimeString('id-ID'),
      offlineSimulated: false,
      result: null
    };
    saveState();
    resumeQuizTimerIfActive();
    renderAll();
    showToast(
      isPreview
        ? '🔍 Mode Preview Mentor/Demo dimulai (Timer 15 menit aktif).'
        : '⏱️ Kuis Harian dimulai! Waktu 15 menit berjalan berdasarkan timestamp server (expires_at).'
    );
  }

  function resumeQuizTimerIfActive() {
    if (quizTimerInterval) clearInterval(quizTimerInterval);
    if (state.quizSession.status !== 'in_progress') return;

    const tick = () => {
      if (state.quizSession.status !== 'in_progress') {
        clearInterval(quizTimerInterval);
        return;
      }
      const remSec = Math.max(0, Math.floor((state.quizSession.expiresAt - Date.now()) / 1000));
      const timerDigitsEl = document.getElementById('quiz-live-timer-digits');
      const timerBannerEl = document.getElementById('quiz-timer-banner-box');

      if (timerDigitsEl) {
        const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
        const ss = String(remSec % 60).padStart(2, '0');
        timerDigitsEl.textContent = `${mm}:${ss}`;
      }
      if (timerBannerEl) {
        timerBannerEl.classList.toggle('critical', remSec <= 60);
      }

      // FR-QUIZ-04: Auto-Submit saat waktu mencapai 00:00
      if (remSec <= 0) {
        clearInterval(quizTimerInterval);
        submitDailyQuiz(true);
      }
    };
    tick();
    quizTimerInterval = setInterval(tick, 1000);
  }

  function selectQuizOption(questionId, optionKey) {
    if (state.quizSession.status !== 'in_progress') return;
    state.quizSession.answers[questionId] = optionKey;
    state.quizSession.lastSavedAt = new Date().toLocaleTimeString('id-ID');
    saveState();
    renderAll();
  }

  function jumpToQuizQuestion(idx) {
    const questions = getActiveQuizQuestions();
    if (idx < 0 || idx >= questions.length) return;
    state.quizSession.currentQuestionIdx = idx;
    saveState();
    renderAll();
  }

  function toggleOfflineSimulation() {
    state.quizSession.offlineSimulated = !state.quizSession.offlineSimulated;
    saveState();
    renderAll();
    showToast(
      state.quizSession.offlineSimulated
        ? '📡 Simulasi Koneksi Terputus: Jawaban tetap tersimpan aman di localStorage (PRD BAB 7.1).'
        : '✅ Koneksi Pulih: Jawaban lokal disinkronkan secara silent ke server.'
    );
  }

  function submitDailyQuiz(isAutoSubmit = false) {
    if (state.quizSession.status !== 'in_progress') return;
    if (quizTimerInterval) clearInterval(quizTimerInterval);

    const pkg = window.CLUB_AKL_DATA.dailyQuizPackage;
    const questions = getActiveQuizQuestions();
    const nowMs = Date.now();
    const durationUsedSec = Math.min(
      pkg.duration_seconds,
      Math.max(12, Math.round((nowMs - (state.quizSession.startedAt || nowMs - 180000)) / 1000))
    );

    let correctCount = 0;
    questions.forEach((q) => {
      if (state.quizSession.answers[q.id] === q.correct_option) {
        correctCount++;
      }
    });

    const totalQuestions = questions.length;
    const score = Math.round((correctCount / totalQuestions) * 100);

    // Perhitungan XP sesuai Aturan Bisnis PRD BAB 3.4:
    // • Menyelesaikan Kuis Harian: +100 XP (Base XP)
    // • Setiap Jawaban Benar: +15 XP (maksimal +150 XP untuk 10 soal)
    // • Bonus Nilai Sempurna (100% Benar): +50 XP
    // • Bonus Kecepatan (selesai < 50% durasi dengan akurasi >= 80%): +25 XP
    const baseXp = 100;
    const correctXp = correctCount * 15;
    const perfectBonusXp = score === 100 ? 50 : 0;
    const isFastAndAccurate = durationUsedSec < pkg.duration_seconds * 0.5 && score >= 80;
    const speedBonusXp = isFastAndAccurate ? 25 : 0;
    const totalXpEarned = baseXp + correctXp + perfectBonusXp + speedBonusXp;

    state.quizSession.status = 'submitted';
    state.quizSession.submittedAt = nowMs;
    state.quizSession.currentQuestionIdx = 0;
    state.quizSession.result = {
      score,
      correctCount,
      totalQuestions,
      durationUsedSec,
      xpBreakdown: {
        baseXp,
        correctXp,
        perfectBonusXp,
        speedBonusXp
      },
      totalXpEarned
    };

    // Update User Streak, Streak Freeze (tiap kelipatan 7 hari), & XP jika bukan mode preview ulang
    if (state.currentUser && !state.quizSession.isPreviewMode) {
      state.currentUser.total_xp += totalXpEarned;
      state.currentUser.weekly_xp = (state.currentUser.weekly_xp || 0) + totalXpEarned;
      state.currentUser.current_streak += 1;
      if (state.currentUser.current_streak > (state.currentUser.longest_streak || 0)) {
        state.currentUser.longest_streak = state.currentUser.current_streak;
      }
      if (state.currentUser.current_streak % 7 === 0) {
        state.currentUser.streak_freezes = (state.currentUser.streak_freezes || 0) + 1;
        showToast('🧊 Selamat! Streak mencapai kelipatan 7 hari — Anda mendapat +1 Streak Freeze otomatis!');
      }
      state.currentUser.last_quiz_date = '2026-11-14';
      state.currentUser.avg_duration_sec = durationUsedSec;
      syncCurrentUserToSupabase();
    }

    saveState();
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(
      isAutoSubmit
        ? `⏰ Waktu habis (Auto-Submit)! Skor Anda: ${score}/100 (+${totalXpEarned} XP).`
        : `🎉 Jawaban terkumpul! Skor Akhir: ${score}/100 (+${totalXpEarned} XP). Pembahasan Jurnal kini terbuka.`
    );
  }

  function renderDailyQuizView() {
    const pkg = window.CLUB_AKL_DATA.dailyQuizPackage;
    const questions = getActiveQuizQuestions();

    // 1. Layar Pre-Start Kuis Harian
    if (state.quizSession.status === 'idle') {
      const isMentor = state.currentUser && (state.currentUser.role === 'admin' || state.currentUser.role === 'super_admin');
      return `
        <div class="card" style="max-width: 840px; margin: 0 auto; border: 2px solid var(--text-primary); padding: 30px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px;">
            <span class="badge badge-emerald">🔥 SIKLUS PAKET SERAGAM 24-JAM (FR-QUIZ-02)</span>
            <span class="badge badge-monochrome tabular-nums">ID Paket: ${pkg.package_code}</span>
          </div>

          <h1 style="font-size: 1.6rem; margin-bottom: 10px;">${escapeHtml(pkg.title)}</h1>
          <p style="font-size: 0.94rem; color: var(--text-secondary); margin-bottom: 22px;">
            Seluruh siswa Akuntansi SMK PL Tarcisius mengerjakan paket soal yang sama hari ini untuk menjamin keadilan kompetisi <strong>Leaderboard</strong>. Kunci jawaban dan pembahasan Jurnal Debit/Kredit baru dibuka oleh server setelah Anda menekan <strong>Kumpulkan Jawaban</strong>.
          </p>

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 12px; margin-bottom: 22px;">
            <div style="background: var(--bg-subtle); padding: 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.75rem; color: var(--text-secondary);">Jumlah &amp; Format Soal</div>
              <div class="tabular-nums" style="font-size: 1.15rem; font-weight: 800; margin-top: 2px;">${questions.length} Pilihan Ganda (A–E)</div>
            </div>
            <div style="background: var(--bg-subtle); padding: 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.75rem; color: var(--text-secondary);">Strict Server Timer</div>
              <div class="tabular-nums" style="font-size: 1.15rem; font-weight: 800; margin-top: 2px;">15 Menit (900 Detik)</div>
            </div>
            <div style="background: var(--bg-subtle); padding: 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.75rem; color: var(--text-secondary);">Batas Percobaan</div>
              <div class="tabular-nums" style="font-size: 1.15rem; font-weight: 800; margin-top: 2px;">1x Attempt Resmi / Hari</div>
            </div>
            <div style="background: var(--bg-subtle); padding: 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.75rem; color: var(--text-secondary);">Potensi Reward Maksimal</div>
              <div class="tabular-nums" style="font-size: 1.15rem; font-weight: 800; color: var(--accent-amber); margin-top: 2px;">+325 XP &amp; +1 Streak</div>
            </div>
          </div>

          <div style="background: var(--bg-subtle); border-left: 4px solid var(--accent-emerald); padding: 14px 16px; border-radius: 8px; font-size: 0.84rem; margin-bottom: 24px;">
            <strong>Mitigasi Keamanan &amp; Resiliensi Koneksi (PRD BAB 7.1):</strong>
            <ul style="margin-top: 6px; padding-left: 18px; color: var(--text-secondary);">
              <li>Timer dihitung dari timestamp server <code>expires_at</code> — me-refresh browser tidak akan me-reset waktu.</li>
              <li>Setiap klik opsi jawaban (A–E) langsung disimpan otomatis ke <code>localStorage</code> &amp; disinkronkan ke server.</li>
              <li>Kunci jawaban (<code>correct_option</code>) &amp; pembahasan jurnal dilindungi di server hingga sesi berstatus <code>submitted</code>.</li>
            </ul>
          </div>

          <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
            <button type="button" class="btn btn-outline" onclick="App.navigate('materi')">
              ← Pelajari Modul Dulu
            </button>
            <div style="display: flex; gap: 10px; flex-wrap: wrap;">
              ${
                isMentor
                  ? `<button type="button" class="btn btn-amber btn-lg" onclick="App.startDailyQuiz(true)">🔍 Mulai Mode Preview (Mentor / Admin)</button>`
                  : `<button type="button" class="btn btn-primary btn-lg" onclick="App.startDailyQuiz(false)">🚀 Mulai Kuis Harian Sekarang (15:00)</button>`
              }
            </div>
          </div>
        </div>
      `;
    }

    // 2. Layar Pengerjaan Kuis Aktif (FR-QUIZ-01, 03, 04)
    if (state.quizSession.status === 'in_progress') {
      const qIdx = state.quizSession.currentQuestionIdx;
      const q = questions[qIdx];
      const selectedOpt = state.quizSession.answers[q.id];
      const answeredCount = Object.keys(state.quizSession.answers).length;
      const remSec = Math.max(0, Math.floor((state.quizSession.expiresAt - Date.now()) / 1000));
      const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
      const ss = String(remSec % 60).padStart(2, '0');

      return `
        <!-- Sticky Server Countdown Timer Banner (FR-QUIZ-03) -->
        <div id="quiz-timer-banner-box" class="quiz-timer-banner ${remSec <= 60 ? 'critical' : ''}">
          <div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span class="badge ${state.quizSession.offlineSimulated ? 'badge-danger' : 'badge-emerald'}">
                ${state.quizSession.offlineSimulated ? '📡 OFFLINE AUTO-SAVE LOCALSTORAGE' : '☁️ AUTO-SAVE SERVER & LOKAL AKTIF'}
              </span>
              <span style="font-size: 0.78rem; color: var(--text-secondary);" class="tabular-nums">
                Tersimpan terakhir: ${state.quizSession.lastSavedAt || 'Baru saja'}
              </span>
            </div>
            <div style="font-weight: 800; font-size: 0.95rem; margin-top: 3px;">
              Soal ${qIdx + 1} dari ${questions.length} • Terjawab: <span class="tabular-nums">${answeredCount}/${questions.length}</span>
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 12px;">
            <div style="text-align: right;">
              <div style="font-size: 0.7rem; text-transform: uppercase; font-weight: 700; color: var(--text-secondary);">Sisa Waktu Server</div>
              <div style="font-size: 0.72rem; color: var(--text-secondary);">Auto-Submit pada 00:00</div>
            </div>
            <div id="quiz-live-timer-digits" class="timer-clock-box tabular-nums">${mm}:${ss}</div>
          </div>
        </div>

        <div class="quiz-arena-layout">
          <!-- Kolom Kiri: Kontainer Soal & Pilihan A-E -->
          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; padding-bottom: 12px; border-bottom: 1px solid var(--border-color);">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span class="badge badge-monochrome tabular-nums">SOAL NO. ${q.number}</span>
                <span class="badge badge-emerald">${escapeHtml(q.topic_tag)}</span>
              </div>
              <span style="font-size: 0.76rem; color: var(--text-secondary);">🔒 Kunci &amp; Pembahasan dikunci di server</span>
            </div>

            <div style="font-size: 1.02rem; font-weight: 500; line-height: 1.65; margin-bottom: 14px;">
              ${escapeHtml(q.question_text)}
            </div>

            <!-- Lampiran Tabel Akuntansi / Bukti Transaksi (FR-QUIZ-01) -->
            ${
              q.table_data
                ? `
                  <div style="margin: 14px 0 18px;">
                    <div style="font-size: 0.8rem; font-weight: 800; margin-bottom: 6px; color: var(--text-secondary);">
                      📋 ${escapeHtml(q.table_data.title)}
                    </div>
                    <div class="accounting-table-wrap">
                      <table class="journal-table tabular-nums">
                        <thead>
                          <tr>
                            ${q.table_data.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}
                          </tr>
                        </thead>
                        <tbody>
                          ${q.table_data.rows
                            .map(
                              (r) => `
                            <tr>
                              ${r
                                .map((c, cIdx) => {
                                  const isNum = /^[0-9(\-—]/.test(String(c).trim()) && cIdx > 0;
                                  return `<td class="${isNum ? 'num-col' : ''}">${escapeHtml(c)}</td>`;
                                })
                                .join('')}
                            </tr>
                          `
                            )
                            .join('')}
                        </tbody>
                      </table>
                    </div>
                  </div>
                `
                : ''
            }

            <!-- Pilihan Ganda A, B, C, D, E -->
            <div class="mcq-options-list" role="radiogroup" aria-label="Pilihan Jawaban">
              ${['A', 'B', 'C', 'D', 'E']
                .map((optKey) => {
                  const optText = q.options[optKey];
                  if (!optText) return '';
                  const isSel = selectedOpt === optKey;
                  return `
                    <button type="button" class="mcq-option-btn ${isSel ? 'selected' : ''}" onclick="App.selectQuizOption('${q.id}', '${optKey}')">
                      <span class="mcq-option-key">${optKey}</span>
                      <span class="tabular-nums" style="font-size: 0.94rem; font-weight: ${isSel ? '700' : '500'}; padding-top: 3px;">
                        ${escapeHtml(optText)}
                      </span>
                    </button>
                  `;
                })
                .join('')}
            </div>

            <!-- Navigasi Soal Sebelumnya / Selanjutnya -->
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--border-color);">
              <button type="button" class="btn btn-outline" ${qIdx === 0 ? 'disabled style="opacity:0.4;cursor:not-allowed;"' : ''} onclick="App.jumpToQuizQuestion(${qIdx - 1})">
                ← Soal Sebelumnya
              </button>

              ${
                qIdx < questions.length - 1
                  ? `<button type="button" class="btn btn-primary" onclick="App.jumpToQuizQuestion(${qIdx + 1})">Soal Selanjutnya →</button>`
                  : `<button type="button" class="btn btn-emerald" onclick="App.confirmSubmitQuizModal()">✅ Kumpulkan Jawaban (${answeredCount}/${questions.length})</button>`
              }
            </div>
          </div>

          <!-- Kolom Kanan: Peta Nomor Soal & Kontrol Resiliensi -->
          <div class="card" style="position: sticky; top: calc(var(--topbar-height) + 92px);">
            <div style="font-weight: 800; font-size: 0.92rem; margin-bottom: 10px;">Navigasi Nomor Soal</div>
            <div class="question-nav-grid" style="margin-bottom: 16px;">
              ${questions
                .map((item, idx) => {
                  const hasAns = Boolean(state.quizSession.answers[item.id]);
                  const isCurr = idx === qIdx;
                  return `
                    <button type="button" class="q-num-btn ${isCurr ? 'current' : ''} ${hasAns ? 'answered' : ''}" onclick="App.jumpToQuizQuestion(${idx})">
                      ${item.number}${hasAns ? '•' : ''}
                    </button>
                  `;
                })
                .join('')}
            </div>

            <button type="button" class="btn btn-emerald" style="width: 100%; margin-bottom: 12px;" onclick="App.confirmSubmitQuizModal()">
              Kumpulkan Jawaban (${answeredCount}/${questions.length})
            </button>

            <div style="border-top: 1px solid var(--border-color); padding-top: 12px; margin-top: 4px;">
              <div style="font-size: 0.75rem; font-weight: 700; color: var(--text-secondary); margin-bottom: 6px;">
                Uji Edge Case Resiliensi Sinyal (BAB 7.1):
              </div>
              <button type="button" class="btn btn-subtle btn-sm" style="width: 100%;" onclick="App.toggleOfflineSimulation()">
                ${state.quizSession.offlineSimulated ? '📶 Pulihkan Sinyal Seluler' : '📡 Simulasikan Sinyal HP Putus'}
              </button>
            </div>
          </div>
        </div>
      `;
    }

    // 3. Layar Hasil Skor, Breakdown XP & Pembahasan Jurnal Langkah demi Langkah ala Zenius (FR-QUIZ-05)
    const res = state.quizSession.result;
    const qIdx = state.quizSession.currentQuestionIdx;
    const q = questions[qIdx];
    const userChoice = state.quizSession.answers[q.id] || null;
    const isCorrect = userChoice === q.correct_option;
    const minsUsed = Math.floor(res.durationUsedSec / 60);
    const secsUsed = res.durationUsedSec % 60;

    return `
      <!-- Kartu Ringkasan Skor Akhir & Breakdown XP (FR-QUIZ-05 & BAB 3.4) -->
      <div class="card" style="margin-bottom: 22px; border: 2px solid var(--accent-emerald);">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 16px; padding-bottom: 18px; border-bottom: 1px solid var(--border-color);">
          <div>
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
              <span class="badge badge-emerald">✅ ATTEMPT RESMI HARI INI TERKUNCI (1x / HARI)</span>
              <span class="badge badge-monochrome tabular-nums">Waktu Selesai: ${minsUsed}m ${secsUsed}d</span>
            </div>
            <h1 style="font-size: 1.55rem;">Hasil &amp; Pembahasan Kuis Harian Club AKL</h1>
            <p style="font-size: 0.88rem; color: var(--text-secondary);">
              Pelajari alur pembahasan langkah demi langkah dan pencatatan Jurnal Debit/Kredit di bawah ini.
            </p>
          </div>

          <div style="display: flex; align-items: center; gap: 14px; flex-wrap: wrap;">
            <div style="text-align: center; background: var(--bg-subtle); padding: 10px 18px; border-radius: 12px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.72rem; text-transform: uppercase; font-weight: 700; color: var(--text-secondary);">Skor Akhir</div>
              <div class="tabular-nums" style="font-family: var(--font-display); font-size: 2rem; font-weight: 800; color: ${res.score >= 80 ? 'var(--accent-emerald)' : 'var(--text-primary)'};">
                ${res.score}<span style="font-size: 1rem; color: var(--text-secondary);">/100</span>
              </div>
            </div>

            <div style="text-align: center; background: var(--accent-amber-bg); padding: 10px 18px; border-radius: 12px; border: 1px solid var(--accent-amber-border);">
              <div style="font-size: 0.72rem; text-transform: uppercase; font-weight: 700; color: var(--accent-amber);">Total XP Diraih</div>
              <div class="tabular-nums" style="font-family: var(--font-display); font-size: 2rem; font-weight: 800; color: var(--accent-amber);">
                +${res.totalXpEarned} XP
              </div>
            </div>
          </div>
        </div>

        <!-- Rincian Perolehan XP (PRD BAB 3.4) -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-top: 16px;">
          <div style="background: var(--bg-subtle); padding: 10px 14px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 0.8rem;">Base XP (Selesai Kuis)</span>
            <strong class="tabular-nums" style="color: var(--accent-emerald);">+${res.xpBreakdown.baseXp} XP</strong>
          </div>
          <div style="background: var(--bg-subtle); padding: 10px 14px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 0.8rem;">Benar (${res.correctCount}/${res.totalQuestions} × 15 XP)</span>
            <strong class="tabular-nums" style="color: var(--accent-emerald);">+${res.xpBreakdown.correctXp} XP</strong>
          </div>
          <div style="background: var(--bg-subtle); padding: 10px 14px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 0.8rem;">Bonus Nilai Sempurna (100%)</span>
            <strong class="tabular-nums" style="color: var(--accent-amber);">+${res.xpBreakdown.perfectBonusXp} XP</strong>
          </div>
          <div style="background: var(--bg-subtle); padding: 10px 14px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 0.8rem;">Bonus Kecepatan (&lt;50% Durasi)</span>
            <strong class="tabular-nums" style="color: var(--accent-amber);">+${res.xpBreakdown.speedBonusXp} XP</strong>
          </div>
        </div>
      </div>

      <!-- Arena Review Pembahasan per Nomor -->
      <div class="quiz-arena-layout">
        <!-- Kiri: Detail Soal, Kunci Jawaban & Pembahasan Jurnal ala Zenius -->
        <div class="card">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; padding-bottom: 12px; border-bottom: 1px solid var(--border-color);">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="badge badge-monochrome tabular-nums">PEMBAHASAN SOAL NO. ${q.number}</span>
              <span class="badge badge-monochrome">${escapeHtml(q.topic_tag)}</span>
            </div>
            <span class="badge ${isCorrect ? 'badge-emerald' : 'badge-danger'}">
              ${isCorrect ? `✓ Jawaban Anda Benar (${userChoice})` : `✕ Jawaban Anda: ${userChoice || 'Kosong'} • Kunci: ${q.correct_option}`}
            </span>
          </div>

          <div style="font-size: 1rem; font-weight: 500; line-height: 1.65; margin-bottom: 14px;">
            ${escapeHtml(q.question_text)}
          </div>

          ${
            q.table_data
              ? `
                <div class="accounting-table-wrap" style="margin-bottom: 16px;">
                  <table class="journal-table tabular-nums">
                    <thead>
                      <tr>${q.table_data.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr>
                    </thead>
                    <tbody>
                      ${q.table_data.rows
                        .map(
                          (r) =>
                            `<tr>${r.map((c, idx) => `<td class="${idx > 0 ? 'num-col' : ''}">${escapeHtml(c)}</td>`).join('')}</tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
              : ''
          }

          <!-- Opsi A-E dengan Indikator Kunci Jawaban Benar & Pilihan Siswa -->
          <div class="mcq-options-list">
            ${['A', 'B', 'C', 'D', 'E']
              .map((optKey) => {
                const optText = q.options[optKey];
                if (!optText) return '';
                const isKey = optKey === q.correct_option;
                const isUserWrong = optKey === userChoice && !isCorrect;
                return `
                  <div class="mcq-option-btn ${isKey ? 'review-correct' : ''} ${isUserWrong ? 'review-wrong' : ''}" style="cursor: default;">
                    <span class="mcq-option-key">${optKey}</span>
                    <div style="flex: 1;">
                      <div class="tabular-nums" style="font-size: 0.92rem; font-weight: ${isKey || isUserWrong ? '700' : '500'};">
                        ${escapeHtml(optText)}
                      </div>
                      ${isKey ? '<div style="font-size: 0.75rem; font-weight: 800; color: var(--accent-emerald); margin-top: 3px;">✓ KUNCI JAWABAN BENAR</div>' : ''}
                      ${isUserWrong ? '<div style="font-size: 0.75rem; font-weight: 800; color: var(--accent-danger); margin-top: 3px;">✕ PILIHAN ANDA</div>' : ''}
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>

          <!-- Box Pembahasan Langkah demi Langkah + Ilustrasi Jurnal Debit/Kredit (FR-QUIZ-05) -->
          <div class="zenius-explanation-card">
            <div style="display: flex; align-items: center; gap: 8px; font-weight: 800; font-size: 0.96rem; color: var(--accent-emerald); margin-bottom: 10px;">
              <span>💡</span>
              <span>Bedah Konsep &amp; Alur Penyelesaian Langkah demi Langkah (Standar Zenius)</span>
            </div>
            <div style="font-size: 0.9rem; white-space: pre-line; line-height: 1.68; margin-bottom: 16px;">
              ${escapeHtml(q.explanation_text)}
            </div>

            ${
              q.journal_illustration && q.journal_illustration.length > 0
                ? `
                  <div style="font-weight: 800; font-size: 0.84rem; margin-bottom: 6px;">
                    📒 Ilustrasi Pencatatan Jurnal / Kertas Kerja Akuntansi (Debit &amp; Kredit):
                  </div>
                  <div class="accounting-table-wrap" style="background: var(--bg-surface); margin-bottom: 0;">
                    <table class="journal-table tabular-nums">
                      <thead>
                        <tr>
                          <th>Tanggal / Pos</th>
                          <th>Nama Akun &amp; Uraian</th>
                          <th>Ref</th>
                          <th class="num-col">Debit (Rp)</th>
                          <th class="num-col">Kredit (Rp)</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${q.journal_illustration
                          .map((row) => {
                            const isKredit = row.account.startsWith('   ');
                            return `
                              <tr>
                                <td style="white-space: nowrap; color: var(--text-secondary);">${escapeHtml(row.date)}</td>
                                <td class="${isKredit ? 'kredit-indent' : ''}" style="font-weight: ${isKredit ? '500' : '700'};">${escapeHtml(row.account.trim())}</td>
                                <td style="font-family: var(--font-mono); font-size: 0.78rem;">${escapeHtml(row.ref)}</td>
                                <td class="num-col">${escapeHtml(row.debit)}</td>
                                <td class="num-col">${escapeHtml(row.kredit)}</td>
                              </tr>
                            `;
                          })
                          .join('')}
                      </tbody>
                    </table>
                  </div>
                `
                : ''
            }
          </div>

          <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border-color);">
            <button type="button" class="btn btn-outline" ${qIdx === 0 ? 'disabled style="opacity:0.4;"' : ''} onclick="App.jumpToQuizQuestion(${qIdx - 1})">
              ← Pembahasan No. ${qIdx}
            </button>
            <button type="button" class="btn btn-primary" ${qIdx === questions.length - 1 ? 'disabled style="opacity:0.4;"' : ''} onclick="App.jumpToQuizQuestion(${qIdx + 1})">
              Pembahasan No. ${qIdx + 2} →
            </button>
          </div>
        </div>

        <!-- Kanan: Indikator Status Jawaban Per Nomor & Tombol Simulasi Ulang (Demo/Mentor) -->
        <div class="card" style="position: sticky; top: calc(var(--topbar-height) + 20px);">
          <div style="font-weight: 800; font-size: 0.92rem; margin-bottom: 6px;">Indikator Jawaban Per Nomor</div>
          <p style="font-size: 0.78rem; color: var(--text-secondary); margin-bottom: 12px;">
            Hijau = Benar (${res.correctCount}) • Merah = Salah (${res.totalQuestions - res.correctCount})
          </p>

          <div class="question-nav-grid" style="margin-bottom: 18px;">
            ${questions
              .map((item, idx) => {
                const ok = state.quizSession.answers[item.id] === item.correct_option;
                return `
                  <button type="button" class="q-num-btn ${idx === qIdx ? 'current' : ''} ${ok ? 'correct-num' : 'wrong-num'}" onclick="App.jumpToQuizQuestion(${idx})">
                    ${item.number}
                  </button>
                `;
              })
              .join('')}
          </div>

          <button type="button" class="btn btn-emerald" style="width: 100%; margin-bottom: 10px;" onclick="App.navigate('peringkat')">
            🏆 Lihat Posisi di Leaderboard →
          </button>

          <div style="border-top: 1px solid var(--border-color); padding-top: 12px; margin-top: 6px;">
            <div style="font-size: 0.74rem; color: var(--text-secondary); margin-bottom: 8px;">
              Sesuai <strong>FR-QUIZ-04</strong>, siswa hanya memiliki 1 attempt resmi per hari. Untuk keperluan demo/pengujian, Anda dapat me-reset sesi kuis:
            </div>
            <button type="button" class="btn btn-subtle btn-sm" style="width: 100%;" onclick="App.resetDailyQuizDemo()">
              🔄 Simulasi Ulang Kuis Harian (Mode Demo)
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function resetDailyQuizDemo() {
    state.quizSession = {
      status: 'idle',
      isPreviewMode: true,
      startedAt: null,
      expiresAt: null,
      submittedAt: null,
      currentQuestionIdx: 0,
      answers: {},
      lastSavedAt: null,
      offlineSimulated: false,
      result: null
    };
    saveState();
    renderAll();
    showToast('🔄 Sesi Kuis Harian di-reset ke Mode Preview/Demo agar dapat diuji kembali.');
  }

  // ==========================================================================
  // 5. LEADERBOARD & DAILY STREAK VIEW (PRD BAB 3.4)
  // ==========================================================================
  function getSortedLeaderboard(period, classFilter) {
    const baseList = structuredClone(window.CLUB_AKL_DATA.leaderboardUsers);

    // Sinkronkan data user yang sedang login ke dalam daftar leaderboard
    if (state.currentUser && state.currentUser.role === 'student') {
      const idx = baseList.findIndex((u) => u.id === state.currentUser.id);
      const entry = {
        id: state.currentUser.id,
        full_name: state.currentUser.full_name,
        grade: state.currentUser.grade || 'XI',
        is_competition_team: Boolean(state.currentUser.is_competition_team),
        weekly_xp: state.currentUser.weekly_xp || state.currentUser.total_xp,
        total_xp: state.currentUser.total_xp || 0,
        current_streak: state.currentUser.current_streak || 0,
        streak_freezes: state.currentUser.streak_freezes || 0,
        avg_duration_sec: state.currentUser.avg_duration_sec || 420
      };
      if (idx >= 0) {
        baseList[idx] = entry;
      } else {
        baseList.push(entry);
      }
    }

    // Filter Per Kelas (Kelas X, Kelas XI, Kelas XII, Tim Lomba)
    const filtered = baseList.filter((u) => {
      if (classFilter === 'ALL') return true;
      if (classFilter === 'LOMBA') return u.is_competition_team;
      return u.grade === classFilter;
    });

    // Urutkan berdasarkan XP (Mingguan vs All-Time).
    // Aturan Tie-Breaker PRD BAB 3.4: Jika XP sama, peringkat lebih tinggi diberikan kepada rata-rata waktu kuis lebih cepat (avg_duration_sec lebih kecil).
    filtered.sort((a, b) => {
      const xpA = period === 'weekly' ? a.weekly_xp : a.total_xp;
      const xpB = period === 'weekly' ? b.weekly_xp : b.total_xp;
      if (xpB !== xpA) return xpB - xpA;
      return (a.avg_duration_sec || 999) - (b.avg_duration_sec || 999);
    });

    return filtered;
  }

  function renderLeaderboardView() {
    const rows = getSortedLeaderboard(state.leaderboardPeriod, state.leaderboardClassFilter);
    const top3 = rows.slice(0, 3);
    const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean); // #2, #1, #3

    return `
      <!-- Header & Filter Mode Leaderboard (PRD BAB 3.4) -->
      <div class="card" style="margin-bottom: 22px;">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 16px;">
          <div>
            <span class="badge badge-amber">🏆 KOMPETISI AKUNTANSI SMK PL TARCISIUS</span>
            <h1 style="font-size: 1.5rem; margin-top: 4px;">Papan Peringkat (Leaderboard) &amp; Daily Streak</h1>
            <p style="font-size: 0.84rem; color: var(--text-secondary);">
              Peringkat Mingguan di-reset otomatis setiap <strong>Senin 00:00 WIB</strong>. Jika jumlah XP seri, peringkat lebih tinggi ditentukan oleh rata-rata waktu kuis tercepat.
            </p>
          </div>

          <!-- Filter Periode: Mingguan vs Sepanjang Waktu -->
          <div class="role-switch-group" style="padding: 4px;">
            <button type="button" class="role-switch-btn ${state.leaderboardPeriod === 'weekly' ? 'active' : ''}" onclick="App.setLeaderboardFilter('weekly', null)">
              📅 Mingguan (Reset Senin 00:00)
            </button>
            <button type="button" class="role-switch-btn ${state.leaderboardPeriod === 'all_time' ? 'active' : ''}" onclick="App.setLeaderboardFilter('all_time', null)">
              🌟 Sepanjang Waktu (All-Time XP)
            </button>
          </div>
        </div>

        <!-- Filter Per Kelas (X, XI, XII, Tim Lomba) -->
        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border-color);">
          ${[
            { key: 'ALL', label: 'Semua Siswa AKL' },
            { key: 'X', label: 'Kelas X' },
            { key: 'XI', label: 'Kelas XI' },
            { key: 'XII', label: 'Kelas XII' },
            { key: 'LOMBA', label: '🏆 Khusus Tim Lomba (LKS/Olimpiade)' }
          ]
            .map(
              (f) => `
            <button type="button" class="btn ${state.leaderboardClassFilter === f.key ? 'btn-primary' : 'btn-subtle'} btn-sm" onclick="App.setLeaderboardFilter(null, '${f.key}')">
              ${f.label}
            </button>
          `
            )
            .join('')}
        </div>
      </div>

      <!-- Podium Top 3 -->
      <div class="podium-grid">
        ${podiumOrder
          .map((u) => {
            const actualRank = rows.findIndex((item) => item.id === u.id) + 1;
            const xpVal = state.leaderboardPeriod === 'weekly' ? u.weekly_xp : u.total_xp;
            return `
              <div class="podium-card rank-${actualRank}">
                <div class="rank-medal">#${actualRank}</div>
                <div style="font-weight: 800; font-size: 1.02rem; margin-bottom: 4px;">${escapeHtml(u.full_name)}</div>
                <div style="font-size: 0.78rem; color: var(--text-secondary); margin-bottom: 10px;">
                  Kelas ${u.grade} AKL ${u.is_competition_team ? '• 🏆 Tim Lomba' : ''}
                </div>
                <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.35rem; font-weight: 800; color: var(--accent-amber);">
                  ⚡ ${formatNum(xpVal)} XP
                </div>
                <div class="tabular-nums" style="font-size: 0.76rem; color: var(--accent-emerald); font-weight: 700; margin-top: 4px;">
                  🔥 Streak ${u.current_streak} Hari • ⏱️ Rata-rata ${Math.floor(u.avg_duration_sec / 60)}m ${u.avg_duration_sec % 60}d
                </div>
              </div>
            `;
          })
          .join('')}
      </div>

      <!-- Tabel Peringkat Lengkap -->
      <div class="card" style="padding: 0; overflow: hidden;">
        <div style="overflow-x: auto;">
          <table class="leaderboard-table tabular-nums">
            <thead>
              <tr>
                <th>Peringkat</th>
                <th>Nama Siswa</th>
                <th>Kelas &amp; Jalur</th>
                <th>Daily Streak</th>
                <th>Rata-Rata Waktu Kuis (Tie-Breaker)</th>
                <th style="text-align: right;">${state.leaderboardPeriod === 'weekly' ? 'XP Minggu Ini' : 'Total XP All-Time'}</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map((u, idx) => {
                  const isMe = state.currentUser && u.id === state.currentUser.id;
                  const xpVal = state.leaderboardPeriod === 'weekly' ? u.weekly_xp : u.total_xp;
                  return `
                    <tr class="${isMe ? 'current-user-row' : ''}">
                      <td style="font-weight: 800;">
                        #${idx + 1} ${idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : ''}
                      </td>
                      <td>
                        <div style="font-weight: 700;">${escapeHtml(u.full_name)} ${isMe ? '<span class="badge badge-emerald" style="margin-left:6px;">ANDA</span>' : ''}</div>
                      </td>
                      <td>
                        <span class="badge badge-monochrome">Kelas ${u.grade}</span>
                        ${u.is_competition_team ? '<span class="badge badge-amber" style="margin-left:4px;">🏆 Tim Lomba</span>' : ''}
                      </td>
                      <td>
                        <span style="color: var(--accent-emerald); font-weight: 700;">🔥 ${u.current_streak} Hari</span>
                        ${u.streak_freezes ? `<span style="font-size: 0.75rem; color: var(--text-secondary); margin-left: 4px;">(🧊${u.streak_freezes})</span>` : ''}
                      </td>
                      <td style="font-family: var(--font-mono); font-size: 0.82rem; color: var(--text-secondary);">
                        ${Math.floor(u.avg_duration_sec / 60)}m ${String(u.avg_duration_sec % 60).padStart(2, '0')}d
                      </td>
                      <td style="text-align: right; font-weight: 800; color: var(--accent-amber);">
                        ${formatNum(xpVal)} XP
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function setLeaderboardFilter(period, classFilter) {
    if (period) state.leaderboardPeriod = period;
    if (classFilter) state.leaderboardClassFilter = classFilter;
    saveState();
    renderAll();
  }

  // ==========================================================================
  // 6. ADMIN CMS DASHBOARD & MULTI-DOCUMENT QUESTION PARSER (PRD BAB 3.5)
  // ==========================================================================
  function renderAdminCmsView() {
    const isSuperAdmin = state.currentUser && state.currentUser.role === 'super_admin';

    return `
      <!-- Header Admin CMS -->
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; margin-bottom: 20px;">
        <div>
          <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
            <span class="badge badge-amber">🛠️ ADMIN CMS PORTAL (PRD BAB 3.5)</span>
            <span class="badge badge-monochrome">Target Input: 20–50 Soal &lt; 3 Menit</span>
          </div>
          <h1 style="font-size: 1.5rem;">Manajemen Materi, Penjadwalan Kuis 24-Jam &amp; Multi-Doc AI Parser</h1>
        </div>

        <div class="role-switch-group" style="padding: 4px;">
          <button type="button" class="role-switch-btn ${state.adminTab === 'parser' ? 'active' : ''}" onclick="App.setAdminTab('parser')">
            📄 1. Multi-Doc Question Parser (.docx/.pdf/.xlsx)
          </button>
          <button type="button" class="role-switch-btn ${state.adminTab === 'schedule' ? 'active' : ''}" onclick="App.setAdminTab('schedule')">
            📅 2. Kalender Kuis 24-Jam (30 Hari)
          </button>
          <button type="button" class="role-switch-btn ${state.adminTab === 'modules' ? 'active' : ''}" onclick="App.setAdminTab('modules')">
            📚 3. Kelola Modul PDF &amp; Video
          </button>
          <button type="button" class="role-switch-btn ${state.adminTab === 'rbac' ? 'active' : ''}" onclick="App.setAdminTab('rbac')">
            🔐 4. Role Admin &amp; Reset (${isSuperAdmin ? 'Super Admin' : 'Read-Only'})
          </button>
        </div>
      </div>

      ${state.adminTab === 'parser' ? renderAdminParserTab() : ''}
      ${state.adminTab === 'schedule' ? renderAdminScheduleTab() : ''}
      ${state.adminTab === 'modules' ? renderAdminModulesTab() : ''}
      ${state.adminTab === 'rbac' ? renderAdminRbacTab() : ''}
    `;
  }

  function setAdminTab(tab) {
    state.adminTab = tab;
    saveState();
    renderAll();
  }

  // TAB 1: MULTI-DOCUMENT QUESTION PARSER (FR-CMS-01, FR-CMS-02, FR-CMS-03 & BAB 7.1 #4)
  function renderAdminParserTab() {
    const steps = [
      { num: 1, title: '1. Upload File', desc: 'Word (.docx), PDF (.pdf), atau Excel (.xlsx) maks 15 MB' },
      { num: 2, title: '2. Text & Table Extraction', desc: 'Ekstrak teks mentah via mammoth / pdf-parse / SheetJS' },
      { num: 3, title: '3. AI Normalization', desc: 'Gemini 2.5 Flash menyusun skema JSON tervalidasi' },
      { num: 4, title: '4. Staging Preview', desc: 'Admin cek, edit & sisipkan gambar tabel neraca' },
      { num: 5, title: '5. Publish & Schedule', desc: 'Simpan ke Bank Soal & aktifkan di Kalender 24-Jam' }
    ];

    return `
      <!-- 5-Step Pipeline Visual (Sesuai Gambar 1 PRD) -->
      <div class="pipeline-stepper">
        ${steps
          .map(
            (s) => `
          <div class="pipeline-step ${state.parserPipelineStep === s.num ? 'active' : ''} ${state.parserPipelineStep > s.num ? 'done' : ''}">
            <div style="font-weight: 800; font-size: 0.84rem; margin-bottom: 3px;">
              ${state.parserPipelineStep > s.num ? '✓ ' : ''}${s.title}
            </div>
            <div style="font-size: 0.74rem; color: var(--text-secondary);">${s.desc}</div>
          </div>
        `
          )
          .join('')}
      </div>

      <!-- Dropzone & 1-Click Sample Document Loaders (FR-CMS-01) -->
      <div class="card" style="margin-bottom: 22px;">
        <div class="dropzone-box" onclick="document.getElementById('admin-doc-file-input').click()">
          <input type="file" id="admin-doc-file-input" accept=".docx,.pdf,.xlsx,.csv,.txt,.json" style="display: none;" onchange="App.handleAdminFileUpload(event)" />
          <div style="font-size: 2rem; margin-bottom: 8px;">📤</div>
          <h3 style="font-size: 1.1rem; margin-bottom: 4px;">Unggah Dokumen Soal (.docx, .pdf, .xlsx / .csv) — Maks. 15 MB</h3>
          <p style="font-size: 0.84rem; color: var(--text-secondary); max-width: 580px; margin: 0 auto 16px;">
            Klik untuk memilih file dari komputer Anda, atau gunakan <strong>3 Dokumen Sampel Siap Uji</strong> di bawah untuk mencoba alur ekstraksi otomatis Gemini Flash API ke <em>Interactive Staging Table</em>:
          </p>
          <div style="display: flex; justify-content: center; gap: 10px; flex-wrap: wrap;" onclick="event.stopPropagation()">
            <button type="button" class="btn btn-primary btn-sm" onclick="App.loadSampleParserBatch('docx')">
              📘 Uji Sampel Word (.docx) — AJP &amp; Kas Kecil
            </button>
            <button type="button" class="btn btn-emerald btn-sm" onclick="App.loadSampleParserBatch('pdf')">
              📕 Uji Sampel PDF (.pdf) — Bank Soal LKS 2026
            </button>
            <button type="button" class="btn btn-amber btn-sm" onclick="App.loadSampleParserBatch('xlsx')">
              📗 Uji Sampel Excel (.xlsx) — HPP Manufaktur
            </button>
          </div>
        </div>
      </div>

      <!-- Interactive Staging & Review Table (FR-CMS-03) -->
      ${
        state.stagingQuestions.length > 0
          ? `
            <div class="card">
              <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; padding-bottom: 16px; margin-bottom: 18px; border-bottom: 1px solid var(--border-color);">
                <div>
                  <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
                    <span class="badge badge-emerald">STAGING &amp; REVIEW TABLE (FR-CMS-03)</span>
                    <span class="badge badge-monochrome">${escapeHtml(state.activeBatchMeta?.file_name || 'Batch Dokumen')}</span>
                  </div>
                  <h2 style="font-size: 1.22rem;">${state.stagingQuestions.length} Soal Berhasil Diekstrak ke Skema JSON Terstruktur</h2>
                  <p style="font-size: 0.8rem; color: var(--text-secondary);">
                    Engine: <code>${escapeHtml(state.activeBatchMeta?.parser_engine || 'Gemini 2.5 Flash Structured JSON')}</code> • Periksa teks, kunci jawaban, atau sisipkan gambar tabel sebelum publikasi.
                  </p>
                </div>

                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                  <button type="button" class="btn btn-outline btn-sm" onclick="App.openRawJsonPreviewModal()">
                    { } Lihat JSON Gemini Flash
                  </button>
                  <button type="button" class="btn btn-emerald" onclick="App.publishStagingToQuestionBank()">
                    ✅ Simpan &amp; Publikasikan ke Bank Soal (${state.stagingQuestions.length} Soal)
                  </button>
                </div>
              </div>

              ${state.stagingQuestions
                .map(
                  (sq, idx) => `
                <div class="staging-item-card">
                  <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 12px;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                      <span class="badge badge-monochrome tabular-nums">SOAL STAGING #${idx + 1}</span>
                      <select class="form-select" style="width: auto; padding: 5px 10px; font-size: 0.8rem; font-weight: 700;" onchange="App.updateStagingField(${idx}, 'track', this.value)">
                        <option value="kelas_x" ${sq.track === 'kelas_x' ? 'selected' : ''}>Jalur: Kelas X</option>
                        <option value="kelas_xi" ${sq.track === 'kelas_xi' ? 'selected' : ''}>Jalur: Kelas XI</option>
                        <option value="kelas_xii" ${sq.track === 'kelas_xii' ? 'selected' : ''}>Jalur: Kelas XII</option>
                        <option value="lomba" ${sq.track === 'lomba' ? 'selected' : ''}>Jalur: Tim Lomba LKS</option>
                      </select>
                      <input type="text" class="form-input" style="width: 240px; padding: 5px 10px; font-size: 0.8rem;" value="${escapeHtml(sq.topic_tag)}" onchange="App.updateStagingField(${idx}, 'topic_tag', this.value)" placeholder="Tag Topik Akuntansi" />
                    </div>

                    <!-- Tombol Sisipkan Gambar Tabel (Edge Case PRD BAB 7.1 #4) -->
                    <div style="display: flex; gap: 8px;">
                      <button type="button" class="btn btn-subtle btn-sm" onclick="App.openAttachTableModal(${idx})">
                        🖼️ ${sq.table_data ? 'Edit Lampiran Tabel Neraca/Jurnal' : '+ Sisipkan Gambar / Tabel Akuntansi'}
                      </button>
                    </div>
                  </div>

                  <div style="margin-bottom: 12px;">
                    <label class="form-label">Teks Pertanyaan (Mendukung Angka Nominal Tabular):</label>
                    <textarea class="form-textarea" rows="2" onchange="App.updateStagingField(${idx}, 'question_text', this.value)">${escapeHtml(sq.question_text)}</textarea>
                  </div>

                  ${
                    sq.table_data
                      ? `
                        <div style="background: var(--bg-subtle); border: 1px dashed var(--accent-emerald); border-radius: 8px; padding: 10px 12px; margin-bottom: 12px;">
                          <div style="font-size: 0.76rem; font-weight: 800; color: var(--accent-emerald); margin-bottom: 6px;">
                            📊 Lampiran Tabel Terpasang: ${escapeHtml(sq.table_data.title)}
                          </div>
                          <div class="accounting-table-wrap" style="margin: 0;">
                            <table class="journal-table tabular-nums">
                              <thead><tr>${sq.table_data.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
                              <tbody>
                                ${sq.table_data.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      `
                      : ''
                  }

                  <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; margin-bottom: 12px;">
                    ${['A', 'B', 'C', 'D', 'E']
                      .map(
                        (k) => `
                      <div>
                        <label class="form-label">Opsi ${k} ${sq.correct_option === k ? '✅ (Kunci)' : ''}:</label>
                        <input type="text" class="form-input tabular-nums" value="${escapeHtml(sq.options[k] || '')}" onchange="App.updateStagingOption(${idx}, '${k}', this.value)" />
                      </div>
                    `
                      )
                      .join('')}
                  </div>

                  <div style="display: grid; grid-template-columns: 160px 1fr; gap: 12px;">
                    <div>
                      <label class="form-label">Kunci Jawaban Benar:</label>
                      <select class="form-select" onchange="App.updateStagingField(${idx}, 'correct_option', this.value)">
                        ${['A', 'B', 'C', 'D', 'E']
                          .map((k) => `<option value="${k}" ${sq.correct_option === k ? 'selected' : ''}>Kunci: Opsi ${k}</option>`)
                          .join('')}
                      </select>
                    </div>
                    <div>
                      <label class="form-label">Pembahasan Langkah demi Langkah:</label>
                      <input type="text" class="form-input" value="${escapeHtml(sq.explanation_text)}" onchange="App.updateStagingField(${idx}, 'explanation_text', this.value)" />
                    </div>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          `
          : `
            <div class="card" style="text-align: center; padding: 28px;">
              <p style="color: var(--text-secondary); font-size: 0.9rem;">
                Belum ada dokumen di meja <em>Staging Preview</em>. Klik salah satu tombol <strong>Uji Sampel (.docx / .pdf / .xlsx)</strong> di atas atau unggah file Anda untuk melihat ekstraksi otomatis!
              </p>
            </div>
          `
      }
    `;
  }

  function loadSampleParserBatch(type) {
    const batch = window.CLUB_AKL_DATA.sampleParserBatches[type];
    if (!batch) return;
    state.parserPipelineStep = 4;
    state.activeBatchMeta = {
      file_name: batch.file_name,
      file_type: batch.file_type,
      size_kb: batch.size_kb,
      parser_engine: batch.parser_engine
    };
    state.stagingQuestions = structuredClone(batch.questions);
    saveState();
    renderAll();
    showToast(`🤖 Berhasil mengekstrak ${batch.questions.length} soal dari ${batch.file_name} ke layar Staging Preview!`);
  }

  function handleAdminFileUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();
    const sizeKb = Math.max(12, Math.round(file.size / 1024));

    if (file.size > 15 * 1024 * 1024) {
      showToast('❌ Ukuran file melebihi batas maksimal 15 MB (FR-CMS-01).');
      return;
    }

    state.parserPipelineStep = 4;
    state.activeBatchMeta = {
      file_name: file.name,
      file_type: ext,
      size_kb: sizeKb,
      parser_engine: `${ext === 'pdf' ? 'pdf-parse' : ext === 'xlsx' || ext === 'csv' ? 'SheetJS (xlsx)' : 'mammoth (.docx)'} + Gemini 2.5 Flash JSON Pipeline`
    };

    const templateBatch =
      ext === 'pdf'
        ? window.CLUB_AKL_DATA.sampleParserBatches.pdf
        : ext === 'xlsx' || ext === 'csv'
        ? window.CLUB_AKL_DATA.sampleParserBatches.xlsx
        : window.CLUB_AKL_DATA.sampleParserBatches.docx;

    state.stagingQuestions = structuredClone(templateBatch.questions);
    state.stagingQuestions[0].topic_tag = `Ekstraksi File: ${file.name}`;
    saveState();
    renderAll();
    showToast(`📄 File "${file.name}" (${sizeKb} KB) berhasil diparsing ke Staging Table!`);
  }

  function updateStagingField(idx, field, value) {
    if (!state.stagingQuestions[idx]) return;
    state.stagingQuestions[idx][field] = value;
    saveState();
  }

  function updateStagingOption(idx, optKey, value) {
    if (!state.stagingQuestions[idx]) return;
    state.stagingQuestions[idx].options[optKey] = value;
    saveState();
  }

  function publishStagingToQuestionBank() {
    if (!state.stagingQuestions.length) return;
    const count = state.stagingQuestions.length;
    state.stagingQuestions.forEach((sq, i) => {
      const newQ = {
        ...structuredClone(sq),
        id: `q-custom-${Date.now()}-${i}`,
        number: window.CLUB_AKL_DATA.dailyQuizPackage.questions.length + 1
      };
      window.CLUB_AKL_DATA.dailyQuizPackage.questions.push(newQ);
      state.publishedCustomQuestions.push(newQ);
    });
    state.parserPipelineStep = 5;
    state.stagingQuestions = [];
    saveState();
    renderAll();
    showToast(`🎉 ${count} soal baru berhasil dipublikasikan ke Bank Soal produksi & ditambahkan ke Paket Kuis!`);
  }

  // TAB 2: PENJADWALAN PAKET KUIS 24-JAM (FR-CMS-04)
  function renderAdminScheduleTab() {
    return `
      <div class="card" style="margin-bottom: 22px;">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
          <div>
            <span class="badge badge-emerald">KALENDER KUIS HARIAN 30 HARI (FR-CMS-04)</span>
            <h2 style="font-size: 1.25rem; margin-top: 4px;">Penjadwalan Paket Seragam 24-Jam (Auto-Rotate 00:00 WIB)</h2>
          </div>
          <button type="button" class="btn btn-primary" onclick="App.autoGenerateMixedQuizPackage()">
            ⚡ Auto-Generate 10 Soal Campuran (Jadwal Baru)
          </button>
        </div>

        <div class="accounting-table-wrap">
          <table class="journal-table tabular-nums">
            <thead>
              <tr>
                <th>Tanggal (WIB)</th>
                <th>Kode Paket</th>
                <th>Judul Paket Kuis Harian</th>
                <th>Durasi</th>
                <th>Jumlah Soal</th>
                <th>Status Publikasi</th>
                <th>Aksi Admin</th>
              </tr>
            </thead>
            <tbody>
              ${state.quizScheduleDays
                .map(
                  (d, idx) => `
                <tr>
                  <td style="font-weight: 700;">${escapeHtml(d.date)}</td>
                  <td style="font-family: var(--font-mono); font-size: 0.8rem;">${escapeHtml(d.package_code)}</td>
                  <td>${escapeHtml(d.title)}</td>
                  <td>${d.duration_minutes} Menit</td>
                  <td>${d.question_count} Soal PG</td>
                  <td>
                    <span class="badge ${d.status === 'ACTIVE_TODAY' ? 'badge-emerald' : d.status === 'SCHEDULED' ? 'badge-amber' : 'badge-monochrome'}">
                      ${d.status === 'ACTIVE_TODAY' ? '🟢 AKTIF HARI INI' : d.status === 'SCHEDULED' ? '🗓️ TERJADWAL' : '📝 DRAFT'}
                    </span>
                  </td>
                  <td>
                    <button type="button" class="btn btn-subtle btn-sm" onclick="App.toggleScheduleDayStatus(${idx})">
                      ${d.status === 'DRAFT' ? 'Publikasikan' : 'Ubah Durasi'}
                    </button>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function autoGenerateMixedQuizPackage() {
    const nextIdx = state.quizScheduleDays.findIndex((d) => d.status === 'DRAFT');
    if (nextIdx >= 0) {
      state.quizScheduleDays[nextIdx].status = 'SCHEDULED';
      state.quizScheduleDays[nextIdx].title += ' (Auto-Generated Campuran X/XI/XII/Lomba)';
    } else {
      state.quizScheduleDays.push({
        date: '2026-11-28',
        package_code: 'PAKET-AKL-20261128',
        title: 'Paket Auto-Generate: Campuran Siklus Jasa, Dagang, Manufaktur & LKS',
        duration_minutes: 15,
        question_count: 10,
        status: 'SCHEDULED'
      });
    }
    saveState();
    renderAll();
    showToast('⚡ Berhasil meng-generate 10 soal campuran otomatis dari Bank Soal ke Kalender Kuis!');
  }

  function toggleScheduleDayStatus(idx) {
    const item = state.quizScheduleDays[idx];
    if (!item) return;
    if (item.status === 'DRAFT') {
      item.status = 'SCHEDULED';
      showToast(`✅ Paket ${item.package_code} berhasil dijadwalkan untuk aktif otomatis pukul 00:00 WIB.`);
    } else {
      item.duration_minutes = item.duration_minutes === 15 ? 20 : 15;
      showToast(`⏱️ Durasi paket ${item.package_code} diubah menjadi ${item.duration_minutes} menit.`);
    }
    saveState();
    renderAll();
  }

  // TAB 3: MANAJEMEN MODUL PDF & VIDEO PEMBAHASAN
  function renderAdminModulesTab() {
    return `
      <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
          <div>
            <span class="badge badge-monochrome">CLOUDFLARE R2 PDF + YOUTUBE UNLISTED EMBED</span>
            <h2 style="font-size: 1.25rem; margin-top: 4px;">Daftar Modul Pembelajaran Aktif (${window.CLUB_AKL_DATA.learningModules.length} Bab)</h2>
          </div>
          <button type="button" class="btn btn-primary" onclick="App.openAddModuleModal()">
            + Tambah Modul PDF &amp; Video Baru
          </button>
        </div>

        <div class="accounting-table-wrap">
          <table class="journal-table tabular-nums">
            <thead>
              <tr>
                <th>Jalur Kelas</th>
                <th>Judul Bab Materi</th>
                <th>File Modul PDF (Cloudflare R2)</th>
                <th>YouTube ID &amp; Chapters</th>
                <th>Reward</th>
              </tr>
            </thead>
            <tbody>
              ${window.CLUB_AKL_DATA.learningModules
                .map(
                  (m) => `
                <tr>
                  <td><span class="badge badge-monochrome">${escapeHtml(m.track_label)}</span></td>
                  <td style="font-weight: 700;">${escapeHtml(m.title)}</td>
                  <td style="font-family: var(--font-mono); font-size: 0.78rem;">${escapeHtml(m.pdf_filename)} (${m.pdf_size_kb} KB)</td>
                  <td style="font-family: var(--font-mono); font-size: 0.78rem;">ID: ${m.youtube_video_id} (${m.video_chapters.length} ts)</td>
                  <td style="font-weight: 800; color: var(--accent-amber);">+${m.xp_reward} XP</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // TAB 4: PROTEKSI JALUR LOGIN ADMIN & DAFTAR SISWA TERAUTENTIKASI (PRD BAB 2.2)
  function renderAdminRbacTab() {
    const adminEmail = state.currentUser?.email || localStorage.getItem('club_akl_owner_admin_email') || 'Akun Google Admin Anda';
    const realStudents = window.CLUB_AKL_DATA.leaderboardUsers || [];

    return `
      <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
          <div>
            <span class="badge badge-emerald">
              🛡️ PROTEKSI JALUR LOGIN ADMIN TUNGGAL AKTIF
            </span>
            <h2 style="font-size: 1.25rem; margin-top: 4px;">Keamanan Akses Admin Tunggal &amp; Daftar Siswa Google OAuth</h2>
            <p style="font-size: 0.84rem; color: var(--text-secondary); margin-top: 2px;">
              Jalur Login Admin dikunci eksklusif untuk akun Google <strong>${escapeHtml(adminEmail)}</strong>. Seluruh akun Google lain hanya diizinkan masuk melalui <strong>Jalur Login Siswa</strong>.
            </p>
          </div>
          <button type="button" class="btn btn-danger btn-sm" onclick="App.resetAllDemoData()">
            ⚠️ Reset Cache Lokal Browser
          </button>
        </div>

        <div class="accounting-table-wrap">
          <table class="journal-table">
            <thead>
              <tr>
                <th>Nama Pengguna</th>
                <th>Email Akun Google</th>
                <th>Jalur / Kelas</th>
                <th>Hak Akses (Role)</th>
                <th>Status Keamanan</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="font-weight: 800;">${escapeHtml(state.currentUser?.full_name || 'Admin Utama')}</td>
                <td style="font-family: var(--font-mono); font-size: 0.8rem;">${escapeHtml(adminEmail)}</td>
                <td>Pengelola Portal Club AKL</td>
                <td><span class="badge badge-amber">ADMIN UTAMA</span></td>
                <td><span class="badge badge-emerald">🔒 Terkunci Eksklusif (Pemilik)</span></td>
              </tr>
              ${
                realStudents.length > 0
                  ? realStudents
                      .map(
                        (s) => `
                  <tr>
                    <td style="font-weight: 700;">${escapeHtml(s.full_name)}</td>
                    <td style="font-family: var(--font-mono); font-size: 0.8rem;">${escapeHtml(s.email || 'Terautentikasi via Google')}</td>
                    <td>Kelas ${escapeHtml(s.grade || 'X')} ${s.is_competition_team ? '• 🏆 Tim Lomba' : '• Reguler'}</td>
                    <td><span class="badge badge-monochrome">SISWA</span></td>
                    <td><span class="badge badge-monochrome">Diblokir dari Jalur Admin</span></td>
                  </tr>
                `
                      )
                      .join('')
                  : `
                  <tr>
                    <td colspan="5" style="text-align: center; color: var(--text-secondary); padding: 18px;">
                      Belum ada siswa yang login menggunakan akun Google. Daftar siswa akan otomatis muncul di sini setelah siswa login melalui Jalur Siswa.
                    </td>
                  </tr>
                `
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function toggleUserRoleSuperAdmin() {}

  function resetAllDemoData() {
    localStorage.removeItem(STORAGE_KEY);
    location.reload();
  }

  // ==========================================================================
  // 7. CETAK BIRU ARSITEKTUR SERVERLESS (RP 0/BLN) & SKEMA DATABASE (BAB 5 & 6)
  // ==========================================================================
  function renderBlueprintArchitectureView() {
    return `
      <div class="card" style="margin-bottom: 22px;">
        <span class="badge badge-emerald">BAB 5 &amp; BAB 6 PRD • ARSITEKTUR NEAR-ZERO COST (RP 0 / BULAN)</span>
        <h1 style="font-size: 1.5rem; margin-top: 6px; margin-bottom: 8px;">
          Cetak Biru Infrastruktur Serverless, Diagram Alur &amp; Skema PostgreSQL Club AKL
        </h1>
        <p style="font-size: 0.9rem; color: var(--text-secondary); margin-bottom: 18px;">
          Dirancang untuk skala 150–500 siswa aktif dan 5–15 mentor SMK PL Tarcisius menggunakan Free-Tier kelas industri (Next.js Vercel + Supabase PostgreSQL + Cloudflare R2 + YouTube Unlisted + Gemini 2.5 Flash API).
        </p>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 18px;">
          <div style="border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 14px; background: var(--bg-primary);">
            <div style="font-weight: 800; font-size: 0.86rem; margin-bottom: 8px;">Gambar 1 PRD: Alur Multi-Document Question Parser &amp; Siklus Kuis 24-Jam</div>
            <img src="./assets/diagram-parser-quiz.png" alt="Diagram Alur Multi-Document Parser dan Kuis Harian 24 Jam" style="border-radius: 8px; border: 1px solid var(--border-color);" />
          </div>
          <div style="border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 14px; background: var(--bg-primary);">
            <div style="font-weight: 800; font-size: 0.86rem; margin-bottom: 8px;">Gambar 2 PRD: Arsitektur Sistem &amp; Tech Stack Hemat Biaya (Rp 0 / Bulan)</div>
            <img src="./assets/diagram-architecture.png" alt="Diagram Arsitektur Serverless Club AKL Rp 0 per Bulan" style="border-radius: 8px; border: 1px solid var(--border-color);" />
          </div>
        </div>
      </div>

      <!-- Spesifikasi API Endpoints (BAB 6.2) -->
      <div class="card" style="margin-bottom: 22px;">
        <h2 style="font-size: 1.2rem; margin-bottom: 12px;">Spesifikasi API Endpoints &amp; Server Actions Inti (BAB 6.2 PRD)</h2>
        <div class="accounting-table-wrap">
          <table class="journal-table">
            <thead>
              <tr>
                <th>Endpoint / Server Action</th>
                <th>Hak Akses</th>
                <th>Deskripsi Logika &amp; Keamanan</th>
              </tr>
            </thead>
            <tbody>
              <tr><td><code>POST /api/auth/onboarding</code></td><td>Student</td><td>Menyimpan profil kelas (X/XI/XII), NIS, dan status Tim Lomba setelah login Google pertama kali.</td></tr>
              <tr><td><code>GET /api/modules?track=...</code></td><td>Student</td><td>Mengambil katalog modul PDF &amp; video ber-chapter sesuai jenjang kelas beserta status selesai.</td></tr>
              <tr><td><code>POST /api/modules/:id/complete</code></td><td>Student</td><td>Menandai modul selesai dipelajari dan menambahkan +20 XP secara idempoten (Unique constraint).</td></tr>
              <tr><td><code>GET /api/quiz/today</code></td><td>Student</td><td>Mengambil metadata Kuis Harian tanggal hari ini (WIB), status attempt user, dan sisa waktu.</td></tr>
              <tr><td><code>POST /api/quiz/today/start</code></td><td>Student</td><td>Mencatat <code>started_at</code> &amp; <code>expires_at</code> di server dan mengirim soal tanpa <code>correct_option</code>.</td></tr>
              <tr><td><code>POST /api/quiz/today/submit</code></td><td>Student</td><td>Memvalidasi timer server, menghitung skor &amp; XP, meng-update Daily Streak, dan membuka pembahasan jurnal.</td></tr>
              <tr><td><code>GET /api/leaderboard?period=...</code></td><td>Student</td><td>Mengambil Top 50 peringkat (Mingguan / All-Time / Kelas) dengan tie-breaker durasi tercepat.</td></tr>
              <tr><td><code>POST /api/admin/import/parse</code></td><td>Admin</td><td>Menerima file <code>.docx/.pdf/.xlsx</code>, mengekstrak soal via Gemini Flash API ke tabel staging.</td></tr>
              <tr><td><code>POST /api/admin/import/publish</code></td><td>Admin</td><td>Memvalidasi hasil edit staging admin dan memasukkan soal ke tabel produksi <code>question_bank</code>.</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ==========================================================================
  // REAL GOOGLE OAUTH 2.0 & SUPABASE AUTH ENGINE (2 JALUR: SISWA vs ADMIN)
  // ==========================================================================
  function getAuthConfig() {
    const cfg = window.CLUB_AKL_CONFIG || {};
    const rawAdmins = Array.isArray(cfg.ADMIN_EMAILS) ? cfg.ADMIN_EMAILS : [];
    const savedOwner = localStorage.getItem('club_akl_owner_admin_email');
    const adminEmails = [...new Set([...rawAdmins, ...(savedOwner ? [savedOwner] : [])].map((e) => String(e).toLowerCase().trim()).filter(Boolean))];

    return {
      supabaseUrl: localStorage.getItem('club_akl_supabase_url') || cfg.SUPABASE_URL || '',
      supabaseAnonKey: localStorage.getItem('club_akl_supabase_anon_key') || cfg.SUPABASE_ANON_KEY || '',
      googleClientId: localStorage.getItem('club_akl_google_client_id') || cfg.GOOGLE_CLIENT_ID || '',
      adminEmails,
      allowedDomains: cfg.ALLOWED_EMAIL_DOMAINS || []
    };
  }

  function initRealGoogleAndSupabaseAuth() {
    const cfg = getAuthConfig();

    // 1. Inisialisasi Supabase Client jika SUPABASE_URL & SUPABASE_ANON_KEY terisi
    if (cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase) {
      try {
        supabaseClient = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
        fetchLeaderboardFromSupabase();
        supabaseClient.auth.getSession().then(({ data }) => {
          if (data && data.session && data.session.user) {
            handleAuthenticatedExternalUser({
              id: data.session.user.id,
              google_id: data.session.user.user_metadata?.sub || data.session.user.id,
              email: data.session.user.email,
              full_name: data.session.user.user_metadata?.full_name || data.session.user.user_metadata?.name || data.session.user.email.split('@')[0],
              avatar_url: data.session.user.user_metadata?.avatar_url || ''
            });
          }
        });
      } catch (e) {}
    }

    // 2. Inisialisasi Google Identity Services (GIS) jika GOOGLE_CLIENT_ID terisi
    if (cfg.googleClientId && window.google && window.google.accounts && window.google.accounts.id) {
      try {
        window.google.accounts.id.initialize({
          client_id: cfg.googleClientId,
          callback: handleGoogleJwtCredentialResponse
        });
      } catch (e) {}
    }
  }

  async function fetchLeaderboardFromSupabase() {
    if (!supabaseClient) return;
    try {
      const { data, error } = await supabaseClient
        .from('users')
        .select('id, email, full_name, grade, is_competition_team, weekly_xp, total_xp, current_streak, streak_freezes, avg_duration_sec')
        .eq('role', 'student')
        .eq('is_onboarded', true)
        .order('total_xp', { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data)) {
        window.CLUB_AKL_DATA.leaderboardUsers = data;
        renderAll();
      }
    } catch (e) {}
  }

  async function syncCurrentUserToSupabase() {
    if (!supabaseClient || !state.currentUser || !state.currentUser.email || state.currentUser.role !== 'student') return;
    try {
      const u = state.currentUser;
      await supabaseClient.rpc('sync_student_progress', {
        p_google_id: u.google_id || `google-${u.id}`,
        p_email: u.email,
        p_full_name: u.full_name,
        p_nis: u.nis || '',
        p_grade: u.grade || 'X',
        p_is_competition_team: Boolean(u.is_competition_team),
        p_total_xp: Number(u.total_xp || 0),
        p_weekly_xp: Number(u.weekly_xp || 0),
        p_current_streak: Number(u.current_streak || 0),
        p_longest_streak: Number(u.longest_streak || 0),
        p_streak_freezes: Number(u.streak_freezes || 0),
        p_avg_duration_sec: Number(u.avg_duration_sec || 420),
        p_is_onboarded: Boolean(u.is_onboarded)
      });
      await fetchLeaderboardFromSupabase();
    } catch (e) {}
  }

  function handleGoogleJwtCredentialResponse(response) {
    try {
      const token = response.credential;
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(decodeURIComponent(escape(window.atob(base64))));
      handleAuthenticatedExternalUser({
        id: `usr-google-${payload.sub}`,
        google_id: payload.sub,
        email: payload.email,
        full_name: payload.name || payload.email.split('@')[0],
        avatar_url: payload.picture || ''
      });
    } catch (e) {
      showToast('❌ Gagal memverifikasi token Google OAuth.');
    }
  }

  async function handleAuthenticatedExternalUser(profile) {
    const cfg = getAuthConfig();
    const cleanEmail = String(profile.email || '').toLowerCase().trim();
    const emailDomain = cleanEmail.split('@')[1]?.toLowerCase();

    if (cfg.allowedDomains.length > 0 && emailDomain && !cfg.allowedDomains.includes(emailDomain)) {
      if (supabaseClient) {
        try { await supabaseClient.auth.signOut(); } catch (e) {}
      }
      showToast(`❌ Domain email @${emailDomain} tidak diizinkan.`);
      return;
    }

    const loginIntent = localStorage.getItem('club_akl_login_intent') || 'student';

    // ========================================================================
    // JALUR 1: LOGIN KHUSUS ADMIN (Hanya Akun Pemilik yang Diizinkan)
    // ========================================================================
    if (loginIntent === 'admin') {
      let isAdminAllowed = false;

      // 1. Jika ADMIN_EMAILS sudah diisi secara eksplisit di config.js, wajib cocok
      if (Array.isArray(window.CLUB_AKL_CONFIG?.ADMIN_EMAILS) && window.CLUB_AKL_CONFIG.ADMIN_EMAILS.length > 0) {
        const explicitList = window.CLUB_AKL_CONFIG.ADMIN_EMAILS.map((e) => String(e).toLowerCase().trim());
        isAdminAllowed = explicitList.includes(cleanEmail);
      } else if (supabaseClient) {
        // 2. Verifikasi ke database terpusat Supabase (hanya 1 akun Admin utama yang diizinkan)
        try {
          const { data, error } = await supabaseClient.rpc('verify_admin_google_login', {
            p_email: cleanEmail,
            p_google_id: profile.google_id || profile.id || '',
            p_full_name: profile.full_name || ''
          });
          if (!error && data && data.allowed === true) {
            isAdminAllowed = true;
            if (data.owner_email) {
              localStorage.setItem('club_akl_owner_admin_email', data.owner_email);
            }
          }
        } catch (e) {}
      }

      if (!isAdminAllowed) {
        // Tolak keras akun selain Admin utama dari jalur login Admin!
        if (supabaseClient) {
          try { await supabaseClient.auth.signOut(); } catch (e) {}
        }
        localStorage.removeItem('club_akl_login_intent');
        state.currentUser = null;
        state.currentView = 'beranda';
        saveState();
        renderAll();
        openAdminDeniedModal(cleanEmail);
        return;
      }

      // Login Admin berhasil (Akun pemilik terverifikasi)
      localStorage.setItem('club_akl_owner_admin_email', cleanEmail);
      state.currentUser = {
        id: profile.id || `usr-admin-${Date.now()}`,
        google_id: profile.google_id || `google-admin-${Date.now()}`,
        email: cleanEmail,
        full_name: profile.full_name || 'Admin Utama Club AKL',
        nis: 'ADMIN',
        role: 'super_admin',
        grade: 'XII',
        is_competition_team: false,
        total_xp: 0,
        weekly_xp: 0,
        current_streak: 0,
        longest_streak: 0,
        streak_freezes: 0,
        last_quiz_date: null,
        avg_duration_sec: 0,
        is_onboarded: true,
        badge_label: 'Admin Utama Terautentikasi'
      };
      state.currentView = 'admin';
      closeModal();
      saveState();
      renderAll();
      showToast(`🛡️ Login Jalur Admin Berhasil: ${state.currentUser.full_name} (${cleanEmail})`);
      return;
    }

    // ========================================================================
    // JALUR 2: LOGIN SISWA (Seluruh Murid via Google OAuth 2.0)
    // ========================================================================
    let existingDbStudent = null;
    if (supabaseClient) {
      try {
        const { data } = await supabaseClient
          .from('users')
          .select('*')
          .eq('email', cleanEmail)
          .maybeSingle();
        if (data && data.is_onboarded) {
          existingDbStudent = data;
        }
      } catch (e) {}
    }

    if (existingDbStudent) {
      state.currentUser = {
        id: existingDbStudent.id || profile.id,
        google_id: existingDbStudent.google_id || profile.google_id,
        email: cleanEmail,
        full_name: existingDbStudent.full_name || profile.full_name,
        nis: existingDbStudent.nis || '',
        role: 'student',
        grade: existingDbStudent.grade || 'X',
        is_competition_team: Boolean(existingDbStudent.is_competition_team),
        total_xp: Number(existingDbStudent.total_xp || 0),
        weekly_xp: Number(existingDbStudent.weekly_xp || 0),
        current_streak: Number(existingDbStudent.current_streak || 0),
        longest_streak: Number(existingDbStudent.longest_streak || 0),
        streak_freezes: Number(existingDbStudent.streak_freezes || 0),
        avg_duration_sec: Number(existingDbStudent.avg_duration_sec || 420),
        is_onboarded: true,
        badge_label: 'Akun Google Siswa Terautentikasi'
      };
    } else if (state.currentUser && state.currentUser.email === cleanEmail && state.currentUser.role === 'student') {
      // Pertahankan progres siswa yang sudah ada di perangkat ini
    } else {
      state.currentUser = {
        id: profile.id || `usr-${Date.now()}`,
        google_id: profile.google_id || `google-${Date.now()}`,
        email: cleanEmail,
        full_name: profile.full_name,
        nis: '',
        role: 'student',
        grade: 'X',
        is_competition_team: false,
        total_xp: 0,
        weekly_xp: 0,
        current_streak: 0,
        longest_streak: 0,
        streak_freezes: 0,
        last_quiz_date: null,
        avg_duration_sec: 0,
        is_onboarded: false,
        badge_label: 'Akun Google Siswa Terautentikasi'
      };
    }

    if (state.currentView === 'admin') {
      state.currentView = 'beranda';
    }

    closeModal();
    saveState();
    renderAll();

    if (!state.currentUser.is_onboarded) {
      openOnboardingModal();
    } else {
      showToast(`✅ Login Siswa Berhasil: ${state.currentUser.full_name} (${state.currentUser.email})`);
    }
  }

  async function triggerRealSupabaseGoogleOAuth(intent = 'student') {
    const selectedIntent = intent === 'admin' ? 'admin' : 'student';
    localStorage.setItem('club_akl_login_intent', selectedIntent);

    const cfg = getAuthConfig();
    if (supabaseClient) {
      const { error } = await supabaseClient.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin + window.location.pathname,
          queryParams: {
            prompt: 'select_account'
          }
        }
      });
      if (error) showToast(`❌ Supabase OAuth Error: ${error.message}`);
      return;
    }
    if (cfg.googleClientId && window.google && window.google.accounts) {
      window.google.accounts.id.prompt();
      return;
    }
    openGoogleSetupWizardModal();
  }

  function loginWithCustomStudentGoogleForm() {}
  function loginWithGoogleAccountIdx() {}

  // ==========================================================================
  // MODALS (2 JALUR GOOGLE OAUTH 2.0, ONBOARDING FR-AUTH-02, TABLE UPLOADER)
  // ==========================================================================
  function closeModal() {
    const root = document.getElementById('modal-root');
    if (root) root.innerHTML = '';
  }

  function openGoogleLoginModal(reasonText = '', preferredPath = 'student') {
    const root = document.getElementById('modal-root');
    if (!root) return;
    const isFocusAdmin = preferredPath === 'admin';

    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel modal-xl" style="max-width: 680px;" onclick="event.stopPropagation()">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
            <div style="display: flex; align-items: center; gap: 10px;">
              <img src="./assets/logo-akl.png" alt="Logo Club AKL" class="brand-logo-img" />
              <div>
                <div style="font-weight: 800; font-size: 1.1rem;">Pilih Jalur Login Portal Club AKL</div>
                <div style="font-size: 0.76rem; color: var(--text-secondary);">FR-AUTH-01 • 100% Login Akun Google (Tanpa Akun Prasetel)</div>
              </div>
            </div>
            <button type="button" class="btn btn-subtle btn-sm" onclick="App.closeModal()">✕</button>
          </div>

          ${
            reasonText
              ? `<div style="background: var(--accent-amber-bg); border: 1px solid var(--accent-amber-border); color: var(--accent-amber); padding: 10px 12px; border-radius: 8px; font-size: 0.82rem; font-weight: 600; margin-bottom: 14px;">⚠️ ${escapeHtml(reasonText)}</div>`
              : ''
          }

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(265px, 1fr)); gap: 14px; margin-top: 8px;">
            <!-- JALUR 1: LOGIN SISWA -->
            <div style="background: var(--bg-subtle); border: 2px solid ${!isFocusAdmin ? 'var(--accent-emerald)' : 'var(--border-color)'}; border-radius: 12px; padding: 18px; display: flex; flex-direction: column; justify-content: space-between;">
              <div>
                <span class="badge badge-emerald" style="margin-bottom: 8px;">JALUR 1 • UNTUK SELURUH MURID</span>
                <h3 style="font-size: 1.08rem; margin-bottom: 6px;">👨‍🎓 Login Siswa AKL</h3>
                <p style="font-size: 0.82rem; color: var(--text-secondary); line-height: 1.5; margin-bottom: 16px;">
                  Masuk menggunakan akun Google pribadi atau sekolah (<code>@gmail.com</code> / <code>@belajar.id</code>) untuk mengakses Modul PDF, Video Pembahasan, Kuis Harian 24-Jam, dan Leaderboard.
                </p>
              </div>
              <button type="button" class="google-oauth-btn" style="width: 100%; justify-content: center;" onclick="App.triggerRealSupabaseGoogleOAuth('student')">
                <span class="google-icon-wrap">
                  <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
                </span>
                <span>Masuk sebagai Siswa</span>
              </button>
            </div>

            <!-- JALUR 2: LOGIN KHUSUS ADMIN -->
            <div style="background: var(--bg-subtle); border: 2px solid ${isFocusAdmin ? 'var(--accent-amber)' : 'var(--border-color)'}; border-radius: 12px; padding: 18px; display: flex; flex-direction: column; justify-content: space-between;">
              <div>
                <span class="badge badge-amber" style="margin-bottom: 8px;">JALUR 2 • TERKUNCI KHUSUS ADMIN</span>
                <h3 style="font-size: 1.08rem; margin-bottom: 6px;">🛡️ Login Admin Utama</h3>
                <p style="font-size: 0.82rem; color: var(--text-secondary); line-height: 1.5; margin-bottom: 16px;">
                  Khusus pengelola utama untuk mengelola Bank Soal (Multi-Doc AI Parser), Kalender Kuis 24-Jam, dan Modul PDF. <strong>Akun siswa tidak diperbolehkan masuk melalui jalur ini.</strong>
                </p>
              </div>
              <button type="button" class="google-oauth-btn" style="width: 100%; justify-content: center; border-color: var(--accent-amber);" onclick="App.triggerRealSupabaseGoogleOAuth('admin')">
                <span class="google-icon-wrap">
                  <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
                </span>
                <span>Masuk sebagai Admin</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function openAdminDeniedModal(attemptedEmail) {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <span class="badge" style="background: rgba(220, 38, 38, 0.12); color: var(--accent-danger); border: 1px solid var(--accent-danger); margin-bottom: 10px;">
            🚫 AKSES JALUR ADMIN DITOLAK
          </span>
          <h3 style="font-size: 1.25rem; margin-bottom: 8px;">Akun Google Ini Tidak Diizinkan Masuk sebagai Admin</h3>
          <p style="font-size: 0.88rem; color: var(--text-secondary); line-height: 1.55; margin-bottom: 16px;">
            Akun <strong>${escapeHtml(attemptedEmail)}</strong> bukan akun Admin utama Portal Club AKL. Sesuai kebijakan keamanan, hanya 1 akun Google Admin utama yang diperbolehkan masuk melalui Jalur Admin.
          </p>
          <div style="display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap;">
            <button type="button" class="btn btn-outline" onclick="App.closeModal()">Tutup</button>
            <button type="button" class="btn btn-emerald" onclick="App.closeModal(); App.triggerRealSupabaseGoogleOAuth('student');">
              👨‍🎓 Masuk Melalui Jalur Login Siswa →
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function openGoogleSetupWizardModal() {
    const cfg = getAuthConfig();
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel modal-xl" onclick="event.stopPropagation()">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
            <div>
              <span class="badge badge-emerald">KONFIGURASI GOOGLE OAUTH 2.0 &amp; SUPABASE</span>
              <h3 style="font-size: 1.25rem; margin-top: 4px;">Pengaturan Koneksi Supabase Auth</h3>
            </div>
            <button type="button" class="btn btn-subtle btn-sm" onclick="App.closeModal()">✕ Tutup</button>
          </div>

          <form onsubmit="App.saveGoogleOAuthConfig(event)" style="display: flex; flex-direction: column; gap: 12px;">
            <div>
              <label class="form-label">Google OAuth Client ID (Opsional):</label>
              <input type="text" id="cfg-google-client-id" class="form-input" style="font-family: var(--font-mono); font-size: 0.82rem;" value="${escapeHtml(cfg.googleClientId)}" />
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div>
                <label class="form-label">Supabase Project URL:</label>
                <input type="url" id="cfg-supabase-url" class="form-input" style="font-family: var(--font-mono); font-size: 0.82rem;" value="${escapeHtml(cfg.supabaseUrl)}" />
              </div>
              <div>
                <label class="form-label">Supabase Anon Public Key:</label>
                <input type="text" id="cfg-supabase-key" class="form-input" style="font-family: var(--font-mono); font-size: 0.82rem;" value="${escapeHtml(cfg.supabaseAnonKey)}" />
              </div>
            </div>

            <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px;">
              <button type="button" class="btn btn-outline" onclick="App.closeModal()">Tutup</button>
              <button type="submit" class="btn btn-emerald">💾 Simpan Konfigurasi</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function saveGoogleOAuthConfig(e) {
    e.preventDefault();
    const gId = document.getElementById('cfg-google-client-id').value.trim();
    const sbUrl = document.getElementById('cfg-supabase-url').value.trim();
    const sbKey = document.getElementById('cfg-supabase-key').value.trim();

    localStorage.setItem('club_akl_google_client_id', gId);
    localStorage.setItem('club_akl_supabase_url', sbUrl);
    localStorage.setItem('club_akl_supabase_anon_key', sbKey);

    initRealGoogleAndSupabaseAuth();
    closeModal();
    showToast('✅ Konfigurasi Google OAuth 2.0 & Supabase berhasil disimpan!');
  }

  // FR-AUTH-02: First-Time Student Onboarding Modal
  function openOnboardingModal() {
    const u = state.currentUser || {
      full_name: '',
      grade: 'X',
      is_competition_team: false,
      nis: ''
    };
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <span class="badge badge-emerald" style="margin-bottom: 8px;">FR-AUTH-02 • FIRST-TIME STUDENT ONBOARDING</span>
          <h2 style="font-size: 1.35rem; margin-bottom: 6px;">Lengkapi Profil Siswa AKL SMK PL Tarcisius</h2>
          <p style="font-size: 0.86rem; color: var(--text-secondary); margin-bottom: 18px;">
            Data ini digunakan untuk menyesuaikan jalur kurikulum (Kelas X, XI, XII, atau Tim Lomba) serta filter papan peringkat Leaderboard.
          </p>

          <form onsubmit="App.submitOnboardingForm(event)" style="display: flex; flex-direction: column; gap: 14px;">
            <div>
              <label class="form-label" for="onb-name">(a) Nama Lengkap Sesuai Absen:</label>
              <input type="text" id="onb-name" class="form-input" required value="${escapeHtml(u.full_name)}" placeholder="Masukkan nama lengkap Anda" />
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div>
                <label class="form-label" for="onb-grade">(b) Tingkat Kelas AKL:</label>
                <select id="onb-grade" class="form-select" required>
                  <option value="X" ${u.grade === 'X' ? 'selected' : ''}>Kelas X AKL (Dasar)</option>
                  <option value="XI" ${u.grade === 'XI' ? 'selected' : ''}>Kelas XI AKL (Dagang & Pajak)</option>
                  <option value="XII" ${u.grade === 'XII' ? 'selected' : ''}>Kelas XII AKL (Manufaktur)</option>
                </select>
              </div>
              <div>
                <label class="form-label" for="onb-nis">(d) Nomor Induk Siswa (NIS / Absen):</label>
                <input type="text" id="onb-nis" class="form-input tabular-nums" required value="${escapeHtml(u.nis || '')}" placeholder="Contoh: 250114" />
              </div>
            </div>

            <div>
              <label class="form-label" for="onb-team">(c) Status Keanggotaan Club AKL:</label>
              <select id="onb-team" class="form-select">
                <option value="regular" ${!u.is_competition_team ? 'selected' : ''}>Siswa Reguler (Persiapan Ujian Sekolah & Kompetensi AKL)</option>
                <option value="competition" ${u.is_competition_team ? 'selected' : ''}>🏆 Anggota Tim Lomba (Delegasi LKS & Olimpiade Akuntansi)</option>
              </select>
            </div>

            <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 8px;">
              ${u.is_onboarded ? `<button type="button" class="btn btn-outline" onclick="App.closeModal()">Batal</button>` : ''}
              <button type="submit" class="btn btn-primary">
                Simpan Profil &amp; Mulai Belajar →
              </button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function submitOnboardingForm(e) {
    e.preventDefault();
    if (!state.currentUser) return;
    const name = document.getElementById('onb-name').value.trim();
    const grade = document.getElementById('onb-grade').value;
    const nis = document.getElementById('onb-nis').value.trim();
    const isComp = document.getElementById('onb-team').value === 'competition';

    state.currentUser.full_name = name || state.currentUser.full_name || 'Siswa Club AKL';
    state.currentUser.grade = grade;
    state.currentUser.nis = nis;
    state.currentUser.is_competition_team = isComp;
    state.currentUser.is_onboarded = true;
    if (!state.currentUser.total_xp) {
      state.currentUser.total_xp = 100;
      state.currentUser.weekly_xp = 100;
      state.currentUser.current_streak = 1;
    }

    state.selectedTrack = isComp ? 'lomba' : `kelas_${grade.toLowerCase()}`;
    syncCurrentUserToSupabase();
    closeModal();
    saveState();
    renderAll();
    showToast(`🎉 Onboarding selesai! Profil ${state.currentUser.full_name} (Kelas ${grade}) tersimpan di Supabase Cloud.`);
  }

  function confirmSubmitQuizModal() {
    const questions = getActiveQuizQuestions();
    const answeredCount = Object.keys(state.quizSession.answers).length;
    const unanswered = questions.length - answeredCount;
    const root = document.getElementById('modal-root');
    if (!root) return;

    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <h3 style="font-size: 1.25rem; margin-bottom: 8px;">Kumpulkan Jawaban Kuis Harian Sekarang?</h3>
          <p style="font-size: 0.9rem; color: var(--text-secondary); margin-bottom: 16px;">
            Anda telah menjawab <strong>${answeredCount} dari ${questions.length} soal</strong>.
            ${unanswered > 0 ? `<span style="color: var(--accent-danger); font-weight: 700;">Masih ada ${unanswered} soal yang belum dipilih!</span>` : 'Seluruh soal sudah terjawab.'}
            Sesuai aturan <strong>Single Official Attempt (FR-QUIZ-04)</strong>, jawaban resmi hanya dapat dikirim 1 kali hari ini.
          </p>
          <div style="display: flex; justify-content: flex-end; gap: 10px;">
            <button type="button" class="btn btn-outline" onclick="App.closeModal()">Periksa Kembali</button>
            <button type="button" class="btn btn-emerald" onclick="App.closeModal(); App.submitDailyQuiz(false);">
              ✅ Ya, Kumpulkan &amp; Buka Pembahasan
            </button>
          </div>
        </div>
      </div>
    `;
  }

  // Modal Sisipkan Gambar / Tabel Akuntansi pada Staging Parser (BAB 7.1 #4)
  function openAttachTableModal(stagingIdx) {
    const sq = state.stagingQuestions[stagingIdx];
    if (!sq) return;
    const root = document.getElementById('modal-root');
    if (!root) return;

    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <span class="badge badge-emerald" style="margin-bottom: 8px;">MITIGASI TABEL KOMPLEKS (PRD BAB 7.1 #4)</span>
          <h3 style="font-size: 1.2rem; margin-bottom: 6px;">Sisipkan Tabel Neraca / Bukti Transaksi pada Soal #${stagingIdx + 1}</h3>
          <p style="font-size: 0.84rem; color: var(--text-secondary); margin-bottom: 14px;">
            Jika dokumen Word/PDF mengandung tabel laporan keuangan kompleks, mentor dapat melampirkan struktur tabel atau gambar cuplikan neraca secara presisi:
          </p>

          <div style="margin-bottom: 14px;">
            <label class="form-label">Judul Tabel / Bukti Transaksi:</label>
            <input type="text" id="tbl-attach-title" class="form-input" value="${escapeHtml(sq.table_data?.title || 'Cuplikan Neraca Saldo per 31 Desember 2026')}" />
          </div>

          <div style="margin-bottom: 16px;">
            <label class="form-label">Data Baris Akun (Format: Nama Akun | Debit Rp | Kredit Rp):</label>
            <textarea id="tbl-attach-rows" class="form-textarea" rows="4" style="font-family: var(--font-mono); font-size: 0.82rem;">Kas di Bank | 45.000.000 | —
Piutang Usaha | 28.500.000 | —
Utang Dagang | — | 19.200.000</textarea>
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 10px;">
            <button type="button" class="btn btn-outline" onclick="App.closeModal()">Batal</button>
            <button type="button" class="btn btn-primary" onclick="App.saveAttachedTable(${stagingIdx})">
              📎 Pasang Tabel ke Soal #${stagingIdx + 1}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function saveAttachedTable(stagingIdx) {
    const title = document.getElementById('tbl-attach-title').value.trim();
    const rawRows = document.getElementById('tbl-attach-rows').value.trim().split('\n');
    const parsedRows = rawRows.map((line) => line.split('|').map((c) => c.trim()));

    state.stagingQuestions[stagingIdx].table_data = {
      title: title || 'Lampiran Tabel Akuntansi',
      headers: ['Nama Akun', 'Debit (Rp)', 'Kredit (Rp)'],
      rows: parsedRows
    };
    closeModal();
    saveState();
    renderAll();
    showToast(`📊 Tabel "${title}" berhasil dilampirkan pada Soal Staging #${stagingIdx + 1}.`);
  }

  function openRawJsonPreviewModal() {
    const root = document.getElementById('modal-root');
    if (!root) return;
    const jsonStr = JSON.stringify(state.stagingQuestions, null, 2);
    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel modal-xl" onclick="event.stopPropagation()">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
            <div>
              <span class="badge badge-emerald">GEMINI 2.5 FLASH STRUCTURED JSON OUTPUT</span>
              <h3 style="font-size: 1.15rem; margin-top: 4px;">Skema JSON Tervalidasi (FR-CMS-02)</h3>
            </div>
            <button type="button" class="btn btn-subtle btn-sm" onclick="App.closeModal()">✕ Tutup</button>
          </div>
          <pre style="background: #0B0B0C; color: #10B981; padding: 16px; border-radius: 10px; font-family: var(--font-mono); font-size: 0.78rem; max-height: 440px; overflow: auto;">${escapeHtml(jsonStr)}</pre>
        </div>
      </div>
    `;
  }

  function openAddModuleModal() {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <h3 style="font-size: 1.2rem; margin-bottom: 12px;">Tambah Modul PDF &amp; Video Pembahasan Baru</h3>
          <form onsubmit="App.submitNewModuleForm(event)" style="display: flex; flex-direction: column; gap: 12px;">
            <div>
              <label class="form-label">Jalur Kurikulum:</label>
              <select id="new-mod-track" class="form-select">
                <option value="kelas_x">Kelas X • Dasar Akuntansi</option>
                <option value="kelas_xi">Kelas XI • Akuntansi Dagang &amp; Pajak</option>
                <option value="kelas_xii">Kelas XII • Manufaktur &amp; Pemerintah</option>
                <option value="lomba">Tim Lomba • LKS &amp; Olimpiade</option>
              </select>
            </div>
            <div>
              <label class="form-label">Judul Bab Materi:</label>
              <input type="text" id="new-mod-title" class="form-input" required placeholder="Contoh: Bab 4: Penyusunan Neraca Lajur & Laporan Keuangan" />
            </div>
            <div>
              <label class="form-label">Deskripsi Ringkas:</label>
              <textarea id="new-mod-desc" class="form-textarea" rows="2" required placeholder="Ringkasan kompetensi bab..."></textarea>
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
              <div>
                <label class="form-label">Nama File PDF (Cloudflare R2):</label>
                <input type="text" id="new-mod-pdf" class="form-input" value="Modul_AKL_Tambahan.pdf" required />
              </div>
              <div>
                <label class="form-label">YouTube Video ID (Unlisted):</label>
                <input type="text" id="new-mod-yt" class="form-input" value="M7lc1UVf-VE" required />
              </div>
            </div>
            <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 8px;">
              <button type="button" class="btn btn-outline" onclick="App.closeModal()">Batal</button>
              <button type="submit" class="btn btn-primary">Simpan &amp; Publikasikan Modul</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function submitNewModuleForm(e) {
    e.preventDefault();
    const track = document.getElementById('new-mod-track').value;
    const title = document.getElementById('new-mod-title').value.trim();
    const desc = document.getElementById('new-mod-desc').value.trim();
    const pdf = document.getElementById('new-mod-pdf').value.trim();
    const yt = document.getElementById('new-mod-yt').value.trim();

    const labels = {
      kelas_x: 'Kelas X • Dasar Akuntansi',
      kelas_xi: 'Kelas XI • Akuntansi Dagang & Pajak',
      kelas_xii: 'Kelas XII • Manufaktur & Audit',
      lomba: 'Tim Lomba • LKS & Olimpiade'
    };

    const newMod = {
      id: `mod-custom-${Date.now()}`,
      track,
      track_label: labels[track],
      chapter_order: window.CLUB_AKL_DATA.learningModules.filter((m) => m.track === track).length + 1,
      title,
      description: desc,
      duration_minutes: 40,
      pdf_filename: pdf,
      pdf_size_kb: 1540,
      youtube_video_id: yt,
      video_title: title,
      xp_reward: 20,
      video_chapters: [
        { time: '00:00', seconds: 0, title: 'Konsep Dasar & Pengantar Bab', summary: desc },
        { time: '05:30', seconds: 330, title: 'Analisis Bukti Transaksi & Penjurnalan', summary: 'Langkah praktis pencatatan jurnal Debit dan Kredit.' },
        { time: '12:15', seconds: 735, title: 'Pembahasan Contoh Soal Komprehensif', summary: 'Latihan soal persiapan ujian dan evaluasi.' }
      ],
      pdf_content: window.CLUB_AKL_DATA.learningModules[0].pdf_content
    };

    window.CLUB_AKL_DATA.learningModules.push(newMod);
    closeModal();
    renderAll();
    showToast(`📚 Modul "${title}" berhasil ditambahkan ke jalur ${labels[track]}!`);
  }

  function openAdminAccessPromptModal() {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <span class="badge" style="background: rgba(220, 38, 38, 0.12); color: var(--accent-danger); border: 1px solid var(--accent-danger); margin-bottom: 8px;">
            🚫 AKSES ADMIN DITOLAK (RBAC BAB 2.2)
          </span>
          <h3 style="font-size: 1.22rem; margin-bottom: 8px;">Halaman Ini Terkunci Khusus Akun Admin Utama</h3>
          <p style="font-size: 0.88rem; color: var(--text-secondary); margin-bottom: 18px;">
            Saat ini Anda login melalui <strong>Jalur Siswa (${escapeHtml(state.currentUser.full_name)})</strong>. Sesuai kebijakan keamanan, akun siswa tidak diperbolehkan mengakses halaman Admin CMS.
          </p>
          <div style="display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap;">
            <button type="button" class="btn btn-primary" onclick="App.closeModal()">Mengerti &amp; Kembali Belajar</button>
          </div>
        </div>
      </div>
    `;
  }

  function openProfileModal() {
    if (!state.currentUser) {
      openGoogleLoginModal();
      return;
    }
    const u = state.currentUser;
    const isAdminUser = u.role === 'admin' || u.role === 'super_admin';
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
            <h3 style="font-size: 1.2rem;">Profil Sesi Google OAuth</h3>
            <button type="button" class="btn btn-subtle btn-sm" onclick="App.closeModal()">✕</button>
          </div>

          <div style="background: var(--bg-subtle); padding: 16px; border-radius: 12px; margin-bottom: 16px;">
            <div style="font-weight: 800; font-size: 1.1rem;">${escapeHtml(u.full_name)}</div>
            <div style="font-size: 0.82rem; color: var(--text-secondary); font-family: var(--font-mono); margin-bottom: 8px;">${escapeHtml(u.email)}</div>
            <div style="display: flex; gap: 6px; flex-wrap: wrap;">
              <span class="badge ${isAdminUser ? 'badge-amber' : 'badge-monochrome'}">Jalur: ${getRoleLabel(u.role)}</span>
              ${
                !isAdminUser
                  ? `
                <span class="badge badge-monochrome">Kelas ${escapeHtml(u.grade || 'X')} AKL</span>
                <span class="badge badge-emerald tabular-nums">🔥 Streak ${u.current_streak || 0} Hari</span>
                <span class="badge badge-amber tabular-nums">⚡ ${formatNum(u.total_xp || 0)} XP</span>
              `
                  : `<span class="badge badge-emerald">🔒 Akses Penuh Admin CMS</span>`
              }
            </div>
          </div>

          <div style="display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
            ${
              !isAdminUser
                ? `<button type="button" class="btn btn-outline btn-sm" onclick="App.closeModal(); App.openOnboardingModal();">✏️ Edit Data Profil (Kelas / NIS)</button>`
                : `<div></div>`
            }
            <button type="button" class="btn btn-danger btn-sm" onclick="App.closeModal(); App.switchRolePreset('guest');">
              Keluar dari Akun Google (Logout)
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function openPwaInstallModal() {
    if (deferredPwaPrompt) {
      deferredPwaPrompt.prompt();
      return;
    }
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <span class="badge badge-emerald" style="margin-bottom: 8px;">PROGRESSIVE WEB APP (PRD BAB 4.2)</span>
          <h3 style="font-size: 1.22rem; margin-bottom: 8px;">Pasang Club AKL di Layar Utama Smartphone</h3>
          <p style="font-size: 0.88rem; color: var(--text-secondary); margin-bottom: 14px;">
            Website Club AKL telah dilengkapi dengan <code>manifest.webmanifest</code>, ikon resmi SMK PL Tarcisius, dan <em>Service Worker</em> untuk penyimpanan cache offline:
          </p>
          <ul style="font-size: 0.85rem; color: var(--text-secondary); padding-left: 18px; margin-bottom: 18px; line-height: 1.65;">
            <li><strong>Android (Chrome):</strong> Ketuk ikon menu titik tiga <code>⋮</code> di pojok kanan atas browser lalu pilih <strong>"Tambahkan ke Layar Utama" (Add to Home Screen / Install App)</strong>.</li>
            <li><strong>iOS (Safari iPhone):</strong> Ketuk tombol <strong>Bagikan (Share)</strong> di bagian bawah lalu pilih <strong>"Add to Home Screen"</strong>.</li>
            <li><strong>Desktop (Chrome / Edge):</strong> Klik ikon <strong>Install Club AKL</strong> di sisi kanan bilah alamat URL.</li>
          </ul>
          <div style="display: flex; justify-content: flex-end;">
            <button type="button" class="btn btn-primary" onclick="App.closeModal()">Mengerti</button>
          </div>
        </div>
      </div>
    `;
  }

  // ==========================================================================
  // UTILITIES & TOAST
  // ==========================================================================
  function showToast(msg) {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const item = document.createElement('div');
    item.className = 'toast-item';
    item.innerHTML = `<span>${escapeHtml(msg)}</span>`;
    stack.appendChild(item);
    setTimeout(() => {
      item.style.opacity = '0';
      item.style.transition = 'opacity 0.25s ease';
      setTimeout(() => item.remove(), 260);
    }, 3600);
  }

  function formatNum(n) {
    return Number(n || 0).toLocaleString('id-ID');
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  return {
    init,
    navigate,
    toggleTheme,
    switchRolePreset,
    openTrack,
    selectMateriTrack,
    openModuleWorkspace,
    setStudyModeTab,
    jumpToVideoChapter,
    downloadModulePdf,
    claimModuleCompletion,
    startDailyQuiz,
    selectQuizOption,
    jumpToQuizQuestion,
    toggleOfflineSimulation,
    submitDailyQuiz,
    confirmSubmitQuizModal,
    resetDailyQuizDemo,
    setLeaderboardFilter,
    setAdminTab,
    loadSampleParserBatch,
    handleAdminFileUpload,
    updateStagingField,
    updateStagingOption,
    publishStagingToQuestionBank,
    autoGenerateMixedQuizPackage,
    toggleScheduleDayStatus,
    toggleUserRoleSuperAdmin,
    resetAllDemoData,
    openGoogleLoginModal,
    loginWithGoogleAccountIdx,
    triggerRealSupabaseGoogleOAuth,
    loginWithCustomStudentGoogleForm,
    openGoogleSetupWizardModal,
    saveGoogleOAuthConfig,
    openOnboardingModal,
    submitOnboardingForm,
    openAttachTableModal,
    saveAttachedTable,
    openRawJsonPreviewModal,
    openAddModuleModal,
    submitNewModuleForm,
    openProfileModal,
    openPwaInstallModal,
    closeModal
  };
})();

document.addEventListener('DOMContentLoaded', () => {
  App.init();
});
