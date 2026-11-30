#!/usr/bin/env node
/**
 * Club AKL — Local-Only Frontend Server & Local Dev Auth Bridge
 *
 * Tujuan:
 * - Menguji frontend terhadap Supabase Docker lokal (default http://127.0.0.1:25421)
 *   TANPA mengubah config.js, index.html, app.js, sw.js, maupun vercel.json di Git.
 * - Mengambil ANON_KEY & SERVICE_ROLE_KEY lokal saat runtime dari env atau
 *   `supabase status -o json` (TIDAK ADA key/JWT fallback tertulis di kode sumber).
 * - Menggunakan kata sandi acak per sesi (crypto.randomBytes) untuk akun uji lokal
 *   dan menyinkronkan ulang kredensial akun yang sudah ada melalui GoTrue Admin API
 *   lokal sehingga login tetap berhasil setelah server di-restart tanpa db reset.
 * - Menyediakan toolbar login lokal 1-klik Siswa & Admin di browser HANYA saat server
 *   ini dijalankan secara lokal (injeksi di memori; folder scripts/ diabaikan .vercelignore).
 * - Memblokir /api/quiz/* agar rewrite produksi di vercel.json tidak pernah terpicu.
 *
 * Penggunaan:
 *   node scripts/serve-local.mjs
 *   Lalu buka http://127.0.0.1:4173 di browser.
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function detectLocalApiPort() {
  try {
    const cfgPath = path.join(REPO_ROOT, 'supabase', 'config.jsonc');
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const apiBlock = raw.match(/"api"\s*:\s*\{[\s\S]*?"port"\s*:\s*(\d+)/);
    if (apiBlock) return Number(apiBlock[1]);
  } catch {}
  return 25421;
}

function getDockerBinDir() {
  const winDir = path.join(
    process.env.LOCALAPPDATA || '',
    'Programs',
    'DockerDesktop',
    'resources',
    'bin'
  );
  if (winDir && fs.existsSync(winDir)) return winDir;
  return '';
}

function findDockerBinary() {
  if (process.env.DOCKER_BIN && fs.existsSync(process.env.DOCKER_BIN)) return process.env.DOCKER_BIN;
  const binDir = getDockerBinDir();
  if (binDir) {
    const candidate = path.join(binDir, 'docker.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'docker';
}

function findSupabaseCandidates() {
  const list = [];
  if (process.env.SUPABASE_BIN && fs.existsSync(process.env.SUPABASE_BIN)) {
    list.push({ cmd: process.env.SUPABASE_BIN, prefixArgs: [] });
  }
  list.push({ cmd: 'supabase', prefixArgs: [] });

  // Windows npx cache discovery (tanpa hardcode username atau path absolut spesifik)
  const npxCacheRoot = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  if (npxCacheRoot && fs.existsSync(npxCacheRoot)) {
    try {
      for (const entry of fs.readdirSync(npxCacheRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const winExe = path.join(
          npxCacheRoot,
          entry.name,
          'node_modules',
          '@supabase',
          'cli-windows-x64',
          'bin',
          'supabase.exe'
        );
        if (fs.existsSync(winExe)) {
          list.push({ cmd: winExe, prefixArgs: [] });
        }
      }
    } catch {}
  }

  return list;
}

function buildCliEnv() {
  const env = { ...process.env };
  const dockerDir = getDockerBinDir();
  if (dockerDir) {
    const currentPath = env.PATH || env.Path || '';
    if (!currentPath.toLowerCase().includes(dockerDir.toLowerCase())) {
      const sep = process.platform === 'win32' ? ';' : ':';
      env.PATH = `${dockerDir}${sep}${currentPath}`;
      if (process.platform === 'win32') env.Path = env.PATH;
    }
  }
  return env;
}

function readSupabaseStatusJson() {
  const candidates = findSupabaseCandidates();
  const env = buildCliEnv();
  let lastReason = 'CLI supabase tidak ditemukan di PATH maupun cache npx';

  for (const cand of candidates) {
    try {
      const stdout = execFileSync(
        cand.cmd,
        [...cand.prefixArgs, '--workdir', REPO_ROOT, 'status', '-o', 'json'],
        {
          cwd: REPO_ROOT,
          env,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 30000,
        }
      );
      const start = stdout.indexOf('{');
      const end = stdout.lastIndexOf('}');
      if (start !== -1 && end > start) {
        return JSON.parse(stdout.slice(start, end + 1));
      }
      lastReason = 'Output `supabase status -o json` tidak memuat objek JSON valid';
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
      const status = err && typeof err === 'object' && 'status' in err ? String(err.status) : '';
      if (code === 'ENOENT') {
        lastReason = `Binary ${cand.cmd} tidak ditemukan`;
      } else {
        lastReason = `Perintah status gagal (code=${code || status || 'unknown'})`;
      }
    }
  }

  throw new Error(
    `Gagal memuat kredensial Supabase lokal dari \`supabase status -o json\` (${lastReason}). ` +
      'Pastikan stack Supabase Docker lokal berjalan (`npx supabase start`), ' +
      'atau berikan environment variable LOCAL_SUPABASE_ANON_KEY dan LOCAL_SUPABASE_SERVICE_ROLE_KEY.'
  );
}

export function assertStrictLocalEnvironment(supabaseUrl) {
  if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
    throw new Error('BLOCKED: scripts/serve-local.mjs dilarang berjalan di lingkungan produksi/Vercel.');
  }
  let u;
  try {
    u = new URL(supabaseUrl);
  } catch {
    throw new Error('BLOCKED: URL target Supabase lokal tidak valid.');
  }
  if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') {
    throw new Error(`BLOCKED: Target Supabase (${u.origin}) bukan 127.0.0.1 / localhost.`);
  }
}

export function resolveLocalSupabaseConfig(overrides = {}) {
  const envUrl = overrides.supabaseUrl ?? process.env.LOCAL_SUPABASE_URL ?? '';
  const envAnon = overrides.supabaseAnonKey ?? process.env.LOCAL_SUPABASE_ANON_KEY ?? '';
  const envService = overrides.supabaseServiceRoleKey ?? process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY ?? '';

  if (envUrl) {
    assertStrictLocalEnvironment(envUrl);
  }

  let statusObj = null;
  if (!envUrl || !envAnon || !envService) {
    statusObj = readSupabaseStatusJson();
  }

  const supabaseUrl =
    envUrl ||
    statusObj?.API_URL ||
    statusObj?.api_url ||
    `http://127.0.0.1:${detectLocalApiPort()}`;

  assertStrictLocalEnvironment(supabaseUrl);

  const supabaseAnonKey = envAnon || statusObj?.ANON_KEY || statusObj?.anon_key || '';
  const supabaseServiceRoleKey =
    envService || statusObj?.SERVICE_ROLE_KEY || statusObj?.service_role_key || '';

  if (!supabaseAnonKey || !supabaseServiceRoleKey) {
    throw new Error(
      'Gagal mendapatkan LOCAL_SUPABASE_ANON_KEY atau LOCAL_SUPABASE_SERVICE_ROLE_KEY saat runtime. ' +
        'Tidak ada fallback key di kode sumber; pastikan Supabase lokal aktif (`npx supabase start`).'
    );
  }

  return {
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
    dbContainer:
      overrides.dbContainer ||
      process.env.LOCAL_SUPABASE_DB_CONTAINER ||
      'supabase_db_club-akl-portal',
  };
}

const LISTEN_PORT = Number(process.env.PORT || 4173);

const LOCAL_DEV_ACCOUNTS = {
  admin: {
    email: 'admin-local@example.invalid',
    fullName: 'Admin Lokal Club AKL',
  },
  student: {
    email: 'siswa-local@example.invalid',
    fullName: 'Siswa Lokal Club AKL',
  },
};

function generateSessionPassword() {
  return `Loc-${crypto.randomBytes(24).toString('base64url')}-A1!`;
}

function isLoopbackRemote(addr) {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function runLocalPsql(sql, dbContainer, extraArgs = []) {
  return execFileSync(
    findDockerBinary(),
    ['exec', '-i', dbContainer, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', ...extraArgs],
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
  );
}

function findExistingAuthUserId(emailEsc, dbContainer) {
  const out = runLocalPsql(
    `SELECT id FROM auth.users WHERE LOWER(email) = LOWER('${emailEsc}') LIMIT 1;`,
    dbContainer,
    ['-t', '-A']
  );
  const id = out.trim();
  return /^[0-9a-f-]{36}$/i.test(id) ? id : '';
}

async function provisionAndSignInLocalUser({
  role,
  supabaseUrl,
  anonKey,
  serviceRoleKey,
  dbContainer,
  sessionPassword,
}) {
  // Pastikan service_role HANYA boleh dipanggil ke 127.0.0.1 / localhost dan non-produksi
  assertStrictLocalEnvironment(supabaseUrl);
  if (!serviceRoleKey || !anonKey) {
    throw new Error('Kredensial lokal runtime tidak tersedia.');
  }

  const acct = role === 'admin' ? LOCAL_DEV_ACCOUNTS.admin : LOCAL_DEV_ACCOUNTS.student;
  const emailEsc = acct.email.replace(/'/g, "''");
  const activePassword = sessionPassword || generateSessionPassword();

  // 1. Jika admin, pastikan email terdaftar di private.admin_emails (bebas PII — domain .invalid)
  if (role === 'admin') {
    runLocalPsql(
      `INSERT INTO private.admin_emails (email) VALUES ('${emailEsc}') ON CONFLICT (email) DO NOTHING;`,
      dbContainer
    );
  }

  // 2. Pastikan akun uji ada & sinkronkan kata sandi acak per sesi (tetap lulus setelah restart tanpa db reset)
  let existingId = findExistingAuthUserId(emailEsc, dbContainer);

  if (existingId) {
    const updateRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${existingId}`, {
      method: 'PUT',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        password: activePassword,
        email_confirm: true,
        user_metadata: { full_name: acct.fullName },
      }),
    });
    if (!updateRes.ok) {
      throw new Error(`Gagal menyinkronkan sesi akun lokal (HTTP ${updateRes.status}).`);
    }
  } else {
    const createRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: acct.email,
        password: activePassword,
        email_confirm: true,
        user_metadata: { full_name: acct.fullName },
      }),
    });

    if (!createRes.ok) {
      const errText = await createRes.text().catch(() => '');
      const alreadyExists = createRes.status === 422 || /already|exists|registered/i.test(errText);
      if (!alreadyExists) {
        throw new Error(`Gagal membuat akun lokal (HTTP ${createRes.status}).`);
      }
      existingId = findExistingAuthUserId(emailEsc, dbContainer);
      if (!existingId) {
        throw new Error('Akun lokal terdeteksi sudah ada namun ID tidak ditemukan di auth.users.');
      }
      const retryUpd = await fetch(`${supabaseUrl}/auth/v1/admin/users/${existingId}`, {
        method: 'PUT',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          password: activePassword,
          email_confirm: true,
          user_metadata: { full_name: acct.fullName },
        }),
      });
      if (!retryUpd.ok) {
        throw new Error(`Gagal memperbarui kredensial sesi akun lokal (HTTP ${retryUpd.status}).`);
      }
    }
  }

  // 3. Sinkronkan role public.users bila akun sudah terbuat sebelum whitelist admin dimasukkan
  if (role === 'admin') {
    runLocalPsql(
      `UPDATE public.users SET role = 'admin', is_onboarded = TRUE WHERE LOWER(email) = LOWER('${emailEsc}');`,
      dbContainer
    );
  }

  // 4. Tukar kredensial sesi acak menjadi JWT sesi lokal asli melalui GoTrue (password tidak pernah dikirim ke browser)
  const tokenRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: acct.email,
      password: activePassword,
    }),
  });

  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData.access_token || !tokenData.refresh_token) {
    throw new Error(`Gagal login GoTrue lokal (HTTP ${tokenRes.status}).`);
  }

  return {
    role: role === 'admin' ? 'admin' : 'student',
    email: acct.email,
    access_token: tokenData.access_token,
    refresh_token: tokenData.refresh_token,
  };
}

function buildLocalDevAuthScript() {
  return `/* IN-MEMORY LOCAL DEV AUTH BAR (scripts/serve-local.mjs — TIDAK ADA DI PRODUKSI) */
