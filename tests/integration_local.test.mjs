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
  return { status: res.status, ok: res.ok, json, text };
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

function loadAppHelpers() {
  const appCode = fs.readFileSync(path.join(REPO_ROOT, 'app.js'), 'utf8');
  const storage = new Map();
  const sandbox = {
    window: {
      CLUB_AKL_CONFIG: { SUPABASE_URL: API_URL, SUPABASE_ANON_KEY: ANON_KEY },
      CLUB_AKL_DATA: { learningModules: [], leaderboardUsers: [], dailyQuizPackage: {} },
      matchMedia: () => ({ matches: false }),
      addEventListener: () => {},
      location: { protocol: 'http:', hostname: '127.0.0.1', pathname: '/' },
      history: { replaceState: () => {}, pushState: () => {} },
      scrollTo: () => {},
    },
    document: {
      documentElement: { setAttribute: () => {} },
      body: { classList: { toggle: () => {} } },
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: () => {},
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    navigator: { onLine: true },
    location: { protocol: 'http:', hostname: '127.0.0.1', pathname: '/' },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    URL,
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
  return sandbox.__EXPORTED_APP__;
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

  // 1e. Pure frontend logic tests from app.js
  const AppHelpers = loadAppHelpers();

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

  console.log(`\nINTEGRATION_SUMMARY: passed=${passed}, failed=${failed}`);
  if (failed > 0) process.exitCode = 1;
} finally {
  await stopServerInstance(serverHandle?.srv);
  try {
    psql(`
      DELETE FROM auth.users WHERE email IN ('${adminEmail}','${stu1Email}','${stu2Email}','${stu3Email}','${stu4Email}','admin-local@example.invalid','siswa-local@example.invalid');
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
