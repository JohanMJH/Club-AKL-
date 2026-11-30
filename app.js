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
    studyModeTab: 'baca', // 'baca' (utama mobile-first) | 'video' (YouTube lazy)
    activeVideoChapterIdx: 0,
    completedModuleIds: [],
    quizMode: 'daily', // 'daily' | 'topic'
    topicPractice: {
      topicId: null,
      topicTitle: '',
      track: '',
      isLoading: false,
      status: 'idle', // 'idle' | 'in_progress' | 'submitted'
      questions: [],
      answers: {},
      result: null
    },
    // Daily Quiz State (FR-QUIZ-01 s.d. FR-QUIZ-05)
    quizSession: {
      attemptId: null,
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
    stagingTargetBank: 'question_bank', // 'question_bank' | 'practice_questions'
    activeBatchMeta: null,
    stagingQuestions: [],
    showRawJsonModal: false,
    publishedCustomQuestions: []
  };

  let quizTimerInterval = null;
  let wibClockInterval = null;
  let deferredPwaPrompt = null;
  let supabaseClient = null;
  const SWR_STORAGE_KEY = 'club_akl_swr_v1';
  const OFFLINE_MODULES_KEY = 'club_akl_offline_modules_v1';
  const swrMemoryCache = new Map();
  let isAuthChecking = false;
  let isModulesLoading = false;
  let isLeaderboardLoading = false;
  let adminStudents = [];
  let isAdminStudentsLoading = false;
  let adminQuizStatus = {
    loaded: false,
    isLoading: false,
    error: '',
    questionBankCount: 0,
    totalQuizzesCount: 0,
    quizzes: [],
    lastUpdatedAt: null
  };
  let delegatedListenersBound = false;

  // ==========================================================================
  // LIGHTWEIGHT STALE-WHILE-REVALIDATE (SWR) CLIENT CACHE & OFFLINE STORAGE
  // ==========================================================================
  function readSwrEntry(key) {
    if (swrMemoryCache.has(key)) return swrMemoryCache.get(key);
    try {
      const all = JSON.parse(localStorage.getItem(SWR_STORAGE_KEY) || '{}');
      if (all[key]) {
        swrMemoryCache.set(key, all[key]);
        return all[key];
      }
    } catch (e) {}
    return null;
  }

  function writeSwrEntry(key, value) {
    const entry = { ts: Date.now(), data: value };
    swrMemoryCache.set(key, entry);
    try {
      const all = JSON.parse(localStorage.getItem(SWR_STORAGE_KEY) || '{}');
      all[key] = entry;
      localStorage.setItem(SWR_STORAGE_KEY, JSON.stringify(all));
    } catch (e) {}
  }

  async function fetchWithSwr(key, fetcherFn, { staleTimeMs = 60000, force = false, onData } = {}) {
    const cached = readSwrEntry(key);
    if (cached && onData) {
      onData(cached.data, true);
    }
    if (!force && cached && Date.now() - cached.ts < staleTimeMs) {
      return cached.data;
    }
    try {
      const fresh = await fetcherFn();
      if (fresh !== null && fresh !== undefined) {
        writeSwrEntry(key, fresh);
        if (onData) onData(fresh, false);
      }
      return fresh;
    } catch (e) {
      return cached ? cached.data : null;
    }
  }

  function persistOpenedModuleOffline(mod) {
    if (!mod || !mod.id) return;
    try {
      const map = JSON.parse(localStorage.getItem(OFFLINE_MODULES_KEY) || '{}');
      map[mod.id] = mod;
      localStorage.setItem(OFFLINE_MODULES_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  function restoreOfflineCachedModules() {
    try {
      const map = JSON.parse(localStorage.getItem(OFFLINE_MODULES_KEY) || '{}');
      const existingIds = new Set(window.CLUB_AKL_DATA.learningModules.map((m) => m.id));
      Object.values(map).forEach((cachedMod) => {
        if (
          cachedMod &&
          cachedMod.id &&
          !/^mod-(x|xi|xii|lks)-\d+$/i.test(String(cachedMod.id)) &&
          !existingIds.has(cachedMod.id)
        ) {
          window.CLUB_AKL_DATA.learningModules.push(cachedMod);
        }
      });
    } catch (e) {}
  }

  function updateOnlineStatusBanner() {
    const banner = document.getElementById('offline-network-banner');
    if (!banner) return;
    const isOffline = navigator.onLine === false;
    banner.style.display = isOffline ? 'block' : 'none';
  }

  function renderDashboardSkeleton() {
    return `
      <div class="dashboard-top-grid" aria-busy="true" aria-label="Memuat ringkasan progres belajar">
        <div class="card skeleton-card">
          <div class="skeleton-line" style="width: 40%; height: 20px; margin-bottom: 14px;"></div>
          <div class="skeleton-line" style="width: 82%; height: 28px; margin-bottom: 12px;"></div>
          <div class="skeleton-line" style="width: 100%; height: 16px; margin-bottom: 8px;"></div>
          <div class="skeleton-line" style="width: 70%; height: 16px; margin-bottom: 20px;"></div>
          <div class="skeleton-line" style="width: 210px; height: 46px; border-radius: 10px;"></div>
        </div>
        <div class="card skeleton-card">
          <div class="skeleton-line" style="width: 45%; height: 18px; margin-bottom: 10px;"></div>
          <div class="skeleton-line" style="width: 65%; height: 34px; margin-bottom: 16px;"></div>
          <div class="skeleton-line" style="width: 100%; height: 48px; margin-bottom: 14px;"></div>
          <div class="skeleton-line" style="width: 100%; height: 52px;"></div>
        </div>
      </div>
    `;
  }

  function renderMateriSkeleton() {
    return `
      <div class="modules-grid" aria-busy="true" aria-label="Memuat daftar modul materi">
        ${[1, 2, 3]
          .map(
            () => `
          <div class="card skeleton-card">
            <div class="skeleton-line" style="width: 48%; height: 18px; margin-bottom: 12px;"></div>
            <div class="skeleton-line" style="width: 86%; height: 24px; margin-bottom: 10px;"></div>
            <div class="skeleton-line" style="width: 100%; height: 14px; margin-bottom: 6px;"></div>
            <div class="skeleton-line" style="width: 75%; height: 14px; margin-bottom: 18px;"></div>
            <div class="skeleton-line" style="width: 100%; height: 38px;"></div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  function renderLeaderboardSkeleton() {
    return `
      <div class="card skeleton-card" aria-busy="true" aria-label="Memuat papan peringkat siswa">
        <div class="skeleton-line" style="width: 42%; height: 20px; margin-bottom: 12px;"></div>
        <div class="skeleton-line" style="width: 74%; height: 28px; margin-bottom: 18px;"></div>
        <div class="skeleton-line" style="width: 100%; height: 48px; margin-bottom: 10px;"></div>
        <div class="skeleton-line" style="width: 100%; height: 48px; margin-bottom: 10px;"></div>
        <div class="skeleton-line" style="width: 100%; height: 48px;"></div>
      </div>
    `;
  }

  // ==========================================================================
  // INITIALIZATION & STATE PERSISTENCE
  // ==========================================================================
  function initDelegatedEventHandlers() {
    if (delegatedListenersBound) return;
    delegatedListenersBound = true;

    document.addEventListener('click', (event) => {
      const target = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('[data-action]')
        : null;
      if (!target || target.disabled) return;

      const action = target.dataset.action;
      switch (action) {
        case 'open-chapter-progress':
          openChapterFromProgress(target.dataset.modId || '');
          break;
        case 'open-module-workspace':
          openModuleWorkspace(target.dataset.modId || '', target.dataset.tab || 'baca');
          break;
        case 'download-module-pdf':
          downloadModulePdf(target.dataset.modId || '');
          break;
        case 'start-topic-practice':
          startTopicPracticeQuiz(
            target.dataset.topicId || '',
            target.dataset.topicTitle || '',
            target.dataset.topicTrack || 'kelas_x'
          );
          break;
        case 'jump-video-chapter':
          jumpToVideoChapter(Number(target.dataset.chapterIdx));
          break;
        case 'claim-module':
          claimModuleCompletion(target.dataset.modId || '');
          break;
        case 'select-topic-option':
          selectTopicPracticeOption(target.dataset.questionId || '', target.dataset.optionKey || '');
          break;
        case 'select-quiz-option':
          selectQuizOption(target.dataset.questionId || '', target.dataset.optionKey || '');
          break;
        case 'jump-quiz-question':
          jumpToQuizQuestion(Number(target.dataset.questionIdx));
          break;
        case 'set-leaderboard-class':
          setLeaderboardFilter(null, target.dataset.classKey || 'ALL');
          break;
        case 'open-attach-table':
          openAttachTableModal(Number(target.dataset.stagingIdx));
          break;
        case 'remove-staging-question':
          removeStagingQuestion(Number(target.dataset.stagingIdx));
          break;
        case 'delete-module-admin':
          deleteModuleAdmin(target.dataset.modId || '');
          break;
        case 'toggle-competition-team':
          adminToggleCompetitionTeam(target.dataset.studentId || '', target.dataset.nextTeam === 'true');
          break;
        case 'save-attached-table':
          saveAttachedTable(Number(target.dataset.stagingIdx));
          break;
        default:
          break;
      }
    });

    document.addEventListener('change', (event) => {
      const target = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('[data-change-action]')
        : null;
      if (!target) return;

      const action = target.dataset.changeAction;
      if (action === 'update-staging-field') {
        updateStagingField(Number(target.dataset.stagingIdx), target.dataset.field || '', target.value);
      } else if (action === 'update-staging-option') {
        updateStagingOption(Number(target.dataset.stagingIdx), target.dataset.optionKey || '', target.value);
      }
    });

    document.addEventListener('input', (event) => {
      const target = event.target;
      if (target && target.id === 'new-mod-pdf' && typeof target.removeAttribute === 'function') {
        target.removeAttribute('aria-invalid');
      }
    });
  }

  function init() {
    initDelegatedEventHandlers();
    loadState();
    restoreOfflineCachedModules();
    applyTheme(state.theme);
    syncRouteFromLocation();
    updateOnlineStatusBanner();
    initRealGoogleAndSupabaseAuth();

    window.addEventListener('online', updateOnlineStatusBanner);
    window.addEventListener('offline', updateOnlineStatusBanner);

    window.addEventListener('popstate', () => {
      syncRouteFromLocation();
      renderAll();
    });

    startWibLiveClock();
    resumeQuizTimerIfActive();
    renderAll();

    // PWA beforeinstallprompt listener
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPwaPrompt = e;
    });

    // Register Service Worker for PWA (App Shell + Stale-While-Revalidate Offline)
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker
        .register('./sw.js?v=9.3', { updateViaCache: 'none' })
        .then((reg) => reg.update())
        .catch(() => {});
    }
  }

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const hadLegacySchedule = Object.prototype.hasOwnProperty.call(parsed, 'quizScheduleDays');
        if (hadLegacySchedule) {
          delete parsed.quizScheduleDays;
        }
        state = { ...state, ...parsed, quizSession: { ...state.quizSession, ...(parsed.quizSession || {}) } };
        delete state.quizScheduleDays;
        // Bersihkan sesi lama pra-RBAC yang belum memiliki UUID JWT Supabase resmi
        if (state.currentUser && (!state.currentUser.id || String(state.currentUser.id).startsWith('usr-'))) {
          state.currentUser = null;
        }
        if (state.currentUser && state.currentUser.role === 'super_admin') {
          state.currentUser.role = 'admin';
        }
        if (Array.isArray(state.stagingQuestions)) {
          state.stagingQuestions = state.stagingQuestions.filter((q) => !String(q.id || '').startsWith('stg-'));
        }
        if (hadLegacySchedule) {
          saveState();
        }
      } else {
        state.currentUser = null;
      }
    } catch (e) {
      state.currentUser = null;
    }
  }

  function saveState() {
    try {
      const toPersist = { ...state };
      delete toPersist.quizScheduleDays;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toPersist));
    } catch (e) {}
  }

  function formatQuizDurationLabel(durationSeconds) {
    const sec = Math.max(0, Math.round(Number(durationSeconds || 0)));
    if (sec <= 0) return '–';
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    if (rem === 0) return `${mins} Menit`;
    return `${mins} Menit ${rem} Detik`;
  }

  function formatQuizTimerClock(durationSeconds) {
    const sec = Math.max(0, Math.round(Number(durationSeconds || 0)));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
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
      iconSlot.innerHTML =
        theme === 'dark'
          ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>'
          : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    }
  }

  function toggleTheme() {
    const next = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    showToast(next === 'dark' ? 'Mode Gelap diaktifkan' : 'Mode Terang diaktifkan');
  }

  let serverClockOffsetMs = 0;

  function getSyncedNowMs() {
    return Date.now() + serverClockOffsetMs;
  }

  function getWibDateObj() {
    const syncedNowMs = getSyncedNowMs();
    const now = new Date(syncedNowMs);
    const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
    return new Date(utcMs + 7 * 3600000);
  }

  function getWibDateIso() {
    const d = getWibDateObj();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function getEffectiveActiveStreak(user) {
    if (!user) return 0;
    const rawStreak = Math.max(0, Number(user.current_streak || 0));
    if (rawStreak <= 0 || !user.last_quiz_date) return 0;
    const todayParts = getWibDateIso().split('-').map(Number);
    const lastParts = String(user.last_quiz_date).slice(0, 10).split('-').map(Number);
    if (lastParts.length !== 3 || lastParts.some(Number.isNaN)) return 0;
    const todayUtc = Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2]);
    const lastUtc = Date.UTC(lastParts[0], lastParts[1] - 1, lastParts[2]);
    const gapDays = Math.round((todayUtc - lastUtc) / 86400000);
    if (gapDays <= 1) return rawStreak;
    if (gapDays === 2 && Number(user.streak_freezes || 0) > 0) return rawStreak;
    return 0;
  }

  function countValidPackageAnswers(questions, answersMap) {
    if (!Array.isArray(questions) || !answersMap) return 0;
    const validOpts = new Set(['A', 'B', 'C', 'D', 'E']);
    return questions.reduce((acc, q) => {
      const ans = String(answersMap[q.id] ?? '').trim().toUpperCase();
      return acc + (validOpts.has(ans) ? 1 : 0);
    }, 0);
  }

  async function syncServerClock() {
    if (!supabaseClient) return;
    try {
      const t0 = Date.now();
      const { data, error } = await supabaseClient.rpc('get_server_time');
      const t1 = Date.now();
      if (!error && data && data.serverEpochMs) {
        const rttHalf = Math.round((t1 - t0) / 2);
        serverClockOffsetMs = Number(data.serverEpochMs) + rttHalf - t1;
      }
    } catch (e) {}
  }

  function startWibLiveClock() {
    const updateClock = () => {
      const wibDate = getWibDateObj();

      const hh = String(wibDate.getHours()).padStart(2, '0');
      const mm = String(wibDate.getMinutes()).padStart(2, '0');
      const ss = String(wibDate.getSeconds()).padStart(2, '0');

      const remSecToMidnight = (23 - wibDate.getHours()) * 3600 + (59 - wibDate.getMinutes()) * 60 + (60 - wibDate.getSeconds());
      const remHours = Math.floor(remSecToMidnight / 3600);
      const remMins = Math.floor((remSecToMidnight % 3600) / 60);

      const clockEl = document.getElementById('wib-live-clock');
      const resetEl = document.getElementById('wib-reset-countdown');
      if (clockEl) clockEl.textContent = `WIB ${hh}:${mm}:${ss}`;
      if (resetEl) resetEl.textContent = `Reset 00:00: ${remHours}j ${remMins}m`;
    };
    updateClock();
    if (wibClockInterval) clearInterval(wibClockInterval);
    wibClockInterval = setInterval(updateClock, 1000);
  }

  // ==========================================================================
  // RBAC & GOOGLE OAUTH 2.0 LOGIN + ONBOARDING (PRD BAB 2.2 & BAB 3.1)
  // ==========================================================================
  function getPathForView(view) {
    const map = {
      beranda: '/',
      materi: '/materi',
      kuis: '/kuis',
      peringkat: '/peringkat',
      profil: '/profil',
      admin: '/admin'
    };
    return map[view] || '/';
  }

  function updateBrowserUrlForView(view, replace = false) {
    try {
      if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
      const targetPath = getPathForView(view);
      if (window.location.pathname !== targetPath) {
        if (replace) {
          window.history.replaceState({ view }, '', targetPath);
        } else {
          window.history.pushState({ view }, '', targetPath);
        }
      }
    } catch (e) {}
  }

  function syncRouteFromLocation() {
    const rawPath = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
    const pathMap = {
      '/': 'beranda',
      '/materi': 'materi',
      '/kuis': 'kuis',
      '/peringkat': 'peringkat',
      '/profil': 'profil',
      '/admin': 'admin'
    };
    const requestedView = pathMap[rawPath];
    if (!requestedView) return;

    // Route Guard /admin (Task 2 P0): tolak & redirect non-admin ke Beranda (/)
    if (requestedView === 'admin') {
      if (!state.currentUser || state.currentUser.role !== 'admin') {
        state.currentView = 'beranda';
        updateBrowserUrlForView('beranda', true);
        if (state.currentUser) {
          setTimeout(() => showToast('Akses Ditolak (403): Rute /admin hanya untuk Pengajar/Admin.'), 80);
        }
        return;
      }
    }

    if (!state.currentUser && requestedView !== 'beranda') {
      state.currentView = 'beranda';
      updateBrowserUrlForView('beranda', true);
      return;
    }

    state.currentView = requestedView;
  }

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
      adminStudents = [];
      adminQuizStatus = {
        loaded: false,
        isLoading: false,
        error: '',
        questionBankCount: 0,
        totalQuizzesCount: 0,
        quizzes: [],
        lastUpdatedAt: null
      };
      updateBrowserUrlForView('beranda', true);
      saveState();
      renderAll();
      showToast('Anda telah keluar dari sesi akun Google.');
      return;
    }
    openGoogleLoginModal('', preset === 'admin' ? 'admin' : 'student');
  }

  function getRoleLabel(role) {
    if (!role) return 'BELUM LOGIN';
    if (role === 'student') return 'SISWA';
    if (role === 'admin') return 'ADMIN';
    return role.toUpperCase();
  }

  function navigate(view) {
    // Auth Guard: pengunjung belum login dilarang masuk rute internal
    if (!state.currentUser && view !== 'beranda') {
      updateBrowserUrlForView('beranda', true);
      if (view === 'admin') {
        openGoogleLoginModal(
          'Halaman Admin CMS dikhususkan bagi Pengajar/Admin. Silakan login menggunakan akun Google Admin Anda.',
          'admin'
        );
      } else {
        openGoogleLoginModal(
          `Untuk mengakses halaman ${view.toUpperCase()}, silakan masuk menggunakan akun Google terlebih dahulu.`,
          'student'
        );
      }
      return;
    }

    // Route Guard Ketat RBAC untuk /admin: non-admin dialihkan ke Beranda (/)
    if (view === 'admin' && (!state.currentUser || state.currentUser.role !== 'admin')) {
      state.currentView = 'beranda';
      updateBrowserUrlForView('beranda', true);
      saveState();
      renderAll();
      showToast('Akses Ditolak (403): Halaman Admin CMS khusus akun Admin.');
      return;
    }

    // Cek Onboarding wajib bagi siswa baru (kecuali membuka tab Profil)
    if (state.currentUser && state.currentUser.role === 'student' && !state.currentUser.is_onboarded && view !== 'profil') {
      openOnboardingModal();
      return;
    }

    if (view === 'kuis') {
      state.quizMode = 'daily';
    }
    if (view === 'admin' && state.adminTab === 'rbac') {
      fetchAdminStudentsFromSupabase();
    }
    if (view === 'admin' && state.adminTab === 'schedule') {
      fetchAdminQuizStatusFromSupabase();
    }
    state.currentView = view;
    updateBrowserUrlForView(view, false);
    saveState();
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ==========================================================================
  // RENDER ORCHESTRATOR
  // ==========================================================================
  function renderAll() {
    const isGuest = !state.currentUser;
    document.body.classList.toggle('is-guest', isGuest);

    if (isGuest && state.currentView !== 'beranda') {
      state.currentView = 'beranda';
      updateBrowserUrlForView('beranda', true);
    }

    // Double RBAC Guard pada render loop: cegah render Admin CMS untuk selain role === 'admin'
    if (state.currentView === 'admin' && (!state.currentUser || state.currentUser.role !== 'admin')) {
      state.currentView = 'beranda';
      updateBrowserUrlForView('beranda', true);
    }

    renderRbacTopBar();
    renderHeaderAndNav();
    const container = document.getElementById('app-main-content');
    if (!container) return;

    if (isGuest) {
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
      case 'profil':
        container.innerHTML = renderProfileView();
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
      materi: 'Katalog Materi Belajar (Modul & Video Pembahasan)',
      kuis: 'Kuis Harian Akuntansi',
      peringkat: 'Papan Peringkat (Leaderboard) & Daily Streak',
      profil: 'Profil Akun & Progres Bab Kurikulum',
      admin: 'Admin CMS Dashboard & Multi-Document Question Parser',
      blueprint: 'Arsitektur & Skema Database'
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

    // Tampilkan menu Admin CMS di sidebar desktop HANYA jika session terautentikasi memiliki role === 'admin'
    const isAdminLogged = Boolean(state.currentUser && state.currentUser.role === 'admin');
    const sidebarAdminLabel = document.getElementById('sidebar-admin-section-label');
    const sidebarAdminBtn = document.getElementById('sidebar-admin-nav-btn');
    if (sidebarAdminLabel) sidebarAdminLabel.style.display = isAdminLogged ? '' : 'none';
    if (sidebarAdminBtn) sidebarAdminBtn.style.display = isAdminLogged ? '' : 'none';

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
              <span>Login Siswa</span>
            </button>
            <button type="button" class="btn btn-outline btn-sm" onclick="App.openGoogleLoginModal('', 'admin')">
              <span>Login Admin</span>
            </button>
          </div>
        `;
      }
    } else {
      const isAdminUser = state.currentUser.role === 'admin';
      if (streakPill) {
        streakPill.style.display = isAdminUser ? 'none' : 'inline-flex';
        document.getElementById('header-streak-val').textContent = `${getEffectiveActiveStreak(state.currentUser)} Hari`;
        document.getElementById('header-freeze-badge').textContent = `(Freeze: ${state.currentUser.streak_freezes || 0})`;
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
          <button type="button" class="user-chip-btn" onclick="App.navigate('profil')" title="Profil & Progres Bab">
            <span class="user-avatar-circle">${initials}</span>
            <span class="user-name-label" style="text-align: left; line-height: 1.15;">
              <div style="font-weight: 700; font-size: 0.8rem;">${escapeHtml(state.currentUser.full_name.split(' ').slice(0, 2).join(' '))}</div>
              <div style="font-size: 0.68rem; color: var(--text-secondary);">
                ${isAdminUser ? 'Admin Pengajar' : `Kelas ${state.currentUser.grade || 'X'} ${state.currentUser.is_competition_team ? '• Tim Lomba' : '• Siswa'}`}
              </div>
            </span>
          </button>
        `;
      }
    }
  }

  // ==========================================================================
  // 1. GUEST LANDING PAGE VIEW (FR-AUTH-01)
  // ==========================================================================
  function renderGuestLandingView() {
    return `
      <section class="hero-banner">
        <div class="hero-grid">
          <div>
            <div class="hero-eyebrow">
              <span>PROGRAM KEAHLIAN AKUNTANSI &amp; KEUANGAN LEMBAGA (AKL)</span>
            </div>
            <h1 class="hero-title">
              Pusat Belajar Modul PDF, Video Pembahasan &amp; Kuis Harian Club AKL.
            </h1>
            <p class="hero-subtitle">
              Portal belajar terpadu untuk siswa Akuntansi <strong>SMK PL Tarcisius</strong> dalam mempelajari modul materi, video pembahasan, serta latihan kuis akuntansi harian.
            </p>

            <div class="hero-cta-row">
              <button type="button" class="google-oauth-btn" onclick="App.triggerRealSupabaseGoogleOAuth('student')">
                <span class="google-icon-wrap" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
                </span>
                <span>Masuk sebagai Siswa (Google)</span>
              </button>

              <button type="button" class="btn btn-outline btn-lg" onclick="App.openGoogleLoginModal('', 'admin')">
                <span>Jalur Login Khusus Admin</span>
              </button>

              <button type="button" class="btn btn-subtle btn-lg" onclick="App.openPwaInstallModal()">
                <span>Pasang Aplikasi (PWA HP)</span>
              </button>
            </div>

            <div class="hero-trust-strip">
              <div>
                <div class="trust-metric-label">Materi Terstruktur</div>
                <div class="trust-metric-value">Modul &amp; Video Bab</div>
              </div>
              <div>
                <div class="trust-metric-label">Latihan Rutin</div>
                <div class="trust-metric-value">Kuis Reset 00:00 WIB</div>
              </div>
              <div>
                <div class="trust-metric-label">Retensi Belajar</div>
                <div class="trust-metric-value">Streak &amp; Peringkat</div>
              </div>
            </div>
          </div>

          <!-- Right Preview Panel -->
          <div class="hero-preview-panel" style="justify-content: center;">
            <div style="display: flex; align-items: center; gap: 14px;">
              <img src="./assets/logo-akl.png" alt="Logo Resmi Akuntansi SMK PL Tarcisius" class="hero-logo-showcase" />
              <div>
                <span class="badge badge-monochrome" style="margin-bottom: 6px;">IDENTITAS RESMI</span>
                <h3 style="font-size: 1.15rem;">AKUNTANSI SMK PL TARCISIUS</h3>
                <p style="font-size: 0.82rem; color: var(--text-secondary);">Portal Terpadu Persiapan Ujian Sekolah, LKS SMK &amp; Olimpiade Akuntansi</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  // ==========================================================================
  // 2. STUDENT DASHBOARD VIEW (BERANDA — GAMIFICATION + QUICK ACCESS)
  // ==========================================================================
  function getOrderedChapters() {
    return [...(window.CLUB_AKL_DATA.learningModules || [])].sort(
      (a, b) => (Number(a.chapter_order) || 1) - (Number(b.chapter_order) || 1)
    );
  }

  function formatChapterTitle(mod) {
    const num = Number(mod?.chapter_order) || 1;
    const raw = String(mod?.title || '').trim();
    if (/^bab\s*\d+/i.test(raw)) return raw;
    return `Bab ${num}: ${raw}`;
  }

  function openChapterFromProgress(modId) {
    if (modId) {
      state.activeStudyModuleId = modId;
      state.studyModeTab = 'baca';
      state.activeVideoChapterIdx = 0;
    }
    navigate('materi');
  }

  function renderStudentDashboardView() {
    if (isAuthChecking && !state.currentUser) {
      return renderDashboardSkeleton();
    }
    const user = state.currentUser;
    const allChapters = getOrderedChapters();
    const totalModules = allChapters.length;
    const completedCount = allChapters.filter((m) => state.completedModuleIds.includes(m.id)).length;
    const progressPct = totalModules > 0 ? Math.round((completedCount / totalModules) * 100) : 0;
    const quizPkg = window.CLUB_AKL_DATA.dailyQuizPackage;
    const quizDoneToday = state.quizSession.status === 'submitted';

    // Hitung peringkat user saat ini di Leaderboard Mingguan
    const sortedWeekly = getSortedLeaderboard('weekly', 'ALL');
    const myRankIdx = sortedWeekly.findIndex((u) => u.id === user.id || (u.email && u.email === user.email));
    const myRankLabel = myRankIdx >= 0 ? `Posisi #${myRankIdx + 1} →` : 'Lihat Peringkat →';

    const weekDays = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    const wibNow = getWibDateObj();
    const todayDowMon0 = (wibNow.getDay() + 6) % 7; // Senin = 0 .. Minggu = 6
    const activeStreakDays = getEffectiveActiveStreak(user);
    const streakEarnedToday = Boolean(user.last_quiz_date && String(user.last_quiz_date).slice(0, 10) === getWibDateIso());

    return `
      <!-- Welcome Strip -->
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; margin-bottom: 22px;">
        <div>
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px;">
            <span class="badge badge-monochrome">KELAS ${escapeHtml(user.grade || 'X')} AKL</span>
            ${user.is_competition_team ? '<span class="badge badge-amber">DELEGASI TIM LOMBA (LKS & OLIMPIADE)</span>' : '<span class="badge badge-emerald">SISWA REGULER</span>'}
            <span class="badge badge-monochrome tabular-nums">${user.nis ? `NIS: ${escapeHtml(user.nis)}` : 'NIS Belum Diisi'}</span>
          </div>
          <h1 style="font-size: 1.55rem;">Selamat Belajar, ${escapeHtml(user.full_name)}</h1>
        </div>

        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" class="btn btn-outline btn-sm" onclick="App.openOnboardingModal()">
            Ubah Profil / Kelas
          </button>
          ${
            user.role === 'admin' || user.role === 'super_admin'
              ? `<button type="button" class="btn btn-primary btn-sm" onclick="App.navigate('admin')">Buka Dashboard Admin CMS →</button>`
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
                ${quizDoneToday ? 'KUIS HARIAN SELESAI DIKERJAKAN' : 'KUIS HARIAN AKTIF'}
              </span>
              <span class="tabular-nums" style="font-family: var(--font-mono); font-size: 0.78rem; font-weight: 700; color: var(--text-secondary);">
                ID: ${escapeHtml(quizPkg.package_code)} • Durasi ${formatQuizDurationLabel(quizPkg.duration_seconds || 900)}
              </span>
            </div>

            <h2 style="font-size: 1.32rem; margin-bottom: 8px;">${escapeHtml(quizPkg.title)}</h2>
            <p style="font-size: 0.9rem; color: var(--text-secondary); margin-bottom: 16px;">
              1 paket seragam untuk seluruh siswa AKL SMK PL Tarcisius hari ini. Jawab <strong>semua soal</strong> sebelum pukul <strong>23:59 WIB</strong> untuk meraih <strong>+1 Streak</strong> (wajib lengkap) dan hingga <strong>+325 XP</strong> (XP mulai dihitung dari minimal 1 jawaban valid A–E)!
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
                      Lihat Kunci &amp; Pembahasan Jurnal
                    </button>
                  </div>
                `
                : `
                  <div style="font-size: 0.8rem; color: var(--text-secondary);">
                    <strong>1x Percobaan Resmi / Hari</strong> • Auto-Save Lokal &amp; Server Aktif
                  </div>
                  <button type="button" class="btn btn-primary btn-lg" onclick="App.navigate('kuis')">
                    ${state.quizSession.status === 'in_progress' ? 'Lanjutkan Sesi Kuis Harian →' : 'Mulai Kuis Harian Sekarang →'}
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
                  <span>${activeStreakDays} Hari Beruntun</span>
                </div>
              </div>
              <span class="badge badge-monochrome tabular-nums" title="Didapat otomatis setiap kelipatan 7 hari streak beruntun (PRD BAB 3.4)">
                ${user.streak_freezes || 0} Streak Freeze
              </span>
            </div>

            <!-- 7-Day Calendar Strip (Berdasarkan Hari WIB & Streak Efektif Database) -->
            <div class="streak-week-grid" style="margin-bottom: 16px;">
              ${weekDays
                .map((day, idx) => {
                  const isToday = idx === todayDowMon0;
                  const daysAgo = todayDowMon0 - idx;
                  const isDone = isToday
                    ? streakEarnedToday
                    : activeStreakDays > 0 && daysAgo > 0 && activeStreakDays >= (streakEarnedToday ? daysAgo + 1 : daysAgo);
                  return `
                    <div class="streak-day-cell ${isDone ? 'done' : ''} ${isToday ? 'today' : ''}">
                      <div>${day}</div>
                      <div style="font-size: 0.85rem; margin-top: 3px; font-weight: 800;">${isDone ? '✓' : isToday ? '•' : '–'}</div>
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
                ${formatNum(user.total_xp || 0)} XP
              </div>
            </div>
            <div style="background: var(--bg-subtle); padding: 10px 12px; border-radius: 10px; cursor: pointer;" onclick="App.navigate('peringkat')">
              <div style="font-size: 0.74rem; color: var(--text-secondary);">Peringkat Mingguan</div>
              <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.2rem; font-weight: 800;">
                ${myRankLabel}
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Progres Belajar per Masing-Masing Bab Terdaftar -->
      <div class="card" style="margin-bottom: 24px;">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
          <div>
            <span class="badge badge-monochrome">PROGRES BELAJAR PER BAB</span>
            <h2 style="font-size: 1.25rem; margin-top: 4px;">Progres Materi Inti Berdasarkan Bab Terdaftar</h2>
          </div>
          <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
            <span class="tabular-nums" style="font-size: 0.86rem; font-weight: 700;">
              ${completedCount} dari ${totalModules} Bab Selesai (${progressPct}%)
            </span>
            <button type="button" class="btn btn-outline btn-sm" onclick="App.navigate('materi')">
              Buka Materi PDF &amp; Video →
            </button>
          </div>
        </div>

        <!-- Overall Progress Bar -->
        <div style="width: 100%; height: 10px; background: var(--bg-subtle); border-radius: 999px; overflow: hidden; margin-bottom: 20px; border: 1px solid var(--border-color);">
          <div style="width: ${progressPct}%; height: 100%; background: var(--accent-emerald); transition: width 0.3s ease;"></div>
        </div>

        ${
          allChapters.length === 0
            ? `
          <div style="background: var(--bg-subtle); border: 1px dashed var(--border-strong); border-radius: 12px; padding: 20px; text-align: center;">
            <div style="font-weight: 700; font-size: 0.94rem; margin-bottom: 4px;">Belum Ada Bab Materi yang Terdaftar</div>
            <p style="font-size: 0.82rem; color: var(--text-secondary); margin-bottom: ${user.role === 'admin' ? '12px' : '0'};">
              Setiap bab materi yang ditambahkan (Bab 1, Bab 2, dst.) akan otomatis menampilkan progres belajarnya di sini.
            </p>
            ${
              user.role === 'admin'
                ? `<button type="button" class="btn btn-primary btn-sm" onclick="App.openAddModuleModal()">+ Tambah Bab 1 Sekarang</button>`
                : ''
            }
          </div>
        `
            : `
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px;">
            ${allChapters.map((mod) => renderChapterProgressCard(mod)).join('')}
          </div>
        `
        }
      </div>
    `;
  }

  function renderChapterProgressCard(mod) {
    const isDone = state.completedModuleIds.includes(mod.id);
    const pct = isDone ? 100 : 0;
    return `
      <div class="card card-interactive" style="padding: 16px; cursor: pointer; display: flex; flex-direction: column; justify-content: space-between; gap: 12px;" data-action="open-chapter-progress" data-mod-id="${escapeHtml(mod.id)}">
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px;">
            <span class="badge badge-monochrome tabular-nums">BAB ${mod.chapter_order || 1}</span>
            <span class="badge ${isDone ? 'badge-emerald' : 'badge-monochrome'} tabular-nums">${isDone ? '✓ Selesai (100%)' : 'Belum Selesai (0%)'}</span>
          </div>
          <h3 style="font-size: 0.98rem; margin-bottom: 4px;">${escapeHtml(formatChapterTitle(mod))}</h3>
          <p style="font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 10px;">${escapeHtml(mod.description || '')}</p>
          <div style="width: 100%; height: 6px; background: var(--bg-subtle); border-radius: 999px; overflow: hidden; border: 1px solid var(--border-color);">
            <div style="width: ${pct}%; height: 100%; background: var(--accent-emerald);"></div>
          </div>
        </div>
        <div style="font-size: 0.8rem; font-weight: 700; color: var(--accent-emerald);">
          ${isDone ? 'Ulas Kembali Bab Ini →' : `Pelajari Bab ${mod.chapter_order || 1} →`}
        </div>
      </div>
    `;
  }

  function openTrack(trackKey) {
    navigate('materi');
  }

  // ==========================================================================
  // 3. MODUL MATERI BELAJAR MOBILE-FIRST (MARKDOWN + TABEL OVERFLOW-X + VIDEO LAZY + JEMBATAN KUIS)
  // ==========================================================================
  function extractSafeYouTubeId(rawInput) {
    const val = String(rawInput || '').trim();
    if (!val || /\.mp4($|\?)/i.test(val)) return null;
    if (/^[a-zA-Z0-9_-]{11}$/.test(val)) return val;
    try {
      const u = new URL(val);
      if (u.hostname.includes('youtu.be')) {
        const seg = u.pathname.split('/').filter(Boolean)[0] || '';
        return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
      }
      if (u.hostname.includes('youtube.com') || u.hostname.includes('youtube-nocookie.com')) {
        const vParam = u.searchParams.get('v');
        if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
        const parts = u.pathname.split('/').filter(Boolean);
        const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
        if (embedIdx >= 0 && parts[embedIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[embedIdx + 1])) {
          return parts[embedIdx + 1];
        }
      }
    } catch (e) {}
    return null;
  }

  function getSafeModulePdfUrl(rawInput) {
    const val = String(rawInput || '').trim();
    if (!val || /\.mp4($|\?)/i.test(val)) return '';
    try {
      const parsed = new URL(val);
      if (parsed.username || parsed.password || !parsed.hostname) return '';
      const isHttps = parsed.protocol === 'https:';
      const isLocalLoopbackHttp =
        parsed.protocol === 'http:' &&
        (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
        (window.location?.hostname === '127.0.0.1' || window.location?.hostname === 'localhost');
      if (!isHttps && !isLocalLoopbackHttp) return '';
      return parsed.href;
    } catch (e) {
      return '';
    }
  }

  function extractPdfLabelFromUrl(safeUrl) {
    if (!safeUrl) return '';
    try {
      const parsed = new URL(safeUrl);
      const rawSeg = parsed.pathname.split('/').filter(Boolean).pop() || '';
      const decoded = decodeURIComponent(rawSeg).trim();
      return decoded || parsed.hostname;
    } catch (e) {
      return '';
    }
  }

  function formatInlineMarkdownSafe(text) {
    return escapeHtml(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  function isAccountingNumericCell(cellText, colIdx, headerText = '') {
    const t = String(cellText || '').trim();
    if (/debit|kredit|saldo|nominal|\(rp\)|rupiah/i.test(headerText)) return true;
    return colIdx > 0 && /^(Rp\s*)?[0-9(\-—][0-9.,)\s—\-]*$/.test(t);
  }

  function renderSafeAccountingMarkdown(mdText) {
    if (!mdText || !String(mdText).trim()) return '';
    const lines = String(mdText).replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Fenced code / formula block
      if (trimmed.startsWith('```')) {
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(escapeHtml(lines[i]));
          i++;
        }
        i++;
        out.push(
          `<pre style="background: var(--bg-subtle); border-left: 3px solid var(--text-primary); padding: 10px 12px; border-radius: 6px; font-family: var(--font-mono); font-size: 0.8rem; white-space: pre-wrap; margin-bottom: 12px;">${codeLines.join('\n')}</pre>`
        );
        continue;
      }

      // Markdown Pipe Table -> dibungkus overflow-x-auto + tabular-nums rata kanan
      if (trimmed.startsWith('|') && trimmed.endsWith('|') && i + 1 < lines.length && /^\|\s*[-:]+/.test(lines[i + 1].trim())) {
        const headers = trimmed
          .slice(1, -1)
          .split('|')
          .map((h) => h.trim());
        i += 2; // lewati baris pemisah |---|---|
        const bodyRows = [];
        while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
          bodyRows.push(
            lines[i]
              .trim()
              .slice(1, -1)
              .split('|')
              .map((c) => c.trim())
          );
          i++;
        }
        out.push(`
          <div class="accounting-table-wrap overflow-x-auto" tabindex="0" role="region" aria-label="Tabel Jurnal dan Laporan Akuntansi">
            <table class="journal-table tabular-nums">
              <thead>
                <tr>
                  ${headers.map((h, hIdx) => `<th class="${/debit|kredit|saldo|nominal|\(rp\)/i.test(h) ? 'num-col' : ''}">${formatInlineMarkdownSafe(h)}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${bodyRows
                  .map(
                    (row) => `
                  <tr>
                    ${headers
                      .map((h, cIdx) => {
                        const val = row[cIdx] ?? '';
                        const isNum = isAccountingNumericCell(val, cIdx, h);
                        return `<td class="${isNum ? 'num-col tabular-nums' : ''}">${formatInlineMarkdownSafe(val)}</td>`;
                      })
                      .join('')}
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `);
        continue;
      }

      if (trimmed.startsWith('### ')) {
        out.push(`<h4 style="font-size: 0.96rem;">${formatInlineMarkdownSafe(trimmed.slice(4))}</h4>`);
        i++;
        continue;
      }
      if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
        const hText = trimmed.replace(/^#{1,2}\s+/, '');
        out.push(`<h3 style="font-size: 1.06rem;">${formatInlineMarkdownSafe(hText)}</h3>`);
        i++;
        continue;
      }

      if (/^[-*•]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          items.push(`<li>${formatInlineMarkdownSafe(lines[i].trim().replace(/^[-*•]\s+/, ''))}</li>`);
          i++;
        }
        out.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      out.push(`<p>${formatInlineMarkdownSafe(trimmed)}</p>`);
      i++;
    }

    return out.join('\n');
  }

  function renderMateriView() {
    const modules = getOrderedChapters();
    if (isModulesLoading && modules.length === 0) {
      return renderMateriSkeleton();
    }

    const isAdminUser = Boolean(state.currentUser && state.currentUser.role === 'admin');
    const doneInRegistered = modules.filter((m) => state.completedModuleIds.includes(m.id)).length;

    if (modules.length === 0) {
      return `
        <div class="card" style="padding: 32px 24px; text-align: center; max-width: 720px; margin: 0 auto;">
          <span class="badge badge-monochrome" style="margin-bottom: 10px;">MATERI INTI AKUNTANSI (BAB 1, BAB 2, DST.)</span>
          <h1 style="font-size: 1.4rem; margin-bottom: 8px;">Belum Ada Bab Materi yang Dipublikasikan</h1>
          <p style="font-size: 0.9rem; color: var(--text-secondary); max-width: 520px; margin: 0 auto 20px;">
            Materi disajikan langsung secara berurutan mulai dari <strong>Bab 1, Bab 2, dan seterusnya</strong> tanpa dipisah per kelas agar alur belajar fokus pada inti konsep akuntansi.
          </p>
          ${
            isAdminUser
              ? `
            <button type="button" class="btn btn-primary btn-lg" onclick="App.openAddModuleModal()">
              + Tambah Materi Bab 1 Sekarang
            </button>
          `
              : `
            <button type="button" class="btn btn-outline" onclick="App.navigate('kuis')">
              Kerjakan Kuis Harian Sambil Menunggu Bab Baru →
            </button>
          `
          }
        </div>
      `;
    }

    const activeModule = modules.find((m) => m.id === state.activeStudyModuleId) || modules[0];
    persistOpenedModuleOffline(activeModule);

    const isActiveCompleted = state.completedModuleIds.includes(activeModule.id);
    const chapters = Array.isArray(activeModule.video_chapters)
      ? activeModule.video_chapters.filter((ch) => ch && String(ch.time || '').trim() && String(ch.title || '').trim())
      : [];
    const hasChapters = chapters.length > 0;
    const activeChapter = hasChapters ? chapters[state.activeVideoChapterIdx] || chapters[0] : null;
    const currentTab = state.studyModeTab === 'video' ? 'video' : 'baca';
    const safeYtId = extractSafeYouTubeId(activeModule.youtube_url || activeModule.youtube_video_id);
    const ytStartParam = activeChapter && Number(activeChapter.seconds) > 0 ? `start=${Number(activeChapter.seconds)}&` : '';
    const topicId = activeModule.topic_id || activeModule.id;
    const activeHasRealPdf = Boolean(getSafeModulePdfUrl(activeModule.pdf_url));

    return `
      <!-- Header Ringkas Daftar Bab Materi Inti -->
      <div class="card" style="margin-bottom: 20px; padding: 16px 20px; background: var(--bg-subtle); display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;">
        <div>
          <div style="font-weight: 800; font-size: 0.94rem;">Daftar Materi Inti Terstruktur (Bab 1 – Bab ${modules.length})</div>
          <div style="font-size: 0.8rem; color: var(--text-secondary);">
            Pelajari konsep inti, tabel jurnal, dan video pembahasan secara berurutan dari Bab 1 dan seterusnya.
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <span class="badge badge-emerald tabular-nums">${doneInRegistered}/${modules.length} Bab Selesai</span>
          ${isAdminUser ? `<button type="button" class="btn btn-primary btn-sm" onclick="App.openAddModuleModal()">+ Tambah Bab Baru</button>` : ''}
        </div>
      </div>

      <!-- Daftar Kartu Bab (Bab 1, Bab 2, dst. — Tanpa Tab Pembagian Kelas) -->
      <div class="modules-grid" style="margin-bottom: 28px;">
        ${modules
          .map((mod) => {
            const isDone = state.completedModuleIds.includes(mod.id);
            const isSelected = mod.id === activeModule.id;
            const modTopicId = mod.topic_id || mod.id;
            const modHasRealPdf = Boolean(getSafeModulePdfUrl(mod.pdf_url));
            return `
              <article class="module-card ${isDone ? 'completed' : ''}" style="${isSelected ? 'border: 2px solid var(--text-primary);' : ''}">
                <div>
                  <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px;">
                    <span class="badge badge-monochrome tabular-nums">BAB ${mod.chapter_order || 1}</span>
                    <span class="badge ${isDone ? 'badge-emerald' : 'badge-monochrome'}">
                      ${isDone ? `✓ Selesai (+${mod.xp_reward || 20} XP)` : 'Belum Dipelajari'}
                    </span>
                  </div>

                  <h3 style="font-size: 1.04rem; margin-bottom: 8px;">${escapeHtml(formatChapterTitle(mod))}</h3>
                  <p style="font-size: 0.84rem; color: var(--text-secondary); margin-bottom: 12px;">
                    ${escapeHtml(mod.description)}
                  </p>
                </div>

                <div style="display: flex; flex-direction: column; gap: 8px;">
                  <div class="module-actions-grid">
                    <button type="button" class="btn ${isSelected && currentTab === 'baca' ? 'btn-primary' : 'btn-outline'} btn-sm" data-action="open-module-workspace" data-mod-id="${escapeHtml(mod.id)}" data-tab="baca">
                      Baca Materi
                    </button>
                    <button type="button" class="btn ${isSelected && currentTab === 'video' ? 'btn-primary' : 'btn-outline'} btn-sm" data-action="open-module-workspace" data-mod-id="${escapeHtml(mod.id)}" data-tab="video">
                      Video Pembahasan
                    </button>
                  </div>

                  <div class="module-actions-grid">
                    ${
                      modHasRealPdf
                        ? `<button type="button" class="btn btn-subtle btn-sm" data-action="download-module-pdf" data-mod-id="${escapeHtml(mod.id)}">
                      Buka / Unduh PDF
                    </button>`
                        : ''
                    }
                    <button type="button" class="btn btn-emerald btn-sm" ${!modHasRealPdf ? 'style="grid-column: 1 / -1;"' : ''} data-action="start-topic-practice" data-topic-id="${escapeHtml(modTopicId)}" data-topic-title="${escapeHtml(formatChapterTitle(mod))}" data-topic-track="${escapeHtml(mod.track || 'kelas_x')}">
                      Latihan Bab Ini →
                    </button>
                  </div>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>

      <!-- Study Workspace -->
      <section id="study-workspace-anchor" class="card" style="border: 2px solid var(--text-primary);">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; padding-bottom: 16px; margin-bottom: 20px; border-bottom: 1px solid var(--border-color);">
          <div>
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
              <span class="badge badge-monochrome tabular-nums">BAB ${activeModule.chapter_order || 1}</span>
              <span class="badge ${isActiveCompleted ? 'badge-emerald' : 'badge-amber'}">
                ${isActiveCompleted ? '✓ Selesai Dipelajari (+20 XP Tercatat)' : 'Sedang Dipelajari'}
              </span>
            </div>
            <h2 style="font-size: 1.28rem;">${escapeHtml(formatChapterTitle(activeModule))}</h2>
          </div>

          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="btn ${currentTab === 'baca' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="App.setStudyModeTab('baca')">
              Baca Ringkasan &amp; Tabel Jurnal
            </button>
            <button type="button" class="btn ${currentTab === 'video' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="App.setStudyModeTab('video')">
              Video Pembahasan (Hemat Kuota)
            </button>
            ${
              activeHasRealPdf
                ? `<button type="button" class="btn btn-subtle btn-sm" data-action="download-module-pdf" data-mod-id="${escapeHtml(activeModule.id)}">
              Buka / Unduh PDF
            </button>`
                : ''
            }
          </div>
        </div>

        <div class="study-workspace-grid">
          <!-- Sisi Kiri: Tampilan Baca Utama Mobile-First ATAU Embed YouTube Privacy-Enhanced Lazy-Load -->
          <div>
            ${
              currentTab === 'video'
                ? `
                  ${
                    safeYtId
                      ? `
                        <div class="aspect-video">
                          <iframe
                            src="https://www.youtube-nocookie.com/embed/${safeYtId}?${ytStartParam}rel=0"
                            title="${escapeHtml(activeModule.title)}"
                            loading="lazy"
                            referrerpolicy="strict-origin-when-cross-origin"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowfullscreen
                          ></iframe>
                        </div>
                      `
                      : `
                        <div class="card" style="background: var(--bg-subtle);">
                          <p style="font-size: 0.88rem; color: var(--text-secondary);">Video YouTube Unlisted belum disematkan untuk modul ini.</p>
                        </div>
                      `
                  }
                  <div style="margin-top: 12px; padding: 14px 16px; background: var(--bg-subtle); border: 1px solid var(--border-color); border-radius: var(--radius-md);">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px;">
                      ${
                        activeChapter
                          ? `<span class="badge badge-emerald tabular-nums">Chapter Aktif: ${escapeHtml(activeChapter.time)}</span>`
                          : `<span class="badge badge-monochrome">Video Pembahasan</span>`
                      }
                      <button type="button" class="btn btn-subtle btn-sm" onclick="App.setStudyModeTab('baca')">Buka Ringkasan &amp; Tabel Jurnal →</button>
                    </div>
                    <div style="font-weight: 800; font-size: 0.96rem; margin-top: 6px;">${escapeHtml(activeChapter ? activeChapter.title : formatChapterTitle(activeModule))}</div>
                    <p style="font-size: 0.84rem; color: var(--text-secondary); margin-top: 4px;">${escapeHtml(activeChapter ? activeChapter.summary || '' : activeModule.description || '')}</p>
                  </div>
                `
                : renderInAppPdfViewer(activeModule)
            }
          </div>

          <!-- Sisi Kanan: Chapter Timestamps (hanya tampil jika ada) & Klaim Progres XP -->
          <div style="display: flex; flex-direction: column; gap: 16px;">
            ${
              hasChapters
                ? `
            <div style="background: var(--bg-subtle); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 16px;">
              <div style="font-weight: 800; font-size: 0.92rem; margin-bottom: 4px;">
                Daftar Penanda Waktu Video (Chapter Timestamps)
              </div>
              <p style="font-size: 0.78rem; color: var(--text-secondary); margin-bottom: 12px;">
                Ketuk bagian bab untuk membuka pemutar video tepat pada menit pembahasan konsep terkait:
              </p>

              <div class="chapter-list">
                ${chapters
                  .map(
                    (ch, idx) => `
                  <button type="button" class="chapter-item-btn ${idx === state.activeVideoChapterIdx && currentTab === 'video' ? 'active' : ''}" data-action="jump-video-chapter" data-chapter-idx="${idx}">
                    <span class="chapter-timestamp-pill tabular-nums">${escapeHtml(ch.time)}</span>
                    <div>
                      <div style="font-weight: 700; font-size: 0.86rem; margin-bottom: 2px;">${escapeHtml(ch.title)}</div>
                      <div style="font-size: 0.76rem; color: var(--text-secondary);">${escapeHtml(ch.summary || '')}</div>
                    </div>
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>
            `
                : ''
            }

            <!-- Box Klaim +20 XP -->
            <div style="background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 16px;">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                <span style="font-weight: 800; font-size: 0.9rem;">Pelacakan Progres &amp; Reward XP</span>
                <span class="badge badge-amber tabular-nums">+${activeModule.xp_reward || 20} XP</span>
              </div>
              <p style="font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 12px;">
                Setelah selesai mempelajari ringkasan tabel akuntansi di atas, tandai selesai untuk mengklaim progres ke server.
              </p>
              <button type="button" class="btn ${isActiveCompleted ? 'btn-subtle' : 'btn-emerald'}" style="width: 100%;" data-action="claim-module" data-mod-id="${escapeHtml(activeModule.id)}">
                ${isActiveCompleted ? '✓ Modul Sudah Ditandai Selesai (+20 XP Diklaim)' : 'Tandai Selesai Belajar & Klaim +20 XP'}
              </button>
            </div>
          </div>
        </div>

        <!-- Jembatan Langsung Materi -> Latihan Soal Topik Terkait (SKILL1 item 4) -->
        <div class="topic-quiz-bridge-cta">
          <div>
            <div style="font-weight: 800; font-size: 0.98rem;">Sudah Paham Konsep &amp; Pencatatan Jurnal Bab Ini?</div>
            <div style="font-size: 0.84rem; color: var(--text-secondary); margin-top: 2px;">
              Langsung uji pemahaman Anda dengan mengerjakan soal latihan yang difilter khusus untuk topik <strong>${escapeHtml(activeModule.title)}</strong>.
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-lg" data-action="start-topic-practice" data-topic-id="${escapeHtml(topicId)}" data-topic-title="${escapeHtml(activeModule.title)}" data-topic-track="${escapeHtml(activeModule.track || 'kelas_x')}">
            Latihan Soal Topik Ini →
          </button>
        </div>
      </section>
    `;
  }

  function renderInAppPdfViewer(mod) {
    const pdf = mod.pdf_content && typeof mod.pdf_content === 'object' ? mod.pdf_content : null;
    const hasCustomMarkdown = Boolean(mod.content_markdown && String(mod.content_markdown).trim());
    const hasRealPdf = Boolean(getSafeModulePdfUrl(mod.pdf_url));
    const hasStructuredSections = Boolean(pdf && Array.isArray(pdf.sections) && pdf.sections.length > 0);
    const hasStructuredLedger = Boolean(pdf && Array.isArray(pdf.ledger_headers) && Array.isArray(pdf.ledger_rows));
    const hasStructuredCaseStudy = Boolean(
      pdf &&
        pdf.case_study &&
        Array.isArray(pdf.case_study.table_headers) &&
        Array.isArray(pdf.case_study.table_rows)
    );
    const hasStructuredContent = hasStructuredSections || hasStructuredLedger || hasStructuredCaseStudy;

    return `
      <div class="markdown-reader-sheet">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; border-bottom: 2px solid var(--text-primary); padding-bottom: 14px; margin-bottom: 18px;">
          <div>
            <div style="font-size: 0.72rem; font-weight: 800; letter-spacing: 0.06em; color: var(--accent-emerald);">
              ${escapeHtml(pdf?.subtitle || mod.track_label || 'MODUL RINGKASAN MATERI AKUNTANSI')}
            </div>
            <h3 style="font-size: 1.15rem; margin-top: 3px;">${escapeHtml(mod.title)}</h3>
            ${pdf?.competency ? `<div style="font-size: 0.78rem; color: var(--text-secondary); margin-top: 2px;">${escapeHtml(pdf.competency)}</div>` : ''}
          </div>
          ${
            hasRealPdf
              ? `<button type="button" class="btn btn-subtle btn-sm" data-action="download-module-pdf" data-mod-id="${escapeHtml(mod.id)}">
            Buka / Unduh PDF
          </button>`
              : ''
          }
        </div>

        ${hasCustomMarkdown ? renderSafeAccountingMarkdown(mod.content_markdown) : ''}

        ${
          !hasCustomMarkdown && hasStructuredContent
            ? `
          ${(pdf.sections || [])
            .map(
              (sec) => `
            <div style="margin-bottom: 16px;">
              <h4 style="font-size: 0.95rem; margin-bottom: 6px;">${escapeHtml(sec.heading)}</h4>
              <p style="font-size: 0.88rem; color: var(--text-secondary); margin-bottom: 8px;">${escapeHtml(sec.body)}</p>
              ${
                sec.formula
                  ? `<pre style="background: var(--bg-subtle); border-left: 3px solid var(--text-primary); padding: 10px 12px; border-radius: 6px; font-family: var(--font-mono); font-size: 0.8rem; white-space: pre-wrap;">${escapeHtml(sec.formula)}</pre>`
                  : ''
              }
            </div>
          `
            )
            .join('')}

          ${
            hasStructuredLedger
              ? `
            <div style="font-weight: 800; font-size: 0.88rem; margin-top: 14px; margin-bottom: 6px;">
              ${escapeHtml(pdf.ledger_title)}
            </div>
            <div class="accounting-table-wrap overflow-x-auto" tabindex="0" role="region" aria-label="${escapeHtml(pdf.ledger_title)}">
              <table class="journal-table tabular-nums">
                <thead>
                  <tr>
                    ${pdf.ledger_headers.map((h) => `<th class="${/debit|kredit|saldo|nominal|\(rp\)/i.test(h) ? 'num-col' : ''}">${escapeHtml(h)}</th>`).join('')}
                  </tr>
                </thead>
                <tbody>
                  ${pdf.ledger_rows
                    .map(
                      (row) => `
                    <tr>
                      ${row
                        .map((cell, cIdx) => {
                          const isNumeric = isAccountingNumericCell(cell, cIdx, pdf.ledger_headers[cIdx] || '');
                          return `<td class="${isNumeric ? 'num-col tabular-nums' : ''}" style="white-space: pre-line;">${escapeHtml(cell)}</td>`;
                        })
                        .join('')}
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

          ${
            hasStructuredCaseStudy
              ? `
            <div style="font-weight: 800; font-size: 0.88rem; margin-top: 18px; margin-bottom: 6px;">
              ${escapeHtml(pdf.case_study.title)}
            </div>
            <div class="accounting-table-wrap overflow-x-auto" tabindex="0" role="region" aria-label="${escapeHtml(pdf.case_study.title)}">
              <table class="journal-table tabular-nums">
                <thead>
                  <tr>
                    ${pdf.case_study.table_headers.map((h, idx) => `<th class="${idx >= 1 && idx <= 5 ? 'num-col' : ''}">${escapeHtml(h)}</th>`).join('')}
                  </tr>
                </thead>
                <tbody>
                  ${pdf.case_study.table_rows
                    .map(
                      (r) => `
                    <tr>
                      ${r.map((c, idx) => `<td class="${idx >= 1 && idx <= 5 ? 'num-col tabular-nums' : ''}">${escapeHtml(c)}</td>`).join('')}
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
        `
            : !hasCustomMarkdown
              ? `<p style="font-size: 0.88rem; color: var(--text-secondary);">Ringkasan materi belum tersedia untuk bab ini.</p>`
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
    const safePdfUrl = getSafeModulePdfUrl(mod.pdf_url);
    if (!safePdfUrl) {
      showToast('File PDF asli tidak tersedia untuk modul ini.');
      return;
    }
    const a = document.createElement('a');
    a.href = safePdfUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('Membuka file PDF materi...');
  }

  async function claimModuleCompletion(modId) {
    if (!state.currentUser || !supabaseClient) {
      openGoogleLoginModal('Silakan login terlebih dahulu untuk menyimpan progres modul.', 'student');
      return;
    }
    if (state.completedModuleIds.includes(modId)) {
      showToast('Modul ini sudah pernah Anda klaim (+20 XP bersifat idempoten 1x per modul).');
      return;
    }

    try {
      const { data, error } = await supabaseClient.rpc('claim_module_xp', {
        p_module_slug: modId
      });
      if (error || !data) {
        showToast(error?.message ? `Klaim XP modul ditolak server: ${error.message}` : 'Gagal menyimpan klaim selesai modul ke server.');
        return;
      }
      if (!state.completedModuleIds.includes(modId)) {
        state.completedModuleIds.push(modId);
      }
      state.currentUser.total_xp = Number(data.totalXp ?? state.currentUser.total_xp);
      state.currentUser.weekly_xp = Number(data.weeklyXp ?? state.currentUser.weekly_xp);
      saveState();
      renderAll();
      fetchLeaderboardFromSupabase();
      showToast(
        data.alreadyClaimed
          ? 'Modul ini sudah tercatat selesai di server sebelumnya.'
          : 'Modul Selesai! +20 XP diverifikasi & dicatat oleh server.'
      );
    } catch (e) {
      showToast('Koneksi gagal saat menyimpan progres modul.');
    }
  }

  // ==========================================================================
  // 4. MESIN KUIS HARIAN SERVER-SIDE (ANTI-CHEAT & WIB SERVER TIME — TASK 3 P1)
  // ==========================================================================
  function getActiveQuizQuestions() {
    if (
      state.quizSession.status === 'submitted' &&
      Array.isArray(state.quizSession.reviewQuestions) &&
      state.quizSession.reviewQuestions.length > 0
    ) {
      return state.quizSession.reviewQuestions;
    }
    return Array.isArray(state.quizSession.serverQuestions) ? state.quizSession.serverQuestions : [];
  }

  async function callQuizServerEndpoint(method, { autostart = false, body = null } = {}) {
    if (!supabaseClient) return null;
    const { data: sessionData } = await supabaseClient.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) return null;

    const cfg = getAuthConfig();
    const headers = {
      Authorization: `Bearer ${token}`,
      apikey: cfg.supabaseAnonKey
    };
    if (body) headers['Content-Type'] = 'application/json';

    const relativeUrl =
      method === 'GET' ? `/api/quiz/daily?autostart=${autostart ? 'true' : 'false'}` : '/api/quiz/submit';
    const directEdgeUrl = `${cfg.supabaseUrl}/functions/v1/quiz-api${method === 'GET' ? `?autostart=${autostart ? 'true' : 'false'}` : ''}`;

    // Gunakan endpoint /api/quiz/... di produksi Vercel; fallback otomatis ke Edge Function langsung saat uji lokal
    const urls =
      location.hostname && location.hostname.endsWith('.vercel.app')
        ? [relativeUrl, directEdgeUrl]
        : [directEdgeUrl];

    let lastErrorPayload = null;
    for (const url of urls) {
      try {
        const res = await fetch(url, {
          method,
          headers,
          body: body ? JSON.stringify(body) : undefined
        });
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const parsed = await res.json();
          if (res.ok) return parsed;
          lastErrorPayload = { __error: true, status: res.status, ...parsed };
          // Jangan fallback jika server sudah memberi penolakan bisnis eksplisit (400/401/403/409)
          if (res.status >= 400 && res.status < 500 && res.status !== 404) {
            return lastErrorPayload;
          }
        }
      } catch (e) {}
    }
    return lastErrorPayload;
  }

  async function fetchDailyQuizStateFromServer(autostart = false) {
    if (!supabaseClient || !state.currentUser) return null;
    state.quizSession.isLoading = true;
    renderAll();

    const payload = await callQuizServerEndpoint('GET', { autostart });
    state.quizSession.isLoading = false;

    if (!payload || payload.__error) {
      renderAll();
      return payload;
    }

    if (payload.serverEpochMs) {
      serverClockOffsetMs = Number(payload.serverEpochMs) - Date.now();
    }

    if (payload.package) {
      window.CLUB_AKL_DATA.dailyQuizPackage = {
        ...window.CLUB_AKL_DATA.dailyQuizPackage,
        ...payload.package,
        questions: []
      };
    }

    const sameAttempt = Boolean(payload.attemptId && state.quizSession.attemptId === payload.attemptId);
    const mergedAnswers =
      payload.status === 'in_progress' && sameAttempt
        ? { ...(payload.savedAnswers || {}), ...(state.quizSession.answers || {}) }
        : payload.savedAnswers || {};

    state.quizSession = {
      ...state.quizSession,
      isLoading: false,
      attemptId: payload.attemptId || null,
      wibDate: payload.wibDate,
      status: payload.status || 'idle',
      startedAt: payload.startedAtMs || null,
      expiresAt: payload.expiresAtMs || null,
      currentQuestionIdx: sameAttempt
        ? Math.min(state.quizSession.currentQuestionIdx || 0, Math.max(0, (payload.questions?.length || 1) - 1))
        : 0,
      answers: mergedAnswers,
      serverQuestions: Array.isArray(payload.questions) ? payload.questions : [],
      reviewQuestions: Array.isArray(payload.reviewQuestions) ? payload.reviewQuestions : null,
      result: payload.result || null
    };

    saveState();
    resumeQuizTimerIfActive();
    renderAll();
    return payload;
  }

  async function startDailyQuiz(isPreview = false) {
    if (!state.currentUser) {
      openGoogleLoginModal('Silakan login dengan akun Google sebelum memulai Kuis Harian.', 'student');
      return;
    }
    state.quizSession.isPreviewMode = Boolean(isPreview);
    const payload = await fetchDailyQuizStateFromServer(true);
    if (!payload || payload.__error || !payload.questions || !payload.questions.length) {
      showToast(payload?.message || 'Gagal memuat soal kuis harian dari server.');
      return;
    }
    const activeDurSec = Number(payload.package?.duration_seconds || window.CLUB_AKL_DATA.dailyQuizPackage?.duration_seconds || 900);
    showToast(
      payload.status === 'submitted'
        ? 'Anda sudah menyelesaikan Kuis Harian hari ini (1x per hari WIB). Menampilkan pembahasan.'
        : `Kuis Harian dimulai! Timer ${formatQuizDurationLabel(activeDurSec)} dikunci berdasarkan waktu server Asia/Jakarta (WIB).`
    );
  }

  function resumeQuizTimerIfActive() {
    if (quizTimerInterval) clearInterval(quizTimerInterval);
    if (state.quizSession.status !== 'in_progress' || !state.quizSession.expiresAt) return;

    const tick = () => {
      if (state.quizSession.status !== 'in_progress') {
        clearInterval(quizTimerInterval);
        return;
      }
      const remSec = Math.max(0, Math.floor((state.quizSession.expiresAt - getSyncedNowMs()) / 1000));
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
    if (state.quizSession.expiresAt && getSyncedNowMs() > state.quizSession.expiresAt) {
      showToast('Waktu pengerjaan telah berakhir. Jawaban tidak lagi disimpan ke draf; mengirim hasil tersimpan...');
      submitDailyQuiz(true);
      return;
    }
    state.quizSession.answers[questionId] = optionKey;
    const wib = getWibDateObj();
    state.quizSession.lastSavedAt = `${String(wib.getHours()).padStart(2, '0')}:${String(wib.getMinutes()).padStart(2, '0')}:${String(wib.getSeconds()).padStart(2, '0')} WIB`;
    saveState();
    renderAll();

    if (
      supabaseClient &&
      state.quizSession.attemptId &&
      !state.quizSession.offlineSimulated &&
      navigator.onLine !== false
    ) {
      callQuizServerEndpoint('POST', {
        body: {
          action: 'draft',
          attemptId: state.quizSession.attemptId,
          answers: state.quizSession.answers
        }
      })
        .then((res) => {
          if (res && res.__error && (res.error === 'QUIZ_EXPIRED' || res.status === 409)) {
            showToast('Batas waktu penyimpanan draf berakhir di server. Mengumpulkan jawaban tersimpan...');
            submitDailyQuiz(true);
          }
        })
        .catch(() => {});
    }
  }

  function jumpToQuizQuestion(idx) {
    const questions = getActiveQuizQuestions();
    if (idx < 0 || idx >= questions.length) return;
    state.quizSession.currentQuestionIdx = idx;
    saveState();
    renderAll();
    scrollQuizCardIntoViewOnMobile();
  }

  function scrollQuizCardIntoViewOnMobile() {
    if (window.innerWidth >= 1024) return;
    const card = document.querySelector('.quiz-question-card');
    if (!card) return;
    const header = document.querySelector('.top-header');
    const timer = document.getElementById('quiz-timer-banner-box');
    const offset = (header ? header.offsetHeight : 0) + (timer ? timer.offsetHeight + 8 : 0) + 10;
    const rect = card.getBoundingClientRect();
    if (rect.top < offset || rect.top > window.innerHeight * 0.6) {
      window.scrollTo({ top: Math.max(0, rect.top + window.scrollY - offset), behavior: 'smooth' });
    }
  }

  function toggleOfflineSimulation() {
    state.quizSession.offlineSimulated = !state.quizSession.offlineSimulated;
    saveState();
    renderAll();
    if (
      !state.quizSession.offlineSimulated &&
      state.quizSession.status === 'in_progress' &&
      state.quizSession.attemptId &&
      (!state.quizSession.expiresAt || getSyncedNowMs() <= state.quizSession.expiresAt)
    ) {
      callQuizServerEndpoint('POST', {
        body: {
          action: 'draft',
          attemptId: state.quizSession.attemptId,
          answers: state.quizSession.answers
        }
      }).catch(() => {});
    }
    showToast(
      state.quizSession.offlineSimulated
        ? 'Simulasi Koneksi Terputus: Jawaban tetap tersimpan aman di perangkat lokal.'
        : 'Koneksi Pulih: Jawaban lokal disinkronkan secara otomatis ke server.'
    );
  }

  async function submitDailyQuiz(isAutoSubmit = false) {
    if (state.quizSession.status !== 'in_progress' || state.quizSession.isSubmitting) return;
    if (!state.quizSession.attemptId) {
      showToast('Sesi kuis belum memiliki ID percobaan server. Muat ulang status kuis terlebih dahulu.');
      return;
    }
    if (quizTimerInterval) clearInterval(quizTimerInterval);

    state.quizSession.isSubmitting = true;
    renderAll();

    const payload = await callQuizServerEndpoint('POST', {
      body: {
        action: 'submit',
        attemptId: state.quizSession.attemptId,
        answers: state.quizSession.answers
      }
    });
    state.quizSession.isSubmitting = false;

    if (!payload || payload.__error || !payload.result) {
      resumeQuizTimerIfActive();
      renderAll();
      showToast(payload?.message || 'Gagal mengirim jawaban ke server. Periksa koneksi internet Anda lalu coba lagi.');
      return;
    }

    if (payload.serverEpochMs) {
      serverClockOffsetMs = Number(payload.serverEpochMs) - Date.now();
    }

    state.quizSession.status = 'submitted';
    state.quizSession.attemptId = payload.attemptId || state.quizSession.attemptId;
    state.quizSession.wibDate = payload.wibDate || state.quizSession.wibDate;
    state.quizSession.currentQuestionIdx = 0;
    state.quizSession.answers = payload.savedAnswers || state.quizSession.answers;
    state.quizSession.result = {
      score: Number(payload.result.score || 0),
      correctCount: Number(payload.result.correctCount ?? payload.result.xpBreakdown?.correctCount ?? 0),
      answeredCount: Number(payload.answeredCount ?? payload.result.answeredCount ?? payload.result.xpBreakdown?.answeredCount ?? 0),
      streakEligible: Boolean(payload.streakEligible ?? payload.result.streakEligible ?? payload.result.xpBreakdown?.streakEligible ?? false),
      totalQuestions: Number(payload.result.totalQuestions ?? payload.result.xpBreakdown?.totalQuestions ?? 10),
      durationUsedSec: Number(payload.result.durationUsedSec || 0),
      xpBreakdown: {
        baseXp: Number(payload.result.xpBreakdown?.baseXp || 0),
        correctXp: Number(payload.result.xpBreakdown?.correctXp || 0),
        perfectBonusXp: Number(payload.result.xpBreakdown?.perfectBonusXp || 0),
        speedBonusXp: Number(payload.result.xpBreakdown?.speedBonusXp || 0)
      },
      totalXpEarned: Number(payload.result.totalXpEarned || 0)
    };
    state.quizSession.reviewQuestions = Array.isArray(payload.reviewQuestions) ? payload.reviewQuestions : [];

    if (state.currentUser && payload.userStats) {
      state.currentUser.total_xp = Number(payload.userStats.total_xp ?? state.currentUser.total_xp);
      state.currentUser.weekly_xp = Number(payload.userStats.weekly_xp ?? state.currentUser.weekly_xp);
      state.currentUser.current_streak = Number(payload.userStats.current_streak ?? state.currentUser.current_streak);
      state.currentUser.longest_streak = Number(payload.userStats.longest_streak ?? state.currentUser.longest_streak);
      state.currentUser.streak_freezes = Number(payload.userStats.streak_freezes ?? state.currentUser.streak_freezes);
      state.currentUser.last_quiz_date = payload.userStats.last_quiz_date ?? state.currentUser.last_quiz_date;
      if (payload.userStats.avg_duration_sec !== undefined) {
        state.currentUser.avg_duration_sec = Number(payload.userStats.avg_duration_sec || 0);
      }
    }

    saveState();
    fetchLeaderboardFromSupabase(true);
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });

    const streakNote = state.quizSession.result.streakEligible
      ? 'Streak +1 dihitung!'
      : 'Streak tidak dihitung karena jawaban belum lengkap.';

    if (payload.alreadySubmitted) {
      showToast('Kuis Harian hari ini sudah tercatat di server (idempoten 1x klaim XP per hari WIB).');
    } else if (payload.usedSavedDraft) {
      showToast(
        `Masa tenggang 15 detik terlewati: server menilai draf tersimpan (${state.quizSession.result.answeredCount}/${state.quizSession.result.totalQuestions} terjawab). Skor: ${state.quizSession.result.score}/100 (+${state.quizSession.result.totalXpEarned} XP). ${streakNote}`
      );
    } else {
      showToast(
        isAutoSubmit
          ? `Waktu habis (Auto-Submit Server)! Terjawab ${state.quizSession.result.answeredCount}/${state.quizSession.result.totalQuestions}, Skor: ${state.quizSession.result.score}/100 (+${state.quizSession.result.totalXpEarned} XP). ${streakNote}`
          : `Jawaban dinilai di server! Terjawab ${state.quizSession.result.answeredCount}/${state.quizSession.result.totalQuestions}, Skor: ${state.quizSession.result.score}/100 (+${state.quizSession.result.totalXpEarned} XP). ${streakNote}`
      );
    }
  }

  async function startTopicPracticeQuiz(topicId, topicTitle = '', track = '') {
    if (!state.currentUser || !supabaseClient) {
      openGoogleLoginModal('Silakan login menggunakan akun Google untuk berlatih soal topik ini.', 'student');
      return;
    }

    state.quizMode = 'topic';
    state.topicPractice = {
      topicId,
      topicTitle: topicTitle || 'Latihan Topik Materi',
      track: track || state.selectedTrack,
      isLoading: true,
      status: 'in_progress',
      questions: [],
      answers: {},
      result: null
    };
    state.currentView = 'kuis';
    updateBrowserUrlForView('kuis', false);
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });

    try {
      const { data, error } = await supabaseClient.rpc('get_topic_practice_questions', {
        p_topic_id: topicId,
        p_track: track || state.selectedTrack
      });

      state.topicPractice.isLoading = false;
      if (error || !Array.isArray(data) || data.length === 0) {
        state.topicPractice.questions = [];
        renderAll();
        showToast('Belum ada soal latihan pada topik ini.');
        return;
      }

      state.topicPractice.questions = data;
      renderAll();
    } catch (e) {
      state.topicPractice.isLoading = false;
      renderAll();
    }
  }

  function selectTopicPracticeOption(questionId, optKey) {
    if (state.topicPractice.status !== 'in_progress') return;
    state.topicPractice.answers[questionId] = optKey;
    renderAll();
  }

  async function submitTopicPracticeQuiz() {
    if (!supabaseClient || !state.topicPractice.questions.length) return;
    const ids = state.topicPractice.questions.map((q) => String(q.id));
    state.topicPractice.isLoading = true;
    renderAll();

    try {
      const { data, error } = await supabaseClient.rpc('submit_topic_practice', {
        p_question_ids: ids,
        p_answers: state.topicPractice.answers
      });
      state.topicPractice.isLoading = false;
      if (error || !data) {
        renderAll();
        showToast('Gagal memeriksa jawaban latihan topik di server.');
        return;
      }

      state.topicPractice.status = 'submitted';
      state.topicPractice.result = data;
      if (Array.isArray(data.reviewQuestions) && data.reviewQuestions.length) {
        state.topicPractice.questions = data.reviewQuestions;
      }
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast(`Latihan Topik Selesai: Skor ${data.score}/100 (${data.correctCount}/${data.totalQuestions} benar).`);
    } catch (e) {
      state.topicPractice.isLoading = false;
      renderAll();
    }
  }

  function exitTopicPracticeMode() {
    state.quizMode = 'daily';
    saveState();
    renderAll();
  }

  function renderTopicPracticeQuizView() {
    const tp = state.topicPractice;
    if (tp.isLoading) {
      return `
        <div class="card" style="padding: 24px;">
          <div class="skeleton-line" style="width: 45%; height: 22px; margin-bottom: 12px;"></div>
          <div class="skeleton-line" style="width: 80%; height: 28px; margin-bottom: 16px;"></div>
          <div class="skeleton-line" style="width: 100%; height: 56px; margin-bottom: 10px;"></div>
          <div class="skeleton-line" style="width: 100%; height: 56px;"></div>
        </div>
      `;
    }

    const isSubmitted = tp.status === 'submitted' && tp.result;

    return `
      <div class="card" style="margin-bottom: 20px; border: 2px solid var(--text-primary);">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
          <div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 6px;">
              <span class="badge badge-emerald">LATIHAN MANDIRI TERFILTER PER TOPIK</span>
              <span class="badge badge-monochrome tabular-nums">ID Topik: ${escapeHtml(tp.topicId || '-')}</span>
            </div>
            <h1 style="font-size: 1.35rem;">${escapeHtml(tp.topicTitle)}</h1>
            <p style="font-size: 0.84rem; color: var(--text-secondary); margin-top: 2px;">
              Jembatan latihan konsep ke praktik penjurnalan. Soal diambil dari server tanpa membocorkan kunci jawaban sebelum dikumpulkan.
            </p>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="btn btn-outline btn-sm" onclick="App.navigate('materi')">← Kembali ke Materi</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="App.exitTopicPracticeMode()">Buka Kuis Harian 00:00 WIB →</button>
          </div>
        </div>

        ${
          isSubmitted
            ? `
          <div style="margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border-color); display: flex; align-items: center; gap: 16px; flex-wrap: wrap;">
            <span class="badge badge-emerald tabular-nums" style="font-size: 0.86rem; padding: 6px 12px;">
              Skor Latihan Topik: ${tp.result.score}/100 (${tp.result.correctCount}/${tp.result.totalQuestions} Benar)
            </span>
            <span style="font-size: 0.82rem; color: var(--text-secondary);">Pelajari pembahasan langkah demi langkah di bawah ini, lalu lanjutkan ke Kuis Harian resmi!</span>
          </div>
        `
            : ''
        }
      </div>

      ${
        tp.questions.length === 0
          ? `
        <div class="card" style="padding: 28px; text-align: center;">
          <span class="badge badge-monochrome" style="margin-bottom: 8px;">BANK SOAL LATIHAN BAB TERPISAH</span>
          <h2 style="font-size: 1.12rem; margin-bottom: 6px;">Belum Ada Soal Latihan untuk Topik Ini</h2>
          <p style="font-size: 0.86rem; color: var(--text-secondary); max-width: 540px; margin: 0 auto 16px;">
            Soal latihan bab diambil dari bank soal khusus latihan (<code>practice_questions</code>) yang terpisah dari soal Kuis Harian agar integritas kompetisi tetap terjaga.
          </p>
          <button type="button" class="btn btn-outline btn-sm" onclick="App.navigate('materi')">← Kembali ke Materi Bab</button>
        </div>
      `
          : ''
      }

      ${tp.questions
        .map((q, idx) => {
          const sel = tp.answers[q.id];
          const isOk = isSubmitted && sel === q.correct_option;
          return `
            <div class="card" style="margin-bottom: 16px;">
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px;">
                <span class="badge badge-monochrome tabular-nums">LATIHAN NO. ${idx + 1}</span>
                <span class="badge badge-monochrome">${escapeHtml(q.topic_tag)}</span>
              </div>

              <div style="font-size: 0.98rem; font-weight: 500; line-height: 1.65; margin-bottom: 12px;">
                ${escapeHtml(q.question_text)}
              </div>

              ${
                q.table_data
                  ? `
                <div class="accounting-table-wrap overflow-x-auto" tabindex="0" role="region" aria-label="${escapeHtml(q.table_data.title || 'Tabel Soal')}">
                  <table class="journal-table tabular-nums">
                    <thead>
                      <tr>${q.table_data.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr>
                    </thead>
                    <tbody>
                      ${q.table_data.rows
                        .map(
                          (r) =>
                            `<tr>${r
                              .map((c, cIdx) => `<td class="${isAccountingNumericCell(c, cIdx, q.table_data.headers[cIdx] || '') ? 'num-col tabular-nums' : ''}">${escapeHtml(c)}</td>`)
                              .join('')}</tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
                  : ''
              }

              <div class="mcq-options-list">
                ${['A', 'B', 'C', 'D', 'E']
                  .map((optKey) => {
                    const optText = q.options?.[optKey];
                    if (!optText) return '';
                    const isSelected = sel === optKey;
                    const isKey = isSubmitted && optKey === q.correct_option;
                    const isWrongChoice = isSubmitted && isSelected && !isOk;
                    return `
                      <button
                        type="button"
                        class="mcq-option-btn ${!isSubmitted && isSelected ? 'selected' : ''} ${isKey ? 'review-correct' : ''} ${isWrongChoice ? 'review-wrong' : ''}"
                        ${isSubmitted ? 'disabled style="cursor:default;"' : `data-action="select-topic-option" data-question-id="${escapeHtml(q.id)}" data-option-key="${escapeHtml(optKey)}"`}
                      >
                        <span class="mcq-option-key">${optKey}</span>
                        <span class="tabular-nums" style="font-size: 0.92rem;">${escapeHtml(optText)}</span>
                      </button>
                    `;
                  })
                  .join('')}
              </div>

              ${
                isSubmitted && q.explanation_text
                  ? `
                <div class="zenius-explanation-card">
                  <div style="font-weight: 800; font-size: 0.9rem; color: var(--accent-emerald); margin-bottom: 6px;">Pembahasan Konsep &amp; Jurnal:</div>
                  <div style="font-size: 0.88rem; white-space: pre-line; line-height: 1.65;">${escapeHtml(q.explanation_text)}</div>
                </div>
              `
                  : ''
              }
            </div>
          `;
        })
        .join('')}

      ${
        !isSubmitted && tp.questions.length > 0
          ? `
        <div style="display: flex; justify-content: flex-end; margin-top: 8px;">
          <button type="button" class="btn btn-emerald btn-lg" onclick="App.submitTopicPracticeQuiz()">
            Periksa Jawaban &amp; Buka Pembahasan Jurnal →
          </button>
        </div>
      `
          : ''
      }
    `;
  }

  function renderDailyQuizView() {
    if (state.quizMode === 'topic') {
      return renderTopicPracticeQuizView();
    }
    const pkg = window.CLUB_AKL_DATA.dailyQuizPackage;
    const questions = getActiveQuizQuestions();

    if (state.quizSession.isLoading) {
      return `
        <div class="card" style="max-width: 840px; margin: 0 auto; padding: 28px;">
          <div class="skeleton-line" style="width: 38%; height: 22px; margin-bottom: 14px;"></div>
          <div class="skeleton-line" style="width: 75%; height: 30px; margin-bottom: 12px;"></div>
          <div class="skeleton-line" style="width: 100%; height: 18px; margin-bottom: 8px;"></div>
          <div class="skeleton-line" style="width: 88%; height: 18px; margin-bottom: 24px;"></div>
          <div class="skeleton-line" style="width: 220px; height: 48px;"></div>
        </div>
      `;
    }

    // 1. Layar Pre-Start Kuis Harian
    if (state.quizSession.status === 'idle') {
      const isMentor = state.currentUser && state.currentUser.role === 'admin';
      const qCountLabel = Number(pkg.question_count ?? (questions.length > 0 ? questions.length : 0));
      const durSec = Number(pkg.duration_seconds || 900);
      const durMin = Math.max(1, Math.round(durSec / 60));
      return `
        <div class="card" style="max-width: 840px; margin: 0 auto; border: 2px solid var(--text-primary); padding: 30px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px;">
            <span class="badge badge-emerald">KUIS HARIAN AKUNTANSI</span>
            <span class="badge badge-monochrome tabular-nums">ID Paket: ${escapeHtml(pkg.package_code)}</span>
          </div>

          <h1 style="font-size: 1.6rem; margin-bottom: 10px;">${escapeHtml(pkg.title)}</h1>
          <p style="font-size: 0.94rem; color: var(--text-secondary); margin-bottom: 22px;">
            Seluruh siswa Akuntansi SMK PL Tarcisius mengerjakan paket soal yang sama hari ini untuk menjamin keadilan kompetisi <strong>Leaderboard</strong>. Daftar soal baru dikirim server setelah sesi dimulai, sedangkan kunci jawaban &amp; pembahasan jurnal hanya dibuka setelah pengumpulan resmi.
          </p>

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 12px; margin-bottom: 22px;">
            <div style="background: var(--bg-subtle); padding: 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.75rem; color: var(--text-secondary);">Jumlah &amp; Format Soal</div>
              <div class="tabular-nums" style="font-size: 1.15rem; font-weight: 800; margin-top: 2px;">${qCountLabel} Pilihan Ganda (A–E)</div>
            </div>
            <div style="background: var(--bg-subtle); padding: 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.75rem; color: var(--text-secondary);">Strict Server Timer</div>
              <div class="tabular-nums" style="font-size: 1.15rem; font-weight: 800; margin-top: 2px;">${formatQuizDurationLabel(durSec)} (${durSec} Detik)</div>
            </div>
            <div style="background: var(--bg-subtle); padding: 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.75rem; color: var(--text-secondary);">Batas Percobaan</div>
              <div class="tabular-nums" style="font-size: 1.15rem; font-weight: 800; margin-top: 2px;">1x Attempt Resmi / Hari</div>
            </div>
            <div style="background: var(--bg-subtle); padding: 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.75rem; color: var(--text-secondary);">Potensi Reward Maksimal</div>
              <div class="tabular-nums" style="font-size: 1.15rem; font-weight: 800; color: var(--accent-amber); margin-top: 2px;">+325 XP &amp; +1 Streak (Jika Lengkap)</div>
            </div>
          </div>

          <div style="background: var(--bg-subtle); border-left: 4px solid var(--accent-emerald); padding: 14px 16px; border-radius: 8px; font-size: 0.84rem; margin-bottom: 24px;">
            <strong>Aturan XP, Streak &amp; Mitigasi Keamanan:</strong>
            <ul style="margin-top: 6px; padding-left: 18px; color: var(--text-secondary);">
              <li>Timer dihitung dari timestamp server <code>expires_at</code> — me-refresh browser tidak akan me-reset waktu.</li>
              <li><strong>XP</strong> diberikan bila minimal 1 soal paket memiliki jawaban valid (A–E); tanpa jawaban valid XP = 0.</li>
              <li><strong>Daily Streak (+1)</strong> hanya dihitung bila <strong>SEMUA soal paket</strong> terjawab valid (A–E), tidak harus benar semua.</li>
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
                  ? `<button type="button" class="btn btn-amber btn-lg" onclick="App.startDailyQuiz(true)">Mulai Mode Preview (Admin)</button>`
                  : `<button type="button" class="btn btn-primary btn-lg" onclick="App.startDailyQuiz(false)">Mulai Kuis Harian Sekarang (${formatQuizTimerClock(durSec)})</button>`
              }
            </div>
          </div>
        </div>
      `;
    }

    // 2. Layar Pengerjaan Kuis Aktif (FR-QUIZ-01, 03, 04)
    if (state.quizSession.status === 'in_progress') {
      if (!questions.length) {
        fetchDailyQuizStateFromServer(false);
        return `<div class="card" style="padding: 28px;"><div class="skeleton-line" style="width: 60%; height: 24px;"></div></div>`;
      }
      const qIdx = Math.min(state.quizSession.currentQuestionIdx || 0, questions.length - 1);
      const q = questions[qIdx];
      const selectedOpt = state.quizSession.answers[q.id];
      const answeredCount = countValidPackageAnswers(questions, state.quizSession.answers);
      const remSec = Math.max(0, Math.floor(((state.quizSession.expiresAt || getSyncedNowMs()) - getSyncedNowMs()) / 1000));
      const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
      const ss = String(remSec % 60).padStart(2, '0');

      return `
        <!-- Sticky Server Countdown Timer Banner (FR-QUIZ-03) -->
        <div id="quiz-timer-banner-box" class="quiz-timer-banner ${remSec <= 60 ? 'critical' : ''}">
          <div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span class="badge ${state.quizSession.offlineSimulated ? 'badge-danger' : 'badge-emerald'}">
                ${state.quizSession.offlineSimulated ? 'OFFLINE AUTO-SAVE LOCALSTORAGE' : 'AUTO-SAVE SERVER & LOKAL AKTIF'}
              </span>
              <span style="font-size: 0.78rem; color: var(--text-secondary);" class="tabular-nums quiz-saved-at">
                Tersimpan terakhir: ${state.quizSession.lastSavedAt || 'Baru saja'}
              </span>
            </div>
            <div style="font-weight: 800; font-size: 0.95rem; margin-top: 3px;">
              Soal ${qIdx + 1} dari ${questions.length} • Terjawab: <span class="tabular-nums">${answeredCount}/${questions.length}</span>
            </div>
          </div>

          <div class="quiz-timer-right" style="display: flex; align-items: center; gap: 12px;">
            <div class="quiz-timer-label" style="text-align: right;">
              <div style="font-size: 0.7rem; text-transform: uppercase; font-weight: 700; color: var(--text-secondary);">Sisa Waktu Server</div>
              <div style="font-size: 0.72rem; color: var(--text-secondary);">Auto-Submit pada 00:00</div>
            </div>
            <div id="quiz-live-timer-digits" class="timer-clock-box tabular-nums">${mm}:${ss}</div>
          </div>
        </div>

        <div class="quiz-arena-layout">
          <!-- Kolom Kiri: Kontainer Soal & Pilihan A-E -->
          <div class="card quiz-question-card">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; padding-bottom: 12px; border-bottom: 1px solid var(--border-color);">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span class="badge badge-monochrome tabular-nums">SOAL NO. ${q.number}</span>
                <span class="badge badge-emerald">${escapeHtml(q.topic_tag)}</span>
              </div>
              <span style="font-size: 0.76rem; color: var(--text-secondary);">Kunci &amp; Pembahasan dikunci di server</span>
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
                      ${escapeHtml(q.table_data.title)}
                    </div>
                    <div class="accounting-table-wrap overflow-x-auto" tabindex="0" role="region" aria-label="Tabel Jurnal Akuntansi">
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
                    <button type="button" class="mcq-option-btn ${isSel ? 'selected' : ''}" data-action="select-quiz-option" data-question-id="${escapeHtml(q.id)}" data-option-key="${escapeHtml(optKey)}">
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
            <div class="quiz-step-nav" style="display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--border-color);">
              <button type="button" class="btn btn-outline" ${qIdx === 0 ? 'disabled style="opacity:0.4;cursor:not-allowed;"' : ''} data-action="jump-quiz-question" data-question-idx="${qIdx - 1}">
                ← Soal Sebelumnya
              </button>

              ${
                qIdx < questions.length - 1
                  ? `<button type="button" class="btn btn-primary" data-action="jump-quiz-question" data-question-idx="${qIdx + 1}">Soal Selanjutnya →</button>`
                  : `<button type="button" class="btn btn-emerald" onclick="App.confirmSubmitQuizModal()">Kumpulkan Jawaban (${answeredCount}/${questions.length})</button>`
              }
            </div>
          </div>

          <!-- Kolom Kanan: Peta Nomor Soal & Kontrol Resiliensi -->
          <div class="card quiz-side-panel" style="position: sticky; top: calc(var(--topbar-height) + 92px);">
            <div style="font-weight: 800; font-size: 0.92rem; margin-bottom: 10px;">Navigasi Nomor Soal</div>
            <div class="question-nav-grid" style="margin-bottom: 16px;">
              ${questions
                .map((item, idx) => {
                  const hasAns = Boolean(state.quizSession.answers[item.id]);
                  const isCurr = idx === qIdx;
                  return `
                    <button type="button" class="q-num-btn ${isCurr ? 'current' : ''} ${hasAns ? 'answered' : ''}" data-action="jump-quiz-question" data-question-idx="${idx}">
                      ${escapeHtml(item.number)}
                    </button>
                  `;
                })
                .join('')}
            </div>

            <button type="button" class="btn btn-emerald" style="width: 100%; margin-bottom: 12px;" onclick="App.confirmSubmitQuizModal()">
              Kumpulkan Jawaban (${answeredCount}/${questions.length})
            </button>

            <div class="quiz-panel-extra" style="border-top: 1px solid var(--border-color); padding-top: 12px; margin-top: 4px;">
              <div style="font-size: 0.75rem; font-weight: 700; color: var(--text-secondary); margin-bottom: 6px;">
                Uji Resiliensi Sinyal:
              </div>
              <button type="button" class="btn btn-subtle btn-sm" style="width: 100%;" onclick="App.toggleOfflineSimulation()">
                ${state.quizSession.offlineSimulated ? 'Pulihkan Sinyal Seluler' : 'Simulasikan Sinyal HP Putus'}
              </button>
            </div>
          </div>
        </div>
      `;
    }

    // 3. Layar Hasil Skor, Breakdown XP & Pembahasan Jurnal Langkah demi Langkah (FR-QUIZ-05)
    if (!questions.length || !state.quizSession.result) {
      fetchDailyQuizStateFromServer(false);
      return `<div class="card" style="padding: 28px;"><div class="skeleton-line" style="width: 60%; height: 24px;"></div></div>`;
    }
    const res = state.quizSession.result;
    const answeredTotal = Number(res.answeredCount ?? countValidPackageAnswers(questions, state.quizSession.answers));
    const isStreakEligible = Boolean(res.streakEligible ?? (answeredTotal >= res.totalQuestions && res.totalQuestions > 0));
    const qIdx = Math.min(state.quizSession.currentQuestionIdx || 0, questions.length - 1);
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
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px;">
              <span class="badge badge-emerald">✓ ATTEMPT RESMI HARI INI TERKUNCI (1x / HARI)</span>
              <span class="badge badge-monochrome tabular-nums">Terjawab: ${answeredTotal}/${res.totalQuestions} Soal</span>
              <span class="badge ${isStreakEligible ? 'badge-emerald' : 'badge-amber'}">
                ${isStreakEligible ? '✓ Streak Dihitung (+1)' : '⚠ Streak Tidak Dihitung (Belum Lengkap)'}
              </span>
              <span class="badge badge-monochrome tabular-nums">Waktu Selesai: ${minsUsed}m ${secsUsed}d</span>
            </div>
            <h1 style="font-size: 1.55rem;">Hasil &amp; Pembahasan Kuis Harian Club AKL</h1>
            <p style="font-size: 0.88rem; color: var(--text-secondary);">
              Pelajari alur pembahasan langkah demi langkah dan pencatatan Jurnal Debit/Kredit di bawah ini.
            </p>
          </div>

          <div class="result-score-row" style="display: flex; align-items: center; gap: 14px; flex-wrap: wrap;">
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
        <div class="xp-breakdown-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-top: 16px;">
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
        <!-- Kiri: Detail Soal, Kunci Jawaban & Pembahasan Jurnal -->
        <div class="card quiz-question-card">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; padding-bottom: 12px; border-bottom: 1px solid var(--border-color);">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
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
              <span>Bedah Konsep &amp; Alur Penyelesaian Langkah demi Langkah</span>
            </div>
            <div style="font-size: 0.9rem; white-space: pre-line; line-height: 1.68; margin-bottom: 16px;">
              ${escapeHtml(q.explanation_text)}
            </div>

            ${
              q.journal_illustration && q.journal_illustration.length > 0
                ? `
                  <div style="font-weight: 800; font-size: 0.84rem; margin-bottom: 6px;">
                    Ilustrasi Pencatatan Jurnal / Kertas Kerja Akuntansi (Debit &amp; Kredit):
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

          <div class="quiz-step-nav" style="display: flex; justify-content: space-between; align-items: center; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border-color);">
            <button type="button" class="btn btn-outline" ${qIdx === 0 ? 'disabled style="opacity:0.4;"' : ''} data-action="jump-quiz-question" data-question-idx="${qIdx - 1}">
              ← Pembahasan No. ${qIdx}
            </button>
            <button type="button" class="btn btn-primary" ${qIdx === questions.length - 1 ? 'disabled style="opacity:0.4;"' : ''} data-action="jump-quiz-question" data-question-idx="${qIdx + 1}">
              Pembahasan No. ${qIdx + 2} →
            </button>
          </div>
        </div>

        <!-- Kanan: Indikator Status Jawaban Per Nomor & Tombol Simulasi Ulang (Demo/Mentor) -->
        <div class="card quiz-side-panel" style="position: sticky; top: calc(var(--topbar-height) + 20px);">
          <div style="font-weight: 800; font-size: 0.92rem; margin-bottom: 6px;">Indikator Jawaban Per Nomor</div>
          <p style="font-size: 0.78rem; color: var(--text-secondary); margin-bottom: 12px;">
            Hijau = Benar (${res.correctCount}) • Merah = Salah (${res.totalQuestions - res.correctCount})
          </p>

          <div class="question-nav-grid" style="margin-bottom: 18px;">
            ${questions
              .map((item, idx) => {
                const ok = state.quizSession.answers[item.id] === item.correct_option;
                return `
                  <button type="button" class="q-num-btn ${idx === qIdx ? 'current' : ''} ${ok ? 'correct-num' : 'wrong-num'}" data-action="jump-quiz-question" data-question-idx="${idx}">
                    ${escapeHtml(item.number)}
                  </button>
                `;
              })
              .join('')}
          </div>

          <button type="button" class="btn btn-emerald" style="width: 100%; margin-bottom: 10px;" onclick="App.navigate('peringkat')">
            Lihat Posisi di Leaderboard →
          </button>

          <div class="quiz-panel-extra" style="border-top: 1px solid var(--border-color); padding-top: 12px; margin-top: 6px;">
            <div style="font-size: 0.74rem; color: var(--text-secondary);">
              Percobaan kuis harian dikunci <strong>1x per hari kalender WIB (Asia/Jakarta)</strong> di database server. Paket soal berikutnya terbuka otomatis pukul <strong>00:00 WIB</strong>.
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function resetDailyQuizDemo() {}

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
        weekly_xp: Number(state.currentUser.weekly_xp || 0),
        total_xp: Number(state.currentUser.total_xp || 0),
        current_streak: getEffectiveActiveStreak(state.currentUser),
        streak_freezes: state.currentUser.streak_freezes || 0,
        avg_duration_sec: Number(state.currentUser.avg_duration_sec || 0)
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
    // Aturan Tie-Breaker PRD BAB 3.4: Jika XP sama, peringkat lebih tinggi diberikan kepada rata-rata waktu kuis lebih cepat (avg_duration_sec lebih kecil > 0).
    filtered.sort((a, b) => {
      const xpA = period === 'weekly' ? a.weekly_xp : a.total_xp;
      const xpB = period === 'weekly' ? b.weekly_xp : b.total_xp;
      if (xpB !== xpA) return xpB - xpA;
      const durA = Number(a.avg_duration_sec) > 0 ? Number(a.avg_duration_sec) : 999999;
      const durB = Number(b.avg_duration_sec) > 0 ? Number(b.avg_duration_sec) : 999999;
      return durA - durB;
    });

    return filtered;
  }

  function renderLeaderboardView() {
    const rows = getSortedLeaderboard(state.leaderboardPeriod, state.leaderboardClassFilter);
    if (isLeaderboardLoading && rows.length === 0) {
      return renderLeaderboardSkeleton();
    }
    const isAdminUser = Boolean(state.currentUser && state.currentUser.role === 'admin');
    const top3 = rows.slice(0, 3);
    const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean); // #2, #1, #3

    return `
      <!-- Header & Filter Mode Leaderboard -->
      <div class="card" style="margin-bottom: 22px;">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 16px;">
          <div>
            <span class="badge badge-amber">KOMPETISI AKUNTANSI SMK PL TARCISIUS</span>
            <h1 style="font-size: 1.5rem; margin-top: 4px;">Papan Peringkat (Leaderboard) &amp; Daily Streak</h1>
            <p style="font-size: 0.84rem; color: var(--text-secondary);">
              Peringkat Mingguan di-reset otomatis setiap <strong>Senin 00:00 WIB</strong>. Jika jumlah XP seri, peringkat lebih tinggi ditentukan oleh rata-rata waktu kuis tercepat.
            </p>
          </div>

          <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
            <!-- Filter Periode: Mingguan vs Sepanjang Waktu -->
            <div class="role-switch-group leaderboard-period-switch" style="padding: 4px;">
              <button type="button" class="role-switch-btn ${state.leaderboardPeriod === 'weekly' ? 'active' : ''}" onclick="App.setLeaderboardFilter('weekly', null)">
                Mingguan (Reset Senin 00:00)
              </button>
              <button type="button" class="role-switch-btn ${state.leaderboardPeriod === 'all_time' ? 'active' : ''}" onclick="App.setLeaderboardFilter('all_time', null)">
                Sepanjang Waktu (All-Time XP)
              </button>
            </div>
            ${
              isAdminUser
                ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.openResetLeaderboardDialog()">Reset Papan Peringkat</button>`
                : ''
            }
          </div>
        </div>

        <!-- Filter Per Kelas (X, XI, XII, Tim Lomba) -->
        <div class="chip-scroll-row" style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border-color);">
          ${[
            { key: 'ALL', label: 'Semua Siswa AKL' },
            { key: 'X', label: 'Kelas X' },
            { key: 'XI', label: 'Kelas XI' },
            { key: 'XII', label: 'Kelas XII' },
            { key: 'LOMBA', label: 'Khusus Tim Lomba (LKS/Olimpiade)' }
          ]
            .map(
              (f) => `
            <button type="button" class="btn ${state.leaderboardClassFilter === f.key ? 'btn-primary' : 'btn-subtle'} btn-sm" data-action="set-leaderboard-class" data-class-key="${escapeHtml(f.key)}">
              ${escapeHtml(f.label)}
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
                  Kelas ${escapeHtml(u.grade)} AKL ${u.is_competition_team ? '• Tim Lomba' : ''}
                </div>
                <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.35rem; font-weight: 800; color: var(--accent-amber);">
                  ${formatNum(xpVal)} XP
                </div>
                <div class="tabular-nums" style="font-size: 0.76rem; color: var(--accent-emerald); font-weight: 700; margin-top: 4px;">
                  Streak ${u.current_streak} Hari • ${Number(u.avg_duration_sec) > 0 ? `Rata-rata ${Math.floor(u.avg_duration_sec / 60)}m ${u.avg_duration_sec % 60}d` : 'Belum ada kuis'}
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
                <th>Kelas &amp; Kategori</th>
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
                        #${idx + 1}
                      </td>
                      <td>
                        <div style="font-weight: 700;">${escapeHtml(u.full_name)} ${isMe ? '<span class="badge badge-emerald" style="margin-left:6px;">ANDA</span>' : ''}</div>
                      </td>
                      <td>
                        <span class="badge badge-monochrome">Kelas ${escapeHtml(u.grade)}</span>
                        ${u.is_competition_team ? '<span class="badge badge-amber" style="margin-left:4px;">Tim Lomba</span>' : ''}
                      </td>
                      <td>
                        <span style="color: var(--accent-emerald); font-weight: 700;">${u.current_streak} Hari</span>
                        ${u.streak_freezes ? `<span style="font-size: 0.75rem; color: var(--text-secondary); margin-left: 4px;">(Freeze: ${u.streak_freezes})</span>` : ''}
                      </td>
                      <td style="font-family: var(--font-mono); font-size: 0.82rem; color: var(--text-secondary);">
                        ${Number(u.avg_duration_sec) > 0 ? `${Math.floor(u.avg_duration_sec / 60)}m ${String(u.avg_duration_sec % 60).padStart(2, '0')}d` : '–'}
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
    fetchLeaderboardFromSupabase();
    renderAll();
  }

  function openResetLeaderboardDialog() {
    if (!state.currentUser || state.currentUser.role !== 'admin') {
      showToast('HTTP 403 Forbidden: Hanya Admin yang dapat mereset Papan Peringkat.');
      return;
    }

    let dialog = document.getElementById('reset-leaderboard-dialog');
    if (dialog) dialog.remove();

    dialog = document.createElement('dialog');
    dialog.id = 'reset-leaderboard-dialog';
    dialog.className = 'confirm-dialog';
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', 'reset-lb-title');

    dialog.innerHTML = `
      <span class="badge badge-danger" style="margin-bottom: 8px;">KONFIRMASI TINDAKAN ADMIN</span>
      <h1 id="reset-lb-title" style="font-size: 1.25rem; margin-bottom: 8px;">Reset Papan Peringkat Siswa?</h1>
      <p style="font-size: 0.88rem; color: var(--text-secondary); margin-bottom: 18px;">
        Pilih cakupan reset yang ingin Anda jalankan di database server. Tindakan ini diproteksi oleh verifikasi peran Admin di server PostgreSQL:
      </p>
      <form method="dialog" style="display: flex; flex-direction: column; gap: 10px;">
        <button type="submit" value="weekly" class="btn btn-outline" style="width: 100%; justify-content: center;">
          Reset XP Mingguan Saja (Weekly XP → 0)
        </button>
        <button type="submit" value="all" class="btn btn-danger" style="width: 100%; justify-content: center;">
          Reset Total Seluruh XP &amp; Streak Peringkat ke 0
        </button>
        <button type="submit" value="cancel" autofocus class="btn btn-subtle" style="width: 100%; justify-content: center;">
          Batal
        </button>
      </form>
    `;

    dialog.addEventListener('close', async () => {
      const action = dialog.returnValue;
      dialog.returnValue = '';
      dialog.remove();
      if (action === 'weekly' || action === 'all') {
        await executeAdminResetLeaderboard(action);
      }
    });

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e)) dialog.close();
      });
    }

    document.body.appendChild(dialog);
    dialog.showModal();
  }

  async function executeAdminResetLeaderboard(scope = 'all') {
    if (!supabaseClient || !state.currentUser || state.currentUser.role !== 'admin') {
      showToast('HTTP 403 Forbidden: Hanya Admin yang diizinkan mereset Papan Peringkat.');
      return;
    }

    try {
      const { data, error } = await supabaseClient.rpc('admin_reset_leaderboard', {
        p_scope: scope
      });
      if (error) {
        showToast(`HTTP 403 Forbidden: Gagal mereset peringkat (${error.message}).`);
        return;
      }

      // Bersihkan seluruh cache SWR leaderboard agar tampilan langsung ter-update
      swrMemoryCache.forEach((_, k) => {
        if (k.startsWith('leaderboard_')) swrMemoryCache.delete(k);
      });
      try {
        const all = JSON.parse(localStorage.getItem(SWR_STORAGE_KEY) || '{}');
        Object.keys(all).forEach((k) => {
          if (k.startsWith('leaderboard_')) delete all[k];
        });
        localStorage.setItem(SWR_STORAGE_KEY, JSON.stringify(all));
      } catch (e) {}

      await fetchLeaderboardFromSupabase(true);
      renderAll();
      showToast(
        scope === 'weekly'
          ? `XP Mingguan berhasil di-reset ke 0 untuk ${data?.affectedStudents ?? 0} siswa.`
          : `Seluruh XP & Streak Papan Peringkat berhasil di-reset ke 0 (${data?.affectedStudents ?? 0} siswa).`
      );
    } catch (e) {
      showToast('Gagal menghubungi server saat mereset papan peringkat.');
    }
  }

  // ==========================================================================
  // 5B. PROFIL & PROGRES PER BAB TERDAFTAR VIEW
  // ==========================================================================
  function renderProfileView() {
    const u = state.currentUser;
    if (!u) return renderGuestLandingView();
    const isAdminUser = u.role === 'admin';
    const allChapters = getOrderedChapters();
    const doneCount = allChapters.filter((m) => state.completedModuleIds.includes(m.id)).length;
    const totalPct = allChapters.length ? Math.round((doneCount / allChapters.length) * 100) : 0;

    return `
      <div class="card" style="margin-bottom: 20px;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 16px; padding-bottom: 16px; border-bottom: 1px solid var(--border-color);">
          <div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 6px;">
              <span class="badge ${isAdminUser ? 'badge-amber' : 'badge-emerald'}">ROLE: ${getRoleLabel(u.role)}</span>
              ${!isAdminUser ? `<span class="badge badge-monochrome">KELAS ${escapeHtml(u.grade || 'X')} AKL</span>` : ''}
              ${!isAdminUser && u.nis ? `<span class="badge badge-monochrome tabular-nums">NIS: ${escapeHtml(u.nis)}</span>` : ''}
            </div>
            <h1 style="font-size: 1.45rem;">${escapeHtml(u.full_name)}</h1>
            <p style="font-size: 0.84rem; color: var(--text-secondary); font-family: var(--font-mono); margin-top: 2px;">
              ${escapeHtml(u.email)}
            </p>
          </div>

          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            ${
              !isAdminUser
                ? `<button type="button" class="btn btn-outline btn-sm" onclick="App.openOnboardingModal()">Ubah Kelas / NIS</button>`
                : `<button type="button" class="btn btn-primary btn-sm" onclick="App.navigate('admin')">Buka Admin CMS &amp; Parser →</button>`
            }
            <button type="button" class="btn btn-subtle btn-sm" onclick="App.openPwaInstallModal()">Pasang PWA di HP</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="App.switchRolePreset('guest')">Keluar (Logout)</button>
          </div>
        </div>

        ${
          !isAdminUser
            ? `
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-top: 16px;">
            <div style="background: var(--bg-subtle); padding: 12px 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.74rem; color: var(--text-secondary);">Total Akumulasi XP</div>
              <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.3rem; font-weight: 800; color: var(--accent-amber);">${formatNum(u.total_xp || 0)} XP</div>
            </div>
            <div style="background: var(--bg-subtle); padding: 12px 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.74rem; color: var(--text-secondary);">Daily Streak Aktif</div>
              <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.3rem; font-weight: 800; color: var(--accent-emerald);">${getEffectiveActiveStreak(u)} Hari</div>
            </div>
            <div style="background: var(--bg-subtle); padding: 12px 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.74rem; color: var(--text-secondary);">Cadangan Streak Freeze</div>
              <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.3rem; font-weight: 800;">${u.streak_freezes || 0} Freeze</div>
            </div>
            <div style="background: var(--bg-subtle); padding: 12px 14px; border-radius: 10px; border: 1px solid var(--border-color);">
              <div style="font-size: 0.74rem; color: var(--text-secondary);">Penyelesaian Bab</div>
              <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.3rem; font-weight: 800;">${doneCount}/${allChapters.length} Bab (${totalPct}%)</div>
            </div>
          </div>
        `
            : `
          <div style="margin-top: 16px; background: var(--bg-subtle); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px 16px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
            <div>
              <div style="font-weight: 800; font-size: 0.94rem;">Panel Pengelola &amp; Multi-Document Parser</div>
              <div style="font-size: 0.82rem; color: var(--text-secondary);">Kelola materi berurutan per bab (Bab 1, Bab 2, dst.), bank soal, dan reset papan peringkat.</div>
            </div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap;">
              <button type="button" class="btn btn-danger btn-sm" onclick="App.openResetLeaderboardDialog()">Reset Papan Peringkat</button>
              <button type="button" class="btn btn-primary btn-sm" onclick="App.navigate('admin')">Masuk ke Admin CMS →</button>
            </div>
          </div>
        `
        }
      </div>

      <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 16px;">
          <div>
            <span class="badge badge-monochrome">PROGRES BELAJAR PER BAB</span>
            <h2 style="font-size: 1.2rem; margin-top: 4px;">Status Penyelesaian untuk Masing-Masing Bab Terdaftar</h2>
          </div>
          <button type="button" class="btn btn-outline btn-sm" onclick="App.navigate('materi')">Buka Daftar Materi →</button>
        </div>

        ${
          allChapters.length === 0
            ? `
          <div style="background: var(--bg-subtle); border: 1px dashed var(--border-strong); border-radius: 12px; padding: 20px; text-align: center;">
            <div style="font-weight: 700; font-size: 0.92rem; margin-bottom: 4px;">Belum Ada Bab Materi yang Terdaftar</div>
            <p style="font-size: 0.82rem; color: var(--text-secondary);">Progres per bab akan tampil otomatis di sini begitu pengajar mempublikasikan Bab 1, Bab 2, dan seterusnya.</p>
          </div>
        `
            : `
          <div style="display: flex; flex-direction: column; gap: 12px;">
            ${allChapters
              .map((mod) => {
                const isDone = state.completedModuleIds.includes(mod.id);
                const pct = isDone ? 100 : 0;
                return `
                  <div style="background: var(--bg-subtle); border: 1px solid var(--border-color); border-radius: 12px; padding: 14px 16px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 8px;">
                      <div style="font-weight: 700; font-size: 0.92rem;">
                        <span class="badge badge-monochrome tabular-nums" style="margin-right: 6px;">BAB ${mod.chapter_order || 1}</span>
                        ${escapeHtml(formatChapterTitle(mod))}
                      </div>
                      <span class="badge ${isDone ? 'badge-emerald' : 'badge-monochrome'} tabular-nums">
                        ${isDone ? `✓ Selesai (+${mod.xp_reward || 20} XP)` : 'Belum Selesai (0%)'}
                      </span>
                    </div>
                    <div style="width: 100%; height: 8px; background: var(--bg-surface); border-radius: 999px; overflow: hidden; border: 1px solid var(--border-color); margin-bottom: 10px;">
                      <div style="width: ${pct}%; height: 100%; background: var(--accent-emerald);"></div>
                    </div>
                    <button type="button" class="btn btn-subtle btn-sm" data-action="open-chapter-progress" data-mod-id="${escapeHtml(mod.id)}">
                      ${isDone ? 'Buka Kembali Bab Ini →' : `Pelajari Bab ${mod.chapter_order || 1} →`}
                    </button>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        }
      </div>
    `;
  }

  // ==========================================================================
  // 6. ADMIN CMS DASHBOARD & MULTI-DOCUMENT QUESTION PARSER (PRD BAB 3.5)
  // ==========================================================================
  function renderAdminCmsView() {
    const isSuperAdmin = state.currentUser && state.currentUser.role === 'admin';

    return `
      <!-- Header Admin CMS -->
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; margin-bottom: 20px;">
        <div>
          <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
            <span class="badge badge-amber">ADMIN CMS PORTAL</span>
          </div>
          <h1 style="font-size: 1.5rem;">Manajemen Materi, Penjadwalan Kuis &amp; Upload Bank Soal</h1>
        </div>

        <div class="role-switch-group" style="padding: 4px;">
          <button type="button" class="role-switch-btn ${state.adminTab === 'parser' ? 'active' : ''}" onclick="App.setAdminTab('parser')">
            1. Upload Soal PDF / Dokumen
          </button>
          <button type="button" class="role-switch-btn ${state.adminTab === 'schedule' ? 'active' : ''}" onclick="App.setAdminTab('schedule')">
            2. Status &amp; Riwayat Kuis Harian
          </button>
          <button type="button" class="role-switch-btn ${state.adminTab === 'modules' ? 'active' : ''}" onclick="App.setAdminTab('modules')">
            3. Kelola Modul PDF &amp; Video
          </button>
          <button type="button" class="role-switch-btn ${state.adminTab === 'rbac' ? 'active' : ''}" onclick="App.setAdminTab('rbac')">
            4. Keamanan Admin &amp; Siswa (${isSuperAdmin ? 'Admin Utama' : 'Read-Only'})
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
    if (tab === 'rbac') {
      fetchAdminStudentsFromSupabase();
    } else if (tab === 'schedule') {
      fetchAdminQuizStatusFromSupabase();
    }
    renderAll();
  }

  // TAB 1: UPLOAD & EKSTRAKSI SOAL DARI FILE PDF / DOCX / TXT / JSON
  function renderAdminParserTab() {
    const steps = [
      { num: 1, title: '1. Upload File PDF / Dokumen', desc: 'Pilih file PDF (.pdf), Word (.docx), atau Teks (.txt/.json) maks 15 MB' },
      { num: 2, title: '2. Ekstraksi Teks Halaman', desc: 'Membaca isi halaman dokumen secara langsung di browser' },
      { num: 3, title: '3. Pemetaan Soal & Opsi A–E', desc: 'Memisahkan butir soal, pilihan ganda A–E, kunci & pembahasan' },
      { num: 4, title: '4. Review & Edit Staging', desc: 'Periksa, lengkapi, atau sisipkan tabel akuntansi sebelum rilis' },
      { num: 5, title: '5. Publikasikan ke Bank Soal', desc: 'Simpan ke daftar soal aktif untuk Kuis Harian' }
    ];

    return `
      <!-- 5-Step Pipeline Visual -->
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

      <!-- Dropzone Upload Dokumen Soal PDF / Word -->
      <div class="card" style="margin-bottom: 22px;">
        <div class="dropzone-box" onclick="document.getElementById('admin-doc-file-input').click()">
          <input type="file" id="admin-doc-file-input" accept=".pdf,.docx,.txt,.csv,.json" style="display: none;" onchange="App.handleAdminFileUpload(event)" />
          <div style="display: inline-flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 12px; background: var(--bg-surface); border: 1px solid var(--border-color); margin-bottom: 12px;">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
          </div>
          <h3 style="font-size: 1.08rem; margin-bottom: 6px;">Unggah File Soal PDF (.pdf) atau Dokumen (.docx / .txt / .json)</h3>
          <p style="font-size: 0.84rem; color: var(--text-secondary); max-width: 620px; margin: 0 auto 16px;">
            Klik area ini untuk memilih file soal dari perangkat Anda (maks. 15 MB). Sistem akan mengekstrak seluruh teks soal bernomor (<code>1.</code>, <code>2.</code>, dst.), opsi jawaban (<code>A.</code> s.d. <code>E.</code>), kunci jawaban (<code>Kunci:</code>), serta pembahasan langsung ke tabel review di bawah.
          </p>
          <div style="display: flex; justify-content: center; gap: 10px; flex-wrap: wrap;" onclick="event.stopPropagation()">
            <button type="button" class="btn btn-primary btn-sm" onclick="document.getElementById('admin-doc-file-input').click()">
              Pilih File Soal (.pdf / .docx)
            </button>
            <button type="button" class="btn btn-outline btn-sm" onclick="App.addManualStagingQuestion()">
              + Tambah Butir Soal Manual
            </button>
          </div>
        </div>
      </div>

      <!-- Interactive Staging & Review Table (FR-CMS-03) -->
      ${
        state.stagingQuestions.length > 0
          ? (() => {
              const targetBank = state.stagingTargetBank === 'practice_questions' ? 'practice_questions' : 'question_bank';
              const missingKeyCount = state.stagingQuestions.filter(
                (q) => !['A', 'B', 'C', 'D', 'E'].includes(String(q.correct_option || '').trim().toUpperCase())
              ).length;
              const chapters = getOrderedChapters();
              return `
            <div class="card">
              <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; padding-bottom: 16px; margin-bottom: 18px; border-bottom: 1px solid var(--border-color);">
                <div>
                  <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px;">
                    <span class="badge badge-emerald">STAGING &amp; REVIEW TABLE</span>
                    <span class="badge badge-monochrome">${escapeHtml(state.activeBatchMeta?.file_name || 'Input Soal')}</span>
                    ${missingKeyCount > 0 ? `<span class="badge badge-danger">${missingKeyCount} Soal Belum Ada Kunci (Wajib Diisi)</span>` : ''}
                  </div>
                  <h2 style="font-size: 1.22rem;">${state.stagingQuestions.length} Soal Siap Direview Sebelum Publikasi</h2>
                  <p style="font-size: 0.8rem; color: var(--text-secondary);">
                    Engine: <code>${escapeHtml(state.activeBatchMeta?.parser_engine || 'PDF.js Client Extractor')}</code> • Pilih tujuan bank soal dan pastikan seluruh soal memiliki kunci jawaban valid (A–E).
                  </p>
                </div>

                <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
                  <select class="form-select" style="width: auto; padding: 7px 12px; font-size: 0.82rem; font-weight: 700;" aria-label="Tujuan Bank Soal" onchange="App.setStagingTargetBank(this.value)">
                    <option value="question_bank" ${targetBank === 'question_bank' ? 'selected' : ''}>Tujuan: Bank Soal Kuis Harian (question_bank)</option>
                    <option value="practice_questions" ${targetBank === 'practice_questions' ? 'selected' : ''}>Tujuan: Latihan Bab Terpisah (practice_questions)</option>
                  </select>
                  <button type="button" class="btn btn-subtle btn-sm" onclick="App.addManualStagingQuestion()">
                    + Tambah Soal
                  </button>
                  <button type="button" class="btn btn-outline btn-sm" onclick="App.openRawJsonPreviewModal()">
                    { } Lihat JSON
                  </button>
                  <button type="button" class="btn btn-subtle btn-sm" onclick="App.clearStagingQuestions()">
                    Bersihkan Daftar
                  </button>
                  <button type="button" class="btn btn-emerald" onclick="App.publishStagingToQuestionBank()">
                    ${targetBank === 'practice_questions' ? `Publikasikan ke Latihan Bab (${state.stagingQuestions.length} Soal)` : `Publikasikan ke Kuis Harian (${state.stagingQuestions.length} Soal)`}
                  </button>
                </div>
              </div>

              ${
                chapters.length > 0
                  ? `<datalist id="staging-topic-id-list">${chapters.map((m) => `<option value="${escapeHtml(m.topic_id || m.id)}">${escapeHtml(formatChapterTitle(m))}</option>`).join('')}</datalist>`
                  : ''
              }

              ${state.stagingQuestions
                .map((sq, idx) => {
                  const hasValidKey = ['A', 'B', 'C', 'D', 'E'].includes(String(sq.correct_option || '').trim().toUpperCase());
                  return `
                <div class="staging-item-card" style="${!hasValidKey ? 'border-color: var(--accent-danger);' : ''}">
                  <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 12px;">
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                      <span class="badge badge-monochrome tabular-nums">SOAL #${idx + 1}</span>
                      ${!hasValidKey ? '<span class="badge badge-danger">Kunci Wajib Dipilih</span>' : ''}
                      <select class="form-select" style="width: auto; padding: 5px 10px; font-size: 0.8rem; font-weight: 700;" data-change-action="update-staging-field" data-staging-idx="${idx}" data-field="track">
                        <option value="kelas_x" ${sq.track === 'kelas_x' ? 'selected' : ''}>Kelas X</option>
                        <option value="kelas_xi" ${sq.track === 'kelas_xi' ? 'selected' : ''}>Kelas XI</option>
                        <option value="kelas_xii" ${sq.track === 'kelas_xii' ? 'selected' : ''}>Kelas XII</option>
                        <option value="lomba" ${sq.track === 'lomba' ? 'selected' : ''}>Tim Lomba LKS</option>
                      </select>
                      <input type="text" list="staging-topic-id-list" class="form-input" style="width: 150px; padding: 5px 10px; font-size: 0.8rem; font-family: var(--font-mono);" value="${escapeHtml(sq.topic_id || '')}" data-change-action="update-staging-field" data-staging-idx="${idx}" data-field="topic_id" placeholder="${targetBank === 'practice_questions' ? 'topic_id wajib (bab-1)' : 'topic_id (opsional)'}" />
                      <input type="text" class="form-input" style="width: 220px; padding: 5px 10px; font-size: 0.8rem;" value="${escapeHtml(sq.topic_tag)}" data-change-action="update-staging-field" data-staging-idx="${idx}" data-field="topic_tag" placeholder="Label Topik Akuntansi" />
                    </div>

                    <div style="display: flex; gap: 8px;">
                      <button type="button" class="btn btn-subtle btn-sm" data-action="open-attach-table" data-staging-idx="${idx}">
                        ${sq.table_data ? 'Edit Lampiran Tabel' : '+ Sisipkan Tabel Akuntansi'}
                      </button>
                      <button type="button" class="btn btn-subtle btn-sm" style="color: var(--accent-danger);" data-action="remove-staging-question" data-staging-idx="${idx}">
                        Hapus
                      </button>
                    </div>
                  </div>

                  <div style="margin-bottom: 12px;">
                    <label class="form-label">Teks Pertanyaan:</label>
                    <textarea class="form-textarea" rows="3" data-change-action="update-staging-field" data-staging-idx="${idx}" data-field="question_text">${escapeHtml(sq.question_text)}</textarea>
                  </div>

                  ${
                    sq.table_data
                      ? `
                        <div style="background: var(--bg-subtle); border: 1px dashed var(--accent-emerald); border-radius: 8px; padding: 10px 12px; margin-bottom: 12px;">
                          <div style="font-size: 0.76rem; font-weight: 800; color: var(--accent-emerald); margin-bottom: 6px;">
                            Lampiran Tabel Terpasang: ${escapeHtml(sq.table_data.title)}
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
                        <label class="form-label">Opsi ${k} ${sq.correct_option === k ? '(Kunci)' : ''}:</label>
                        <input type="text" class="form-input tabular-nums" value="${escapeHtml(sq.options[k] || '')}" data-change-action="update-staging-option" data-staging-idx="${idx}" data-option-key="${escapeHtml(k)}" />
                      </div>
                    `
                      )
                      .join('')}
                  </div>

                  <div class="staging-key-grid" style="display: grid; grid-template-columns: 200px 1fr; gap: 12px;">
                    <div>
                      <label class="form-label">Kunci Jawaban Benar (Wajib):</label>
                      <select class="form-select" data-change-action="update-staging-field" data-staging-idx="${idx}" data-field="correct_option">
                        <option value="" ${!hasValidKey ? 'selected' : ''}>-- Wajib Pilih Kunci (A–E) --</option>
                        ${['A', 'B', 'C', 'D', 'E']
                          .map((k) => `<option value="${k}" ${sq.correct_option === k ? 'selected' : ''}>Kunci: Opsi ${k}</option>`)
                          .join('')}
                      </select>
                    </div>
                    <div>
                      <label class="form-label">Pembahasan Langkah demi Langkah:</label>
                      <input type="text" class="form-input" value="${escapeHtml(sq.explanation_text)}" data-change-action="update-staging-field" data-staging-idx="${idx}" data-field="explanation_text" />
                    </div>
                  </div>
                </div>
              `;
                })
                .join('')}
            </div>
          `;
            })()
          : `
            <div class="card" style="text-align: center; padding: 28px;">
              <p style="color: var(--text-secondary); font-size: 0.9rem;">
                Belum ada file soal yang diunggah. Silakan pilih file <strong>PDF (.pdf)</strong> atau <strong>Word (.docx)</strong> pada area unggah di atas untuk mengekstrak soal secara otomatis.
              </p>
            </div>
          `
      }
    `;
  }

  function loadSampleParserBatch() {}

  async function extractTextFromPdfBuffer(arrayBuffer) {
    if (!window.pdfjsLib) {
      throw new Error('Pustaka PDF.js belum termuat. Pastikan koneksi internet aktif lalu muat ulang halaman.');
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    const loadingTask = window.pdfjsLib.getDocument({ data: arrayBuffer });
    const pdfDoc = await loadingTask.promise;
    const pageTexts = [];

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const items = (textContent.items || []).filter((it) => it && typeof it.str === 'string' && it.str.trim().length > 0);

      // Urutkan berdasarkan koordinat Y (atas ke bawah) lalu X (kiri ke kanan) agar struktur baris soal & opsi A-E terjaga
      items.sort((a, b) => {
        const yA = a.transform ? a.transform[5] : 0;
        const yB = b.transform ? b.transform[5] : 0;
        if (Math.abs(yB - yA) > 4) return yB - yA;
        const xA = a.transform ? a.transform[4] : 0;
        const xB = b.transform ? b.transform[4] : 0;
        return xA - xB;
      });

      const lines = [];
      let currentLine = [];
      let lastY = null;

      for (const item of items) {
        const y = item.transform ? item.transform[5] : 0;
        if (lastY !== null && Math.abs(y - lastY) > 4) {
          lines.push(currentLine.join(' ').replace(/\s+/g, ' ').trim());
          currentLine = [item.str.trim()];
        } else {
          currentLine.push(item.str.trim());
        }
        lastY = y;
      }
      if (currentLine.length > 0) {
        lines.push(currentLine.join(' ').replace(/\s+/g, ' ').trim());
      }
      pageTexts.push(lines.filter(Boolean).join('\n'));
    }

    return pageTexts.join('\n\n');
  }

  function parseRawDocumentTextToQuestions(rawText, fileName) {
    const cleanFileName = String(fileName || 'Dokumen Soal').replace(/\.[^.]+$/, '');
    if (!rawText || !rawText.trim()) return [];

    // 1. Normalisasi baris & pecah opsi ganda yang berada di satu baris (misal: "A. Rp 10.000   B. Rp 20.000")
    let normalized = rawText
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/\u00A0/g, ' ')
      .replace(/([^\n])\s+(?=[A-Ea-e][\.\)]\s+)/g, '$1\n')
      .replace(/([^\n])\s+(?=(?:Kunci(?:\s*Jawaban)?|Jawaban(?:\s*Benar)?|Pembahasan|Penjelasan)\s*[\:\=])/gi, '$1\n');

    // 2. Deteksi kamus Kunci Jawaban di bagian akhir dokumen jika ada
    const trailingAnswerMap = {};
    const keySectionMatch = normalized.match(/(?:KUNCI\s+JAWABAN|DAFTAR\s+KUNCI)[\s\S]*$/i);
    if (keySectionMatch) {
      const keyBlock = keySectionMatch[0];
      const pairRegex = /(?:^|\s)(\d{1,3})\s*[\.\)\:\-]\s*([A-Ea-e])\b/g;
      let m;
      while ((m = pairRegex.exec(keyBlock)) !== null) {
        trailingAnswerMap[Number(m[1])] = m[2].toUpperCase();
      }
    }

    const lines = normalized
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !/^halaman\s+\d+/i.test(l) && !/^page\s+\d+/i.test(l));

    // 3. Kelompokkan ke dalam blok soal bernomor (1. / 1) / No. 1 / Soal 1)
    const questionBlocks = [];
    let currentBlock = null;
    const qStartRegex = /^(?:(?:SOAL|NO|NOMOR)\s*[\.\:\-#]?\s*)?(\d{1,3})\s*[\.\)\:\-]\s+(.+)$/i;

    for (const line of lines) {
      if (/^(?:KUNCI\s+JAWABAN|DAFTAR\s+KUNCI)\b/i.test(line) && questionBlocks.length > 0) {
        break;
      }
      const qMatch = line.match(qStartRegex);
      if (qMatch) {
        const qNum = Number(qMatch[1]);
        const firstLineText = qMatch[2].trim();
        // Hindari false-positive jika masih di dalam pembahasan langkah 1., 2., 3. dan belum ada opsi di blok sebelumnya
        const prevHasOptions =
          currentBlock &&
          currentBlock.rawLines.some((rl) => /^(\*)?\s*[A-Ea-e]\s*[\.\)\:\-]\s+/.test(rl));

        if (!currentBlock || prevHasOptions || qNum === (currentBlock.number || 0) + 1) {
          if (currentBlock) questionBlocks.push(currentBlock);
          currentBlock = {
            number: qNum,
            rawLines: [firstLineText]
          };
          continue;
        }
      }
      if (currentBlock) {
        currentBlock.rawLines.push(line);
      }
    }
    if (currentBlock) questionBlocks.push(currentBlock);

    const parsedQuestions = [];
    const optLineRegex = /^(\*)?\s*([A-Ea-e])\s*[\.\)\:\-]\s*(.+)$/;
    const keyLineRegex = /^(?:KUNCI(?:\s*JAWABAN)?|JAWABAN(?:\s*BENAR)?|ANSWER)\s*[\:\=\-]?\s*([A-Ea-e])\b(?:[\.\)\s\-]*(.*))?$/i;
    const expLineRegex = /^(?:PEMBAHASAN|PENJELASAN|PENYELESAIAN|ALASAN)\s*[\:\=\-]?\s*(.*)$/i;

    questionBlocks.forEach((blk, idx) => {
      const qTextParts = [];
      const options = { A: '', B: '', C: '', D: '', E: '' };
      let correctOpt = trailingAnswerMap[blk.number] || '';
      const expParts = [];
      let mode = 'question'; // 'question' | 'option' | 'explanation'
      let activeOptKey = null;

      for (const line of blk.rawLines) {
        const keyMatch = line.match(keyLineRegex);
        if (keyMatch) {
          correctOpt = keyMatch[1].toUpperCase();
          if (keyMatch[2] && keyMatch[2].trim()) {
            expParts.push(keyMatch[2].trim());
            mode = 'explanation';
          }
          continue;
        }

        const expMatch = line.match(expLineRegex);
        if (expMatch) {
          mode = 'explanation';
          if (expMatch[1] && expMatch[1].trim()) {
            expParts.push(expMatch[1].trim());
          }
          continue;
        }

        const optMatch = line.match(optLineRegex);
        if (optMatch && mode !== 'explanation') {
          const isStarred = Boolean(optMatch[1]);
          const letter = optMatch[2].toUpperCase();
          const optContent = optMatch[3].trim();
          activeOptKey = letter;
          mode = 'option';
          options[letter] = options[letter] ? `${options[letter]} ${optContent}` : optContent;
          if (isStarred) correctOpt = letter;
          continue;
        }

        if (mode === 'question') {
          qTextParts.push(line);
        } else if (mode === 'option' && activeOptKey) {
          options[activeOptKey] = `${options[activeOptKey]} ${line}`.trim();
        } else if (mode === 'explanation') {
          expParts.push(line);
        }
      }

      const questionText = qTextParts.join(' ').replace(/\s+/g, ' ').trim();
      if (!questionText) return;

      parsedQuestions.push({
        id: `pdf-q-${Date.now()}-${idx + 1}`,
        track: 'kelas_xi',
        topic_id: '',
        topic_tag: cleanFileName,
        question_text: questionText,
        options: {
          A: options.A || 'Opsi A (Silakan lengkapi/periksa)',
          B: options.B || 'Opsi B (Silakan lengkapi/periksa)',
          C: options.C || 'Opsi C (Silakan lengkapi/periksa)',
          D: options.D || 'Opsi D (Silakan lengkapi/periksa)',
          E: options.E || 'Opsi E (Silakan lengkapi/periksa)'
        },
        correct_option: ['A', 'B', 'C', 'D', 'E'].includes(correctOpt) ? correctOpt : '',
        explanation_text:
          expParts.join('\n').trim() ||
          'Pembahasan diekstrak dari dokumen. Anda dapat menyempurnakan rincian langkah perhitungan di kolom ini.',
        has_table_attachment: false,
        table_data: null
      });
    });

    // 4. Fallback: Jika dokumen PDF tidak memakai penomoran standar (1., 2.), bagi per paragraf agar isi PDF tetap masuk ke Staging Table
    if (parsedQuestions.length === 0) {
      const paragraphs = normalized
        .split(/\n{2,}/)
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter((p) => p.length > 20);

      paragraphs.slice(0, 30).forEach((para, i) => {
        parsedQuestions.push({
          id: `pdf-raw-${Date.now()}-${i + 1}`,
          track: 'kelas_xi',
          topic_id: '',
          topic_tag: cleanFileName,
          question_text: para,
          options: {
            A: 'Pilihan A',
            B: 'Pilihan B',
            C: 'Pilihan C',
            D: 'Pilihan D',
            E: 'Pilihan E'
          },
          correct_option: '',
          explanation_text: 'Silakan sesuaikan kunci jawaban dan pembahasan untuk soal yang diekstrak dari PDF ini.',
          has_table_attachment: false,
          table_data: null
        });
      });
    }

    return parsedQuestions;
  }

  async function handleAdminFileUpload(event) {
    const inputEl = event.target;
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();
    const sizeKb = Math.max(1, Math.round(file.size / 1024));

    if (file.size > 15 * 1024 * 1024) {
      showToast('Ukuran file melebihi batas maksimal 15 MB.');
      inputEl.value = '';
      return;
    }

    state.parserPipelineStep = 2;
    renderAll();
    showToast(`Membaca dan mengekstrak isi file "${file.name}" (${sizeKb} KB)...`);

    try {
      let extractedQuestions = [];
      let engineLabel = 'Client Document Parser';

      if (ext === 'pdf') {
        engineLabel = 'PDF.js Client Text & Coordinate Extractor';
        const arrayBuffer = await file.arrayBuffer();
        const rawText = await extractTextFromPdfBuffer(arrayBuffer);
        state.parserPipelineStep = 3;
        extractedQuestions = parseRawDocumentTextToQuestions(rawText, file.name);
      } else if (ext === 'docx') {
        engineLabel = 'Mammoth.js (.docx) Text Extractor';
        const arrayBuffer = await file.arrayBuffer();
        if (!window.mammoth) {
          throw new Error('Pustaka Mammoth.js belum termuat.');
        }
        const result = await window.mammoth.extractRawText({ arrayBuffer });
        state.parserPipelineStep = 3;
        extractedQuestions = parseRawDocumentTextToQuestions(result.value || '', file.name);
      } else if (ext === 'json') {
        engineLabel = 'Direct JSON Schema Loader';
        const text = await file.text();
        const parsed = JSON.parse(text);
        const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed.questions) ? parsed.questions : [];
        extractedQuestions = arr.map((item, i) => {
          const rawKey = String(item.correct_option || '').trim().toUpperCase();
          return {
            id: item.id || `json-q-${Date.now()}-${i + 1}`,
            track: item.track || 'kelas_xi',
            topic_id: item.topic_id || '',
            topic_tag: item.topic_tag || file.name,
            question_text: item.question_text || item.question || '',
            options: item.options || { A: '', B: '', C: '', D: '', E: '' },
            correct_option: ['A', 'B', 'C', 'D', 'E'].includes(rawKey) ? rawKey : '',
            explanation_text: item.explanation_text || item.explanation || '',
            has_table_attachment: Boolean(item.table_data),
            table_data: item.table_data || null
          };
        });
      } else {
        engineLabel = 'Plain Text / CSV Question Parser';
        const text = await file.text();
        state.parserPipelineStep = 3;
        extractedQuestions = parseRawDocumentTextToQuestions(text, file.name);
      }

      if (!extractedQuestions || extractedQuestions.length === 0) {
        state.parserPipelineStep = 1;
        renderAll();
        showToast(`Tidak ditemukan teks yang dapat diekstrak dari "${file.name}". Pastikan PDF bukan hasil scan gambar murni.`);
        inputEl.value = '';
        return;
      }

      state.parserPipelineStep = 4;
      state.activeBatchMeta = {
        file_name: file.name,
        file_type: ext,
        size_kb: sizeKb,
        parser_engine: engineLabel
      };
      state.stagingQuestions = extractedQuestions;
      saveState();
      renderAll();
      showToast(`Berhasil mengekstrak ${extractedQuestions.length} soal dari "${file.name}" ke tabel Staging Review.`);
    } catch (err) {
      state.parserPipelineStep = 1;
      renderAll();
      showToast(`Gagal membaca file "${file.name}": ${err.message || 'Format tidak didukung'}`);
    } finally {
      inputEl.value = '';
    }
  }

  function addManualStagingQuestion() {
    state.parserPipelineStep = 4;
    if (!state.activeBatchMeta) {
      state.activeBatchMeta = {
        file_name: 'Input Manual Admin',
        file_type: 'manual',
        size_kb: 1,
        parser_engine: 'Editor Manual Admin CMS'
      };
    }
    state.stagingQuestions.push({
      id: `manual-q-${Date.now()}-${state.stagingQuestions.length + 1}`,
      track: 'kelas_xi',
      topic_id: '',
      topic_tag: 'Akuntansi Umum',
      question_text: 'Tuliskan teks pertanyaan akuntansi di sini...',
      options: {
        A: 'Pilihan A',
        B: 'Pilihan B',
        C: 'Pilihan C',
        D: 'Pilihan D',
        E: 'Pilihan E'
      },
      correct_option: '',
      explanation_text: 'Tuliskan langkah pembahasan jurnal atau perhitungan di sini...',
      has_table_attachment: false,
      table_data: null
    });
    saveState();
    renderAll();
  }

  function removeStagingQuestion(idx) {
    if (idx < 0 || idx >= state.stagingQuestions.length) return;
    state.stagingQuestions.splice(idx, 1);
    if (state.stagingQuestions.length === 0) {
      state.parserPipelineStep = 1;
    }
    saveState();
    renderAll();
  }

  function clearStagingQuestions() {
    state.stagingQuestions = [];
    state.activeBatchMeta = null;
    state.parserPipelineStep = 1;
    saveState();
    renderAll();
    showToast('Daftar Staging Review telah dibersihkan.');
  }

  function setStagingTargetBank(target) {
    state.stagingTargetBank = target === 'practice_questions' ? 'practice_questions' : 'question_bank';
    saveState();
    renderAll();
  }

  function updateStagingField(idx, field, value) {
    if (!state.stagingQuestions[idx]) return;
    state.stagingQuestions[idx][field] = value;
    saveState();
    if (field === 'correct_option') renderAll();
  }

  function updateStagingOption(idx, optKey, value) {
    if (!state.stagingQuestions[idx]) return;
    state.stagingQuestions[idx].options[optKey] = value;
    saveState();
  }

  function validateStagingQuestionsForPublish(questions, targetBank = 'question_bank') {
    const errors = [];
    if (!Array.isArray(questions) || questions.length === 0) {
      errors.push('Daftar staging soal kosong.');
      return { valid: false, errors };
    }
    const validKeys = new Set(['A', 'B', 'C', 'D', 'E']);
    questions.forEach((sq, idx) => {
      const num = idx + 1;
      const key = String(sq?.correct_option || '').trim().toUpperCase();
      if (!validKeys.has(key)) {
        errors.push(`Soal #${num} belum memiliki kunci jawaban valid (A–E).`);
      } else if (!String(sq?.options?.[key] || '').trim()) {
        errors.push(`Soal #${num} memiliki kunci ${key}, tetapi teks Opsi ${key} masih kosong.`);
      }
      if (!String(sq?.question_text || '').trim()) {
        errors.push(`Soal #${num} teks pertanyaannya masih kosong.`);
      }
      if (targetBank === 'practice_questions' && !String(sq?.topic_id || '').trim()) {
        errors.push(`Soal #${num} wajib memiliki topic_id (mis. bab-1) untuk dipublikasikan ke practice_questions.`);
      }
    });
    return { valid: errors.length === 0, errors };
  }

  async function publishStagingToQuestionBank() {
    if (!state.stagingQuestions.length) return;
    if (!state.currentUser || state.currentUser.role !== 'admin' || !supabaseClient) {
      showToast('HTTP 403 Forbidden: Hanya akun Admin terautentikasi yang diizinkan mempublikasikan Bank Soal.');
      return;
    }

    const targetBank = state.stagingTargetBank === 'practice_questions' ? 'practice_questions' : 'question_bank';
    const check = validateStagingQuestionsForPublish(state.stagingQuestions, targetBank);
    if (!check.valid) {
      showToast(`Publikasi ditolak: ${check.errors[0]}`);
      renderAll();
      return;
    }

    try {
      if (targetBank === 'practice_questions') {
        const practiceRows = state.stagingQuestions.map((sq, idx) => ({
          number: idx + 1,
          track: ['kelas_x', 'kelas_xi', 'kelas_xii', 'lomba'].includes(sq.track) ? sq.track : 'kelas_xi',
          topic_id: String(sq.topic_id || '').trim(),
          topic_tag: String(sq.topic_tag || 'Latihan Bab').trim(),
          question_text: String(sq.question_text || '').trim(),
          table_data: sq.table_data || null,
          options: sq.options,
          correct_option: String(sq.correct_option).trim().toUpperCase(),
          explanation_text: String(sq.explanation_text || '').trim() || 'Pembahasan telah diverifikasi pengajar.',
          journal_illustration: sq.journal_illustration || null,
          is_published: true,
          created_by: state.currentUser.id
        }));

        const { error: pqErr } = await supabaseClient.from('practice_questions').insert(practiceRows);
        if (pqErr) {
          showToast(`Gagal menyimpan ke practice_questions (${pqErr.message}).`);
          return;
        }

        const count = practiceRows.length;
        state.parserPipelineStep = 5;
        state.stagingQuestions = [];
        saveState();
        renderAll();
        showToast(`${count} soal latihan baru berhasil dipublikasikan ke tabel server practice_questions.`);
        return;
      }

      const batchFileName = state.activeBatchMeta?.file_name || 'Manual_Staging_Admin.json';
      const ext = (batchFileName.split('.').pop() || 'pdf').toLowerCase();
      const allowedExt = ['docx', 'pdf', 'xlsx'].includes(ext) ? ext : 'pdf';

      const { data: batchRow, error: batchErr } = await supabaseClient
        .from('import_batches')
        .insert({
          file_name: batchFileName,
          file_type: allowedExt,
          raw_extracted_count: state.stagingQuestions.length,
          status: 'published',
          uploaded_by: state.currentUser.id
        })
        .select('id')
        .single();

      if (batchErr) {
        showToast(`HTTP 403 Forbidden (RLS): Gagal menyimpan batch soal (${batchErr.message}).`);
        return;
      }

      const rowsToInsert = state.stagingQuestions.map((sq, idx) => ({
        number: idx + 1,
        track: ['kelas_x', 'kelas_xi', 'kelas_xii', 'lomba'].includes(sq.track) ? sq.track : 'kelas_xi',
        topic_id: String(sq.topic_id || '').trim() || null,
        topic_tag: String(sq.topic_tag || 'Akuntansi Keuangan').trim(),
        question_text: String(sq.question_text || '').trim(),
        table_data: sq.table_data || null,
        options: sq.options,
        correct_option: String(sq.correct_option).trim().toUpperCase(),
        explanation_text: String(sq.explanation_text || '').trim() || 'Pembahasan telah diverifikasi pengajar.',
        journal_illustration: sq.journal_illustration || null,
        source_batch_id: batchRow?.id || null
      }));

      const { error: qErr } = await supabaseClient.from('question_bank').insert(rowsToInsert);
      if (qErr) {
        showToast(`HTTP 403 Forbidden (RLS): Penolakan database saat menyimpan soal (${qErr.message}).`);
        return;
      }

      const count = rowsToInsert.length;
      state.parserPipelineStep = 5;
      state.stagingQuestions = [];
      saveState();
      renderAll();
      showToast(`${count} soal baru berhasil disimpan secara aman ke tabel server question_bank.`);
    } catch (err) {
      showToast('Gagal mempublikasikan soal ke server database.');
    }
  }

  // TAB 2: STATUS & RIWAYAT KUIS HARIAN (HANYA BACA DARI DATABASE SERVER)
  async function fetchAdminQuizStatusFromSupabase() {
    if (!supabaseClient || !state.currentUser || state.currentUser.role !== 'admin') return;
    adminQuizStatus = {
      ...adminQuizStatus,
      isLoading: true,
      error: ''
    };
    renderAll();

    try {
      // 1. Hitung total bank soal harian dengan HEAD exact count (tidak pernah terpotong batas baris PostgREST)
      const { count: bankCount, error: bankErr } = await supabaseClient
        .from('question_bank')
        .select('id', { count: 'exact', head: true });
      if (bankErr) {
        throw new Error(`Gagal menghitung jumlah soal di question_bank: ${bankErr.message}`);
      }

      // 2. Muat seluruh paket daily_quizzes secara berhalaman (.range) + embedded exact count soal & peserta
      const PAGE_SIZE = 200;
      const allQuizzes = [];
      let totalQuizzesCount = 0;
      let offset = 0;

      while (true) {
        const { data: pageRows, count: totalCount, error: quizErr } = await supabaseClient
          .from('daily_quizzes')
          .select(
            'id, package_code, quiz_date, title, duration_seconds, is_active, daily_quiz_items(count), quiz_attempts(count)',
            { count: 'exact' }
          )
          .order('quiz_date', { ascending: false })
          .range(offset, offset + PAGE_SIZE - 1);

        if (quizErr) {
          throw new Error(`Gagal memuat riwayat paket kuis harian: ${quizErr.message}`);
        }

        if (typeof totalCount === 'number') {
          totalQuizzesCount = totalCount;
        }
        if (!Array.isArray(pageRows) || pageRows.length === 0) break;

        pageRows.forEach((row) => {
          const itemCount = Array.isArray(row.daily_quiz_items)
            ? Number(row.daily_quiz_items[0]?.count ?? 0)
            : Number(row.daily_quiz_items?.count ?? 0);
          const participantCount = Array.isArray(row.quiz_attempts)
            ? Number(row.quiz_attempts[0]?.count ?? 0)
            : Number(row.quiz_attempts?.count ?? 0);
          allQuizzes.push({
            id: row.id,
            package_code: row.package_code || '',
            quiz_date: row.quiz_date || '',
            title: row.title || '',
            duration_seconds: Number(row.duration_seconds || 0),
            is_active: Boolean(row.is_active),
            question_count: itemCount,
            participant_count: participantCount
          });
        });

        if (pageRows.length < PAGE_SIZE || (totalQuizzesCount > 0 && allQuizzes.length >= totalQuizzesCount)) {
          break;
        }
        offset += PAGE_SIZE;
      }

      adminQuizStatus = {
        loaded: true,
        isLoading: false,
        error: '',
        questionBankCount: Number(bankCount || 0),
        totalQuizzesCount: totalQuizzesCount || allQuizzes.length,
        quizzes: allQuizzes,
        lastUpdatedAt: new Date().toISOString()
      };
    } catch (err) {
      adminQuizStatus = {
        ...adminQuizStatus,
        loaded: true,
        isLoading: false,
        error: err instanceof Error ? err.message : 'Gagal memuat status & riwayat kuis harian dari server.'
      };
    }
    renderAll();
  }

  function renderAdminScheduleTab() {
    if (!adminQuizStatus.loaded && !adminQuizStatus.isLoading && !adminQuizStatus.error && supabaseClient && state.currentUser?.role === 'admin') {
      fetchAdminQuizStatusFromSupabase();
    }

    const wibToday = getWibDateIso();
    const bankCount = Number(adminQuizStatus.questionBankCount || 0);
    const isBankReady = bankCount >= 10;
    const todayPkg = (adminQuizStatus.quizzes || []).find((q) => String(q.quiz_date).slice(0, 10) === wibToday) || null;

    let bodyHtml = '';
    if (adminQuizStatus.isLoading) {
      bodyHtml = `
        <div aria-busy="true" aria-label="Memuat status dan riwayat kuis harian" style="padding: 18px; background: var(--bg-subtle); border: 1px solid var(--border-color); border-radius: 10px;">
          <div style="font-weight: 700; font-size: 0.9rem; margin-bottom: 10px;">Memuat data asli dari database server...</div>
          <div class="skeleton-line" style="width: 60%; height: 18px; margin-bottom: 10px;"></div>
          <div class="skeleton-line" style="width: 100%; height: 42px; margin-bottom: 8px;"></div>
          <div class="skeleton-line" style="width: 100%; height: 42px;"></div>
        </div>
      `;
    } else if (adminQuizStatus.error) {
      bodyHtml = `
        <div role="alert" style="padding: 16px; background: var(--bg-subtle); border: 1px solid var(--accent-danger); border-radius: 10px;">
          <div style="font-weight: 800; color: var(--accent-danger); margin-bottom: 6px;">Gagal Memuat Data Status &amp; Riwayat Kuis Harian</div>
          <p style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 12px;">${escapeHtml(adminQuizStatus.error)}</p>
          <button type="button" class="btn btn-outline btn-sm" onclick="App.fetchAdminQuizStatusFromSupabase()">Coba Muat Ulang</button>
        </div>
      `;
    } else {
      const summaryHtml = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 18px;">
          <div style="background: var(--bg-subtle); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
            <div style="font-size: 0.74rem; color: var(--text-secondary);">Jumlah Bank Soal Kuis Harian</div>
            <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.35rem; font-weight: 800; margin-top: 2px;">${formatNum(bankCount)} Soal</div>
            <div style="margin-top: 6px;">
              <span class="badge ${isBankReady ? 'badge-emerald' : 'badge-danger'}">
                ${isBankReady ? 'SIAP (≥ 10 Soal)' : 'KURANG (< 10 Soal — Kuis Harian Ditolak)'}
              </span>
            </div>
          </div>

          <div style="background: var(--bg-subtle); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
            <div style="font-size: 0.74rem; color: var(--text-secondary);">Total Paket Harian Terbentuk</div>
            <div class="tabular-nums" style="font-family: var(--font-display); font-size: 1.35rem; font-weight: 800; margin-top: 2px;">${formatNum(adminQuizStatus.totalQuizzesCount)} Paket</div>
            <div style="font-size: 0.76rem; color: var(--text-secondary); margin-top: 6px;">Rotasi otomatis server pada 00:00 WIB</div>
          </div>

          <div style="background: var(--bg-subtle); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px;">
            <div style="font-size: 0.74rem; color: var(--text-secondary);">Status Paket Hari Ini (${escapeHtml(wibToday)} WIB)</div>
            <div style="font-weight: 800; font-size: 0.96rem; margin-top: 4px;">
              ${
                todayPkg
                  ? `<span class="badge badge-emerald">TERBENTUK (${formatNum(todayPkg.question_count)} Soal • ${formatNum(todayPkg.participant_count)} Peserta)</span>`
                  : `<span class="badge badge-monochrome">BELUM TERBENTUK (Menunggu Akses Pertama)</span>`
              }
            </div>
            <div style="font-size: 0.76rem; color: var(--text-secondary); margin-top: 6px;">
              ${todayPkg ? `Kode: ${escapeHtml(todayPkg.package_code)}` : 'Paket dibuat otomatis saat siswa pertama membuka kuis hari ini.'}
            </div>
          </div>
        </div>
      `;

      if (!adminQuizStatus.quizzes.length) {
        bodyHtml = `
          ${summaryHtml}
          <div style="padding: 20px; background: var(--bg-subtle); border: 1px dashed var(--border-strong); border-radius: 10px; text-align: center;">
            <div style="font-weight: 700; font-size: 0.94rem; margin-bottom: 4px;">Belum Ada Paket Kuis Harian di Database</div>
            <p style="font-size: 0.82rem; color: var(--text-secondary);">
              Paket harian akan otomatis dibentuk oleh server ketika bank soal memiliki minimal 10 soal dan ada pengguna yang membuka halaman Kuis Harian.
            </p>
          </div>
        `;
      } else {
        bodyHtml = `
          ${summaryHtml}
          <div class="accounting-table-wrap overflow-x-auto" tabindex="0" role="region" aria-label="Tabel Riwayat Paket Kuis Harian">
            <table class="journal-table tabular-nums">
              <thead>
                <tr>
                  <th scope="col">Tanggal (WIB)</th>
                  <th scope="col">Kode Paket</th>
                  <th scope="col">Judul Paket Kuis Harian</th>
                  <th scope="col">Durasi</th>
                  <th scope="col">Jumlah Soal</th>
                  <th scope="col">Jumlah Peserta</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                ${adminQuizStatus.quizzes
                  .map((d) => {
                    const isToday = String(d.quiz_date).slice(0, 10) === wibToday;
                    const badgeClass = isToday ? 'badge-emerald' : d.is_active ? 'badge-monochrome' : 'badge-amber';
                    const badgeLabel = isToday ? 'HARI INI' : d.is_active ? 'TERCATAT' : 'NONAKTIF';
                    return `
                      <tr>
                        <th scope="row" style="font-weight: 700;">${escapeHtml(d.quiz_date)}</th>
                        <td style="font-family: var(--font-mono); font-size: 0.8rem;">${escapeHtml(d.package_code)}</td>
                        <td>${escapeHtml(d.title)}</td>
                        <td>${formatQuizDurationLabel(d.duration_seconds)}</td>
                        <td>${formatNum(d.question_count)} Soal</td>
                        <td>${formatNum(d.participant_count)} Peserta</td>
                        <td><span class="badge ${badgeClass}">${badgeLabel}</span></td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        `;
      }
    }

    return `
      <div class="card" style="margin-bottom: 22px;">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
          <div>
            <span class="badge badge-emerald">STATUS &amp; RIWAYAT KUIS HARIAN (HANYA BACA)</span>
            <h2 style="font-size: 1.25rem; margin-top: 4px;">Status Bank Soal &amp; Riwayat Paket Kuis Harian</h2>
            <p style="font-size: 0.82rem; color: var(--text-secondary); margin-top: 2px;">
              Paket kuis harian dibentuk otomatis oleh server pada 00:00 WIB dari <code>question_bank</code> (prioritas soal belum pernah dipakai, lalu terlama tidak dipakai).
            </p>
          </div>
          <button type="button" class="btn btn-outline btn-sm" onclick="App.fetchAdminQuizStatusFromSupabase()">
            Muat Ulang Data
          </button>
        </div>

        ${bodyHtml}
      </div>
    `;
  }

  // TAB 3: MANAJEMEN BAB MATERI INTI (PDF & VIDEO PEMBAHASAN)
  function renderAdminModulesTab() {
    const orderedModules = getOrderedChapters();
    return `
      <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
          <div>
            <span class="badge badge-monochrome">MATERI INTI BERURUTAN PER BAB (BAB 1, BAB 2, DST.)</span>
            <h2 style="font-size: 1.25rem; margin-top: 4px;">Daftar Bab Materi Aktif (${orderedModules.length} Bab)</h2>
          </div>
          <button type="button" class="btn btn-primary" onclick="App.openAddModuleModal()">
            + Tambah Bab Materi Baru
          </button>
        </div>

        <div class="accounting-table-wrap overflow-x-auto" tabindex="0" role="region" aria-label="Daftar Bab Materi Inti">
          <table class="journal-table tabular-nums">
            <thead>
              <tr>
                <th>Urutan Bab</th>
                <th>Judul Inti Materi</th>
                <th>File Modul PDF</th>
                <th>YouTube ID &amp; Chapters</th>
                <th>Reward</th>
                <th>Aksi Admin</th>
              </tr>
            </thead>
            <tbody>
              ${
                orderedModules.length > 0
                  ? orderedModules
                      .map((m, idx) => {
                        const safePdfUrl = getSafeModulePdfUrl(m.pdf_url);
                        const pdfLabel = m.pdf_filename || extractPdfLabelFromUrl(safePdfUrl) || 'Buka PDF';
                        return `
                  <tr>
                    <td><span class="badge badge-monochrome tabular-nums">Bab ${m.chapter_order || idx + 1}</span></td>
                    <td style="font-weight: 700;">${escapeHtml(formatChapterTitle(m))}</td>
                    <td style="font-family: var(--font-mono); font-size: 0.78rem;">${
                      safePdfUrl
                        ? `<a href="${escapeHtml(safePdfUrl)}" target="_blank" rel="noopener noreferrer" style="color: var(--accent-emerald); text-decoration: underline;">${escapeHtml(pdfLabel)} ↗</a>`
                        : '<span style="color: var(--text-secondary);">Tidak ada PDF</span>'
                    }</td>
                    <td style="font-family: var(--font-mono); font-size: 0.78rem;">${
                      m.youtube_video_id
                        ? `ID: ${escapeHtml(m.youtube_video_id)}${Array.isArray(m.video_chapters) && m.video_chapters.length > 0 ? ` (${m.video_chapters.length} chapter)` : ''}`
                        : '–'
                    }</td>
                    <td style="font-weight: 800; color: var(--accent-amber);">+${m.xp_reward || 20} XP</td>
                    <td>
                      <button type="button" class="btn btn-subtle btn-sm" style="color: var(--accent-danger);" data-action="delete-module-admin" data-mod-id="${escapeHtml(m.id)}">
                        Hapus Bab
                      </button>
                    </td>
                  </tr>
                `;
                      })
                      .join('')
                  : `
                  <tr>
                    <td colspan="6" style="text-align: center; color: var(--text-secondary); padding: 20px;">
                      Belum ada bab materi yang dipublikasikan. Klik tombol <strong>+ Tambah Bab Materi Baru</strong> untuk mulai menyusun Bab 1, Bab 2, dan seterusnya.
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

  async function deleteModuleAdmin(modId) {
    if (!state.currentUser || state.currentUser.role !== 'admin' || !supabaseClient) {
      showToast('HTTP 403 Forbidden: Hanya Admin yang dapat menghapus bab materi.');
      return;
    }
    if (!modId) return;

    const targetMod = window.CLUB_AKL_DATA.learningModules.find((m) => m.id === modId);
    const label = targetMod ? formatChapterTitle(targetMod) : 'Bab Materi';

    const { error } = await supabaseClient.from('learning_modules').delete().eq('id', modId);
    if (error) {
      showToast(`HTTP 403 Forbidden (RLS): Gagal menghapus bab (${error.message}).`);
      return;
    }

    window.CLUB_AKL_DATA.learningModules = window.CLUB_AKL_DATA.learningModules.filter((m) => m.id !== modId);
    try {
      const offlineMap = JSON.parse(localStorage.getItem(OFFLINE_MODULES_KEY) || '{}');
      delete offlineMap[modId];
      localStorage.setItem(OFFLINE_MODULES_KEY, JSON.stringify(offlineMap));
    } catch (e) {}

    swrMemoryCache.delete('learning_modules_published');
    try {
      const swrAll = JSON.parse(localStorage.getItem(SWR_STORAGE_KEY) || '{}');
      delete swrAll.learning_modules_published;
      localStorage.setItem(SWR_STORAGE_KEY, JSON.stringify(swrAll));
    } catch (e) {}

    if (state.activeStudyModuleId === modId) {
      const remaining = getOrderedChapters();
      state.activeStudyModuleId = remaining[0]?.id || '';
    }
    saveState();
    renderAll();
    showToast(`"${label}" berhasil dihapus dari daftar bab aktif.`);
  }

  // TAB 4: PROTEKSI JALUR LOGIN ADMIN & DAFTAR SISWA TERAUTENTIKASI (PRD BAB 2.2)
  async function fetchAdminStudentsFromSupabase() {
    if (!supabaseClient || !state.currentUser || state.currentUser.role !== 'admin') return;
    isAdminStudentsLoading = true;
    renderAll();
    try {
      const { data, error } = await supabaseClient
        .from('users')
        .select('id, full_name, email, nis, grade, is_competition_team, is_onboarded, role')
        .eq('role', 'student')
        .order('full_name', { ascending: true });
      isAdminStudentsLoading = false;
      if (error) {
        showToast(`Gagal memuat daftar siswa (RLS): ${error.message}`);
        renderAll();
        return;
      }
      adminStudents = Array.isArray(data) ? data : [];
      renderAll();
    } catch (e) {
      isAdminStudentsLoading = false;
      renderAll();
    }
  }

  async function adminToggleCompetitionTeam(studentId, nextStatus) {
    if (!supabaseClient || !state.currentUser || state.currentUser.role !== 'admin') {
      showToast('HTTP 403 Forbidden: Hanya Admin yang dapat mengubah status Tim Lomba siswa.');
      return;
    }
    if (!studentId) return;

    try {
      const { data, error } = await supabaseClient.rpc('admin_set_competition_team', {
        p_user_id: studentId,
        p_is_competition_team: Boolean(nextStatus)
      });

      if (error || !data) {
        showToast(`Gagal memperbarui status Tim Lomba: ${error?.message || 'Ditolak server'}`);
        return;
      }

      const target = adminStudents.find((s) => s.id === studentId);
      if (target) {
        target.is_competition_team = Boolean(data.is_competition_team);
      }

      // Bersihkan cache SWR leaderboard agar filter Tim Lomba segera konsisten
      swrMemoryCache.forEach((_, k) => {
        if (k.startsWith('leaderboard_')) swrMemoryCache.delete(k);
      });
      try {
        const all = JSON.parse(localStorage.getItem(SWR_STORAGE_KEY) || '{}');
        Object.keys(all).forEach((k) => {
          if (k.startsWith('leaderboard_')) delete all[k];
        });
        localStorage.setItem(SWR_STORAGE_KEY, JSON.stringify(all));
      } catch (e) {}

      await fetchLeaderboardFromSupabase(true);
      renderAll();
      showToast(
        data.is_competition_team
          ? `${data.full_name} ditetapkan sebagai Anggota Tim Lomba (LKS/Olimpiade).`
          : `Status Tim Lomba untuk ${data.full_name} dicabut (kembali ke Siswa Reguler).`
      );
    } catch (e) {
      showToast('Gagal menghubungi server saat mengubah status Tim Lomba.');
    }
  }

  function renderAdminRbacTab() {
    const adminEmail = state.currentUser?.email || localStorage.getItem('club_akl_owner_admin_email') || 'Akun Google Admin Anda';
    const realStudents = adminStudents.length > 0 ? adminStudents : window.CLUB_AKL_DATA.leaderboardUsers || [];

    return `
      <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
          <div>
            <span class="badge badge-emerald">
              PROTEKSI JALUR LOGIN ADMIN TUNGGAL AKTIF
            </span>
            <h2 style="font-size: 1.25rem; margin-top: 4px;">Keamanan Akses Admin, Daftar Siswa &amp; Penetapan Tim Lomba</h2>
            <p style="font-size: 0.84rem; color: var(--text-secondary); margin-top: 2px;">
              Jalur Login Admin dikunci eksklusif untuk akun Google <strong>${escapeHtml(adminEmail)}</strong>. Status <strong>Tim Lomba (LKS/Olimpiade)</strong> hanya dapat diubah oleh Admin melalui RPC server terproteksi.
            </p>
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="btn btn-outline btn-sm" onclick="App.fetchAdminStudentsFromSupabase()">
              ${isAdminStudentsLoading ? 'Memuat Daftar Siswa...' : 'Muat Ulang Daftar Siswa'}
            </button>
            <button type="button" class="btn btn-danger btn-sm" onclick="App.openResetLeaderboardDialog()">
              Reset Papan Peringkat
            </button>
            <button type="button" class="btn btn-outline btn-sm" onclick="App.resetAllDemoData()">
              Reset Cache Lokal Browser
            </button>
          </div>
        </div>

        <div class="accounting-table-wrap overflow-x-auto" tabindex="0" role="region" aria-label="Tabel Daftar Akun dan Status Tim Lomba">
          <table class="journal-table">
            <thead>
              <tr>
                <th>Nama Pengguna</th>
                <th>Email Akun Google</th>
                <th>Jalur / Kelas</th>
                <th>Hak Akses (Role)</th>
                <th>Status Tim Lomba (Khusus Admin)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="font-weight: 800;">${escapeHtml(state.currentUser?.full_name || 'Admin Utama')}</td>
                <td style="font-family: var(--font-mono); font-size: 0.8rem;">${escapeHtml(adminEmail)}</td>
                <td>Pengelola Portal Club AKL</td>
                <td><span class="badge badge-amber">ADMIN UTAMA</span></td>
                <td><span class="badge badge-emerald">Terkunci Eksklusif (Pemilik)</span></td>
              </tr>
              ${
                realStudents.length > 0
                  ? realStudents
                      .map(
                        (s) => `
                  <tr>
                    <td style="font-weight: 700;">${escapeHtml(s.full_name)}</td>
                    <td style="font-family: var(--font-mono); font-size: 0.8rem;">${escapeHtml(s.email || 'Terautentikasi via Google')}</td>
                    <td>Kelas ${escapeHtml(s.grade || 'X')} ${s.is_competition_team ? '• Tim Lomba' : '• Reguler'}</td>
                    <td><span class="badge badge-monochrome">SISWA</span></td>
                    <td>
                      <button
                        type="button"
                        class="btn ${s.is_competition_team ? 'btn-amber' : 'btn-outline'} btn-sm"
                        data-action="toggle-competition-team"
                        data-student-id="${escapeHtml(s.id)}"
                        data-next-team="${s.is_competition_team ? 'false' : 'true'}"
                      >
                        ${s.is_competition_team ? '✓ Tim Lomba (Cabut)' : '+ Tetapkan Tim Lomba'}
                      </button>
                    </td>
                  </tr>
                `
                      )
                      .join('')
                  : `
                  <tr>
                    <td colspan="5" style="text-align: center; color: var(--text-secondary); padding: 18px;">
                      Belum ada siswa yang terdaftar. Daftar siswa akan muncul di sini setelah siswa login melalui Jalur Siswa.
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

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); gap: 18px;">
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
        <div class="accounting-table-wrap overflow-x-auto" tabindex="0" role="region" aria-label="Tabel Jurnal Akuntansi">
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
      supabaseUrl: cfg.SUPABASE_URL || 'https://wzcskgqsxgpcqddvaule.supabase.co',
      supabaseAnonKey: cfg.SUPABASE_ANON_KEY || 'sb_publishable_t5eqi3kHFMPPibr2M2qLCA_ARVrWqyw',
      googleClientId: cfg.GOOGLE_CLIENT_ID || '181275742183-o2um5iuje9cullf1sdn3j2unacl5ilev.apps.googleusercontent.com',
      adminEmails,
      allowedDomains: cfg.ALLOWED_EMAIL_DOMAINS || []
    };
  }

  function initRealGoogleAndSupabaseAuth() {
    const cfg = getAuthConfig();

    // 1. Inisialisasi Supabase Client & pulihkan sesi JWT terverifikasi server (auth.uid())
    if (cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase) {
      try {
        supabaseClient = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
        syncServerClock();
        setInterval(syncServerClock, 5 * 60 * 1000);
        supabaseClient.auth.getSession().then(async ({ data }) => {
          if (data && data.session && data.session.user) {
            await loadAuthoritativeUserProfile(data.session.user);
            fetchModulesFromSupabase();
            fetchLeaderboardFromSupabase();
            fetchDailyQuizStateFromServer(false);
          } else if (state.currentUser) {
            // Tidak ada JWT aktif di Supabase -> bersihkan state lokal agar tidak bocor
            state.currentUser = null;
            state.currentView = 'beranda';
            saveState();
            renderAll();
          }
        });
      } catch (e) {}
    }

    // 2. Inisialisasi Google Identity Services (GIS — kompatibel dengan async/defer)
    const initGis = () => {
      if (cfg.googleClientId && window.google && window.google.accounts && window.google.accounts.id) {
        try {
          window.google.accounts.id.initialize({
            client_id: cfg.googleClientId,
            callback: handleGoogleJwtCredentialResponse
          });
        } catch (e) {}
      }
    };
    initGis();
    window.addEventListener('load', initGis, { once: true });
  }

  async function fetchModulesFromSupabase(force = false) {
    if (!supabaseClient) return;
    const applyModulesRows = (data) => {
      if (!Array.isArray(data)) return;
      const mappedList = data
        .map((row) => {
          const safePdfUrl = getSafeModulePdfUrl(row.pdf_url);
          const rawPdfName = String(row.pdf_filename || '').trim();
          const safePdfFilename = safePdfUrl
            ? (rawPdfName && rawPdfName !== 'Modul_AKL.pdf' ? rawPdfName : extractPdfLabelFromUrl(safePdfUrl))
            : '';
          return {
            id: row.id,
            topic_id: row.topic_id || row.id,
            track: row.track || 'kelas_x',
            track_label: row.track_label || `Bab ${row.chapter_order || 1}`,
            chapter_order: Number(row.chapter_order) || 1,
            title: row.title,
            description: row.description,
            pdf_filename: safePdfFilename,
            pdf_url: safePdfUrl,
            youtube_video_id: extractSafeYouTubeId(row.youtube_url || row.youtube_video_id) || row.youtube_video_id,
            youtube_url: row.youtube_url || '',
            content_markdown: row.content_markdown || '',
            video_title: row.title,
            xp_reward: row.xp_reward || 20,
            video_chapters: Array.isArray(row.video_chapters) ? row.video_chapters : [],
            pdf_content: row.pdf_content || null
          };
        })
        .sort((a, b) => a.chapter_order - b.chapter_order);

      window.CLUB_AKL_DATA.learningModules = mappedList;

      // Sinkronkan cache offline hanya untuk bab yang masih aktif di server
      try {
        const validIds = new Set(mappedList.map((m) => m.id));
        const offlineMap = JSON.parse(localStorage.getItem(OFFLINE_MODULES_KEY) || '{}');
        Object.keys(offlineMap).forEach((k) => {
          if (!validIds.has(k)) delete offlineMap[k];
        });
        localStorage.setItem(OFFLINE_MODULES_KEY, JSON.stringify(offlineMap));
      } catch (e) {}

      isModulesLoading = false;
      renderAll();
    };

    isModulesLoading = true;
    await fetchWithSwr(
      'learning_modules_published',
      async () => {
        const { data, error } = await supabaseClient
          .from('learning_modules')
          .select('*')
          .eq('is_published', true)
          .order('chapter_order', { ascending: true });
        return !error && Array.isArray(data) ? data : null;
      },
      {
        staleTimeMs: 60000,
        force,
        onData: (rows) => applyModulesRows(rows)
      }
    );
    isModulesLoading = false;
  }

  async function fetchLeaderboardFromSupabase(force = false) {
    if (!supabaseClient || !state.currentUser) return;
    const period = state.leaderboardPeriod || 'weekly';
    const cls = state.leaderboardClassFilter || 'ALL';
    const swrKey = `leaderboard_${period}_${cls}`;

    if (!readSwrEntry(swrKey) && window.CLUB_AKL_DATA.leaderboardUsers.length === 0) {
      isLeaderboardLoading = true;
      renderAll();
    }

    await fetchWithSwr(
      swrKey,
      async () => {
        const { data, error } = await supabaseClient.rpc('get_leaderboard', {
          p_period: period,
          p_class_filter: cls
        });
        return !error && Array.isArray(data) ? data : null;
      },
      {
        staleTimeMs: 45000,
        force,
        onData: (rows) => {
          if (Array.isArray(rows)) {
            window.CLUB_AKL_DATA.leaderboardUsers = rows;
            isLeaderboardLoading = false;
            renderAll();
          }
        }
      }
    );
    isLeaderboardLoading = false;
  }

  async function syncCurrentUserToSupabase() {
    // Hanya kolom profil onboarding non-privileged yang diizinkan di-UPDATE oleh siswa.
    // Kolom XP/Streak/Role/is_competition_team dikunci di server!
    if (!supabaseClient || !state.currentUser || !state.currentUser.id) return false;
    try {
      const u = state.currentUser;
      const { error } = await supabaseClient
        .from('users')
        .update({
          full_name: u.full_name,
          nis: u.nis || '',
          grade: ['X', 'XI', 'XII'].includes(u.grade) ? u.grade : 'X',
          is_onboarded: Boolean(u.is_onboarded)
        })
        .eq('id', u.id);
      if (error) {
        showToast(`Gagal menyimpan profil ke server: ${error.message}`);
        return false;
      }
      await fetchLeaderboardFromSupabase(true);
      return true;
    } catch (e) {
      showToast('Koneksi gagal saat menyimpan profil ke server.');
      return false;
    }
  }

  async function loadAuthoritativeUserProfile(authUser, loginIntent = null) {
    if (!supabaseClient || !authUser) return;
    const cleanEmail = String(authUser.email || '').toLowerCase().trim();
    const { data: dbUser, error } = await supabaseClient
      .from('users')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (error || !dbUser) {
      showToast('Gagal memuat profil pengguna dari server database.');
      return;
    }

    if (loginIntent === 'admin' && dbUser.role !== 'admin') {
      await supabaseClient.auth.signOut();
      state.currentUser = null;
      state.currentView = 'beranda';
      updateBrowserUrlForView('beranda', true);
      saveState();
      renderAll();
      openAdminDeniedModal(cleanEmail);
      return;
    }

    state.currentUser = {
      id: dbUser.id,
      google_id: dbUser.google_id || authUser.id,
      email: dbUser.email || cleanEmail,
      full_name: dbUser.full_name || cleanEmail.split('@')[0],
      nis: dbUser.nis || '',
      role: dbUser.role === 'admin' ? 'admin' : 'student',
      grade: dbUser.grade || 'X',
      is_competition_team: Boolean(dbUser.is_competition_team),
      total_xp: Number(dbUser.total_xp || 0),
      weekly_xp: Number(dbUser.weekly_xp || 0),
      current_streak: Number(dbUser.current_streak || 0),
      longest_streak: Number(dbUser.longest_streak || 0),
      streak_freezes: Number(dbUser.streak_freezes || 0),
      last_quiz_date: dbUser.last_quiz_date || null,
      avg_duration_sec: Number(dbUser.avg_duration_sec || 0),
      is_onboarded: Boolean(dbUser.is_onboarded)
    };

      // Ambil daftar modul yang telah diselesaikan dari database (tabel user_module_progress)
      try {
        const { data: compRows } = await supabaseClient
          .from('user_module_progress')
          .select('module_slug')
          .eq('user_id', dbUser.id);
        if (Array.isArray(compRows)) {
          state.completedModuleIds = compRows.map((r) => String(r.module_slug));
        }
      } catch (e) {}

    if (loginIntent === 'admin' && state.currentUser.role === 'admin') {
      state.currentView = 'admin';
      updateBrowserUrlForView('admin', true);
    } else if (state.currentView === 'admin' && state.currentUser.role !== 'admin') {
      state.currentView = 'beranda';
      updateBrowserUrlForView('beranda', true);
    }

    closeModal();
    saveState();
    syncRouteFromLocation();
    if (state.currentView === 'admin' && state.currentUser.role === 'admin') {
      if (state.adminTab === 'rbac') fetchAdminStudentsFromSupabase();
      if (state.adminTab === 'schedule') fetchAdminQuizStatusFromSupabase();
    }
    renderAll();

    if (state.currentUser.role === 'student' && !state.currentUser.is_onboarded) {
      openOnboardingModal();
    } else if (loginIntent) {
      showToast(`Login Berhasil (${getRoleLabel(state.currentUser.role)}): ${state.currentUser.full_name}`);
    }
  }

  async function exchangeGoogleTokenForSupabaseSession({ accessToken = '', idToken = '', loginIntent = 'student' }) {
    const cfg = getAuthConfig();
    if (!supabaseClient) return;

    try {
      const res = await fetch(`${cfg.supabaseUrl}/functions/v1/google-auth-exchange`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.supabaseAnonKey
        },
        body: JSON.stringify({
          access_token: accessToken,
          id_token: idToken,
          login_intent: loginIntent
        })
      });

      const body = await res.json().catch(() => ({}));
      if (res.status === 403) {
        localStorage.removeItem('club_akl_login_intent');
        state.currentUser = null;
        state.currentView = 'beranda';
        updateBrowserUrlForView('beranda', true);
        saveState();
        renderAll();
        openAdminDeniedModal(body.email || 'Akun Non-Admin');
        return;
      }

      if (!res.ok || !body.token_hash) {
        showToast(body.message || 'Gagal menukar token Google ke sesi server Supabase.');
        return;
      }

      const { data: otpData, error: otpErr } = await supabaseClient.auth.verifyOtp({
        token_hash: body.token_hash,
        type: 'email'
      });

      if (otpErr || !otpData?.session?.user) {
        showToast(otpErr?.message || 'Gagal memverifikasi sesi JWT Supabase.');
        return;
      }

      await loadAuthoritativeUserProfile(otpData.session.user, loginIntent);
      fetchModulesFromSupabase();
      fetchLeaderboardFromSupabase();
      fetchDailyQuizStateFromServer(false);
    } catch (err) {
      showToast('Gagal menghubungi server autentikasi Club AKL.');
    }
  }

  function handleGoogleJwtCredentialResponse(response) {
    if (!response || !response.credential) {
      showToast('Gagal memverifikasi token Google OAuth.');
      return;
    }
    const loginIntent = localStorage.getItem('club_akl_login_intent') || 'student';
    exchangeGoogleTokenForSupabaseSession({
      idToken: response.credential,
      loginIntent
    });
  }

  async function triggerRealSupabaseGoogleOAuth(intent = 'student') {
    const selectedIntent = intent === 'admin' ? 'admin' : 'student';
    localStorage.setItem('club_akl_login_intent', selectedIntent);

    const cfg = getAuthConfig();

    // 1. Gunakan Google Identity Services OAuth 2.0 Pop-up -> ditukar di server Edge Function menjadi JWT Supabase
    if (cfg.googleClientId && window.google && window.google.accounts && window.google.accounts.oauth2) {
      try {
        const tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: cfg.googleClientId,
          scope: 'openid email profile',
          prompt: 'select_account',
          callback: async (tokenResponse) => {
            if (tokenResponse && tokenResponse.access_token) {
              await exchangeGoogleTokenForSupabaseSession({
                accessToken: tokenResponse.access_token,
                loginIntent: selectedIntent
              });
            }
          }
        });
        tokenClient.requestAccessToken();
        return;
      } catch (e) {}
    }

    // 2. Fallback Supabase Google OAuth Redirect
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
      if (error) showToast(`Supabase OAuth Error: ${error.message}`);
      return;
    }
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
                <div style="font-size: 0.76rem; color: var(--text-secondary);">FR-AUTH-01 • Login Akun Google</div>
              </div>
            </div>
            <button type="button" class="btn btn-subtle btn-sm" onclick="App.closeModal()">✕</button>
          </div>

          ${
            reasonText
              ? `<div style="background: var(--accent-amber-bg); border: 1px solid var(--accent-amber-border); color: var(--accent-amber); padding: 10px 12px; border-radius: 8px; font-size: 0.82rem; font-weight: 600; margin-bottom: 14px;">${escapeHtml(reasonText)}</div>`
              : ''
          }

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(265px, 1fr)); gap: 14px; margin-top: 8px;">
            <!-- JALUR 1: LOGIN SISWA -->
            <div style="background: var(--bg-subtle); border: 2px solid ${!isFocusAdmin ? 'var(--accent-emerald)' : 'var(--border-color)'}; border-radius: 12px; padding: 18px; display: flex; flex-direction: column; justify-content: space-between;">
              <div>
                <span class="badge badge-emerald" style="margin-bottom: 8px;">JALUR 1 • UNTUK SELURUH MURID</span>
                <h3 style="font-size: 1.08rem; margin-bottom: 6px;">Login Siswa AKL</h3>
                <p style="font-size: 0.82rem; color: var(--text-secondary); line-height: 1.5; margin-bottom: 16px;">
                  Masuk menggunakan akun Google pribadi atau sekolah (<code>@gmail.com</code> / <code>@belajar.id</code>) untuk mengakses Modul PDF, Video Pembahasan, Kuis Harian, dan Leaderboard.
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
                <h3 style="font-size: 1.08rem; margin-bottom: 6px;">Login Admin Utama</h3>
                <p style="font-size: 0.82rem; color: var(--text-secondary); line-height: 1.5; margin-bottom: 16px;">
                  Khusus pengelola utama untuk mengelola Bank Soal, Kalender Kuis Harian, dan Modul PDF. <strong>Akun siswa tidak diperbolehkan masuk melalui jalur ini.</strong>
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
            AKSES JALUR ADMIN DITOLAK
          </span>
          <h3 style="font-size: 1.25rem; margin-bottom: 8px;">Akun Google Ini Tidak Diizinkan Masuk sebagai Admin</h3>
          <p style="font-size: 0.88rem; color: var(--text-secondary); line-height: 1.55; margin-bottom: 16px;">
            Akun <strong>${escapeHtml(attemptedEmail)}</strong> bukan akun Admin utama Portal Club AKL. Sesuai kebijakan keamanan, hanya 1 akun Google Admin utama yang diperbolehkan masuk melalui Jalur Admin.
          </p>
          <div style="display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap;">
            <button type="button" class="btn btn-outline" onclick="App.closeModal()">Tutup</button>
            <button type="button" class="btn btn-emerald" onclick="App.closeModal(); App.triggerRealSupabaseGoogleOAuth('student');">
              Masuk Melalui Jalur Login Siswa →
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function openGoogleSetupWizardModal() {}
  function saveGoogleOAuthConfig() {}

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
            Data ini digunakan untuk menyesuaikan kurikulum kelas (Kelas X, XI, XII, atau Tim Lomba) serta filter papan peringkat Leaderboard.
          </p>

          <form onsubmit="App.submitOnboardingForm(event)" style="display: flex; flex-direction: column; gap: 14px;">
            <div>
              <label class="form-label" for="onb-name">(a) Nama Lengkap Sesuai Absen:</label>
              <input type="text" id="onb-name" class="form-input" required value="${escapeHtml(u.full_name)}" placeholder="Masukkan nama lengkap Anda" />
            </div>

            <div class="form-grid-2" style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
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
              <label class="form-label">(c) Status Keanggotaan Club AKL:</label>
              <div style="background: var(--bg-subtle); border: 1px solid var(--border-color); border-radius: 10px; padding: 10px 12px; font-size: 0.84rem;">
                <div style="font-weight: 700; margin-bottom: 2px;">
                  ${u.is_competition_team ? 'Anggota Tim Lomba (Delegasi LKS & Olimpiade Akuntansi)' : 'Siswa Reguler (Persiapan Ujian Sekolah & Kompetensi AKL)'}
                </div>
                <div style="font-size: 0.76rem; color: var(--text-secondary);">
                  Penetapan status <strong>Tim Lomba (LKS/Olimpiade)</strong> diverifikasi &amp; diatur langsung oleh Pengajar/Admin Club AKL.
                </div>
              </div>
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

  async function submitOnboardingForm(e) {
    e.preventDefault();
    if (!state.currentUser) return;
    const name = document.getElementById('onb-name').value.trim();
    const grade = document.getElementById('onb-grade').value;
    const nis = document.getElementById('onb-nis').value.trim();

    const prevSnapshot = {
      full_name: state.currentUser.full_name,
      grade: state.currentUser.grade,
      nis: state.currentUser.nis,
      is_onboarded: state.currentUser.is_onboarded
    };

    state.currentUser.full_name = name || state.currentUser.full_name || 'Siswa Club AKL';
    state.currentUser.grade = grade;
    state.currentUser.nis = nis;
    state.currentUser.is_onboarded = true;

    const synced = await syncCurrentUserToSupabase();
    if (!synced) {
      Object.assign(state.currentUser, prevSnapshot);
      renderAll();
      return;
    }

    state.selectedTrack = state.currentUser.is_competition_team ? 'lomba' : `kelas_${grade.toLowerCase()}`;
    closeModal();
    saveState();
    renderAll();
    showToast(`Onboarding selesai! Profil ${state.currentUser.full_name} (Kelas ${grade}) tersimpan.`);
  }

  function confirmSubmitQuizModal() {
    const questions = getActiveQuizQuestions();
    const answeredCount = countValidPackageAnswers(questions, state.quizSession.answers);
    const unanswered = Math.max(0, questions.length - answeredCount);
    const root = document.getElementById('modal-root');
    if (!root) return;

    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <h3 style="font-size: 1.25rem; margin-bottom: 8px;">Kumpulkan Jawaban Kuis Harian Sekarang?</h3>
          <p style="font-size: 0.9rem; color: var(--text-secondary); margin-bottom: 12px;">
            Anda telah menjawab <strong class="tabular-nums">${answeredCount} dari ${questions.length} soal</strong>.
            ${unanswered === 0 ? 'Seluruh soal sudah terjawab lengkap (<strong>Streak +1 akan dihitung</strong>).' : ''}
          </p>
          ${
            unanswered > 0
              ? `
            <div style="background: rgba(220, 38, 38, 0.08); border: 1px solid var(--accent-danger); border-radius: 10px; padding: 12px 14px; margin-bottom: 14px; font-size: 0.85rem; line-height: 1.55;">
              <div style="font-weight: 800; color: var(--accent-danger); margin-bottom: 4px;">
                ⚠ Peringatan: Masih ada ${unanswered} soal belum terjawab!
              </div>
              <div style="color: var(--text-primary);">
                Jika Anda mengumpulkan sekarang, <strong>Daily Streak hari ini TIDAK akan dihitung</strong> (streak hanya dihitung jika SEMUA soal paket terjawab valid A–E).
                ${answeredCount === 0 ? ' Selain itu, karena belum ada jawaban valid, <strong>XP yang diperoleh adalah 0 XP</strong>.' : ''}
                Percobaan tetap terkunci dan tidak dapat diulang hari ini.
              </div>
            </div>
          `
              : ''
          }
          <p style="font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 16px;">
            Sesuai aturan <strong>Single Official Attempt (FR-QUIZ-04)</strong>, jawaban resmi hanya dapat dikirim 1 kali per hari WIB.
          </p>
          <div style="display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap;">
            <button type="button" class="btn btn-outline" onclick="App.closeModal()">Periksa Kembali</button>
            <button type="button" class="btn ${unanswered > 0 ? 'btn-danger' : 'btn-emerald'}" onclick="App.closeModal(); App.submitDailyQuiz(false);">
              ${unanswered > 0 ? 'Tetap Kumpulkan (Tanpa Streak)' : 'Ya, Kumpulkan &amp; Buka Pembahasan'}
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
          <span class="badge badge-emerald" style="margin-bottom: 8px;">LAMPIRAN TABEL AKUNTANSI</span>
          <h3 style="font-size: 1.2rem; margin-bottom: 6px;">Sisipkan Tabel Neraca / Bukti Transaksi pada Soal #${stagingIdx + 1}</h3>
          <p style="font-size: 0.84rem; color: var(--text-secondary); margin-bottom: 14px;">
            Jika soal membutuhkan tabel laporan keuangan atau cuplikan neraca, Anda dapat menyisipkan struktur tabel secara presisi:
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
            <button type="button" class="btn btn-primary" data-action="save-attached-table" data-staging-idx="${stagingIdx}">
              Pasang Tabel ke Soal #${stagingIdx + 1}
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
    showToast(`Tabel "${title}" berhasil dilampirkan pada Soal #${stagingIdx + 1}.`);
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
              <span class="badge badge-emerald">STRUCTURED JSON OUTPUT</span>
              <h3 style="font-size: 1.15rem; margin-top: 4px;">Skema JSON Soal Terstruktur</h3>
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
    const nextOrder = getOrderedChapters().length + 1;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel modal-xl" style="max-width: 720px;" onclick="event.stopPropagation()">
          <span class="badge badge-emerald" style="margin-bottom: 6px;">MATERI INTI BERURUTAN PER BAB</span>
          <h3 style="font-size: 1.2rem; margin-bottom: 12px;">Tambah Bab Materi Baru (Bab 1, Bab 2, dst. • Markdown + PDF + Video)</h3>
          <form onsubmit="App.submitNewModuleForm(event)" style="display: flex; flex-direction: column; gap: 12px;">
            <div class="form-grid-2" style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
              <div>
                <label class="form-label" for="new-mod-order">Urutan Bab Materi (Bab ke-):</label>
                <input type="number" id="new-mod-order" class="form-input tabular-nums" min="1" max="99" value="${nextOrder}" required />
              </div>
              <div>
                <label class="form-label" for="new-mod-topic-id">Kode Topik Latihan Terhubung (topic_id):</label>
                <input type="text" id="new-mod-topic-id" class="form-input" placeholder="Contoh: bab-${nextOrder}" value="bab-${nextOrder}" required />
              </div>
            </div>

            <div>
              <label class="form-label" for="new-mod-title">Judul Inti Bab Materi:</label>
              <input type="text" id="new-mod-title" class="form-input" required placeholder="Contoh: Bab ${nextOrder}: Persamaan Dasar Akuntansi &amp; Analisis Transaksi" />
            </div>

            <div>
              <label class="form-label" for="new-mod-desc">Deskripsi Ringkas:</label>
              <textarea id="new-mod-desc" class="form-textarea" rows="2" required placeholder="Ringkasan kompetensi bab..."></textarea>
            </div>

            <div style="background: var(--bg-subtle); border: 1px dashed var(--border-strong); padding: 12px; border-radius: 10px;">
              <label class="form-label" for="new-mod-doc-extract">Ekstrak Teks Dokumen (.docx / .pdf / .md / .txt) ke Markdown:</label>
              <input type="file" id="new-mod-doc-extract" accept=".docx,.pdf,.md,.txt" class="form-input" onchange="App.handleModuleDocUpload(event)" aria-describedby="new-mod-doc-help" />
              <div id="new-mod-doc-help" style="font-size: 0.76rem; color: var(--text-secondary); margin-top: 6px;">
                Hanya mengekstrak teks ke kolom Markdown di bawah. File dokumen tidak diunggah ke server.
              </div>
            </div>

            <div>
              <label class="form-label" for="new-mod-markdown">Konten Utama Mobile-First (Markdown &amp; Tabel Jurnal Pipa |):</label>
              <textarea id="new-mod-markdown" class="form-textarea" rows="6" style="font-family: var(--font-mono); font-size: 0.82rem;" required>## Ringkasan Konsep Inti
Setiap transaksi dicatat berpasangan dengan nilai Debit sama dengan Kredit.

| Tanggal | Nama Akun | Ref | Debit (Rp) | Kredit (Rp) |
|---|---|---|---|---|
| 01 Nov | Kas di Bank | 1-110 | 25.000.000 | — |
| 01 Nov | Modal Usaha | 3-110 | — | 25.000.000 |</textarea>
            </div>

            <div class="form-grid-2" style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
              <div>
                <label class="form-label" for="new-mod-pdf">Tautan File PDF Asli (Opsional):</label>
                <input type="url" id="new-mod-pdf" name="pdf_url" class="form-input" value="" placeholder="https://.../modul.pdf" autocorrect="off" autocapitalize="none" spellcheck="false" aria-describedby="new-mod-pdf-help" />
                <div id="new-mod-pdf-help" style="font-size: 0.74rem; color: var(--text-secondary); margin-top: 4px;">
                  Kosongkan jika tidak ada PDF asli (tombol unduh disembunyikan). Wajib tautan <code>https://</code>.
                </div>
              </div>
              <div>
                <label class="form-label" for="new-mod-yt">URL / ID YouTube Unlisted (Bukan .mp4):</label>
                <input type="text" id="new-mod-yt" class="form-input" value="" placeholder="https://youtu.be/... atau ID video YouTube (11 karakter)" autocorrect="off" autocapitalize="none" spellcheck="false" required />
              </div>
            </div>
            <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 8px;">
              <button type="button" class="btn btn-outline" onclick="App.closeModal()">Batal</button>
              <button type="submit" class="btn btn-primary">Simpan &amp; Publikasikan Bab ${nextOrder}</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  async function handleModuleDocUpload(event) {
    const file = event?.target?.files?.[0];
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'mp4') {
      showToast('File .mp4 mentah ditolak! Gunakan tautan YouTube Unlisted.');
      event.target.value = '';
      return;
    }

    try {
      let extracted = '';
      if (ext === 'pdf') {
        const buf = await file.arrayBuffer();
        extracted = await extractTextFromPdfBuffer(buf);
      } else if (ext === 'docx' && window.mammoth) {
        const buf = await file.arrayBuffer();
        const res = await window.mammoth.extractRawText({ arrayBuffer: buf });
        extracted = res.value || '';
      } else {
        extracted = await file.text();
      }

      const mdEl = document.getElementById('new-mod-markdown');
      if (mdEl && extracted.trim()) {
        mdEl.value = `## ${file.name.replace(/\.[^.]+$/, '')}\n\n${extracted.trim()}`;
      }
      showToast(`Teks dari "${file.name}" diekstrak ke Markdown (file tidak diunggah ke server).`);
    } catch (err) {
      showToast('Gagal mengekstrak teks dokumen modul.');
    }
  }

  async function submitNewModuleForm(e) {
    e.preventDefault();
    if (!state.currentUser || state.currentUser.role !== 'admin' || !supabaseClient) {
      showToast('HTTP 403 Forbidden: Hanya akun Admin yang dapat menambahkan bab materi.');
      return;
    }

    const chapterOrder = Math.max(
      1,
      parseInt(document.getElementById('new-mod-order')?.value, 10) || getOrderedChapters().length + 1
    );
    const topicId = document.getElementById('new-mod-topic-id').value.trim();
    const rawTitle = document.getElementById('new-mod-title').value.trim();
    const title = /^bab\s*\d+/i.test(rawTitle) ? rawTitle : `Bab ${chapterOrder}: ${rawTitle}`;
    const desc = document.getElementById('new-mod-desc').value.trim();
    const contentMarkdown = document.getElementById('new-mod-markdown').value.trim();
    const pdfInputEl = document.getElementById('new-mod-pdf');
    const rawPdfUrl = pdfInputEl ? pdfInputEl.value.trim() : '';
    const rawYt = document.getElementById('new-mod-yt').value.trim();

    if (/\.mp4($|\?)/i.test(rawYt) || /\.mp4($|\?)/i.test(rawPdfUrl)) {
      showToast('Ditolak: Penyimpanan file video .mp4 statis dilarang (03-mobile-accounting-ui.md). Gunakan YouTube Unlisted.');
      return;
    }

    let safePdfUrl = '';
    if (rawPdfUrl) {
      safePdfUrl = getSafeModulePdfUrl(rawPdfUrl);
      if (!safePdfUrl) {
        if (pdfInputEl) {
          if (typeof pdfInputEl.setAttribute === 'function') pdfInputEl.setAttribute('aria-invalid', 'true');
          if (typeof pdfInputEl.focus === 'function') pdfInputEl.focus();
        }
        showToast('Tautan PDF tidak valid. Masukkan URL https:// yang valid atau kosongkan jika modul tidak memiliki PDF asli.');
        return;
      }
    }
    if (pdfInputEl && typeof pdfInputEl.removeAttribute === 'function') {
      pdfInputEl.removeAttribute('aria-invalid');
    }

    const safeYtId = extractSafeYouTubeId(rawYt);
    if (!safeYtId) {
      showToast('URL atau ID Video YouTube tidak valid. Masukkan tautan YouTube atau ID video 11 karakter.');
      return;
    }

    const track = 'kelas_x';
    const chapterLabel = `Bab ${chapterOrder}`;
    const youtubeEmbedUrl = `https://www.youtube-nocookie.com/embed/${safeYtId}`;
    const safePdfFilename = safePdfUrl ? extractPdfLabelFromUrl(safePdfUrl) : '';

    const { data: insertedRow, error } = await supabaseClient
      .from('learning_modules')
      .insert({
        topic_id: topicId || `bab-${chapterOrder}`,
        title,
        description: desc,
        track,
        track_label: chapterLabel,
        chapter_order: chapterOrder,
        content_markdown: contentMarkdown,
        pdf_filename: safePdfFilename,
        pdf_url: safePdfUrl || null,
        youtube_video_id: safeYtId,
        youtube_url: youtubeEmbedUrl,
        video_chapters: [],
        xp_reward: 20,
        is_published: true,
        created_by: state.currentUser.id
      })
      .select('*')
      .single();

    if (error) {
      showToast(`HTTP 403 Forbidden (RLS): Gagal menyimpan bab materi (${error.message}).`);
      return;
    }

    const insertedSafePdfUrl = getSafeModulePdfUrl(insertedRow.pdf_url);
    const newMod = {
      id: insertedRow.id,
      topic_id: insertedRow.topic_id || insertedRow.id,
      track,
      track_label: chapterLabel,
      chapter_order: Number(insertedRow.chapter_order) || chapterOrder,
      title: insertedRow.title,
      description: insertedRow.description,
      content_markdown: insertedRow.content_markdown,
      pdf_filename: insertedSafePdfUrl ? (insertedRow.pdf_filename || safePdfFilename) : '',
      pdf_url: insertedSafePdfUrl,
      youtube_video_id: safeYtId,
      youtube_url: youtubeEmbedUrl,
      video_title: insertedRow.title,
      xp_reward: insertedRow.xp_reward,
      video_chapters: Array.isArray(insertedRow.video_chapters) ? insertedRow.video_chapters : [],
      pdf_content: null
    };

    window.CLUB_AKL_DATA.learningModules.push(newMod);
    window.CLUB_AKL_DATA.learningModules.sort((a, b) => (Number(a.chapter_order) || 1) - (Number(b.chapter_order) || 1));
    state.activeStudyModuleId = newMod.id;

    swrMemoryCache.delete('learning_modules_published');
    try {
      const swrAll = JSON.parse(localStorage.getItem(SWR_STORAGE_KEY) || '{}');
      delete swrAll.learning_modules_published;
      localStorage.setItem(SWR_STORAGE_KEY, JSON.stringify(swrAll));
    } catch (e) {}

    closeModal();
    saveState();
    renderAll();
    showToast(`"${title}" berhasil dipublikasikan ke daftar materi inti.`);
  }

  function openAdminAccessPromptModal() {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="App.closeModal()">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <span class="badge" style="background: rgba(220, 38, 38, 0.12); color: var(--accent-danger); border: 1px solid var(--accent-danger); margin-bottom: 8px;">
            AKSES ADMIN DITOLAK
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
                <span class="badge badge-emerald tabular-nums">Streak ${getEffectiveActiveStreak(u)} Hari</span>
                <span class="badge badge-amber tabular-nums">${formatNum(u.total_xp || 0)} XP</span>
              `
                  : `<span class="badge badge-emerald">Akses Penuh Admin CMS</span>`
              }
            </div>
          </div>

          <div style="display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
            ${
              !isAdminUser
                ? `<button type="button" class="btn btn-outline btn-sm" onclick="App.closeModal(); App.openOnboardingModal();">Edit Data Profil (Kelas / NIS)</button>`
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
          <span class="badge badge-emerald" style="margin-bottom: 8px;">PROGRESSIVE WEB APP</span>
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
    const span = document.createElement('span');
    span.textContent = String(msg ?? '');
    item.appendChild(span);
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
    openChapterFromProgress,
    selectMateriTrack,
    openModuleWorkspace,
    setStudyModeTab,
    jumpToVideoChapter,
    getSafeModulePdfUrl,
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
    openResetLeaderboardDialog,
    setAdminTab,
    loadSampleParserBatch,
    handleAdminFileUpload,
    addManualStagingQuestion,
    removeStagingQuestion,
    clearStagingQuestions,
    setStagingTargetBank,
    updateStagingField,
    updateStagingOption,
    parseRawDocumentTextToQuestions,
    validateStagingQuestionsForPublish,
    getEffectiveActiveStreak,
    publishStagingToQuestionBank,
    fetchAdminQuizStatusFromSupabase,
    formatQuizDurationLabel,
    deleteModuleAdmin,
    fetchAdminStudentsFromSupabase,
    adminToggleCompetitionTeam,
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
    handleModuleDocUpload,
    submitNewModuleForm,
    startTopicPracticeQuiz,
    selectTopicPracticeOption,
    submitTopicPracticeQuiz,
    exitTopicPracticeMode,
    openProfileModal,
    openPwaInstallModal,
    closeModal
  };
})();

document.addEventListener('DOMContentLoaded', () => {
  App.init();
});
