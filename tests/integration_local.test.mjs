#!/usr/bin/env node
/**
 * Club AKL — Local-Only End-to-End, Concurrency & Frontend Logic Integration Test Suite
 *
 * Prasyarat:
 * - Stack Supabase Docker lokal aktif (`npx supabase start` / `npx supabase db reset`)
 * - Kredensial lokal diambil saat runtime dari env atau `supabase status -o json`
 *   (TIDAK ADA fallback key, JWT, maupun password tertulis di kode sumber).
 * - TIDAK PERNAH menyentuh database produksi maupun rewrite vercel.json!
 *
 * Menjalankan:
 *   node tests/integration_local.test.mjs
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  assertStrictLocalEnvironment,
  createLocalFrontendServer,
  resolveLocalSupabaseConfig,
} from '../scripts/serve-local.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function findDockerBinary() {
  if (process.env.DOCKER_BIN && fs.existsSync(process.env.DOCKER_BIN)) return process.env.DOCKER_BIN;
  const winDefault = path.join(
    process.env.LOCALAPPDATA || '',
    'Programs',
    'DockerDesktop',
    'resources',
    'bin',
    'docker.exe'
  );
  if (fs.existsSync(winDefault)) return winDefault;
  return 'docker';
}

const LOCAL_CFG = resolveLocalSupabaseConfig();
const API_URL = LOCAL_CFG.supabaseUrl;
const ANON_KEY = LOCAL_CFG.supabaseAnonKey;
const SERVICE_ROLE_KEY = LOCAL_CFG.supabaseServiceRoleKey;
const DB_CONTAINER = LOCAL_CFG.dbContainer;
const DOCKER_BIN = findDockerBinary();
const TEST_USER_SECRET = `It-${crypto.randomBytes(24).toString('base64url')}-A1!`;

function assertLocalUrl(url) {
  assertStrictLocalEnvironment(url);
}

async function req(url, { method = 'GET', headers = {}, body } = {}) {
  assertLocalUrl(url);
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, ok: res.ok, json, text, headers: res.headers };
}

function psql(sql) {
  return execFileSync(
    DOCKER_BIN,
    ['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'],
    { input: sql, encoding: 'utf8' }
  );
}

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`PASS: ${name}`);
  } else {
    failed++;
    console.error(`FAIL: ${name}${detail ? ' --> ' + detail : ''}`);
  }
}

function loadAppHelpers({ initialStorage = {}, mockSupabaseClient = null, pathname = '/' } = {}) {
  const appCode = fs.readFileSync(path.join(REPO_ROOT, 'app.js'), 'utf8');
  const storage = new Map(Object.entries(initialStorage));
  const elements = new Map();
  const makeEl = (id = '') => {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    let htmlContent = '';
    const mockSubEls = new Map();
    const ensureSubEl = (sel) => {
      if (mockSubEls.has(sel)) return mockSubEls.get(sel);
      const idMatch = sel.match(/^#([a-zA-Z0-9_-]+)$/);
      if (!idMatch) return null;
      const targetId = idMatch[1];
      const tagRegex = new RegExp(`<([a-zA-Z0-9]+)[^>]*id="${targetId}"[^>]*>`, 'i');
      const m = htmlContent.match(tagRegex);
      if (!m) return null;
      const sub = makeEl(targetId);
      sub.tagName = m[1].toUpperCase();
      sub.checked = /\bchecked\b/i.test(m[0]);
      sub.disabled = /\bdisabled\b/i.test(m[0]);
      mockSubEls.set(sel, sub);
      return sub;
    };
    const el = {
      id,
      get innerHTML() {
        return htmlContent;
      },
      set innerHTML(val) {
        htmlContent = String(val ?? '');
        mockSubEls.clear();
      },
      textContent: '',
      value: '',
      href: '',
      target: '',
      rel: '',
      checked: false,
      disabled: false,
      open: false,
      returnValue: '',
      clicked: false,
      removed: false,
      focused: false,
      style: {},
      dataset: {},
      children,
      classList: { toggle: () => {}, add: () => {}, remove: () => {} },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      removeAttribute: (k) => attrs.delete(k),
      addEventListener: (evt, fn) => {
        if (!listeners.has(evt)) listeners.set(evt, []);
        listeners.get(evt).push(fn);
      },
      dispatchEvent: (evt) => {
        const type = typeof evt === 'string' ? evt : evt?.type;
        const handlers = listeners.get(type) || [];
        handlers.forEach((fn) => fn(typeof evt === 'string' ? { type, target: el } : evt));
      },
      querySelector: (sel) => ensureSubEl(sel),
      showModal: () => {
        el.open = true;
      },
      close: (val) => {
        if (val !== undefined) el.returnValue = String(val);
        el.open = false;
        el.dispatchEvent('close');
      },
      appendChild: (child) => children.push(child),
      click: () => {
        el.clicked = true;
      },
      focus: () => {
        el.focused = true;
      },
      remove: () => {
        el.removed = true;
        if (el.id && elements.get(el.id) === el) elements.delete(el.id);
      },
      scrollIntoView: () => {},
      closest: () => null,
    };
    return el;
  };
  const createdElements = [];
  const appendedBodyEls = [];
  let createObjectUrlCalls = 0;
  const docListeners = new Map();
  const mainEl = makeEl('app-main-content');
  const modalEl = makeEl('modal-root');
  const toastEl = makeEl('toast-stack');
  const headerUserEl = makeEl('header-user-slot');
  const headerTitleEl = makeEl('header-page-title');
  elements.set('app-main-content', mainEl);
  elements.set('modal-root', modalEl);
  elements.set('toast-stack', toastEl);
  elements.set('header-user-slot', headerUserEl);
  elements.set('header-page-title', headerTitleEl);

  const TrackedURL = class extends URL {};
  TrackedURL.createObjectURL = () => {
    createObjectUrlCalls++;
    return 'blob:http://127.0.0.1/fake';
  };
  TrackedURL.revokeObjectURL = () => {};

  const sandbox = {
    window: {
      CLUB_AKL_CONFIG: { SUPABASE_URL: API_URL, SUPABASE_ANON_KEY: ANON_KEY },
      CLUB_AKL_DATA: {
        learningModules: [],
        leaderboardUsers: [],
        dailyQuizPackage: {
          id: 'quiz-server-wib',
          package_code: 'PAKET-AKL-TEST',
          title: 'Paket Uji',
          duration_seconds: 900,
          questions: [],
        },
      },
      supabase: mockSupabaseClient ? { createClient: () => mockSupabaseClient } : undefined,
      matchMedia: () => ({ matches: false }),
      addEventListener: () => {},
      location: { protocol: 'http:', hostname: '127.0.0.1', pathname },
      history: {
        replaceState: (_, __, url) => {
          if (url) {
            sandbox.window.location.pathname = url;
            sandbox.location.pathname = url;
          }
        },
        pushState: (_, __, url) => {
          if (url) {
            sandbox.window.location.pathname = url;
            sandbox.location.pathname = url;
          }
        },
      },
      scrollTo: () => {},
    },
    document: {
      documentElement: { setAttribute: () => {} },
      body: {
        classList: { toggle: () => {} },
        appendChild: (child) => {
          appendedBodyEls.push(child);
          if (child && child.id) elements.set(child.id, child);
        },
      },
      getElementById: (id) => elements.get(id) || null,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: (tag) => {
        const el = makeEl(tag);
        el.tagName = String(tag).toUpperCase();
        createdElements.push(el);
        return el;
      },
      addEventListener: (evt, fn) => {
        if (!docListeners.has(evt)) docListeners.set(evt, []);
        docListeners.get(evt).push(fn);
      },
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    navigator: { onLine: true },
    location: { protocol: 'http:', hostname: '127.0.0.1', pathname },
    console,
    setTimeout: (fn) => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    Date,
    URL: TrackedURL,
    Set,
    Map,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    RegExp,
    structuredClone,
  };
  vm.createContext(sandbox);
  vm.runInContext(appCode + '\nthis.__EXPORTED_APP__ = App;', sandbox);
  const app = sandbox.__EXPORTED_APP__;
  app.__sandbox = sandbox;
  app.__storage = storage;
  app.__mainEl = mainEl;
  app.__modalEl = modalEl;
  app.__toastEl = toastEl;
  app.__headerUserEl = headerUserEl;
  app.__headerTitleEl = headerTitleEl;
  app.__docListeners = docListeners;
  app.__createdElements = createdElements;
  app.__bodyAppended = appendedBodyEls;
  app.__getCreateObjectUrlCalls = () => createObjectUrlCalls;
  return app;
}

async function startLocalServerInstance() {
  const srv = createLocalFrontendServer(LOCAL_CFG);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  return { srv, port: srv.address().port };
}

async function stopServerInstance(srv) {
  if (!srv) return;
  await new Promise((resolve) => srv.close(resolve));
}

// =============================================================================
// 1. FRONTEND LOCAL SERVER, RUNTIME GUARD, RESTART-SAFE LOCAL LOGIN & PARSER
// =============================================================================
let serverHandle = await startLocalServerInstance();
let frontendPort = serverHandle.port;

const runTag = `it-${Date.now()}`;
const adminEmail = `admin-${runTag}@example.invalid`;
const stu1Email = `stu1-${runTag}@example.invalid`;
const stu2Email = `stu2-${runTag}@example.invalid`;
const stu3Email = `stu3-${runTag}@example.invalid`;
const stu4Email = `stu4-${runTag}@example.invalid`;

try {
  // 1a. Guard: menolak URL non-lokal sebelum menyentuh service_role
  let nonLocalBlocked = false;
  try {
    resolveLocalSupabaseConfig({
      supabaseUrl: 'https://example-nonlocal.supabase.co',
      supabaseAnonKey: 'dummy',
      supabaseServiceRoleKey: 'dummy',
    });
  } catch (err) {
    nonLocalBlocked = err instanceof Error && err.message.includes('BLOCKED:');
  }
  check(
    'resolveLocalSupabaseConfig menolak URL non-lokal (bukan 127.0.0.1/localhost)',
    nonLocalBlocked
  );

  // 1b. Local frontend server overrides /config.js (hanya anon key lokal, bebas service_role & bebas domain produksi),
  //     injects local dev auth ONLY in memory, overrides /sw.js lokal, and blocks /api/quiz/*
  const cfgRes = await req(`http://127.0.0.1:${frontendPort}/config.js`);
  check(
    'Local frontend server overrides /config.js ke 127.0.0.1 tanpa domain supabase.co dan tanpa membocorkan service_role key',
    cfgRes.ok &&
      cfgRes.text.includes(API_URL) &&
      !cfgRes.text.includes('supabase.co') &&
      !cfgRes.text.includes(SERVICE_ROLE_KEY),
    `status=${cfgRes.status}`
  );

  const rewriteGuardRes = await req(`http://127.0.0.1:${frontendPort}/api/quiz/daily`);
  check(
    'Local frontend server blocks /api/quiz/* rewrite (403 LOCAL_REWRITE_BLOCKED)',
    rewriteGuardRes.status === 403 && rewriteGuardRes.json?.error === 'LOCAL_REWRITE_BLOCKED',
    `status=${rewriteGuardRes.status}`
  );

  const diskIndexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const servedIndexHtml = await req(`http://127.0.0.1:${frontendPort}/`);
  check(
    'index.html di disk bebas kode dev-auth, sedangkan server lokal menyuntikkan /__local_dev_auth.js hanya di memori',
    !diskIndexHtml.includes('__local_dev_auth') &&
      servedIndexHtml.ok &&
      servedIndexHtml.text.includes('/__local_dev_auth.js'),
    'HTML injection guard failed'
  );

  const localSwRes = await req(`http://127.0.0.1:${frontendPort}/sw.js`);
  check(
    'Local frontend server menyajikan /sw.js no-op di memori agar cache lokal selalu segar',
    localSwRes.ok && localSwRes.text.includes('LOCAL DEV NO-OP SW'),
    `status=${localSwRes.status}`
  );

  // 1c. Uji login Siswa & Admin SEBELUM restart server (memastikan respons bebas service_role/password)
  const localStuLogin1 = await req(`http://127.0.0.1:${frontendPort}/__local/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { role: 'student' },
  });
  const localStuProfile1 = localStuLogin1.json?.access_token
    ? await req(`${API_URL}/rest/v1/users?select=email,role`, {
        headers: { apikey: ANON_KEY, Authorization: `Bearer ${localStuLogin1.json.access_token}` },
      })
    : { ok: false, json: null };
  check(
    'Login Siswa lokal (sebelum restart) menerbitkan JWT lokal valid (role=student) tanpa membocorkan service_role/password',
    localStuLogin1.ok &&
      Boolean(localStuLogin1.json?.access_token) &&
      !('password' in (localStuLogin1.json || {})) &&
      !localStuLogin1.text.includes(SERVICE_ROLE_KEY) &&
      localStuProfile1.ok &&
      localStuProfile1.json?.[0]?.role === 'student',
    `login=${localStuLogin1.status} profile=${localStuProfile1.status}`
  );

  const localAdmLogin1 = await req(`http://127.0.0.1:${frontendPort}/__local/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { role: 'admin' },
  });
  const localAdmProfile1 = localAdmLogin1.json?.access_token
    ? await req(`${API_URL}/rest/v1/users?select=email,role&email=eq.admin-local@example.invalid`, {
        headers: { apikey: ANON_KEY, Authorization: `Bearer ${localAdmLogin1.json.access_token}` },
      })
    : { ok: false, json: null };
  check(
    'Login Admin lokal (sebelum restart) menerbitkan JWT lokal valid (role=admin) tanpa membocorkan service_role/password',
    localAdmLogin1.ok &&
      Boolean(localAdmLogin1.json?.access_token) &&
      !('password' in (localAdmLogin1.json || {})) &&
      !localAdmLogin1.text.includes(SERVICE_ROLE_KEY) &&
      localAdmProfile1.ok &&
      localAdmProfile1.json?.[0]?.role === 'admin',
    `login=${localAdmLogin1.status} profile=${localAdmProfile1.status}`
  );

  // 1d. RESTART server lokal TANPA db reset (instansi baru memiliki kata sandi acak per sesi yang berbeda!)
  await stopServerInstance(serverHandle.srv);
  serverHandle = await startLocalServerInstance();
  frontendPort = serverHandle.port;

  const localStuLogin2 = await req(`http://127.0.0.1:${frontendPort}/__local/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { role: 'student' },
  });
  const localStuProfile2 = localStuLogin2.json?.access_token
    ? await req(`${API_URL}/rest/v1/users?select=email,role`, {
        headers: { apikey: ANON_KEY, Authorization: `Bearer ${localStuLogin2.json.access_token}` },
      })
    : { ok: false, json: null };
  check(
    'Login Siswa lokal TETAP LULUS setelah server di-restart tanpa db reset (password acak sesi baru)',
    localStuLogin2.ok &&
      Boolean(localStuLogin2.json?.access_token) &&
      localStuProfile2.ok &&
      localStuProfile2.json?.[0]?.role === 'student',
    `login=${localStuLogin2.status} profile=${localStuProfile2.status}`
  );

  const localAdmLogin2 = await req(`http://127.0.0.1:${frontendPort}/__local/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { role: 'admin' },
  });
  const localAdmProfile2 = localAdmLogin2.json?.access_token
    ? await req(`${API_URL}/rest/v1/users?select=email,role&email=eq.admin-local@example.invalid`, {
        headers: { apikey: ANON_KEY, Authorization: `Bearer ${localAdmLogin2.json.access_token}` },
      })
    : { ok: false, json: null };
  check(
    'Login Admin lokal TETAP LULUS setelah server di-restart tanpa db reset (password acak sesi baru)',
    localAdmLogin2.ok &&
      Boolean(localAdmLogin2.json?.access_token) &&
      localAdmProfile2.ok &&
      localAdmProfile2.json?.[0]?.role === 'admin',
    `login=${localAdmLogin2.status} profile=${localAdmProfile2.status}`
  );

  // 1e. Pure frontend logic tests from app.js (termasuk Bagian A: Status & Riwayat Kuis Harian)
  const appSource = fs.readFileSync(path.join(REPO_ROOT, 'app.js'), 'utf8');
  check(
    'Bagian A: Fungsi kalender palsu (initQuizScheduleCalendar, autoGenerateMixedQuizPackage, toggleScheduleDayStatus) sudah dihapus dari app.js',
    !appSource.includes('initQuizScheduleCalendar') &&
      !appSource.includes('autoGenerateMixedQuizPackage') &&
      !appSource.includes('toggleScheduleDayStatus') &&
      !appSource.includes('2026-11-14') &&
      !appSource.includes('2026-11-28'),
    'Legacy fake calendar symbol still found in app.js'
  );

  // Uji pembersihan sisa localStorage quizScheduleDays + durasi Beranda dinamis dari duration_seconds
  const legacyApp = loadAppHelpers({
    initialStorage: {
      club_akl_tarcisius_prod_v3: JSON.stringify({
        currentUser: {
          id: '11111111-1111-4111-8111-111111111111',
          email: 'siswa-vm@example.invalid',
          full_name: 'Siswa VM',
          role: 'student',
          grade: 'XI',
          is_onboarded: true,
        },
        currentView: 'beranda',
        quizScheduleDays: [{ date: '2026-11-14', status: 'ACTIVE_TODAY' }],
      }),
    },
  });
  legacyApp.__sandbox.window.CLUB_AKL_DATA.dailyQuizPackage.duration_seconds = 1200;
  legacyApp.init();
  const persistedAfterInit = JSON.parse(legacyApp.__storage.get('club_akl_tarcisius_prod_v3') || '{}');
  check(
    'Bagian A: loadState membersihkan sisa quizScheduleDays dari localStorage dan Beranda menampilkan durasi sesuai duration_seconds (20 Menit)',
    !('quizScheduleDays' in persistedAfterInit) &&
      legacyApp.formatQuizDurationLabel(1200) === '20 Menit' &&
      legacyApp.formatQuizDurationLabel(930) === '15 Menit 30 Detik' &&
      legacyApp.__mainEl.innerHTML.includes('Durasi 20 Menit') &&
      !legacyApp.__mainEl.innerHTML.includes('Durasi 15 Menit'),
    'Legacy schedule cleanup or dynamic Beranda duration failed'
  );

  // Uji keadaan loading, error, kosong, dan data asli (termasuk aria-label) pada Tab 2 Admin
  let mockMode = 'pending';
  let pendingResolve = null;
  const mockAdminClient = {
    rpc: () => Promise.resolve({ data: null, error: null }),
    auth: {
      getSession: () =>
        Promise.resolve({
          data: { session: { user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'admin-vm@example.invalid' } } },
        }),
    },
    from: (table) => ({
      select: () => {
        if (table === 'users') {
          return {
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                    email: 'admin-vm@example.invalid',
                    full_name: 'Admin VM',
                    role: 'admin',
                    is_onboarded: true,
                  },
                  error: null,
                }),
            }),
          };
        }
        if (table === 'user_module_progress') {
          return { eq: () => Promise.resolve({ data: [], error: null }) };
        }
        if (table === 'learning_modules') {
          return { eq: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) };
        }
        if (table === 'question_bank') {
          if (mockMode === 'pending') return new Promise((r) => { pendingResolve = () => r({ count: 0, error: null }); });
          if (mockMode === 'error') return Promise.resolve({ count: null, error: { message: 'Simulasi DB error' } });
          if (mockMode === 'empty') return Promise.resolve({ count: 12, error: null });
          return Promise.resolve({ count: 15, error: null });
        }
        if (table === 'daily_quizzes') {
          return {
            order: () => ({
              range: () => {
                if (mockMode === 'empty') return Promise.resolve({ data: [], count: 0, error: null });
                return Promise.resolve({
                  data: [
                    {
                      id: 'quiz-2026-11-30',
                      package_code: 'PAKET-AKL-20261130',
                      quiz_date: '2026-11-30',
                      title: 'Paket Nyata Server',
                      duration_seconds: 1200,
                      is_active: true,
                      daily_quiz_items: [{ count: 10 }],
                      quiz_attempts: [{ count: 7 }],
                    },
                  ],
                  count: 1,
                  error: null,
                });
              },
            }),
          };
        }
        return Promise.resolve({ data: [], error: null });
      },
    }),
  };
  const adminScheduleApp = loadAppHelpers({
    pathname: '/admin',
    initialStorage: {
      club_akl_tarcisius_prod_v3: JSON.stringify({
        currentUser: {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          email: 'admin-vm@example.invalid',
          full_name: 'Admin VM',
          role: 'admin',
          is_onboarded: true,
        },
        currentView: 'admin',
        adminTab: 'schedule',
      }),
    },
    mockSupabaseClient: mockAdminClient,
  });
  adminScheduleApp.init();
  const loadingHtml = adminScheduleApp.__mainEl.innerHTML;
  if (pendingResolve) pendingResolve();
  await new Promise((r) => setTimeout(r, 10));

  mockMode = 'error';
  await adminScheduleApp.fetchAdminQuizStatusFromSupabase();
  const errorHtml = adminScheduleApp.__mainEl.innerHTML;

  mockMode = 'empty';
  await adminScheduleApp.fetchAdminQuizStatusFromSupabase();
  const emptyHtml = adminScheduleApp.__mainEl.innerHTML;

  mockMode = 'data';
  await adminScheduleApp.fetchAdminQuizStatusFromSupabase();
  const dataHtml = adminScheduleApp.__mainEl.innerHTML;

  check(
    'Bagian A: Tab 2 menampilkan state loading, error, kosong, dan data asli dari DB dengan aria-label benar (tanpa data buatan)',
    loadingHtml.includes('aria-busy="true"') &&
      errorHtml.includes('Simulasi DB error') &&
      emptyHtml.includes('Belum Ada Paket Kuis Harian di Database') &&
      dataHtml.includes('aria-label="Tabel Riwayat Paket Kuis Harian"') &&
      !dataHtml.includes('aria-label="Tabel Jurnal Akuntansi"') &&
      dataHtml.includes('15 Soal') &&
      dataHtml.includes('20 Menit') &&
      dataHtml.includes('10 Soal') &&
      dataHtml.includes('7 Peserta'),
    'Admin Tab 2 state rendering check failed'
  );

  // 1f. Bagian B: Hapus chapter buatan/fallback, hapus URL video default, & jangan isi/tampilkan durasi/ukuran PDF karangan
  check(
    'Bagian B: app.js bebas chapter buatan (05:30/12:15), URL video default M7lc1UVf-VE, dan field durasi/ukuran PDF karangan',
    !appSource.includes('defaultChapters') &&
      !appSource.includes('05:30') &&
      !appSource.includes('12:15') &&
      !appSource.includes('M7lc1UVf-VE') &&
      !appSource.includes('duration_minutes') &&
      !appSource.includes('pdf_size_kb'),
    'Fabricated chapter/video URL/duration/PDF size found in app.js'
  );

  // Uji renderMateriView & Admin Tab 3 untuk modul tanpa video_chapters (meski baris DB punya default 35 menit & 1420 KB)
  let capturedInsertedModule = null;
  const formInputs = new Map([
    ['new-mod-order', { value: '1' }],
    ['new-mod-topic-id', { value: 'bab-1' }],
    ['new-mod-title', { value: 'Persamaan Dasar' }],
    ['new-mod-desc', { value: 'Deskripsi Bab 1' }],
    ['new-mod-markdown', { value: '## Ringkasan' }],
    ['new-mod-pdf', { value: '' }],
    ['new-mod-yt', { value: 'https://youtu.be/dQw4w9WgXcQ' }],
  ]);
  const mockModuleClient = {
    rpc: () => Promise.resolve({ data: null, error: null }),
    auth: {
      getSession: () =>
        Promise.resolve({
          data: { session: { user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'admin-b@example.invalid' } } },
        }),
    },
    from: (table) => ({
      select: () => {
        if (table === 'users') {
          return {
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                    email: 'admin-b@example.invalid',
                    full_name: 'Admin B',
                    role: 'admin',
                    is_onboarded: true,
                  },
                  error: null,
                }),
            }),
          };
        }
        if (table === 'user_module_progress') {
          return { eq: () => Promise.resolve({ data: [], error: null }) };
        }
        if (table === 'learning_modules') {
          return {
            eq: () => ({
              order: () =>
                Promise.resolve({
                  data: [
                    {
                      id: 'mod-b-empty-ch',
                      topic_id: 'bab-1',
                      track: 'kelas_x',
                      track_label: 'Bab 1',
                      chapter_order: 1,
                      title: 'Bab 1: Tanpa Chapter',
                      description: 'Deskripsi singkat',
                      duration_minutes: 35,
                      pdf_filename: 'Bab1.pdf',
                      pdf_url: 'Bab1.pdf',
                      pdf_size_kb: 1420,
                      youtube_video_id: 'dQw4w9WgXcQ',
                      youtube_url: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
                      video_chapters: [],
                      xp_reward: 20,
                      is_published: true,
                    },
                  ],
                  error: null,
                }),
            }),
          };
        }
        return Promise.resolve({ data: [], error: null });
      },
      insert: (payload) => {
        capturedInsertedModule = payload;
        return {
          select: () => ({
            single: () =>
              Promise.resolve({
                data: { id: 'mod-inserted-1', ...payload, duration_minutes: 35, pdf_size_kb: 1420 },
                error: null,
              }),
          }),
        };
      },
    }),
  };

  const modApp = loadAppHelpers({
    pathname: '/materi',
    initialStorage: {
      club_akl_tarcisius_prod_v3: JSON.stringify({
        currentUser: {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          email: 'admin-b@example.invalid',
          full_name: 'Admin B',
          role: 'admin',
          is_onboarded: true,
        },
        currentView: 'materi',
        studyModeTab: 'video',
      }),
    },
    mockSupabaseClient: mockModuleClient,
  });
  const origGetEl = modApp.__sandbox.document.getElementById;
  modApp.__sandbox.document.getElementById = (id) => formInputs.get(id) || origGetEl(id);
  modApp.init();
  await new Promise((r) => setTimeout(r, 15));
  const materiNoChHtml = modApp.__mainEl.innerHTML;

  modApp.setStudyModeTab('baca');
  const materiBacaHtml = modApp.__mainEl.innerHTML;

  modApp.navigate('admin');
  modApp.setAdminTab('modules');
  const adminModHtml = modApp.__mainEl.innerHTML;

  modApp.openAddModuleModal();
  const addModModalHtml = modApp.__modalEl.innerHTML;
  await modApp.submitNewModuleForm({ preventDefault: () => {} });

  // Uji panel chapter TAMPIL jika modul memang memiliki chapter asli
  modApp.__sandbox.window.CLUB_AKL_DATA.learningModules = [
    {
      id: 'mod-b-with-ch',
      topic_id: 'bab-2',
      track: 'kelas_x',
      track_label: 'Bab 2',
      chapter_order: 2,
      title: 'Bab 2: Dengan Chapter Asli',
      description: 'Desc',
      pdf_filename: 'Bab2.pdf',
      youtube_video_id: 'dQw4w9WgXcQ',
      video_chapters: [{ time: '01:20', seconds: 80, title: 'Saldo Normal', summary: 'Ringkasan asli' }],
      xp_reward: 20,
    },
  ];
  modApp.navigate('materi');
  modApp.openModuleWorkspace('mod-b-with-ch', 'video');
  const materiWithChHtml = modApp.__mainEl.innerHTML;

  check(
    'Bagian B: Panel chapter disembunyikan jika kosong, tampil jika ada chapter asli, dan default DB 35 Menit / 1420 KB tidak ditampilkan',
    !materiNoChHtml.includes('Daftar Penanda Waktu Video') &&
      !materiNoChHtml.includes('Chapter Aktif:') &&
      !materiNoChHtml.includes('35 Menit') &&
      !materiBacaHtml.includes('1.420 KB') &&
      !materiBacaHtml.includes('1420 KB') &&
      !materiBacaHtml.includes('1.240 KB') &&
      !adminModHtml.includes('1420 KB') &&
      !adminModHtml.includes('0 ts') &&
      materiWithChHtml.includes('Daftar Penanda Waktu Video') &&
      materiWithChHtml.includes('01:20') &&
      materiWithChHtml.includes('Saldo Normal'),
    'Part B chapter/duration/PDF size UI check failed'
  );

  check(
    'Bagian B: Modal tambah bab tidak mengisi URL video default, dan submitNewModuleForm mengirim video_chapters=[] tanpa duration_minutes/pdf_size_kb',
    addModModalHtml.includes('id="new-mod-yt" class="form-input" value=""') &&
      !addModModalHtml.includes('M7lc1UVf-VE') &&
      capturedInsertedModule !== null &&
      Array.isArray(capturedInsertedModule.video_chapters) &&
      capturedInsertedModule.video_chapters.length === 0 &&
      !('duration_minutes' in capturedInsertedModule) &&
      !('pdf_size_kb' in capturedInsertedModule),
    `inserted=${JSON.stringify(capturedInsertedModule)}`
  );

  // 1g. Bagian C: Zero onclick/onchange berinterpolasi data, teks ter-escape, & torture test judul/ID berisi ' " \ < > &
  const remainingInlineDataHandlers = appSource.match(/on(?:click|change|input|submit)="[^"]*\$\{/g) || [];
  const swSource = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
  const indexHtmlSource = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  check(
    'Bagian C: Tidak ada lagi onclick/onchange yang menyisipkan data (${...}) di app.js & versi cache naik ke v9.4',
    remainingInlineDataHandlers.length === 0 &&
      swSource.includes('club-akl-shell-v9.4') &&
      indexHtmlSource.includes('./app.js?v=9.4') &&
      appSource.includes('./sw.js?v=9.4'),
    `inlineHandlers=${remainingInlineDataHandlers.length}`
  );

  // Torture test judul & ID mengandung semua karakter berbahaya: ' " \ < > &
  const nastyTitle = `Bab 1: Transaksi 'Kas' "Besar" \\ <img src=x onerror=alert(1)> & Co.`;
  const nastyId = `id-'a'-"b"-\\-<tag>&z`;
  const nastyTopicId = `bab-'1'-"x"-\\-<a>&b`;
  const nastyQuestionId = `q-'1'-"2"-\\-<q>&r`;
  let capturedRpcTopicParams = null;

  const mockEscapeClient = {
    rpc: (fn, params) => {
      if (fn === 'get_topic_practice_questions') {
        capturedRpcTopicParams = params;
        return Promise.resolve({
          data: [
            {
              id: nastyQuestionId,
              topic_tag: `Topik 'A' "B" \\ <b> & C`,
              question_text: `Soal '1' "2" \\ <script>x</script> & D`,
              options: { A: `Opsi 'A' "1" \\ <i> & E` },
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    },
    auth: {
      getSession: () =>
        Promise.resolve({
          data: { session: { user: { id: '22222222-2222-4222-8222-222222222222', email: 'stu-c@example.invalid' } } },
        }),
    },
    from: (table) => ({
      select: () => {
        if (table === 'users') {
          return {
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: '22222222-2222-4222-8222-222222222222',
                    email: 'stu-c@example.invalid',
                    full_name: `Siswa 'C' "D" \\ <svg> & E`,
                    role: 'student',
                    grade: `XI'"><&`,
                    is_onboarded: true,
                  },
                  error: null,
                }),
            }),
          };
        }
        if (table === 'user_module_progress') return { eq: () => Promise.resolve({ data: [], error: null }) };
        if (table === 'learning_modules') {
          return {
            eq: () => ({
              order: () =>
                Promise.resolve({
                  data: [
                    {
                      id: nastyId,
                      topic_id: nastyTopicId,
                      track: 'kelas_x',
                      track_label: 'Bab 1',
                      chapter_order: 1,
                      title: nastyTitle,
                      description: `Desk '1' "2" \\ <script>bad()</script> & Co.`,
                      pdf_filename: 'Bab1.pdf',
                      youtube_video_id: 'dQw4w9WgXcQ',
                      video_chapters: [],
                      xp_reward: 20,
                      is_published: true,
                    },
                  ],
                  error: null,
                }),
            }),
          };
        }
        return Promise.resolve({ data: [], error: null });
      },
    }),
  };

  const decodeHtmlAttr = (s) =>
    String(s)
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&amp;/g, '&');

  const escapeApp = loadAppHelpers({
    pathname: '/materi',
    initialStorage: {
      club_akl_tarcisius_prod_v3: JSON.stringify({
        currentUser: {
          id: '22222222-2222-4222-8222-222222222222',
          email: 'stu-c@example.invalid',
          full_name: `Siswa 'C' "D" \\ <svg> & E`,
          role: 'student',
          grade: `XI'"><&`,
          is_onboarded: true,
        },
        currentView: 'materi',
      }),
    },
    mockSupabaseClient: mockEscapeClient,
  });
  escapeApp.__sandbox.window.CLUB_AKL_DATA.learningModules = [
    {
      id: nastyId,
      topic_id: nastyTopicId,
      track: 'kelas_x',
      track_label: 'Bab 1',
      chapter_order: 1,
      title: nastyTitle,
      description: `Desk '1' "2" \\ <script>bad()</script> & Co.`,
      pdf_filename: 'Bab1.pdf',
      youtube_video_id: 'dQw4w9WgXcQ',
      video_chapters: [],
      xp_reward: 20,
    },
  ];
  escapeApp.init();
  await new Promise((r) => setTimeout(r, 15));
  const escapedMateriHtml = escapeApp.__mainEl.innerHTML;

  // Ekstrak data-* dari tombol Latihan Bab yang dirender dan simulasikan klik lewat delegated listener
  const btnMatch = escapedMateriHtml.match(
    /data-action="start-topic-practice"\s+data-topic-id="([^"]*)"\s+data-topic-title="([^"]*)"\s+data-topic-track="([^"]*)"/
  );
  let delegatedWorked = false;
  let topicRenderedHtml = '';
  if (btnMatch) {
    const clickListeners = escapeApp.__docListeners.get('click') || [];
    const fakeBtn = {
      disabled: false,
      dataset: {
        action: 'start-topic-practice',
        topicId: decodeHtmlAttr(btnMatch[1]),
        topicTitle: decodeHtmlAttr(btnMatch[2]),
        topicTrack: decodeHtmlAttr(btnMatch[3]),
      },
      closest: (sel) => (sel === '[data-action]' ? fakeBtn : null),
    };
    clickListeners.forEach((fn) => fn({ target: fakeBtn }));
    await new Promise((r) => setTimeout(r, 20));
    topicRenderedHtml = escapeApp.__mainEl.innerHTML;

    // Simulasikan klik opsi soal dengan ID mengandung ' " \ < > &
    const optMatch = topicRenderedHtml.match(
      /data-action="select-topic-option"\s+data-question-id="([^"]*)"\s+data-option-key="([^"]*)"/
    );
    if (optMatch) {
      const fakeOpt = {
        disabled: false,
        dataset: {
          action: 'select-topic-option',
          questionId: decodeHtmlAttr(optMatch[1]),
          optionKey: decodeHtmlAttr(optMatch[2]),
        },
        closest: (sel) => (sel === '[data-action]' ? fakeOpt : null),
      };
      clickListeners.forEach((fn) => fn({ target: fakeOpt }));
      const selectedHtml = escapeApp.__mainEl.innerHTML;
      delegatedWorked =
        capturedRpcTopicParams?.p_topic_id === nastyTopicId &&
        selectedHtml.includes('mcq-option-btn selected');
    }
  }

  check(
    `Bagian C: Judul & ID berisi ' " \\ < > & ter-escape aman saat render dan delegated listener meneruskan nilai utuh tanpa rusak`,
    Boolean(btnMatch) &&
      !escapedMateriHtml.includes('<img src=x') &&
      !escapedMateriHtml.includes('<script>bad()') &&
      !topicRenderedHtml.includes('<script>x</script>') &&
      escapedMateriHtml.includes('&lt;img src=x onerror=alert(1)&gt;') &&
      decodeHtmlAttr(btnMatch[1]) === nastyTopicId &&
      decodeHtmlAttr(btnMatch[2]) === nastyTitle &&
      delegatedWorked,
    `btnMatch=${Boolean(btnMatch)} rpcTopic=${capturedRpcTopicParams?.p_topic_id} delegatedWorked=${delegatedWorked}`
  );

  const AppHelpers = loadAppHelpers();

  // 1h. Alur PDF Materi: hanya buka/unduh PDF asli (pdf_url valid), sembunyikan tombol bila tidak ada, tanpa Blob PDF palsu
  check(
    'PDF Materi: app.js tidak lagi membuat Blob application/pdf palsu, nama file default Modul_Bab_*, atau label Unduh PDF / Cetak',
    !appSource.includes("type: 'application/pdf'") &&
      !appSource.includes('Modul_Bab_${nextOrder}_AKL.pdf') &&
      !appSource.includes('Unduh PDF / Cetak'),
    'Fake PDF Blob generator or default fake filename still found in app.js'
  );

  check(
    'PDF Materi: getSafeModulePdfUrl menerima URL https:// (dan loopback lokal) serta menolak nama file mentah, http eksternal, mp4, dan skema berbahaya',
    AppHelpers.getSafeModulePdfUrl('https://cdn.example.org/modul/bab-1.pdf') === 'https://cdn.example.org/modul/bab-1.pdf' &&
      AppHelpers.getSafeModulePdfUrl('https://drive.google.com/file/d/abc123/view?usp=sharing') ===
        'https://drive.google.com/file/d/abc123/view?usp=sharing' &&
      AppHelpers.getSafeModulePdfUrl('http://127.0.0.1:25421/storage/v1/object/public/module-pdfs/bab-1.pdf') ===
        'http://127.0.0.1:25421/storage/v1/object/public/module-pdfs/bab-1.pdf' &&
      AppHelpers.getSafeModulePdfUrl('') === '' &&
      AppHelpers.getSafeModulePdfUrl(null) === '' &&
      AppHelpers.getSafeModulePdfUrl('Modul_AKL.pdf') === '' &&
      AppHelpers.getSafeModulePdfUrl('Modul_Bab_1_AKL.pdf') === '' &&
      AppHelpers.getSafeModulePdfUrl('/modul/bab-1.pdf') === '' &&
      AppHelpers.getSafeModulePdfUrl('http://insecure.example.org/bab-1.pdf') === '' &&
      AppHelpers.getSafeModulePdfUrl('javascript:alert(1)') === '' &&
      AppHelpers.getSafeModulePdfUrl('data:application/pdf;base64,JVBERi0x') === '' &&
      AppHelpers.getSafeModulePdfUrl('blob:https://example.org/123') === '' &&
      AppHelpers.getSafeModulePdfUrl('file:///C:/secret.pdf') === '' &&
      AppHelpers.getSafeModulePdfUrl('https://user:pass@example.invalid/bab-1.pdf') === '' &&
      AppHelpers.getSafeModulePdfUrl('https://cdn.example.org/video.mp4') === '',
    'getSafeModulePdfUrl validation mismatch'
  );

  // Uji render Materi + Admin Tab 3 + downloadModulePdf pada modul TANPA PDF asli (pdf_url null/nama file palsu, pdf_content null, video_chapters [])
  let pdfTestInsertedPayloads = [];
  const pdfMockClient = {
    rpc: () => Promise.resolve({ data: null, error: null }),
    auth: {
      getSession: () =>
        Promise.resolve({
          data: { session: { user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'admin-pdf@example.invalid' } } },
        }),
    },
    from: (table) => ({
      select: () => {
        if (table === 'users') {
          return {
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                    email: 'admin-pdf@example.invalid',
                    full_name: 'Admin PDF',
                    role: 'admin',
                    is_onboarded: true,
                  },
                  error: null,
                }),
            }),
          };
        }
        if (table === 'user_module_progress') return { eq: () => Promise.resolve({ data: [], error: null }) };
        if (table === 'learning_modules') {
          return {
            eq: () => ({
              order: () =>
                Promise.resolve({
                  data: [
                    {
                      id: 'mod-no-pdf',
                      topic_id: 'bab-1',
                      track: 'kelas_x',
                      track_label: 'Bab 1',
                      chapter_order: 1,
                      title: 'Bab 1: Tanpa PDF Asli',
                      description: 'Modul tanpa pdf_url valid',
                      pdf_filename: 'Modul_AKL.pdf',
                      pdf_url: null,
                      content_markdown: '',
                      pdf_content: null,
                      youtube_video_id: 'dQw4w9WgXcQ',
                      video_chapters: [],
                      xp_reward: 20,
                      is_published: true,
                    },
                    {
                      id: 'mod-fake-filename',
                      topic_id: 'bab-2',
                      track: 'kelas_x',
                      track_label: 'Bab 2',
                      chapter_order: 2,
                      title: 'Bab 2: Nama File Mentah',
                      description: 'Modul lama berisi nama file saja di pdf_url',
                      pdf_filename: 'Modul_Bab_2_AKL.pdf',
                      pdf_url: 'Modul_Bab_2_AKL.pdf',
                      content_markdown: '## Ringkasan Bab 2',
                      pdf_content: null,
                      youtube_video_id: 'dQw4w9WgXcQ',
                      video_chapters: [],
                      xp_reward: 20,
                      is_published: true,
                    },
                  ],
                  error: null,
                }),
            }),
          };
        }
        return Promise.resolve({ data: [], error: null });
      },
      insert: (payload) => {
        pdfTestInsertedPayloads.push(payload);
        return {
          select: () => ({
            single: () => Promise.resolve({ data: { id: `mod-pdf-ins-${pdfTestInsertedPayloads.length}`, ...payload }, error: null }),
          }),
        };
      },
    }),
  };

  const pdfApp = loadAppHelpers({
    pathname: '/materi',
    initialStorage: {
      club_akl_tarcisius_prod_v3: JSON.stringify({
        currentUser: {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          email: 'admin-pdf@example.invalid',
          full_name: 'Admin PDF',
          role: 'admin',
          is_onboarded: true,
        },
        currentView: 'materi',
        studyModeTab: 'baca',
      }),
    },
    mockSupabaseClient: pdfMockClient,
  });
  const pdfFormAttrs = new Map();
  let pdfInputFocused = false;
  const pdfFormInputs = new Map([
    ['new-mod-order', { value: '3' }],
    ['new-mod-topic-id', { value: 'bab-3' }],
    ['new-mod-title', { value: 'Jurnal Penyesuaian' }],
    ['new-mod-desc', { value: 'Deskripsi Bab 3' }],
    ['new-mod-markdown', { value: '## Ringkasan Bab 3' }],
    [
      'new-mod-pdf',
      {
        value: '',
        setAttribute: (k, v) => pdfFormAttrs.set(k, String(v)),
        removeAttribute: (k) => pdfFormAttrs.delete(k),
        focus: () => {
          pdfInputFocused = true;
        },
      },
    ],
    ['new-mod-yt', { value: 'https://youtu.be/dQw4w9WgXcQ' }],
  ]);
  const origPdfGetEl = pdfApp.__sandbox.document.getElementById;
  pdfApp.__sandbox.document.getElementById = (id) => pdfFormInputs.get(id) || origPdfGetEl(id);

  pdfApp.init();
  await new Promise((r) => setTimeout(r, 15));
  const noPdfMateriHtml = pdfApp.__mainEl.innerHTML;
  pdfApp.downloadModulePdf('mod-no-pdf');
  pdfApp.downloadModulePdf('mod-fake-filename');
  const anchorsWhenNoPdf = pdfApp.__createdElements.filter((el) => el.tagName === 'A');

  pdfApp.navigate('admin');
  pdfApp.setAdminTab('modules');
  const noPdfAdminHtml = pdfApp.__mainEl.innerHTML;

  check(
    'PDF Materi (tanpa PDF asli / pdf_content null / video_chapters kosong): semua tombol unduh disembunyikan, tidak crash, tidak ada Blob/anchor, dan Admin Tab 3 menampilkan Tidak ada PDF',
    !noPdfMateriHtml.includes('data-action="download-module-pdf"') &&
      !noPdfMateriHtml.includes('Buka / Unduh PDF') &&
      noPdfMateriHtml.includes('Ringkasan materi belum tersedia untuk bab ini.') &&
      anchorsWhenNoPdf.length === 0 &&
      pdfApp.__getCreateObjectUrlCalls() === 0 &&
      noPdfAdminHtml.includes('Tidak ada PDF') &&
      !noPdfAdminHtml.includes('Modul_AKL.pdf') &&
      !noPdfAdminHtml.includes('Modul_Bab_2_AKL.pdf'),
    `anchors=${anchorsWhenNoPdf.length} objUrls=${pdfApp.__getCreateObjectUrlCalls()}`
  );

  // Uji modul DENGAN PDF asli (https://...): semua 3 tombol tampil & downloadModulePdf membuka URL asli dengan rel=noopener noreferrer tanpa createObjectURL
  const realPdfUrl = 'https://cdn.example.org/modul/Bab%201%20Persamaan.pdf';
  pdfApp.__sandbox.window.CLUB_AKL_DATA.learningModules = [
    {
      id: 'mod-real-pdf',
      topic_id: 'bab-1',
      track: 'kelas_x',
      track_label: 'Bab 1',
      chapter_order: 1,
      title: 'Bab 1: Dengan PDF Asli',
      description: 'Punya tautan PDF valid',
      pdf_filename: 'Bab 1 Persamaan.pdf',
      pdf_url: realPdfUrl,
      content_markdown: '## Materi Bab 1',
      pdf_content: null,
      youtube_video_id: 'dQw4w9WgXcQ',
      video_chapters: [],
      xp_reward: 20,
    },
  ];
  pdfApp.navigate('materi');
  pdfApp.openModuleWorkspace('mod-real-pdf', 'baca');
  const withPdfMateriHtml = pdfApp.__mainEl.innerHTML;
  const downloadBtnCount = (withPdfMateriHtml.match(/data-action="download-module-pdf"/g) || []).length;

  pdfApp.downloadModulePdf('mod-real-pdf');
  const openedAnchors = pdfApp.__createdElements.filter((el) => el.tagName === 'A');
  const openedA = openedAnchors[0];

  pdfApp.navigate('admin');
  pdfApp.setAdminTab('modules');
  const withPdfAdminHtml = pdfApp.__mainEl.innerHTML;

  check(
    'PDF Materi (dengan PDF asli): 1 tombol unduh tampil di workspace, downloadModulePdf membuka pdf_url asli (target=_blank, rel=noopener noreferrer) tanpa createObjectURL, dan Admin Tab 3 menampilkan link PDF',
    downloadBtnCount === 1 &&
      openedAnchors.length === 1 &&
      openedA?.href === realPdfUrl &&
      openedA?.target === '_blank' &&
      openedA?.rel === 'noopener noreferrer' &&
      openedA?.clicked === true &&
      openedA?.removed === true &&
      pdfApp.__getCreateObjectUrlCalls() === 0 &&
      withPdfAdminHtml.includes(`href="${realPdfUrl}"`) &&
      withPdfAdminHtml.includes('rel="noopener noreferrer"'),
    `btnCount=${downloadBtnCount} anchors=${openedAnchors.length} href=${openedA?.href} objUrls=${pdfApp.__getCreateObjectUrlCalls()}`
  );

  // Uji modal tambah bab, handleModuleDocUpload (ekstrak Markdown saja tanpa mengisi #new-mod-pdf), dan validasi submitNewModuleForm
  pdfApp.openAddModuleModal();
  const pdfModalHtml = pdfApp.__modalEl.innerHTML;
  const pdfInputTagMatch = pdfModalHtml.match(/<input[^>]*id="new-mod-pdf"[^>]*>/);
  const pdfInputTag = pdfInputTagMatch ? pdfInputTagMatch[0] : '';

  pdfFormInputs.get('new-mod-pdf').value = '';
  await pdfApp.handleModuleDocUpload({
    target: {
      value: '',
      files: [{ name: 'Ringkasan_Bab_3.txt', text: async () => 'Isi ringkasan asli dari file lokal.' }],
    },
  });
  const mdAfterExtract = pdfFormInputs.get('new-mod-markdown').value;
  const pdfAfterExtract = pdfFormInputs.get('new-mod-pdf').value;

  // 1) Tolak nama file mentah 'Bab3.pdf'
  pdfFormInputs.get('new-mod-pdf').value = 'Bab3.pdf';
  await pdfApp.submitNewModuleForm({ preventDefault: () => {} });
  const rejectedPlainFilename =
    pdfTestInsertedPayloads.length === 0 && pdfFormAttrs.get('aria-invalid') === 'true' && pdfInputFocused === true;

  // 2) Terima input kosong -> pdf_url: null, pdf_filename: ''
  pdfFormInputs.get('new-mod-pdf').value = '';
  await pdfApp.submitNewModuleForm({ preventDefault: () => {} });
  const emptyPdfPayload = pdfTestInsertedPayloads[0] || null;

  // 3) Terima URL https:// valid -> pdf_url tersimpan & pdf_filename dari segmen URL
  pdfFormInputs.get('new-mod-pdf').value = 'https://cdn.example.org/modul/bab-3-penyesuaian.pdf';
  await pdfApp.submitNewModuleForm({ preventDefault: () => {} });
  const validPdfPayload = pdfTestInsertedPayloads[1] || null;

  check(
    'PDF Materi (Admin Modal & Upload): #new-mod-pdf opsional kosong, ekstrak dokumen tidak mengisi #new-mod-pdf, submit menolak nama file mentah dan menyimpan null atau URL https:// valid',
    pdfInputTag.includes('type="url"') &&
      pdfInputTag.includes('value=""') &&
      !pdfInputTag.includes('required') &&
      pdfModalHtml.includes('tidak diunggah ke server') &&
      mdAfterExtract.includes('Isi ringkasan asli dari file lokal.') &&
      pdfAfterExtract === '' &&
      rejectedPlainFilename &&
      emptyPdfPayload?.pdf_url === null &&
      emptyPdfPayload?.pdf_filename === '' &&
      validPdfPayload?.pdf_url === 'https://cdn.example.org/modul/bab-3-penyesuaian.pdf' &&
      validPdfPayload?.pdf_filename === 'bab-3-penyesuaian.pdf' &&
      !pdfFormAttrs.has('aria-invalid'),
    `rejected=${rejectedPlainFilename} empty=${JSON.stringify(emptyPdfPayload)} valid=${JSON.stringify(validPdfPayload)}`
  );

  // 1i. UI Bersih Konten (Bagian 1): Shell, Tamu, Beranda, Profil, & hapus renderBlueprintArchitectureView / kode mati / diagram
  const readmeSource = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
  check(
    'UI Bersih (Bagian 1): Bar status atas (.demo-rbac-bar), renderBlueprintArchitectureView, fungsi mati, dan 2 gambar diagram sudah dihapus',
    !indexHtmlSource.includes('demo-rbac-bar') &&
      !indexHtmlSource.includes('active-role-indicator') &&
      !appSource.includes('renderBlueprintArchitectureView') &&
      !appSource.includes('renderRbacTopBar') &&
      !appSource.includes('renderChapterProgressCard') &&
      !appSource.includes('openProfileModal') &&
      !appSource.includes('openAdminAccessPromptModal') &&
      !appSource.includes('resetDailyQuizDemo') &&
      !appSource.includes('loadSampleParserBatch') &&
      !fs.existsSync(path.join(REPO_ROOT, 'assets', 'diagram-parser-quiz.png')) &&
      !fs.existsSync(path.join(REPO_ROOT, 'assets', 'diagram-architecture.png')) &&
      !readmeSource.includes('diagram-parser-quiz.png') &&
      !readmeSource.includes('diagram-architecture.png'),
    'Legacy topbar, blueprint view, dead function, or diagram asset still present'
  );

  // Uji Halaman Tamu (1 tombol login utama + tautan kecil admin, 0 tombol login ganda di header)
  const guestApp = loadAppHelpers();
  guestApp.init();
  const guestHtml = guestApp.__mainEl.innerHTML;
  const guestGoogleBtns = (guestHtml.match(/google-oauth-btn/g) || []).length;
  check(
    'UI Bersih (Halaman Tamu): hanya 1 tombol login utama Google, tautan kecil admin, dan 0 tombol login ganda di header atas',
    guestGoogleBtns === 1 &&
      guestHtml.includes('admin-login-link') &&
      guestHtml.includes('Masuk sebagai Pengajar / Admin') &&
      !guestHtml.includes('Jalur Login Khusus Admin') &&
      guestApp.__headerUserEl.innerHTML.trim() === '',
    `googleBtns=${guestGoogleBtns} headerSlot=${guestApp.__headerUserEl.innerHTML}`
  );

  // Uji Beranda & Profil: Beranda punya Kuis + reset countdown + Streak + 1 kartu "Lanjutkan Bab Berikutnya" (tanpa daftar semua bab); Profil hanya data akun & Keluar (tanpa daftar bab & tanpa Reset Papan Peringkat)
  const uiPart1App = loadAppHelpers({
    initialStorage: {
      club_akl_tarcisius_prod_v3: JSON.stringify({
        currentUser: {
          id: '33333333-3333-4333-8333-333333333333',
          email: 'siswa-ui1@example.invalid',
          full_name: 'Siswa UI Satu',
          role: 'student',
          grade: 'XI',
          nis: '250111',
          is_onboarded: true,
          total_xp: 240,
          current_streak: 2,
          streak_freezes: 0,
        },
        currentView: 'beranda',
        completedModuleIds: ['mod-ui-1'],
      }),
    },
  });
  uiPart1App.__sandbox.window.CLUB_AKL_DATA.learningModules = [
    { id: 'mod-ui-1', topic_id: 'bab-1', chapter_order: 1, title: 'Bab 1: Dasar Akuntansi', description: 'Desk 1', youtube_video_id: 'dQw4w9WgXcQ', video_chapters: [] },
    { id: 'mod-ui-2', topic_id: 'bab-2', chapter_order: 2, title: 'Bab 2: Jurnal Umum', description: 'Desk 2', youtube_video_id: 'dQw4w9WgXcQ', video_chapters: [] },
    { id: 'mod-ui-3', topic_id: 'bab-3', chapter_order: 3, title: 'Bab 3: Buku Besar', description: 'Desk 3', youtube_video_id: 'dQw4w9WgXcQ', video_chapters: [] },
  ];
  uiPart1App.init();
  const berandaUiHtml = uiPart1App.__mainEl.innerHTML;

  uiPart1App.navigate('profil');
  const profilUiHtml = uiPart1App.__mainEl.innerHTML;

  check(
    'UI Bersih (Beranda & Profil): Beranda menampilkan Kuis + hitung mundur reset + Streak + 1 kartu Lanjutkan Bab Berikutnya (tanpa daftar semua bab), dan Profil hanya data akun + Keluar',
    berandaUiHtml.includes('Mulai Kuis Hari Ini') &&
      berandaUiHtml.includes('data-wib-reset-countdown') &&
      berandaUiHtml.includes('Streak Harian') &&
      berandaUiHtml.includes('Lanjutkan Bab Berikutnya') &&
      berandaUiHtml.includes('Bab 2: Jurnal Umum') &&
      !berandaUiHtml.includes('Bab 3: Buku Besar') &&
      !berandaUiHtml.includes('ID: PAKET-AKL') &&
      profilUiHtml.includes('Siswa UI Satu') &&
      profilUiHtml.includes('siswa-ui1@example.invalid') &&
      profilUiHtml.includes('Keluar') &&
      !profilUiHtml.includes('Bab 1: Dasar Akuntansi') &&
      !profilUiHtml.includes('Bab 2: Jurnal Umum') &&
      !profilUiHtml.includes('Reset Papan Peringkat'),
    'Beranda or Profil single-place check failed'
  );

  // Uji Bagian 2: Materi (1 tombol latihan & 1 tombol PDF per bab aktif) + Kuis (aturan XP/streak akurat & bahasa siswa, tanpa simulasi sinyal putus)
  uiPart1App.__sandbox.window.CLUB_AKL_DATA.learningModules[0].pdf_url = 'https://cdn.example.org/modul/bab-1.pdf';
  uiPart1App.navigate('materi');
  const materiUiHtml = uiPart1App.__mainEl.innerHTML;
  const practiceBtnCount = (materiUiHtml.match(/data-action="start-topic-practice"/g) || []).length;
  const materiPdfBtnCount = (materiUiHtml.match(/data-action="download-module-pdf"/g) || []).length;

  uiPart1App.navigate('kuis');
  const kuisIdleHtml = uiPart1App.__mainEl.innerHTML;
  check(
    'UI Bersih (Bagian 2 — Materi & Kuis): tombol latihan & PDF tidak dobel di Materi, aturan XP/streak di Kuis cocok dengan submit_daily_quiz, dan simulasi sinyal putus dihapus',
    practiceBtnCount === 1 &&
      materiPdfBtnCount === 1 &&
      !appSource.includes('toggleOfflineSimulation') &&
      kuisIdleHtml.includes('data-wib-reset-countdown') &&
      kuisIdleHtml.includes('Satu percobaan untuk tiap kuis harian') &&
      kuisIdleHtml.includes('sebelum 00:00 WIB tetap boleh diselesaikan sesuai sisa waktunya') &&
      kuisIdleHtml.includes('dikumpulkan saat aplikasi terbuka') &&
      kuisIdleHtml.includes('minimal 60% benar (dibulatkan ke atas') &&
      kuisIdleHtml.includes('bukan penilaian dari draf karena terlambat') &&
      kuisIdleHtml.includes('semua soal paket terjawab (A–E)'),
    `practiceBtns=${practiceBtnCount} pdfBtns=${materiPdfBtnCount}`
  );

  // Uji Bagian 3: Peringkat & Panel Admin bersih, Lihat JSON dihapus, Reset Papan Peringkat terisolasi + konfirmasi wajib, dan audit teks terender bebas istilah teknis
  const resetRpcCalls = [];
  const sampleModulesUi3 = [
    {
      id: 'mod-ui3-1',
      topic_id: 'bab-1',
      track: 'kelas_x',
      track_label: 'Bab 1',
      chapter_order: 1,
      title: 'Bab 1: Persamaan Dasar Akuntansi',
      description: 'Pengantar Aset = Liabilitas + Ekuitas',
      content_markdown: '## Konsep Inti\nDebit dan kredit harus seimbang.',
      pdf_filename: 'Bab-1-Persamaan.pdf',
      pdf_url: 'https://cdn.example.org/modul/bab-1.pdf',
      youtube_video_id: 'dQw4w9WgXcQ',
      video_chapters: [{ time: '00:45', seconds: 45, title: 'Konsep Aset', summary: 'Penjelasan aset lancar' }],
      xp_reward: 20,
      is_published: true,
    },
  ];
  const sampleLeaderboardUi3 = [
    {
      id: '44444444-4444-4444-8444-444444444444',
      full_name: 'Siswa UI Tiga',
      email: 'siswa-ui3@example.invalid',
      grade: 'XI',
      nis: '250333',
      is_competition_team: false,
      weekly_xp: 260,
      total_xp: 480,
      current_streak: 3,
      streak_freezes: 1,
      avg_duration_sec: 410,
    },
  ];
  const sampleQuizQuestionsUi3 = [
    {
      id: 'q-ui3-1',
      number: 1,
      topic_tag: 'Jurnal Umum',
      question_text: 'Saldo normal akun Kas berada di sisi?',
      options: { A: 'Debit', B: 'Kredit', C: 'Ekuitas', D: 'Pendapatan', E: 'Beban' },
      correct_option: 'A',
      explanation_text: 'Kas adalah aset lancar dengan saldo normal di sisi debit.',
      journal_illustration: [{ date: '01 Nov', account: 'Kas', ref: '1-101', debit: '1.000.000', kredit: '—' }],
    },
  ];

  const makeUi3MockClient = (role = 'admin') => {
    const uid = role === 'admin' ? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3' : '44444444-4444-4444-8444-444444444444';
    const uemail = role === 'admin' ? 'admin-ui3@example.invalid' : 'siswa-ui3@example.invalid';
    return {
      rpc: (fn, params) => {
        if (fn === 'admin_reset_leaderboard') {
          resetRpcCalls.push(params);
          return Promise.resolve({ data: { affectedStudents: 3 }, error: null });
        }
        if (fn === 'get_leaderboard') {
          return Promise.resolve({ data: sampleLeaderboardUi3, error: null });
        }
        if (fn === 'get_topic_practice_questions') {
          return Promise.resolve({ data: sampleQuizQuestionsUi3, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      },
      auth: {
        getSession: () => Promise.resolve({ data: { session: { user: { id: uid, email: uemail } } } }),
      },
      from: (table) => ({
        select: (_cols, opts) => {
          if (table === 'question_bank' && opts?.head) {
            return Promise.resolve({ count: 14, error: null });
          }
          if (table === 'daily_quizzes') {
            return {
              order: () => ({
                range: () =>
                  Promise.resolve({
                    data: [
                      {
                        id: 'dq-ui3-1',
                        package_code: 'PAKET-AKL-UI3',
                        quiz_date: '2026-11-30',
                        title: 'Kuis Harian Akuntansi',
                        duration_seconds: 900,
                        is_active: true,
                        daily_quiz_items: [{ count: 10 }],
                        quiz_attempts: [{ count: 5 }],
                      },
                    ],
                    count: 1,
                    error: null,
                  }),
              }),
            };
          }
          if (table === 'users') {
            return {
              eq: (col, val) => {
                if (col === 'role') {
                  return { order: () => Promise.resolve({ data: sampleLeaderboardUi3, error: null }) };
                }
                return {
                  maybeSingle: () =>
                    Promise.resolve({
                      data: {
                        id: uid,
                        email: uemail,
                        full_name: role === 'admin' ? 'Admin UI Tiga' : 'Siswa UI Tiga',
                        role,
                        grade: 'XI',
                        nis: '250333',
                        is_onboarded: true,
                        total_xp: 480,
                        weekly_xp: 260,
                        current_streak: 3,
                        streak_freezes: 1,
                        avg_duration_sec: 410,
                      },
                      error: null,
                    }),
                };
              },
            };
          }
          if (table === 'user_module_progress') return { eq: () => Promise.resolve({ data: [], error: null }) };
          if (table === 'learning_modules') {
            return { eq: () => ({ order: () => Promise.resolve({ data: sampleModulesUi3, error: null }) }) };
          }
          return Promise.resolve({ data: [], error: null });
        },
      }),
    };
  };

  // Helper ekstraksi teks visual yang dirender (bukan source code / atribut / komentar HTML)
  const extractVisibleText = (html) =>
    String(html || '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|datalist)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();

  const renderedSnippets = [];
  const captureView = (label, html) => renderedSnippets.push({ label, text: extractVisibleText(html) });

  // 1) Guest + Login modals
  captureView('guest-landing', guestHtml);
  guestApp.openGoogleLoginModal('', 'student');
  captureView('modal-login-student', guestApp.__modalEl.innerHTML);
  guestApp.openGoogleLoginModal('', 'admin');
  captureView('modal-login-admin', guestApp.__modalEl.innerHTML);

  // 2) Student: Beranda (idle, in_progress, submitted), Materi (baca & video), Kuis (idle, in_progress, submitted + confirm modal), Peringkat, Profil, Onboarding, PWA
  const stuUi3BaseUser = {
    id: '44444444-4444-4444-8444-444444444444',
    email: 'siswa-ui3@example.invalid',
    full_name: 'Siswa UI Tiga',
    role: 'student',
    grade: 'XI',
    nis: '250333',
    is_onboarded: true,
    total_xp: 480,
    weekly_xp: 260,
    current_streak: 3,
    streak_freezes: 1,
    avg_duration_sec: 410,
  };
  const stuIdleApp = loadAppHelpers({
    initialStorage: {
      club_akl_tarcisius_prod_v3: JSON.stringify({ currentUser: stuUi3BaseUser, currentView: 'beranda' }),
    },
    mockSupabaseClient: makeUi3MockClient('student'),
  });
  stuIdleApp.__sandbox.window.CLUB_AKL_DATA.learningModules = sampleModulesUi3;
  stuIdleApp.__sandbox.window.CLUB_AKL_DATA.leaderboardUsers = sampleLeaderboardUi3;
  stuIdleApp.init();
  await new Promise((r) => setTimeout(r, 15));
  captureView('student-beranda-idle', stuIdleApp.__mainEl.innerHTML);
  stuIdleApp.navigate('materi');
  stuIdleApp.setStudyModeTab('baca');
  captureView('student-materi-baca', stuIdleApp.__mainEl.innerHTML);
  stuIdleApp.setStudyModeTab('video');
  captureView('student-materi-video', stuIdleApp.__mainEl.innerHTML);
  stuIdleApp.navigate('kuis');
  captureView('student-kuis-idle', stuIdleApp.__mainEl.innerHTML);
  stuIdleApp.navigate('peringkat');
  captureView('student-peringkat', stuIdleApp.__mainEl.innerHTML);
  stuIdleApp.navigate('profil');
  captureView('student-profil', stuIdleApp.__mainEl.innerHTML);
  stuIdleApp.openOnboardingModal();
  captureView('modal-onboarding', stuIdleApp.__modalEl.innerHTML);
  stuIdleApp.openPwaInstallModal();
  captureView('modal-pwa', stuIdleApp.__modalEl.innerHTML);

  // Student in_progress Beranda + Kuis aktif + modal konfirmasi kumpul
  const stuProgApp = loadAppHelpers({
    initialStorage: {
      club_akl_tarcisius_prod_v3: JSON.stringify({
        currentUser: stuUi3BaseUser,
        currentView: 'beranda',
        quizSession: {
          attemptId: 'att-ui3-prog',
          status: 'in_progress',
          startedAt: Date.now() - 120000,
          expiresAt: Date.now() + 780000,
          currentQuestionIdx: 0,
          answers: {},
          questions: sampleQuizQuestionsUi3,
        },
      }),
    },
  });
  stuProgApp.__sandbox.window.CLUB_AKL_DATA.learningModules = sampleModulesUi3;
  stuProgApp.__sandbox.window.CLUB_AKL_DATA.dailyQuizPackage.questions = sampleQuizQuestionsUi3;
  stuProgApp.init();
  const berandaInProgressHtml = stuProgApp.__mainEl.innerHTML;
  captureView('student-beranda-in-progress', berandaInProgressHtml);
  stuProgApp.navigate('kuis');
  captureView('student-kuis-in-progress', stuProgApp.__mainEl.innerHTML);
  stuProgApp.confirmSubmitQuizModal();
  captureView('modal-confirm-submit-incomplete', stuProgApp.__modalEl.innerHTML);

  // Student submitted Beranda + Kuis review
  const stuSubApp = loadAppHelpers({
    initialStorage: {
      club_akl_tarcisius_prod_v3: JSON.stringify({
        currentUser: stuUi3BaseUser,
        currentView: 'beranda',
        quizSession: {
          attemptId: 'att-ui3-sub',
          status: 'submitted',
          currentQuestionIdx: 0,
          answers: { 'q-ui3-1': 'A' },
          questions: sampleQuizQuestionsUi3,
          result: {
            score: 100,
            correctCount: 1,
            totalQuestions: 1,
            answeredCount: 1,
            durationSec: 120,
            baseXp: 100,
            accuracyXp: 15,
            perfectBonus: 50,
            speedBonus: 25,
            totalXpEarned: 190,
            streakEligible: true,
            usedSavedDraft: false,
            isMentorPreview: false,
          },
        },
      }),
    },
  });
  stuSubApp.__sandbox.window.CLUB_AKL_DATA.learningModules = sampleModulesUi3;
  stuSubApp.__sandbox.window.CLUB_AKL_DATA.dailyQuizPackage.questions = sampleQuizQuestionsUi3;
  stuSubApp.init();
  captureView('student-beranda-submitted', stuSubApp.__mainEl.innerHTML);
  stuSubApp.navigate('kuis');
  captureView('student-kuis-submitted', stuSubApp.__mainEl.innerHTML);

  // 3) Admin: Peringkat, Profil, Panel Admin Tab 1..4, Modal Tambah Bab, Modal Tabel, & Dialog Reset Papan Peringkat
  const admUi3App = loadAppHelpers({
    initialStorage: {
      club_akl_tarcisius_prod_v3: JSON.stringify({
        currentUser: {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
          email: 'admin-ui3@example.invalid',
          full_name: 'Admin UI Tiga',
          role: 'admin',
          is_onboarded: true,
        },
        currentView: 'peringkat',
      }),
    },
    mockSupabaseClient: makeUi3MockClient('admin'),
  });
  admUi3App.__sandbox.window.CLUB_AKL_DATA.learningModules = sampleModulesUi3;
  admUi3App.__sandbox.window.CLUB_AKL_DATA.leaderboardUsers = sampleLeaderboardUi3;
  admUi3App.init();
  await new Promise((r) => setTimeout(r, 15));

  admUi3App.navigate('peringkat');
  const admPeringkatHtml = admUi3App.__mainEl.innerHTML;
  captureView('admin-peringkat', admPeringkatHtml);

  admUi3App.navigate('profil');
  const admProfilHtml = admUi3App.__mainEl.innerHTML;
  captureView('admin-profil', admProfilHtml);

  admUi3App.navigate('admin');
  admUi3App.setAdminTab('parser');
  admUi3App.addManualStagingQuestion();
  const admTab1Html = admUi3App.__mainEl.innerHTML;
  captureView('admin-tab1-parser', admTab1Html);
  admUi3App.openAttachTableModal(0);
  captureView('modal-attach-table', admUi3App.__modalEl.innerHTML);

  admUi3App.setAdminTab('schedule');
  await new Promise((r) => setTimeout(r, 15));
  captureView('admin-tab2-schedule', admUi3App.__mainEl.innerHTML);

  admUi3App.setAdminTab('modules');
  captureView('admin-tab3-modules', admUi3App.__mainEl.innerHTML);
  admUi3App.openAddModuleModal();
  captureView('modal-add-module', admUi3App.__modalEl.innerHTML);

  admUi3App.setAdminTab('rbac');
  await new Promise((r) => setTimeout(r, 15));
  const admTab4Html = admUi3App.__mainEl.innerHTML;
  captureView('admin-tab4-rbac', admTab4Html);

  // Uji Dialog Reset Papan Peringkat: teks dampak akurat + checkbox wajib untuk KEDUA opsi (weekly & all)
  admUi3App.openResetLeaderboardDialog();
  const dlg1 = admUi3App.__sandbox.document.getElementById('reset-leaderboard-dialog');
  const dlg1Html = dlg1?.innerHTML || '';
  captureView('dialog-reset-leaderboard', dlg1Html);
  const dlg1Check = dlg1?.querySelector('#reset-lb-confirm-check');
  const dlg1Weekly = dlg1?.querySelector('#reset-lb-btn-weekly');
  const dlg1All = dlg1?.querySelector('#reset-lb-btn-all');
  const initiallyDisabledBoth = dlg1Weekly?.disabled === true && dlg1All?.disabled === true;
  // Tutup paksa dengan returnValue='all' saat checkbox BELUM dicentang -> tidak boleh memanggil RPC!
  dlg1?.close('all');
  await new Promise((r) => setTimeout(r, 10));
  const blockedWithoutCheckbox = resetRpcCalls.length === 0 && dlg1?.returnValue === '';

  // Buka lagi, centang checkbox -> KEDUA tombol aktif, lalu pilih 'weekly'
  admUi3App.openResetLeaderboardDialog();
  const dlg2 = admUi3App.__sandbox.document.getElementById('reset-leaderboard-dialog');
  const dlg2Check = dlg2?.querySelector('#reset-lb-confirm-check');
  const dlg2Weekly = dlg2?.querySelector('#reset-lb-btn-weekly');
  const dlg2All = dlg2?.querySelector('#reset-lb-btn-all');
  dlg2Check.checked = true;
  dlg2Check.dispatchEvent('change');
  const enabledBothAfterCheck = dlg2Weekly?.disabled === false && dlg2All?.disabled === false;
  dlg2.close('weekly');
  await new Promise((r) => setTimeout(r, 15));

  // Buka lagi, centang checkbox, lalu pilih 'all'
  admUi3App.openResetLeaderboardDialog();
  const dlg3 = admUi3App.__sandbox.document.getElementById('reset-leaderboard-dialog');
  const dlg3Check = dlg3?.querySelector('#reset-lb-confirm-check');
  dlg3Check.checked = true;
  dlg3Check.dispatchEvent('change');
  dlg3.close('all');
  await new Promise((r) => setTimeout(r, 15));

  check(
    'UI Bersih (Bagian 3 — Peringkat, Admin & Reset Papan Peringkat): Lihat JSON dihapus, Reset terisolasi di Tab 4, dampak weekly/all + XP bab akurat, dan checkbox wajib mengaktifkan kedua opsi',
    !appSource.includes('openRawJsonPreviewModal') &&
      !admTab1Html.includes('Lihat JSON') &&
      !admPeringkatHtml.includes('Reset Papan Peringkat') &&
      !admPeringkatHtml.includes('openResetLeaderboardDialog') &&
      !admProfilHtml.includes('Reset Papan Peringkat') &&
      admTab4Html.includes('danger-zone-box') &&
      admTab4Html.includes('Tindakan Sensitif: Reset Papan Peringkat') &&
      admTab4Html.includes('openResetLeaderboardDialog()') &&
      berandaInProgressHtml.includes('Lanjutkan Kuis Hari Ini') &&
      berandaInProgressHtml.includes('data-wib-reset-countdown') &&
      dlg1Html.includes('hanya mengubah <strong>XP mingguan</strong> seluruh siswa menjadi 0') &&
      dlg1Html.includes('XP bab materi yang sudah pernah selesai tidak bisa diklaim ulang') &&
      dlg1Html.includes('autofocus') &&
      initiallyDisabledBoth &&
      blockedWithoutCheckbox &&
      enabledBothAfterCheck &&
      resetRpcCalls.length === 2 &&
      resetRpcCalls[0]?.p_scope === 'weekly' &&
      resetRpcCalls[1]?.p_scope === 'all',
    `initDis=${initiallyDisabledBoth} blocked=${blockedWithoutCheckbox} enabled=${enabledBothAfterCheck} rpcCalls=${JSON.stringify(resetRpcCalls)}`
  );

  // Audit istilah teknis pada TEKS TERENDER (bukan source code!) di seluruh tampilan & modal
  const bannedVisiblePatterns = [
    { name: 'expires_at', re: /expires_at/i },
    { name: 'correct_option', re: /correct_option/i },
    { name: 'question_bank', re: /question_bank/i },
    { name: 'practice_questions', re: /practice_questions/i },
    { name: 'RPC', re: /\bRPC\b/ },
    { name: 'RLS', re: /\bRLS\b/ },
    { name: 'ID Paket', re: /ID\s*:?\s*Paket/i },
    { name: 'ID: PAKET-', re: /ID:\s*PAKET-/i },
    { name: 'Strict Server Timer', re: /Strict Server Timer/i },
    { name: 'Retensi', re: /\bRetensi\b/i },
    { name: 'Multi-Document Parser', re: /Multi-Document Parser/i },
    { name: 'FR-*', re: /\bFR-(?:AUTH|QUIZ|CMS|LEARN|GAMIF)/i },
    { name: 'PRD BAB', re: /\bPRD\s+BAB\b/i },
    { name: 'HTTP 403', re: /HTTP\s+403/i },
    { name: 'Lihat JSON', re: /Lihat\s+JSON/i },
    { name: 'Simulasikan Sinyal', re: /Simulasikan\s+Sinyal/i },
  ];
  const visibleJargonHits = [];
  for (const snap of renderedSnippets) {
    for (const pat of bannedVisiblePatterns) {
      if (pat.re.test(snap.text)) {
        visibleJargonHits.push(`${snap.label}:${pat.name}`);
      }
    }
  }
  check(
    `UI Bersih (Audit Teks Terender): 0 istilah teknis muncul di teks visual pada seluruh ${renderedSnippets.length} tampilan & modal`,
    renderedSnippets.length >= 20 && visibleJargonHits.length === 0,
    `hits=${JSON.stringify(visibleJargonHits)}`
  );

  const parsedNoKey = AppHelpers.parseRawDocumentTextToQuestions(
    '1. Akun kas bersaldo normal di sisi?\nA. Debit\nB. Kredit\nC. Neraca\nD. Beban\nE. Modal',
    'Latihan.txt'
  );
  check(
    'Parser tidak mengisi default "A" ketika soal tidak memiliki kunci jawaban eksplisit',
    parsedNoKey.length === 1 && parsedNoKey[0].correct_option === '',
    JSON.stringify(parsedNoKey)
  );

  const valRejectNoKey = AppHelpers.validateStagingQuestionsForPublish(parsedNoKey, 'question_bank');
  check(
    'validateStagingQuestionsForPublish menolak soal tanpa kunci jawaban valid (A–E)',
    valRejectNoKey.valid === false && valRejectNoKey.errors.some((e) => e.includes('kunci jawaban valid')),
    JSON.stringify(valRejectNoKey)
  );

  const parsedWithKey = AppHelpers.parseRawDocumentTextToQuestions(
    '1. Akun kas bersaldo normal di sisi?\nA. Debit\nB. Kredit\nC. Neraca\nD. Beban\nE. Modal\nKunci: A\nPembahasan: Aset bertambah di debit.',
    'Latihan.txt'
  );
  const valRejectPracticeNoTopic = AppHelpers.validateStagingQuestionsForPublish(parsedWithKey, 'practice_questions');
  check(
    'validateStagingQuestionsForPublish menolak publikasi practice_questions tanpa topic_id',
    valRejectPracticeNoTopic.valid === false && valRejectPracticeNoTopic.errors.some((e) => e.includes('topic_id')),
    JSON.stringify(valRejectPracticeNoTopic)
  );

  parsedWithKey[0].topic_id = 'bab-1';
  const valAcceptPractice = AppHelpers.validateStagingQuestionsForPublish(parsedWithKey, 'practice_questions');
  check(
    'validateStagingQuestionsForPublish meloloskan soal practice_questions lengkap (kunci + topic_id)',
    valAcceptPractice.valid === true,
    JSON.stringify(valAcceptPractice)
  );

  const nowWib = new Date(Date.now() + 7 * 3600000);
  const fmtIso = (deltaDays) => {
    const d = new Date(nowWib.getTime() + deltaDays * 86400000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  };
  check(
    'getEffectiveActiveStreak mengembalikan 0 untuk streak putus (gap=2 tanpa freeze & gap=3 dengan freeze) dan mempertahankan aktif/terproteksi freeze',
    AppHelpers.getEffectiveActiveStreak({ current_streak: 5, last_quiz_date: fmtIso(-2), streak_freezes: 0 }) === 0 &&
      AppHelpers.getEffectiveActiveStreak({ current_streak: 5, last_quiz_date: fmtIso(-3), streak_freezes: 2 }) === 0 &&
      AppHelpers.getEffectiveActiveStreak({ current_streak: 5, last_quiz_date: fmtIso(-2), streak_freezes: 1 }) === 5 &&
      AppHelpers.getEffectiveActiveStreak({ current_streak: 5, last_quiz_date: fmtIso(-1), streak_freezes: 0 }) === 5,
    'effective streak mismatch'
  );

  // ===========================================================================
  // 2. HTTP / REST / AUTH / EDGE FUNCTION / PARALLEL SUBMIT INTEGRATION (LOKAL)
  // ===========================================================================
  psql(`
    DELETE FROM public.quiz_attempts;
    DELETE FROM public.daily_quiz_items;
    DELETE FROM public.daily_quizzes;
    DELETE FROM public.question_bank;
    DELETE FROM public.practice_questions;
    DELETE FROM public.learning_modules;
    INSERT INTO private.admin_emails (email) VALUES ('${adminEmail}') ON CONFLICT DO NOTHING;
    INSERT INTO public.learning_modules (id, title, description, track, track_label, chapter_order, youtube_video_id, xp_reward, is_published)
    VALUES
      ('mod-${runTag}-pub', 'Bab 1: Uji Integrasi', 'Terbit', 'kelas_x', 'Bab 1', 1, 'M7lc1UVf-VE', 20, TRUE),
      ('mod-${runTag}-draft', 'Bab 2: Draft', 'Draft', 'kelas_x', 'Bab 2', 2, 'M7lc1UVf-VE', 20, FALSE);
    INSERT INTO public.question_bank (id, number, track, topic_id, topic_tag, question_text, options, correct_option, explanation_text)
    SELECT 'qb-${runTag}-' || lpad(i::text, 2, '0'), i, 'kelas_x', 'bab-1', 'Jurnal', 'Soal ' || i,
           '{"A":"1","B":"2","C":"3","D":"4","E":"5"}'::jsonb, 'B', 'Kunci B'
    FROM generate_series(1, 9) AS i;
  `);

  const createUser = async (email, fullName) => {
    assertLocalUrl(API_URL);
    const res = await req(`${API_URL}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
      body: { email, password: TEST_USER_SECRET, email_confirm: true, user_metadata: { full_name: fullName } },
    });
    if (!res.ok || !res.json?.id) throw new Error(`Create user failed (${email}): HTTP ${res.status}`);
    return res.json.id;
  };

  const loginUser = async (email) => {
    assertLocalUrl(API_URL);
    const res = await req(`${API_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      body: { email, password: TEST_USER_SECRET },
    });
    if (!res.ok || !res.json?.access_token) throw new Error(`Login failed (${email}): HTTP ${res.status}`);
    return res.json.access_token;
  };

  await createUser(adminEmail, 'Admin Integrasi');
  const stu1Id = await createUser(stu1Email, 'Siswa Integrasi 1');
  await createUser(stu2Email, 'Siswa Integrasi 2');
  await createUser(stu3Email, 'Siswa Integrasi 3');
  const stu4Id = await createUser(stu4Email, 'Siswa Paralel 4');

  const adminToken = await loginUser(adminEmail);
  const stu1Token = await loginUser(stu1Email);
  const stu2Token = await loginUser(stu2Email);
  const stu3Token = await loginUser(stu3Email);
  const stu4Token = await loginUser(stu4Email);

  const anonHeaders = { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` };
  const admHeaders = { apikey: ANON_KEY, Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' };
  const stu1Headers = { apikey: ANON_KEY, Authorization: `Bearer ${stu1Token}`, 'Content-Type': 'application/json' };
  const stu2Headers = { apikey: ANON_KEY, Authorization: `Bearer ${stu2Token}`, 'Content-Type': 'application/json' };
  const stu3Headers = { apikey: ANON_KEY, Authorization: `Bearer ${stu3Token}`, 'Content-Type': 'application/json' };
  const stu4Headers = { apikey: ANON_KEY, Authorization: `Bearer ${stu4Token}`, 'Content-Type': 'application/json' };

  // 2a. Bank < 10 ditolak (422 INSUFFICIENT_QUESTION_BANK)
  const efInsufficient = await req(`${API_URL}/functions/v1/quiz-api?autostart=false`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${stu1Token}` },
  });
  check(
    'Edge Function quiz-api menolak bank < 10 dengan 422 INSUFFICIENT_QUESTION_BANK',
    efInsufficient.status === 422 && efInsufficient.json?.error === 'INSUFFICIENT_QUESTION_BANK',
    `status=${efInsufficient.status} ${efInsufficient.text}`
  );

  psql(`
    INSERT INTO public.question_bank (id, number, track, topic_id, topic_tag, question_text, options, correct_option, explanation_text)
    SELECT 'qb-${runTag}-' || lpad(i::text, 2, '0'), i, 'kelas_x', 'bab-1', 'Jurnal', 'Soal ' || i,
           '{"A":"1","B":"2","C":"3","D":"4","E":"5"}'::jsonb, 'B', 'Kunci B'
    FROM generate_series(10, 12) AS i;
  `);

  // 2b. Pre-start idle, submit tanpa sesi, start, draft, expired draft, late submit incomplete draft
  const efIdle = await req(`${API_URL}/functions/v1/quiz-api?autostart=false`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${stu1Token}` },
  });
  check(
    'quiz-api GET autostart=false mengembalikan idle, questions=[], package.question_count=10',
    efIdle.ok && efIdle.json?.status === 'idle' && efIdle.json?.questions?.length === 0 && efIdle.json?.package?.question_count === 10,
    `status=${efIdle.status} ${efIdle.text}`
  );

  const efNoStart = await req(`${API_URL}/functions/v1/quiz-api`, {
    method: 'POST',
    headers: stu1Headers,
    body: { action: 'submit', attemptId: '99999999-9999-4999-8999-999999999999', answers: {} },
  });
  check(
    'quiz-api POST submit tanpa sesi mengembalikan 400 SESSION_NOT_STARTED',
    efNoStart.status === 400 && efNoStart.json?.error === 'SESSION_NOT_STARTED',
    `status=${efNoStart.status} ${efNoStart.text}`
  );

  const efStart1 = await req(`${API_URL}/functions/v1/quiz-api?autostart=true`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${stu1Token}` },
  });
  const attempt1Id = efStart1.json?.attemptId;
  const pkgIds = (efStart1.json?.questions || []).map((q) => q.id);
  check(
    'quiz-api GET autostart=true memulai sesi dengan attemptId & 10 soal tanpa kunci',
    efStart1.ok && Boolean(attempt1Id) && pkgIds.length === 10 && !('correct_option' in efStart1.json.questions[0]),
    `status=${efStart1.status}`
  );

  const efDraft1 = await req(`${API_URL}/functions/v1/quiz-api`, {
    method: 'POST',
    headers: stu1Headers,
    body: { action: 'draft', attemptId: attempt1Id, answers: { [pkgIds[0]]: 'B' } },
  });
  check('quiz-api POST draft sebelum expires_at berhasil', efDraft1.ok && efDraft1.json?.saved === true, efDraft1.text);

  psql(`UPDATE public.quiz_attempts SET expires_at = NOW() - INTERVAL '20 seconds' WHERE id = '${attempt1Id}'::uuid;`);

  const efDraftExp = await req(`${API_URL}/functions/v1/quiz-api`, {
    method: 'POST',
    headers: stu1Headers,
    body: { action: 'draft', attemptId: attempt1Id, answers: Object.fromEntries(pkgIds.map((id) => [id, 'B'])) },
  });
  check(
    'quiz-api POST draft setelah expires_at mengembalikan 409 QUIZ_EXPIRED',
    efDraftExp.status === 409 && efDraftExp.json?.error === 'QUIZ_EXPIRED',
    `status=${efDraftExp.status} ${efDraftExp.text}`
  );

  const efLateSub1 = await req(`${API_URL}/functions/v1/quiz-api`, {
    method: 'POST',
    headers: stu1Headers,
    body: { action: 'submit', attemptId: attempt1Id, answers: Object.fromEntries(pkgIds.map((id) => [id, 'B'])) },
  });
  check(
    'quiz-api POST submit terlambat (> +15s) menilai draf tidak lengkap (answeredCount=1, streakEligible=false, usedSavedDraft=true, XP=115)',
    efLateSub1.ok &&
      efLateSub1.json?.usedSavedDraft === true &&
      efLateSub1.json?.answeredCount === 1 &&
      efLateSub1.json?.streakEligible === false &&
      efLateSub1.json?.result?.totalXpEarned === 115 &&
      efLateSub1.json?.userStats?.current_streak === 0,
    `status=${efLateSub1.status} ${efLateSub1.text}`
  );

  // 2c. Student 2: submit kosong {} -> XP=0
  const efStart2 = await req(`${API_URL}/functions/v1/quiz-api?autostart=true`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${stu2Token}` },
  });
  const efEmptySub2 = await req(`${API_URL}/functions/v1/quiz-api`, {
    method: 'POST',
    headers: stu2Headers,
    body: { action: 'submit', attemptId: efStart2.json?.attemptId, answers: {} },
  });
  check(
    'quiz-api POST submit kosong menghasilkan XP=0, answeredCount=0, streakEligible=false',
    efEmptySub2.ok &&
      efEmptySub2.json?.answeredCount === 0 &&
      efEmptySub2.json?.streakEligible === false &&
      efEmptySub2.json?.result?.totalXpEarned === 0,
    `status=${efEmptySub2.status} ${efEmptySub2.text}`
  );

  // 2d. Student 3: submit lengkap 10/10 -> streakEligible=true
  const efStart3 = await req(`${API_URL}/functions/v1/quiz-api?autostart=true`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${stu3Token}` },
  });
  const efFullSub3 = await req(`${API_URL}/functions/v1/quiz-api`, {
    method: 'POST',
    headers: stu3Headers,
    body: { action: 'submit', attemptId: efStart3.json?.attemptId, answers: Object.fromEntries(pkgIds.map((id) => [id, 'B'])) },
  });
  check(
    'quiz-api POST submit lengkap 10/10 menghasilkan streakEligible=true, answeredCount=10, current_streak=1, avg_duration_sec>0',
    efFullSub3.ok &&
      efFullSub3.json?.answeredCount === 10 &&
      efFullSub3.json?.streakEligible === true &&
      efFullSub3.json?.userStats?.current_streak === 1 &&
      efFullSub3.json?.userStats?.avg_duration_sec > 0,
    `status=${efFullSub3.status} ${efFullSub3.text}`
  );

  // 2e. SUBMIT PARALEL (5 request konkuren simultan terhadap attemptId yang sama!)
  const efStart4 = await req(`${API_URL}/functions/v1/quiz-api?autostart=true`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${stu4Token}` },
  });
  const attempt4Id = efStart4.json?.attemptId;
  const fullAns4 = Object.fromEntries(pkgIds.map((id) => [id, 'B']));
  const parallelResponses = await Promise.all(
    Array.from({ length: 5 }, () =>
      req(`${API_URL}/functions/v1/quiz-api`, {
        method: 'POST',
        headers: stu4Headers,
        body: { action: 'submit', attemptId: attempt4Id, answers: fullAns4 },
      })
    )
  );
  const freshCount = parallelResponses.filter((r) => r.ok && r.json?.alreadySubmitted === false).length;
  const dupCount = parallelResponses.filter((r) => r.ok && r.json?.alreadySubmitted === true).length;
  const allOk = parallelResponses.every((r) => r.ok);
  const stu4RowRes = await req(`${API_URL}/rest/v1/users?select=total_xp,weekly_xp,current_streak&id=eq.${stu4Id}`, {
    headers: stu4Headers,
  });
  const stu4Row = stu4RowRes.json?.[0];
  const expectedXp4 = parallelResponses.find((r) => r.json?.alreadySubmitted === false)?.json?.result?.totalXpEarned;
  check(
    'Submit paralel (5x serentak via Promise.all) terkunci atomik: 1x fresh + 4x alreadySubmitted, XP tepat 1x (tanpa double-XP), streak=1',
    allOk &&
      freshCount === 1 &&
      dupCount === 4 &&
      expectedXp4 > 0 &&
      stu4Row?.total_xp === expectedXp4 &&
      stu4Row?.weekly_xp === expectedXp4 &&
      stu4Row?.current_streak === 1,
    `allOk=${allOk} fresh=${freshCount} dup=${dupCount} expectedXp=${expectedXp4} row=${JSON.stringify(stu4Row)}`
  );

  // 2f. Publikasi ke practice_questions + tolak tanpa kunci + isolasi topic_id + ORDER BY sebelum LIMIT 5
  const admPqNoKey = await req(`${API_URL}/rest/v1/practice_questions`, {
    method: 'POST',
    headers: admHeaders,
    body: {
      number: 1,
      track: 'kelas_x',
      topic_id: 'bab-1',
      topic_tag: 'Bab 1',
      question_text: 'Tanpa kunci',
      options: { A: '1', B: '2' },
      correct_option: '',
      explanation_text: 'x',
    },
  });
  check(
    'REST Admin INSERT practice_questions tanpa kunci ditolak DB (400)',
    admPqNoKey.status === 400,
    `status=${admPqNoKey.status} ${admPqNoKey.text}`
  );

  const admPqOk = await req(`${API_URL}/rest/v1/practice_questions`, {
    method: 'POST',
    headers: { ...admHeaders, Prefer: 'return=representation' },
    body: [
      { number: 6, track: 'kelas_x', topic_id: 'bab-1', topic_tag: 'Bab 1', question_text: 'P6', options: { A: '1', B: '2' }, correct_option: 'A', explanation_text: 'A' },
      { number: 2, track: 'kelas_x', topic_id: 'bab-1', topic_tag: 'Bab 1', question_text: 'P2', options: { A: '1', B: '2' }, correct_option: 'A', explanation_text: 'A' },
      { number: 1, track: 'kelas_x', topic_id: 'bab-1', topic_tag: 'Bab 1', question_text: 'P1', options: { A: '1', B: '2' }, correct_option: 'A', explanation_text: 'A' },
      { number: 5, track: 'kelas_x', topic_id: 'bab-1', topic_tag: 'Bab 1', question_text: 'P5', options: { A: '1', B: '2' }, correct_option: 'A', explanation_text: 'A' },
      { number: 4, track: 'kelas_x', topic_id: 'bab-1', topic_tag: 'Bab 1', question_text: 'P4', options: { A: '1', B: '2' }, correct_option: 'A', explanation_text: 'A' },
      { number: 3, track: 'kelas_x', topic_id: 'bab-1', topic_tag: 'Bab 1', question_text: 'P3', options: { A: '1', B: '2' }, correct_option: 'A', explanation_text: 'A' },
      { number: 1, track: 'kelas_x', topic_id: 'bab-2', topic_tag: 'Bab 2', question_text: 'B2', options: { A: '1', B: '2' }, correct_option: 'B', explanation_text: 'B' },
    ],
  });
  check(
    'REST Admin publikasi ke practice_questions berhasil (7 soal)',
    admPqOk.ok && Array.isArray(admPqOk.json) && admPqOk.json.length === 7,
    `status=${admPqOk.status} ${admPqOk.text}`
  );

  const stuDirectPq = await req(`${API_URL}/rest/v1/practice_questions?select=id`, { headers: stu1Headers });
  check(
    'REST Student SELECT langsung practice_questions mengembalikan [] (terproteksi RLS)',
    stuDirectPq.ok && Array.isArray(stuDirectPq.json) && stuDirectPq.json.length === 0,
    stuDirectPq.text
  );

  const stuRpcPqBab1 = await req(`${API_URL}/rest/v1/rpc/get_topic_practice_questions`, {
    method: 'POST',
    headers: stu1Headers,
    body: { p_topic_id: 'bab-1', p_track: 'kelas_x' },
  });
  check(
    'REST Student get_topic_practice_questions(bab-1) mengembalikan 5 soal terurut P1..P5 (ORDER BY sebelum LIMIT 5)',
    stuRpcPqBab1.ok &&
      Array.isArray(stuRpcPqBab1.json) &&
      stuRpcPqBab1.json.length === 5 &&
      stuRpcPqBab1.json.map((q) => q.question_text).join(',') === 'P1,P2,P3,P4,P5',
    stuRpcPqBab1.text
  );

  const stuRpcPqOther = await req(`${API_URL}/rest/v1/rpc/get_topic_practice_questions`, {
    method: 'POST',
    headers: stu1Headers,
    body: { p_topic_id: 'bab-kosong', p_track: 'kelas_x' },
  });
  check(
    'REST Student get_topic_practice_questions hanya berdasarkan topic_id (tanpa fallback track)',
    stuRpcPqOther.ok && Array.isArray(stuRpcPqOther.json) && stuRpcPqOther.json.length === 0,
    stuRpcPqOther.text
  );

  // 2g. RBAC: anon, claim_module_xp, is_competition_team
  const anonUsers = await req(`${API_URL}/rest/v1/users?select=id`, { headers: anonHeaders });
  check('REST anon GET /users ditolak (401/403)', anonUsers.status === 401 || anonUsers.status === 403, `status=${anonUsers.status}`);

  const anonMods = await req(`${API_URL}/rest/v1/learning_modules?select=id`, { headers: anonHeaders });
  check(
    'REST anon GET /learning_modules hanya mengembalikan modul terbit tanpa error schema private',
    anonMods.ok && anonMods.json?.length === 1 && anonMods.json[0].id === `mod-${runTag}-pub`,
    anonMods.text
  );

  const stuClaimDraft = await req(`${API_URL}/rest/v1/rpc/claim_module_xp`, {
    method: 'POST',
    headers: stu1Headers,
    body: { p_module_slug: `mod-${runTag}-draft` },
  });
  check('REST claim_module_xp menolak modul draft', !stuClaimDraft.ok && stuClaimDraft.text.includes('MODULE_NOT_FOUND_OR_UNPUBLISHED'), stuClaimDraft.text);

  const stuClaimPub = await req(`${API_URL}/rest/v1/rpc/claim_module_xp`, {
    method: 'POST',
    headers: stu1Headers,
    body: { p_module_slug: `mod-${runTag}-pub` },
  });
  check('REST claim_module_xp menerima modul terbit (+20 XP)', stuClaimPub.ok && stuClaimPub.json?.xpAwarded === 20, stuClaimPub.text);

  const stuPatchComp = await req(`${API_URL}/rest/v1/users?id=eq.${stu1Id}`, {
    method: 'PATCH',
    headers: stu1Headers,
    body: { is_competition_team: true },
  });
  check('REST Student PATCH is_competition_team ditolak (403)', stuPatchComp.status === 403 || stuPatchComp.status === 401, `status=${stuPatchComp.status}`);

  const admSetComp = await req(`${API_URL}/rest/v1/rpc/admin_set_competition_team`, {
    method: 'POST',
    headers: admHeaders,
    body: { p_user_id: stu1Id, p_is_competition_team: true },
  });
  check('REST Admin RPC admin_set_competition_team berhasil', admSetComp.ok && admSetComp.json?.is_competition_team === true, admSetComp.text);

  // 2h. Bagian A (Live DB & RLS): Admin membaca exact count question_bank, paket, jumlah soal & peserta; Siswa TIDAK boleh baca data khusus Admin!
  const admBankHead = await req(`${API_URL}/rest/v1/question_bank?select=id`, {
    method: 'HEAD',
    headers: { ...admHeaders, Prefer: 'count=exact' },
  });
  const admBankRange = admBankHead.headers.get('content-range') || '';
  const admBankCount = Number(admBankRange.split('/')[1] || 0);
  check(
    'Bagian A (Admin): HEAD question_bank count=exact mengembalikan jumlah asli 12 soal tanpa terpotong',
    admBankHead.ok && admBankCount === 12,
    `status=${admBankHead.status} content-range=${admBankRange}`
  );

  const admQuizHist = await req(
    `${API_URL}/rest/v1/daily_quizzes?select=id,package_code,quiz_date,title,duration_seconds,is_active,daily_quiz_items(count),quiz_attempts(count)&order=quiz_date.desc`,
    { headers: { ...admHeaders, Prefer: 'count=exact' } }
  );
  const firstQuiz = Array.isArray(admQuizHist.json) ? admQuizHist.json[0] : null;
  check(
    'Bagian A (Admin): Query daily_quizzes + embedded count mengembalikan jumlah soal=10 dan jumlah peserta=4 asli dari DB',
    admQuizHist.ok &&
      Boolean(firstQuiz) &&
      firstQuiz.daily_quiz_items?.[0]?.count === 10 &&
      firstQuiz.quiz_attempts?.[0]?.count === 4,
    `status=${admQuizHist.status} body=${admQuizHist.text}`
  );

  const stuBankHead = await req(`${API_URL}/rest/v1/question_bank?select=id`, {
    method: 'HEAD',
    headers: { ...stu1Headers, Prefer: 'count=exact' },
  });
  const stuBankRange = stuBankHead.headers.get('content-range') || '';
  const stuBankCount = Number((stuBankRange.split('/')[1] || '0').replace('*', '0'));
  const stuItemsRes = await req(`${API_URL}/rest/v1/daily_quiz_items?select=daily_quiz_id,question_id`, {
    headers: stu1Headers,
  });
  const stuQuizHistRes = await req(
    `${API_URL}/rest/v1/daily_quizzes?select=id,daily_quiz_items(count),quiz_attempts(count)&order=quiz_date.desc`,
    { headers: stu1Headers }
  );
  const stuFirstQuiz = Array.isArray(stuQuizHistRes.json) ? stuQuizHistRes.json[0] : null;
  const stuAllAttempts = await req(`${API_URL}/rest/v1/quiz_attempts?select=id,user_id`, {
    headers: stu1Headers,
  });
  const stuAllUsers = await req(`${API_URL}/rest/v1/users?select=id,email`, {
    headers: stu1Headers,
  });
  check(
    'Bagian A (RLS Siswa): Siswa TIDAK bisa membaca data khusus Admin (question_bank=0, daily_quiz_items=0, quiz_attempts/users hanya milik sendiri)',
    stuBankCount === 0 &&
      Array.isArray(stuItemsRes.json) &&
      stuItemsRes.json.length === 0 &&
      stuFirstQuiz?.daily_quiz_items?.[0]?.count === 0 &&
      stuFirstQuiz?.quiz_attempts?.[0]?.count === 1 &&
      Array.isArray(stuAllAttempts.json) &&
      stuAllAttempts.json.length === 1 &&
      stuAllAttempts.json[0].user_id === stu1Id &&
      Array.isArray(stuAllUsers.json) &&
      stuAllUsers.json.length === 1 &&
      stuAllUsers.json[0].id === stu1Id,
    `bankRange=${stuBankRange} items=${stuItemsRes.text} quiz=${stuQuizHistRes.text} attempts=${stuAllAttempts.text} users=${stuAllUsers.text}`
  );

  // 2i. PDF Materi (Live DB tanpa migration): Admin bisa menyimpan modul tanpa PDF (pdf_url=null, pdf_filename='') maupun dengan URL PDF asli
  const admModNoPdf = await req(`${API_URL}/rest/v1/learning_modules`, {
    method: 'POST',
    headers: { ...admHeaders, Prefer: 'return=representation' },
    body: {
      id: `mod-${runTag}-nopdf`,
      topic_id: 'bab-nopdf',
      title: 'Bab 3: Tanpa PDF',
      description: 'Modul hanya Markdown + Video',
      track: 'kelas_x',
      track_label: 'Bab 3',
      chapter_order: 3,
      content_markdown: '## Ringkasan Tanpa PDF',
      pdf_filename: '',
      pdf_url: null,
      youtube_video_id: 'dQw4w9WgXcQ',
      youtube_url: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      video_chapters: [],
      xp_reward: 20,
      is_published: true,
    },
  });
  const admModWithPdf = await req(`${API_URL}/rest/v1/learning_modules`, {
    method: 'POST',
    headers: { ...admHeaders, Prefer: 'return=representation' },
    body: {
      id: `mod-${runTag}-withpdf`,
      topic_id: 'bab-withpdf',
      title: 'Bab 4: Dengan PDF Asli',
      description: 'Modul dengan tautan PDF asli',
      track: 'kelas_x',
      track_label: 'Bab 4',
      chapter_order: 4,
      content_markdown: '## Ringkasan Dengan PDF',
      pdf_filename: 'bab-4-asli.pdf',
      pdf_url: 'https://cdn.example.org/modul/bab-4-asli.pdf',
      youtube_video_id: 'dQw4w9WgXcQ',
      youtube_url: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      video_chapters: [],
      xp_reward: 20,
      is_published: true,
    },
  });
  check(
    'PDF Materi (Live DB tanpa migration): Admin INSERT learning_modules dengan pdf_url=null/pdf_filename="" dan dengan pdf_url https:// asli keduanya berhasil (201)',
    admModNoPdf.status === 201 &&
      admModNoPdf.json?.[0]?.pdf_url === null &&
      admModNoPdf.json?.[0]?.pdf_filename === '' &&
      admModWithPdf.status === 201 &&
      admModWithPdf.json?.[0]?.pdf_url === 'https://cdn.example.org/modul/bab-4-asli.pdf' &&
      admModWithPdf.json?.[0]?.pdf_filename === 'bab-4-asli.pdf',
    `noPdf=${admModNoPdf.status}:${admModNoPdf.text} withPdf=${admModWithPdf.status}:${admModWithPdf.text}`
  );

  console.log(`\nINTEGRATION_SUMMARY: passed=${passed}, failed=${failed}`);
  if (failed > 0) process.exitCode = 1;
} finally {
  await stopServerInstance(serverHandle?.srv);
  try {
    psql(`
      DELETE FROM auth.users WHERE email IN ('${adminEmail}','${stu1Email}','${stu2Email}','${stu3Email}','${stu4Email}','admin-local@example.invalid','siswa-local@example.invalid');
      DELETE FROM public.users WHERE email IN ('${adminEmail}','${stu1Email}','${stu2Email}','${stu3Email}','${stu4Email}','admin-local@example.invalid','siswa-local@example.invalid');
      DELETE FROM private.admin_emails WHERE email IN ('${adminEmail}','admin-local@example.invalid');
      DELETE FROM public.quiz_attempts;
      DELETE FROM public.daily_quiz_items;
      DELETE FROM public.daily_quizzes;
      DELETE FROM public.question_bank;
      DELETE FROM public.practice_questions;
      DELETE FROM public.learning_modules;
    `);
  } catch {}
}
