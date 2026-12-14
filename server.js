// خادم نظام تقرير المعدات: Node 22 + SQLite (مدمجة)، بدون أي مكتبات خارجية.
// التشغيل: node server/server.js   (المتغيرات: PORT, DATA_DIR)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { testLink, migrateAndVerify, loadLinkCfg, saveLinkCfg, loadLinkReport, saveLinkReport } from './dblink.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const verCache = {};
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
CREATE TABLE IF NOT EXISTS closed_weeks(wk TEXT PRIMARY KEY, start TEXT, end TEXT, closed_by TEXT, closed_at TEXT);
CREATE TABLE IF NOT EXISTS reopened_weeks(wk TEXT PRIMARY KEY, reopened_by TEXT, reopened_at TEXT);
CREATE TABLE IF NOT EXISTS closings(id INTEGER PRIMARY KEY AUTOINCREMENT, contractor TEXT NOT NULL, from_date TEXT, to_date TEXT, count INTEGER, closed_by TEXT, closed_at TEXT, paid_by TEXT, paid_at TEXT);
CREATE TABLE IF NOT EXISTS equipment(id TEXT PRIMARY KEY, contractor TEXT NOT NULL, name TEXT NOT NULL, type TEXT, code TEXT, work REAL DEFAULT 0, wait REAL DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS contractors(name TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS contractor_archive(name TEXT PRIMARY KEY, first_seen TEXT, last_seen TEXT);
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT, username TEXT, action TEXT, target TEXT);
CREATE TABLE IF NOT EXISTS errors(id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT, username TEXT, kind TEXT, msg TEXT);
`);
try { db.prepare('SELECT kind FROM closings LIMIT 1').get(); } catch (e) { db.exec('ALTER TABLE closings ADD COLUMN kind TEXT'); }
/* سجل المقاولين: كل اسم دخل السيستم بيفضل مسجل حتى لو اتشال من «المقاولين» */
function rememberContractor(name) {
  const n = String(name || '').trim();
  if (!n) return;
  const now = new Date().toISOString();
  try { db.prepare('INSERT INTO contractor_archive(name, first_seen, last_seen) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET last_seen=excluded.last_seen').run(n, now, now); } catch (e) { /* ignore */ }
}
function allContractorNames() {
  const set = new Map();
  const put = (n) => { const s = String(n || '').trim(); if (s) set.set(normName(s) || s, s); };
  try { db.prepare('SELECT name FROM contractor_archive').all().forEach(x => put(x.name)); } catch (e) { /* ignore */ }
  db.prepare('SELECT name FROM contractors').all().forEach(x => put(x.name));
  db.prepare('SELECT DISTINCT contractor FROM equipment').all().forEach(x => put(x.contractor));
  for (const row of db.prepare('SELECT body FROM reports').all()) {
    try { for (const c of (JSON.parse(row.body).contractors || [])) put(c && c.name); } catch (e) { /* ignore */ }
  }
  return Array.from(set.values()).sort((a, b) => a.localeCompare(b, 'ar'));
}
try { allContractorNames().forEach(rememberContractor); } catch (e) { /* ignore */ }
try { db.exec('ALTER TABLE equipment ADD COLUMN wait_nd REAL DEFAULT 0'); } catch (e) { /* column exists */ }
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
const hashPwAsync = (salt, pw) => new Promise((ok, no) => crypto.scrypt(pw, salt, 32, (e, k) => e ? no(e) : ok(k.toString('hex'))));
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
  [['demoeq1', 'حفار 1', 'حفار', '1', 500, 250], ['demoeq2', 'لودر 1', 'لودر', '2', 450, 225]].forEach(([id, n, t, c, w, wt]) => db.prepare('INSERT OR IGNORE INTO equipment(id, contractor, name, type, code, work, wait, created_at) VALUES(?,?,?,?,?,?,?,?)').run(id, 'محمد توفيق', n, t, c, w, wt, new Date().toISOString()));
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
const BK_DIR = path.join(DATA_DIR, 'backups');
function dumpAll() {
  const reports = db.prepare('SELECT * FROM reports ORDER BY seq').all().map(x => reportOut(x));
  const prices = {}; for (const r of db.prepare('SELECT * FROM prices').all()) prices[r.type] = JSON.parse(r.body);
  return { exportedAt: new Date().toISOString(), counter: parseInt(db.prepare("SELECT v FROM meta WHERE k='counter'").get()?.v || '0', 10), reports, prices,
    equipment: db.prepare('SELECT * FROM equipment').all(), contractors: db.prepare('SELECT name FROM contractors').all().map(x => x.name),
    closings: db.prepare('SELECT * FROM closings').all(), closed_months: db.prepare('SELECT * FROM closed_months').all(),
    closed_weeks: db.prepare('SELECT * FROM closed_weeks').all(), reopened_weeks: db.prepare('SELECT * FROM reopened_weeks').all() };
}
function autoBackup() {
  try {
    fs.mkdirSync(BK_DIR, { recursive: true });
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
    const f = path.join(BK_DIR, day + '.json');
    if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify(dumpAll()));
  } catch (e) { /* ignore */ }
}
let dataVer = 0;
const sendCached = (req, res, body) => {
  const tag = '"' + crypto.createHash('sha1').update(body).digest('hex').slice(0, 20) + '"';
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag, 'Cache-Control': 'no-store' }); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ETag: tag }); res.end(body);
};
const listsFp = () => dataVer + '|' + db.prepare("SELECT (SELECT count(*) || ':' || COALESCE(max(updated_at),'') || ':' || COALESCE(sum(length(body) + length(COALESCE(status,''))),0) FROM reports) || '|' || (SELECT COALESCE(group_concat(month),'') FROM closed_months) || '|' || (SELECT COALESCE(group_concat(wk),'') FROM closed_weeks) || '|' || (SELECT COALESCE(group_concat(wk),'') FROM reopened_weeks) AS f").get().f + '|' + todayCairo();
const repCache = new Map();
const pushEvent = (type) => { dataVer++; autoBackup(); for (const c of clients) c.write(`data: ${type}\n\n`); };

/* ---------- تقفيل الورديات الأوتوماتيك ٨:٣٠ الصبح ----------
   أي تقرير لسه «مسودة» عند الموظف بعد ما ورديته تخلص بيتقفل ويتحول للتشغيل لوحده،
   مرة واحدة بس في اليوم الساعة ٨:٣٠ بتوقيت القاهرة. التقارير اللي الموظف قفلها يدوي
   حالتها بتبقى submitted فالدالة دي مش بتلمسها.
   AUTOCLOSE_NOW متغير للاختبار بس (مثال 2026-12-13T08:31) — في التشغيل الحقيقي بيتجاهل. */
const AUTO_CLOSE_AT = '08:30';
function cairoNow() {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = {}; for (const x of f.formatToParts(new Date())) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, hhmm: `${p.hour}:${p.minute}` };
}
function autoCloseShifts() {
  const test = String(process.env.AUTOCLOSE_NOW || '').trim();
  const now = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(test) ? { date: test.slice(0, 10), hhmm: test.slice(11, 16) } : cairoNow();
  if (now.hhmm < AUTO_CLOSE_AT) return { ok: true, skipped: 'before', now: now.hhmm };
  const last = db.prepare("SELECT v FROM meta WHERE k='autoclose_last'").get()?.v || '';
  if (last === now.date) return { ok: true, skipped: 'already', date: now.date };
  const rows = db.prepare("SELECT * FROM reports WHERE status='draft'").all();
  const at = new Date().toISOString();
  let n = 0;
  for (const row of rows) {
    let body; try { body = JSON.parse(row.body); } catch (e) { continue; }
    const d = String(body.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d >= now.date) continue; /* الوردية لسه ما خلصتش */
    body.shiftClosedAt = at; body.autoClosed = true; body.autoClosedAt = at;
    db.prepare("UPDATE reports SET status='submitted', body=?, updated_at=? WHERE id=?").run(JSON.stringify(body), at, row.id);
    audit('system', 'shift.autoclose', `${row.id} ${d}`); n++;
  }
  db.prepare("INSERT INTO meta(k,v) VALUES('autoclose_last',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(now.date);
  if (n) pushEvent('reports');
  return { ok: true, date: now.date, closed: n };
}
let _acLast = 0;
const maybeAutoClose = () => { const t = Date.now(); if (t - _acLast < 60000) return; _acLast = t; try { autoCloseShifts(); } catch (e) { console.error('autoclose', e.message); } };

const closedSet = () => new Set(db.prepare('SELECT month FROM closed_months').all().map(x => x.month));
const closedWeeksList = () => db.prepare('SELECT * FROM closed_weeks ORDER BY start DESC').all();
const reopenedWeeksList = () => db.prepare('SELECT * FROM reopened_weeks').all();
const CAIRO_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
const todayCairo = () => CAIRO_FMT.format(new Date());
/* الأسابيع بتتحسب جوه كل شهر: أول أسبوع يبدأ من يوم 1 مهما كان يومه ويقفل الجمعة، وبعدها سبت-جمعة، وآخر أسبوع يقفل مع نهاية الشهر */
const weekOfCairo = (d) => {
  const [y, m, dd] = String(d || '').split('-').map(Number);
  if (!y || !m || !dd) return null;
  const monthStart = new Date(Date.UTC(y, m - 1, 1));
  const monthEnd = new Date(Date.UTC(y, m, 0));
  const cur = new Date(Date.UTC(y, m - 1, dd));
  const off = (cur.getUTCDay() + 1) % 7;
  const start = new Date(cur); start.setUTCDate(start.getUTCDate() - off);
  if (start < monthStart) start.setTime(monthStart.getTime());
  const fri = new Date(start); fri.setUTCDate(fri.getUTCDate() + ((5 - start.getUTCDay() + 7) % 7));
  const end = fri > monthEnd ? monthEnd : fri;
  const iso = (x) => x.toISOString().slice(0, 10);
  return { start: iso(start), end: iso(end) };
};
const monthOf = (d) => String(d || '').slice(0, 7);
const normDig = (s) => String(s ?? '').replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
const normName = (s) => normDig(s).replace(/\s+/g, '').toLowerCase();
/* مفتاح مطابقة المعدات: أرقام عربية/هندية، حروف عربية بأشكالها، مسافات ورموز، حالة الحروف */
const eqKey = (s) => normDig(String(s ?? ''))
  .replace(/[\u064B-\u0652\u0640\u0670]/g, '')
  .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
  .replace(/\u0649/g, '\u064A').replace(/\u0626/g, '\u064A')
  .replace(/\u0624/g, '\u0648').replace(/\u0629/g, '\u0647')
  .replace(/[^\p{L}\p{N}]+/gu, '')
  .toLowerCase();
const nzCode = (c) => { const d = normDig(String(c ?? '').trim()); return d && d !== '0' ? d : ''; };
const eqRowName = (x) => String((x && (x.type || '')) || '').trim() + (x && String(x.model || '').trim() ? ' – ' + String(x.model).trim() : '');

/* ---------- فحص التكرار قبل التقفيل ----------
   التكرار = نفس اليوم + نفس الوردية + نفس المقاول + نفس المعدة (نفس الكود، أو نفس الاسم لو الكود ناقص)
   عند كل الموظفين مش عند الموظف الواحد بس. */
const SEQ_BLOCK = 99999999;
const seqPrefix = (k) => { let out = ''; while (k > 0) { k--; out = String.fromCharCode(65 + (k % 26)) + out; k = Math.floor(k / 26); } return out; };
const fmtSeqS = (n) => { const v = Number(n); if (!Number.isInteger(v) || v < 1) return String(n); return seqPrefix(Math.floor((v - 1) / SEQ_BLOCK)) + String((v - 1) % SEQ_BLOCK + 1).padStart(8, '0'); };
const dmY = (d) => { const p = String(d || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(d || '—'); };
const isNDrow = (x) => !!x.noDriver || /بدون\s*سائق/.test(String((x && x.note) || ''));
function dupGroupsAll() {
  const live = db.prepare('SELECT id, seq, status, body FROM reports').all()
    .filter(r => r.status !== 'canceled' && r.status !== 'rejected')
    .map(r => ({ id: r.id, seq: r.seq, status: r.status, body: JSON.parse(r.body) }))
    .filter(r => r.body && !r.body.dismissed);
  /* اسم صاحب التقرير من حساب المستخدم (مش الإيميل) — بيتعرض جنب رقم كل تقرير في رسالة منع التقفيل */
  const unames = new Map(db.prepare('SELECT username, name FROM users').all().map(u => [String(u.username || ''), String(u.name || '').trim()]));
  const ownerOf = (b) => unames.get(String((b && b.createdBy) || '')) || String((b && b.employee && b.employee.name) || '').trim() || String((b && b.createdBy) || '');
  const buckets = new Map();
  for (const r of live) {
    for (const c of (r.body.contractors || [])) for (const x of (c.rows || [])) {
      const k = [r.body.date, r.body.shift === 'night' ? 'night' : 'day', normName((c && c.name) || ''), isNDrow(x) ? 'nd' : 'reg'].join('|');
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push({ id: r.id, seq: r.seq, status: r.status, date: r.body.date, shift: r.body.shift === 'night' ? 'night' : 'day', contractor: String((c && c.name) || '').trim(), eq: eqRowName(x), code: nzCode(x.code), nameKey: eqKey(eqRowName(x)), eqId: (x && x.eqId) || '', owner: ownerOf(r.body) });
    }
  }
  const out = [];
  for (const [, items] of buckets) {
    const parent = items.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const x = items[i], y = items[j];
      if (x.id === y.id) continue;
      const codesConflict = x.code && y.code && x.code !== y.code;
      const idsConflict = x.eqId && y.eqId && x.eqId !== y.eqId;
      const codeMatch = x.code && y.code && x.code === y.code;
      const nameMatch = !codesConflict && !idsConflict && x.nameKey && x.nameKey === y.nameKey;
      if (codeMatch || nameMatch) parent[find(i)] = find(j);
    }
    const cls = new Map();
    items.forEach((it, i) => { const p = find(i); if (!cls.has(p)) cls.set(p, []); cls.get(p).push(it); });
    for (const [, members] of cls) {
      const byRep = new Map();
      for (const m of members) if (!byRep.has(m.id)) byRep.set(m.id, m);
      const reps = [...byRep.values()];
      if (reps.length < 2) continue;
      out.push({ date: reps[0].date, shift: reps[0].shift, contractor: reps[0].contractor, eq: reps[0].eq, code: reps[0].code, seqs: reps.map(r => r.seq).sort((p, q) => p - q), ids: reps.map(r => r.id), reports: reps.map(r => ({ id: r.id, seq: r.seq, owner: r.owner })).sort((p, q) => p.seq - q.seq) });
    }
  }
  return out;
}
function dupBlock(ids) {
  const want = new Set(ids.map(String));
  return dupGroupsAll().filter(g => g.ids.some(id => want.has(id)));
}
function dupMsg(groups, what) {
  const line = (r) => `• تقرير ${fmtSeqS(r.seq)} — ${r.owner || 'بدون اسم'}`;
  const parts = groups.slice(0, 3).map(g => {
    const sh = g.shift === 'night' ? 'ليلي' : 'نهاري';
    const eq = (g.eq || 'معدة').trim();
    const list = (g.reports && g.reports.length) ? g.reports : g.seqs.map(s => ({ seq: s, owner: '' }));
    return `معدة «${eq}»${g.code ? ' (كود ' + g.code + ')' : ''} عند المقاول «${g.contractor || 'بدون اسم'}» يوم ${dmY(g.date)} وردية ${sh} — مسجلة في ${list.length} تقارير:\n` + list.map(line).join('\n');
  });
  const more = groups.length > 3 ? `\nوكمان ${groups.length - 3} حالة تكرار تانية.` : '';
  return `مش هينفع ${what}: فيه تكرار لسه متحلش.\n${parts.join('\n')}${more}\nلازم واحد من أصحاب التقارير يحذف تقريره المكرر الأول — أول ما يتحذف، التقفيل يفتح للكل.`;
}
/* مسافة الحروف (Damerau-Levenshtein) لغلطات الكتابة البسيطة زي فلوفو/فولفو */
function levDist(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  const d = [];
  for (let i = 0; i <= m; i++) { d.push(new Array(n + 1).fill(0)); d[i][0] = i; }
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[m][n];
}
/* مطابقة صف تقرير مع معدة مسجلة للمقاول:
   كود → مفتاح مطابق → احتواء الاسم → غلطة حرف واحدة (وحيدة) — ولو التشابه مش قاطع بنعلّمها للمراجعة */
function resolveEquip(cname, row, eqAll) {
  const pool = (eqAll || []).filter(e => normName(e.contractor) === normName(cname));
  if (!pool.length) return { none: true };
  const sameRates = (arr) => arr.every(e => Number(e.work) === Number(arr[0].work) && Number(e.wait) === Number(arr[0].wait));
  const xc = nzCode(row && row.code);
  if (xc) {
    const byCode = pool.filter(e => nzCode(e.code) === xc);
    if (byCode.length === 1) return { eq: byCode[0], by: 'code' };
    if (byCode.length > 1) return sameRates(byCode) ? { eq: byCode[0], by: 'code' } : { ambiguous: byCode.map(e => e.name) };
  }
  const key = eqKey(eqRowName(row));
  if (!key) return { none: true };
  const exact = pool.filter(e => eqKey(e.name) === key || eqKey(eqRowName(e)) === key);
  if (exact.length) return exact.length === 1 ? { eq: exact[0], by: 'key' } : (sameRates(exact) ? { eq: exact[0], by: 'key' } : { ambiguous: exact.map(e => e.name) });
  if (key.length >= 3) {
    const loose = pool.filter(e => { const k = eqKey(e.name); return k && k.length >= 3 && (k.endsWith(key) || key.endsWith(k)); });
    if (loose.length === 1) return { eq: loose[0], by: 'loose' };
    if (loose.length > 1) return sameRates(loose) ? { eq: loose[0], by: 'loose' } : { ambiguous: loose.map(e => e.name) };
  }
  const near = pool.map(e => ({ e, k: eqKey(e.name) })).filter(x => x.k.length >= 4).map(x => ({ e: x.e, d: levDist(key, x.k) })).filter(x => x.d <= 1);
  if (near.length) {
    const best = Math.min(...near.map(x => x.d));
    const top = near.filter(x => x.d === best).map(x => x.e);
    if (top.length === 1) return { eq: top[0], by: 'fuzzy', fuzzy: true };
    if (sameRates(top)) return { eq: top[0], by: 'fuzzy', fuzzy: true };
    return { ambiguous: top.map(e => e.name) };
  }
  return { none: true };
}
function snapRates(body) {
  const eqAll = db.prepare('SELECT id, contractor, name, type, code, work, wait, wait_nd FROM equipment').all();
  for (const c of (body.contractors || [])) for (const x of (c.rows || [])) {
    delete x.rate; delete x.eqFuzzy; delete x.eqReview; delete x.eqType;
    let e = x.eqId ? eqAll.find(z => z.id === String(x.eqId)) : null;
    let by = 'id';
    if (!e) {
      /* أي كتابة لنفس المعدة (٦٦g / 66 g / فلوفو ٣٠٠) بتربط بالمعدة المسجلة وسعرها */
      const r = resolveEquip(c.name, x, eqAll);
      if (r.eq) { e = r.eq; x.eqId = e.id; by = r.by; if (r.fuzzy) x.eqFuzzy = e.name; }
      else if (r.ambiguous) x.eqReview = r.ambiguous.slice(0, 4);
    }
    if (e) {
      x.rate = { work: e.work, wait: e.wait, waitND: e.wait_nd };
      /* التقرير بياخد نوع المعدة واسمها من سجل المعدات (فولفو ٣٠٠ = حفار) */
      const canonType = String(e.type || '').trim() || String(e.name || '').trim();
      const canonName = String(e.name || '').trim();
      if (canonType) x.eqType = canonType;
      const typed = (String(x.type || '').trim() + (String(x.model || '').trim() ? ' – ' + String(x.model).trim() : '')).trim();
      const canonShown = (canonType + (canonName && eqKey(canonName) !== eqKey(canonType) ? ' – ' + canonName : '')).trim();
      if (typed && eqKey(typed) !== eqKey(canonShown)) x.eqTyped = typed;
      if (canonType) x.type = canonType;
      x.model = (canonName && eqKey(canonName) !== eqKey(canonType)) ? canonName : '';
      if (by === 'fuzzy') x.eqFuzzy = e.name;
    }
  }
}
const upLat = (s) => String(s ?? '').replace(/[a-z]/g, ch => ch.toUpperCase());
function upReportBody(b) {
  if (!b || typeof b !== 'object') return;
  for (const k of ['place', 'client', 'cargo', 'supervisor', 'notes', 'rejectReason']) if (b[k] != null) b[k] = upLat(b[k]);
  if (b.employee && b.employee.name != null) b.employee.name = upLat(b.employee.name);
  for (const c of (b.contractors || [])) {
    if (c.name != null) c.name = upLat(c.name);
    for (const x of (c.rows || [])) for (const k of ['type', 'model', 'code', 'note']) if (x[k] != null) x[k] = upLat(x[k]);
  }
}
/* اعتماد تقرير فيه مقاول/معدة مش مسجلين: تسجيلهم تلقائي بأسعار صفر (يظهروا «بدون سعر» للحسابات) */
function autoRegisterFromReport(body, actor) {
  const added = [];
  const ctRows = db.prepare('SELECT name FROM contractors').all();
  for (const c of (body.contractors || [])) {
    const cn = upLat(String((c && c.name) || '').trim()); if (!cn) continue;
    if (!ctRows.some(x => normName(x.name) === normName(cn))) {
      db.prepare('INSERT OR IGNORE INTO contractors VALUES(?)').run(cn);
      ctRows.push({ name: cn }); added.push('مقاول جديد: ' + cn);
    }
    const eqAll = db.prepare('SELECT id, contractor, name, code FROM equipment').all();
    for (const x of (c.rows || [])) {
      const t = upLat(String(x.type || '').trim()); if (!t) continue;
      if (x.eqId && db.prepare('SELECT 1 FROM equipment WHERE id=?').get(String(x.eqId))) continue;
      const nm = t + (String(x.model || '').trim() ? ' – ' + upLat(String(x.model).trim()) : '');
      const code = String(x.code || '').trim();
      const hit = resolveEquip(cn, { type: t, model: x.model, code }, eqAll);
      if (hit.eq || hit.ambiguous) continue;
      const id = 'e' + crypto.randomBytes(6).toString('hex');
      db.prepare('INSERT INTO equipment(id, contractor, name, type, code, work, wait, wait_nd, created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id, cn, nm, t, code, 0, 0, 0, new Date().toISOString());
      eqAll.push({ id, contractor: cn, name: nm, code });
      added.push('معدة جديدة: ' + cn + '/' + nm + (code ? ' (' + code + ')' : ''));
    }
  }
  if (added.length) { audit(actor, 'auto.register', added.join(' | ')); pushEvent('prices'); }
  return added;
}
/* ترقية لمرة واحدة: توحيد تخزين الحروف اللاتينية كابيتال في البيانات الموجودة */
if (!db.prepare("SELECT v FROM meta WHERE k='upperLat_v1'").get()) {
  let nR = 0, nE = 0, nC = 0;
  for (const row of db.prepare('SELECT id, body FROM reports').all()) {
    const b = JSON.parse(row.body); const before = JSON.stringify(b);
    upReportBody(b);
    if (JSON.stringify(b) !== before) { db.prepare('UPDATE reports SET body=? WHERE id=?').run(JSON.stringify(b), row.id); nR++; }
  }
  for (const e of db.prepare('SELECT id, contractor, name, type, code FROM equipment').all()) {
    const u = { contractor: upLat(e.contractor), name: upLat(e.name), type: upLat(e.type), code: upLat(e.code) };
    if (u.contractor !== e.contractor || u.name !== e.name || u.type !== e.type || u.code !== e.code) {
      db.prepare('UPDATE equipment SET contractor=?, name=?, type=?, code=? WHERE id=?').run(u.contractor, u.name, u.type, u.code, e.id); nE++;
    }
  }
  for (const c of db.prepare('SELECT name FROM contractors').all()) {
    const u = upLat(c.name);
    if (u !== c.name) { db.prepare('UPDATE contractors SET name=? WHERE name=?').run(u, c.name); nC++; }
  }
  db.prepare("INSERT INTO meta(k,v) VALUES('upperLat_v1',?)").run(new Date().toISOString());
  audit('system', 'migrate.upperLat', 'reports:' + nR + ' equipment:' + nE + ' contractors:' + nC);
}
const reportOut = (row, role, closed, wks, rws) => {
  const r = JSON.parse(row.body);
  r.id = row.id; r.seq = row.seq; r.status = row.status; r.createdAt = row.created_at;
  r.archived = (closed || closedSet()).has(monthOf(r.date));
  const w = r.date ? weekOfCairo(r.date) : null;
  let wc = false; // مفيش تقفيل أسبوعي تلقائي: الأسبوع يتقفل يدوي بس
  if (w) {
    if ((wks || closedWeeksList()).find(x => x.wk === w.start)) wc = true;
    if ((rws || reopenedWeeksList()).find(x => x.wk === w.start)) wc = false;
  }
  r.weekClosed = wc;
  return r;
};

async function api(req, res, url) {
  const m = req.method, p = url.pathname;
  if (p === '/api/version') { try { const h = crypto.createHash('sha1'); for (const n of ['index.html', 'app.js', 'styles.css']) { const f = path.join(PUBLIC, n); const st = fs.statSync(f); const k = n + st.mtimeMs + st.size; if (!verCache[n] || verCache[n].k !== k) verCache[n] = { k, h: crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex') }; h.update(verCache[n].h); } res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ v: h.digest('hex').slice(0, 12) })); } catch (e) { return json(res, 200, { v: '' }); } }
  if (p === '/api/health') return json(res, 200, { ok: true, time: new Date().toISOString() });
  /* تقفيل الورديات الأوتوماتيك: بيتنادى من GitHub Action كل يوم ٨:٣٠ القاهرة، ومن أي طلب API كتحقق إضافي */
  if (p === '/api/autoclose') return json(res, 200, autoCloseShifts());
  maybeAutoClose();

  if (p === '/api/login' && m === 'POST') {
    const b = await readBody(req);
    const u = String(b.username || '').trim().toLowerCase();
    const key = u + '|' + req.socket.remoteAddress;
    if (throttled(key)) return json(res, 429, { error: 'محاولات كتير، جرب بعد شوية' });
    const row = db.prepare('SELECT * FROM users WHERE username=?').get(u);
    let ok = false;
    if (row && row.disabled) return json(res, 403, { error: 'الحساب ده متوقف، كلم المسؤول' });
    if (row) {
      if (row.hash) ok = (await hashPwAsync(row.salt, String(b.password || ''))) === row.hash;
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
    return sendCached(req, res, JSON.stringify(list));
  }
  if (p === '/api/contractors' && m === 'GET') {
    const names = new Set(db.prepare('SELECT name FROM contractors').all().map(x => x.name));
    db.prepare('SELECT DISTINCT contractor FROM equipment').all().forEach(x => names.add(x.contractor));
    return sendCached(req, res, JSON.stringify(Array.from(names).sort()));
  }
  if (p.startsWith('/api/contractors') && m !== 'GET') {
    if (!canSeeMoney(ses.role)) return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    const n = upLat(String(b.name || '').trim().slice(0, 80));
    if (p === '/api/contractors' && m === 'POST') {
      if (!n) return json(res, 400, { error: 'اكتب اسم المقاول' });
      if (db.prepare('SELECT name FROM contractors').all().some(x => normName(x.name) === normName(n))) return json(res, 409, { error: 'المقاول ده موجود' });
      db.prepare('INSERT INTO contractors VALUES(?)').run(n); rememberContractor(n); audit(ses.username, 'contractor.add', n); pushEvent('prices'); return json(res, 200, { ok: true });
    }
    if (p === '/api/contractors/rename' && m === 'POST') {
      const to = upLat(String(b.to || '').trim().slice(0, 80));
      if (!n || !to) return json(res, 400, { error: 'اكتب الاسم الجديد' });
      if (normName(to) !== normName(n) && db.prepare('SELECT name FROM contractors').all().some(x => normName(x.name) === normName(to))) return json(res, 409, { error: 'الاسم ده موجود' });
      db.prepare('INSERT OR IGNORE INTO contractors VALUES(?)').run(to); db.prepare('UPDATE equipment SET contractor=? WHERE contractor=?').run(to, n);
      rememberContractor(n); rememberContractor(to);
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
    const f = { contractor: upLat(String(b.contractor || '').trim().slice(0, 80)), name: upLat(String(b.name || '').trim().slice(0, 80)), type: upLat(String(b.type || '').trim().slice(0, 80)), code: upLat(String(b.code || '').trim().slice(0, 20)), work: Math.max(0, Number(b.work) || 0), wait: Math.max(0, Number(b.wait) || 0), waitND: Math.max(0, Number(b.waitND) || 0) };
    if (!f.contractor || !f.name) return json(res, 400, { error: 'اكتب اسم المقاول واسم المعدة' });
    const dup = db.prepare('SELECT id, name, code, contractor FROM equipment').all().filter(x => normName(x.contractor) === normName(f.contractor)).find(x => {
      const xc = nzCode(x.code), fc = nzCode(f.code);
      if (xc && fc) return xc === fc;
      return normName(x.name) === normName(f.name);
    });
    if (m === 'POST') {
      if (dup) return json(res, 409, { error: 'المعدة دي موجودة عند نفس المقاول' });
      db.prepare('INSERT OR IGNORE INTO contractors VALUES(?)').run(f.contractor);
      const id = 'e' + crypto.randomBytes(6).toString('hex');
      db.prepare('INSERT INTO equipment(id, contractor, name, type, code, work, wait, wait_nd, created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id, f.contractor, f.name, f.type, f.code, f.work, f.wait, f.waitND, new Date().toISOString());
      audit(ses.username, 'equipment.add', f.contractor + '/' + f.name); pushEvent('prices'); return json(res, 200, { id });
    }
    if (dup && dup.id !== em[1]) return json(res, 409, { error: 'المعدة دي موجودة عند نفس المقاول' });
    db.prepare('UPDATE equipment SET contractor=?, name=?, type=?, code=?, work=?, wait=?, wait_nd=? WHERE id=?').run(f.contractor, f.name, f.type, f.code, f.work, f.wait, f.waitND, em[1]);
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

  if (p === '/api/archived' && m === 'GET') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    const cs = closedSet();
    const months = db.prepare('SELECT * FROM closed_months ORDER BY month DESC').all();
    const cwl = closedWeeksList(), rwl = reopenedWeeksList();
    const rows = db.prepare('SELECT * FROM reports ORDER BY seq DESC LIMIT 5000').all().map(x => reportOut(x, role, cs, cwl, rwl)).filter(x => x.archived);
    return json(res, 200, { months, reports: rows });
  }
  if (p === '/api/reports' && m === 'GET') {
    const wantAll0 = new URL(req.url, 'http://x').searchParams.get('all') === '1' && canSeeMoney(role);
    const ck = role + '|' + (role === 'employee' ? ses.username : '') + '|' + (wantAll0 ? 1 : 0), fp = listsFp();
    const hit = repCache.get(ck);
    if (hit && hit.fp === fp) return sendCached(req, res, hit.body);
    const cs = closedSet();
    const ws = closedWeeksList(), rws = reopenedWeeksList();
    const wantAll = new URL(req.url, 'http://x').searchParams.get('all') === '1' && canSeeMoney(role);
    let rows = db.prepare('SELECT * FROM reports ORDER BY seq DESC LIMIT ' + (role === 'employee' ? 1000000 : 5000)).all().map(x => reportOut(x, role, cs, ws, rws));
    if (!wantAll && role !== 'admin' && role !== 'employee') rows = rows.filter(x => !x.archived && (canSeeMoney(role) || !x.weekClosed));
    rows = rows.filter(x => !x.dismissed);
    rows = rows.filter(x => x.status !== 'draft' || (role === 'employee' && x.createdBy === ses.username));
    if (role === 'employee') rows = rows.filter(x => x.createdBy === ses.username && ((!x.archived && !x.opsMonthClosed && !x.weekClosed) || x.status === 'dup_returned'));
    if (!canSeeMoney(role)) rows = rows.map(r => { const c = { ...r }; delete c.totals; c.contractors = (c.contractors || []).map(k => ({ ...k, rows: (k.rows || []).map(x => { const y = { ...x }; delete y.rate; return y; }) })); return c; });
    /* اسم صاحب التقرير من حسابه — عشان يبان جنب رقم التقرير في تاب التقارير المكررة */
    const unamesR = new Map(db.prepare('SELECT username, name FROM users').all().map(u => [String(u.username || ''), String(u.name || '').trim()]));
    rows.forEach(x => { x.ownerName = unamesR.get(String(x.createdBy || '')) || ''; });
    const body = JSON.stringify(rows);
    if (repCache.size > 300) repCache.clear();
    repCache.set(ck, { fp, body });
    return sendCached(req, res, body);
  }
  if (p === '/api/excel' && m === 'GET') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    const cs = closedSet(), ws = closedWeeksList(), rws = reopenedWeeksList();
    const rows = db.prepare('SELECT * FROM reports ORDER BY seq').all()
      .map(x => reportOut(x, role, cs, ws, rws))
      .filter(x => x.status !== 'draft' && !x.dismissed);
    return json(res, 200, { names: allContractorNames(), reports: rows, exportedAt: new Date().toISOString() });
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
/* كل بيانات التقرير إلزامية ما عدا اسم مشرف الوردية */
function repMissing(b) {
  const miss = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String((b && b.date) || ''))) miss.push('التاريخ');
  if (!['day', 'night'].includes(b && b.shift)) miss.push('الوردية');
  if (!String((b && b.place) || '').trim()) miss.push('اسم الباخرة / مكان العمل');
  if (!String((b && b.client) || '').trim()) miss.push('العميل');
  if (!String((b && b.cargo) || '').trim()) miss.push('نوع البضاعة');
  if (!String((b && b.equipCount) || '').trim()) miss.push('عدد المعدات');
  const cts = Array.isArray(b && b.contractors) ? b.contractors : [];
  if (!cts.length) miss.push('المقاول');
  cts.forEach((c, i) => {
    const cn = String((c && c.name) || '').trim();
    if (!cn) miss.push(`اسم المقاول (${i + 1})`);
    const rows = Array.isArray(c && c.rows) ? c.rows : [];
    if (!rows.length) miss.push(`معدة للمقاول ${cn || i + 1}`);
    rows.forEach((r, j) => {
      const tag = `${cn || 'مقاول ' + (i + 1)} · معدة ${j + 1}`;
      if (!String((r && r.type) || '').trim()) miss.push(`نوع المعدة (${tag})`);
      if (!String((r && r.code) || '').trim()) miss.push(`كود المعدة (${tag})`);
      if (!(r && r.noDriver)) {
        if (!String((r && r.start) || '').trim()) miss.push(`بداية التشغيل (${tag})`);
        if (!String((r && r.end) || '').trim()) miss.push(`نهاية التشغيل (${tag})`);
      }
    });
  });
  if (!b || !b.employee || !String(b.employee.name || '').trim()) miss.push('اسم الموظف');
  if (!b || !b.signature) miss.push('التوقيع');
  return miss;
}
  if (p === '/api/reports' && m === 'POST') {
    if (role !== 'employee' && role !== 'admin') return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    if (typeof b.seq !== 'number') return json(res, 400, { error: 'seq' });
    const rowsIn = (b.contractors || []).flatMap(c => c.rows || []);
    const rowFilled = r => [r.type, r.code, r.start, r.end, r.stop, r.wait, r.discH, r.discCash, r.note].some(v => String(v ?? '').trim() !== '');
    if (!b.employee || !String(b.employee.name || '').trim()) return json(res, 400, { error: 'اسم الموظف مطلوب' });
    if (!b.signature) return json(res, 400, { error: 'التوقيع مطلوب' });
    if (rowsIn.some(r => rowFilled(r) && !String(r.type ?? '').trim())) return json(res, 400, { error: 'نوع المعدة مطلوب لكل معدة' });
    if (rowsIn.some(r => rowFilled(r) && !String(r.code ?? '').trim())) return json(res, 400, { error: 'كود المعدة مطلوب (اكتب 0 لو مفيش كود)' });
    if (closedSet().has(monthOf(b.date))) return json(res, 409, { error: 'الشهر ده اتقفل. غيّر التاريخ أو اطلب من المسؤول يعيد فتحه.' });
    const id = 'r' + crypto.randomBytes(8).toString('hex'), now = new Date().toISOString();
    const body = { ...b }; delete body.id; delete body.createdAt; body.createdBy = ses.username; snapRates(body); upReportBody(body);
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
    else if (role === 'accounting') {
      if (row.status === 'canceled' && b.status === 'submitted' && onlyKeys('status')) {
        if (closedSet().has(monthOf(oldBody.date))) return json(res, 409, { error: 'الشهر ده اتقفل. اطلب من المسؤول يعيد فتحه الأول.' });
        allowed = true;
      }
      /* الحسابات تعتمد التقرير بنفسها — مفيش حاجة ترجع لمراجعة التشغيل */
      if (row.status === 'submitted' && b.status === 'confirmed' && onlyKeys('status')) {
        if (closedSet().has(monthOf(oldBody.date))) return json(res, 409, { error: 'الشهر ده اتقفل. اطلب من المسؤول يعيد فتحه الأول.' });
        allowed = true; extra.accApproved = { by: ses.username, at: new Date().toISOString() };
      }
    }
    else if (role === 'ops') {
      if (row.status === 'canceled' && b.status === 'submitted' && onlyKeys('status')) {
        if (closedSet().has(monthOf(oldBody.date))) return json(res, 409, { error: 'الشهر ده اتقفل. اطلب من المسؤول يعيد فتحه الأول.' });
        allowed = true;
      }
      if (row.status === 'submitted' && b.status === 'confirmed' && onlyKeys('status')) allowed = true;
      if (row.status === 'submitted' && b.status === 'rejected' && onlyKeys('status', 'rejectReason')) {
        if (!String(b.rejectReason || '').trim()) return json(res, 400, { error: 'اكتب للموظف اللي محتاج تعديله' }); allowed = true; extra.rejectReason = String(b.rejectReason || '').slice(0, 300); extra.resubmitted = undefined; }
      if (row.status === 'confirmed' && b.status === 'rejected' && onlyKeys('status', 'rejectReason')) {
        if (!String(b.rejectReason || '').trim()) return json(res, 400, { error: 'اكتب سبب الإعادة' }); allowed = true; extra.rejectReason = String(b.rejectReason || '').slice(0, 300); extra.resubmitted = undefined; extra.rerouted = true; extra.reroutedAt = new Date().toISOString(); }
      /* التشغيل يعدّل تقرير بانتظار الاعتماد أو معتمد من غير ما يغيّر حالته */
      const OPS_EDIT_KEYS = ['date', 'shift', 'shiftStart', 'shiftEnd', 'place', 'client', 'cargo', 'equipCount', 'supervisor', 'notes', 'employee', 'contractors', 'signature', 'totals'];
      if ((row.status === 'submitted' || row.status === 'confirmed') && !('status' in b) && keys.length && onlyKeys(...OPS_EDIT_KEYS)) {
        if (oldBody.closing) return json(res, 409, { error: 'التقرير ده داخل كشف مقاول مقفول. افتح القفل الأول وبعدها عدّله.' });
        allowed = true; newStatus = row.status;
        extra.opsEdit = { by: ses.username, at: new Date().toISOString() };
        extra.opsEditLog = [...(Array.isArray(oldBody.opsEditLog) ? oldBody.opsEditLog : []), { at: extra.opsEdit.at, by: ses.username, fields: keys }].slice(-20);
      }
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
    /* تقرير رجع من المراجعة: تعديل الموظف بيرجع للحسابات والتشغيل على طول من غير اعتماد تاني */
    if (newStatus === 'submitted' && row.status === 'rejected' && oldBody.rev && oldBody.rev.stage === 'employee') {
      const at = new Date().toISOString();
      newStatus = 'confirmed';
      extra.rev = { ...oldBody.rev, stage: 'done', resolved: 'employee_edit', resolvedBy: ses.username, resolvedAt: at, copy: ['ops', 'accounting'] };
      extra.revLog = [...(Array.isArray(oldBody.revLog) ? oldBody.revLog : []), { at, by: ses.username, role, action: 'employee_edit' }].slice(-50);
      extra.rejectReason = undefined; extra.resubmitted = undefined;
    }
    if (newStatus === 'submitted' && row.status === 'canceled') { extra.reactivated = { by: ses.username, at: new Date().toISOString() }; extra.rejectReason = undefined; }
    if (newStatus === 'canceled' && row.status !== 'canceled' && !oldBody.del) extra.del = { by: ses.username, at: new Date().toISOString(), reason: 'manual' };
    const body = { ...oldBody, ...b, ...extra }; if (b.contractors) snapRates(body); delete body.status; delete body.id; delete body.seq; delete body.archived; delete body.createdAt;
    /* الموظف ميعرفش يبعت تقرير ناقص (ما عدا مشرف الوردية) */
    if (role === 'employee' && newStatus === 'submitted' && row.status !== 'submitted') {
      const miss = repMissing(body);
      if (miss.length) return json(res, 400, { error: 'التقرير ناقص: ' + miss.slice(0, 3).join(' · '), missing: miss });
    }
    if (body.rejectReason === undefined || (newStatus !== 'rejected' && role !== 'admin')) { if (newStatus === 'submitted') delete body.rejectReason; }
    upReportBody(body);
    db.prepare('UPDATE reports SET status=?, body=?, updated_at=? WHERE id=?').run(newStatus, JSON.stringify(body), new Date().toISOString(), row.id);
    if (newStatus === 'confirmed' && row.status !== 'confirmed') { try { autoRegisterFromReport(body, ses.username); } catch (e) {} }
    if (newStatus === 'submitted' && row.status === 'canceled') audit(ses.username, 'report.reactivate', row.seq);
    if (extra.rev && extra.rev.resolved === 'employee_edit') audit(ses.username, 'review.employee_edit', row.seq + ': copy->ops,accounting');
    if (newStatus === 'canceled' && row.status !== 'canceled') audit(ses.username, 'report.cancel', row.seq);
    if (extra.opsEdit) audit(ses.username, 'report.ops_edit', row.seq + ':' + keys.join(','));
    if (extra.accApproved) audit(ses.username, 'report.acc_confirm', row.seq);
    audit(ses.username, 'report.update', row.seq + ':' + keys.join(',')); pushEvent('reports'); return json(res, 200, { ok: true });
  }

  if (p === '/api/dup-action' && m === 'POST') {
    const b = await readBody(req);
    const act = String(b.action || '');
    const ids = Array.isArray(b.ids) ? b.ids.slice(0, 10).map(String) : [];
    const rows = ids.map(id => db.prepare('SELECT * FROM reports WHERE id=?').get(id)).filter(Boolean);
    if (!rows.length) return json(res, 404, { error: 'مش موجود' });
    const now = new Date().toISOString();
    const upd = (row, st, body) => db.prepare('UPDATE reports SET status=?, body=?, updated_at=? WHERE id=?').run(st, JSON.stringify(body), now, row.id);
    if (act === 'self-delete') {
      if (role !== 'employee' && role !== 'admin') return json(res, 403, { error: 'مش مسموح' });
      const cs = closedSet();
      let n = 0;
      for (const row of rows) {
        const body = JSON.parse(row.body);
        if (role === 'employee' && String(body.createdBy || '') !== String(ses.username)) return json(res, 403, { error: 'ده مش تقريرك' });
        if (row.status === 'canceled') continue;
        if (body.closing) return json(res, 409, { error: 'التقرير ده داخل كشف مقاول مقفول. مش ممكن يتحذف من هنا.' });
        if (cs.has(monthOf(body.date))) return json(res, 409, { error: 'شهر التقرير اتقفل. مش ممكن يتحذف من هنا.' });
        body.del = { by: ses.username, at: now, reason: 'duplicate-self' };
        upd(row, 'canceled', body); audit(ses.username, 'report.self_delete_dup', row.seq); n++;
      }
      if (!n) return json(res, 409, { error: 'مفيش تقرير اتحذف' });
      pushEvent('reports'); return json(res, 200, { ok: true, count: n });
    }
    /* إعادة توجيه تقرير ملغي: للموظف (يرجع له بسبب) أو لإدارة التشغيل (يرجع طابور المراجعة) */
    if (act === 'redirect') {
      if (role !== 'accounting' && role !== 'ops' && role !== 'admin') return json(res, 403, { error: 'مش مسموح' });
      const to = String(b.to || '');
      if (to !== 'employee' && to !== 'ops') return json(res, 400, { error: 'وجهة غير معروفة' });
      const why = String(b.reason || '').trim();
      if (to === 'employee' && !why) return json(res, 400, { error: 'اكتب للموظف اللي محتاج تعديله' });
      let n = 0;
      for (const row of rows) {
        if (row.status !== 'canceled' && row.status !== 'rejected') continue;
        const body = JSON.parse(row.body);
        delete body.dismissed;
        if (to === 'employee') {
          body.rejectReason = why.slice(0, 300);
          body.resubmitted = undefined;
          upd(row, 'rejected', body);
          audit(ses.username, 'report.redirect_employee', row.seq);
        } else {
          body.rejectReason = undefined;
          body.rev = { ...(body.rev || {}), stage: 'ops', returnedBy: ses.username, returnedAt: now };
          upd(row, 'submitted', body);
          audit(ses.username, 'report.redirect_ops', row.seq);
        }
        n++;
      }
      if (!n) return json(res, 409, { error: 'مفيش تقرير اتحوّل' });
      pushEvent('reports'); return json(res, 200, { ok: true, count: n });
    }
    /* «حذف» من تاب الملغي: يتشال من القوايم نهائيًا مع تسجيل الحركة */
    if (act === 'dismiss') {
      if (role !== 'accounting' && role !== 'ops' && role !== 'admin') return json(res, 403, { error: 'مش مسموح' });
      let n = 0;
      for (const row of rows) {
        if (row.status !== 'canceled' && row.status !== 'rejected') continue;
        const body = JSON.parse(row.body);
        body.dismissed = { by: ses.username, at: now };
        upd(row, row.status, body);
        audit(ses.username, 'report.dismiss', row.seq);
        n++;
      }
      if (!n) return json(res, 409, { error: 'مفيش تقرير اتحذف' });
      pushEvent('reports'); return json(res, 200, { ok: true, count: n });
    }
    if (act === 'return' || act === 'delete') {
      if (role !== 'accounting' && role !== 'ops' && role !== 'admin') return json(res, 403, { error: 'مش مسموح' });
      let n = 0;
      for (const row of rows) {
        if (row.status === 'canceled' || row.status === 'draft') continue;
        const body = JSON.parse(row.body);
        if (act === 'return') {
          if (row.status === 'dup_returned') continue;
          body.dupRet = { by: ses.username, at: now, g: ids.slice().sort().join('|') };
          upd(row, 'dup_returned', body); audit(ses.username, 'report.dup_return', row.seq); n++;
        } else {
          body.del = { by: ses.username, at: now, reason: 'duplicate' };
          upd(row, 'canceled', body); audit(ses.username, 'report.delete', row.seq); n++;
        }
      }
      pushEvent('reports'); return json(res, 200, { ok: true, count: n });
    }
    if (act === 'keep') {
      if (role !== 'accounting' && role !== 'ops' && role !== 'admin') return json(res, 403, { error: 'مش مسموح' });
      const keepId = String(b.keepId || '');
      if (!ids.includes(keepId)) return json(res, 400, { error: 'اختار التقرير الصحيح' });
      let n = 0;
      for (const row of rows) {
        if (row.status === 'canceled' || row.status === 'draft') continue;
        const body = JSON.parse(row.body);
        delete body.dupRet;
        if (row.id === keepId) { body.dupKept = { by: ses.username, at: now }; upd(row, 'confirmed', body); audit(ses.username, 'report.dup_keep', row.seq); }
        else { body.del = { by: ses.username, at: now, reason: 'duplicate', auto: true }; upd(row, 'canceled', body); audit(ses.username, 'report.dup_auto_delete', row.seq + ':auto-after-keep'); }
        n++;
      }
      pushEvent('reports'); return json(res, 200, { ok: true, count: n });
    }
    /* الموظف يختار الصح من مجموعته: هو يفضل (ويروح للمراجعة لو كان مرتجع)، والباقي بيتلغي بسبب duplicate */
    if (act === 'emp-keep') {
      if (role !== 'employee') return json(res, 403, { error: 'مش مسموح' });
      const keepId = String(b.keepId || '');
      if (!ids.includes(keepId)) return json(res, 400, { error: 'اختار التقرير الصحيح' });
      const cs0 = closedSet();
      for (const row of rows) {
        const body = JSON.parse(row.body);
        if (String(body.createdBy || '') !== String(ses.username)) return json(res, 403, { error: 'ده مش تقريرك' });
        if (!['draft', 'submitted', 'dup_returned'].includes(row.status)) return json(res, 403, { error: 'التقرير ده مش في مرحلة تسمح بالاعتماد' });
        if (body.closing) return json(res, 409, { error: 'التقرير داخل كشف مقاول مقفول. مش ممكن يتعدل من هنا.' });
        if (cs0.has(monthOf(body.date))) return json(res, 409, { error: 'شهر التقرير اتقفل. مش ممكن يتعدل من هنا.' });
      }
      for (const row of rows) {
        const body = JSON.parse(row.body);
        if (row.id === keepId) {
          delete body.dupRet;
          body.dupKept = { by: ses.username, at: now };
          upd(row, row.status === 'dup_returned' ? 'submitted' : row.status, body);
          audit(ses.username, 'report.dup_keep', row.seq);
        } else {
          body.del = { by: ses.username, at: now, reason: 'duplicate', auto: true };
          upd(row, 'canceled', body);
          audit(ses.username, 'report.dup_auto_delete', row.seq + ':auto-after-emp-keep');
        }
      }
      pushEvent('reports'); return json(res, 200, { ok: true });
    }
    if (act === 'resolve') {
      if (role !== 'employee') return json(res, 403, { error: 'مش مسموح' });
      const keepId = String(b.keepId || '');
      if (!ids.includes(keepId)) return json(res, 400, { error: 'اختار التقرير الصحيح' });
      for (const row of rows) {
        const body = JSON.parse(row.body);
        if (body.createdBy !== ses.username || row.status !== 'dup_returned') return json(res, 403, { error: 'مش مسموح' });
      }
      for (const row of rows) {
        const body = JSON.parse(row.body);
        delete body.dupRet;
        if (row.id === keepId) { body.resubmitted = true; body.resubmittedAt = now; upd(row, 'submitted', body); audit(ses.username, 'report.dup_keep', row.seq); }
        else { body.del = { by: ses.username, at: now, reason: 'duplicate', auto: true }; upd(row, 'canceled', body); audit(ses.username, 'report.dup_auto_delete', row.seq + ':auto-after-keep'); }
      }
      pushEvent('reports'); return json(res, 200, { ok: true });
    }
    return json(res, 400, { error: 'إجراء غير معروف' });
  }
  if (p === '/api/close-shift' && m === 'POST') {
    if (role !== 'employee') return json(res, 403, { error: 'للموظف بس' });
    const b = await readBody(req);
    const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
    /* مفيش تقرير يتسلم ببيانات ناقصة (ما عدا مشرف الوردية) */
    const bad = [];
    for (const id of ids) {
      const row = db.prepare('SELECT * FROM reports WHERE id=?').get(id);
      if (!row || row.status !== 'draft') continue;
      const body0 = JSON.parse(row.body);
      if (body0.createdBy !== ses.username) continue;
      const miss = repMissing(body0);
      if (miss.length) bad.push({ seq: row.seq, miss });
    }
    if (bad.length) return json(res, 400, { error: `فيه ${bad.length} تقرير فيهم بيانات ناقصة. كمّلهم الأول — تقرير ${bad[0].seq}: ${bad[0].miss.slice(0, 3).join(' · ')}`, missing: bad });
    /* تكرار مع تقرير موظف تاني (أو تقرير تاني لنفس الموظف): التقفيل يقف لحد ما واحد يحذف تقريره */
    const dupsCS = dupBlock(ids);
    if (dupsCS.length) return json(res, 409, { error: dupMsg(dupsCS, 'تقفّل الوردية'), duplicates: dupsCS });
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
    if (open) return json(res, 409, { error: `فيه ${open} تقرير لسه مستني اعتماد أو راجع من التشغيل. خلّصهم الأول وبعدها قفّل الشهر.`, open });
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
    /* نفس فحص التكرار: اليوم ميتقفلش وفيه تقريرين لنفس المعدة في نفس الوردية */
    const dayIds = db.prepare("SELECT id, body FROM reports WHERE status='confirmed'").all()
      .filter(x => { const b0 = JSON.parse(x.body); return !b0.dayClosed && !b0.dismissed && b0.date === day; })
      .map(x => x.id);
    const dupsCD = dupBlock(dayIds);
    if (dupsCD.length) return json(res, 409, { error: dupMsg(dupsCD, 'تقفّل اليوم'), duplicates: dupsCD });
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
      const body = JSON.parse(row.body); delete body.rejectReason; upReportBody(body);
      db.prepare("UPDATE reports SET status='confirmed', body=?, updated_at=? WHERE id=?").run(JSON.stringify(body), now, row.id); n++;
      try { autoRegisterFromReport(body, ses.username); } catch (e) {}
    }
    audit(ses.username, 'approve.all', n); pushEvent('reports'); return json(res, 200, { ok: true, approved: n });
  }
  if (p === '/api/weekly' && m === 'GET') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    return json(res, 200, { today: todayCairo(), closed: closedWeeksList(), reopened: reopenedWeeksList() });
  }
  if (p === '/api/close-week' && m === 'POST') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    const st = String(b.start || ''), en = String(b.end || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(st) || !/^\d{4}-\d{2}-\d{2}$/.test(en) || st > en) return json(res, 400, { error: 'فترة غلط' });
    if ((Date.parse(en) - Date.parse(st)) / 864e5 > 6) return json(res, 400, { error: 'الأسبوع ٧ أيام بحد أقصى' });
    db.prepare('DELETE FROM reopened_weeks WHERE wk=?').run(st);
    db.prepare('INSERT OR REPLACE INTO closed_weeks VALUES(?,?,?,?,?)').run(st, st, en, ses.username, new Date().toISOString());
    audit(ses.username, 'week.close', st + '..' + en); pushEvent('reports'); return json(res, 200, { ok: true });
  }
  if (p === '/api/reopen-week' && m === 'POST') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    const wk = String(b.wk || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(wk)) return json(res, 400, { error: 'أسبوع غلط' });
    db.prepare('DELETE FROM closed_weeks WHERE wk=?').run(wk);
    db.prepare('INSERT OR REPLACE INTO reopened_weeks VALUES(?,?,?)').run(wk, ses.username, new Date().toISOString());
    audit(ses.username, 'week.reopen', wk); pushEvent('reports'); return json(res, 200, { ok: true });
  }
  if (p === '/api/closings' && m === 'GET') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    return json(res, 200, db.prepare('SELECT * FROM closings ORDER BY id DESC').all());
  }
  if (p === '/api/dblink' && m === 'GET') {
    if (role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
    const cfg = loadLinkCfg(DATA_DIR);
    const safe = cfg ? { type: cfg.type, host: cfg.host, port: cfg.port, database: cfg.database, username: cfg.username, hasPassword: !!cfg.password } : null;
    return json(res, 200, { cfg: safe, report: loadLinkReport(DATA_DIR) });
  }
  if (p === '/api/dblink' && m === 'POST') {
    if (role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
    const b = await readBody(req);
    const cfg = { type: b.type === 'oracle' ? 'oracle' : 'postgres', host: String(b.host || '').trim(), port: String(b.port || '').trim(), database: String(b.database || '').trim(), username: String(b.username || '').trim(), password: String(b.password || '') };
    if (!cfg.host || !cfg.database || !cfg.username) return json(res, 400, { error: 'أكمل بيانات الاتصال (العنوان والقاعدة والمستخدم)' });
    if (!cfg.password) { const old = loadLinkCfg(DATA_DIR); cfg.password = old && old.password ? old.password : ''; }
    saveLinkCfg(DATA_DIR, cfg);
    audit(ses.username, 'dblink.save', cfg.type + ':' + cfg.host + '/' + cfg.database); pushEvent('reports');
    return json(res, 200, { ok: true });
  }
  if (p === '/api/dblink/test' && m === 'POST') {
    if (role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
    const cfg = loadLinkCfg(DATA_DIR);
    if (!cfg) return json(res, 400, { error: 'احفظ بيانات الاتصال الأول' });
    try { const r = await testLink(cfg); audit(ses.username, 'dblink.test', 'ok:' + cfg.host); return json(res, 200, r); }
    catch (e) { return json(res, 200, { ok: false, error: String(e && e.message || e).slice(0, 300) }); }
  }
  if (p === '/api/dblink/migrate' && m === 'POST') {
    if (role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
    const cfg = loadLinkCfg(DATA_DIR);
    if (!cfg) return json(res, 400, { error: 'احفظ بيانات الاتصال الأول' });
    try {
      const rep = await migrateAndVerify(path.join(DATA_DIR, 'equipment.db'), cfg);
      saveLinkReport(DATA_DIR, rep);
      audit(ses.username, 'dblink.migrate', (rep.ok ? 'ok' : 'MISMATCH') + ':' + rep.tables.filter(t => !t.skipped).length);
      return json(res, 200, rep);
    } catch (e) { return json(res, 200, { ok: false, fatal: String(e && e.message || e).slice(0, 300) }); }
  }
  /* ---------- دورة المراجعة: الحسابات تلغي وتوجّه للتشغيل، التشغيل يعدّل أو يرجّع للموظف ---------- */
  if (p === '/api/review' && m === 'POST') {
    const b = await readBody(req);
    const act = String(b.action || '');
    const row = db.prepare('SELECT * FROM reports WHERE id=?').get(String(b.id || ''));
    if (!row) return json(res, 404, { error: 'مش موجود' });
    const body = JSON.parse(row.body);
    const now = new Date().toISOString();
    const reason = String(b.reason || '').trim().slice(0, 400);
    const rev = (body.rev && typeof body.rev === 'object') ? body.rev : null;
    const revLog = Array.isArray(body.revLog) ? body.revLog : [];
    const isAdmin = role === 'admin';
    const addLog = (e) => { revLog.push(e); body.revLog = revLog.slice(-50); };

    if (act === 'cancel') {
      if (!(role === 'accounting' || isAdmin)) return json(res, 403, { error: 'مش مسموح' });
      if (row.status === 'canceled') return json(res, 409, { error: 'التقرير ملغي بالفعل' });
      if (row.status === 'draft') return json(res, 409, { error: 'التقرير ده لسه مسودة عند الموظف' });
      if (!reason) return json(res, 400, { error: 'لازم تكتب سبب الإلغاء' });
      if (body.closing) return json(res, 409, { error: 'التقرير ده داخل كشف مقاول مقفول' + (body.closing.no ? ' (' + body.closing.no + ')' : '') + '. افتح القفل من «المنتهية» الأول وبعدها الغيه.' });
      if (closedSet().has(monthOf(body.date))) return json(res, 409, { error: 'شهر التقرير ده اتقفل. اطلب من المسؤول يعيد فتحه الأول.' });
      body.del = { by: ses.username, at: now, reason: 'review', note: reason };
      body.rev = { stage: 'ops', reason, by: ses.username, at: now };
      delete body.rejectReason;
      addLog({ at: now, by: ses.username, role, action: 'cancel', reason, from: row.status });
      db.prepare('UPDATE reports SET status=?, body=?, updated_at=? WHERE id=?').run('canceled', JSON.stringify(body), now, row.id);
      audit(ses.username, 'review.cancel', (row.seq + ': ' + reason).slice(0, 300));
      pushEvent('reports');
      return json(res, 200, { ok: true, stage: 'ops' });
    }

    if (act === 'ops-edit') {
      if (!(role === 'ops' || isAdmin)) return json(res, 403, { error: 'مش مسموح' });
      if (!rev || rev.stage !== 'ops') return json(res, 409, { error: 'التقرير ده مش مستني مراجعة التشغيل' });
      if (body.closing) return json(res, 409, { error: 'التقرير ده داخل كشف مقاول مقفول' + (body.closing.no ? ' (' + body.closing.no + ')' : '') + '. افتح القفل الأول وبعدها عدّله.' });
      const patch = (b.patch && typeof b.patch === 'object') ? b.patch : {};
      const keys = ['date', 'shift', 'shiftStart', 'shiftEnd', 'place', 'client', 'cargo', 'equipCount', 'supervisor', 'notes', 'employee', 'contractors', 'signature', 'totals'];
      const applied = keys.filter(k => k in patch);
      if (!applied.length) return json(res, 400, { error: 'مفيش تعديلات' });
      for (const k of applied) body[k] = patch[k];
      if ('contractors' in patch) snapRates(body);
      delete body.rejectReason; delete body.del;
      upReportBody(body);
      body.rev = { ...rev, stage: 'done', resolved: 'ops_edit', resolvedBy: ses.username, resolvedAt: now, copy: ['ops', 'accounting'] };
      addLog({ at: now, by: ses.username, role, action: 'ops_edit', fields: applied, reason });
      db.prepare('UPDATE reports SET status=?, body=?, updated_at=? WHERE id=?').run('confirmed', JSON.stringify(body), now, row.id);
      audit(ses.username, 'review.ops_edit', (row.seq + ': ' + applied.join(',')).slice(0, 300));
      pushEvent('reports');
      return json(res, 200, { ok: true, stage: 'done' });
    }

    if (act === 'ops-return') {
      if (!(role === 'ops' || isAdmin)) return json(res, 403, { error: 'مش مسموح' });
      if (!rev || rev.stage !== 'ops') return json(res, 409, { error: 'التقرير ده مش مستني مراجعة التشغيل' });
      if (!reason) return json(res, 400, { error: 'لازم تكتب السبب اللي محتاجه من الموظف' });
      body.rejectReason = reason;
      delete body.del;
      body.rev = { ...rev, stage: 'employee', returnedBy: ses.username, returnedAt: now };
      addLog({ at: now, by: ses.username, role, action: 'to_employee', reason });
      db.prepare('UPDATE reports SET status=?, body=?, updated_at=? WHERE id=?').run('rejected', JSON.stringify(body), now, row.id);
      audit(ses.username, 'review.ops_return', (row.seq + ': ' + reason).slice(0, 300));
      pushEvent('reports');
      return json(res, 200, { ok: true, stage: 'employee' });
    }

    return json(res, 400, { error: 'إجراء غير معروف' });
  }
  if (p === '/api/close-contractor' && m === 'POST') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    const nm = String(b.contractor || '').trim();
    const target = normName(nm);
    if (!target) return json(res, 400, { error: 'اسم المقاول ناقص' });
    const closed = closedSet();
    const rows = db.prepare('SELECT * FROM reports').all()
      .map(x => ({ row: x, body: JSON.parse(x.body) }))
      .filter(x => x.row.status !== 'canceled' && x.row.status !== 'draft'
        && !closed.has(monthOf(x.body.date)) && !x.body.closing
        && (x.body.contractors || []).some(c => normName((c && c.name) || '') === target));
    if (!rows.length) return json(res, 404, { error: 'مفيش تقارير مفتوحة للمقاول ده' });
    const open = rows.filter(x => x.row.status !== 'confirmed').length;
    if (open) return json(res, 409, { error: `فيه ${open} تقرير للمقاول ده لسه غير معتمد. اعتمدهم الأول وبعدها قفّل كشفه.`, open });
    const dates = rows.map(x => String(x.body.date || '')).sort();
    const now = new Date().toISOString();
    const kind = b.kind === 'monthly' ? 'monthly' : 'weekly';
    const info = db.prepare('INSERT INTO closings(contractor, from_date, to_date, count, closed_by, closed_at, kind) VALUES(?,?,?,?,?,?,?)')
      .run(nm, dates[0], dates[dates.length - 1], rows.length, ses.username, now, kind);
    const cid = Number(info.lastInsertRowid);
    const no = 'CL-' + String(cid).padStart(4, '0');
    for (const x of rows) {
      x.body.closing = { id: cid, no, by: ses.username, at: now, kind };
      db.prepare('UPDATE reports SET body=?, updated_at=? WHERE id=?').run(JSON.stringify(x.body), now, x.row.id);
    }
    audit(ses.username, 'contractor.close', no + ':' + kind + ':' + rows.length); pushEvent('reports');
    return json(res, 200, { ok: true, id: cid, no, kind, count: rows.length });
  }
  if (p === '/api/nd-close' && m === 'POST') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    const nm = String(b.contractor || '').trim(), mo = String(b.month || '');
    const target = normName(nm);
    if (!target || !/^\d{4}-\d{2}$/.test(mo)) return json(res, 400, { error: 'بيانات ناقصة' });
    if (closedSet().has(mo)) return json(res, 409, { error: 'الشهر ده اتقفل واتأرشف. افتح الشهر الأول وبعدها قفّل كشف بدون سائق.' });
    const isND = (row) => !!row.noDriver || /بدون\s*سائق/.test(String(row.note || ''));
    const now = new Date().toISOString();
    const hits = [];
    for (const x of db.prepare('SELECT * FROM reports').all()) {
      const body = JSON.parse(x.body);
      if (x.status !== 'confirmed' || monthOf(body.date) !== mo) continue;
      let n = 0;
      for (const c of (body.contractors || [])) {
        if (normName((c && c.name) || '') !== target) continue;
        for (const row of (c.rows || [])) { if (isND(row) && !row.ndClosed) n++; }
      }
      if (n) hits.push({ row: x, body });
    }
    if (!hits.length) return json(res, 404, { error: 'مفيش بنود بدون سائق مفتوحة للمقاول ده في الشهر ده' });
    const dates = hits.map(h => String(h.body.date || '')).sort();
    const info = db.prepare('INSERT INTO closings(contractor, from_date, to_date, count, closed_by, closed_at, kind) VALUES(?,?,?,?,?,?,?)')
      .run(nm, dates[0], dates[dates.length - 1], hits.length, ses.username, now, 'nd');
    const cid = Number(info.lastInsertRowid);
    const no = 'CL-' + String(cid).padStart(4, '0');
    for (const h of hits) {
      for (const c of (h.body.contractors || [])) {
        if (normName((c && c.name) || '') !== target) continue;
        for (const row of (c.rows || [])) { if (isND(row) && !row.ndClosed) row.ndClosed = { id: cid, no, by: ses.username, at: now }; }
      }
      db.prepare('UPDATE reports SET body=?, updated_at=? WHERE id=?').run(JSON.stringify(h.body), now, h.row.id);
    }
    audit(ses.username, 'contractor.ndclose', no + ':' + nm + ':' + mo + ':' + hits.length); pushEvent('reports');
    return json(res, 200, { ok: true, id: cid, no, kind: 'nd', count: hits.length });
  }
  if (p === '/api/reopen-closing' && m === 'POST') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    const cid = +b.id || 0;
    const clRow = db.prepare('SELECT * FROM closings WHERE id=?').get(cid);
    if (!clRow) return json(res, 404, { error: 'القفل ده مش موجود' });
    if (clRow.kind === 'nd') {
      const closedM = closedSet();
      let n = 0;
      for (const x of db.prepare('SELECT * FROM reports').all()) {
        const body = JSON.parse(x.body);
        let touched = false;
        for (const c of (body.contractors || [])) for (const row of (c.rows || [])) {
          if (row.ndClosed && +row.ndClosed.id === cid) {
            if (closedM.has(monthOf(body.date))) return json(res, 409, { error: 'شهر التقارير اتقفل واتأرشف. افتح الشهر الأول وبعدها افتح القفل ده.' });
            delete row.ndClosed; touched = true;
          }
        }
        if (touched) { db.prepare('UPDATE reports SET body=?, updated_at=? WHERE id=?').run(JSON.stringify(body), new Date().toISOString(), x.id); n++; }
      }
      db.prepare('DELETE FROM closings WHERE id=?').run(cid);
      audit(ses.username, 'contractor.ndreopen', cid + ':' + n); pushEvent('reports'); return json(res, 200, { ok: true, count: n });
    }
    const closed = closedSet();
    let n = 0;
    for (const x of db.prepare('SELECT * FROM reports').all()) {
      const body = JSON.parse(x.body);
      if (!body.closing || +body.closing.id !== cid) continue;
      if (closed.has(monthOf(body.date))) return json(res, 409, { error: 'شهر التقارير اتقفل واتأرشف. افتح الشهر الأول وبعدها افتح القفل ده.' });
      delete body.closing;
      db.prepare('UPDATE reports SET body=?, updated_at=? WHERE id=?').run(JSON.stringify(body), new Date().toISOString(), x.id); n++;
    }
    db.prepare('DELETE FROM closings WHERE id=?').run(cid);
    audit(ses.username, 'contractor.reopen', cid + ':' + n); pushEvent('reports'); return json(res, 200, { ok: true, count: n });
  }
  if (p === '/api/pay-closing' && m === 'POST') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    const cid = +b.id || 0;
    if (!db.prepare('SELECT 1 FROM closings WHERE id=?').get(cid)) return json(res, 404, { error: 'القفل ده مش موجود' });
    if (b.paid) db.prepare('UPDATE closings SET paid_by=?, paid_at=? WHERE id=?').run(ses.username, new Date().toISOString(), cid);
    else db.prepare('UPDATE closings SET paid_by=NULL, paid_at=NULL WHERE id=?').run(cid);
    audit(ses.username, 'contractor.pay', cid + ':' + (!!b.paid)); pushEvent('reports'); return json(res, 200, { ok: true });
  }
  if (p === '/api/closed-months' && m === 'GET') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    return json(res, 200, db.prepare('SELECT month, closed_by, closed_at FROM closed_months ORDER BY month DESC').all());
  }
  if (p === '/api/close-month' && m === 'POST') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
    const b = await readBody(req);
    if (!/^\d{4}-\d{2}$/.test(String(b.month))) return json(res, 400, { error: 'شهر غلط' });
    /* زي التقفيل اليومي: مفيش إقفال شهر وفيه تقارير لسه محتاجة قرار */
    const openRows = db.prepare('SELECT * FROM reports').all().filter(x => {
      const b0 = JSON.parse(x.body);
      return monthOf(b0.date) === b.month && !b0.dismissed && ['draft', 'submitted', 'rejected', 'dup_returned'].includes(x.status);
    });
    if (openRows.length) return json(res, 409, { error: `فيه ${openRows.length} تقرير في ${b.month} لسه مش معتمد (أو مسودة). خلّصهم الأول وبعدها اقفل الشهر.`, open: openRows.map(x => x.seq).slice(0, 20) });
    // شبكة أمان: نسخة مشفرة AES-256-GCM من تقارير الشهر قبل الإخفاء (للمسؤول بس)
    const keyFile = path.join(DATA_DIR, 'archive.key');
    if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    const key = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
    const rows0 = db.prepare('SELECT * FROM reports').all().filter(x => monthOf(JSON.parse(x.body).date) === b.month).map(x => reportOut(x, 'admin', new Set(), closedWeeksList(), reopenedWeeksList()));
    const iv = crypto.randomBytes(12), ci = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([ci.update(JSON.stringify({ month: b.month, reports: rows0 }), 'utf8'), ci.final()]);
    fs.mkdirSync(path.join(DATA_DIR, 'archive'), { recursive: true });
    fs.writeFileSync(path.join(DATA_DIR, 'archive', b.month + '.enc'), Buffer.concat([iv, ci.getAuthTag(), enc]));
    db.prepare('INSERT OR IGNORE INTO closed_months VALUES(?,?,?)').run(b.month, ses.username, new Date().toISOString());
    audit(ses.username, 'month.close', b.month); pushEvent('reports'); return json(res, 200, { ok: true });
  }
  if (p === '/api/reopen-month' && m === 'POST') {
    if (!canSeeMoney(role)) return json(res, 403, { error: 'مش مسموح' });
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
    const o = {}; for (const r of db.prepare('SELECT * FROM prices').all()) o[r.type] = JSON.parse(r.body); return sendCached(req, res, JSON.stringify(o));
  }
  if ((mm = p.match(/^\/api\/prices\/(.+)$/))) {
    if (!canEditPrices(role)) return json(res, 403, { error: 'مش مسموح' });
    const t = upLat(decodeURIComponent(mm[1]));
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
      if (ses.role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
      const b = await readBody(req);
      if (b.confirm !== 'مسح') return json(res, 400, { error: 'اكتب كلمة التأكيد' });
      db.exec("DELETE FROM reports; DELETE FROM prices; DELETE FROM equipment; DELETE FROM contractors; DELETE FROM errors; DELETE FROM meta WHERE k='counter';");
      audit(ses.username, 'reset', 'all demo data'); pushEvent('reports'); pushEvent('prices'); return json(res, 200, { ok: true });
    }
    if (p === '/api/clear-reports' && m === 'POST') {
      if (ses.role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
      const b = await readBody(req);
      if (b.confirm !== 'مسح') return json(res, 400, { error: 'اكتب كلمة التأكيد' });
      const n = db.prepare('SELECT COUNT(*) c FROM reports').get().c;
      db.exec("DELETE FROM reports; DELETE FROM closed_months; DELETE FROM closed_weeks; DELETE FROM reopened_weeks; DELETE FROM meta WHERE k='counter';");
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
    if (p === '/api/backups' && m === 'GET') {
      if (ses.role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
      try { return json(res, 200, fs.readdirSync(BK_DIR).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort().reverse()); } catch (e) { return json(res, 200, []); }
    }
    if (p === '/api/backup-file' && m === 'GET') {
      if (ses.role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
      const day = new URL(req.url, 'http://x').searchParams.get('day') || '';
      const f = path.join(BK_DIR, String(day).replace(/[^\d-]/g, '') + '.json');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !fs.existsSync(f)) return json(res, 404, { error: 'مش موجود' });
      audit(ses.username, 'backup.daily', day);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="backup-${day}.json"` });
      return fs.createReadStream(f).pipe(res);
    }
    if (p === '/api/backup' && m === 'GET') {
      if (ses.role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
      const reports = db.prepare('SELECT * FROM reports ORDER BY seq').all().map(x => reportOut(x));
      const prices = {}; for (const r of db.prepare('SELECT * FROM prices').all()) prices[r.type] = JSON.parse(r.body);
      audit(ses.username, 'backup', ''); return json(res, 200, { exportedAt: new Date().toISOString(), counter: parseInt(db.prepare("SELECT v FROM meta WHERE k='counter'").get()?.v || '0', 10), reports, prices, equipment: db.prepare('SELECT * FROM equipment').all(), contractors: db.prepare('SELECT name FROM contractors').all().map(x => x.name) });
    }
    if (p === '/api/restore' && m === 'POST') {
      if (ses.role !== 'admin') return json(res, 403, { error: 'للمسؤول بس' });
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

const APP_ICONS = { '/icon-192.png': Buffer.from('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', 'base64'), '/icon-512.png': Buffer.from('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', 'base64'), '/apple-touch-icon.png': Buffer.from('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', 'base64') };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };
const server = http.createServer(async (req, res) => {
  res.on('finish', () => { if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') scheduleSave(); });
  try {
    const url = new URL(req.url, 'http://x');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname === '/manifest.json') { const APP_NAMES = { admin: 'المسؤول', employee: 'الموظف', ops: 'التشغيل', accounting: 'الحسابات' }; const mses = sessionOf(req); const appName = (mses && APP_NAMES[mses.role]) || 'تقارير المعدات'; return void (res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' }), res.end(JSON.stringify({ name: appName, short_name: appName, description: 'سيسكو ترانس: تقارير المعدات', start_url: '/', scope: '/', display: 'standalone', lang: 'ar', dir: 'rtl', background_color: '#ffffff', theme_color: '#0d2b45', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }] }))); }
    if (url.pathname === '/sw.js') return void (res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }), res.end("self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',()=>{});"));
    if (APP_ICONS[url.pathname]) return void (res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }), res.end(APP_ICONS[url.pathname]));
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
/* تقفيل الورديات الأوتوماتيك: فحص عند التشغيل وكل ٥ دقايق، والفحص الحقيقي محمي بـmeta autoclose_last عشان ميتكررش في نفس اليوم */
setTimeout(() => { try { autoCloseShifts(); } catch (e) { console.error('autoclose', e.message); } }, 5000).unref?.();
setInterval(() => { try { autoCloseShifts(); } catch (e) { console.error('autoclose', e.message); } }, 5 * 60 * 1000).unref();