(function () {
  if (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost') return;

  function renderLocalAuthBar() {
    if (document.getElementById('local-dev-auth-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'local-dev-auth-bar';
    bar.style.cssText =
      'position:fixed;bottom:14px;right:14px;z-index:99999;background:#111827;color:#f9fafb;' +
      'border:1px solid #374151;border-radius:10px;padding:8px 10px;font-family:system-ui,sans-serif;' +
      'font-size:12px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;box-shadow:0 8px 24px rgba(0,0,0,0.35);';

    const label = document.createElement('span');
    label.textContent = 'LOKAL ONLY:';
    label.style.cssText = 'font-weight:800;color:#fbbf24;margin-right:2px;';
    bar.appendChild(label);

    const status = document.createElement('span');
    status.id = 'local-dev-auth-status';
    status.style.cssText = 'color:#9ca3af;margin-left:4px;';

    async function doLocalLogin(role) {
      status.textContent = 'Masuk sebagai ' + role + '...';
      try {
        const res = await fetch('/__local/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role })
        });
        const data = await res.json();
        if (!res.ok || !data.access_token || !data.refresh_token) {
          status.textContent = 'Gagal: ' + (data.message || res.status);
          return;
        }
        const cfg = window.CLUB_AKL_CONFIG || {};
        if (!window.supabase) {
          status.textContent = 'SDK Supabase belum termuat';
          return;
        }
        localStorage.removeItem('club_akl_tarcisius_prod_v3');
        const client = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
        const { error } = await client.auth.setSession({
          access_token: data.access_token,
          refresh_token: data.refresh_token
        });
        if (error) {
          status.textContent = 'setSession gagal: ' + error.message;
          return;
        }
        if (role === 'admin') {
          sessionStorage.setItem('__local_dev_post_login_view', 'admin');
        } else {
          sessionStorage.removeItem('__local_dev_post_login_view');
        }
        window.location.href = '/';
      } catch (err) {
        status.textContent = 'Error: ' + (err && err.message ? err.message : String(err));
      }
    }

    async function doLocalLogout() {
      try {
        sessionStorage.removeItem('__local_dev_post_login_view');
        const cfg = window.CLUB_AKL_CONFIG || {};
        if (window.supabase && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
          const client = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
          await client.auth.signOut();
        }
        localStorage.removeItem('club_akl_tarcisius_prod_v3');
        window.location.href = '/';
      } catch (e) {
        window.location.reload();
      }
    }

    // Jika baru saja klik Login Admin Lokal, tunggu profil ADMIN selesai dimuat lalu buka /admin
    if (sessionStorage.getItem('__local_dev_post_login_view') === 'admin') {
      let tries = 0;
      const pollAdmin = setInterval(function () {
        tries += 1;
        const roleTag = document.getElementById('active-role-indicator');
        if (roleTag && /ADMIN/i.test(roleTag.textContent || '')) {
          clearInterval(pollAdmin);
          sessionStorage.removeItem('__local_dev_post_login_view');
          if (typeof App !== 'undefined' && typeof App.navigate === 'function') {
            App.navigate('admin');
          }
        } else if (tries >= 40) {
          clearInterval(pollAdmin);
          sessionStorage.removeItem('__local_dev_post_login_view');
        }
      }, 150);
    }

    function mkBtn(text, bg, onClick) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.style.cssText =
        'border:none;border-radius:6px;padding:5px 9px;font-size:12px;font-weight:700;cursor:pointer;color:#fff;background:' + bg + ';';
      b.addEventListener('click', onClick);
      return b;
    }

    bar.appendChild(mkBtn('Login Siswa Lokal', '#059669', function () { doLocalLogin('student'); }));
    bar.appendChild(mkBtn('Login Admin Lokal', '#d97706', function () { doLocalLogin('admin'); }));
    bar.appendChild(mkBtn('Logout', '#4b5563', doLocalLogout));
    bar.appendChild(status);
    document.body.appendChild(bar);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderLocalAuthBar);
  } else {
    renderLocalAuthBar();
  }
})();
`;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const SPA_ROUTES = new Set(['/', '/materi', '/kuis', '/peringkat', '/profil', '/admin']);

export function createLocalFrontendServer(overrides = {}) {
  const cfg = resolveLocalSupabaseConfig(overrides);
  const { supabaseUrl, supabaseAnonKey, supabaseServiceRoleKey, dbContainer } = cfg;

  // Kata sandi acak per instansi server (tidak pernah dicetak, disimpan di disk, maupun dikirim ke browser)
  const sessionPasswords = {
    admin: generateSessionPassword(),
    student: generateSessionPassword(),
  };

  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const urlPath = reqUrl.pathname.replace(/\/+$/, '') || '/';

    // 1. Blokir rewrite /api/quiz/* agar pengujian lokal tidak pernah mengenai produksi
    if (urlPath.startsWith('/api/quiz/')) {
      res.writeHead(403, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(
        JSON.stringify({
          error: 'LOCAL_REWRITE_BLOCKED',
          message:
            'Endpoint /api/quiz/* diblokir pada mode lokal agar rewrite vercel.json tidak pernah mengenai produksi. ' +
            `Gunakan langsung ${supabaseUrl}/functions/v1/quiz-api.`,
        })
      );
      return;
    }

    // 2. Endpoint login lokal khusus loopback (Admin & Siswa — hanya aktif di server lokal ini)
    if (urlPath === '/__local/login') {
      if (!isLoopbackRemote(req.socket.remoteAddress)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'LOOPBACK_ONLY' }));
        return;
      }
      if (req.method !== 'POST') {
        res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'METHOD_NOT_ALLOWED' }));
        return;
      }
      try {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const body = raw ? JSON.parse(raw) : {};
        const role = body?.role === 'admin' ? 'admin' : 'student';
        const session = await provisionAndSignInLocalUser({
          role,
          supabaseUrl,
          anonKey: supabaseAnonKey,
          serviceRoleKey: supabaseServiceRoleKey,
          dbContainer,
          sessionPassword: sessionPasswords[role],
        });
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify(session));
      } catch (err) {
        res.writeHead(500, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(
          JSON.stringify({
            error: 'LOCAL_LOGIN_FAILED',
            message: err instanceof Error ? err.message : 'Gagal masuk pada mode lokal.',
          })
        );
      }
      return;
    }

    // 3. Script toolbar login lokal di memori (tidak pernah ada di file produksi)
    if (urlPath === '/__local_dev_auth.js') {
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(buildLocalDevAuthScript());
      return;
    }

    // 4. Override /config.js di memori -> 100% ke Supabase lokal (hanya mengirim anon key lokal, tidak pernah service_role)
    if (urlPath === '/config.js') {
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(
        `/* IN-MEMORY LOCAL OVERRIDE (scripts/serve-local.mjs) — TIDAK MENGUBAH config.js DI GIT */\n` +
          `window.CLUB_AKL_CONFIG = {\n` +
          `  SUPABASE_URL: ${JSON.stringify(supabaseUrl)},\n` +
          `  SUPABASE_ANON_KEY: ${JSON.stringify(supabaseAnonKey)},\n` +
          `  GOOGLE_CLIENT_ID: '',\n` +
          `  ADMIN_EMAILS: [],\n` +
          `  ALLOWED_EMAIL_DOMAINS: []\n` +
          `};\n`
      );
      return;
    }

    // 4b. Nonaktifkan cache Service Worker saat mode uji lokal agar /config.js & aset selalu segar
    if (urlPath === '/sw.js') {
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(
        `/* LOCAL DEV NO-OP SW (scripts/serve-local.mjs — TIDAK MENGUBAH sw.js DI GIT) */\n` +
          `self.addEventListener('install', () => self.skipWaiting());\n` +
          `self.addEventListener('activate', (e) => {\n` +
          `  e.waitUntil(\n` +
          `    caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k))))\n` +
          `      .then(() => self.registration.unregister())\n` +
          `  );\n` +
          `});\n`
      );
      return;
    }

    // 5. Sajikan SPA HTML dengan injeksi /__local_dev_auth.js hanya di memori
    const isSpaHtml = SPA_ROUTES.has(urlPath) || urlPath === '/index.html';
    if (isSpaHtml) {
      const htmlPath = path.join(REPO_ROOT, 'index.html');
      const html = fs.readFileSync(htmlPath, 'utf8');
      const injected = html.replace('</body>', '  <script src="/__local_dev_auth.js"></script>\n</body>');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(injected);
      return;
    }

    // 6. Sajikan berkas statis lainnya
    const relativePath = urlPath.replace(/^\/+/, '');
    const resolvedPath = path.resolve(REPO_ROOT, relativePath);
    if (
      !resolvedPath.startsWith(REPO_ROOT) ||
      relativePath.startsWith('_audit') ||
      relativePath.startsWith('.git') ||
      relativePath.startsWith('scripts') ||
      relativePath.startsWith('tests') ||
      relativePath.startsWith('supabase')
    ) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(resolvedPath).pipe(res);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  try {
    const cfg = resolveLocalSupabaseConfig();
    const server = createLocalFrontendServer(cfg);
    server.listen(LISTEN_PORT, '127.0.0.1', () => {
      console.log(`[Club AKL Local Frontend] http://127.0.0.1:${LISTEN_PORT}`);
      console.log(`[Club AKL Local Supabase] ${cfg.supabaseUrl}`);
      console.log('[Local Auth] Toolbar Login Siswa & Admin Lokal aktif hanya di http://127.0.0.1:' + LISTEN_PORT);
      console.log('[Guard] Kredensial lokal dimuat saat runtime; /config.js di-override di memori; /api/quiz/* diblokir.');
    });
  } catch (err) {
    console.error(`[Club AKL Local Frontend] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
