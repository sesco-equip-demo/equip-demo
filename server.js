// خادم نظام تقرير المعدات: Node 22 + SQLite (مدمجة)، بدون أي مكتبات خارجية.
// التشغيل: node server/server.js   (المتغيرات: PORT, DATA_DIR)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dir, '..', 'public');
const PORT = parseInt(process.env.PORT || '8080', 10);
const DATA_DIR = process.env.DATA_DIR || path.join(__dir, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------- حفظ دائم اختياري على Postgres (Neon المجاني) ----------
   لو DATABASE_URL موجود: عند التشغيل بنرجّع آخر نسخة من البيانات، وبعد أي تعديل بنحفظ نسخة جديدة (بعد ثانية ونص).
   ده بيخلي المستخدمين والتقارير تفضل بعد النوم وإعادة التشغيل على الاستضافات اللي بتمسح الملفات (زي Render المجاني).
   لو مش موجود (سيرفر الشركة / Oracle): البيانات على القرص في DATA_DIR زي ما هي، والنسخ الاحتياطي من إعدادات السيرفر.
   بدون أي مكتبات: بنكلم Neon بـ HTTP. */
const PG_URL = process.env.DATABASE_URL || '';
const PG_HOST = PG_URL ? new URL(PG_URL).host : '';
async function pgq(query, params = []) {
  const r = await fetch(`https://${PG_HOST}/sql`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Neon-Connection-String': PG_URL }, body: JSON.stringify({ query, params }) });
  if (!r.ok) throw new Error('pg ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}
const walkFiles = (dir, base = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walkFiles(path.join(dir, e.name), base + e.name + '/') : [base + e.name]);
if (PG_URL) {
  let ok = false;
  for (let i = 1; i <= 6 && !ok; i++) {
    try {
      await pgq('CREATE TABLE IF NOT EXISTS app_snapshot(id INT PRIMARY KEY, data TEXT NOT NULL, updated_at TIMESTAMPTZ DEFAULT now())');
      const r = await pgq('SELECT data FROM app_snapshot WHERE id=1');
      if (r.rows.length) {
        const snap = JSON.parse(zlib.gunzipSync(Buffer.from(r.rows[0].data, 'base64')).toString('utf8'));
        for (const [rel, b64] of Object.entries(snap.files)) { const f = path.join(DATA_DIR, rel); if (!f.startsWith(DATA_DIR)) continue; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(b64, 'base64')); }
        console.log('تم استرجاع البيانات من Postgres:', Object.keys(snap.files).length, 'ملف');
      } else console.log('Postgres فاضي: بداية جديدة');
      ok = true;
    } catch (e) { console.error('فشل استرجاع البيانات (محاولة ' + i + '):', e.message); await new Promise(r => setTimeout(r, 3000 * i)); }
  }
  if (!ok) { console.error('مش قادر أوصل لقاعدة البيانات: إيقاف عشان منمسحش النسخة المحفوظة'); process.exit(1); }
}
const db = new DatabaseSync(path.join(DATA_DIR, 'equipment.db'));
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, seq INTEGER UNIQUE NOT NULL, status TEXT, body TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS prices(type TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(username TEXT PRIMARY KEY, role TEXT NOT NULL, name TEXT, salt TEXT, hash TEXT, setup_hash TEXT, setup_salt TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, username TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS closed_months(month TEXT PRIMARY KEY, closed_by TEXT, closed_at TEXT);
CREATE TABLE IF NOT EXISTS equipment(id TEXT PRIMARY KEY, contractor TEXT NOT NULL, name TEXT NOT NULL, type TEXT, code TEXT, work REAL DEFAULT 0, wait REAL DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS contractors(name TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT, username TEXT, action TEXT, target TEXT);
CREATE TABLE IF NOT EXISTS errors(id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT, username TEXT, kind TEXT, msg TEXT);
`);
/* ترحيل لمرة واحدة: الأيام المقفولة بالزرار القديم كانت بتاخد تاريخ التقفيل. نرجّع كل تقرير لتاريخ بداية ورديته. */
try {
  for (const row of db.prepare("SELECT id, body FROM reports WHERE status='confirmed'").all()) {
    const body = JSON.parse(row.body);
    if (body.dayClosed && !body.dayClosedAt && body.date && body.dayClosed !== body.date) {
      body.dayClosed = body.date;
      db.prepare('UPDATE reports SET body=? WHERE id=?').run(JSON.stringify(body), row.id);
    }
  }
} catch (e) { console.error('dayClosed migration', e.message); }

/* ---------- الحسابات: واحد لكل دور + أربع مسؤولين ثابتين ---------- */
try { db.exec('ALTER TABLE users ADD COLUMN disabled INTEGER DEFAULT 0'); } catch (e) { /* العمود موجود */ }
/* تثبيت جديد: حساب مسؤول واحد بكود إعداد. الباقي المسؤول بيضيفه من شاشة «المستخدمين». */
const HAS_DEMO_ACCOUNTS = !!process.env.DEMO_ACCOUNTS;
const SEED = HAS_DEMO_ACCOUNTS ? [] : [['codex2', 'admin']];
const ROLES = ['admin', 'employee', 'ops', 'accounting'];
const hashPw = (salt, pw) => crypto.scryptSync(pw, salt, 32).toString('hex');
const newSalt = () => crypto.randomBytes(12).toString('hex');
const newCode = (u) => process.env.SETUP_SEED
  ? crypto.createHmac('sha256', process.env.SETUP_SEED).update(u).digest('hex').slice(0, 10).toUpperCase() // وضع الديمو: الأكواد ثابتة بعد أي إعادة تشغيل
  : crypto.randomBytes(5).toString('hex').toUpperCase(); // كود إعداد لمرة واحدة
const firstRun = [];
for (const [u, role] of SEED) {
  if (!db.prepare('SELECT 1 FROM users WHERE username=?').get(u)) {
    const code = newCode(u), salt = newSalt();
    db.prepare('INSERT INTO users(username,role,name,setup_salt,setup_hash) VALUES(?,?,?,?,?)').run(u, role, u, salt, hashPw(salt, code));
    firstRun.push([u, role, code]);
  }
}
/* حسابات الديمو بإيميل وكلمة سر ثابتة من متغير بيئة: DEMO_ACCOUNTS=email,role,password;... (بتتعمل من جديد مع كل تشغيل) */
for (const ent of (process.env.DEMO_ACCOUNTS || '').split(';').filter(Boolean)) {
  const [email, role, pw] = ent.split(',').map(x => x.trim());
  if (!email || !ROLES.includes(role) || !pw) continue;
  const salt = newSalt();
  db.prepare('INSERT INTO users(username,role,name,salt,hash) VALUES(?,?,?,?,?) ON CONFLICT(username) DO UPDATE SET role=excluded.role, salt=excluded.salt, hash=excluded.hash, setup_hash=NULL, setup_salt=NULL, disabled=0').run(email.toLowerCase(), role, email.split('@')[0], salt, hashPw(salt, pw));
}
if (firstRun.length) {
  const f = path.join(DATA_DIR, 'SETUP-CODES.txt');
  fs.writeFileSync(f, 'أكواد الإعداد (لمرة واحدة). كل مستخدم يدخل بالكود ده أول مرة ويحدد كلمة السر بتاعته.\nاحذف الملف ده بعد ما كل واحد يحدد كلمته.\n\n' + firstRun.map(([u, r, c]) => `${u} (${r}): ${c}`).join('\n') + '\n', { mode: 0o600 });
  console.log('تم إنشاء أكواد الإعداد في:', f);
}


/* بيانات تجريبية: بس لو DEMO_SEED=1 والقاعدة فاضية. الأسماء كلها بعلامة «تجريبي». */
if (process.env.DEMO_SEED === '1' && db.prepare('SELECT COUNT(*) c FROM reports').get().c === 0 && !db.prepare("SELECT v FROM meta WHERE k='seeded'").get()) {
  db.prepare("INSERT OR REPLACE INTO meta(k,v) VALUES('seeded','1')").run();
  const mk = (seq, st, shift) => ({ date: new Date().toISOString().slice(0, 10), shift, place: 'تجريبي – رصيف', client: 'تجريبي – عميل', cargo: 'تجريبي', supervisor: 'تجريبي', notes: 'بيانات تجريبية للعرض فقط', employee: { name: 'أحمد', phone: '' }, contractors: [{ name: 'محمد توفيق', rows: [{ eqId: 'demoeq1', type: 'حفار', model: 'حفار 1', rate: { work: 500, wait: 250 }, code: '1', start: '08:00', end: '18:00', stop: '1', work: 9, wait: '1', discH: '0', discCash: '0', note: '' }] }], createdBy: 'demo-seed' });
  [[1, 'submitted', 'day'], [2, 'confirmed', 'night'], [3, 'submitted', 'day']].forEach(([s, st, sh]) => { const n = new Date().toISOString(); db.prepare('INSERT INTO reports VALUES(?,?,?,?,?,?)').run('demo' + s, s, st, JSON.stringify(mk(s, st, sh)), n, n); });
  db.prepare('INSERT OR IGNORE INTO contractors VALUES(?)').run('محمد توفيق');
  [['demoeq1', 'حفار 1', 'حفار', '1', 500, 250], ['demoeq2', 'لودر 1', 'لودر', '2', 450, 225]].forEach(([id, n, t, c, w, wt]) => db.prepare('INSERT OR IGNORE INTO equipment VALUES(?,?,?,?,?,?,?,?)').run(id, 'محمد توفيق', n, t, c, w, wt, new Date().toISOString()));
  db.prepare("INSERT INTO meta(k,v) VALUES('counter','3') ON CONFLICT(k) DO UPDATE SET v='3'").run();
}

/* ---------- صلاحيات ---------- */
const canSeeMoney = (r) => r === 'accounting' || r === 'admin';
const canEditPrices = canSeeMoney;
const json = (res, code, obj, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(obj)); };
const readBody = (req) => new Promise((ok, no) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 3e6) { no(new Error('big')); req.destroy(); } }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { no(e); } }); });
const getCookie = (req, k) => (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(k + '='))?.slice(k.length + 1);
function sessionOf(req) {
  const t = getCookie(req, 'eq_sess');
  if (!t) return null;
  const row = db.prepare('SELECT s.username, s.expires, u.role, u.name FROM sessions s JOIN users u ON u.username=s.username WHERE s.token=?').get(t);
  if (!row || row.expires < Date.now()) return null;
  return { token: t, username: row.username, role: row.role, name: row.name };
}
const audit = (u, a, t) => db.prepare('INSERT INTO audit(t,username,action,target) VALUES(?,?,?,?)').run(new Date().toISOString(), u, a, String(t || ''));

/* منع التخمين: ٨ محاولات فاشلة في ١٠ دقايق لكل مستخدم+IP */
const fails = new Map();
function throttled(key) { const a = (fails.get(key) || []).filter(t => Date.now() - t < 600e3); fails.set(key, a); return a.length >= 8; }

/* ---------- تحديث لحظي (SSE) ---------- */
const clients = new Set();
const pushEvent = (type) => { for (const c of clients) c.write(`data: ${type}\n\n`); };

const closedSet = () => new Set(db.prepare('SELECT month FROM closed_months').all().map(x => x.month));
const monthOf = (d) => String(d || '').slice(0, 7);
function snapRates(body) {
  for (const c of (body.contractors || [])) for (const x of (c.rows || [])) {
    delete x.rate;
    if (x.eqId) { const e = db.prepare('SELECT work, wait FROM equipment WHERE id=?').get(String(x.eqId)); if (e) x.rate = { work: e.work, wait: e.wait }; }
  }
}
const reportOut = (row, role, closed) => {
  const r = JSON.parse(row.body);
  r.id = row.id; r.seq = row.seq; r.status = row.status; r.createdAt = row.created_at;
  r.archived = (closed || closedSet()).has(monthOf(r.date));
  return r;
};

async function api(req, res, url) {
  const m = req.method, p = url.pathname;
  if (p === '/api/health') return json(res, 200, { ok: true, time: new Date().toISOString() });

  if (p === '/api/login' && m === 'POST') {
    const b = await readBody(req);
    const u = String(b.username || '').trim().toLowerCase();
    const key = u + '|' + req.socket.remoteAddress;
    if (throttled(key)) return json(res, 429, { error: 'محاولات كتير، جرب بعد شوية' });
    const row = db.prepare('SELECT * FROM users WHERE username=?').get(u);
    let ok = false;
    if (row && row.disabled) return json(res, 403, { error: 'الحساب ده متوقف، كلم المسؤول' });
    if (row) {
      if (row.hash) ok = hashPw(row.salt, String(b.password || '')) === row.hash;
      else if (b.setupCode) {
        const code = String(b.setupCode || '').trim().toUpperCase();
        if (hashPw(row.setup_salt, code) === row.setup_hash) {
          const pw = String(b.password || '');
          if (pw.length < 8) return json(res, 400, { error: 'كلمة السر ٨ حروف على الأقل' });
          const salt = newSalt();
          db.prepare('UPDATE users SET salt=?, hash=?, name=?, setup_hash=NULL, setup_salt=NULL WHERE username=?').run(salt, hashPw(salt, pw), String(b.name || u).slice(0, 60), u);
          audit(u, 'claim', u); ok = true;
        }
      } else return json(res, 409, { error: 'needs_setup', needsSetup: true });
    }
    if (!ok) { fails.get(key).push(Date.now()); return json(res, 401, { error: 'بيانات الدخول غلط' }); }
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(token, u, Date.now() + 12 * 3600e3);
    const me = db.prepare('SELECT username, role, name FROM users WHERE username=?').get(u);
    audit(u, 'login', '');
    return json(res, 200, me, { 'Set-Cookie': `eq_sess=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200` });
  }

  const ses = sessionOf(req);
  if (p === '/api/me') return ses ? json(res, 200, { username: ses.username, role: ses.role, name: ses.name }) : json(res, 401, { error: 'no session' });
  if (p === '/api/models' && m === 'GET') {
    if (!ses) return json(res, 401, { error: 'لازم تسجل دخول' });
    const list = db.prepare('SELECT type FROM prices').all().map(x => x.type).filter(k => k.includes('|')).map(k => { const i = k.indexOf('|'); return { type: k.slice(0, i), model: k.slice(i + 1) }; });
    return json(res, 200, list);
  }
  if (p === '/api/branding' && m === 'GET') {
    const v = db.prepare("SELECT v FROM meta WHERE k='branding'").get();
    return json(res, 200, v ? JSON.parse(v.v) : { nameAr: 'سيسكو ترانس', nameEn: 'SESCO Trans', logo: 'logo.png' });
  }
  if (!ses) return json(res, 401, { error: 'لازم تسجل دخول' });
  if (p === '/api/equipment' && m === 'GET') {
    const money = canSeeMoney(ses.role);
    const list = db.prepare('SELECT * FROM equipment ORDER BY contractor, name').all().map(e => money ? e : { id: e.id, contractor: e.contractor, name: e.name, type: e.type, code: e.code });
    return json(res, 200, list);
  }
  if (p === '/api/contractors' && m === 'GET') {
    const names = new Set(db.prepare('SELECT name FROM contractors').all().map(x => x.name));
    db.prepare('SELECT DISTINCT contractor FROM equipment').all().forEach(x => names.add(x.contractor));
    return json(res, 200, Array.from(names).sort());
  }
  if (p.startsWith('/api/contractors') && m !== 'GET') {
    if (!canSeeMoney(ses.role)) return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    const n = String(b.name || '').trim().slice(0, 80);
    if (p === '/api/contractors' && m === 'POST') {
      if (!n) return json(res, 400, { error: 'اكتب اسم المقاول' });
      if (db.prepare('SELECT 1 FROM contractors WHERE name=?').get(n)) return json(res, 409, { error: 'المقاول ده موجود' });
      db.prepare('INSERT INTO contractors VALUES(?)').run(n); audit(ses.username, 'contractor.add', n); pushEvent('prices'); return json(res, 200, { ok: true });
    }
    if (p === '/api/contractors/rename' && m === 'POST') {
      const to = String(b.to || '').trim().slice(0, 80);
      if (!n || !to) return json(res, 400, { error: 'اكتب الاسم الجديد' });
      if (to !== n && db.prepare('SELECT 1 FROM contractors WHERE name=?').get(to)) return json(res, 409, { error: 'الاسم ده موجود' });
      db.prepare('INSERT OR IGNORE INTO contractors VALUES(?)').run(to); db.prepare('UPDATE equipment SET contractor=? WHERE contractor=?').run(to, n);
      if (to !== n) db.prepare('DELETE FROM contractors WHERE name=?').run(n);
      audit(ses.username, 'contractor.rename', n + '>' + to); pushEvent('prices'); return json(res, 200, { ok: true });
    }
    if (p === '/api/contractors/delete' && m === 'POST') {
      const c = db.prepare('DELETE FROM equipment WHERE contractor=?').run(n).changes; db.prepare('DELETE FROM contractors WHERE name=?').run(n);
      audit(ses.username, 'contractor.del', n + ':' + c); pushEvent('prices'); return json(res, 200, { deletedEquipment: c });
    }
  }
  let em;
  if ((p === '/api/equipment' && m === 'POST') || ((em = p.match(/^\/api\/equipment\/([\w-]+)$/)) && (m === 'PUT' || m === 'DELETE'))) {
    if (!canSeeMoney(ses.role)) return json(res, 403, { error: 'مش مسموح' });
    if (m === 'DELETE') { db.prepare('DELETE FROM equipment WHERE id=?').run(em[1]); audit(ses.username, 'equipment.del', em[1]); pushEvent('prices'); return json(res, 200, { ok: true }); }
    const b = await readBody(req);
    const f = { contractor: String(b.contractor || '').trim().slice(0, 80), name: String(b.name || '').trim().slice(0, 80), type: String(b.type || '').trim().slice(0, 40), code: String(b.code || '').trim().slice(0, 20), work: Math.max(0, Number(b.work) || 0), wait: Math.max(0, Number(b.wait) || 0) };
    if (!f.contractor || !f.name) return json(res, 400, { error: 'اكتب اسم المقاول واسم المعدة' });
    const dup = db.prepare('SELECT id FROM equipment WHERE contractor=? AND name=?').get(f.contractor, f.name);
    if (m === 'POST') {
      if (dup) return json(res, 409, { error: 'المعدة دي موجودة عند نفس المقاول' });
      db.prepare('INSERT OR IGNORE INTO contractors VALUES(?)').run(f.contractor);
      const id = 'e' + crypto.randomBytes(6).toString('hex');
      db.prepare('INSERT INTO equipment VALUES(?,?,?,?,?,?,?,?)').run(id, f.contractor, f.name, f.type, f.code, f.work, f.wait, new Date().toISOString());
      audit(ses.username, 'equipment.add', f.contractor + '/' + f.name); pushEvent('prices'); return json(res, 200, { id });
    }
    if (dup && dup.id !== em[1]) return json(res, 409, { error: 'المعدة دي موجودة عند نفس المقاول' });
    db.prepare('UPDATE equipment SET contractor=?, name=?, type=?, code=?, work=?, wait=? WHERE id=?').run(f.contractor, f.name, f.type, f.code, f.work, f.wait, em[1]);
    audit(ses.username, 'equipment.set', em[1]); pushEvent('prices'); return json(res, 200, { ok: true });
  }
  if (p === '/api/branding' && m === 'PUT') {
    if (ses.role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
    const b = await readBody(req);
    const logo = String(b.logo || '');
    if (logo && logo !== 'logo.png' && (!/^data:image\/(png|jpeg|webp);base64,/.test(logo) || logo.length > 700000)) return json(res, 400, { error: 'الشعار لازم صورة PNG أو JPG أصغر من 500KB' });
    const v = { nameAr: String(b.nameAr || '').slice(0, 80), nameEn: String(b.nameEn || '').slice(0, 80), about: String(b.about || '').slice(0, 600), logo };
    db.prepare("INSERT INTO meta(k,v) VALUES('branding',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(JSON.stringify(v));
    audit(ses.username, 'branding', ''); return json(res, 200, v);
  }
  const role = ses.role;

  if (p === '/api/logout' && m === 'POST') { db.prepare('DELETE FROM sessions WHERE token=?').run(ses.token); return json(res, 200, { ok: true }, { 'Set-Cookie': 'eq_sess=; Max-Age=0; Path=/' }); }

  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 3000\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
  }

  if (p === '/api/reports' && m === 'GET') {
    const cs = closedSet();
    let rows = db.prepare('SELECT * FROM reports ORDER BY seq DESC LIMIT ' + (role === 'employee' ? 1000000 : 5000)).all().map(x => reportOut(x, role, cs));
    if (role !== 'admin' && role !== 'employee') rows = rows.filter(x => !x.archived);
    rows = rows.filter(x => x.status !== 'draft' || (role === 'employee' && x.createdBy === ses.username));
    if (role === 'employee') rows = rows.filter(x => x.createdBy === ses.username && !x.archived && !x.opsMonthClosed);
    if (!canSeeMoney(role)) rows = rows.map(r => { const c = { ...r }; delete c.totals; c.contractors = (c.contractors || []).map(k => ({ ...k, rows: (k.rows || []).map(x => { const y = { ...x }; delete y.rate; return y; }) })); return c; });
    return json(res, 200, rows);
  }
  if (p === '/api/seq' && m === 'POST') {
    if (role !== 'employee' && role !== 'admin') return json(res, 403, { error: 'مش مسموح' });
    db.exec('BEGIN IMMEDIATE');
    try {
      const cur = parseInt(db.prepare("SELECT v FROM meta WHERE k='counter'").get()?.v || '0', 10);
      const max = db.prepare('SELECT COALESCE(MAX(seq),0) AS m FROM reports').get().m;
      const next = Math.max(cur, max) + 1;
      db.prepare("INSERT INTO meta(k,v) VALUES('counter',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(String(next));
      db.exec('COMMIT'); return json(res, 200, { seq: next });
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  if (p === '/api/reports' && m === 'POST') {
    if (role !== 'employee' && role !== 'admin') return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    if (typeof b.seq !== 'number') return json(res, 400, { error: 'seq' });
    if (closedSet().has(monthOf(b.date))) return json(res, 409, { error: 'الشهر ده اتقفل. غيّر التاريخ أو اطلب من المسؤول يعيد فتحه.' });
    const id = 'r' + crypto.randomBytes(8).toString('hex'), now = new Date().toISOString();
    const body = { ...b }; delete body.id; delete body.createdAt; body.createdBy = ses.username; snapRates(body);
    try { db.prepare('INSERT INTO reports VALUES(?,?,?,?,?,?)').run(id, b.seq, role === 'employee' ? 'draft' : 'submitted', JSON.stringify(body), now, now); }
    catch (e) { return json(res, 409, { error: 'الرقم ده موجود' }); }
    audit(ses.username, 'report.create', b.seq); pushEvent('reports'); return json(res, 200, { id });
  }
  let mm;
  if ((mm = p.match(/^\/api\/reports\/([\w-]+)$/)) && m === 'PATCH') {
    const row = db.prepare('SELECT * FROM reports WHERE id=?').get(mm[1]);
    if (!row) return json(res, 404, { error: 'مش موجود' });
    const b = await readBody(req);
    const keys = Object.keys(b);
    const onlyKeys = (...ks) => keys.every(k => ks.includes(k));
    let allowed = false, newStatus = b.status || row.status, extra = {};
    const oldBody = JSON.parse(row.body);
    if (role === 'admin') allowed = true;
    else if (role === 'ops') {
      if (row.status === 'submitted' && b.status === 'confirmed' && onlyKeys('status')) allowed = true;
      if (row.status === 'submitted' && b.status === 'rejected' && onlyKeys('status', 'rejectReason')) {
        if (!String(b.rejectReason || '').trim()) return json(res, 400, { error: 'اكتب سبب الرفض' }); allowed = true; extra.rejectReason = String(b.rejectReason || '').slice(0, 300); extra.resubmitted = undefined; }
    } else if (role === 'employee') {
      if (row.status === 'draft' && oldBody.createdBy === ses.username && !('createdBy' in b)) {
        if (closedSet().has(monthOf(b.date || oldBody.date))) return json(res, 409, { error: 'الشهر ده اتقفل.' });
        allowed = true; newStatus = 'draft'; delete b.status; delete b.rejectReason;
      }
      // الموظف يعدل في حالة واحدة بس: تقرير ارتد من التشغيل وهو صاحبه
      if (row.status === 'rejected' && oldBody.createdBy === ses.username && !('createdBy' in b)) {
        if (closedSet().has(monthOf(b.date || oldBody.date))) return json(res, 409, { error: 'الشهر ده اتقفل.' });
        allowed = true; newStatus = 'submitted'; extra.rejectReason = undefined; extra.resubmitted = true; extra.resubmittedAt = new Date().toISOString(); delete b.status; delete b.rejectReason;
      }
    }
    if (!allowed) return json(res, 403, { error: 'مش مسموح' });
    const body = { ...oldBody, ...b, ...extra }; if (b.contractors) snapRates(body); delete body.status; delete body.id; delete body.seq; delete body.archived; delete body.createdAt;
    if (body.rejectReason === undefined || (newStatus !== 'rejected' && role !== 'admin')) { if (newStatus === 'submitted') delete body.rejectReason; }
    db.prepare('UPDATE reports SET status=?, body=?, updated_at=? WHERE id=?').run(newStatus, JSON.stringify(body), new Date().toISOString(), row.id);
    audit(ses.username, 'report.update', row.seq + ':' + keys.join(',')); pushEvent('reports'); return json(res, 200, { ok: true });
  }

  if (p === '/api/close-shift' && m === 'POST') {
    if (role !== 'employee') return json(res, 403, { error: 'للموظف بس' });
    const b = await readBody(req);
    const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
    let n = 0; const now = new Date().toISOString();
    for (const id of ids) {
      const row = db.prepare('SELECT * FROM reports WHERE id=?').get(id);
      if (!row || row.status !== 'draft') continue;
      const body = JSON.parse(row.body);
      if (body.createdBy !== ses.username) continue;
      body.shiftClosedAt = now;
      db.prepare("UPDATE reports SET status='submitted', body=?, updated_at=? WHERE id=?").run(JSON.stringify(body), now, id); n++;
    }
    audit(ses.username, 'shift.close', n); pushEvent('reports'); return json(res, 200, { ok: true, count: n });
  }
  if (p === '/api/ops-close-month' && m === 'POST') {
    if (role !== 'ops' && role !== 'admin') return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    if (!/^\d{4}-\d{2}$/.test(String(b.month))) return json(res, 400, { error: 'شهر غلط' });
    const rows = db.prepare('SELECT * FROM reports').all().filter(x => x.status !== 'draft' && monthOf(JSON.parse(x.body).date) === b.month);
    const open = rows.filter(x => x.status === 'submitted' || x.status === 'rejected').length;
    if (open) return json(res, 409, { error: `فيه ${open} تقرير لسه مستني اعتماد أو مرفوض. خلّصهم الأول وبعدها قفّل الشهر.`, open });
    let n = 0;
    for (const row of rows) {
      const body = JSON.parse(row.body);
      if (body.opsMonthClosed) continue;
      body.opsMonthClosed = true; if (!body.dayClosed && row.status === 'confirmed') body.dayClosed = body.date;
      db.prepare('UPDATE reports SET body=?, updated_at=? WHERE id=?').run(JSON.stringify(body), new Date().toISOString(), row.id); n++;
    }
    audit(ses.username, 'ops.month.close', b.month + ':' + n); pushEvent('reports'); return json(res, 200, { ok: true, count: n });
  }
  if (p === '/api/close-day' && m === 'POST') {
    if (role !== 'ops' && role !== 'admin') return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    const day = String(b.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return json(res, 400, { error: 'تاريخ غلط' });
    let n = 0;
    for (const row of db.prepare("SELECT * FROM reports WHERE status='confirmed'").all()) {
      const body = JSON.parse(row.body);
      if (body.dayClosed || body.date !== day) continue;
      body.dayClosed = day; body.dayClosedBy = ses.username; body.dayClosedAt = new Date().toISOString();
      db.prepare('UPDATE reports SET body=?, updated_at=? WHERE id=?').run(JSON.stringify(body), new Date().toISOString(), row.id); n++;
    }
    audit(ses.username, 'day.close', day + ':' + n); pushEvent('reports'); return json(res, 200, { ok: true, day, count: n });
  }
  if (p === '/api/approve-all' && m === 'POST') {
    if (role !== 'ops' && role !== 'admin') return json(res, 403, { error: 'مش مسموح' });
    let n = 0; const now = new Date().toISOString();
    for (const row of db.prepare("SELECT * FROM reports WHERE status='submitted'").all()) {
      const body = JSON.parse(row.body); delete body.rejectReason;
      db.prepare("UPDATE reports SET status='confirmed', body=?, updated_at=? WHERE id=?").run(JSON.stringify(body), now, row.id); n++;
    }
    audit(ses.username, 'approve.all', n); pushEvent('reports'); return json(res, 200, { ok: true, approved: n });
  }
  if (p === '/api/close-month' && m === 'POST') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    if (!/^\d{4}-\d{2}$/.test(String(b.month))) return json(res, 400, { error: 'شهر غلط' });
    // شبكة أمان: نسخة مشفرة AES-256-GCM من تقارير الشهر قبل الإخفاء (للمسؤول بس)
    const keyFile = path.join(DATA_DIR, 'archive.key');
    if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    const key = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
    const rows0 = db.prepare('SELECT * FROM reports').all().filter(x => monthOf(JSON.parse(x.body).date) === b.month).map(x => reportOut(x, 'admin', new Set()));
    const iv = crypto.randomBytes(12), ci = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([ci.update(JSON.stringify({ month: b.month, reports: rows0 }), 'utf8'), ci.final()]);
    fs.mkdirSync(path.join(DATA_DIR, 'archive'), { recursive: true });
    fs.writeFileSync(path.join(DATA_DIR, 'archive', b.month + '.enc'), Buffer.concat([iv, ci.getAuthTag(), enc]));
    db.prepare('INSERT OR IGNORE INTO closed_months VALUES(?,?,?)').run(b.month, ses.username, new Date().toISOString());
    audit(ses.username, 'month.close', b.month); pushEvent('reports'); return json(res, 200, { ok: true });
  }
  if (p === '/api/reopen-month' && m === 'POST') {
    if (role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
    const b = await readBody(req);
    db.prepare('DELETE FROM closed_months WHERE month=?').run(String(b.month));
    audit(ses.username, 'month.reopen', b.month); pushEvent('reports'); return json(res, 200, { ok: true });
  }
  if (p === '/api/archive-file' && m === 'GET') {
    if (role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
    const mo = new URL(req.url, 'http://x').searchParams.get('month') || '';
    const f = path.join(DATA_DIR, 'archive', mo.replace(/[^0-9-]/g, '') + '.enc');
    if (!fs.existsSync(f)) return json(res, 404, { error: 'مفيش أرشيف للشهر ده' });
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="archive-${mo}.enc"` });
    return res.end(fs.readFileSync(f));
  }
  if (p === '/api/purge-month' && m === 'POST') {
    if (role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
    const b = await readBody(req);
    if (b.confirm !== 'حذف') return json(res, 400, { error: 'اكتب كلمة التأكيد: حذف' });
    if (!closedSet().has(String(b.month)) || !fs.existsSync(path.join(DATA_DIR, 'archive', b.month + '.enc'))) return json(res, 400, { error: 'الشهر لازم يتقفل ويتأرشف الأول' });
    const rows = db.prepare('SELECT id, body FROM reports').all().filter(x => monthOf(JSON.parse(x.body).date) === b.month);
    for (const x of rows) db.prepare('DELETE FROM reports WHERE id=?').run(x.id);
    audit(ses.username, 'month.purge', b.month + ':' + rows.length); pushEvent('reports'); return json(res, 200, { deleted: rows.length });
  }
  if (p === '/api/prices' && m === 'GET') {
    if (!canSeeMoney(role)) return json(res, 200, {});
    const o = {}; for (const r of db.prepare('SELECT * FROM prices').all()) o[r.type] = JSON.parse(r.body); return json(res, 200, o);
  }
  if ((mm = p.match(/^\/api\/prices\/(.+)$/))) {
    if (!canEditPrices(role)) return json(res, 403, { error: 'مش مسموح' });
    const t = decodeURIComponent(mm[1]);
    if (m === 'PUT') { const b = await readBody(req); db.prepare('INSERT INTO prices VALUES(?,?) ON CONFLICT(type) DO UPDATE SET body=excluded.body').run(t, JSON.stringify(b)); audit(ses.username, 'price.set', t); pushEvent('prices'); return json(res, 200, { ok: true }); }
    if (m === 'DELETE') { db.prepare('DELETE FROM prices WHERE type=?').run(t); audit(ses.username, 'price.del', t); pushEvent('prices'); return json(res, 200, { ok: true }); }
  }

  if (p.startsWith('/api/users') && role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
  if (role === 'admin') {
    if (p === '/api/users' && m === 'GET') return json(res, 200, db.prepare('SELECT username, role, name, disabled, hash IS NOT NULL AS claimed FROM users ORDER BY role, username').all().map(u => ({ ...u, claimed: !!u.claimed, disabled: !!u.disabled })));
    if (p === '/api/users' && m === 'POST') {
      const b = await readBody(req);
      const u = String(b.email || '').trim().toLowerCase(), r = String(b.role || '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u)) return json(res, 400, { error: 'اكتب إيميل صحيح' });
      if (!ROLES.includes(r)) return json(res, 400, { error: 'الدور مش صحيح' });
      if (db.prepare('SELECT 1 FROM users WHERE username=?').get(u)) return json(res, 409, { error: 'الإيميل ده موجود' });
      if (r === 'admin' && db.prepare("SELECT COUNT(*) c FROM users WHERE role='admin'").get().c >= 4) return json(res, 400, { error: 'الحد الأقصى ٤ مسؤولين' });
      const name = String(b.name || u.split('@')[0]).slice(0, 60), salt = newSalt();
      const pw = String(b.password || '');
      if (pw) {
        if (pw.length < 8) return json(res, 400, { error: 'كلمة السر ٨ حروف على الأقل' });
        db.prepare('INSERT INTO users(username,role,name,salt,hash) VALUES(?,?,?,?,?)').run(u, r, name, salt, hashPw(salt, pw));
        audit(ses.username, 'user.add', u + ' ' + r); return json(res, 200, { ok: true });
      }
      const code = crypto.randomBytes(5).toString('hex').toUpperCase();
      db.prepare('INSERT INTO users(username,role,name,setup_salt,setup_hash) VALUES(?,?,?,?,?)').run(u, r, name, salt, hashPw(salt, code));
      audit(ses.username, 'user.add', u + ' ' + r + ' (setup code)'); return json(res, 200, { ok: true, setupCode: code });
    }
    if ((mm = p.match(/^\/api\/users\/(.+)$/))) {
      const u = decodeURIComponent(mm[1]).toLowerCase();
      const row = db.prepare('SELECT * FROM users WHERE username=?').get(u);
      if (!row) return json(res, 404, { error: 'مفيش مستخدم بالاسم ده' });
      const otherAdmins = db.prepare("SELECT COUNT(*) c FROM users WHERE role='admin' AND disabled=0 AND username<>?").get(u).c;
      if (m === 'DELETE') {
        if (u === ses.username) return json(res, 400, { error: 'مينفعش تمسح حسابك' });
        if (row.role === 'admin' && !row.disabled && otherAdmins < 1) return json(res, 400, { error: 'لازم يفضل مسؤول واحد على الأقل' });
        db.prepare('DELETE FROM sessions WHERE username=?').run(u); db.prepare('DELETE FROM users WHERE username=?').run(u);
        audit(ses.username, 'user.del', u); return json(res, 200, { ok: true });
      }
      if (m === 'PATCH') {
        const b = await readBody(req); let out = { ok: true };
        if (b.role !== undefined) {
          if (!ROLES.includes(b.role)) return json(res, 400, { error: 'الدور مش صحيح' });
          if (b.role !== row.role) {
            if (u === ses.username) return json(res, 400, { error: 'مينفعش تغير دور حسابك' });
            if (b.role === 'admin' && db.prepare("SELECT COUNT(*) c FROM users WHERE role='admin'").get().c >= 4) return json(res, 400, { error: 'الحد الأقصى ٤ مسؤولين' });
            db.prepare('UPDATE users SET role=? WHERE username=?').run(b.role, u); db.prepare('DELETE FROM sessions WHERE username=?').run(u);
            audit(ses.username, 'user.role', u + ' ' + b.role);
          }
        }
        if (b.name !== undefined) db.prepare('UPDATE users SET name=? WHERE username=?').run(String(b.name).slice(0, 60), u);
        if (b.disabled !== undefined) {
          if (b.disabled && u === ses.username) return json(res, 400, { error: 'مينفعش توقف حسابك' });
          if (b.disabled && row.role === 'admin' && otherAdmins < 1) return json(res, 400, { error: 'لازم يفضل مسؤول واحد على الأقل' });
          db.prepare('UPDATE users SET disabled=? WHERE username=?').run(b.disabled ? 1 : 0, u);
          if (b.disabled) db.prepare('DELETE FROM sessions WHERE username=?').run(u);
          audit(ses.username, b.disabled ? 'user.disable' : 'user.enable', u);
        }
        if (b.password !== undefined) {
          const pw = String(b.password);
          if (pw.length < 8) return json(res, 400, { error: 'كلمة السر ٨ حروف على الأقل' });
          const salt = newSalt();
          db.prepare('UPDATE users SET salt=?, hash=?, setup_hash=NULL, setup_salt=NULL WHERE username=?').run(salt, hashPw(salt, pw), u);
          db.prepare('DELETE FROM sessions WHERE username=?').run(u); audit(ses.username, 'user.pw', u);
        }
        if (b.resetCode) {
          const code = crypto.randomBytes(5).toString('hex').toUpperCase(), salt = newSalt();
          db.prepare('UPDATE users SET salt=NULL, hash=NULL, setup_salt=?, setup_hash=? WHERE username=?').run(salt, hashPw(salt, code), u);
          db.prepare('DELETE FROM sessions WHERE username=?').run(u); audit(ses.username, 'user.resetcode', u); out.setupCode = code;
        }
        return json(res, 200, out);
      }
    }
    if (p === '/api/reset' && m === 'POST') {
      const b = await readBody(req);
      if (b.confirm !== 'مسح') return json(res, 400, { error: 'اكتب كلمة التأكيد' });
      db.exec("DELETE FROM reports; DELETE FROM prices; DELETE FROM equipment; DELETE FROM contractors; DELETE FROM errors; DELETE FROM meta WHERE k='counter';");
      audit(ses.username, 'reset', 'all demo data'); pushEvent('reports'); pushEvent('prices'); return json(res, 200, { ok: true });
    }
    if (p === '/api/clear-reports' && m === 'POST') {
      const b = await readBody(req);
      if (b.confirm !== 'مسح') return json(res, 400, { error: 'اكتب كلمة التأكيد' });
      const n = db.prepare('SELECT COUNT(*) c FROM reports').get().c;
      db.exec("DELETE FROM reports; DELETE FROM closed_months; DELETE FROM meta WHERE k='counter';");
      db.prepare("INSERT OR REPLACE INTO meta(k,v) VALUES('seeded','1')").run();
      audit(ses.username, 'reports.clear', String(n)); pushEvent('reports'); return json(res, 200, { deleted: n });
    }
    if (p === '/api/audit' && m === 'GET') return json(res, 200, db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 100').all());
    if (p === '/api/errors' && m === 'GET') return json(res, 200, db.prepare('SELECT * FROM errors ORDER BY id DESC LIMIT 50').all());
    if (p === '/api/stats' && m === 'GET') {
      const size = fs.statSync(path.join(DATA_DIR, 'equipment.db')).size;
      const disk = fs.statfsSync ? fs.statfsSync(DATA_DIR) : null;
      return json(res, 200, { dbBytes: size, reports: db.prepare('SELECT COUNT(*) c FROM reports').get().c, uptimeSec: Math.round(process.uptime()),
        rssMB: Math.round(process.memoryUsage().rss / 1048576), totalMemMB: Math.round(os.totalmem() / 1048576), freeMemMB: Math.round(os.freemem() / 1048576),
        load: os.loadavg(), diskFreeMB: disk ? Math.round(disk.bavail * disk.bsize / 1048576) : null, diskTotalMB: disk ? Math.round(disk.blocks * disk.bsize / 1048576) : null, node: process.version });
    }
    if (p === '/api/backup' && m === 'GET') {
      const reports = db.prepare('SELECT * FROM reports ORDER BY seq').all().map(reportOut);
      const prices = {}; for (const r of db.prepare('SELECT * FROM prices').all()) prices[r.type] = JSON.parse(r.body);
      audit(ses.username, 'backup', ''); return json(res, 200, { exportedAt: new Date().toISOString(), counter: parseInt(db.prepare("SELECT v FROM meta WHERE k='counter'").get()?.v || '0', 10), reports, prices, equipment: db.prepare('SELECT * FROM equipment').all(), contractors: db.prepare('SELECT name FROM contractors').all().map(x => x.name) });
    }
    if (p === '/api/restore' && m === 'POST') {
      const b = await readBody(req); let added = 0;
      for (const r of (b.reports || [])) {
        if (typeof r.seq !== 'number' || db.prepare('SELECT 1 FROM reports WHERE seq=?').get(r.seq)) continue;
        const body = { ...r }; const st = body.status || 'submitted'; delete body.id; delete body.status; delete body.seq; delete body.createdAt;
        const now = new Date().toISOString();
        db.prepare('INSERT INTO reports VALUES(?,?,?,?,?,?)').run('r' + crypto.randomBytes(8).toString('hex'), r.seq, st, JSON.stringify(body), r.createdAt || now, now); added++;
      }
      for (const n of (b.contractors || [])) if (n) db.prepare('INSERT OR IGNORE INTO contractors VALUES(?)').run(String(n));
      for (const e of (b.equipment || [])) { if (e && e.id && e.contractor && e.name) db.prepare('INSERT OR IGNORE INTO equipment VALUES(?,?,?,?,?,?,?,?)').run(String(e.id), e.contractor, e.name, e.type || '', e.code || '', Number(e.work) || 0, Number(e.wait) || 0, e.created_at || new Date().toISOString()); }
      for (const [t, v] of Object.entries(b.prices || {})) db.prepare('INSERT INTO prices VALUES(?,?) ON CONFLICT(type) DO UPDATE SET body=excluded.body').run(t, JSON.stringify(v));
      audit(ses.username, 'restore', added); pushEvent('reports'); pushEvent('prices'); return json(res, 200, { added });
    }
  }
  if (p === '/api/error' && m === 'POST') { const b = await readBody(req); db.prepare('INSERT INTO errors(t,username,kind,msg) VALUES(?,?,?,?)').run(new Date().toISOString(), ses.username, String(b.kind || '').slice(0, 40), String(b.msg || '').slice(0, 300)); return json(res, 200, { ok: true }); }
  if (p === '/api/ping') return json(res, 200, { ok: true });
  return json(res, 404, { error: 'not found' });
}
import os from 'node:os';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };
const server = http.createServer(async (req, res) => {
  res.on('finish', () => { if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') scheduleSave(); });
  try {
    const url = new URL(req.url, 'http://x');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let f = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!f.startsWith(PUBLIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(PUBLIC, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(f).pipe(res);
  } catch (e) { console.error(e); if (!res.headersSent) json(res, 500, { error: 'server error' }); }
});
let saving = false, dirty = false, saveTimer = null;
async function saveSnap() {
  if (!PG_URL) return;
  if (saving) { dirty = true; return; }
  saving = true;
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const files = {};
    for (const rel of walkFiles(DATA_DIR)) { if (/(-wal|-shm)$/.test(rel) || rel === 'SETUP-CODES.txt') continue; files[rel] = fs.readFileSync(path.join(DATA_DIR, rel)).toString('base64'); }
    const data = zlib.gzipSync(Buffer.from(JSON.stringify({ at: new Date().toISOString(), files }))).toString('base64');
    await pgq('INSERT INTO app_snapshot(id,data,updated_at) VALUES(1,$1,now()) ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated_at=now()', [data]);
  } catch (e) { console.error('فشل حفظ النسخة:', e.message); dirty = true; }
  finally { saving = false; if (dirty) { dirty = false; scheduleSave(); } }
}
function scheduleSave() { if (!PG_URL || saveTimer) return; saveTimer = setTimeout(() => { saveTimer = null; saveSnap(); }, 1500); }
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { if (saveTimer) clearTimeout(saveTimer); try { await saveSnap(); } catch (e) { /* ignore */ } process.exit(0); });
server.listen(PORT, () => console.log('جاهز على المنفذ', PORT));
setInterval(() => { for (const c of clients) c.write(': ping\n\n'); db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now()); }, 25000).unref();
