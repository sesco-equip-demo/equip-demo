import { firebaseConfig, IS_CONFIGURED } from './firebase-config.js';

/* ================= helpers ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const view = $('#view');
const toastEl = $('#toast');
const modalEl = $('#modal');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = (v) => { const n = parseFloat(String(v).replace(/[^\d.\-]/g, '')); return isFinite(n) ? n : 0; };
const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
const todayISO = () => { const d = new Date(); const p = (x) => String(x).padStart(2,'0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`; };
/* تاريخ التقرير = تاريخ بداية الوردية: قبل ٧ الصبح لسه في وردية الليل اللي بدأت امبارح */
const shiftDayISO = () => { const d = new Date(); if (d.getHours() < 8) d.setDate(d.getDate() - 1); const p = (x) => String(x).padStart(2,'0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`; };
const SEQ_BLOCK = 99999999;
const seqPrefix = (k) => { let s = ''; while (k > 0) { k--; s = String.fromCharCode(65 + (k % 26)) + s; k = Math.floor(k / 26); } return s; };
const fmtSeq = (n) => { const v = Number(n); if (!Number.isInteger(v) || v < 1) return String(n); return seqPrefix(Math.floor((v - 1) / SEQ_BLOCK)) + String((v - 1) % SEQ_BLOCK + 1).padStart(8, '0'); };
const fmtDate = (iso) => { if (!iso) return ''; const [y,m,d] = iso.split('-'); return `${d}/${m}/${y}`; };
const xlDate = (d) => { const s = String(d || '').trim(); return s ? fmtDate(s) : '—'; };

function toast(msg, ms = 3200) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { toastEl.hidden = true; }, ms);
}
function modal(html, cls) {
  modalEl.innerHTML = `<div class="box ${cls || ''}">${html}</div>`;
  modalEl.hidden = false;
  modalEl.onclick = (e) => { if (e.target === modalEl) closeModal(); };
}
function closeModal() { modalEl.hidden = true; modalEl.innerHTML = ''; }
/* رسالة منع واضحة (تكرار لسه متحلش وغيره) — مش توست قصير */
function blockedModal(title, msg, dups) {
  let m = String(msg || '');
  if (m.startsWith(title + ':')) m = m.slice(title.length + 1).trim();
  /* لو السيرفر رجّع تفاصيل التكرار: اعرض كل تقرير واسم صاحبه في سطور واضحة */
  const groups = (Array.isArray(dups) ? dups : []).filter(g => g && Array.isArray(g.reports) && g.reports.length);
  if (groups.length) {
    const shLabel = (s) => (s === 'night' ? 'ليلي' : 'نهاري');
    const rowsHtml = groups.slice(0, 4).map(g => `
      <div class="dupgrp">
        <div class="duphdr"><b>${esc(String(g.eq || 'معدة').trim())}</b>${g.code ? ` <span class="dupcode">كود ${esc(g.code)}</span>` : ''}
          <div class="dupsub">${esc(g.contractor || 'بدون اسم')} · ${esc(fmtDate(g.date))} · وردية ${shLabel(g.shift)}</div></div>
        ${g.reports.map(r => `<div class="duprow"><span class="dupseq">#${esc(fmtSeq(r.seq))}</span><span class="dupname">${esc(r.owner || 'بدون اسم')}</span></div>`).join('')}
      </div>`).join('');
    const more = groups.length > 4 ? `<p class="hint" style="margin:8px 0 0">وكمان ${groups.length - 4} حالة تكرار تانية.</p>` : '';
    modal(`<h3>${esc(title)}</h3>
      <p class="hint" style="margin:0 0 10px">فيه تكرار لسه متحلش — دي التقارير المتكررة واسم صاحب كل تقرير:</p>
      ${rowsHtml}${more}
      <p class="hint" style="margin:12px 0 0;line-height:1.9">لازم واحد من أصحاب التقارير يحذف تقريره المكرر الأول — أول ما يتحذف، التقفيل يفتح للكل.</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button></div>`);
    return;
  }
  modal(`<h3>${esc(title)}</h3><p class="hint" style="white-space:pre-wrap;line-height:2;font-size:13px">${esc(m)}</p>
    <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button></div>`);
}
window.__closeModal = closeModal;

/* ================= error log (for the admin health page) ================= */
const ERR_KEY = 'eq_errors';
function logErr(kind, msg) {
  try { if (api.mode === 'server' && S.srv) api.call('POST', '/api/error', { kind, msg: String(msg || '') }).catch(() => {}); } catch (e) { /* ignore */ }
  try {
    const all = JSON.parse(localStorage.getItem(ERR_KEY) || '[]');
    all.push({ t: new Date().toISOString(), kind, msg: String(msg || '').slice(0, 240) });
    localStorage.setItem(ERR_KEY, JSON.stringify(all.slice(-50)));
  } catch (e) { /* ignore */ }
}
function readErrs() { try { return JSON.parse(localStorage.getItem(ERR_KEY) || '[]'); } catch (e) { return []; } }
function clearErrs() { localStorage.removeItem(ERR_KEY); }
window.addEventListener('error', (e) => logErr('خطأ', (e.message || '') + (e.filename ? ' · ' + e.filename.split('/').pop() + ':' + (e.lineno || '') : '')));
window.addEventListener('unhandledrejection', (e) => logErr('وعد مرفوض', (e.reason && (e.reason.message || e.reason)) || ''));

/* ================= state ================= */
const ROLE_ICONS = {
  admin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v6c0 4.2-2.9 7.6-7 9-4.1-1.4-7-4.8-7-9V6l7-3Z"/><path d="M9.5 12.2l1.8 1.8 3.4-3.6"/></svg>',
  employee: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"/><path d="M4.5 20c.8-3.6 3.8-5.6 7.5-5.6s6.7 2 7.5 5.6"/></svg>',
  ops: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 10h6M9 14h6M9 18h3"/></svg>',
  accounting: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h3M8 16h3M15 12v4"/></svg>',
  contractor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17h2l2-5h7l2 5h2"/><circle cx="7" cy="18.5" r="1.6"/><circle cx="16" cy="18.5" r="1.6"/><path d="M13 12V7h4l3 5"/></svg>'
};

const ROLES = {
  admin:      { label: 'مسؤول النظام', desc: 'يدير النظام كله ويراقب كل التقارير' },
  employee:   { label: 'موظف',        desc: 'يكتب تقرير معداته ويراجعه' },
  ops:        { label: 'إدارة تشغيل', desc: 'تراجع التقارير وتعتمدها' },
  accounting: { label: 'حسابات',      desc: 'تضيف الأسعار وتحسب المستحق' },
  contractor: { label: 'مقاول',       desc: 'يشوف تقارير مقاوله ويطبعها' }
};

const S = {
  role: localStorage.getItem('eq_role') || '',
  me: JSON.parse(localStorage.getItem('eq_me') || '{}'),
  tab: 'new',
  reports: [],
  prices: {},
  mode: 'local',
  online: false,
  draft: null,
  filterMine: false,
  srv: null
};

const DEFAULT_PRICES = {}; // مفيش أسعار مبدئية: الحسابات بتضيف المعدات وأسعارها بنفسها

/* ================= backend: Firestore or local demo ================= */
const api = {
  mode: 'local',
  uid: 'local',
  _subs: [],
  async init() {
    if (location.protocol.startsWith('http') && await this._tryServer()) return;
    if (!IS_CONFIGURED) { this.mode = 'local'; this._initLocal(); return; }
    try {
      const { initializeApp } = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js');
      const { getAuth, signInAnonymously, onAuthStateChanged } = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js');
      const fs = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js');
      const app = initializeApp(firebaseConfig);
      const auth = getAuth(app);
      const db = fs.initializeFirestore(app, {
        localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() })
      });
      await signInAnonymously(auth).catch((e) => { console.warn('anon auth', e); });
      await new Promise((res) => {
        const stop = onAuthStateChanged(auth, (u) => { if (u) { api.uid = u.uid; stop(); res(); } });
        setTimeout(res, 4000);
      });
      this.mode = 'firestore';
      this.fs = fs; this.db = db;
      fs.onSnapshot(
        fs.query(fs.collection(db, 'reports'), fs.orderBy('seq', 'desc'), fs.limit(300)),
        (snap) => {
          const prev = S.reports.length;
          S.reports = snap.docs.map(d => ({ id: d.id, ...d.data() }));
          api.online = true; paintConn();
          if (prev && S.reports.length > prev) {
            const newest = S.reports.find(r => !S._seen?.has(r.id));
            if (newest && S._seen?.size) toast(`تقرير جديد وصل: #${fmtSeq(newest.seq)} · ${newest.contractor || ''}`);
          }
          S._seen = new Set(S.reports.map(r => r.id));
          renderIfList();
        },
        (err) => { console.warn('reports snapshot', err); api.online = false; paintConn(); }
      );
      fs.onSnapshot(fs.collection(db, 'prices'), (snap) => {
        const p = {};
        snap.docs.forEach(d => { p[d.id] = d.data(); });
        if (!Object.keys(p).length) { Object.entries(DEFAULT_PRICES).forEach(([k, v]) => this.setPrice(k, v)); }
        S.prices = p; renderIfPrices();
      });
    } catch (e) {
      console.warn('firebase init failed, falling back to local', e);
      this.mode = 'local'; this._initLocal();
    }
  },
  async _tryServer() {
    /* السيرفر المجاني بينام وبيرجع خطأ أول مرة — بنجرب كذا مرة قبل ما نقع على وضع المعاينة */
    let up = false;
    for (let i = 0; i < 3 && !up; i++) {
      try {
        const r = await fetch('/api/health', { cache: 'no-store' });
        up = r.ok && (await r.json()).ok === true;
      } catch (e) { up = false; }
      if (!up && i < 2) await new Promise(res => setTimeout(res, 1500));
    }
    if (!up) return false;
    this.mode = 'server';
    const call = async (method, url, body) => {
      const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
      let j = {}; try { j = await r.json(); } catch (e) { /* empty */ }
      if (r.status === 401 && S.srv) { S.srv = null; S.role = ''; render(); }
      if (!r.ok) { const e = new Error(j.error || ('HTTP ' + r.status)); e.status = r.status; e.data = j; throw e; }
      return j;
    };
    this.call = call;
    this._et = {};
    const callC = async (url) => {
      const prev = this._et[url];
      const r = await fetch(url, { headers: prev ? { 'If-None-Match': prev.tag } : {}, cache: 'no-store' });
      if (r.status === 304 && prev) return JSON.parse(prev.text);
      const text = await r.text();
      let j = {}; try { j = JSON.parse(text); } catch (e) { /* empty */ }
      if (r.status === 401 && S.srv) { S.srv = null; S.role = ''; render(); }
      if (!r.ok) { const e = new Error(j.error || ('HTTP ' + r.status)); e.status = r.status; e.data = j; throw e; }
      const tag = r.headers.get('ETag'); if (tag && r.ok) this._et[url] = { tag, text };
      return j;
    };
    this.nextSeq = async () => (await call('POST', '/api/seq')).seq;
    this.addReport = async (rep) => {
      try { return (await call('POST', '/api/reports', rep)).id; }
      catch (e) {
        if (e.status) throw e;
        let q = []; try { q = JSON.parse(localStorage.getItem('eq_offq') || '[]'); } catch (e2) { q = []; }
        q.push(rep); localStorage.setItem('eq_offq', JSON.stringify(q));
        toast('مفيش اتصال — التقرير اتحفظ على الجهاز وهيتبعت لوحده أول ما الاتصال يرجع ✓');
        return 'offline';
      }
    };
    this._flushOffline = async () => {
      let q = []; try { q = JSON.parse(localStorage.getItem('eq_offq') || '[]'); } catch (e) { q = []; }
      if (!q.length) return;
      const remain = [];
      for (let i = 0; i < q.length; i++) {
        try { await call('POST', '/api/reports', q[i]); toast('اتبعت تقرير كان محفوظ على الجهاز ✓'); }
        catch (e) { if (e.status) { toast('تقرير محفوظ محليًا ماتبعتش: ' + (e.message || '')); } else { remain.push(...q.slice(i)); break; } }
      }
      localStorage.setItem('eq_offq', JSON.stringify(remain));
    };
    this.updateReport = async (id, patch) => { await call('PATCH', '/api/reports/' + id, patch); await this.refresh(); };
    this.review = async (b) => { const r = await call('POST', '/api/review', b); await this.refresh(); return r; };
    this.eqSave = async (it) => { if (it.id) await call('PUT', '/api/equipment/' + it.id, it); else await call('POST', '/api/equipment', it); await this.refresh(); };
    this.ctAdd = async (n) => { await call('POST', '/api/contractors', { name: n }); await this.refresh(); };
    this.ctRename = async (n, to) => { await call('POST', '/api/contractors/rename', { name: n, to }); await this.refresh(); };
    this.ctDel = async (n) => { await call('POST', '/api/contractors/delete', { name: n }); await this.refresh(); };
    this.eqDel = async (id) => { await call('DELETE', '/api/equipment/' + id); await this.refresh(); };
    this.setPrice = async (t, o) => { await call('PUT', '/api/prices/' + encodeURIComponent(t), o); await this.refresh(); };
    this.delPrice = async (t) => { await call('DELETE', '/api/prices/' + encodeURIComponent(t)); await this.refresh(); };
    this.listAdmins = async () => (await call('GET', '/api/users')).filter(u => u.role === 'admin').map(u => ({ username: u.username, name: u.name, hash: u.claimed ? 'x' : '' }));
    this.saveAdmin = async () => { throw new Error('الحسابات بتتدار من السيرفر'); };
    this.usersList = async () => call('GET', '/api/users');
    this.excel = async () => call('GET', '/api/excel');
    this.userAdd = async (b) => call('POST', '/api/users', b);
    this.userSet = async (u, b) => call('PATCH', '/api/users/' + encodeURIComponent(u), b);
    this.userDel = async (u) => call('DELETE', '/api/users/' + encodeURIComponent(u));
    this.closeMonth = async (m) => { await call('POST', '/api/close-month', { month: m }); await this.refresh(); };
    this.archived = async () => call('GET', '/api/archived');
    this.weekly = async () => call('GET', '/api/weekly');
    this.closeWeek = async (s, e) => { await call('POST', '/api/close-week', { start: s, end: e }); S.weeks = null; await this.refresh(); };
    this.reopenWeek = async (wk) => { await call('POST', '/api/reopen-week', { wk }); S.weeks = null; await this.refresh(); };
    this.closings = async () => call('GET', '/api/closings');
    this.closeContractor = async (contractor, kind) => { const r = await call('POST', '/api/close-contractor', { contractor, kind }); S.weeks = null; await this.refresh(); return r; };
    this.ndClose = async (contractor, month) => { const r = await call('POST', '/api/nd-close', { contractor, month }); S.weeks = null; await this.refresh(); return r; };
    this.dbLink = async () => call('GET', '/api/dblink');
    this.dbLinkSave = async (b) => call('POST', '/api/dblink', b);
    this.dbLinkTest = async () => call('POST', '/api/dblink/test');
    this.dbLinkMigrate = async () => call('POST', '/api/dblink/migrate');
    this.reopenClosing = async (id) => { await call('POST', '/api/reopen-closing', { id }); S.weeks = null; await this.refresh(); };
    this.payClosing = async (id, paid) => { await call('POST', '/api/pay-closing', { id, paid }); S.weeks = null; await this.refresh(); };
    this.allReports = async () => call('GET', '/api/reports?all=1');
    this.reopenMonth = async (m) => { await call('POST', '/api/reopen-month', { month: m }); await this.refresh(); };
    this.purgeMonth = async (m, word) => { const r = await call('POST', '/api/purge-month', { month: m, confirm: word }); await this.refresh(); return r.deleted; };
    this.restore = async (data) => (await call('POST', '/api/restore', data)).added;
    this.ping = async () => {
      const t0 = performance.now();
      try { await call('GET', '/api/ping'); return { ok: true, ms: Math.round(performance.now() - t0) }; }
      catch (e) { return { ok: false, ms: Math.round(performance.now() - t0), error: e.message }; }
    };
    this.refresh = async () => {
      if (!S.srv) return;
      try {
        await this._flushOffline();
        const canWeeks = S.role === 'accounting' || S.role === 'admin';
        const [list, p, eqR, ctR, wkR, clR] = await Promise.all([
          callC('/api/reports'), callC('/api/prices'),
          callC('/api/equipment').catch(() => null), callC('/api/contractors').catch(() => null),
          canWeeks ? callC('/api/weekly').catch(() => null) : null,
          canWeeks ? callC('/api/closings').catch(() => null) : null
        ]);
        if (canWeeks) { try { S.closedMonths = await callC('/api/closed-months'); } catch (e) {} }
        const eq = eqR || S.equipment, ct = ctR || S.contractors;
        api.online = true; paintConn();
        const sig = JSON.stringify([list, p, eq, ct, wkR, clR]);
        if (sig === this._sig) {
          if (S._dirty) { S._dirty = false; renderIfList(); renderIfPrices(); }
          return;
        }
        this._sig = sig;
        const prev = S.reports.length;
        S.reports = list; S.prices = p; S.equipment = eq; S.contractors = ct;
        if (S.tab === 'excel') S.xl = null;
        if (wkR) S.weeks = wkR;
        if (clR) S.closings = clR;
        S.arch = null;
        if (prev && list.length > prev && S._seen?.size) {
          const n = list.find(r => !S._seen.has(r.id)); if (n) toast(`تقرير جديد وصل: #${fmtSeq(n.seq)}`);
        }
        S._seen = new Set(list.map(r => r.id));
        renderIfList(); renderIfPrices();
      } catch (e) { api.online = false; paintConn(); }
    };
    this.startLive = () => {
      if (this._es) return;
      try { this._es = new EventSource('/api/events'); this._es.onmessage = () => { clearTimeout(this._rt); this._rt = setTimeout(() => this.refresh(), 300 + Math.random() * 1200); }; this._es.onerror = () => { api.online = false; paintConn(); }; } catch (e) { /* ignore */ }
      this._poll = setInterval(() => this.refresh(), 20000);
    };
    // استرجاع الجلسة لو لسه شغالة
    try {
      const me = await call('GET', '/api/me');
      S.srv = me; applySrvSession(me); this.startLive(); await this.refresh();
    } catch (e) { S.srv = null; S.role = ''; }
    return true;
  },
  async closeMonth(m) { const c = closedList(); if (!c.includes(m)) c.push(m); localStorage.setItem('eq_closed', JSON.stringify(c)); this._emitLocal(); },
  async reopenMonth(m) { localStorage.setItem('eq_closed', JSON.stringify(closedList().filter(x => x !== m))); this._emitLocal(); },
  async purgeMonth(m, word) {
    if (word !== 'حذف') throw new Error('اكتب كلمة التأكيد: حذف');
    if (!closedList().includes(m)) throw new Error('الشهر لازم يتقفل الأول');
    const all = JSON.parse(localStorage.getItem('eq_reports') || '[]'); const keep = all.filter(r => monthOf(r) !== m);
    localStorage.setItem('eq_reports', JSON.stringify(keep)); this._emitLocal(); return all.length - keep.length;
  },
  _initLocal() {
    const seed = () => {
      if (!localStorage.getItem('eq_prices')) localStorage.setItem('eq_prices', JSON.stringify(DEFAULT_PRICES));
      if (!localStorage.getItem('eq_counter')) localStorage.setItem('eq_counter', '0');
    };
    seed();
    this._emitLocal();
    window.addEventListener('storage', () => this._emitLocal());
  },
  _emitLocal() {
    S.reports = JSON.parse(localStorage.getItem('eq_reports') || '[]').sort((a, b) => b.seq - a.seq);
    S.prices = JSON.parse(localStorage.getItem('eq_prices') || '{}');
    S.equipment = JSON.parse(localStorage.getItem('eq_equipment') || '[]');
    S.contractors = JSON.parse(localStorage.getItem('eq_contractors') || '[]');
    api.online = false; paintConn();
    renderIfList(); renderIfPrices();
  },
  async nextSeq() {
    if (this.mode === 'firestore') {
      const { runTransaction, doc } = this.fs;
      return await runTransaction(this.db, async (tx) => {
        const ref = doc(this.db, 'meta', 'counters');
        const snap = await tx.get(ref);
        const cur = snap.exists() ? (snap.data().reports || 0) : 0;
        tx.set(ref, { reports: cur + 1 }, { merge: true });
        return cur + 1;
      });
    }
    const cur = parseInt(localStorage.getItem('eq_counter') || '0', 10) + 1;
    localStorage.setItem('eq_counter', String(cur));
    return cur;
  },
  async addReport(rep) {
    if (this.mode === 'firestore') {
      const { addDoc, collection, serverTimestamp } = this.fs;
      const ref = await addDoc(collection(this.db, 'reports'), { ...rep, createdAt: serverTimestamp() });
      return ref.id;
    }
    const all = JSON.parse(localStorage.getItem('eq_reports') || '[]');
    rep = { ...rep, id: 'r' + Date.now(), createdAt: new Date().toISOString() };
    all.push(rep);
    localStorage.setItem('eq_reports', JSON.stringify(all));
    this._emitLocal();
    return rep.id;
  },
  async updateReport(id, patch) {
    if (this.mode === 'firestore') {
      const { doc, updateDoc } = this.fs;
      await updateDoc(doc(this.db, 'reports', id), patch);
      return;
    }
    const all = JSON.parse(localStorage.getItem('eq_reports') || '[]').map(r => r.id === id ? { ...r, ...patch } : r);
    localStorage.setItem('eq_reports', JSON.stringify(all));
    this._emitLocal();
  },
  async eqSave(it) {
    if (this.mode === 'firestore') throw new Error('سجل المعدات متاح في وضع السيرفر أو المحلي');
    const all = JSON.parse(localStorage.getItem('eq_equipment') || '[]');
    const clean = { contractor: String(it.contractor || '').trim(), name: String(it.name || '').trim(), type: String(it.type || '').trim(), code: String(it.code || '').trim(), work: num(it.work), wait: num(it.wait) };
    if (!clean.contractor || !clean.name) throw new Error('اكتب اسم المقاول واسم المعدة');
    if (all.some(e => normName(e.contractor) === normName(clean.contractor) && sameEquip(e, clean) && e.id !== it.id)) throw new Error('المعدة دي موجودة عند نفس المقاول');
    if (it.id) { const k = all.findIndex(e => e.id === it.id); if (k >= 0) all[k] = { ...all[k], ...clean }; }
    else all.push({ id: 'e' + Math.random().toString(36).slice(2, 10), ...clean });
    localStorage.setItem('eq_equipment', JSON.stringify(all)); this._emitLocal();
  },
  async ctAdd(n) {
    n = String(n || '').trim(); if (!n) throw new Error('اكتب اسم المقاول');
    const c = JSON.parse(localStorage.getItem('eq_contractors') || '[]'); if (c.includes(n)) throw new Error('المقاول ده موجود');
    c.push(n); localStorage.setItem('eq_contractors', JSON.stringify(c)); this._emitLocal();
  },
  async ctRename(n, to) {
    to = String(to || '').trim(); if (!to) throw new Error('اكتب الاسم الجديد');
    const c = JSON.parse(localStorage.getItem('eq_contractors') || '[]').filter(x => x !== n); if (!c.includes(to)) c.push(to);
    localStorage.setItem('eq_contractors', JSON.stringify(c));
    localStorage.setItem('eq_equipment', JSON.stringify(JSON.parse(localStorage.getItem('eq_equipment') || '[]').map(e => normName(e.contractor) === normName(n) ? { ...e, contractor: to } : e))); this._emitLocal();
  },
  async ctDel(n) {
    localStorage.setItem('eq_contractors', JSON.stringify(JSON.parse(localStorage.getItem('eq_contractors') || '[]').filter(x => x !== n)));
    localStorage.setItem('eq_equipment', JSON.stringify(JSON.parse(localStorage.getItem('eq_equipment') || '[]').filter(e => e.contractor !== n))); this._emitLocal();
  },
  async eqDel(id) { localStorage.setItem('eq_equipment', JSON.stringify(JSON.parse(localStorage.getItem('eq_equipment') || '[]').filter(e => e.id !== id))); this._emitLocal(); },
  async setPrice(type, obj) {
    if (this.mode === 'firestore') {
      const { doc, setDoc } = this.fs;
      await setDoc(doc(this.db, 'prices', type), obj, { merge: true });
      return;
    }
    const p = JSON.parse(localStorage.getItem('eq_prices') || '{}');
    p[type] = obj;
    localStorage.setItem('eq_prices', JSON.stringify(p));
    this._emitLocal();
  },
  async delPrice(type) {
    if (this.mode === 'firestore') {
      const { doc, deleteDoc } = this.fs;
      await deleteDoc(doc(this.db, 'prices', type));
      return;
    }
    const p = JSON.parse(localStorage.getItem('eq_prices') || '{}');
    delete p[type];
    localStorage.setItem('eq_prices', JSON.stringify(p));
    this._emitLocal();
  },
  /* اختبار كتابة+قراءة حقيقي، وبيرجع الزمن بالمللي ثانية */
  async ping() {
    const t0 = performance.now();
    try {
      if (this.mode === 'firestore') {
        const { doc, setDoc, getDoc, serverTimestamp } = this.fs;
        const ref = doc(this.db, 'meta', 'health');
        await setDoc(ref, { pingAt: serverTimestamp(), by: this.uid }, { merge: true });
        const snap = await getDoc(ref);
        if (!snap.exists()) throw new Error('مفيش رد من قاعدة البيانات');
      } else {
        localStorage.setItem('eq_ping', String(Date.now()));
        if (!localStorage.getItem('eq_ping')) throw new Error('التخزين المحلي مش راد');
      }
      return { ok: true, ms: Math.round(performance.now() - t0) };
    } catch (e) {
      logErr('اتصال', e && (e.message || e.code) || e);
      return { ok: false, ms: Math.round(performance.now() - t0), error: (e && (e.message || e.code)) || String(e) };
    }
  }
};

api.listAdmins = async function () {
  if (this.mode === 'firestore') {
    const { getDocs, collection } = this.fs;
    const snap = await getDocs(collection(this.db, 'admins'));
    return snap.docs.map(d => ({ username: d.id, ...d.data() }));
  }
  return JSON.parse(localStorage.getItem('eq_admins') || '[]');
};
api.saveAdmin = async function (username, obj) {
  if (this.mode === 'firestore') {
    const { doc, setDoc } = this.fs;
    await setDoc(doc(this.db, 'admins', username), obj, { merge: true });
    return;
  }
  const all = JSON.parse(localStorage.getItem('eq_admins') || '[]').filter(a => a.username !== username);
  all.push({ username, ...obj });
  localStorage.setItem('eq_admins', JSON.stringify(all));
};

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function makeSalt() {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a).map(b => b.toString(16).padStart(2, '0')).join('');
}
function seesMoney() { return S.role === 'accounting' || (S.role === 'admin' && !!adminSession()); }
function adminSession() { if (api.mode === 'server') return (S.srv && S.srv.role === 'admin') ? S.srv : null; try { return JSON.parse(localStorage.getItem('eq_admin') || 'null'); } catch { return null; } }
function setAdminSession(v) { v ? localStorage.setItem('eq_admin', JSON.stringify(v)) : localStorage.removeItem('eq_admin'); }

function paintConn() {
  const dot = $('#conn'), txt = $('#connText');
  if (!dot) return;
  if (api.mode === 'local') { dot.className = 'dot'; txt.textContent = 'نسخة معاينة (بدون قاعدة بيانات)'; }
  else if (api.online) { dot.className = 'dot on'; txt.textContent = 'متصل · قاعدة بيانات مشتركة'; }
  else { dot.className = 'dot off'; txt.textContent = 'غير متصل'; }
}
const isTyping = () => { const el = document.activeElement; return !!el && view.contains(el) && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'); };
function renderIfList() { updateBadges(); if (S.printing || isTyping()) { S._dirty = true; return; } if (S.role && (S.tab === 'list' || S.tab === 'rejected' || S.tab === 'mine' || S.tab === 'stock' || S.tab === 'archived' || S.tab === 'home' || S.tab === 'weekly' || S.tab === 'closedst' || S.tab === 'close' || S.tab === 'dups' || S.tab === 'cts' || S.tab === 'canc' || S.tab === 'revw' || S.tab === 'ndr')) { const y = window.scrollY; render(); requestAnimationFrame(() => window.scrollTo(0, y)); } }
function renderIfPrices() { updateBadges(); if (S.printing || isTyping()) { S._dirty = true; return; } if (S.role && (S.tab === 'prices' || S.tab === 'equip' || S.tab === 'pricing')) { const y = window.scrollY; render(); requestAnimationFrame(() => window.scrollTo(0, y)); } }

/* ================= pricing math ================= */
const eqName = (x) => (x.type || '') + (x.model ? ' – ' + x.model : '');
const eqOf = (id) => (S.equipment || []).find(e => e.id === id);
function rateOfRow(r, cname) {
  const e = r.eqId && eqOf(r.eqId);
  if (e && e.work != null) return { work: e.work, wait: e.wait, waitND: e.wait_nd ?? e.waitND };
  const fr = r.rate;
  if (fr && num(fr.work)) return fr;
  const pool = (S.equipment || []).filter(x => x.work != null && (!cname || normName(x.contractor) === normName(cname)));
  const cand = { name: (eqName(r) || r.type || '').trim(), code: r.code || '' };
  const m = pool.find(x => sameEquip(x, cand)) || resolveEqFor(cname, r);
  if (m) return { work: m.work, wait: m.wait, waitND: m.wait_nd ?? m.waitND };
  if (fr) return fr;
  return { work: 0, wait: 0 };
}
const noDrvOf = (r) => !!r.noDriver || /بدون\s*سائق/.test(String(r.note || ''));
const typesAll = () => Array.from(new Set((S.equipment || []).map(e => e.type).filter(Boolean)));
const normDig = (s) => String(s ?? '').replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
const normName = (s) => normDig(s).replace(/\s+/g, '').toLowerCase();
/* مفتاح مطابقة المعدات: أرقام عربية/هندية، أشكال الحروف العربية، المسافات والرموز، حالة الحروف */
const eqKey = (s) => normDig(String(s ?? ''))
  .replace(/[\u064B-\u0652\u0640\u0670]/g, '')
  .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
  .replace(/\u0649/g, '\u064A').replace(/\u0626/g, '\u064A')
  .replace(/\u0624/g, '\u0648').replace(/\u0629/g, '\u0647')
  .replace(/[^\p{L}\p{N}]+/gu, '')
  .toLowerCase();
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
/* مطابقة صف مع معدة مسجلة للمقاول: كود → مفتاح → احتواء → غلطة حرف واحدة (وحيدة) */
function resolveEqFor(cname, row) {
  const pool = (S.equipment || []).filter(e => normName(e.contractor) === normName(cname || ''));
  if (!pool.length) return null;
  const sameRates = (arr) => arr.every(e => num(e.work) === num(arr[0].work) && num(e.wait) === num(arr[0].wait));
  const xc = nzCode(row && row.code);
  if (xc) { const byCode = pool.filter(e => nzCode(e.code) === xc); if (byCode.length === 1) return byCode[0]; if (byCode.length > 1 && sameRates(byCode)) return byCode[0]; }
  const key = eqKey(eqName(row) || (row && row.type) || '');
  if (!key) return null;
  const exact = pool.filter(e => eqKey(e.name) === key);
  if (exact.length) return exact.length === 1 ? exact[0] : (sameRates(exact) ? exact[0] : null);
  if (key.length >= 3) {
    const loose = pool.filter(e => { const k = eqKey(e.name); return k && k.length >= 3 && (k.endsWith(key) || key.endsWith(k)); });
    if (loose.length === 1) return loose[0];
    if (loose.length > 1) return sameRates(loose) ? loose[0] : null;
  }
  const near = pool.map(e => ({ e, k: eqKey(e.name) })).filter(x => x.k.length >= 4).map(x => ({ e: x.e, d: levDist(key, x.k) })).filter(x => x.d <= 1);
  if (near.length) {
    const best = Math.min(...near.map(x => x.d));
    const top = near.filter(x => x.d === best).map(x => x.e);
    if (top.length === 1) return top[0];
    if (sameRates(top)) return top[0];
  }
  return null;
}
const nzCode = (c) => { const d = normDig(String(c ?? '').trim()); return d && d !== '0' ? d : ''; };
const upLat = (s) => String(s ?? '').replace(/[a-z]/g, ch => ch.toUpperCase());
const ctKey = (n) => normName(n || '') || 'بدون اسم';
/* أي حروف إنجليزية تتكتب في أي حقل بتتخزن كابيتال على طول */
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!el || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA')) return;
  if (el.type === 'password' || el.type === 'email' || el.inputMode === 'email' || el.autocomplete === 'username') return;
  if (['lgName', 'uaName', 'brAr', 'brEn', 'brAbout'].includes(el.id)) return;
  const v = el.value, u = v.replace(/[a-z]/g, ch => ch.toUpperCase());
  if (u !== v) { const p = el.selectionStart; el.value = u; try { el.setSelectionRange(p, p); } catch (e2) { /* ignore */ } }
}, true);
const sameEquip = (a, b) => {
  const ac = nzCode(a.code), bc = nzCode(b.code);
  if (ac && bc) return ac === bc;
  if (normName(a.name) === normName(b.name)) return true;
  return !!eqKey(a.name) && eqKey(a.name) === eqKey(b.name);
};
function reportDerived() {
  const m = new Map();
  for (const r of (S.reports || [])) {
    if (r.status === 'canceled') continue;
    for (const c of (r.contractors || [])) {
      const cn = (c.name || '').trim(); if (!cn) continue;
      const ck = normName(cn);
      if (!m.has(ck)) m.set(ck, { name: cn, arr: [] });
      const arr = m.get(ck).arr;
      for (const x of (c.rows || [])) {
        const t = (x.type || '').trim(); if (!t) continue;
        const nm = eqName(x).trim() || t;
        const cand = { name: nm, type: t, code: String(x.code || '').trim() };
        const found = arr.find(e => sameEquip(e, cand));
        if (!found) arr.push(cand);
        else if (!nzCode(found.code) && nzCode(cand.code)) found.code = cand.code;
      }
    }
  }
  return m;
}
const derivedEquipFor = (name) => {
  const ent = reportDerived().get(normName(name));
  if (!ent) return [];
  const master = (S.equipment || []).filter(e => normName(e.contractor) === normName(name));
  return ent.arr.filter(x => !master.some(e => sameEquip(e, x)));
};
const contractorsAll = () => { const seen = new Map(); for (const n of [...(S.contractors || []), ...(S.equipment || []).map(e => e.contractor), ...[...reportDerived().values()].map(v => v.name)]) { const k = normName(n); if (k && !seen.has(k)) seen.set(k, n); } return [...seen.values()].sort((a, b) => a.localeCompare(b, 'ar')); };
function parseTime(t) {
  if (t == null) return null;
  let s = String(t).trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, d => d.charCodeAt(0) - 0x6F0).replace(/[:.\u066B\u060C]/g, ':');
  const pm = /(م|pm|p\.m|مساء|عصر|ظهر)/.test(s), am = /(ص|am|a\.m|صباح|فجر)/.test(s);
  const m = s.match(/(\d{1,2})(?::(\d{1,2}))?/);
  if (!m) return null;
  let h = +m[1], mi = m[2] ? +m[2] : 0;
  if (mi > 59 || h > 24) return null;
  if (pm || am) { if (h > 12) return null; if (pm && h < 12) h += 12; if (am && h === 12) h = 0; }
  return (h % 24) * 60 + mi;
}
function rowHours(r) {
  const a = parseTime(r.start), b = parseTime(r.end);
  if (a == null || b == null) return 0;
  let mins = b - a;
  if (mins < 0) mins += 24 * 60;
  const h = mins / 60 - num(r.stop) - num(r.wait) - num(r.discH);
  return Math.max(0, Math.round(h * 100) / 100);
}
function rowCalc(r, cname) {
  const rate = rateOfRow(r, cname);
  if (noDrvOf(r)) {
    const flat = num(rate.waitND) || num(rate.wait) || num(rate.work) / 2;
    const money = flat - num(r.discCash);
    return { work: 0, wait: 0, discH: 0, discCash: num(r.discCash), rate, waitRate: flat, dispRate: flat, money, flat: true };
  }
  const timed = parseTime(r.start) != null && parseTime(r.end) != null;
  const work = timed ? rowHours(r) : (r.work !== '' && r.work != null ? num(r.work) : 0);
  const wait = num(r.wait);
  const waitRate = num(rate.wait) || num(rate.work) / 2;
  const money = work * num(rate.work) + wait * waitRate - num(r.discCash);
  const dispRate = work > 0 || wait <= 0 ? num(rate.work) : waitRate;
  return { work, wait, discH: num(r.discH), discCash: num(r.discCash), rate, waitRate, dispRate, money };
}
function totalsOf(rep) {
  const rows = (rep.contractors || []).flatMap(cc => (cc.rows || []).map(r => [cc.name, r]));
  return rows.reduce((a, [cn, r]) => {
    const c = rowCalc(r, cn);
    a.work += c.work; a.wait += c.wait; a.discH += c.discH; a.discCash += c.discCash; a.money += c.money;
    return a;
  }, { work: 0, wait: 0, discH: 0, discCash: 0, money: 0 });
}

/* ================= draft helpers ================= */
function newRow() { return { type: '', code: '', start: '', end: '', stop: '', work: '', wait: '', discH: '', discCash: '', note: '' }; }
function newDraft() {
  return {
    date: shiftDayISO(), shift: 'day', shiftStart: '', shiftEnd: '', equipCount: '', place: '', client: '', cargo: '',
    contractors: [{ name: '', rows: [newRow()] }],
    notes: '', supervisor: '',
    employeeName: (S.role === 'employee' && S.srv) ? '' : (S.me.name || ''), employeePhone: (S.role === 'employee' && S.srv) ? '' : (S.me.phone || ''), signature: ''
  };
}
function setPath(obj, path, val) {
  const parts = path.split('.');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (o[k] == null) o[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    o = o[k];
  }
  o[parts[parts.length - 1]] = val;
}
const shiftRank = (r) => (r && r.shift === 'night' ? 1 : 0);
const shiftLabel = (r) => {
  const base = r.shift === 'night' ? 'ليلي' : 'نهاري';
  if (r.shiftStart || r.shiftEnd) return `${base} (${r.shiftStart || '؟'} – ${r.shiftEnd || '؟'})`;
  return base;
};

/* ================= entry ================= */
function renderEntry() {
  const role = S.role;
  if (!role) {
    view.innerHTML = `
      <div class="card">
        <h2><span class="n">١</span> مين اللي داخل؟</h2>
        <div class="roles">
          ${Object.entries(ROLES).filter(([k]) => k !== 'admin').map(([k, v]) => `
            <button class="role" data-role="${k}">
              <span class="ic">${ROLE_ICONS[k]}</span>
              <span class="tx"><b>${v.label}</b><span>${v.desc}</span></span>
            </button>`).join('')}
        </div>
        <p class="hint" style="margin-top:12px">نفس السيستم، والشاشات بتتغير حسب دورك.</p>
        <p style="text-align:center;margin:16px 0 0"><a href="#" id="entryAdm" style="font-size:10pt;color:#8b94a7;text-decoration:none">دخول المسؤولين</a></p>
      </div>`;
    $('#entryAdm').onclick = (e) => { e.preventDefault(); renderAdminLogin(); };
    return;
  }
  if (role === 'admin') { renderAdminLogin(); return; }
  view.innerHTML = `
    <div class="card">
      <h2><span class="n">١</span> بياناتك</h2>
      <div class="grid">
        <div class="field"><label>الاسم</label><input id="meName" value="${esc(S.me.name || '')}" placeholder="اسمك"></div>
        <div class="field"><label>رقم التليفون</label><input id="mePhone" inputmode="tel" value="${esc(S.me.phone || '')}" placeholder="01xxxxxxxxx"></div>
      </div>
      ${role === 'contractor' ? `<div class="field" style="margin-top:10px"><label>اسم المقاول</label><input id="meContractor" value="${esc(S.me.contractor || '')}" placeholder="اسم المقاول"></div>` : ''}
      <div style="display:flex;gap:8px;margin-top:14px">
        <button class="btn gold" id="startBtn">ابدأ</button>
        <button class="btn ghost" id="backBtn">تغيير الدور</button>
      </div>
      <p class="hint" style="margin-top:10px">الدور المختار: ${ROLES[role].label}</p>
    </div>`;
  $('#startBtn').onclick = () => {
    const name = $('#meName').value.trim();
    if (!name) { toast('اكتب الاسم الأول'); return; }
    S.me = { name, phone: $('#mePhone').value.trim(), contractor: role === 'contractor' ? ($('#meContractor').value.trim()) : '' };
    if (role === 'contractor' && !S.me.contractor) { toast('اكتب اسم المقاول'); return; }
    if (S.srv) S.me.srvUser = S.srv.username;
    localStorage.setItem('eq_me', JSON.stringify(S.me));
    S.tab = (role === 'employee') ? 'new' : 'home'; S.draft = newDraft();
    renderChrome(); render();
  };
  $('#backBtn').onclick = () => { if (api.mode === 'server') { api.call('POST', '/api/logout').catch(() => {}); S.srv = null; } S.role = ''; localStorage.removeItem('eq_role'); paintAppTitle(); render(); };
}

/* ================= chrome (tabs) ================= */
function renderChrome() {
  const tabs = $('#tabs');
  if (!S.role || !S.me.name) { tabs.hidden = true; $('#who').hidden = true; return; }
  tabs.hidden = false;
  $$('.tab').forEach(t => {
    const roles = t.dataset.roles;
    t.hidden = roles ? !roles.split(',').includes(S.role) : false;
    t.classList.toggle('active', t.dataset.tab === S.tab);
  });
  const who = $('#who');
  who.hidden = false;
  who.textContent = S.me.name || ROLES[S.role].label;
  who.onclick = () => {
    modal(`<h3>${esc(S.me.name || '')}</h3><p>${ROLES[S.role].label}</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">إغلاق</button>
      <button class="btn small danger" id="switchRole">تغيير الدور</button></div>`);
    $('#switchRole').onclick = () => { if (api.mode === 'server') { api.call('POST', '/api/logout').catch(() => {}); S.srv = null; } S.role = ''; S.me = {}; localStorage.removeItem('eq_role'); localStorage.removeItem('eq_me'); closeModal(); paintAppTitle(); renderChrome(); render(); };
  };
}

/* ================= تقارير مكررة: كشف المجموعات ================= */
function findDupGroups(reps) {
  const buckets = new Map();
  for (const r of reps) {
    if (r.status === 'rejected') continue;
    for (const c of (r.contractors || [])) for (const x of (c.rows || [])) {
      /* التكرار = نفس المقاول + نفس المعدة + نفس اليوم + نفس الوردية. اختلاف الوردية مش تكرار خالص */
      const bk = [r.date, r.shift, normName(c.name || ''), noDrvOf(x) ? 'nd' : 'reg'].join('|');
      if (!buckets.has(bk)) buckets.set(bk, []);
      buckets.get(bk).push({ r, cname: c.name, eq: eqName(x).trim(), codeKey: nzCode(x.code).toLowerCase(), nameKey: eqKey(eqName(x)), eqId: x.eqId || '', work: +rowCalc(x, c.name).work || 0 });
    }
  }
  const out = [];
  for (const [, items] of buckets) {
    const parent = items.map((_, i) => i);
    const find = (i) => parent[i] === i ? i : (parent[i] = find(parent[i]));
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (a.r.id === b.r.id) continue;
      /* كودين مختلفين = معدتين مختلفتين حتى لو الاسم واحد (زي معدتين بنفس الموديل) */
      const codesConflict = a.codeKey && b.codeKey && a.codeKey !== b.codeKey;
      const idsConflict = a.eqId && b.eqId && a.eqId !== b.eqId;
      const codeMatch = a.codeKey && b.codeKey && a.codeKey === b.codeKey;
      const nameMatch = !codesConflict && !idsConflict && a.nameKey && a.nameKey === b.nameKey;
      if (codeMatch || nameMatch) parent[find(i)] = find(j);
    }
    const cl = new Map();
    items.forEach((it, i) => { const p = find(i); if (!cl.has(p)) cl.set(p, []); cl.get(p).push(it); });
    for (const [, members] of cl) {
      const byRep = new Map();
      for (const m of members) {
        if (!byRep.has(m.r.id)) byRep.set(m.r.id, { r: m.r, cname: m.cname, eq: m.eq, works: [] });
        byRep.get(m.r.id).works.push(m.work);
      }
      if (byRep.size >= 2) out.push([...byRep.values()].sort((a, b) => a.r.seq - b.r.seq));
    }
  }
  return out;
}

/* ================= الرئيسية: ملخص + تنبيهات + بحث ================= */
function renderHome() {
  const money = seesMoney();
  const all = (S.reports || []).filter(r => !isArchived(r) && r.status !== 'canceled');
  const today = todayISO();
  const day = S.homeDate || today;
  const tReps = all.filter(r => r.date === day);
  let tWork = 0, tDue = 0;
  for (const r of tReps) { const t = totalsOf(r); tWork += +t.work || 0; tDue += +t.money || 0; }
  const pend = tReps.filter(r => r.status === 'submitted').length;
  const unpriced = money ? statementsIn(tReps.filter(r => r.status !== 'rejected')).reduce((s, st) => s + (st.unpriced || 0), 0) : 0;
  const alerts = [];
  for (const r of all) {
    if (r.status === 'rejected') continue;
    for (const c of (r.contractors || [])) for (const x of (c.rows || [])) {
      const w = +rowCalc(x, c.name).work || 0;
      if (w > 14) alerts.push({ id: r.id, icon: '!', txt: `ساعات غير معتادة: «${eqName(x)}» شغالة ${fmt(w)} ساعة في تقرير #${fmtSeq(r.seq)} (${fmtDate(r.date)})` });
    }
  }
  if (S.role === 'accounting' || S.role === 'ops' || S.role === 'admin') {
    const byCt = new Map();
    for (const g of findDupGroups(all)) {
      const ct = g[0].cname || 'بدون مقاول';
      const ck = ctKey(ct);
      if (!byCt.has(ck)) byCt.set(ck, { ct, gs: [] });
      byCt.get(ck).gs.push(g);
    }
    for (const { ct, gs } of byCt.values()) {
      const nReps = gs.reduce((s, g) => s + g.length, 0);
      alerts.push({ dupct: ct, icon: 'x', txt: `احتمال تقارير مكررة: المقاول «${ct}» — ${gs.length > 1 ? gs.length + ' مجموعات' : 'مجموعة واحدة'} (${nReps} تقرير). دوس للمراجعة` });
    }
  }
  const q = (S.homeQ || '').trim();
  let results = [];
  if (q) {
    const nq = normName(q);
    results = all.filter(r =>
      String(r.seq).includes(q) || fmtSeq(r.seq).includes(q) ||
      normName(r.place || '').includes(nq) || normName(r.client || '').includes(nq) ||
      (r.contractors || []).some(c => normName(c.name || '').includes(nq) || (c.rows || []).some(x => normName(eqName(x)).includes(nq) || String(x.code || '').includes(q)))
    ).sort((a, b) => b.seq - a.seq).slice(0, 8);
  }
  const dayView = S.role === 'ops' || S.role === 'accounting' || S.role === 'admin';
  const recent = all.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || b.seq - a.seq).slice(0, 5);
  /* تقارير اليوم المختار مقسمة بمكان العمل (للتشغيل والحسابات والمسؤول) */
  const placeOfHome = (r) => String(r.place || '').trim() || 'بدون مكان عمل';
  const byPlace = new Map();
  for (const r of tReps.slice().sort((a, b) => a.seq - b.seq)) { const k = placeOfHome(r); if (!byPlace.has(k)) byPlace.set(k, []); byPlace.get(k).push(r); }
  const placeKeys = [...byPlace.keys()].sort((a, b) => byPlace.get(b).length - byPlace.get(a).length || a.localeCompare(b, 'ar'));
  const rowH = (r) => `<div class="rep" data-rep="${r.id}"><div class="seq">#${fmtSeq(r.seq)}</div><div class="body"><div class="t">${esc((r.contractors || []).map(c => c.name).filter(Boolean).join(' · ') || 'بدون مقاول')}</div><div class="m">${fmtDate(r.date)} · ${shiftLabel(r)} · ${esc(r.place || '—')}</div></div>${statusBadge(r.status, r)}</div>`;
  view.innerHTML = `
    <div class="card"><h2><span class="n">ر</span> الرئيسية</h2>
      <div class="field" style="margin:0"><input id="homeQ" value="${esc(S.homeQ || '')}" placeholder="بحث سريع: رقم تقرير، كود معدة، اسم مقاول أو معدة، مكان…"></div></div>
    ${q ? `<div class="card"><h2>نتايج البحث <span class="pill" style="margin-inline-start:6px">${results.length}</span></h2>${results.length ? results.map(rowH).join('') : '<div class="empty">مفيش نتايج.</div>'}</div>` : `
    <div class="card"><h2 style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">${day === today ? 'النهاردة' : 'يوم'} (${fmtDate(day)}) <input type="date" id="homeDate" value="${day}" aria-label="اختار اليوم" style="font:inherit;font-size:13px;padding:4px 8px;border:1px solid var(--line);border-radius:10px;color:var(--ink);background:var(--bg)"></h2>
      <div class="grid">
        <div class="field"><label>تقارير اليوم ده</label><div><b>${tReps.length}</b></div></div>
        ${dayView ? '' : `<div class="field"><label>ساعات العمل</label><div><b>${fmt(tWork)}</b></div></div>`}
        ${money ? `<div class="field"><label>مستحقات اليوم ده</label><div><b>${fmt(Math.round(tDue))} ج</b></div></div>` : ''}
        <div class="field"><label>مستني اعتماد</label><div><b style="color:${pend ? '#b8860b' : '#12805c'}">${pend}</b></div></div>
        ${money ? `<div class="field"><label>معدات بدون سعر</label><div><b style="color:${unpriced ? '#b3261e' : '#12805c'}">${unpriced}</b></div></div>` : ''}
      </div></div>
    ${alerts.length ? `<div class="card"><h2>تنبيهات ذكية <span class="pill" style="margin-inline-start:6px">${alerts.length}</span></h2>
      ${alerts.slice(0, 10).map(a => `<div class="rep alrt" ${a.dupct ? `data-dupct="${esc(a.dupct)}"` : `data-rep="${a.id}"`} style="border-inline-start:5px solid #b8860b"><div class="seq">${a.icon}</div><div class="body"><div class="t">${esc(a.txt)}</div></div><span style="color:var(--muted)">‹</span></div>`).join('')}</div>` : ''}
    ${dayView ? `<div class="card"><h2>أحدث التقارير <span class="pill" style="margin-inline-start:6px">${tReps.length}</span></h2>
      <p class="hint" style="margin:-4px 0 0">تقارير ${fmtDate(day)} مقسمة بمكان العمل.</p>
      ${tReps.length ? placeKeys.map(pl => `<div style="margin-top:12px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:2px solid var(--line);padding-bottom:6px"><b>${esc(pl)}</b><span class="pill">${byPlace.get(pl).length}</span></div>
        ${byPlace.get(pl).map(rowH).join('')}</div>`).join('') : '<div class="empty">مفيش تقارير في اليوم ده.</div>'}</div>`
      : `<div class="card"><h2>أحدث التقارير</h2>${recent.length ? recent.map(rowH).join('') : '<div class="empty">مفيش تقارير لسه.</div>'}</div>`}`}`;
  $('#homeQ').oninput = (e) => { S.homeQ = e.target.value; const pos = e.target.selectionStart; renderHome(); const el = $('#homeQ'); el.focus(); el.setSelectionRange(pos, pos); };
  const hd = $('#homeDate'); if (hd) hd.onchange = (e) => { S.homeDate = e.target.value || todayISO(); renderHome(); };
  $$('[data-rep]').forEach(n => n.onclick = () => openReport(n.dataset.rep));
  $$('[data-dupct]').forEach(n => n.onclick = () => { S.dupCt = n.dataset.dupct; S.listTab = 'dups'; S.tab = 'list'; renderChrome(); render(); window.scrollTo(0, 0); });
}

/* ================= التقارير المكررة: تبويب داخل صفحة التقارير (حسابات/تشغيل/أدمن) ================= */
function renderDupInList() {
  const ct = S.dupCt || '';
  const all = (S.reports || []).filter(r => !isArchived(r) && r.status !== 'canceled');
  const allGroups = findDupGroups(all);
  let groups = allGroups;
  /* فيه تقرير معتمد جوه المجموعة؟ الباقي بيتلغي أوتوماتيك، والمجموعة بتختفي من العرض */
  /* تقرير اتعمله إعادة تفعيل يدوي مش بيتلغي أوتوماتيك — القرار لآدمي */
  const victimsOf = (g) => g.filter(z => z.r.status !== 'confirmed' && !z.r.reactivated);
  const confGroups = allGroups.filter(g => g.length > 1 && g.some(z => z.r.status === 'confirmed') && victimsOf(g).length);
  if (confGroups.length) {
    S.dupAuto = S.dupAuto || new Set();
    const keyOf = (g) => g.map(z => z.r.id).sort().join(',');
    const todo = confGroups.filter(g => !S.dupAuto.has(keyOf(g)));
    todo.forEach(g => S.dupAuto.add(keyOf(g)));
    const autoKeys = new Set(confGroups.map(keyOf));
    groups = groups.filter(g => !autoKeys.has(keyOf(g)));
    if (todo.length) {
      (async () => {
        for (const g of todo) {
          const keep = g.find(z => z.r.status === 'confirmed');
          const ids = [keep.r.id, ...victimsOf(g).map(z => z.r.id)];
          try { await api.call('POST', '/api/dup-action', { action: 'keep', ids, keepId: keep.r.id }); } catch (e) {}
        }
        try { await api.refresh(); } catch (e) {}
        renderList();
      })();
    }
  }
  if (ct) groups = groups.filter(g => normName(g[0].cname || '') === normName(ct));
  const grpDate = (g) => String(g[0].r.date || '');
  const grpSeq = (g) => Math.max(...g.map(z => z.r.seq || 0));
  groups = groups.slice().sort((a, b) => grpDate(b).localeCompare(grpDate(a)) || grpSeq(b) - grpSeq(a));
  view.innerHTML = `
    <div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:8px">
      <div><h2 style="margin:0">التقارير</h2>
      <p class="hint" style="margin:2px 0 0">تبويب التكرار — للتشغيل والحسابات بس، ومش بيأثر على التقفيل ولا الحسابات</p></div>
      <button class="btn ghost small" id="dupRef">تحديث</button>
    </div>
    <div class="card" style="padding:8px;display:flex;gap:6px">
      <button class="btn small ghost" id="ltRep" style="flex:1">التقارير</button>
      <button class="btn small gold" style="flex:1">التقارير المكررة ${allGroups.length ? `<span class="pill">${allGroups.length}</span>` : ''}</button></div>
    ${ct ? `<div class="card" style="padding:10px;display:flex;align-items:center;justify-content:space-between;gap:8px"><b>المقاول: «${esc(ct)}»</b><button class="btn small ghost" id="dupAll">كل المقاولين</button></div>` : ''}
    <div class="card" style="padding:10px"><p class="hint" style="margin:0">المجموعة = نفس المقاول + نفس المعدة (بالكود أو بالاسم) + نفس التاريخ + نفس الوردية. نفس المعدة في وردية تانية في نفس اليوم مش تكرار. اعتمد التقرير الصحيح والباقي هيتحذف، أو احذف تقرير بعينه، أو رجّع المجموعة للموظف يختار. كل حركة بتتسجل في سجل الحركات.</p></div>
    ${groups.length ? `<div class="card" style="padding:10px"><div class="hint" style="margin:0">${groups.length} مجموعة مكررة · مرتبة بالأحدث الأول (تاريخ التقرير ثم رقم التقرير)</div></div>` : ''}
    ${groups.length ? groups.map(g => {
      const returned = g.some(z => z.r.status === 'dup_returned');
      const hrs = Math.max(...g.map(z => z.works.reduce((s, w) => s + w, 0)));
      return `<div class="card"><h2>${esc(g[0].eq)} · ${fmtDate(g[0].r.date)} · ${shiftLabel(g[0].r)} · ${esc(g[0].r.place || '')}</h2>
        <p class="hint">${esc(g[0].cname || '')} · ${fmt(hrs)} ساعة</p>
        ${g.map(z => `<div class="rep" data-rep="${z.r.id}"><div class="seq">#${fmtSeq(z.r.seq)}</div><div class="body"><div class="t">تقرير ${fmtSeq(z.r.seq)} ${statusBadge(z.r.status, z.r)}</div><div class="m">${esc(z.r.ownerName || z.r.employee?.name || z.r.createdBy || '')} · ${fmt(z.works.reduce((s, w) => s + w, 0))} ساعة</div></div><div style="display:flex;flex-direction:column;gap:4px"><button class="btn small gold" data-dupkeep="${z.r.id}" data-grp="${g.map(x => x.r.id).join(',')}" ${z.r.status === 'dup_returned' ? 'disabled' : ''}>اعتماد التقرير</button><button class="btn small danger" data-dupdel="${z.r.id}" ${z.r.status === 'dup_returned' ? 'disabled' : ''}>حذف التقرير</button></div></div>`).join('')}
        <div style="display:flex;gap:6px;margin-top:6px">
          <button class="btn small" data-dupret="${g.map(z => z.r.id).join(',')}" ${returned ? 'disabled' : ''} style="flex:1">${returned ? 'اترجعت للموظف ✓ مستني اختياره' : 'ارتجاع للموظف'}</button>
          <button class="btn small gold" data-dupops="${g.map(z => z.r.id).join(',')}" style="flex:1">ارتجاع لإدارة التشغيل</button>
        </div>
      </div>`; }).join('') : '<div class="card"><div class="empty">مفيش تقارير مكررة هنا. 👌</div></div>'}
  `;
  $('#ltRep').onclick = () => { S.listTab = 'reports'; S.dupCt = ''; renderList(); };
  $('#dupRef').onclick = () => { api.mode === 'local' ? api._emitLocal() : renderDupInList(); toast('اتحدث'); };
  if ($('#dupAll')) $('#dupAll').onclick = () => { S.dupCt = ''; renderDupInList(); };
  $$('[data-rep]').forEach(n => n.onclick = (e) => { if (e.target.closest('button')) return; openReport(n.dataset.rep); });
  $$('[data-dupkeep]').forEach(b => b.onclick = (e) => {
    e.stopPropagation();
    const ids = [b.dataset.dupkeep];
    const keep = S.reports.find(x => x.id === b.dataset.dupkeep);
    modal(`<h3>اعتماد التقرير رقم ${fmtSeq(keep ? keep.seq : 0)}</h3><p class="hint">التقرير ده بس هيتعتمد. باقي تقارير المجموعة مش هيتغيروا، وتقدر تحذف أي واحد منهم بنفسك. الحركة هتتسجل باسمك. متأكد؟</p>
      <div class="acts" style="margin-top:10px"><button class="btn small gold" id="dkGo">أيوه، اعتمد التقرير</button><button class="btn small ghost" onclick="__closeModal()">إلغاء</button></div>`);
    $('#dkGo').onclick = async () => {
      try { await api.call('POST', '/api/dup-action', { action: 'keep', ids, keepId: b.dataset.dupkeep }); closeModal(); toast('اتعتمد التقرير'); await api.refresh(); renderDupInList(); }
      catch (err) { toast(err.message || 'حصل خطأ'); }
    };
  });
  $$('[data-dupdel]').forEach(b => b.onclick = (e) => {
    e.stopPropagation();
    const r = S.reports.find(x => x.id === b.dataset.dupdel);
    modal(`<h3>حذف التقرير رقم ${fmtSeq(r ? r.seq : 0)}</h3><p class="hint">التقرير هيتلغى ويتشال من التقفيل والحسابات، والحركة هتتسجل باسمك. اكتب «حذف» للتأكيد.</p>
      <div class="field"><input id="ddSure" placeholder="حذف"></div>
      <div class="acts" style="margin-top:10px"><button class="btn small danger" id="ddGo">تأكيد الحذف</button><button class="btn small ghost" onclick="__closeModal()">إلغاء</button></div>`);
    $('#ddGo').onclick = async () => {
      if (($('#ddSure').value || '').trim() !== 'حذف') return toast('اكتب «حذف» للتأكيد');
      try { await api.call('POST', '/api/dup-action', { action: 'delete', ids: [b.dataset.dupdel] }); closeModal(); toast('اتحذف التقرير'); await api.refresh(); renderDupInList(); }
      catch (err) { toast(err.message || 'حصل خطأ'); }
    };
  });
  $$('[data-dupops]').forEach(btn => btn.onclick = async () => {
    const ids = btn.dataset.dupops.split(',');
    modal(`<h3>ارتجاع ${ids.length} تقرير لإدارة التشغيل</h3><p class="hint">التقارير هتتنقل لدورة المراجعة عند إدارة التشغيل، ومن عندها تتعدل أو تتحذف أو تترجع للموظف.</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button><button class="btn small gold" id="dupOpsGo">أيوه، ارجعها للتشغيل</button></div>`);
    $('#dupOpsGo').onclick = async () => {
      try {
        for (const id of ids) { await api.call('POST', '/api/review', { action: 'cancel', id, reason: 'تكرار — مراجعة التشغيل' }); }
        closeModal(); toast('اتراجعت لإدارة التشغيل'); await api.refresh(); renderDupInList();
      } catch (e) { toast(e.message || 'حصل خطأ'); }
    };
  });
  $$('[data-dupret]').forEach(btn => btn.onclick = async () => {
    const ids = btn.dataset.dupret.split(',');
    modal(`<h3>إرجاع ${ids.length} تقرير للموظف</h3><p class="hint">التقارير هتظهر للموظف صاحبها عشان يختار الصحيح. اللي هيختاره يرجع «بانتظار الاعتماد» والباقي يتحذف. متأكد؟</p>
      <div class="acts" style="margin-top:10px"><button class="btn small gold" id="drGo">أيوه، رجّعها</button><button class="btn small ghost" onclick="__closeModal()">إلغاء</button></div>`);
    $('#drGo').onclick = async () => {
      try { await api.call('POST', '/api/dup-action', { action: 'return', ids }); closeModal(); toast('اترجعت للموظف'); await api.refresh(); renderDupInList(); }
      catch (err) { toast(err.message || 'حصل خطأ'); }
    };
  });
}

/* ================= تنبيهات الازدواج: نفس المعدة بساعات عمل وببدون سائق ================= */
/* تنبيه مش منع: الموظف بيقفل ورديته عادي، وإدارة التشغيل بتراجع قبل الاعتماد. */
function findNdAlerts(reps) {
  const buckets = new Map();
  for (const r of reps) {
    if (r.status === 'rejected' || r.status === 'canceled') continue;
    for (const c of (r.contractors || [])) for (const x of (c.rows || [])) {
      const bk = [r.date, r.shift, normName(c.name || '')].join('|');
      if (!buckets.has(bk)) buckets.set(bk, []);
      buckets.get(bk).push({ r, cname: String(c.name || '').trim(), eq: eqName(x).trim(), codeKey: nzCode(x.code).toLowerCase(), nameKey: eqKey(eqName(x)), eqId: x.eqId || '', nd: noDrvOf(x), work: +rowCalc(x, c.name).work || 0 });
    }
  }
  /* التقرير بيفضل «مفتوح» لحد ما التشغيل يعمل حاجة: اعتماد / حذف / إرجاع */
  const pend = (m) => m.r.status === 'draft' || m.r.status === 'submitted';
  const out = [];
  for (const [, items] of buckets) {
    const parent = items.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (a.r.id === b.r.id) continue;
      const codesConflict = a.codeKey && b.codeKey && a.codeKey !== b.codeKey;
      const idsConflict = a.eqId && b.eqId && a.eqId !== b.eqId;
      const codeMatch = a.codeKey && b.codeKey && a.codeKey === b.codeKey;
      const nameMatch = !codesConflict && !idsConflict && a.nameKey && a.nameKey === b.nameKey;
      if (codeMatch || nameMatch) parent[find(i)] = find(j);
    }
    const cl = new Map();
    items.forEach((it, i) => { const p = find(i); if (!cl.has(p)) cl.set(p, []); cl.get(p).push(it); });
    for (const [, members] of cl) {
      const byRep = new Map();
      for (const m of members) if (!byRep.has(m.r.id)) byRep.set(m.r.id, m);
      const live = [...byRep.values()].filter(pend);
      const reg = live.filter(m => !m.nd), nd = live.filter(m => m.nd);
      if (!reg.length || !nd.length) continue;
      out.push({ date: reg[0].r.date, shift: reg[0].r.shift, contractor: reg[0].cname, eq: reg[0].eq, code: reg[0].codeKey, reg, nd });
    }
  }
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.eq).localeCompare(String(b.eq)));
}
function ndAlertsOpen() { return findNdAlerts((S.reports || []).filter(r => !isArchived(r) && r.status !== 'canceled')); }
function renderNdAlerts() {
  const alerts = ndAlertsOpen();
  const placesOf = (arr) => { const s = [...new Set(arr.map(m => String(m.r.place || '').trim()).filter(Boolean))]; return s.length ? s.join('، ') : 'بدون مكان'; };
  const rowHTML = (m) => `<div class="rep"><div class="seq">#${fmtSeq(m.r.seq)}</div>
      <div class="body"><div class="t">تقرير ${fmtSeq(m.r.seq)} · ${m.nd ? 'بدون سائق' : 'بساعات عمل (' + fmt(m.work) + ' ساعة)'} ${statusBadge(m.r.status, m.r)}</div>
      <div class="m">${esc(m.r.ownerName || m.r.employee?.name || m.r.createdBy || '—')} · ${esc(m.r.place || 'بدون مكان')}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
        <button class="btn small gold" data-ndkeep="${m.r.id}">اعتماد</button>
        <button class="btn small danger" data-nddel="${m.r.id}">حذف</button>
        <button class="btn small ghost" data-ndret="${m.r.id}">إرجاع للموظف</button>
      </div></div></div>`;
  view.innerHTML = `
    <div class="card"><h2>تنبيهات الازدواج <span class="pill" style="margin-inline-start:6px">${alerts.length}</span></h2>
      <p class="hint" style="margin:2px 0 0">نفس المعدة عند نفس المقاول في نفس اليوم والوردية، متسجلة مرة بساعات عمل ومرة «بدون سائق». ده مش تكرار بيمنع الموظف من التقفيل — تنبيه ليكم تراجعوه قبل الاعتماد عشان المقاول ما يحاسبش مرتين. التنبيه بيفضل ظاهر لحد ما تعتمدوا أو تحذفوا أو ترجّعوا واحد من التقريرين.</p></div>
    ${alerts.length ? alerts.map(a => `<div class="card ndal">
      <h2>${esc(a.eq || 'معدة')}${a.code ? ` <span class="dupcode">كود ${esc(a.code)}</span>` : ''}</h2>
      <p class="hint" style="margin:2px 0 0">${esc(a.contractor || 'بدون اسم')} · ${fmtDate(a.date)} · ${shiftLabel(a.reg[0].r)}</p>
      <p class="ndwarn">⚠ المعدة متسجلة بساعات عمل في «${esc(placesOf(a.reg))}» وببدون سائق في «${esc(placesOf(a.nd))}» — المقاول ممكن يحاسب مرتين، راجعوا قبل الاعتماد.</p>
      ${a.reg.map(rowHTML).join('')}
      ${a.nd.map(rowHTML).join('')}
    </div>`).join('') : '<div class="card"><div class="empty">مفيش تنبيهات ازدواج. 👌</div></div>'}`;
  $$('[data-ndkeep]').forEach(b => b.onclick = (e) => { e.stopPropagation(); ndAct('keep', b.dataset.ndkeep); });
  $$('[data-nddel]').forEach(b => b.onclick = (e) => { e.stopPropagation(); ndAct('delete', b.dataset.nddel); });
  $$('[data-ndret]').forEach(b => b.onclick = (e) => { e.stopPropagation(); ndAct('return', b.dataset.ndret); });
}
function ndAct(kind, id) {
  const r = (S.reports || []).find(x => x.id === id) || {};
  const lbl = kind === 'keep' ? 'اعتماد التقرير' : kind === 'delete' ? 'حذف التقرير' : 'إرجاع التقرير للموظف';
  const note = kind === 'keep' ? 'التقرير ده بس هيتعتمد، والتاني مش هيتغير.' : kind === 'delete' ? 'التقرير هيتلغى ويتشال من التقفيل والحسابات.' : 'التقرير هيرجع للموظف صاحبه يعدّله.';
  modal(`<h3>${lbl} رقم ${fmtSeq(r.seq || 0)}</h3><p class="hint">${note} الحركة بتتسجل باسمك.</p>
    <div class="acts"><button class="btn small ghost" onclick="__closeModal()">إلغاء</button><button class="btn small ${kind === 'delete' ? 'danger' : 'gold'}" id="ndGo">تأكيد</button></div>`);
  $('#ndGo').onclick = async () => {
    try {
      const act = kind === 'keep' ? { action: 'keep', ids: [id], keepId: id } : { action: kind, ids: [id] };
      await api.call('POST', '/api/dup-action', act);
      closeModal();
      toast(kind === 'keep' ? 'اتعتمد التقرير' : kind === 'delete' ? 'اتحذف التقرير' : 'اترجعت للموظف');
      await api.refresh(); renderNdAlerts();
    } catch (err) { toast(err.message || 'حصل خطأ'); }
  };
}

/* ================= تقارير مكررة: اختيار الصحيح (الموظف) ================= */
function renderDupResolve(rid) {
  const r0 = S.reports.find(r => r.id === rid);
  if (!r0) { S.dupRes = ''; S.dupKeep = ''; render(); return; }
  const keyOf = (r) => { const c = (r.contractors || [])[0] || {}; const x = (c.rows || [])[0] || {}; return [r.date, r.shift, normName(c.name || ''), noDrvOf(x) ? 'nd' : 'reg', nzCode(x.code).toLowerCase() || normName(eqName(x))].join('|'); };
  const g0 = r0.dupRet && r0.dupRet.g;
  const group = S.reports.filter(r => r.status === 'dup_returned' && (g0 ? (r.dupRet && r.dupRet.g === g0) : keyOf(r) === keyOf(r0))).sort((a, b) => a.seq - b.seq);
  if (!group.length) { S.dupRes = ''; S.dupKeep = ''; toast('المجموعة اتحلّت'); render(); return; }
  if (!S.dupKeep || !group.some(r => r.id === S.dupKeep)) S.dupKeep = '';
  view.innerHTML = `
    <div class="card" style="border:2px solid #b8860b"><h2><span class="n">✓</span> اختار التقرير الصحيح</h2>
      <p class="hint">التقارير دي متشابهة (نفس المقاول والمعدة والتاريخ والوردية والمكان). دوس على الصحيح — هيرجع «بانتظار الاعتماد» والباقي هيتحذف ويتسجل.</p></div>
    ${group.map(r => { const t = totalsOf(r); return `<div class="rep" data-keep="${r.id}" style="${S.dupKeep === r.id ? 'border:2px solid #12805c;background:#f0fdf7' : ''}">
      <div class="seq">#${fmtSeq(r.seq)}</div><div class="body"><div class="t">تقرير ${fmtSeq(r.seq)} · ${fmt(t.work)} ساعة</div>
      <div class="m">${fmtDate(r.date)} · ${shiftLabel(r)} · ${esc(r.place || '')} · ${esc((r.contractors || []).map(c => c.name).filter(Boolean).join(' · '))}</div></div>
      <span style="font-size:20px">${S.dupKeep === r.id ? '✅' : '⚪'}</span>
      <button class="btn small ghost" data-dupopen="${r.id}" style="flex:0 0 auto">افتح التقرير</button></div>`; }).join('')}
    <div class="card"><button class="btn gold" id="dupGo" style="width:100%" ${S.dupKeep ? '' : 'disabled'}>اعتمد المحدد وامسح الباقي</button>
      <button class="btn ghost" id="dupCancel" style="width:100%;margin-top:8px">رجوع</button></div>`;
  $$('[data-keep]').forEach(n => n.onclick = (e) => { if (e.target.closest('[data-dupopen]')) return; S.dupKeep = n.dataset.keep; renderDupResolve(rid); });
  $$('[data-dupopen]').forEach(b => b.onclick = (e) => { e.stopPropagation(); openReport(b.dataset.dupopen); });
  $('#dupCancel').onclick = () => { S.dupRes = ''; S.dupKeep = ''; render(); };
  $('#dupGo').onclick = () => {
    if (!S.dupKeep) return;
    const keep = group.find(r => r.id === S.dupKeep);
    modal(`<h3>تأكيد الاختيار</h3><p>هتختار تقرير رقم ${fmtSeq(keep.seq)} كصحيح، وباقي ${group.length - 1} تقرير هيتحذفوا. متأكد؟</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button><button class="btn small gold" id="dupSure">أيوه متأكد</button></div>`);
    $('#dupSure').onclick = async () => {
      try {
        await api.call('POST', '/api/dup-action', { action: 'resolve', ids: group.map(r => r.id), keepId: S.dupKeep });
        closeModal(); toast('الصحيح رجع للاعتماد والباقي اتحذف');
        S.dupRes = ''; S.dupKeep = ''; await api.refresh(); render();
      } catch (e) { toast(e.message || 'حصل خطأ'); }
    };
  };
}

/* ================= تاب «التقارير المكررة» عند الموظف ================= */
/* اسم صاحب الحركة للعرض — مفيش إيميلات في الشاشات */
function actorName(u, r) {
  const s2 = String(u || '').trim();
  if (!s2) return '—';
  if (s2.includes('@')) {
    const who = (r && r.rev && r.rev.resolved === 'ops_edit') ? 'إدارة التشغيل' : 'الموظف';
    const nm = r && r.employee && r.employee.name ? r.employee.name : '';
    return nm ? who + ' — ' + nm : who;
  }
  return s2;
}
function renderEmpDups() {
  const mine = (S.reports || []).filter(r => !isArchived(r) && r.status !== 'canceled'
    && (r.status === 'draft' || r.status === 'submitted' || r.status === 'dup_returned' || r.status === 'rejected'));
  /* المجموعة اللي فيها تقرير معتمد بتتحل أوتوماتيك، فمش بتتعرض ولا بتتحسب */
  const groups = findDupGroups(mine).filter(g => !(g.length > 1 && g.some(z => z.r.status === 'confirmed')))
    .sort((a, b) => String(b[0].r.date || '').localeCompare(String(a[0].r.date || '')));
  const ret = mine.filter(r => r.status === 'dup_returned');
  const inGroups = new Set(groups.flatMap(g => g.map(z => z.r.id)));
  const soloRet = ret.filter(r => !inGroups.has(r.id));
  const btnFor = (r) => `<button class="btn small ghost" data-empopen="${r.id}">افتح التقرير</button>` +
    ` <button class="btn small gold" data-empkeep="${r.id}">اعتماد التقرير</button>` +
    ` <button class="btn small danger" data-empdel="${r.id}">حذف التقرير</button>`;
  const rowHTML = (r) => `<div class="rep" data-rep="${r.id}"><div class="seq">#${fmtSeq(r.seq)}</div>
      <div class="body"><div class="t">تقرير ${fmtSeq(r.seq)} ${statusBadge(r.status, r)}</div>
      <div class="m">${fmtDate(r.date)} · ${shiftLabel(r)} · ${esc(r.place || '')} · ${esc((r.contractors || []).map(c => c.name).filter(Boolean).join(' · ') || '')}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${btnFor(r)}</div></div></div>`;
  view.innerHTML = `
    <div class="card"><h2>التقارير المكررة <span class="pill" style="margin-inline-start:6px">${groups.length + soloRet.length}</span></h2>
      <p class="hint" style="margin:-4px 0 0">لو كتبت تقرير مرتين لنفس المعدة في نفس اليوم، هيظهر هنا. افتح التقريرين وقارن، وبعدها اضغط «اعتماد التقرير» على الصح — الباقي هيتلغى أوتوماتيك — أو «حذف التقرير» لو ده المكرر.</p></div>
    ${groups.length ? groups.map(g => {
      const mixed = new Set(g.map(z => z.r.shift)).size > 1;
      const hrs = Math.max(...g.map(z => z.works.reduce((s, w) => s + w, 0)));
      return `<div class="card"><h2>${esc(g[0].eq)} · ${fmtDate(g[0].r.date)} · ${esc(g[0].r.place || '')}</h2>
        <p class="hint">${esc(g[0].cname || '')} · ${fmt(hrs)} ساعة${mixed ? ' · <b style="color:#b45309">وردية مختلفة في نفس اليوم</b>' : ''}</p>
        ${g.map(z => rowHTML(z.r)).join('')}</div>`;
    }).join('') : ''}
    ${soloRet.length ? `<div class="card"><h2>مرتجع من الحسابات/التشغيل</h2><p class="hint">التقرير ده رجع لك لوحده بعد ما اتحل التكرار — اعتمده أو عدّله.</p>${soloRet.map(r => rowHTML(r)).join('')}</div>` : ''}
    ${(groups.length + soloRet.length) ? '' : '<div class="card"><div class="empty">مفيش تقارير مكررة عندك. 👌</div></div>'}`;
  $$('[data-empopen]').forEach(b => b.onclick = (e) => { e.stopPropagation(); openReport(b.dataset.empopen); });
  $$('[data-rep]').forEach(n => n.onclick = (e) => { if (e.target.closest('button')) return; openReport(n.dataset.rep); });
  $$('[data-empdel]').forEach(b => b.onclick = (e) => {
    e.stopPropagation();
    const r = (S.reports || []).find(x => x.id === b.dataset.empdel);
    modal(`<h3>حذف التقرير المكرر ${fmtSeq(r ? r.seq : 0)}</h3><p class="hint">التقرير هيتلغي ويشيله من قايمة تقاريرك، ومش هيروح للحسابات ولا التشغيل. الحركة بتتسجل باسمك.</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button><button class="btn small danger" id="empDelGo">أيوه، احذفه</button></div>`);
    $('#empDelGo').onclick = async () => {
      try { await api.call('POST', '/api/dup-action', { action: 'self-delete', ids: [b.dataset.empdel] }); closeModal(); toast('اتحذف التقرير المكرر'); await api.refresh(); renderEmpDups(); }
      catch (err) { toast(err.message || 'حصل خطأ'); }
    };
  });
  $$('[data-empkeep]').forEach(b => b.onclick = (e) => {
    e.stopPropagation();
    const r = (S.reports || []).find(x => x.id === b.dataset.empkeep); if (!r) return;
    const grp = groups.find(g => g.some(z => z.r.id === r.id)) || [{ r }];
    const ids = grp.map(z => z.r.id);
    const others = ids.filter(x => x !== r.id).length;
    modal(`<h3>اعتماد التقرير ${fmtSeq(r.seq)}</h3><p>${others ? `التقرير ده هيفضل، و${others} تقرير مكرر معاه هيتلغى أوتوماتيك.` : 'التقرير ده هيتحفظ كتقريرك المعتمد في المجموعة.'}${r.status === 'dup_returned' ? ' وهيرجع «بانتظار الاعتماد» للتشغيل.' : ''} متأكد؟</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button><button class="btn small gold" id="empKeepGo">أيوه، اعتمده</button></div>`);
    $('#empKeepGo').onclick = async () => {
      try { await api.call('POST', '/api/dup-action', { action: 'emp-keep', ids, keepId: r.id }); closeModal(); toast(others ? `اتعتمد التقرير، واتلغى ${others} تقرير مكرر` : 'اتعتمد التقرير'); await api.refresh(); renderEmpDups(); }
      catch (err) { toast(err.message || 'حصل خطأ'); }
    };
  });
}

/* ================= form ================= */
/* ================= اقتراحات ذكية من تاريخ الموظف (محلية، من تقاريره المحفوظة على السيرفر) ================= */
function empHist() {
  const src = S.reports || [];
  if (empHist._k === src && empHist._n === src.length) return empHist._v;
  const mine = src.filter(r => r.status !== 'canceled').slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || b.seq - a.seq);
  const bump = (m, v, idx) => { const e = m.get(v) || { v, n: 0, idx }; e.n++; if (idx < e.idx) e.idx = idx; m.set(v, e); };
  const rank = (m) => [...m.values()].sort((a, b) => b.n - a.n || a.idx - b.idx).map(e => e.v);
  const F = { place: new Map(), client: new Map(), cargo: new Map(), supervisor: new Map() };
  const ct = new Map(), allTypes = new Map(), allCodes = new Map();
  mine.forEach((r, idx) => {
    for (const f of Object.keys(F)) { const v = String(r[f] || '').trim(); if (v) bump(F[f], v, idx); }
    for (const c of (r.contractors || [])) {
      const nm = String(c.name || '').trim(); if (!nm) continue;
      const ck = normName(nm);
      if (!ct.has(ck)) ct.set(ck, { name: nm, n: 0, rows: null, types: new Map(), codes: new Map() });
      const e = ct.get(ck); e.n++;
      const rows = [];
      for (const x of (c.rows || [])) {
        const type = String(x.type || '').trim(), code = nzCode(x.code);
        if (type) { bump(e.types, type, idx); bump(allTypes, type, idx); }
        if (code) { bump(e.codes, code, idx); bump(allCodes, code, idx); }
        if (type || code) rows.push({ type, model: String(x.model || '').trim(), code });
      }
      if (!e.rows && rows.length) e.rows = rows;
    }
  });
  const v = { last: mine[0] || null, F: Object.fromEntries(Object.entries(F).map(([k, m]) => [k, rank(m)])), ct, allTypes: rank(allTypes), allCodes: rank(allCodes), rank };
  empHist._k = src; empHist._n = src.length; empHist._v = v;
  return v;
}
function sgChip(attrs, txt) { return `<button type="button" class="pill" ${attrs} style="border:1px solid #cfd8e3;background:#fff;cursor:pointer;font-family:inherit">${esc(txt)}</button>`; }
const SG_LABEL = { place: 'المكان', client: 'العميل', cargo: 'البضاعة', supervisor: 'المشرف' };
function sgTopBar() {
  if (S.role !== 'employee') return '';
  const h = empHist(), l = h.last; if (!l) return '';
  const d = S.draft || {};
  const chips = Object.keys(SG_LABEL).filter(k => String(l[k] || '').trim() && String(l[k]).trim() !== String(d[k] || '').trim()).map(k => sgChip(`data-sg="${k}" data-v="${esc(String(l[k]).trim())}"`, SG_LABEL[k] + ': ' + String(l[k]).trim()));
  if (!chips.length) return '';
  return `<div id="sgTop" style="margin:0 0 10px"><div class="hint" style="margin-bottom:6px">اقتراح من آخر تقرير ليك (دوس عشان تملى الخانة):</div><div style="display:flex;flex-wrap:wrap;gap:6px">${chips.join('')}</div></div>`;
}
function sgEqBar(ci) {
  if (S.role !== 'employee' || !S.draft || !S.draft.contractors[ci]) return '';
  const e = empHist().ct.get(normName((S.draft.contractors[ci].name || '').trim()));
  if (!e || !e.rows || !e.rows.length) return '';
  const have = new Set(S.draft.contractors[ci].rows.map(x => normName(x.type || '') + '|' + nzCode(x.code).toLowerCase()));
  const todo = e.rows.map((x, j) => ({ x, j })).filter(o => !have.has(normName(o.x.type) + '|' + o.x.code.toLowerCase()));
  if (!todo.length) return '';
  return `<div class="hint" style="margin-bottom:6px">معدات آخر تقرير للمقاول ده (دوس تضيفها):</div><div style="display:flex;flex-wrap:wrap;gap:6px">${todo.map(o => sgChip(`data-sgeq="${ci}:${o.j}"`, (o.x.type || '—') + (o.x.code ? ' · كود ' + o.x.code : ''))).join('')}${todo.length > 1 ? sgChip(`data-sgeqall="${ci}"`, 'ضيف الكل') : ''}</div>`;
}
function sgApplyEq(ci, js) {
  const e = empHist().ct.get(normName((S.draft.contractors[ci].name || '').trim())); if (!e || !e.rows) return;
  const c = S.draft.contractors[ci];
  for (const j of js) {
    const x = e.rows[j]; if (!x) continue;
    let row = c.rows.find(q => !String(q.type || '').trim() && !nzCode(q.code) && !String(q.start || '').trim() && !String(q.end || '').trim());
    if (!row) { row = newRow(); c.rows.push(row); }
    row.type = x.type; row.model = x.model; row.code = x.code;
  }
}
function wireSg(root) {
  (root || view).querySelectorAll('[data-sg]').forEach(b => b.onclick = () => {
    const k = b.dataset.sg, v = b.dataset.v; if (!S.draft) return;
    S.draft[k] = v; const inp = view.querySelector(`[data-k="${k}"]`); if (inp) inp.value = v; b.remove();
    const top = $('#sgTop'); if (top && !top.querySelector('[data-sg]')) top.remove();
  });
  (root || view).querySelectorAll('[data-sgeq]').forEach(b => b.onclick = () => { const [ci, j] = b.dataset.sgeq.split(':').map(Number); sgApplyEq(ci, [j]); const y = window.scrollY; renderForm(); window.scrollTo(0, y); });
  (root || view).querySelectorAll('[data-sgeqall]').forEach(b => b.onclick = () => { const ci = +b.dataset.sgeqall; const e = empHist().ct.get(normName((S.draft.contractors[ci].name || '').trim())); if (!e) return; sgApplyEq(ci, e.rows.map((_, j) => j)); const y = window.scrollY; renderForm(); window.scrollTo(0, y); });
}
const dlOpts = (arr) => arr.slice(0, 40).map(v => `<option value="${esc(v)}">`).join('');

function renderForm() {
  if (S.role !== 'employee' && !(S.draft && (S.draft.reviewEdit || S.draft.opsEdit))) {
    view.innerHTML = `<div class="card"><h2>التقارير بتتكتب من الموظف</h2>
      <p class="hint">إنت داخل كـ${ROLES[S.role].label}. روح لتاب «التقارير» تشوف اللي وصل.</p></div>`;
    return;
  }
  if (!S.draft) S.draft = newDraft();
  const d = S.draft;
  view.innerHTML = `
    ${d.editingId ? `<div class="card" style="border-inline-start:5px solid ${d.reviewEdit ? '#b8860b' : d.opsEdit ? '#0d2b45' : '#b8860b'}"><b>${d.reviewEdit ? 'مراجعة التقرير الملغي رقم ' : d.opsEdit ? 'تعديل التقرير رقم ' : d.editingStatus === 'draft' ? 'تعديل التقرير رقم ' : 'تعديل التقرير الراجع رقم '}${fmtSeq(d.editingSeq)}${d.opsEdit ? ' (إدارة التشغيل)' : ''}</b>${d.reviewEdit ? `<div class="hint" style="margin-top:4px;color:#92400e">الحسابات لغته بسبب: ${esc(d.reviewReason || '—')}. عدّل اللي محتاج تعديل وبعدها احفظ — التقرير هيرجع معتمد على طول وتوصل للحسابات نسخة.</div>` : d.opsEdit ? '<div class="hint" style="margin-top:4px;color:#0d2b45">التقرير هيفضل بانتظار الاعتماد بعد الحفظ — راجعه واضغط «اعتماد» لما يكون تمام. التعديل بيتسجل في سجل الحركات باسمك.</div>' : d.editingStatus === 'draft' ? '' : `<div class="hint" style="margin-top:4px;color:#92400e">راجع من التشغيل — محتاج تعديل: ${esc(d.rejectReason || '—')}</div>`}
      <button class="btn ghost small" id="cancelEdit" style="margin-top:8px">إلغاء التعديل</button></div>` : ''}
    <div class="card">
      <h2><span class="n">١</span> بيانات التقرير</h2>
      ${sgTopBar()}
      <div class="grid">
        <div class="field"><label>التاريخ</label><input type="date" data-k="date" value="${esc(d.date)}"></div>
        <div class="field" data-fk="shift"><label>الوردية</label>
          <div class="seg">
            <button data-shift="day" class="${d.shift === 'day' ? 'on' : ''}">نهاري</button>
            <button data-shift="night" class="${d.shift === 'night' ? 'on' : ''}">ليلي</button>
          </div>
        </div>
        <div class="field"><label>اسم الباخرة / مكان العمل</label><input data-k="place" list="dlPlace" value="${esc(d.place)}" placeholder="مثال: رصيف ٤ – الباخرة ..."><datalist id="dlPlace">${Array.from(new Set((S.reports || []).map(r => String(r.place || '').trim()).filter(Boolean))).map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
        <div class="field"><label>العميل</label><input data-k="client" list="dlClient" autocomplete="off" value="${esc(d.client)}" placeholder="اسم العميل"><datalist id="dlClient">${dlOpts(S.role === 'employee' ? empHist().F.client : [])}</datalist></div>
        <div class="field"><label>نوع البضاعة</label><input data-k="cargo" list="dlCargo" autocomplete="off" value="${esc(d.cargo)}" placeholder="خردة / حبوب / يوريا..."><datalist id="dlCargo">${dlOpts(S.role === 'employee' ? empHist().F.cargo : [])}</datalist></div>
        <div class="field"><label>مشرف الوردية</label><input data-k="supervisor" list="dlSup" autocomplete="off" value="${esc(d.supervisor)}" placeholder="اسم المشرف"><datalist id="dlSup">${dlOpts(S.role === 'employee' ? empHist().F.supervisor : [])}</datalist></div>
        <div class="field"><label>عدد المعدات</label><input data-k="equipCount" value="${esc(d.equipCount || '')}" placeholder="مثال: ٥ حفارات"></div>
      </div>
    </div>

    <div class="card">
      <h2><span class="n">٢</span> المقاولين والمعدات</h2>
      <p class="hint" style="margin:-4px 0 10px">المقاول وعدد معداته في قسم لوحده، وتحته جدول المعدات.</p>
      ${d.contractors.map((c, ci) => contractorCard(c, ci)).join('')}
      ${(!d.editingId || d.editingStatus === 'draft') && d.contractors.length < 2 ? '<button class="btn ghost small" id="addContractor" style="width:100%">+ مقاول تاني (تقرير جديد)</button><div class="hint" style="margin-top:6px">بيحفظ التقرير ده، ويفتح تقرير جديد للمقاول التاني بنفس البيانات العامة والتوقيع.</div>' : ''}
    </div>

    <div class="card">
      <h2><span class="n">٣</span> ملاحظات وبيانات الموظف</h2>
      <div class="field"><label>ملاحظات عامة</label>
        <textarea data-k="notes" placeholder="مثال: اللودر انتظر طول الوردية، سبب الخصم...">${esc(d.notes)}</textarea>
      </div>
      <div class="grid" style="margin-top:10px">
        <div class="field"><label>اسم الموظف</label><input data-k="employeeName" value="${esc(d.employeeName)}"></div>
        <div class="field"><label>رقم التليفون</label><input data-k="employeePhone" inputmode="tel" value="${esc(d.employeePhone)}"></div>
      </div>
      <div class="field" data-fk="signature" style="margin-top:10px">
        <label>التوقيع (بصباعك، باللون الأحمر)</label>
        <div class="sigwrap">
          <canvas id="sig"></canvas>
          <button class="btn ghost small clear" id="clearSig">مسح</button>
        </div>
      </div>
    </div>

    <div class="bar">
      <button class="btn gold" id="submitBtn">مراجعة التقرير</button>
      ${(S.role === 'employee' && (!d.editingId || d.editingStatus === 'draft')) ? '<button class="btn ghost" id="draftBtn" style="flex:0 0 auto">حفظ كمسودة</button>' : ''}
    </div>`;

  paintErrs();
  const recalc = () => {
    const rows = d.contractors.flatMap(c => c.rows);
    let w = 0, h = 0;
    rows.forEach(r => { const c = rowCalc(r); w += c.work; h += c.wait; });
    const st = $('#sumTxt'); if (st) st.textContent = `${fmt(w)} · ${fmt(h)}`;
  };
  recalc();
  $$('[data-shift]').forEach(b => b.onclick = () => { d.shift = b.dataset.shift; if (S.formErrs) S.formErrs = S.formErrs.filter(x => x !== 'shift'); renderForm(); });
  if ($('#addContractor')) $('#addContractor').onclick = () => submitReport(true);
  $$('[data-addrow]').forEach(b => b.onclick = () => {
    const ci = +b.dataset.addrow;
    const rows = d.contractors[ci].rows;
    const last = rows[rows.length - 1];
    const r = newRow();
    if (last) { r.type = last.type; }
    rows.push(r); renderForm();
  });
  $$('[data-delrow]').forEach(b => b.onclick = () => {
    const [ci, ri] = b.dataset.delrow.split(':').map(Number);
    const rows = d.contractors[ci].rows;
    if (rows.length === 1) { toast('التقرير لازم يكون فيه معدة واحدة على الأقل'); return; }
    rows.splice(ri, 1); renderForm();
  });
  $$('[data-delc]').forEach(b => b.onclick = () => {
    if (d.contractors.length === 1) { toast('لازم مقاول واحد على الأقل'); return; }
    d.contractors.splice(+b.dataset.delc, 1); renderForm();
  });
  wireSg();
  initSig();
  $('#submitBtn').onclick = reviewReport;
  if ($('#draftBtn')) $('#draftBtn').onclick = () => submitReport(false, true);
  if ($('#cancelEdit')) $('#cancelEdit').onclick = () => { const was = S.draft.editingStatus, rev = S.draft.reviewEdit; S.draft = newDraft(); S.tab = rev ? 'revw' : (was === 'draft' ? 'mine' : 'rejected'); renderChrome(); render(); };
}

function contractorCard(c, ci) {
  return `
    <div class="eq">
      <div class="head">
        <span class="idx">مقاول ${ci + 1}</span>
        ${ci > 0 ? `<button class="del" data-delc="${ci}">حذف المقاول</button>` : ''}
      </div>
      <div class="field"><label>اسم المقاول</label><input data-k="c.${ci}.name" list="dlContr" value="${esc(c.name)}" placeholder="اسم المقاول"><datalist id="dlContr">${contractorsAll().map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
      <div id="sgEq${ci}" style="margin:6px 0">${sgEqBar(ci)}</div>
      <div style="height:8px"></div>
      ${c.rows.map((r, ri) => equipmentCard(r, ci, ri)).join('')}
      <button class="btn ghost small" data-addrow="${ci}" style="width:100%">+ إضافة معدة</button>
    </div>`;
}

function sgCodes(ci) { if (S.role !== 'employee') return ''; const e = empHist().ct.get(normName(((S.draft.contractors[ci] || {}).name || '').trim())); const arr = [...(e ? e.codes.size ? empHist().rank(e.codes) : [] : []), ...empHist().allCodes]; return dlOpts([...new Set(arr)]); }
function sgTypes(ci) { if (S.role !== 'employee') return ''; const e = empHist().ct.get(normName(((S.draft.contractors[ci] || {}).name || '').trim())); const arr = [...(e && e.types.size ? empHist().rank(e.types) : []), ...empHist().allTypes]; return dlOpts([...new Set(arr)]); }
function equipmentCard(r, ci, ri) {
  const regs = (S.equipment || []).filter(e => normName(e.contractor) === normName((S.draft.contractors[ci].name || '').trim()));
  const h = rowCalc(r, undefined);
  return `
    <div class="eq" style="background:#fff">
      <div class="head"><span class="idx">معدة ${ri + 1}</span><button class="del" data-delrow="${ci}:${ri}">حذف</button></div>
      <div class="grid">
        ${regs.length ? `<div class="field" style="grid-column:1/-1"><label>المعدة (من معدات المقاول)</label>
          <select data-k="c.${ci}.r.${ri}.eqId"><option value="">— معدة غير مسجلة (اكتب يدوي) —</option>${regs.map(e => `<option value="${esc(e.id)}" ${r.eqId === e.id ? 'selected' : ''}>${esc(e.name)}${e.type && e.type !== e.name ? ' · ' + esc(e.type) : ''}${e.code ? ' · ' + esc(e.code) : ''}</option>`).join('')}</select></div>` : ''}
        ${r.eqId && eqOf(r.eqId) ? `<div class="hint" style="grid-column:1/-1">المعدة: <b>${esc(r.type)}</b> · ${esc(r.model || '')}</div>` : `<div class="field"><label>المعدة</label><input data-k="c.${ci}.r.${ri}.type" list="dlTy${ci}" autocomplete="off" value="${esc(r.type)}" placeholder="مثال: حفار كوماتسو 200"><datalist id="dlTy${ci}">${sgTypes(ci)}</datalist></div>
      `}
        <div class="field"><label>كود المعدة</label><input data-k="c.${ci}.r.${ri}.code" list="dlCd${ci}" autocomplete="off" value="${esc(r.code)}" placeholder="مثال: 10"><datalist id="dlCd${ci}">${sgCodes(ci)}</datalist></div>
        <div class="field" style="grid-column:1/-1"><label style="display:flex;align-items:center;gap:8px;font-weight:700;cursor:pointer;background:#fff8e6;border:1px solid #f0c36d;border-radius:12px;padding:10px"><input type="checkbox" data-k="c.${ci}.r.${ri}.noDriver" ${r.noDriver ? 'checked' : ''} style="width:20px;height:20px;flex:0 0 auto;margin:0"> <span>انتظار بدون سائق — المعدة ماشتغلتش: بتتحسب بسعر «بدون سائق» مبلغ مقطوع مرة واحدة من غير أي ساعات، وبتنزل في كشف حساب المقاول والتقفيل زي أي تقرير ومكتوب عليها «بدون سائق»</span></label></div>
        ${r.noDriver ? '' : `
        <div class="field"><label>بداية التشغيل</label><input data-k="c.${ci}.r.${ri}.start" value="${esc(r.start)}" placeholder="مثال: ٨ ص"></div>
        <div class="field"><label>نهاية التشغيل</label><input data-k="c.${ci}.r.${ri}.end" value="${esc(r.end)}" placeholder="مثال: ٧ م"></div>
        <div class="field"><label>ساعات الانتظار</label><input inputmode="decimal" data-k="c.${ci}.r.${ri}.wait" value="${esc(r.wait)}" placeholder="0"></div>
        <div class="field"><label>خصم ساعات</label><input inputmode="decimal" data-k="c.${ci}.r.${ri}.discH" value="${esc(r.discH)}" placeholder="0"></div>
        <div class="field"><label>خصم نقدي (جنيه)</label><input inputmode="decimal" data-k="c.${ci}.r.${ri}.discCash" value="${esc(r.discCash)}" placeholder="0"></div>
        <div class="field"><label>التوقف (ساعة)</label><input inputmode="decimal" data-k="c.${ci}.r.${ri}.stop" value="${esc(r.stop)}" placeholder="0"></div>
        <div class="field"><label>ملاحظة المعدة</label><input data-k="c.${ci}.r.${ri}.note" value="${esc(r.note)}" placeholder="اختياري"></div>`}
      </div>
      <div class="tot">${r.noDriver ? '' : `<span class="pill">صافي ساعات العمل: <b>${fmt(h.work)}</b></span>${(r.start||r.end)&&(parseTime(r.start)==null||parseTime(r.end)==null)?'<span class="pill" style="color:#b91c1c">اكتب الوقت زي: ٨ ص أو ٧ م</span>':''}<span class="pill">الانتظار: <b>${fmt(h.wait)}</b></span>`}</div>
    </div>`;
}

function onFormInput(e) {
  const t = e.target;
  const k = t.dataset.k;
  if (!k) return;
  if (S.formErrs) {
    clearErr(k);
    const md = k.match(/^(c\.\d+\.r\.\d+)\.noDriver$/);
    if (md && t.checked) { clearErr(md[1] + '.start'); clearErr(md[1] + '.end'); }
  }
  const path = k.split('.').map(p => p === 'r' ? 'rows' : p === 'c' ? 'contractors' : p).join('.');
  setPath(S.draft, path, t.type === 'checkbox' ? t.checked : t.value);
  const mn = k.match(/^c\.(\d+)\.name$/);
  if (mn) { const box = document.getElementById('sgEq' + mn[1]); if (box) { box.innerHTML = sgEqBar(+mn[1]); wireSg(box); } }
  const mm = k.match(/^c\.(\d+)\.r\.(\d+)\./);
  if (mm && t.closest('.eq')) {
    const r = S.draft.contractors[+mm[1]].rows[+mm[2]], c = rowCalc(r), box = t.closest('.eq');
    const bad = (r.start || r.end) && (parseTime(r.start) == null || parseTime(r.end) == null);
    const tot = box.querySelector('.tot');
    if (tot) tot.innerHTML = `<span class="pill">صافي ساعات العمل: <b>${fmt(c.work)}</b></span><span class="pill">الانتظار: <b>${fmt(c.wait)}</b></span>` + (bad ? '<span class="pill" style="color:#b91c1c">اكتب الوقت زي: ٨ ص أو ٧ م</span>' : '');
  }
  if (/\.noDriver$/.test(k)) {
    const mm2 = k.match(/^c\.(\d+)\.r\.(\d+)\./);
    if (mm2 && t.checked) { const rr = S.draft.contractors[+mm2[1]].rows[+mm2[2]]; if (!(rr.note || '').trim()) rr.note = 'انتظار بدون سائق'; }
    const y = window.scrollY; render(); window.scrollTo(0, y);
  }
  const meq = k.match(/^c\.(\d+)\.r\.(\d+)\.(type|model|code)$/);
  if (meq) {
    const ci = +meq[1], ri = +meq[2];
    const row = S.draft.contractors[ci] && S.draft.contractors[ci].rows[ri];
    const cname = (S.draft.contractors[ci] && S.draft.contractors[ci].name || '').trim();
    if (row && !row.eqId) {
      const hit = resolveEqFor(cname, row);
      if (hit) {
        row.eqId = hit.id;
        if (!String(row.code || '').trim() && hit.code) row.code = hit.code;
        const sel = document.querySelector(`select[data-k="c.${ci}.r.${ri}.eqId"]`);
        if (sel) sel.value = hit.id;
      }
    }
  }
  if (/\.eqId$/.test(k)) {
    const e = eqOf(t.value), base = path.replace(/eqId$/, '');
    setPath(S.draft, base + 'type', e ? e.type || '' : ''); setPath(S.draft, base + 'model', e && e.name !== e.type ? e.name : ''); if (e && e.code) setPath(S.draft, base + 'code', e.code);
    const y = window.scrollY; render(); window.scrollTo(0, y);
  }
}

/* ================= signature ================= */
function initSig() {
  const cv = $('#sig');
  if (!cv) return;
  const rect = cv.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.max(300, rect.width) * dpr;
  cv.height = 130 * dpr;
  cv.style.width = '100%';
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#c0392b';
  if (S.draft.signature) {
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0, rect.width, 130);
    img.src = S.draft.signature;
  }
  let drawing = false;
  const pt = (e) => { const r = cv.getBoundingClientRect(); const p = e.touches ? e.touches[0] : e; return { x: p.clientX - r.left, y: p.clientY - r.top }; };
  const down = (e) => { drawing = true; const p = pt(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); e.preventDefault(); };
  const move = (e) => { if (!drawing) return; const p = pt(e); ctx.lineTo(p.x, p.y); ctx.stroke(); e.preventDefault(); };
  const up = () => {
    if (!drawing) return;
    drawing = false;
    const off = document.createElement('canvas');
    off.width = 420; off.height = Math.round(420 * 130 / Math.max(300, rect.width));
    const octx = off.getContext('2d');
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, off.width, off.height);
    octx.drawImage(cv, 0, 0, off.width, off.height);
    S.draft.signature = off.toDataURL('image/jpeg', 0.6);
    if (S.formErrs) clearErr('signature');
  };
  cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  $('#clearSig').onclick = () => { ctx.clearRect(0, 0, cv.width, cv.height); S.draft.signature = ''; };
}

/* ================= review before submit ================= */
function detectShift(contractors, fallback) {
  const t = String((((contractors || []).flatMap(c => c.rows || []).find(r => String(r.start || '').trim()) || {}).start) || '')
    .replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
  const m = t.match(/(\d{1,2})/);
  if (!m) return fallback;
  let h = parseInt(m[1], 10);
  if (h > 24) return fallback;
  const pm = /م|pm/i.test(t), am = /ص|am/i.test(t);
  if (pm && h < 12) h += 12; else if (am && h === 12) h = 0;
  return (h >= 8 && h < 20) ? 'day' : 'night';
}
function validateDraft(d) {
  if (!d.contractors.some(c => c.name.trim())) return 'اكتب اسم المقاول';
  const rows = d.contractors.flatMap(c => c.rows.map(r => ({ ...r, work: rowCalc(r).work })));
  const filled = r => [r.type, r.code, r.start, r.end, r.stop, r.wait, r.discH, r.discCash, r.note].some(v => String(v ?? '').trim() !== '');
  const allRows = d.contractors.flatMap(c => c.rows);
  if (allRows.some(r => filled(r) && !String(r.type ?? '').trim())) return 'في معدة من غير نوع. اكتب نوع كل معدة';
  if (allRows.some(r => filled(r) && !String(r.code ?? '').trim())) return 'كود المعدة ناقص. لو المعدة مالهاش كود اكتب 0';
  if (!allRows.some(r => String(r.type ?? '').trim())) return 'ضيف معدة واحدة على الأقل';
  if (!d.employeeName.trim()) return 'اكتب اسم الموظف';
  if (!d.signature) return 'التوقيع مطلوب';
  return null;
}
/* ================= إلزامية بيانات التقرير: كل حاجة مطلوبة ما عدا «مشرف الوردية» ================= */
function fullErrs(d) {
  const out = [];
  const add = (k, label) => out.push({ k, label });
  if (!String(d.date || '').trim()) add('date', 'التاريخ');
  if (!d.shift) add('shift', 'الوردية');
  if (!String(d.place || '').trim()) add('place', 'اسم الباخرة / مكان العمل');
  if (!String(d.client || '').trim()) add('client', 'العميل');
  if (!String(d.cargo || '').trim()) add('cargo', 'نوع البضاعة');
  if (!String(d.equipCount || '').trim()) add('equipCount', 'عدد المعدات');
  (d.contractors || []).forEach((c, ci) => {
    if (!String(c.name || '').trim()) add(`c.${ci}.name`, `اسم المقاول ${ci + 1}`);
    (c.rows || []).forEach((r, ri) => {
      const tag = `مقاول ${ci + 1} · معدة ${ri + 1}`;
      if (!String(r.type || '').trim()) add(`c.${ci}.r.${ri}.type`, `نوع المعدة (${tag})`);
      if (!String(r.code || '').trim()) add(`c.${ci}.r.${ri}.code`, `كود المعدة (${tag})`);
      if (!r.noDriver) {
        if (!String(r.start || '').trim()) add(`c.${ci}.r.${ri}.start`, `بداية التشغيل (${tag})`);
        if (!String(r.end || '').trim()) add(`c.${ci}.r.${ri}.end`, `نهاية التشغيل (${tag})`);
      }
    });
  });
  if (!String(d.employeeName || '').trim()) add('employeeName', 'اسم الموظف');
  if (!d.signature) add('signature', 'التوقيع');
  return out;
}
function repToDraft(r) {
  return {
    date: r.date, shift: r.shift, place: r.place, client: r.client, cargo: r.cargo, equipCount: r.equipCount || '',
    contractors: (r.contractors || []).map(c => ({ name: c.name, rows: (c.rows || []).map(x => ({ ...x })) })),
    employeeName: (r.employee || {}).name || '', signature: r.signature || ''
  };
}
function showErrs(errs) {
  S.formErrs = errs.map(e => e.k); S.scrollErr = true;
  if (S.tab !== 'new') { S.tab = 'new'; renderChrome(); }
  render();
  toast(`فيه ${errs.length} خانة ناقصة — الخانات المتعلمة بالأحمر مطلوبة`, 4500);
}
function clearErr(k) {
  if (!S.formErrs) return;
  const i = S.formErrs.indexOf(k); if (i < 0) return;
  S.formErrs.splice(i, 1);
  const el = view.querySelector(`[data-k="${k}"]`) || view.querySelector(`[data-fk="${k}"]`);
  if (el) { const fld = el.closest('.field') || el.closest('.sigwrap') || el; fld.classList.remove('miss'); const m = fld.querySelector('.missmsg'); if (m) m.remove(); }
  if (!S.formErrs.length) { S.formErrs = null; const b = view.querySelector('.missbar'); if (b) b.remove(); }
  else { const n = view.querySelector('.missbar b'); if (n) n.textContent = `${S.formErrs.length} خانة ناقصة`; }
}
function paintErrs() {
  const ks = S.formErrs || [];
  if (!ks.length) return;
  const hits = [];
  ks.forEach(k => {
    const el = view.querySelector(`[data-k="${k}"]`) || view.querySelector(`[data-fk="${k}"]`);
    if (!el) return;
    const fld = el.closest('.field') || el.closest('.sigwrap') || el;
    fld.classList.add('miss');
    if (!fld.querySelector('.missmsg')) { const m = document.createElement('div'); m.className = 'missmsg'; m.textContent = 'الخانة دي مطلوبة'; fld.appendChild(m); }
    hits.push(fld);
  });
  const banner = document.createElement('div');
  banner.className = 'card missbar';
  banner.innerHTML = `<b>${ks.length} خانة ناقصة</b><div class="hint" style="margin-top:4px">كل بيانات التقرير مطلوبة ما عدا «مشرف الوردية». كمّل الخانات المتعلمة بالأحمر وبعدها سلّم التقرير.</div>`;
  view.insertBefore(banner, view.firstChild);
  if (S.scrollErr) {
    S.scrollErr = false;
    if (hits[0]) { const y = hits[0].getBoundingClientRect().top + window.scrollY - 80; window.scrollTo(0, Math.max(0, y)); }
  }
}

function reviewReport() {
  const d = S.draft;
  const errs = fullErrs(d); if (errs.length) { showErrs(errs); return; }
  const err = validateDraft(d); if (err) { toast(err); return; }
  S.formErrs = null;
  const rep = {
    seq: d.editingSeq || '—', date: d.date, shift: d.shift, shiftStart: '', shiftEnd: '', place: d.place, client: d.client, cargo: d.cargo, equipCount: (d.equipCount || '').trim(),
    supervisor: d.supervisor, notes: d.notes,
    employee: { name: d.employeeName, phone: d.employeePhone },
    contractors: d.contractors.map(c => ({ name: c.name, rows: c.rows.map(r => ({ ...r, work: rowCalc(r).work })) })),
    signature: d.signature, status: 'submitted'
  };
  rep.totals = totalsOf(rep);
  view.innerHTML = `
    <div class="card noprint">
      <b>راجع التقرير قبل التسليم</b>
      <div class="hint" style="margin-top:4px">ده شكل التقرير زي ما هيتطبع. لو في حاجة غلط ارجع عدّل.</div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn ghost" id="revEdit" style="flex:1">تعديل التقرير</button>
        <button class="btn gold" id="submitBtn" style="flex:1">${d.opsEdit ? 'حفظ التعديل' : d.reviewEdit ? 'حفظ التعديل (يرجع معتمد)' : d.editingId && d.editingStatus !== 'draft' ? 'إعادة الإرسال للتشغيل' : (d.editingStatus === 'draft' ? 'حفظ التعديل' : 'تسليم التقرير')}</button>
      </div>
    </div>
    ${sheetHTML(rep, 'ops')}`;
  window.scrollTo(0, 0);
  $('#revEdit').onclick = () => { renderForm(); window.scrollTo(0, 0); };
  $('#submitBtn').onclick = submitReport;
}

/* ================= submit ================= */
async function submitReport(andNext, draftOnly) {
  const d = S.draft;
  const rows = d.contractors.flatMap(c => c.rows.map(r => ({ ...r, work: rowCalc(r).work })));
  const errs = fullErrs(d); if (!draftOnly && errs.length) { showErrs(errs); return; }
  const err = validateDraft(d); if (err) { toast(err); return; }
  S.formErrs = null;

  const dup = d.editingId ? null : S.reports.find(r => r.status !== 'canceled' && r.date === d.date && r.shift === d.shift
    && (r.contractors || []).some(c => normName(c.name) === normName(d.contractors[0].name))
    && normName(r.employee?.name) === normName(d.employeeName));
  if (dup) {
    const ok = await confirmBox(`في تقرير تاني بنفس اليوم والوردية والمقاول (رقم ${fmtSeq(dup.seq)}). تحب تكمل؟`);
    if (!ok) return;
  }

  const btn = $('#submitBtn');
  btn.disabled = true; btn.textContent = 'بيتسلم…';
  try {
    const seq = d.editingId ? d.editingSeq : await api.nextSeq();
    const rep = {
      seq, date: d.date, shift: detectShift(d.contractors, d.shift), shiftStart: (d.shiftStart || '').trim(), shiftEnd: (d.shiftEnd || '').trim(), place: d.place, client: d.client, cargo: d.cargo, equipCount: (d.equipCount || '').trim(),
      supervisor: d.supervisor, notes: d.notes,
      employee: { name: d.employeeName, phone: d.employeePhone },
      contractors: d.contractors.map(c => ({ name: c.name, rows: c.rows.map(r => ({ ...r, work: rowCalc(r).work })) })),
      signature: d.signature, status: 'submitted', createdBy: api.uid
    };
    rep.totals = totalsOf(rep);
    if (d.reviewEdit) {
      const { seq: _rs, createdBy: _rc, status: _rst, ...patch } = rep;
      await api.review({ action: 'ops-edit', id: d.editingId, patch, reason: d.reviewReason || '' });
      S.draft = newDraft(); S.tab = 'revw';
      modal(`<h3>اتعدّل التقرير رقم ${fmtSeq(seq)} ✅</h3>
        <p>التقرير رجع معتمد على طول (مفيش اعتماد تاني)، ووصلت للحسابات نسخة بالمراجعة. الحركة متسجلة باسمك في سجل الحركات.</p>
        <div class="acts"><button class="btn small ghost" onclick="__closeModal()">تم</button></div>`);
      renderChrome(); render(); window.scrollTo(0, 0);
      return;
    }
    const asDraft = api.mode === 'server' && S.role === 'employee' && (!d.editingId || d.editingStatus === 'draft');
    if (d.opsEdit) {
      const { seq: _os, createdBy: _oc, status: _ost, ...patch } = rep;
      await api.updateReport(d.editingId, patch);
      S.draft = newDraft(); S.tab = 'list';
      modal(`<h3>اتحفظ التعديل على التقرير رقم ${fmtSeq(seq)} ✅</h3>
        <p>التقرير لسه بانتظار الاعتماد زي ما هو. راجعه من تاب «التقارير» واضغط «اعتماد» لما يكون تمام. التعديل متسجل باسمك في سجل الحركات.</p>
        <div class="acts"><button class="btn small ghost" onclick="__closeModal()">تم</button></div>`);
      renderChrome(); render(); window.scrollTo(0, 0);
      return;
    }
    if (asDraft) rep.status = 'draft';
    if (d.editingId) { const { seq: _s, createdBy: _c, ...fields } = rep; await api.updateReport(d.editingId, { ...fields, status: asDraft ? 'draft' : 'submitted' }); } else await api.addReport(rep);
    const wasEdit = !!d.editingId;
    if (andNext === true) {
      const nd = newDraft();
      Object.assign(nd, { date: d.date, shift: d.shift, shiftStart: d.shiftStart || '', shiftEnd: d.shiftEnd || '', place: d.place, client: d.client, cargo: d.cargo, supervisor: d.supervisor, employeeName: d.employeeName, employeePhone: d.employeePhone, signature: d.signature });
      S.draft = nd;
      toast(`اتحفظ التقرير رقم ${fmtSeq(seq)}. كمّل بالمقاول التاني`);
      if (asDraft) renderChrome();
      renderForm(); window.scrollTo(0, 0);
      return;
    }
    S.draft = newDraft();
    if (asDraft) S.tab = 'mine';
    modal(`<h3>${asDraft ? `اتحفظ التقرير رقم ${fmtSeq(seq)} ✅` : (wasEdit ? (d.reviewReturn ? `اتبعت التقرير رقم ${fmtSeq(seq)} ورجع معتمد على طول ✅` : `اتبعت التقرير رقم ${fmtSeq(seq)} تاني للتشغيل ✅`) : `اتسلم التقرير رقم ${fmtSeq(seq)} ✅`)}</h3>
      <p>${asDraft ? 'التقرير في «تقاريري» ولسه ما وصلش للتشغيل. تقدر تفتحه وتعدّل فيه، وهيتبعت لما تضغط «تقفيل الوردية».' : (d.reviewReturn ? 'التقرير ده كان راجع من المراجعة: رجع معتمد على طول من غير اعتماد تاني، ووصلت نسخة للحسابات وإدارة التشغيل.' : 'التقرير بقى في قاعدة البيانات المشتركة، وأي جهاز تاني بيفتح السيستم هيشوفه على طول.')}</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">تم</button>
      <button class="btn small gold" id="printNow">طباعة التقرير</button></div>`);
    $('#printNow').onclick = () => { closeModal(); printReport(rep); };
    if (asDraft) { renderChrome(); render(); } else renderForm();
  } catch (e) {
    console.error(e);
    toast('حصلت مشكلة في التسليم، جرب تاني');
    btn.disabled = false; btn.textContent = S.draft.editingId && S.draft.editingStatus !== 'draft' ? 'إعادة الإرسال للتشغيل' : 'تسليم التقرير';
  }
}
function confirmBox(msg) {
  return new Promise((res) => {
    modal(`<h3>تأكيد</h3><p>${esc(msg)}</p>
      <div class="acts"><button class="btn small ghost" id="no">رجوع</button><button class="btn small gold" id="yes">كمل</button></div>`);
    $('#yes').onclick = () => { closeModal(); res(true); };
    $('#no').onclick = () => { closeModal(); res(false); };
  });
}

/* ================= list ================= */
const monthOf = (r) => String((r && r.date) || '').slice(0, 7);
function closedList() { try { return JSON.parse(localStorage.getItem('eq_closed') || '[]'); } catch (e) { return []; } }
function isArchived(r) { return api.mode === 'server' ? !!r.archived : closedList().includes(monthOf(r)); }

/* ================= التقفيل الأسبوعي: أدوات ================= */
const isoD = (d) => { const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const CAIRO_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
const todayCairo = () => CAIRO_FMT.format(new Date());
/* الأسابيع جوه كل شهر: أول أسبوع من يوم 1 لحد الجمعة، وبعدها سبت-جمعة، وآخر أسبوع لحد آخر الشهر */
const weekOfDate = (dateISO) => {
  const [y, m, dd] = String(dateISO || '').split('-').map(Number);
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
  return { start: iso(start), end: iso(end), month: `${y}-${String(m).padStart(2, '0')}` };
};
const inRange = (r, from, to) => (!from || (r.date || '') >= from) && (!to || (r.date || '') <= to);
const ctName = (c) => ((c && c.name) || '').trim() || 'بدون اسم';
const onlyCt = (reps, name) => reps.map(r => ({ ...r, contractors: (r.contractors || []).filter(c => normName(ctName(c)) === normName(name)) })).filter(r => r.contractors.length);
const monthEnd = (m) => { const [y, mm] = String(m).split('-').map(Number); return isoD(new Date(y, mm, 0)); };
const periodLabel = (from, to) => from && to ? `من ${fmtDate(from)} لـ ${fmtDate(to)}` : from ? `من ${fmtDate(from)}` : to ? `لـ ${fmtDate(to)}` : 'كل الفترات';
const clNo = (cl) => 'CL-' + String(cl && cl.id || 0).padStart(4, '0');
async function ensureWeeks() {
  if (api.mode !== 'server') { S.weeks = S.weeks || { today: todayCairo(), closed: [], reopened: [] }; S.closings = S.closings || []; return; }
  try { S.weeks = await api.weekly(); } catch (e) { S.weeks = { today: todayCairo(), closed: [], reopened: [] }; }
  try { S.closings = await api.closings(); } catch (e) { S.closings = []; }
}
/* حالة الأسبوع: فتح يدوي يكسب، بعده قفل يدوي — مفيش قفل تلقائي */
const weekState = (w) => {
  const wk = (S.weeks || {});
  if ((wk.reopened || []).find(x => x.wk === w.start)) return { closed: false, reopened: true };
  const cl = (wk.closed || []).find(x => x.wk === w.start);
  if (cl) return { closed: true, manual: true, by: cl.closed_by, at: cl.closed_at };
  return { closed: false };
};
const ctNamesAll = () => {
  const s = new Set((S.contractors || []).map(c => String(c.name || c || '').trim()).filter(Boolean));
  (S.reports || []).forEach(r => (r.contractors || []).forEach(c => s.add(ctName(c))));
  return Array.from(s).sort((a, b) => a.localeCompare(b, 'ar'));
};
function visibleReports() {
  const all = (S.reports || []).filter(r => !r.dismissed && (S.role === 'employee' || !isArchived(r)) && (!r.weekClosed || (S.role === 'employee' && r.status === 'dup_returned')));
  if (S.role === 'employee') return all.filter(r => S.srv ? r.createdBy === S.srv.username : normName(r.employee?.name || '') === normName(S.me.name));
  if (S.role === 'contractor') return all.filter(r => (r.contractors || []).some(c => normName(c.name) === normName(S.me.contractor)));
  return all;
}
function statusBadge(s, r) {
  if (r && r.autoClosed) return `<span class="badge" style="background:#eef2ff;color:#3730a3" title="${r.autoClosedAt ? esc(new Date(r.autoClosedAt).toLocaleString('ar-EG')) : ''}">اتقفل أوتوماتيك</span>`;
  if (s === 'draft') return '<span class="badge">محفوظ · لسه ما اتبعتش</span>';
  if (s === 'confirmed') return '<span class="badge conf">معتمد</span>';
  if (s === 'canceled') return '<span class="badge canc">ملغي</span>';
  if (s === 'rejected') return '<span class="badge" style="background:#fff7e6;color:#92400e">راجع من التشغيل — محتاج تعديل</span>';
  if (s === 'dup_returned') return '<span class="badge" style="background:#fff4e0;color:#b8860b">مرشحة للتكرار</span>';
  return '<span class="badge sub">بانتظار الاعتماد</span>';
}
const STATUS_ORDER = { submitted: 0, dup_returned: 1, rejected: 2, confirmed: 3, canceled: 4 };
const rejectedMine = () => visibleReports().filter(r => r.status === 'rejected');

/* ================= عدّاد رقم جنب اسم كل تاب، من نفس بيانات التاب ================= */
function setTabCount(tab, n, opts) {
  const t = document.querySelector('[data-tab=' + tab + ']');
  if (!t) return;
  if (!t.dataset.lbl) t.dataset.lbl = (t.textContent || '').trim();
  const o = opts || {};
  const num = n > 0 ? (n > 999 ? '999+' : String(n)) : '';
  const html = esc(t.dataset.lbl) + (num ? ` <span class="tab-n${o.alert ? ' alert' : ''}">${num}</span>` : '');
  if (t.innerHTML !== html) t.innerHTML = html;
  if (num && o.title) t.title = o.title; else t.removeAttribute('title');
  t.classList.toggle('alert', !!o.hot && n > 0);
}
/* صفوف «بدون سائق» المفتوحة (زي اللي تاب «التقارير بدون سائق» بيعرضها) */
function ndOpenRows() {
  const reps = (S.reports || []).filter(r => !isArchived(r) && r.status === 'confirmed');
  let n = 0;
  for (const r of reps) for (const c of (r.contractors || [])) for (const x of (c.rows || [])) if (noDrvOf(x) && !x.ndClosed) n++;
  return n;
}
/* معدات لسه بدون سعر (نفس حساب تاب «إضافة سعر») */
function unpricedEquip() {
  const eq = S.equipment || [];
  let n = 0;
  for (const nm of contractorsAll()) {
    n += derivedEquipFor(nm).length;
    n += eq.filter(e => normName(e.contractor) === normName(nm) && !((e.work || 0) > 0 || (e.wait || 0) > 0 || (e.wait_nd || 0) > 0)).length;
  }
  return n;
}
/* أسابيع فيها تقارير ولسه مفتوحة (نفس تقسيم تاب «التقفيل») */
function openWeekCount() {
  const reps = (S.reports || []).filter(r => !isArchived(r) && r.status !== 'canceled' && !(r.closing && r.closing.id));
  const open = new Set();
  for (const r of reps) { const w = weekOfDate(r.date); if (w && !weekState(w).closed) open.add(w.start); }
  return open.size;
}
function archivedMonthCount() {
  const s = new Set();
  for (const r of (S.reports || [])) if (isArchived(r)) { const m = monthOf(r); if (m) s.add(m); }
  return s.size;
}
/* eslint-disable no-unused-vars */
/* تقارير الشهر المفتوح اللي لسه مش معتمدة (اللي بيمنع «التقفيل الشهري») */
function monthToCloseUnconfirmed() {
  const all = S.reports || [];
  const months = Array.from(new Set([...all.map(monthOf).filter(Boolean), todayISO().slice(0, 7)])).sort().reverse();
  const m = months.find(x => !all.some(r => monthOf(r) === x && isArchived(r))) || months[0];
  return all.filter(r => monthOf(r) === m && r.status !== 'canceled' && r.status !== 'confirmed').length;
}
/* تقارير معتمدة مستنية التقفيل اليومي */
function dayCloseOpen() {
  return visibleReports().filter(r => r.status === 'confirmed' && !r.dayClosed && !r.opsMonthClosed).length;
}
/* صياغة عدد التقارير بالعربي الصح: تقرير واحد / تقريرين / ٣ تقارير */
function repCountAr(n) {
  if (n === 1) return 'تقرير واحد';
  if (n === 2) return 'تقريرين';
  if (n >= 3 && n <= 10) return n + ' تقارير';
  return n + ' تقرير';
}
/* الورديات اللي لسه ما اتقفلتش عند الموظف: مسودات ومرتجعة عشان التكرار، مجمّعة بالتاريخ والوردية */
function openShiftsMine() {
  const open = visibleReports().filter(r => r.status === 'draft' || r.status === 'dup_returned');
  return shiftGroups(open);
}
function updateBadges() {
  const role = S.role, admin = role === 'admin';
  const moneyRole = role === 'accounting' || admin;
  const opsRole = role === 'ops' || admin;
  const vis = visibleReports();
  if (opsRole || moneyRole) {
    setTabCount('list', vis.filter(r => r.status === 'submitted').length, { alert: true, title: 'تقارير جديدة بانتظار الاعتماد' });
    const circ = canceledInReview();
    setTabCount('canc', circ.length, { alert: true, hot: true, title: 'تقارير ملغية أو في دورة المراجعة' });
    setTabCount('revw', circ.filter(r => revStageOf(r) === 'ops').length, { alert: true, title: 'تقارير مستنية مراجعة التشغيل' });
    setTabCount('ndalerts', ndAlertsOpen().length, { alert: true, title: 'تنبيهات ازدواج مفتوحة' });
  }
  if (moneyRole) {
    setTabCount('ndr', ndOpenRows(), { title: 'صفوف بدون سائق لسه مفتوحة' });
    if (S.role === 'employee') { const md = (S.reports || []).filter(r => !isArchived(r) && r.status !== 'canceled' && (r.status === 'draft' || r.status === 'submitted' || r.status === 'dup_returned' || r.status === 'rejected')); setTabCount('empdup', findDupGroups(md).length + md.filter(r => r.status === 'dup_returned').length, { alert: true, title: 'تقارير مكررة عندك' }); }
    setTabCount('pricing', unpricedEquip(), { alert: true, title: 'معدات لسه بدون سعر' });
    setTabCount('weekly', S.weeks == null ? 0 : openWeekCount(), { title: 'أسابيع فيها تقارير ولسه مفتوحة' });
    setTabCount('equip', 0); setTabCount('cts', 0); setTabCount('closedst', 0); setTabCount('close', 0); setTabCount('archived', 0);
  }
  if (opsRole) setTabCount('dayclose', dayCloseOpen(), { title: 'تقارير معتمدة مستنية التقفيل اليومي' });
  if (role === 'employee') {
    setTabCount('stock', vis.filter(r => r.status !== 'draft' && r.status !== 'rejected').length, { title: 'تقارير بعتها للتشغيل' });
    setTabCount('rejected', rejectedMine().length, { alert: true, hot: true, title: 'تقارير رجعت لك للتعديل' });
    setTabCount('mine', openShiftsMine().length, { title: 'عندك وردية لسه ما اتقفلتش' });
  }
  orderTabs();
}
/* ترتيب شريط التابات: اللي عليه تنبيه (عدّاد > 0) يتقدّم أول الشريط بترتيب الأهمية،
   وأول ما العدّاد يرجع صفر يرجع مكانه الطبيعي. الترتيب الطبيعي محفوظ في data-ord. */
/* التقديم والتلوين مقصور على تاب «الملغي» بس (canc للتشغيل، rejected للموظف) */
const TAB_SEV = { rejected: 100, canc: 90 };
function orderTabs() {
  const wrap = document.querySelector('#tabs');
  if (!wrap) return;
  const tabs = [...wrap.querySelectorAll('.tab')];
  if (!tabs.length) return;
  tabs.forEach((t, i) => { if (t.dataset.ord == null) t.dataset.ord = String(i); });
  const cnt = (t) => { const n = t.querySelector('.tab-n'); const v = n ? parseInt((n.textContent || '').replace(/[^0-9]/g, ''), 10) : 0; return Number.isFinite(v) ? v : 0; };
  const hot = (t) => (t.dataset.tab === 'canc' || t.dataset.tab === 'rejected') && t.classList.contains('alert') && cnt(t) > 0;
  const sev = (t) => TAB_SEV[t.dataset.tab] || 0;
  const sorted = tabs.slice().sort((a, b) => {
    const ha = hot(a), hb = hot(b);
    if (ha !== hb) return ha ? -1 : 1;
    if (ha && hb) { const d = sev(b) - sev(a); if (d) return d; const c = cnt(b) - cnt(a); if (c) return c; }
    return (+a.dataset.ord) - (+b.dataset.ord);
  });
  let same = true;
  for (let i = 0; i < tabs.length; i++) if (tabs[i] !== sorted[i]) { same = false; break; }
  if (same) return;
  const frag = document.createDocumentFragment();
  sorted.forEach(t => frag.appendChild(t));
  wrap.appendChild(frag);
}
/* تاب «مرتجع الحسابات»: التقارير اللي رجعت للموظف من الحسابات/التشغيل */
function renderAccReturned() {
  const mine = (S.reports || []).filter(r => !isArchived(r) && (r.status === 'rejected' || r.status === 'dup_returned'));
  const list = mine.sort((x, y) => y.seq - x.seq);
  view.innerHTML = `
    <div class="card"><h2>مرتجع الحسابات <span class="pill" style="margin-inline-start:6px">${list.length}</span></h2>
      <p class="hint" style="margin:2px 0 0">دي تقارير رجعت لك من الحسابات أو التشغيل. افتح التقرير، شوف السبب، عدّل اللي محتاج تعديل وابعته تاني — هيرجع للتشغيل بانتظار الاعتماد.</p></div>
    ${list.length ? list.map(r => `<div class="rep revrow" data-rep="${r.id}" style="border-inline-start:5px solid #b8860b">
      <div class="seq">#${fmtSeq(r.seq)}</div><div class="body"><div class="t">${esc((r.contractors || []).map(c => c.name).filter(Boolean).join(' · ') || 'بدون مقاول')} ${statusBadge(r.status, r)}</div>
      <div class="m">${fmtDate(r.date)} · ${shiftLabel(r)} · ${esc(r.place || '')}</div>
      <div class="m" style="color:#92400e"><b>${r.status === 'dup_returned' ? 'مرشح للتكرار:' : 'سبب الإرجاع:'}</b> ${esc(r.rejectReason || (r.rev && r.rev.reason) || '—')}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
        <button class="btn small ghost" data-accretopen="${r.id}">افتح التقرير</button>
        ${r.status === 'rejected' ? `<button class="btn small gold" data-accretedit="${r.id}">تعديل وإعادة إرسال</button>` : `<button class="btn small gold" data-accretdup="1">حل التكرار</button>`}
      </div></div></div>`).join('') : '<div class="card"><div class="empty">مفيش تقارير راجعة لك. 👌</div></div>'}`;
  $$('[data-rep]').forEach(n => n.onclick = (e) => { if (e.target.closest('button')) return; openReport(n.dataset.rep); });
  $$('[data-accretopen]').forEach(b => b.onclick = (e) => { e.stopPropagation(); openReport(b.dataset.accretopen); });
  $$('[data-accretedit]').forEach(b => b.onclick = (e) => { e.stopPropagation(); startEdit(b.dataset.accretedit); });
  $$('[data-accretdup]').forEach(b => b.onclick = (e) => { e.stopPropagation(); S.tab = 'empdup'; renderChrome(); render(); window.scrollTo(0, 0); });
}
function renderRejected() {
  const list = rejectedMine().sort((x, y) => y.seq - x.seq);
  view.innerHTML = `
    <div class="card"><h2>الملغي <span class="pill" style="margin-inline-start:6px">${list.length}</span></h2>
      <p class="hint" style="margin:2px 0 0">دي تقارير راجعة لك من إدارة التشغيل ومحتاجة تعديل. افتح التقرير، عدّل اللي مطلوب، وابعته تاني — هيرجع للتشغيل بانتظار الاعتماد. سبب الإرجاع مكتوب تحت كل تقرير.</p></div>
    ${list.length ? list.map(r => `<div class="rep revrow" data-rep="${r.id}" style="border-inline-start:5px solid #b8860b">
      <div class="seq">#${fmtSeq(r.seq)}</div><div class="body"><div class="t">${esc((r.contractors || []).map(c => c.name).filter(Boolean).join(' · ') || 'بدون مقاول')} ${statusBadge('rejected')}</div>
      <div class="m">${fmtDate(r.date)} · ${shiftLabel(r)}</div>
      <div class="m" style="color:#92400e"><b>سبب الإرجاع:</b> ${esc(r.rejectReason || '—')}</div></div></div>${editBtn(r)}`).join('') : '<div class="card"><div class="empty">مفيش تقارير راجعة لك. 👌</div></div>'}`;
  $$('[data-rep]').forEach(n => n.onclick = () => openReport(n.dataset.rep));
  $$('[data-startedit]').forEach(b => b.onclick = () => startEdit(b.dataset.startedit));
}
function approveAllFlow() {
  const pend = visibleReports().filter(r => r.status === 'submitted').length;
  if (!pend) { toast('مفيش تقارير مستنية اعتماد'); return; }
  modal(`<h3>اعتماد جميع التقارير</h3><p>${pend} تقرير هيتعتمدوا ويظهروا في «التقفيل اليومي» حسب تاريخ ووردية كل تقرير.</p>
    <div class="acts"><button class="btn small ghost" onclick="__closeModal()">إلغاء</button><button class="btn small" id="apGo">تأكيد الاعتماد</button></div>`);
  $('#apGo').onclick = async () => {
    try { const r = await api.call('POST', '/api/approve-all'); await api.refresh(); closeModal(); toast(`اتعتمد ${r.approved} تقرير · شوفهم في التقفيل اليومي`); render(); }
    catch (e) { closeModal(); toast(e.message || 'حصل خطأ'); }
  };
}
function renderList() {
  if (S.lsCt && seesMoney()) return renderCtListPage();
  const canDup = S.role === 'accounting' || S.role === 'ops' || S.role === 'admin';
  if (S.listTab === 'dups') { if (canDup) return renderDupInList(); S.listTab = 'reports'; }
  let list = visibleReports();
  const everySeq = new Set((S.reports || []).map(r => r.seq));
  const maxSeq = (S.reports || []).reduce((m, r) => Math.max(m, r.seq || 0), 0);
  const gaps = []; for (let i = 1; i < maxSeq; i++) if (!everySeq.has(i)) gaps.push(i);
  const seqQ = String(S.seqQ || '').replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch))).replace(/\s/g, '').toUpperCase();
  if (S.role === 'employee') list = list.filter(r => r.status !== 'rejected');
  if (S.role === 'ops') list = list.filter(r => !r.dayClosed && (r.status === 'submitted' || r.status === 'rejected'));

  /* ---------- الفترة الزمنية: الافتراضي وردية النهاردة، وتقدر تختار يوم أو شهر أو أي فترة ---------- */
  const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const dt = new Date(y, m - 1, d); dt.setDate(dt.getDate() + n); return isoD(dt); };
  const shiftToday = shiftDayISO();
  if (!S.listScope) S.listScope = 'today';
  let from = '', to = '', scopeLabel = '';
  if (S.listScope === 'today') { from = to = shiftToday; scopeLabel = 'وردية النهاردة'; }
  else if (S.listScope === 'yesterday') { from = to = addDays(shiftToday, -1); scopeLabel = 'وردية امبارح'; }
  else if (S.listScope === 'week') { from = addDays(shiftToday, -6); to = shiftToday; scopeLabel = 'آخر ٧ أيام'; }
  else if (S.listScope === 'month') { const m = shiftToday.slice(0, 7); from = m + '-01'; to = monthEnd(m); scopeLabel = monthLabel(m); }
  else if (S.listScope === 'day') { const d = S.listDay || shiftToday; from = to = d; scopeLabel = fmtDate(d); }
  else if (S.listScope === 'pickmonth') { const m = S.listMonth || shiftToday.slice(0, 7); from = m + '-01'; to = monthEnd(m); scopeLabel = monthLabel(m); }
  else { scopeLabel = 'كل الفترات'; }
  const periodList = from ? list.filter(r => { const d = String(r.date || ''); return d && d >= from && d <= to; }) : list.slice();

  /* الترتيب: الأحدث الأول (تاريخ الوردية ثم رقم التقرير) — مش بالحالة عشان ما يبقاش عشوائي */
  const sorted = periodList.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.seq || 0) - (a.seq || 0));
  const pend = sorted.filter(r => r.status === 'submitted').length;
  const placeOf = (r) => String(r.place || '').trim() || 'بدون مكان';
  const placeCounts = {};
  sorted.forEach(r => { const k = placeOf(r); placeCounts[k] = (placeCounts[k] || 0) + 1; });
  const places = Object.keys(placeCounts).sort((a, b) => placeCounts[b] - placeCounts[a] || a.localeCompare(b, 'ar'));
  if (S.placeFilter && !placeCounts[S.placeFilter]) S.placeFilter = '';
  let allList = sorted;
  if (seqQ) allList = allList.filter(r => /^\d{1,7}$/.test(seqQ) ? String(r.seq).includes(seqQ.replace(/^0+/, '') || '#') : fmtSeq(r.seq).includes(seqQ));
  if (S.placeFilter) allList = allList.filter(r => placeOf(r) === S.placeFilter);
  const shown = allList;

  const scopeChips = [['today', 'النهاردة'], ['yesterday', 'امبارح'], ['week', 'آخر ٧ أيام'], ['month', 'الشهر ده'], ['all', 'كل الفترات']]
    .map(([k, t]) => `<button class="btn small ${S.listScope === k ? 'gold' : 'ghost'}" data-scope="${k}">${t}</button>`).join('');
  const filtersCard = `
    <div class="card" style="padding:10px">
      <div class="hint" style="margin:0 0 6px">الفترة: <b>${esc(scopeLabel)}</b>${from && from !== to ? ` · من ${fmtDate(from)} لـ ${fmtDate(to)}` : ''}</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">${scopeChips}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <div class="field" style="margin:0;flex:1;min-width:130px"><label>يوم معيّن</label><input type="date" id="listDay" value="${esc(S.listDay || shiftToday)}"></div>
        <div class="field" style="margin:0;flex:1;min-width:130px"><label>شهر معيّن</label><input type="month" id="listMonth" value="${esc(S.listMonth || shiftToday.slice(0, 7))}"></div>
      </div>
    </div>`;
  const searchCard = S.role !== 'employee' ? `<div class="card" style="padding:10px"><div class="field" style="margin:0"><label>بحث برقم التسلسل</label><input id="seqQ" inputmode="numeric" value="${esc(S.seqQ || '')}" placeholder="اكتب رقم التقرير، مثال: 10"></div>
      <div class="hint" style="margin:8px 0 0">${gaps.length ? `أرقام ناقصة بين ${fmtSeq(1)} و${fmtSeq(maxSeq)}: <b style="color:#b42318">${gaps.map(fmtSeq).join('، ')}</b> (ممكن تكون مسودة لسه ما اتبعتتش)` : `مفيش أرقام ناقصة (من ${fmtSeq(1)} لـ ${fmtSeq(maxSeq)})`}</div></div>` : '';
  const chips = places.length || S.placeFilter ? `
    <div class="card" style="padding:10px"><div class="hint" style="margin:0 0 6px">فلتر حسب المكان</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        <button class="btn small ${S.placeFilter ? 'ghost' : 'gold'}" data-place="">الكل (${sorted.length})</button>
        ${places.map(pl => `<button class="btn small ${S.placeFilter === pl ? 'gold' : 'ghost'}" data-place="${esc(pl)}">${esc(pl)} (${placeCounts[pl]})</button>`).join('')}
      </div></div>` : '';
  /* المجموعة اللي فيها تقرير معتمد بتتحل أوتوماتيك، فمش بتتحسب ولا بتتعرض */
  const dupN = canDup ? findDupGroups((S.reports || []).filter(r => !isArchived(r) && r.status !== 'canceled')).filter(g => !(g.length > 1 && g.some(z => z.r.status === 'confirmed') && g.some(z => z.r.status !== 'confirmed' && !z.r.reactivated))).length : 0;
  const tabBar = canDup ? `<div class="card" style="padding:8px;display:flex;gap:6px">
    <button class="btn small gold" style="flex:1">التقارير</button>
    <button class="btn small ghost" id="ltDup" style="flex:1">التقارير المكررة ${dupN ? `<span class="pill">${dupN}</span>` : ''}</button></div>` : '';

  /* تجميع بالقائمة حسب يوم الوردية — كل يوم في بلوك لوحده والجديد فوق */
  const byDate = new Map();
  for (const r of shown) { const k = String(r.date || '') || '—'; if (!byDate.has(k)) byDate.set(k, []); byDate.get(k).push(r); }
  const dateKeys = [...byDate.keys()].sort((a, b) => b.localeCompare(a));
  const resub = shown.filter(r => r.resubmitted && r.status === 'submitted');
  const groupsHTML = dateKeys.map(k => {
    const reps = byDate.get(k).slice().sort((a, b) => (b.seq || 0) - (a.seq || 0));
    const dayN = reps.filter(r => r.shift !== 'night').length, nightN = reps.length - dayN;
    return `<div class="card" style="padding:10px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;background:#eaf1f9;border:1px solid #d6e2ef">
        <b>تقرير يوم ${k === '—' ? 'بدون تاريخ' : fmtDate(k)}</b>
        <span class="hint" style="margin:0">${reps.length} تقرير${dayN ? ` · نهاري ${dayN}` : ''}${nightN ? ` · ليلي ${nightN}` : ''}</span>
      </div>${reps.map(r => reportCard(r)).join('')}`;
  }).join('');

  view.innerHTML = `
    <div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:8px">
      <div><h2 style="margin:0">التقارير <span class="pill" style="margin-inline-start:6px">${shown.length}</span></h2>
      <p class="hint" style="margin:2px 0 0">${S.role === 'ops' ? `بانتظار اعتمادك: <b style="color:#b8860b">${pend}</b> · بتتحدث لحظيًا` : 'بتتحدث لحظيًا على كل الأجهزة'}</p></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        ${(S.role === 'ops' || S.role === 'admin') ? '<button class="btn small" id="apAll">اعتماد جميع التقارير</button>' : ''}
        ${seesMoney() ? '<button class="btn small" id="lsXlsAll">إكسل كل المقاولين</button>' : ''}
        <button class="btn ghost small" id="exportBtn">تصدير</button>
        <button class="btn ghost small" id="refresh">تحديث</button>
      </div>
    </div>
    ${tabBar}
    ${filtersCard}
    ${searchCard}
    ${chips}
    ${seesMoney() && ctNamesAll().length ? `<div class="card" style="padding:10px"><div class="field" style="margin:0"><label>كشف مقاول</label><select id="lsCtSel"><option value="">اختر مقاول عشان تشوف تقاريره وتطبع أو تصدّر كشفه لأي فترة…</option>${ctNamesAll().map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select></div></div>` : ''}
    ${resub.length ? `<div class="card" style="padding:10px;border-inline-start:5px solid #b8860b"><b>التقارير المعدلة</b> <span class="pill">${resub.length}</span><div class="hint" style="margin:2px 0 0">تقارير رجعت من التشغيل وعدّلها الموظف وبعتها تاني — موجودة تحت في يومها.</div></div>` : ''}
    ${shown.length ? groupsHTML : `<div class="card"><div class="empty">مفيش تقارير في الفترة دي.<br>جرّب «كل الفترات» أو اختار يوم أو شهر تاني.</div></div>`}
    <p class="hint" style="text-align:center;margin:6px 0 18px">خد نسخة احتياطية كل أسبوع من زر «تصدير».</p>`;
  if ($('#ltDup')) $('#ltDup').onclick = () => { S.listTab = 'dups'; S.dupCt = ''; renderList(); window.scrollTo(0, 0); };
  $$('[data-scope]').forEach(b => b.onclick = () => { S.listScope = b.dataset.scope; renderList(); window.scrollTo(0, 0); });
  if ($('#listDay')) $('#listDay').onchange = (e) => { if (!e.target.value) return; S.listDay = e.target.value; S.listScope = 'day'; renderList(); window.scrollTo(0, 0); };
  ['#listDay', '#listMonth'].forEach(sel => { const el = $(sel); if (el) el.addEventListener('click', () => { try { if (el.showPicker) el.showPicker(); } catch (e) { /* المتصفح مش مدعّم */ } }); });
  if ($('#listMonth')) $('#listMonth').onchange = (e) => { if (!e.target.value) return; S.listMonth = e.target.value; S.listScope = 'pickmonth'; renderList(); window.scrollTo(0, 0); };
  $$('[data-place]').forEach(b => b.onclick = () => { S.placeFilter = b.dataset.place; renderList(); });
  if ($('#seqQ')) $('#seqQ').oninput = (e) => { S.seqQ = e.target.value; const pos = e.target.selectionStart; renderList(); const el = $('#seqQ'); el.focus(); el.setSelectionRange(pos, pos); };
  $$('[data-rep]').forEach(n => n.onclick = () => openReport(n.dataset.rep));
  if ($('#lsXlsAll')) $('#lsXlsAll').onclick = () => { const pool = shown.filter(r => r.status !== 'canceled' && r.status !== 'rejected'); if (!pool.length) return toast('مفيش تقارير'); exportContractorsXlsx(pool, 'التقارير النشطة', 'contractors-active.xlsx'); toast('نزل إكسل كل المقاولين'); };
  if ($('#lsCtSel')) $('#lsCtSel').onchange = (e) => { if (e.target.value) { S.lsCt = e.target.value; render(); window.scrollTo(0, 0); } };
  if ($('#apAll')) $('#apAll').onclick = approveAllFlow;
  $('#refresh').onclick = () => { api.mode === 'local' ? api._emitLocal() : renderList(); toast('اتحدث'); };
  $('#exportBtn').onclick = () => exportModal(shown);
}

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
function exportModal(list) {
  modal(`<h3>تصدير البيانات</h3>
    <p>الملف بينزل على جهازك، وتقدر تفتحه بإكسيل أو تحتفظ به كنسخة احتياطية.</p>
    <div class="acts" style="flex-wrap:wrap">
      <button class="btn small gold" id="expCsv">إكسيل (CSV)</button>
      ${seesMoney() ? '<button class="btn small gold" id="expXls">إكسل المقاولين (شيت باسم كل مقاول)</button>' : ''}
      <button class="btn small" id="expJson">JSON كامل</button>
      <button class="btn small ghost" id="impBtn">استيراد نسخة</button>
      <button class="btn small ghost" onclick="__closeModal()">إغلاق</button>
    </div>
    <p class="hint" style="margin-top:10px">الاستيراد بيضيف التقارير اللي في ملف JSON، وبيتجاهل أي تقرير بنفس الرقم موجود بالفعل.</p>
    <input type="file" id="impFile" accept="application/json,.json" hidden>`);
  const stamp = todayISO();
  $('#expCsv').onclick = () => { download(`equipment-reports-${stamp}.csv`, toCSV(list), 'text/csv;charset=utf-8'); closeModal(); toast('نزل ملف الإكسيل'); };
  if ($('#expXls')) $('#expXls').onclick = async () => {
    try {
      const all = api.mode === 'server' ? await api.allReports() : (S.reports || []);
      exportContractorsXlsx(all, '', `contractors-${todayISO()}.xlsx`);
      closeModal(); toast('نزل ملف إكسل المقاولين (شيت لكل مقاول)');
    } catch (e) { toast(e.message || 'مشكلة'); }
  };
  $('#expJson').onclick = () => { download(`equipment-reports-${stamp}.json`, JSON.stringify(list, null, 2), 'application/json'); closeModal(); toast('نزل ملف JSON'); };
  $('#impBtn').onclick = () => $('#impFile').click();
  $('#impFile').onchange = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data)) throw new Error('bad file');
      const existing = new Set((S.reports || []).map(r => r.seq));
      let added = 0;
      for (const rep of data) {
        if (!rep || typeof rep.seq !== 'number' || existing.has(rep.seq)) continue;
        const copy = { ...rep };
        delete copy.id;
        await api.addReport(copy);
        existing.add(rep.seq);
        added++;
      }
      closeModal();
      toast(`اتضاف ${added} تقرير من الملف`);
      renderList();
    } catch (err) {
      console.warn(err);
      toast('الملف مش مقروء، اتأكد إنه ملف JSON من نفس السيستم');
    }
  };
}
function toCSV(list) {
  const money = seesMoney();
  const head = ['رقم التقرير', 'التاريخ', 'الوردية', 'المكان', 'العميل', 'البضاعة', 'المقاول', 'نوع المعدة', 'الكود', 'من', 'إلى', 'توقف', 'ساعات العمل', 'ساعات الانتظار', 'خصم ساعات', 'خصم نقدي'];
  if (money) head.push('سعر الساعة', 'سعر الانتظار', 'المستحق');
  head.push('ملاحظة المعدة', 'ملاحظات عامة', 'الموظف', 'التليفون', 'الحالة');
  const rows = [head];
  list.forEach(r => (r.contractors || []).forEach(c => (c.rows || []).forEach(x => {
    const cc = rowCalc(x, c.name);
    const line = [r.seq, r.date, shiftLabel(r), r.place || '', r.client || '', r.cargo || '', c.name || '', eqName(x), x.code || '', x.start || '', x.end || '', num(x.stop), cc.work, cc.wait, num(x.discH), num(x.discCash)];
    if (money) line.push(cc.dispRate, cc.waitRate, Math.round(cc.money));
    line.push(x.note || '', (r.notes || '').replace(/\n/g, ' '), r.employee?.name || '', r.employee?.phone || '', r.status === 'confirmed' ? 'معتمد' : r.status === 'canceled' ? 'ملغي' : r.status === 'rejected' ? 'راجع من التشغيل' : 'بانتظار الاعتماد');
    rows.push(line);
  })));
  const esc2 = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return '\uFEFF' + rows.map(r => r.map(esc2).join(',')).join('\r\n');
}
/* ================= xlsx: ملف إكسل حقيقي (Office Open XML) ================= */
/* ================= xlsx: ملف إكسل حقيقي (Office Open XML) ================= */
/* ================= xlsx: ملف إكسل حقيقي (Office Open XML) ================= */
/* ================= xlsx: ملف إكسل حقيقي (Office Open XML) ================= */
function downloadBytes(name, u8, type) {
  const blob = new Blob([u8], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
const _xCrcT = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[i] = c >>> 0; } return t; })();
function _xCrc(d) { let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = _xCrcT[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function _xZip(entries) {
  const enc = new TextEncoder();
  const out = []; const central = []; let off = 0;
  for (const e of entries) {
    const n = enc.encode(e.name); const d = e.data; const crc = _xCrc(d);
    const lh = new Uint8Array(30 + n.length); const v = new DataView(lh.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true);
    v.setUint16(8, 0, true); v.setUint16(10, 0, true); v.setUint16(12, 0, true);
    v.setUint32(14, crc, true); v.setUint32(18, d.length, true); v.setUint32(22, d.length, true);
    v.setUint16(26, n.length, true); v.setUint16(28, 0, true);
    lh.set(n, 30); out.push(lh, d);
    const ch = new Uint8Array(46 + n.length); const w = new DataView(ch.buffer);
    w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true);
    w.setUint16(8, 0x0800, true); w.setUint16(10, 0, true); w.setUint16(12, 0, true); w.setUint16(14, 0, true);
    w.setUint32(16, crc, true); w.setUint32(20, d.length, true); w.setUint32(24, d.length, true);
    w.setUint16(28, n.length, true); w.setUint32(42, off, true);
    ch.set(n, 46); central.push(ch);
    off += lh.length + d.length;
  }
  const cdOff = off; let cd = 0;
  central.forEach(c => { out.push(c); cd += c.length; });
  const end = new Uint8Array(22); const dv = new DataView(end.buffer);
  dv.setUint32(0, 0x06054b50, true); dv.setUint16(8, entries.length, true); dv.setUint16(10, entries.length, true);
  dv.setUint32(12, cd, true); dv.setUint32(16, cdOff, true);
  out.push(end);
  let total = 0; out.forEach(b => { total += b.length; });
  const res = new Uint8Array(total); let p = 0;
  out.forEach(b => { res.set(b, p); p += b.length; });
  return res;
}
const _xCol = (i) => { let s = ''; i += 1; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - 1 - m) / 26; } return s; };
const _xEnc = (s) => new TextEncoder().encode(s);
function _xStyles() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="165" formatCode="#,##0"/></numFmts>
<fonts count="6">
<font><b/><sz val="11"/><color rgb="FF1A1A1A"/><name val="Arial"/></font>
<font><b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
<font><b/><sz val="11"/><color rgb="FF2A1F00"/><name val="Arial"/></font>
<font><b/><sz val="11"/><color rgb="FF0D2B45"/><name val="Arial"/></font>
<font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
</fonts>
<fills count="8">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF0D2B45"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF164A72"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE0B73A"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFDBE3EE"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF6ECD0"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="3">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFB9C4D4"/></left><right style="thin"><color rgb="FFB9C4D4"/></right><top style="thin"><color rgb="FFB9C4D4"/></top><bottom style="thin"><color rgb="FFB9C4D4"/></bottom><diagonal/></border>
<border><left style="thin"><color rgb="FFB9C4D4"/></left><right style="thin"><color rgb="FFB9C4D4"/></right><top style="medium"><color rgb="FF0D2B45"/></top><bottom style="thin"><color rgb="FFB9C4D4"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="18">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="4" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="165" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="4" fillId="6" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="4" fillId="6" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="165" fontId="4" fillId="6" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="5" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="5" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="165" fontId="5" fillId="2" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}
const XS = { ttl: 1, sub: 2, sum: 3, hd: 4, tx: 5, txZ: 6, n2: 7, n2Z: 8, mn: 9, mnZ: 10, grp: 11, sLb: 12, sN2: 13, sMn: 14, tLb: 15, tN2: 16, tMn: 17 };
function _xSheetXml(model, hasLogo) {
  const { cols, rows, merges } = model;
  let xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A6" sqref="A6"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="18"/>
<cols>${cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>`;
  rows.forEach((row, ri) => {
    xml += `<row r="${ri + 1}"${row.h ? ` ht="${row.h}" customHeight="1"` : ''}>`;
    (row.cells || []).forEach(c => {
      const ref = _xCol(c.c) + (ri + 1);
      if (c.v === null || c.v === undefined) { xml += `<c r="${ref}" s="${c.s || 0}"/>`; return; }
      if (typeof c.v === 'number') { xml += `<c r="${ref}" s="${c.s || 0}"><v>${c.v}</v></c>`; return; }
      xml += `<c r="${ref}" s="${c.s || 0}" t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
    });
    xml += '</row>';
  });
  xml += '</sheetData>';
  if (merges.length) xml += `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`;
  xml += '<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>';
  xml += '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
  if (hasLogo) xml += '<drawing r:id="rId1"/>';
  xml += '</worksheet>';
  return xml;
}
function _xDrawingXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
<xdr:oneCellAnchor>
<xdr:from><xdr:col>0</xdr:col><xdr:colOff>19050</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>38100</xdr:rowOff></xdr:from>
<xdr:ext cx="1866900" cy="647700"/>
<xdr:pic>
<xdr:nvPicPr><xdr:cNvPr id="2" name="logo"/><xdr:cNvPicPr/></xdr:nvPicPr>
<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
<xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
</xdr:pic>
<xdr:clientData/>
</xdr:oneCellAnchor>
</xdr:wsDr>`;
}
const _xRels = (rid, type, target) => `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
function packWorkbook(sheetDefs, logo) {
    // تركيب الملف
    const entries2 = [];
    const sheetTag = (i) => `xl/worksheets/sheet${i + 1}.xml`;
    let ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${logo ? '<Default Extension="png" ContentType="image/png"/>' : ''}
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetDefs.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
  ${logo ? sheetDefs.map((_, i) => `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join('\n') : ''}
  </Types>`;
    entries2.push({ name: '[Content_Types].xml', data: _xEnc(ct) });
    entries2.push({ name: '_rels/.rels', data: _xEnc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${_xRels('rId1', 'officeDocument', 'xl/workbook.xml')}</Relationships>`) });
    const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews><workbookView/></bookViews>
  <sheets>${sheetDefs.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
  </workbook>`;
    entries2.push({ name: 'xl/workbook.xml', data: _xEnc(wb) });
    const wbRels = sheetDefs.map((_, i) => _xRels('rId' + (i + 1), 'worksheet', `worksheets/sheet${i + 1}.xml`)).join('')
      + _xRels('rId' + (sheetDefs.length + 1), 'styles', 'styles.xml');
    entries2.push({ name: 'xl/_rels/workbook.xml.rels', data: _xEnc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels}</Relationships>`) });
    entries2.push({ name: 'xl/styles.xml', data: _xEnc(_xStyles()) });
    sheetDefs.forEach((s, i) => {
      entries2.push({ name: sheetTag(i), data: _xEnc(_xSheetXml(s.model, !!logo)) });
      if (logo) {
        entries2.push({ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, data: _xEnc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${_xRels('rId1', 'drawing', `../drawings/drawing${i + 1}.xml`)}</Relationships>`) });
        entries2.push({ name: `xl/drawings/drawing${i + 1}.xml`, data: _xEnc(_xDrawingXml()) });
        entries2.push({ name: `xl/drawings/_rels/drawing${i + 1}.xml.rels`, data: _xEnc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${_xRels('rId1', 'image', '../media/image1.png')}</Relationships>`) });
      }
    });
    if (logo) entries2.push({ name: 'xl/media/image1.png', data: logo });
    return _xZip(entries2);
}

function buildContractorXlsx(reps, subtitle, logo, opts) {
  const money = seesMoney();
  const byCt = {};
  const ctDisp = {};
  reps.forEach(r => (r.contractors || []).forEach(c => { const disp = (c.name || '').trim() || 'بدون اسم'; const k = ctKey(disp); if (!(k in ctDisp)) ctDisp[k] = disp; (byCt[k] = byCt[k] || []).push({ r, c }); }));
  const used = new Set();
  const sheetName = (n) => { let s = String(n).replace(/[\\/?*\[\]:]/g, ' ').trim().slice(0, 28) || 'مقاول'; const b = s; let i = 2; while (used.has(s)) s = (b.slice(0, 24) + ' ' + i++); used.add(s); return s; };
  const stLbl = (s) => s === 'confirmed' ? 'معتمد' : s === 'canceled' ? 'ملغي' : s === 'rejected' ? 'راجع من التشغيل' : s === 'draft' ? 'مسودة' : 'بانتظار الاعتماد';
  const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const heads = money
    ? ['رقم التقرير', 'التاريخ', 'الوردية', 'المعدة', 'مكان العمل', 'الكود', 'ساعات العمل', 'ساعات الانتظار', 'توقفات', 'خصم ساعات', 'سعر الساعة', 'سعر الانتظار', 'المستحق']
    : ['رقم التقرير', 'التاريخ', 'الوردية', 'المعدة', 'مكان العمل', 'الكود', 'ساعات العمل', 'ساعات الانتظار', 'توقفات', 'خصم ساعات'];
  const widths = money ? [14, 12, 10, 20, 16, 10, 12, 12, 10, 11, 11, 11, 14] : [14, 12, 10, 20, 16, 10, 12, 12, 10, 11];
  const normEq = (n) => String(n || '').trim().replace(/\s+/g, ' ').replace(/[a-z]/g, (ch) => ch.toUpperCase()).replace(/([\u0600-\u06FF])(?=[0-9A-Za-z\u0660-\u0669])/g, '$1 ');
  const codeOr = (c) => { const s = String(c ?? '').trim(); return (!s || s === '0') ? '—' : s; };
  const nCols = heads.length;
  const names = Object.keys(byCt).sort((a, b) => (ctDisp[a] || a).localeCompare(ctDisp[b] || b, 'ar'));
  const sheetDefs = [];
  if (!names.length) names.push('');
  const buildOne = (name, sub2, entries, ndMode) => {
    const dispName = ctDisp[name] || name;
    const heads2 = ndMode
      ? (money ? ['رقم التقرير', 'التاريخ', 'الوردية', 'المعدة', 'مكان العمل', 'الكود', 'سعر بدون سائق', 'المستحق'] : ['رقم التقرير', 'التاريخ', 'الوردية', 'المعدة', 'مكان العمل', 'الكود'])
      : heads;
    const widths2 = ndMode ? (money ? [15, 12, 10, 24, 18, 10, 15, 15] : [15, 12, 10, 24, 18, 10]) : widths;
    const nCols2 = heads2.length;
    const lastCol = _xCol(nCols2 - 1);
    const rows = []; const merges = [];
    const add = (h, cells) => { rows.push({ h, cells }); return rows.length; };
    let rn = add(36, [{ c: 0, s: XS.ttl, v: null }, { c: 1, s: XS.ttl, v: 'سيسكو ترانس · SESCO Trans' }].concat(Array.from({ length: nCols2 - 2 }, (_, i) => ({ c: i + 2, s: XS.ttl, v: null }))));
    merges.push(`B1:${lastCol}1`);
    rn = add(24, [{ c: 0, s: XS.sub, v: null }, { c: 1, s: XS.sub, v: 'كشف مقاول: ' + (dispName || '—') + (sub2 ? ' · ' + sub2 : '') + ' · تصدير ' + fmtDate(todayISO()) }].concat(Array.from({ length: nCols2 - 2 }, (_, i) => ({ c: i + 2, s: XS.sub, v: null }))));
    merges.push(`B2:${lastCol}2`);
    let tw = 0, tq = 0, td = 0, ts2 = 0, tm = 0;
    entries.forEach(({ x }) => { const cc = rowCalc(x, name); tw += cc.work || 0; tq += cc.wait || 0; td += num(cc.discH); ts2 += num(x.stop); tm += Math.round(cc.money || 0); });
    const pairs = ndMode
      ? [`عدد التقارير: ${new Set(entries.map(e => e.r.seq)).size}`, `عدد المعدات: ${entries.length}`]
      : [`عدد التقارير: ${new Set(entries.map(e => e.r.seq)).size}`, `عدد المعدات: ${entries.length}`, `إجمالي ساعات العمل: ${fmt(r2(tw))}`, `ساعات الانتظار: ${fmt(r2(tq))}`];
    if (money) pairs.push(`إجمالي المستحق: ${fmt(tm)} ج`);
    const span = Math.floor(nCols2 / pairs.length);
    const sumCells = []; const sumRow = rows.length + 1;
    pairs.forEach((p, i) => {
      const c0 = i * span;
      const c1 = i === pairs.length - 1 ? nCols2 - 1 : c0 + span - 1;
      sumCells.push({ c: c0, s: XS.sum, v: p });
      for (let cc = c0 + 1; cc <= c1; cc++) sumCells.push({ c: cc, s: XS.sum, v: null });
      if (c1 > c0) merges.push(`${_xCol(c0)}${sumRow}:${_xCol(c1)}${sumRow}`);
    });
    add(32, sumCells);
    add(10, []);
    add(32, heads2.map((h, i) => ({ c: i, s: XS.hd, v: h })));
    let zebra = 0, anyUnconf = false, bandKey = null;
    for (const { r, x } of entries) {
      const bk = String(r.date || '') + '|' + shiftRank(r);
      if (bk !== bandKey) {
        bandKey = bk;
        const br = rows.length + 1;
        add(26, [{ c: 0, s: XS.grp, v: (r.date ? fmtDate(r.date) : 'بدون تاريخ') + ' · ' + shiftName(r.shift) }].concat(Array.from({ length: nCols2 - 1 }, (_, i) => ({ c: i + 1, s: XS.grp, v: null }))));
        merges.push(`A${br}:${lastCol}${br}`);
      }
      if (r.status !== 'confirmed') anyUnconf = true;
      const cc = rowCalc(x, name);
      const z = (zebra++ % 2) ? 1 : 0;
      const tS = z ? XS.txZ : XS.tx, nS = z ? XS.n2Z : XS.n2, mS = z ? XS.mnZ : XS.mn;
      let cells;
      if (ndMode) {
        cells = [
          { c: 0, s: tS, v: fmtSeq(r.seq) + (r.status !== 'confirmed' ? ' *' : '') },
          { c: 1, s: tS, v: xlDate(r.date) },
          { c: 2, s: tS, v: shiftLabel(r) },
          { c: 3, s: tS, v: normEq(eqName(x)) + '\u200f' },
          { c: 4, s: tS, v: String(r.place || '—').trim() || '—' },
          { c: 5, s: tS, v: codeOr(x.code) }
        ];
        if (money) cells.push({ c: 6, s: mS, v: Math.round(cc.waitRate || 0) }, { c: 7, s: mS, v: Math.round(cc.money || 0) });
      } else {
        cells = [
          { c: 0, s: tS, v: fmtSeq(r.seq) + (r.status !== 'confirmed' ? ' *' : '') },
          { c: 1, s: tS, v: xlDate(r.date) },
          { c: 2, s: tS, v: shiftLabel(r) },
          { c: 3, s: tS, v: normEq(eqName(x)) + '\u200f' },
          { c: 4, s: tS, v: String(r.place || '—').trim() || '—' },
          { c: 5, s: tS, v: codeOr(x.code) },
          { c: 6, s: nS, v: r2(cc.work) },
          { c: 7, s: nS, v: r2(cc.wait) },
          { c: 8, s: nS, v: r2(num(x.stop)) },
          { c: 9, s: nS, v: r2(num(cc.discH)) }
        ];
        if (money) cells.push({ c: 10, s: mS, v: Math.round(num(cc.rate.work)) }, { c: 11, s: mS, v: Math.round(cc.waitRate || 0) }, { c: 12, s: mS, v: Math.round(cc.money || 0) });
      }
      add(34, cells);
    }
    const trn = rows.length + 1;
    let tCells;
    if (ndMode) {
      tCells = [{ c: 0, s: XS.tLb, v: 'الإجمالي' }, { c: 1, s: XS.tLb, v: null }, { c: 2, s: XS.tLb, v: null }, { c: 3, s: XS.tLb, v: null }, { c: 4, s: XS.tLb, v: null }, { c: 5, s: XS.tLb, v: null }];
      if (money) tCells.push({ c: 6, s: XS.tLb, v: null }, { c: 7, s: XS.tMn, v: tm });
      merges.push(`A${trn}:F${trn}`);
    } else {
      tCells = [
        { c: 0, s: XS.tLb, v: 'الإجمالي' }, { c: 1, s: XS.tLb, v: null }, { c: 2, s: XS.tLb, v: null }, { c: 3, s: XS.tLb, v: null }, { c: 4, s: XS.tLb, v: null }, { c: 5, s: XS.tLb, v: null },
        { c: 6, s: XS.tN2, v: r2(tw) }, { c: 7, s: XS.tN2, v: r2(tq) }, { c: 8, s: XS.tN2, v: r2(ts2) }, { c: 9, s: XS.tN2, v: r2(td) }
      ];
      merges.push(`A${trn}:F${trn}`);
      if (money) tCells.push({ c: 12, s: XS.tMn, v: tm });
    }
    add(32, tCells);
    if (anyUnconf) { const un = rows.length + 1; add(24, [{ c: 0, s: XS.tx, v: '* تقرير لسه غير معتمد' }].concat(Array.from({ length: nCols2 - 1 }, (_, i) => ({ c: i + 1, s: XS.tx, v: null })))); merges.push(`A${un}:${lastCol}${un}`); }
    sheetDefs.push({ name: sheetName((dispName || 'فاضي') + (ndMode ? ' بدون سائق' : '')), model: { cols: widths2, rows, merges } });
  };
  for (const name of names) {
    const list = byCt[name] || [];
    const entries = [];
    list.slice().sort((x, y) => (x.r.date || '').localeCompare(y.r.date || '') || shiftRank(x.r) - shiftRank(y.r) || x.r.seq - y.r.seq)
      .forEach(({ r, c }) => (c.rows || []).forEach(x => entries.push({ r, x })));
    if (opts && opts.splitND) {
      const reg = entries.filter(e => !noDrvOf(e.x)), nd = entries.filter(e => noDrvOf(e.x));
      if (reg.length || !nd.length) buildOne(name, subtitle, reg, false);
      if (nd.length) buildOne(name, (subtitle ? subtitle + ' · ' : '') + 'معدات بدون سائق', nd, true);
    } else if (opts && opts.ndOnly) {
      const nd = entries.filter(e => noDrvOf(e.x));
      if (nd.length) buildOne(name, (subtitle ? subtitle + ' · ' : '') + 'معدات بدون سائق', nd, true);
    } else {
      const es = entries.filter(e => !(noDrvOf(e.x) && e.x.ndClosed));
      if (es.length) buildOne(name, subtitle, es, false);
    }
  }
  return packWorkbook(sheetDefs, logo);
}
async function exportContractorsXlsx(reps, subtitle, fname, opts) {
  let logo = null;
  try {
    const src = BR.logo || 'logo.png';
    const rb = await fetch(src);
    if (rb.ok) {
      const buf = new Uint8Array(await rb.arrayBuffer());
      if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50) logo = buf;
    }
  } catch (e) {}
  downloadBytes(fname, buildContractorXlsx(reps, subtitle, logo, opts), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

/* ================= تاب «إكسل»: كل المقاولين من أول يوم + شيت لكل مقاول ================= */
const XL_HEADS = (money) => money
  ? ['رقم التقرير', 'التاريخ', 'الوردية', 'المعدة', 'مكان العمل', 'الكود', 'ساعات العمل', 'ساعات الانتظار', 'توقفات', 'خصم ساعات', 'سعر الساعة', 'سعر الانتظار', 'المستحق']
  : ['رقم التقرير', 'التاريخ', 'الوردية', 'المعدة', 'مكان العمل', 'الكود', 'ساعات العمل', 'ساعات الانتظار', 'توقفات', 'خصم ساعات'];
const XL_WIDTHS = (money) => money ? [14, 12, 10, 20, 16, 10, 12, 12, 10, 11, 11, 11, 14] : [14, 12, 10, 20, 16, 10, 12, 12, 10, 11];
const xlR2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const xlCode = (c) => { const s = String(c ?? '').trim(); return (!s || s === '0') ? '—' : s; };
const xlEq = (n) => String(n || '').trim().replace(/\s+/g, ' ').replace(/[a-z]/g, (ch) => ch.toUpperCase()).replace(/([\u0600-\u06FF])(?=[0-9A-Za-z\u0660-\u0669])/g, '$1 ');

function xlEntriesFor(reps, ctName) {
  const out = [];
  reps.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.seq || 0) - (b.seq || 0))
    .forEach(r => (r.contractors || []).forEach(c => {
      if (ctKey(ctName_(c)) !== ctKey(ctName)) return;
      (c.rows || []).forEach(x => out.push({ r, x }));
    }));
  return out;
}
const ctName_ = (c) => ((c && c.name) || '').trim() || 'بدون اسم';

function xlTotals(entries, ctName) {
  let work = 0, wait = 0, money = 0;
  for (const { x } of entries) { const cc = rowCalc(x, ctName); work += cc.work || 0; wait += cc.wait || 0; money += Math.round(cc.money || 0); }
  return { work: xlR2(work), wait: xlR2(wait), money };
}

/* شيت واحد: عنوان + ملخص + جدول + بلوك لكل شهر بإجماليه + الإجمالي النهائي */
function xlSheetModel(ctName, entries, title, subtitle, totalLabel, opts) {
  const money = seesMoney();
  const heads = XL_HEADS(money), widths = XL_WIDTHS(money);
  const nCols = heads.length, lastCol = _xCol(nCols - 1);
  const rows = [], merges = [];
  const add = (h, cells) => { rows.push({ h, cells }); return rows.length; };
  const blank = (s, from) => Array.from({ length: nCols - from }, (_, i) => ({ c: from + i, s, v: null }));
  const mergeRow = (rn, from) => { if (nCols - 1 > from) merges.push(`${_xCol(from)}${rn}:${lastCol}${rn}`); };
  add(36, [{ c: 0, s: XS.ttl, v: null }, { c: 1, s: XS.ttl, v: 'سيسكو ترانس · SESCO Trans' }].concat(blank(XS.ttl, 2)));
  merges.push(`B1:${lastCol}1`);
  add(24, [{ c: 0, s: XS.sub, v: null }, { c: 1, s: XS.sub, v: title + (subtitle ? ' · ' + subtitle : '') + ' · تصدير ' + fmtDate(todayISO()) }].concat(blank(XS.sub, 2)));
  merges.push(`B2:${lastCol}2`);
  const tt = xlTotals(entries, ctName);
  const pairs = [`عدد التقارير: ${new Set(entries.map(e => e.r.seq)).size}`, `عدد المعدات: ${entries.length}`, `إجمالي ساعات العمل: ${fmt(tt.work)}`, `ساعات الانتظار: ${fmt(tt.wait)}`];
  if (money) pairs.push(`إجمالي المستحق: ${fmt(tt.money)} ج`);
  const span = Math.max(1, Math.floor(nCols / pairs.length));
  const sumRow = rows.length + 1, sumCells = [];
  pairs.forEach((p, i) => {
    const c0 = i * span, c1 = i === pairs.length - 1 ? nCols - 1 : c0 + span - 1;
    sumCells.push({ c: c0, s: XS.sum, v: p });
    for (let cc = c0 + 1; cc <= c1; cc++) sumCells.push({ c: cc, s: XS.sum, v: null });
    if (c1 > c0) merges.push(`${_xCol(c0)}${sumRow}:${_xCol(c1)}${sumRow}`);
  });
  add(32, sumCells);
  add(10, []);
  add(32, heads.map((h, i) => ({ c: i, s: XS.hd, v: h })));
  const byMonth = new Map();
  for (const e of entries) { const m = String(e.r.date || '') || '—'; if (!byMonth.has(m)) byMonth.set(m, []); byMonth.get(m).push(e); }
  const months = [...byMonth.keys()].sort();
  let zebra = 0;
  const dataCells = (e, z) => {
    const { r, x } = e;
    const cc = rowCalc(x, ctName);
    const tS = z ? XS.txZ : XS.tx, nS = z ? XS.n2Z : XS.n2, mS = z ? XS.mnZ : XS.mn;
    const cells = [
      { c: 0, s: tS, v: fmtSeq(r.seq) + (r.status !== 'confirmed' ? ' *' : '') },
      { c: 1, s: tS, v: xlDate(r.date) },
      { c: 2, s: tS, v: shiftLabel(r) },
      { c: 3, s: tS, v: xlEq(eqName(x)) + (noDrvOf(x) ? ' · بدون سائق' : '') + '\u200f' },
      { c: 4, s: tS, v: String(r.place || '—').trim() || '—' },
      { c: 5, s: tS, v: xlCode(x.code) },
      { c: 6, s: nS, v: xlR2(cc.work) },
      { c: 7, s: nS, v: xlR2(cc.wait) },
      { c: 8, s: nS, v: xlR2(num(x.stop)) },
      { c: 9, s: nS, v: xlR2(num(cc.discH)) }
    ];
    if (money) cells.push({ c: 10, s: mS, v: Math.round(num(cc.rate.work)) }, { c: 11, s: mS, v: Math.round(cc.waitRate || 0) }, { c: 12, s: mS, v: Math.round(cc.money || 0) });
    return cells;
  };
  const totalCells = (label, t) => {
    const cells = [{ c: 0, s: XS.tLb, v: label }, { c: 1, s: XS.tLb, v: null }, { c: 2, s: XS.tLb, v: null }, { c: 3, s: XS.tLb, v: null }, { c: 4, s: XS.tLb, v: null }, { c: 5, s: XS.tLb, v: null },
      { c: 6, s: XS.tN2, v: xlR2(t.work) }, { c: 7, s: XS.tN2, v: xlR2(t.wait) }, { c: 8, s: XS.tN2, v: 0 }, { c: 9, s: XS.tN2, v: 0 }];
    if (money) cells.push({ c: 10, s: XS.tLb, v: null }, { c: 11, s: XS.tLb, v: null }, { c: 12, s: XS.tMn, v: t.money });
    return cells;
  };
  const flat = !!(opts && opts.flat);
  for (const m of months) {
    const list = byMonth.get(m);
    if (!flat) {
      const gr = rows.length + 1;
      add(26, [{ c: 0, s: XS.grp, v: 'يوم ' + (m === '—' ? 'بدون تاريخ' : fmtDate(m)) }].concat(blank(XS.grp, 1)));
      mergeRow(gr, 0);
    }
    let bandSh = null;
    for (const e of list.slice().sort((a, b) => shiftRank(a.r) - shiftRank(b.r) || (a.r.seq || 0) - (b.r.seq || 0))) {
      const sk = shiftRank(e.r);
      if (sk !== bandSh) {
        bandSh = sk;
        const sb = rows.length + 1;
        add(24, [{ c: 0, s: XS.grp, v: shiftName(e.r.shift) }].concat(blank(XS.grp, 1)));
        mergeRow(sb, 0);
      }
      add(34, dataCells(e, (zebra++ % 2) ? 1 : 0));
    }
    if (!flat) {
      const sub = rows.length + 1;
      add(30, totalCells('إجمالي يوم ' + (m === '—' ? 'بدون تاريخ' : fmtDate(m)), xlTotals(list, ctName)));
      merges.push(`A${sub}:F${sub}`);
    }
  }
  const trn = rows.length + 1;
  add(32, totalCells(totalLabel || 'الإجمالي', tt));
  merges.push(`A${trn}:F${trn}`);
  if (entries.some(e => e.r.status !== 'confirmed')) {
    const un = rows.length + 1;
    add(24, [{ c: 0, s: XS.tx, v: '* تقرير لسه غير معتمد' }].concat(blank(XS.tx, 1)));
    merges.push(`A${un}:${lastCol}${un}`);
  }
  if (!entries.length) {
    const em = rows.length + 1;
    add(28, [{ c: 0, s: XS.tx, v: 'مفيش تقارير للمقاول ده لحد دلوقتي.' }].concat(blank(XS.tx, 1)));
    merges.push(`A${em}:${lastCol}${em}`);
  }
  return { cols: widths, rows, merges };
}

/* شيت ملخص: صف لكل شهر + الإجمالي */
function xlSummaryModel(title, lines) {
  const money = seesMoney();
  const heads = money ? ['اليوم', 'الوردية', 'عدد التقارير', 'ساعات العمل', 'ساعات الانتظار', 'المستحق'] : ['اليوم', 'الوردية', 'عدد التقارير', 'ساعات العمل', 'ساعات الانتظار'];
  const widths = money ? [22, 12, 14, 14, 14, 16] : [22, 12, 14, 14, 14];
  const nCols = heads.length, lastCol = _xCol(nCols - 1);
  const rows = [], merges = [];
  const add = (h, cells) => { rows.push({ h, cells }); return rows.length; };
  const blank = (s, from) => Array.from({ length: nCols - from }, (_, i) => ({ c: from + i, s, v: null }));
  add(36, [{ c: 0, s: XS.ttl, v: 'سيسكو ترانس · SESCO Trans' }].concat(blank(XS.ttl, 1)));
  merges.push(`A1:${lastCol}1`);
  add(24, [{ c: 0, s: XS.sub, v: title + ' · تصدير ' + fmtDate(todayISO()) }].concat(blank(XS.sub, 1)));
  merges.push(`A2:${lastCol}2`);
  add(10, []);
  add(32, heads.map((h, i) => ({ c: i, s: XS.hd, v: h })));
  let tw = 0, tq = 0, tm = 0, tn = 0;
  lines.forEach((l, i) => {
    const z = (i % 2) ? 1 : 0;
    const tS = z ? XS.txZ : XS.tx, nS = z ? XS.n2Z : XS.n2, mS = z ? XS.mnZ : XS.mn;
    tw += l.work; tq += l.wait; tm += l.money; tn += l.count;
    const cells = [{ c: 0, s: tS, v: l.label }, { c: 1, s: tS, v: shiftName(l.shift) }, { c: 2, s: nS, v: l.count }, { c: 3, s: nS, v: xlR2(l.work) }, { c: 4, s: nS, v: xlR2(l.wait) }];
    if (money) cells.push({ c: 5, s: mS, v: Math.round(l.money) });
    add(28, cells);
  });
  const trn = rows.length + 1;
  const tCells = [{ c: 0, s: XS.tLb, v: 'الإجمالي' }, { c: 1, s: XS.tLb, v: null }, { c: 2, s: XS.tN2, v: tn }, { c: 3, s: XS.tN2, v: xlR2(tw) }, { c: 4, s: XS.tN2, v: xlR2(tq) }];
  if (money) tCells.push({ c: 5, s: XS.tMn, v: Math.round(tm) });
  add(32, tCells);
  return { cols: widths, rows, merges };
}

function xlMonthLines(entries, ctName) {
  const byDay = new Map();
  for (const e of entries) { const d = (String(e.r.date || '') || '—') + '|' + shiftRank(e.r); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(e); }
  return [...byDay.keys()].sort().map(k => {
    const list = byDay.get(k), t = xlTotals(list, ctName);
    const d = k.slice(0, k.lastIndexOf('|'));
    const sh = k.slice(k.lastIndexOf('|') + 1) === '1' ? 'night' : 'day';
    return { label: d === '—' ? 'بدون تاريخ' : fmtDate(d), shift: sh, count: new Set(list.map(e => e.r.seq)).size, work: t.work, wait: t.wait, money: t.money };
  });
}
const xlDaySheetName = (d) => d === '—' ? 'بدون تاريخ' : String(d).split('-').reverse().join('-');

function xlSafeSheets(defs) {
  const used = new Set();
  return defs.map(d => {
    let base = String(d.name).replace(/[\\/?*\[\]:]/g, ' ').trim().slice(0, 28) || 'شيت';
    let s = base, i = 2;
    while (used.has(s)) s = base.slice(0, 24) + ' ' + (i++);
    used.add(s);
    return { name: s, model: d.model };
  });
}

async function xlDownload(fname, defs) {
  let logo = null;
  try {
    const src = BR.logo || 'logo.png';
    const rb = await fetch(src);
    if (rb.ok) { const buf = new Uint8Array(await rb.arrayBuffer()); if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50) logo = buf; }
  } catch (e) { /* بدون لوجو */ }
  downloadBytes(fname, packWorkbook(xlSafeSheets(defs), logo), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

/* بيانات التاب: كل التقارير من أول يوم (بما فيها المؤرشف) */
async function ensureExcelData(force) {
  if (S.xl && !force) return S.xl;
  const d = await api.excel();
  S.xl = { names: d.names || [], reports: d.reports || [], at: d.exportedAt };
  return S.xl;
}
function xlContractorStats(name) {
  const reps = (S.xl ? S.xl.reports : []) || [];
  const entries = xlEntriesFor(reps, name);
  const t = xlTotals(entries, name);
  const dates = entries.map(e => String(e.r.date || '')).filter(Boolean).sort();
  return { entries, seqs: new Set(entries.map(e => e.r.seq)).size, work: t.work, money: t.money, from: dates[0] || '', to: dates[dates.length - 1] || '', months: new Set(entries.map(e => monthOf(e.r))).size };
}
async function renderExcel() {
  if (!seesMoney()) { renderHome(); return; }
  if (!S.xl) {
    view.innerHTML = '<div class="card"><div class="hint">بيحمّل بيانات المقاولين…</div></div>';
    try { await ensureExcelData(); } catch (e) { view.innerHTML = `<div class="card"><div class="empty">${esc(e.message || 'مشكلة في تحميل البيانات')}</div></div>`; return; }
    if (S.tab !== 'excel') return;
  }
  if (S.xlCt) return renderExcelCt(S.xlCt);
  const q = normName(S.xlQ || '');
  const names = (S.xl.names || []).filter(n => !q || normName(n).includes(q));
  const rows = names.map(n => { const st = xlContractorStats(n); return { n, ...st }; })
    .sort((a, b) => (b.money - a.money) || a.n.localeCompare(b.n, 'ar'));
  const withData = rows.filter(r => r.seqs > 0).length;
  view.innerHTML = `
    <div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
      <div><h2 style="margin:0">إكسل <span class="pill" style="margin-inline-start:6px">${rows.length}</span></h2>
      <p class="hint" style="margin:2px 0 0">كل المقاولين اللي دخلوا السيستم من أول يوم · ${withData} عندهم تقارير · اضغط على أي مقاول تشوف كل تقاريره من البداية · التحميل شيت لكل يوم</p></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn gold small" id="xlAll">ملف واحد فيه كل المقاولين</button>
        <button class="btn ghost small" id="xlRefresh">تحديث</button>
      </div>
    </div>
    <div class="card" style="padding:10px"><div class="field" style="margin:0"><label>بحث باسم المقاول</label><input id="xlQ" value="${esc(S.xlQ || '')}" placeholder="اكتب جزء من الاسم"></div></div>
    ${rows.length ? rows.map(r => `<div class="rep" data-xlct="${esc(r.n)}">
        <div class="seq">${r.seqs || '—'}</div>
        <div class="body"><div class="t">${esc(r.n)}</div>
        <div class="m">${r.seqs ? `من ${fmtDate(r.from)} لـ ${fmtDate(r.to)} · ${r.months} شهر` : 'لسه مفيش تقارير'}</div>
        ${seesMoney() && r.money ? `<div class="m"><b>${fmt(Math.round(r.money))} ج</b> · ${fmt(r.work)} ساعة عمل</div>` : ''}</div>
        <span style="color:var(--muted)">‹</span></div>`).join('') : '<div class="card"><div class="empty">مفيش مقاولين مطابقين للبحث.</div></div>'}`;
  if ($('#xlQ')) $('#xlQ').oninput = (e) => { S.xlQ = e.target.value; const pos = e.target.selectionStart; renderExcel(); const el = $('#xlQ'); if (el) { el.focus(); el.setSelectionRange(pos, pos); } };
  $$('[data-xlct]').forEach(n => n.onclick = () => { S.xlCt = n.dataset.xlct; renderExcel(); window.scrollTo(0, 0); });
  if ($('#xlRefresh')) $('#xlRefresh').onclick = async () => { S.xl = null; await renderExcel(); toast('اتحدثت البيانات'); };
  if ($('#xlAll')) $('#xlAll').onclick = async () => {
    try {
      await ensureExcelData(true);
      const reps = S.xl.reports;
      const defs = [];
      const monthLines = [];
      for (const n of (S.xl.names || [])) {
        const entries = xlEntriesFor(reps, n);
        if (!entries.length) continue;
        defs.push({ name: n, model: xlSheetModel(n, entries, 'كشف مقاول: ' + n, 'كل التقارير من البداية', 'الإجمالي') });
        xlMonthLines(entries, n).forEach(l => monthLines.push({ label: n + ' · ' + l.label, count: l.count, work: l.work, wait: l.wait, money: l.money }));
      }
      if (!defs.length) { toast('مفيش تقارير تتنزّل'); return; }
      defs.push({ name: 'الإجمالي اليومي', model: xlSummaryModel('إجمالي كل المقاولين يوم بيوم', monthLines) });
      await xlDownload(`كل-المقاولين-${todayISO()}.xlsx`, defs);
      toast('نزل ملف إكسل فيه شيت لكل مقاول');
    } catch (e) { toast(e.message || 'حصل خطأ في التنزيل'); }
  };
}
async function renderExcelCt(name) {
  const st = xlContractorStats(name);
  const reps = (S.xl.reports || []).filter(r => xlEntriesFor([r], name).length);
  const byMonth = new Map();
  st.entries.forEach(e => { const m = monthOf(e.r) || '—'; if (!byMonth.has(m)) byMonth.set(m, []); byMonth.get(m).push(e); });
  const months = [...byMonth.keys()].sort().reverse();
  view.innerHTML = `
    <div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
      <div><h2 style="margin:0">${esc(name)}</h2>
      <p class="hint" style="margin:2px 0 0">${st.seqs} تقرير · من ${fmtDate(st.from)} لـ ${fmtDate(st.to)} · ${st.months} شهر${seesMoney() ? ` · <b>${fmt(Math.round(st.money))} ج</b>` : ''}</p></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn gold small" id="xlOne">شيت إكسل للمقاول</button>
        <button class="btn ghost small" id="xlBack">رجوع</button>
      </div>
    </div>
    ${st.entries.length ? months.map(m => {
      const list = byMonth.get(m), t = xlTotals(list, name);
      return `<div class="card"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>شهر ${m === '—' ? 'بدون تاريخ' : monthLabel(m)}</b>
        <span class="hint" style="margin:0">${new Set(list.map(e => e.r.seq)).size} تقرير · ${fmt(t.work)} ساعة${seesMoney() ? ` · ${fmt(Math.round(t.money))} ج` : ''}</span></div>
        <div style="margin-top:8px">${list.slice().sort((a, b) => (b.r.seq || 0) - (a.r.seq || 0)).map(({ r, x }) => {
          const cc = rowCalc(x, name);
          return `<div class="rep revrow" data-rep="${r.id}"><div class="seq">#${fmtSeq(r.seq)}</div><div class="body">
            <div class="t">${esc(eqName(x))} ${statusBadge(r.status, r)}</div>
            <div class="m">${fmtDate(r.date)} · ${esc(String(r.place || '—').trim())} · كود ${esc(String(x.code || '—'))}</div>
            <div class="m">عمل ${fmt(cc.work)} · انتظار ${fmt(cc.wait)}${seesMoney() ? ` · <b>${fmt(Math.round(cc.money))} ج</b>` : ''}</div></div></div>`;
        }).join('')}</div></div>`;
    }).join('') : '<div class="card"><div class="empty">مفيش تقارير للمقاول ده لحد دلوقتي.</div></div>'}`;
  $$('[data-rep]').forEach(n => n.onclick = () => openReport(n.dataset.rep));
  if ($('#xlBack')) $('#xlBack').onclick = () => { S.xlCt = null; renderExcel(); window.scrollTo(0, 0); };
  if ($('#xlOne')) $('#xlOne').onclick = async () => {
    try {
      await ensureExcelData(true);
      const entries = xlEntriesFor(S.xl.reports, name);
      const defs = [{ name: 'الإجمالي', model: xlSummaryModel('إجمالي يوم بيوم · ' + name, xlMonthLines(entries, name)) }];
      const byM = new Map();
      for (const e of entries) { const m = String(e.r.date || '') || '—'; if (!byM.has(m)) byM.set(m, []); byM.get(m).push(e); }
      for (const m of [...byM.keys()].sort()) defs.push({ name: xlDaySheetName(m), model: xlSheetModel(name, byM.get(m), 'كشف مقاول: ' + name, 'يوم ' + (m === '—' ? 'بدون تاريخ' : fmtDate(m)), 'إجمالي يوم ' + (m === '—' ? 'بدون تاريخ' : fmtDate(m)), { flat: true }) });
      await xlDownload(`مقاول-${name}-${todayISO()}.xlsx`, defs);
      toast('نزل شيت إكسل ' + name);
    } catch (e) { toast(e.message || 'حصل خطأ في التنزيل'); }
  };
}

/* مجموعة التقارير اللي داخلة في تكرار — بتتحسب مرة وتتخزن */
let _dupIds = { src: null, set: new Set() };
function dupIdSet() {
  const src = S.reports || [];
  if (_dupIds.src === src) return _dupIds.set;
  const set = new Set();
  try {
    const reps = src.filter(r => !isArchived(r) && r.status !== 'canceled');
    for (const g of findDupGroups(reps)) for (const z of g) set.add(z.r.id);
  } catch (e) {}
  _dupIds = { src, set };
  return set;
}
/* مجموعة التكرار اللي فيها التقرير ده (على كل التقارير الظاهرة للمستخدم) */
function dupGroupOf(r) {
  const all = (S.reports || []).filter(x => !isArchived(x) && x.status !== 'canceled');
  for (const g of findDupGroups(all)) if (g.some(z => z.r.id === r.id)) return g;
  /* التقرير نفسه ملغي؟ ندوّره مع باقي المجموعة */
  if (!all.some(x => x.id === r.id)) {
    for (const g of findDupGroups([...all, r])) if (g.some(z => z.r.id === r.id)) return g;
  }
  return null;
}
/* اعتماد التقرير: لو عنده تكرار، الباقي بيتلغي أوتوماتيك (نفس منطق شاشة التكرار) */
async function approveWithDup(r) {
  const g = dupGroupOf(r);
  const others = g ? g.filter(z => z.r.id !== r.id && z.r.status !== 'draft' && z.r.status !== 'canceled' && !z.r.reactivated) : [];
  if (!others.length) { await api.updateReport(r.id, { status: 'confirmed' }); return 0; }
  await api.call('POST', '/api/dup-action', { action: 'keep', ids: g.map(z => z.r.id), keepId: r.id });
  return others.length;
}
function reportCard(r) {
  const t = r.totals || totalsOf(r);
  const eqFlag = (r.contractors || []).some(c => (c.rows || []).some(x => x.eqReview));
  const contractors = (r.contractors || []).map(c => c.name).filter(Boolean).join(' · ');
  const equipCount = (r.contractors || []).reduce((a, c) => a + (c.rows || []).length, 0);
  return `
    <div class="rep" data-rep="${r.id}">
      <div class="seq">#${fmtSeq(r.seq)}</div>
      <div class="body">
        <div class="t">${esc(contractors || 'بدون مقاول')}${dupIdSet().has(r.id) ? ' <span class="badge" style="background:#fff4e0;color:#b8860b">متكرر</span>' : ''}</div>
        <div class="m">${fmtDate(r.date)} · ${shiftLabel(r)} · ${esc(r.employee?.name || '')} · ${equipCount} معدة</div>
        <div class="m">ساعات العمل ${fmt(t.work)} · انتظار ${fmt(t.wait)}${seesMoney() ? ` · <b>${fmt(t.money)} ج</b>` : ''}${eqFlag ? ' · <span style="color:#912018;font-weight:700">⚠ معدة غير مؤكدة</span>' : ''}</div>
      </div>
      ${statusBadge(r.status, r)}
    </div>`;
}
function openReport(id) {
  const r = S.reports.find(x => x.id === id) || (S.arch?.reports || []).find(x => x.id === id);
  if (!r) return;
  const arch = isArchived(r);
  const t = seesMoney() ? totalsOf(r) : (r.totals || totalsOf(r));
  const moneyCols = seesMoney();
  const tdS = 'border:1px solid #e2e8f0;padding:4px;text-align:center';
  const rowsHTML = (r.contractors || []).map(c => `
    <div style="margin-top:10px"><b>${esc(c.name || 'بدون اسم')}</b>
      <table style="width:100%;border-collapse:collapse;margin-top:6px;font-size:12.5px;">
        <tr style="background:#f1f5f9"><th style="${tdS}">المعدة</th><th style="${tdS}">مكان العمل</th><th style="${tdS}">الكود</th><th style="${tdS}">عمل</th><th style="${tdS}">انتظار</th><th style="${tdS}">خصم</th><th style="${tdS}">توقف</th>${moneyCols ? `<th style="${tdS}">سعر الساعة</th><th style="${tdS}">سعر الانتظار</th><th style="${tdS}">المستحق</th>` : ''}<th style="${tdS}">ملاحظات</th></tr>
        ${(c.rows || []).map(x => { const cc = rowCalc(x, c.name); return `<tr><td style="${tdS}">${esc(eqName(x))}${x.eqTyped ? `<div style="font-size:10.5px;color:#475569">اتكتب: ${esc(x.eqTyped)}</div>` : ''}${x.eqFuzzy ? `<div style="font-size:10.5px;color:#92400e">مطابقة تقريبية: ${esc(x.eqFuzzy)}</div>` : ''}${x.eqReview ? `<div style="font-size:10.5px;color:#912018">معدة غير مؤكدة — راجع الكتابة</div>` : ''}${x.eqType && eqKey(x.eqType) !== eqKey(x.type) ? `<div style="font-size:10.5px;color:#0f766e">النوع من السجل: ${esc(x.eqType)}</div>` : ''}</td><td style="${tdS}">${esc((r.place || '—').trim())}</td><td style="${tdS}">${esc(x.code)}</td><td style="${tdS}">${fmt(cc.work)}</td><td style="${tdS}">${fmt(cc.wait)}</td><td style="${tdS}">${fmt(cc.discH)}</td><td style="${tdS}">${fmt(num(x.stop))}</td>${moneyCols ? `<td style="${tdS}">${fmt(cc.dispRate)}</td><td style="${tdS}">${fmt(cc.waitRate)}</td><td style="${tdS}"><b>${fmt(Math.round(cc.money))}</b></td>` : ''}<td style="${tdS}">${(noDrvOf(x) ? '[انتظار بدون سائق] ' : '') + esc(x.note || '')}</td></tr>`; }).join('')}
      </table>
    </div>`).join('');
  const money = seesMoney() ? `<p><b>المستحق: ${fmt(t.money)} جنيه</b></p>` : '';
  const actions = [];
  actions.push(`<button class="btn small gold" id="mPrint">طباعة</button>`);
  if (seesMoney()) actions.push(`<button class="btn small" id="mXls">إكسل</button>`);
  if (!arch && (S.role === 'ops' || (S.role === 'admin' && adminSession())) && r.status === 'submitted') actions.push(`<button class="btn small" id="mConfirm">اعتماد</button>`, `<button class="btn small" id="mOpsEdit">تعديل</button>`, `<button class="btn small danger" id="mReject">توجيه للموظف</button>`);
  if (!arch && (S.role === 'ops' || (S.role === 'admin' && adminSession())) && r.status === 'confirmed') actions.push(`<button class="btn small danger" id="mReroute">إعادة توجيه للموظف</button>`);
  if (!arch && (S.role === 'accounting' || (S.role === 'admin' && adminSession())) && r.status === 'submitted') actions.push(`<button class="btn small gold" id="mAccConfirm">اعتماد</button>`);
  if (!arch && (S.role === 'accounting' || (S.role === 'admin' && adminSession())) && (r.status === 'submitted' || r.status === 'confirmed')) actions.push(`<button class="btn small danger" id="mRevCancel">إلغاء وإعادة توجيه للتشغيل</button>`);
  if (!arch && (S.role === 'ops' || S.role === 'accounting' || (S.role === 'admin' && adminSession())) && r.status === 'canceled') actions.push(`<button class="btn small gold" id="mReact">إعادة تفعيل</button>`);
  if (S.role === 'employee' && r.status === 'draft') actions.push(`<button class="btn small gold" id="mEdit">تعديل</button>`);
  if (S.role === 'employee' && r.status === 'rejected') actions.push(`<button class="btn small gold" id="mEdit">تعديل وإعادة إرسال</button>`);
  if (!arch && S.role === 'employee' && r.status === 'dup_returned') actions.push(`<button class="btn small gold" id="mDupKeep">اعتماد التقرير ده</button>`);
  if (!arch && S.role === 'employee' && (r.status === 'draft' || r.status === 'dup_returned')) actions.push(`<button class="btn small danger" id="mEmpDel">حذف التقرير</button>`);
  if (!arch && S.role === 'admin' && adminSession()) {
    if (r.status !== 'confirmed' && r.status !== 'submitted' && r.status !== 'canceled') actions.push(`<button class="btn small" id="mConfirm">اعتماد</button>`);
    if (r.status !== 'canceled') actions.push(`<button class="btn small danger" id="mCancel">إلغاء التقرير</button>`);
  }
  actions.push(`<button class="btn small ghost" onclick="__closeModal()">إغلاق</button>`);
  modal(`<h3>تقرير رقم ${fmtSeq(r.seq)} ${statusBadge(r.status, r)}${arch ? ' <span class="pill" style="background:#475569">مؤرشف</span>' : ''}</h3>
    <p class="hint">${fmtDate(r.date)} · ${shiftLabel(r)} · ${esc(r.place || '')} ${r.client ? '· ' + esc(r.client) : ''}</p>
    ${rowsHTML}
    <p style="margin-top:10px">ساعات العمل: <b>${fmt(t.work)}</b> · الانتظار: <b>${fmt(t.wait)}</b> · الخصم: <b>${fmt(t.discH)} ساعة</b></p>
    ${money}
    ${r.notes ? `<p class="hint">ملاحظات: ${esc(r.notes)}</p>` : ''}
    ${r.status === 'rejected' ? `<p style="color:#92400e"><b>راجع من التشغيل — محتاج تعديل:</b> ${esc(r.rejectReason || '—')}</p>` : ''}
    ${r.rev && r.rev.stage === 'done' ? `<p class="hint" style="color:#166534"><b>خلصت دورة المراجعة:</b> ${r.rev.resolved === 'ops_edit' ? 'التشغيل عدّله' : 'الموظف عدّله'}${r.rev.resolvedBy ? ' · ' + esc(actorName(r.rev.resolvedBy, r)) : ''}${r.rev.resolvedAt ? ' · ' + fmtDate(String(r.rev.resolvedAt).slice(0, 10)) : ''}${r.rev.reason ? ' · سبب الإلغاء الأصلي: ' + esc(r.rev.reason) : ''}</p>` : ''}
    <div class="acts" style="margin-top:12px;flex-wrap:wrap">${actions.join('')}</div>`, 'wide');
  $('#mPrint').onclick = () => { closeModal(); printReport(r); };
  if ($('#mXls')) $('#mXls').onclick = () => { exportContractorsXlsx([r], 'تقرير رقم ' + fmtSeq(r.seq), `report-${fmtSeq(r.seq)}-contractors.xlsx`); toast('نزل ملف إكسل التقرير'); };
  if ($('#mConfirm')) $('#mConfirm').onclick = async () => {
    try { const n = await approveWithDup(r); closeModal(); toast(n ? `اتعتمد التقرير، واتلغى ${n} تقرير مكرر أوتوماتيك` : 'تم اعتماد التقرير'); await api.refresh(); render(); }
    catch (e) { toast(e.message || 'حصل خطأ في الاعتماد'); }
  };
  if ($('#mCancel')) $('#mCancel').onclick = async () => { await api.updateReport(r.id, { status: 'canceled' }); closeModal(); toast('اتلغى التقرير'); };
  if ($('#mAccConfirm')) $('#mAccConfirm').onclick = () => {
    modal(`<h3>اعتماد التقرير رقم ${fmtSeq(r.seq)} من الحسابات</h3><p class="hint">التقرير هيبقى معتمد خلاص ومش محتاج مراجعة من إدارة التشغيل، ويفضل مكانه في تاب التقارير في يومه. تقدر ترجعه بعدين بـ«إلغاء وإعادة توجيه للتشغيل» لو محتاج تعديل.</p>
      <div class="acts" style="margin-top:10px"><button class="btn small gold" id="accGo">اعتماد</button><button class="btn small ghost" onclick="__closeModal()">رجوع</button></div>`);
    $('#accGo').onclick = async () => {
      try { const n = await approveWithDup(r); closeModal(); toast(n ? `اتعتمد التقرير، واتلغى ${n} تقرير مكرر أوتوماتيك` : 'اتعتمد التقرير من الحسابات — مش محتاج مراجعة التشغيل'); await api.refresh(); render(); }
      catch (e) { toast(e.message || 'مش مسموح'); }
    };
  };
  if ($('#mRevCancel')) $('#mRevCancel').onclick = () => {
    modal(`<h3>إلغاء التقرير رقم ${fmtSeq(r.seq)} وإعادة توجيهه للتشغيل</h3>
      <p class="hint">التقرير هيتشال من الكشوف والتقفيل، وهيوصل لإدارة التشغيل في «التقارير الملغية» تراجعه: يا تعدّله بنفسها، يا ترجّعه للموظف. اكتب سبب الإلغاء (إجباري — بيتسجل في سجل الحركات وهيبان للتشغيل والموظف).</p>
      <div class="field"><textarea id="rvWhy" rows="3" placeholder="مثال: ساعات اللودر مختلفة عن كشف المقاول"></textarea></div>
      <div class="acts" style="margin-top:10px"><button class="btn small danger" id="rvGo">إلغاء وإرسال للتشغيل</button><button class="btn small ghost" onclick="__closeModal()">رجوع</button></div>`);
    $('#rvGo').onclick = async () => {
      const why = ($('#rvWhy').value || '').trim();
      if (!why) { toast('لازم تكتب سبب الإلغاء'); return; }
      try { await api.review({ action: 'cancel', id: r.id, reason: why }); closeModal(); toast('اتلغى التقرير ووصل لإدارة التشغيل للمراجعة'); render(); }
      catch (e) { toast(e.message || 'مش مسموح'); }
    };
  };
  if ($('#mEmpDel')) $('#mEmpDel').onclick = () => {
    modal(`<h3>حذف التقرير رقم ${fmtSeq(r.seq)}</h3><p class="hint">التقرير هيتلغي ويشيله من قايمة تقاريرك، ومش هيروح للحسابات ولا التشغيل. الحركة بتتسجل باسمك. اكتب «حذف» للتأكيد.</p>
      <div class="field"><input id="empDelWhy" placeholder="حذف"></div>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button><button class="btn small danger" id="empDelGo">احذف التقرير</button></div>`);
    $('#empDelGo').onclick = async () => {
      if (($('#empDelWhy').value || '').trim() !== 'حذف') { toast('اكتب «حذف» للتأكيد'); return; }
      try { await api.call('POST', '/api/dup-action', { action: 'self-delete', ids: [r.id] }); closeModal(); toast('اتحذف التقرير'); await api.refresh(); render(); }
      catch (e) { toast(e.message || 'مش مسموح'); }
    };
  };
  if ($('#mDupKeep')) $('#mDupKeep').onclick = () => {
    const g0 = r.dupRet && r.dupRet.g;
    const keyOf2 = (x) => [x.date, x.shift, normName((x.contractors || []).map(c => c.name).join('|')), normName(x.place || '')].join('|');
    const group = (S.reports || []).filter(x => x.status === 'dup_returned' && (g0 ? (x.dupRet && x.dupRet.g === g0) : keyOf2(x) === keyOf2(r)));
    modal(`<h3>اعتماد التقرير رقم ${fmtSeq(r.seq)}</h3><p>التقرير ده هيرجع «بانتظار الاعتماد»، وباقي ${Math.max(0, group.length - 1)} تقرير في نفس المجموعة هيتحذفوا. متأكد؟</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button><button class="btn small gold" id="mDupKeepGo">أيوه، اعتمد</button></div>`);
    $('#mDupKeepGo').onclick = async () => {
      try {
        await api.call('POST', '/api/dup-action', { action: 'resolve', ids: group.map(x => x.id), keepId: r.id });
        closeModal(); toast('اتعتمد التقرير ورجع للاعتماد');
        S.dupRes = ''; S.dupKeep = ''; await api.refresh(); render();
      } catch (e) { toast(e.message || 'حصل خطأ'); }
    };
  };
  if ($('#mReact')) $('#mReact').onclick = () => confirmReactivate(r);
  if ($('#mOpsEdit')) $('#mOpsEdit').onclick = () => {
    S.draft = {
      editingId: r.id, editingSeq: r.seq, editingStatus: r.status, opsEdit: true, rejectReason: r.rejectReason || '',
      date: r.date, shift: r.shift, shiftStart: r.shiftStart || '', shiftEnd: r.shiftEnd || '', place: r.place, client: r.client, cargo: r.cargo, equipCount: r.equipCount || '', supervisor: r.supervisor,
      contractors: (r.contractors || []).map(c => ({ name: c.name, rows: (c.rows || []).map(x => ({ ...x, work: '' })) })),
      notes: r.notes, employeeName: r.employee?.name || '', employeePhone: r.employee?.phone || '', signature: r.signature || ''
    };
    S.tab = 'new'; closeModal(); renderChrome(); render(); window.scrollTo(0, 0);
  };
  if ($('#mReject')) $('#mReject').onclick = () => {
    modal(`<h3>توجيه التقرير رقم ${fmtSeq(r.seq)} للموظف</h3><p class="hint">التقرير مش بيترفض — بيرجع للموظف عشان يعدّله. هيظهر عنده في تاب «الملغي» بعلامة إنه راجع من التشغيل ومحتاج تعديل، واول ما يبعته تاني بيوصلك من جديد بانتظار الاعتماد.</p>
      <div class="field"><textarea id="rjWhy" rows="3" placeholder="اكتب للموظف اللي محتاج تعديله"></textarea></div>
      <div class="acts" style="margin-top:10px"><button class="btn small danger" id="rjGo">توجيه للموظف</button><button class="btn small ghost" onclick="__closeModal()">رجوع</button></div>`);
    $('#rjGo').onclick = async () => { if (!($('#rjWhy').value || '').trim()) { toast('لازم تكتب اللي محتاج تعديله'); return; } try { await api.updateReport(r.id, { status: 'rejected', rejectReason: ($('#rjWhy').value || '').trim() }); closeModal(); toast('التقرير اتوجّه للموظف'); } catch (e) { toast(e.message || 'مشكلة'); } };
  };
  if ($('#mReroute')) $('#mReroute').onclick = () => {
    modal(`<h3>إعادة توجيه التقرير رقم ${fmtSeq(r.seq)}</h3><p class="hint">التقرير معتمد${r.dayClosed ? ' ومتقفل ورديته' : ''}. هيرجع للموظف في تاب «الملغي» بنفس رقمه، يعدّله ويعيد إرساله. اكتب سبب الإعادة (إجباري — الموظف هيشوفه).</p>
      <div class="field"><textarea id="rjWhy" rows="3" placeholder="مثال: ساعات الانتظار ناقصة، صحّحها وابعت تاني"></textarea></div>
      <div class="acts" style="margin-top:10px"><button class="btn small danger" id="rjGo">إعادة توجيه</button><button class="btn small ghost" onclick="__closeModal()">رجوع</button></div>`);
    $('#rjGo').onclick = async () => { if (!($('#rjWhy').value || '').trim()) { toast('لازم تكتب سبب الإعادة'); return; } try { await api.updateReport(r.id, { status: 'rejected', rejectReason: ($('#rjWhy').value || '').trim() }); closeModal(); toast('التقرير رجع للموظف بنفس رقمه'); } catch (e) { toast(e.message || 'مشكلة'); } };
  };
  if ($('#mEdit')) $('#mEdit').onclick = () => {
    S.draft = {
      editingId: r.id, editingSeq: r.seq, editingStatus: r.status, rejectReason: r.rejectReason || '',
      reviewReturn: !!(r.rev && r.rev.stage === 'employee'),
      date: r.date, shift: r.shift, shiftStart: r.shiftStart || '', shiftEnd: r.shiftEnd || '', place: r.place, client: r.client, cargo: r.cargo, equipCount: r.equipCount || '', supervisor: r.supervisor,
      contractors: (r.contractors || []).map(c => ({ name: c.name, rows: (c.rows || []).map(x => ({ ...x, work: '' })) })),
      notes: r.notes, employeeName: r.employee?.name || '', employeePhone: r.employee?.phone || '', signature: r.signature || ''
    };
    S.tab = 'new'; closeModal(); renderChrome(); render();
  };
}

/* ================= print ================= */
function sheetHTML(rep, copy) {
  const t = rep.totals || totalsOf(rep);
  const money = copy === 'accounting';
  const equipCount = (rep.contractors || []).reduce((a, c) => a + (c.rows || []).length, 0);
  const cols = money
    ? ['#', 'المعدة', 'الكود', 'من', 'إلى', 'ساعات الانتظار', 'ساعات العمل', 'خصم ساعات', 'خصم نقدي', 'توقفات', 'سعر الساعة', 'سعر الانتظار', 'المستحق', 'ملاحظات']
    : ['#', 'المعدة', 'الكود', 'من', 'إلى', 'ساعات الانتظار', 'ساعات العمل', 'خصم ساعات', 'توقفات', 'ملاحظات'];
  let i = 0;
  const maySpill = equipCount > 12;
  const body = (rep.contractors || []).map((c) => `
    <div class="cname" style="margin-top:6px;font-size:10pt;font-weight:700">المقاول: ${esc(c.name || '—')}</div>
    <div class="tblwrap"><table class="${money ? 'acc' : ''}">
      <thead>${maySpill ? `<tr class="pgtag"><th colspan="${cols.length}">تقرير رقم ${fmtSeq(rep.seq)} · المقاول: ${esc(c.name || '—')} · ${money ? 'نسخة الحسابات' : 'نسخة إدارة التشغيل'}</th></tr>` : ''}<tr>${cols.map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>
      ${(c.rows || []).map(r => {
        i++;
        const cc = rowCalc(r, c.name);
        const cells = [`${i}`, esc(eqName(r)), esc(r.code), esc(r.start || '—'), esc(r.end || '—'),
          fmt(cc.wait), fmt(cc.work), fmt(cc.discH)];
        if (money) cells.push(fmt(num(r.discCash)), fmt(num(r.stop)), fmt(num(cc.rate.work)), fmt(cc.waitRate), fmt(Math.round(cc.money)));
        else cells.push(fmt(num(r.stop)));
        cells.push((noDrvOf(r) ? '[انتظار بدون سائق] ' : '') + esc(r.note || ''));
        return `<tr>${cells.map(v => `<td>${v}</td>`).join('')}</tr>`;
      }).join('')}
      </tbody>
    </table></div>`).join('');

  return `
  <section class="sheet">
    ${printBrand()}
    <div class="hdr">
      <div>
        <h2>تقرير معدات</h2>
        <div style="font-size:9.5pt">${esc(rep.place || '')}${rep.client ? ' — ' + esc(rep.client) : ''}</div>
      </div>
      <div class="meta">
        <div class="seqbig">رقم التقرير: <b>${fmtSeq(rep.seq)}</b></div>
        <div><b>التاريخ:</b> ${fmtDate(rep.date)}</div>
        <div><b>الوردية:</b> ${shiftLabel(rep)}</div>
      </div>
    </div>
    <div class="kv">
      <div><b>اسم الباخرة / مكان العمل:</b> ${esc(rep.place || '—')}</div>
      <div><b>العميل:</b> ${esc(rep.client || '—')}</div>
      <div><b>نوع البضاعة:</b> ${esc(rep.cargo || '—')}</div>
      <div><b>عدد المعدات:</b> ${esc(rep.equipCount || '') || equipCount}</div>
    </div>
    ${body}
    <div class="notes"><b>ملاحظات:</b> ${esc(rep.notes || '')}</div>
    <div class="kv kv3">
      <div><b>اسم الموظف:</b> ${esc(rep.employee?.name || '—')}</div>
      <div><b>رقم التليفون:</b> ${esc(rep.employee?.phone || '—')}</div>
      <div><b>مشرف الوردية:</b> ${esc(rep.supervisor || '—')}</div>
    </div>
    <div class="foot">
      <div class="box">توقيع الموظف ${rep.signature ? `<div><img class="sigimg" src="${rep.signature}" alt=""></div>` : ''}</div>
      <div class="box">توقيع مشرف الوردية</div>
      <div class="box">${money ? 'الحسابات' : 'إدارة التشغيل'}</div>
    </div>
    <div class="copy">${money ? 'نسخة الحسابات' : 'نسخة إدارة التشغيل'} — تقرير رقم ${fmtSeq(rep.seq)}</div>
  </section>`;
}
function printReport(rep) {
  S.printing = true;
  const copies = seesMoney() ? ['ops', 'accounting'] : ['ops'];
  view.innerHTML = `
    <div class="card noprint" style="display:flex;gap:8px;align-items:center;justify-content:space-between">
      <div><b>معاينة الطباعة</b><div class="hint">مقاس A4 · ${copies.length === 2 ? 'نسختين' : 'نسخة واحدة'}</div></div>
      <div style="display:flex;gap:8px">
        <button class="btn small gold" id="doPrint">طباعة</button>
        <button class="btn small ghost" id="backList">رجوع</button>
      </div>
    </div>
    ${copies.map(c => sheetHTML(rep, c)).join('')}`;
  $('#doPrint').onclick = () => window.print();
  $('#backList').onclick = () => { S.printing = false; S.tab = S.role === 'employee' ? 'mine' : 'list'; renderChrome(); render(); };
}

/* ================= prices ================= */
function renderEquip(ro) {
  if (ro === undefined) ro = S.tab !== 'pricing';
  const canSee = S.role === 'accounting' || (S.role === 'admin' && !!adminSession());
  if (!canSee) { renderForm(); return; }
  if (S.eqView && !contractorsAll().includes(S.eqView)) S.eqView = null;
  if (S.eqView) renderContractorEquip(S.eqView, ro); else renderContractorsList(ro);
}
function renderContractorsList(ro) {
  const names = contractorsAll();
  const q = (S.eqQuery || '').trim().toLowerCase();
  const cnt = (n) => (S.equipment || []).filter(e => normName(e.contractor) === normName(n)).length + derivedEquipFor(n).length;
  const missing = (n) => derivedEquipFor(n).length + (S.equipment || []).filter(e => normName(e.contractor) === normName(n) && !((e.work || 0) > 0 || (e.wait || 0) > 0 || (e.wait_nd || 0) > 0)).length;
  const shown = names.filter(n => !q || n.toLowerCase().includes(q));
  const rows = shown.length ? shown.map(n => {
    const m = missing(n);
    const st = m ? `<span style="color:#dc2626;font-weight:700">${m} بدون سعر</span>` : '<span style="color:#16a34a;font-weight:700">كلها متسعّرة</span>';
    return `<div class="rep" data-ct="${esc(n)}"><div class="seq ${m ? 'bad' : 'ok'}" title="${m ? m + ' معدة بدون أسعار' : 'كل المعدات متسعّرة'}">${m ? m : '✓'}</div><div class="body"><div class="t">${esc(n)}</div><div class="m">${cnt(n)} معدة · ${st}</div></div><span style="color:var(--muted)">‹</span></div>`;
  }).join('') : `<div class="empty">${names.length ? 'مفيش نتايج.' : 'لسه مفيش مقاولين. ضيف أول مقاول من فوق.'}</div>`;
  view.innerHTML = `
    ${ro ? `<div class="card"><div class="hint">عرض فقط — إضافة مقاول أو معدة أو تغيير سعر بيتعمل من تبويب «إضافة سعر».</div></div>` : ''}
    ${ro ? '' : `<div class="card">
      <h2><span class="n">+</span> إضافة مقاول</h2>
      <div style="display:flex;gap:8px"><input id="ctN" placeholder="اسم المقاول" style="flex:1;font:inherit;padding:12px;border:1px solid var(--line);border-radius:12px"><button class="btn gold small" id="ctAdd">إضافة</button></div>
      <p class="hint" style="margin-top:8px">اكتب اسم المقاول، وبعدها افتحه وسجّل معداته وأسعارها. الأسعار ظاهرة للحسابات والمسؤولين بس.</p>
    </div>`}
    ${names.length > 6 ? `<div class="card" style="padding:12px"><div class="field"><label>بحث</label><input id="eqQ" value="${esc(S.eqQuery || '')}" placeholder="ابحث باسم المقاول"></div></div>` : ''}
    <div class="card"><h2>المقاولين <span class="pill" style="margin-inline-start:6px">${names.length}</span></h2>
      ${rows}
    </div>`;
  if ($('#ctAdd')) $('#ctAdd').onclick = async () => { const nm = $('#ctN').value.trim(); try { await api.ctAdd(nm); toast('اتضاف المقاول'); S.eqView = nm; renderEquip(); } catch (e) { toast(e.message || 'مشكلة'); } };
  if ($('#eqQ')) $('#eqQ').oninput = (e) => { S.eqQuery = e.target.value; const pos = e.target.selectionStart; renderContractorsList(); const el = $('#eqQ'); el.focus(); el.setSelectionRange(pos, pos); };
  $$('[data-ct]').forEach(n => n.onclick = () => { S.eqView = n.dataset.ct; S.eqQuery = ''; renderEquip(); window.scrollTo(0, 0); });
}
function renderContractorEquip(name, ro) {
  const list = (S.equipment || []).filter(e => normName(e.contractor) === normName(name)).sort((x, y) => x.name.localeCompare(y.name, 'ar'));
  const extra = derivedEquipFor(name).sort((x, y) => x.name.localeCompare(y.name, 'ar'));
  if (ro) {
    const tdS = 'border:1px solid #e2e8f0;padding:6px;text-align:center';
    view.innerHTML = `
    <div class="card" style="display:flex;align-items:center;gap:10px">
      <button class="btn ghost small" id="eqBack">→ المقاولين</button>
      <div style="flex:1;min-width:0"><b style="font-size:16px">${esc(name)}</b><div class="hint">${list.length + extra.length} معدة · عرض فقط — التعديل من تبويب «إضافة سعر»</div></div>
    </div>
    <div class="card"><h2>معدات ${esc(name)}</h2>
      ${(list.length || extra.length) ? `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
        <tr style="background:#f1f5f9"><th style="${tdS}">المعدة</th><th style="${tdS}">الكود</th><th style="${tdS}">سعر العمل / ساعة</th><th style="${tdS}">سعر الانتظار / ساعة</th><th style="${tdS}">بدون سائق (مبلغ مقطوع)</th></tr>
        ${list.map(e => `<tr><td style="${tdS}">${esc(e.name)}</td><td style="${tdS}">${esc(e.code || '—')}</td><td style="${tdS}">${fmt(e.work || 0)}</td><td style="${tdS}">${fmt(e.wait || 0)}</td><td style="${tdS}">${fmt(e.wait_nd || 0)}</td></tr>`).join('')}
        ${extra.map(x => `<tr style="background:#fff8e6"><td style="${tdS}">${esc(x.name)}</td><td style="${tdS}">${esc(x.code || '—')}</td><td style="${tdS}" colspan="3">لسه متسعّرتش — سعّرها من تبويب «إضافة سعر»</td></tr>`).join('')}
      </table></div>` : '<div class="empty">مفيش معدات للمقاول ده لسه.</div>'}
    </div>`;
    $('#eqBack').onclick = () => { S.eqView = null; renderEquip(); };
    return;
  }
  view.innerHTML = `
    <div class="card" style="display:flex;align-items:center;gap:10px">
      <button class="btn ghost small" id="eqBack">→ المقاولين</button>
      <div style="flex:1;min-width:0"><b style="font-size:16px">${esc(name)}</b><div class="hint">${list.length} معدة</div></div>
      <button class="btn ghost small" id="ctRen">تغيير الاسم</button>
    </div>
    <div class="card">
      <h2><span class="n">+</span> إضافة معدة لـ ${esc(name)}</h2>
      <div class="grid">
        <div class="field"><label>المعدة</label><input id="eqN" list="dlEqT" placeholder="مثال: حفار هيتاشي ZX200"><datalist id="dlEqT">${Array.from(new Set([...typesAll(), ...(S.equipment || []).map(e => e.name)])).map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
        <div class="field"><label>الكود</label><input id="eqK" placeholder="اختياري"></div>
        <div class="field"><label>سعر ساعة العمل</label><input id="eqW" inputmode="decimal"></div>
        <div class="field"><label>سعر ساعة الانتظار</label><input id="eqWt" inputmode="decimal" placeholder="نص السعر"></div>
        <div class="field" style="grid-column:1/-1"><label>سعر الانتظار بدون سائق (مبلغ مقطوع للوردية)</label><input id="eqWnd" inputmode="decimal"></div>
      </div>
      <button class="btn gold" id="eqAdd" style="width:100%;margin-top:10px">إضافة المعدة</button>
    </div>
    <div class="card"><h2>معدات ${esc(name)}</h2>
      ${extra.length ? extra.map((x, xi) => `<div class="eq eqrow" style="background:#fff8e6">
        <div class="hint" style="margin-bottom:6px">من التقارير — سجّل سعرها عشان التقارير الجديدة تلقطه تلقائي</div>
        <div class="grid">
          <div class="field"><label>المعدة</label><input value="${esc(x.name)}" disabled></div>
          <div class="field"><label>الكود</label><input value="${esc(x.code || '')}" disabled></div>
          <div class="field"><label>سعر العمل / ساعة</label><input data-dwork="${xi}" inputmode="decimal"></div>
          <div class="field"><label>سعر الانتظار / ساعة</label><input data-dwait="${xi}" inputmode="decimal" placeholder="نص السعر"></div>
          <div class="field" style="grid-column:1/-1"><label>سعر الانتظار بدون سائق (مبلغ مقطوع للوردية)</label><input data-dwnd="${xi}" inputmode="decimal"></div>
        </div>
        <div style="display:flex;gap:6px;margin-top:8px"><button class="btn small gold" data-dsave="${xi}">حفظ السعر</button></div></div>`).join('') : ''}
      ${list.length ? list.map(e => `<div class="eq eqrow" data-eid="${esc(e.id)}" style="background:#fff">
        <div class="grid">
          <div class="field"><label>المعدة</label><input data-f="name" list="dlEqT" value="${esc(e.name)}"></div>
          <div class="field"><label>الكود</label><input data-f="code" value="${esc(e.code || '')}"></div>
          <div class="field"><label>سعر العمل / ساعة</label><input data-f="work" inputmode="decimal" value="${e.work ?? ''}"></div>
          <div class="field"><label>سعر الانتظار / ساعة</label><input data-f="wait" inputmode="decimal" value="${e.wait ?? ''}"></div>
          <div class="field"><label>سعر الانتظار بدون سائق (مبلغ مقطوع للوردية)</label><input data-f="waitND" inputmode="decimal" value="${e.wait_nd ?? ''}"></div>
        </div>
        <div style="display:flex;gap:6px;margin-top:8px"><button class="btn small gold" data-eqsave="${esc(e.id)}">حفظ</button><button class="btn small danger" data-eqdel="${esc(e.id)}">حذف</button></div></div>`).join('') : '<div class="empty">لسه مفيش معدات للمقاول ده. ضيف أول معدة من فوق.</div>'}
      <button class="btn danger small" id="ctDel" style="width:100%;margin-top:6px">حذف المقاول ومعداته</button>
    </div>`;
  const val = (id) => ($(id).value || '').trim();
  $('#eqBack').onclick = () => { S.eqView = null; renderEquip(); };
  $('#ctRen').onclick = async () => { const to = prompt('الاسم الجديد للمقاول', name); if (!to || to.trim() === name) return; try { await api.ctRename(name, to.trim()); S.eqView = to.trim(); toast('اتغير الاسم'); renderEquip(); } catch (e) { toast(e.message || 'مشكلة'); } };
  $('#ctDel').onclick = async () => { if (!(await confirmBox(`حذف ${name} وكل معداته (${list.length})؟ التقارير القديمة بتحتفظ بالأسعار اللي اتسجلت وقت التسليم.`))) return; await api.ctDel(name); S.eqView = null; toast('اتحذف المقاول'); renderEquip(); };
  $('#eqAdd').onclick = async () => {
    try {
      const w = num(val('#eqW'));
      await api.eqSave({ contractor: name, name: val('#eqN'), type: val('#eqN'), code: val('#eqK'), work: w, wait: num(val('#eqWt')) || Math.round(w / 2), waitND: num(val('#eqWnd')) });
      toast('اتضافت المعدة'); renderEquip();
    } catch (e) { toast(e.message || 'مشكلة'); }
  };
  $$('[data-dsave]').forEach(b => b.onclick = async () => {
    const x = extra[+b.dataset.dsave], row = b.closest('.eqrow');
    const w = num(row.querySelector(`[data-dwork="${b.dataset.dsave}"]`).value);
    const wt = num(row.querySelector(`[data-dwait="${b.dataset.dsave}"]`).value) || Math.round(w / 2);
    const wnd = num(row.querySelector(`[data-dwnd="${b.dataset.dsave}"]`).value);
    if (!w) { toast('اكتب سعر ساعة العمل'); return; }
    try { await api.eqSave({ contractor: name, name: x.name, type: x.type, code: x.code || '', work: w, wait: wt, waitND: wnd }); toast('اتسجلت المعدة بسعرها'); renderEquip(); } catch (e) { toast(e.message || 'مشكلة'); }
  });
  $$('[data-eqsave]').forEach(b => b.onclick = async () => {
    const row = b.closest('.eqrow'), cur = eqOf(b.dataset.eqsave); const g = (f) => row.querySelector(`[data-f=${f}]`).value.trim();
    try { await api.eqSave({ id: cur.id, contractor: cur.contractor, name: g('name'), type: g('name'), code: g('code'), work: num(g('work')), wait: num(g('wait')), waitND: num(g('waitND')) }); toast('اتحفظت'); renderEquip(); } catch (e) { toast(e.message || 'مشكلة'); }
  });
  $$('[data-eqdel]').forEach(b => b.onclick = async () => {
    if (!(await confirmBox('حذف المعدة دي؟ التقارير القديمة بتحتفظ بالسعر اللي اتسجل وقت التسليم.'))) return;
    await api.eqDel(b.dataset.eqdel); toast('اتحذفت'); renderEquip();
  });
}

/* ================= health (admin dashboard) ================= */
const PING_KEY = 'eq_pinglog';
function readPings() { try { return JSON.parse(localStorage.getItem(PING_KEY) || '[]'); } catch (e) { return []; } }
function addPing(p) {
  const all = readPings();
  all.push({ t: new Date().toISOString(), ...p });
  localStorage.setItem(PING_KEY, JSON.stringify(all.slice(-20)));
}
function bytesOfReports() {
  try { return new Blob([JSON.stringify(S.reports || [])]).size; } catch (e) { return 0; }
}
function kb(n) { return (n / 1024).toFixed(n < 102400 ? 1 : 0) + ' كيلو'; }
function healthVerdict() {
  const pings = readPings();
  const last = pings[pings.length - 1];
  const last5 = pings.slice(-5);
  const avg = last5.length ? Math.round(last5.reduce((a, p) => a + (p.ms || 0), 0) / last5.length) : null;
  const errs = readErrs();
  const hourAgo = Date.now() - 3600e3;
  const recentErrs = errs.filter(e => new Date(e.t).getTime() > hourAgo).length;
  let state = 'stable';
  if (!last) state = 'unknown';
  else if (!last.ok) state = 'down';
  else if (avg > 1200 || recentErrs > 0) state = 'warn';
  return { last, avg, recentErrs, errs, pings, state };
}

async function renderHealth(runTest) {
  if (runTest) { for (let i = 0; i < 3; i++) { const r = await api.ping(); addPing(r); } }
  else if (!readPings().length) { addPing(await api.ping()); }
  const h = healthVerdict();
  const label = { stable: 'مستقر', warn: 'فيه تنبيه', down: 'مشكلة في الاتصال', unknown: 'لسه مفيش قياس' }[h.state];
  const color = { stable: '#12805c', warn: '#b8860b', down: '#b3261e', unknown: '#5b6b7c' }[h.state];
  const bytes = bytesOfReports();
  const quota = 1024 * 1024 * 1024;
  const pct = Math.min(100, (bytes / quota) * 100);
  const projId = (typeof firebaseConfig !== 'undefined' && firebaseConfig.projectId) || '<PROJECT_ID>';
  const isLocal = api.mode === 'local';
  const shownLabel = isLocal ? 'معاينة محلية' : label;
  const shownColor = isLocal ? '#5b6b7c' : color;
  const mem = (typeof performance !== 'undefined' && performance.memory)
    ? { used: Math.round(performance.memory.usedJSHeapSize / 1048576), limit: Math.round(performance.memory.jsHeapSizeLimit / 1048576) }
    : null;
  const errs = h.errs.slice(-8).reverse();
  view.innerHTML = `
    <div class="card">
      <h2><span class="n">ح</span> حالة النظام</h2>
      <p class="hint" style="margin:-4px 0 10px">مراقبة الاتصال بقاعدة البيانات وسرعة الرد وحجم البيانات وأخطاء الأجهزة.</p>
      <div class="eq" style="background:${shownColor};color:#fff;border:0">
        <div class="head" style="color:#fff"><span class="idx" style="background:rgba(255,255,255,.2)">${h.state === 'stable' ? '✓' : '!'}</span>
          <b style="font-size:16px">${shownLabel}</b></div>
        <div style="padding:0 12px 12px;font-size:13px;opacity:.95">
          ${h.last ? (h.last.ok ? `آخر رد ${isLocal ? '(معاينة محلية)' : 'من قاعدة البيانات'}: ${h.last.ms} مللي ثانية` : `آخر محاولة فشلت: ${esc(h.last.error || '')}`) : 'اضغط «اختبار الاتصال»'}
          ${h.avg != null ? ` · المتوسط: ${h.avg} مللي` : ''}
        </div>
      </div>
      <button class="btn gold" id="runTest" style="width:100%;margin-top:10px">اختبار الاتصال الآن</button>
      ${isLocal ? '<p class="hint" style="margin:8px 0 0">إنت في معاينة محلية على المتصفح، فالأرقام دي مش من قاعدة بيانات حقيقية. بعد التشغيل على السيرفر بتتقاس فعلًا.</p>' : ''}
    </div>

    <div class="card">
      <h2><span class="n">١</span> الاتصال وقاعدة البيانات</h2>
      <div class="grid">
        <div class="field"><label>الوضع</label><div><b>${api.mode === 'firestore' ? 'Firebase متصل' : (api.mode === 'server' ? 'سيرفر الشركة (SQLite)' : 'معاينة محلية (مفيش قاعدة بيانات)')}</b></div></div>
        <div class="field"><label>حالة الشبكة</label><div><b>${navigator.onLine ? 'الجهاز متصل بالإنترنت' : 'الجهاز مش متصل'}</b></div></div>
        <div class="field"><label>عدد التقارير</label><div><b>${fmt((S.reports || []).length)}</b></div></div>
        <div class="field"><label>آخر تقرير</label><div><b>${(S.reports || []).length ? '#' + fmtSeq(S.reports[0].seq) + ' · ' + fmtDate(S.reports[0].date || '') : '—'}</b></div></div>
      </div>
      <p class="hint" style="margin-top:8px">الاختبار بيكتب سطر صغير في قاعدة البيانات ويقراه تاني، فلو رد يبقى الاتصال شغال فعلًا مش مجرد إن الجهاز على النت.</p>
    </div>

    <div class="card">
      <h2><span class="n">٢</span> المساحة</h2>
      <div class="usage"><span style="width:${Math.max(pct, 0.5).toFixed(1)}%"></span></div>
      <p class="hint" style="margin:8px 0 0">حجم التقارير الحالية: <b>${kb(bytes)}</b> من أصل ١ جيجا في الخطة المجانية (${pct.toFixed(1)}%).</p>
      <div class="grid" style="margin-top:6px">
        <div class="field"><label>ذاكرة المتصفح على الجهاز</label><div><b>${mem ? mem.used + ' من ' + mem.limit + ' ميجا' : 'المتصفح مش بيوفر الرقم'}</b></div></div>
        <div class="field"><label>ذاكرة الجهاز</label><div><b>${(navigator.deviceMemory ? navigator.deviceMemory + ' جيجا' : '—')}</b></div></div>
      </div>
      <p class="hint">الرقم ده تقدير لحجم بيانات التقارير نفسها. المساحة الكاملة والقراءات والكتابات اليومية بتتشوف من لوحة Firebase → Usage.</p>
      <a class="btn ghost small" href="https://console.firebase.google.com/project/${projId}/usage" target="_blank" rel="noopener" style="display:inline-block;text-decoration:none">فتح لوحة الاستخدام</a>
    </div>

    <div class="card">
      <h2><span class="n">٣</span> سجل الأخطاء (${h.errs.length})</h2>
      <p class="hint" style="margin:-4px 0 10px">آخر الأخطاء اللي حصلت على الأجهزة اللي فتحت السيستم من المتصفح ده. آخر ساعة: ${h.recentErrs}.</p>
      ${errs.length ? errs.map(e => `<div class="rep" style="cursor:default">
        <div class="seq" style="font-size:10px">${esc(new Date(e.t).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }))}</div>
        <div class="body"><div class="t" style="font-size:13px">${esc(e.kind)}</div><div class="m" style="word-break:break-word">${esc(e.msg)}</div></div>
      </div>`).join('') : '<div class="empty">مفيش أخطاء مسجلة</div>'}
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn ghost small" id="errRefresh">تحديث</button>
        <button class="btn ghost small" id="errClear">مسح السجل</button>
      </div>
      <p class="hint" style="margin-top:8px">الأخطاء بتتسجل على الجهاز اللي حصل عليها الخطأ. لجمعها من كل الأجهزة في مكان واحد محتاج خدمة مراقبة خارجية، ودي مش على الخطة المجانية.</p>
    </div>

    <div class="card">
      <h2><span class="n">٤</span> آخر القياسات</h2>
      ${h.pings.length ? `<div class="grid">${h.pings.slice(-6).reverse().map(p => `
        <div class="field"><label>${esc(new Date(p.t).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }))}</label>
        <div><b style="color:${p.ok ? '#12805c' : '#b3261e'}">${p.ok ? p.ms + ' مللي' : 'فشل'}</b></div></div>`).join('')}</div>`
      : '<div class="empty">مفيش قياسات</div>'}
    </div>`;

  if (api.mode === 'server') {
    api.call('GET', '/api/stats').then((st) => {
      const card = document.createElement('div'); card.className = 'card';
      card.innerHTML = `<h2><span class="n">س</span> السيرفر</h2><div class="grid">
        <div class="field"><label>ذاكرة السيرفر المستخدمة</label><div><b>${st.rssMB} ميجا من ${st.totalMemMB} (فاضل ${st.freeMemMB})</b></div></div>
        <div class="field"><label>حِمل المعالج</label><div><b>${st.load.map(x => x.toFixed(2)).join(' / ')}</b></div></div>
        <div class="field"><label>مساحة القرص الفاضية</label><div><b>${st.diskFreeMB != null ? st.diskFreeMB + ' ميجا من ' + st.diskTotalMB : '—'}</b></div></div>
        <div class="field"><label>حجم قاعدة البيانات</label><div><b>${kb(st.dbBytes)}</b></div></div>
        <div class="field"><label>مدة التشغيل</label><div><b>${Math.floor(st.uptimeSec / 3600)} ساعة</b></div></div>
        <div class="field"><label>نسخة Node</label><div><b>${esc(st.node)}</b></div></div></div>`;
      view.insertBefore(card, view.children[1]);
    }).catch(() => {});
    api.call('GET', '/api/errors').then((list) => {
      const box = document.createElement('div'); box.className = 'card';
      box.innerHTML = `<h2><span class="n">٥</span> أخطاء كل الأجهزة (${list.length})</h2>` + (list.length ? list.slice(0, 10).map(e => `<div class="rep" style="cursor:default"><div class="seq" style="font-size:10px">${esc(new Date(e.t).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }))}</div><div class="body"><div class="t" style="font-size:13px">${esc(e.username || '')} · ${esc(e.kind)}</div><div class="m" style="word-break:break-word">${esc(e.msg)}</div></div></div>`).join('') : '<div class="empty">مفيش أخطاء</div>');
      view.appendChild(box);
    }).catch(() => {});
    api.call('GET', '/api/audit').then((rows) => {
      const ab = document.createElement('div'); ab.className = 'card';
      ab.innerHTML = `<h2><span class="n">٦</span> سجل الحركات (آخر 30)</h2>` + (rows.length ? rows.slice(0, 30).map(a => `<div class="rep" style="cursor:default"><div class="seq" style="font-size:10px">${esc(String(a.t).slice(5, 10))}</div><div class="body"><div class="t" style="font-size:13px">${esc(a.username || '')} · ${esc(a.action)}</div><div class="m">${esc(a.target || '')} · ${esc(String(a.t).slice(11, 16))}</div></div></div>`).join('') : '<div class="empty">مفيش حركات لسه</div>');
      view.appendChild(ab);
    }).catch(() => {});
  }
  $('#runTest').onclick = () => renderHealth(true);
  $('#errRefresh').onclick = () => renderHealth(false);
  $('#errClear').onclick = () => { clearErrs(); toast('اتمسح سجل الأخطاء'); renderHealth(false); };
}

/* ================= vault (encrypted backup, admin only) ================= */
const BK_KEY = 'eq_lastbackup';
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (t) => Uint8Array.from(atob(t), c => c.charCodeAt(0));
async function deriveKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encryptBackup(obj, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return JSON.stringify({ app: 'equip-vault', v: 1, kdf: 'PBKDF2-SHA256-250000', alg: 'AES-256-GCM', salt: b64(salt), iv: b64(iv), data: b64(data) });
}
async function decryptBackup(text, pass) {
  const f = JSON.parse(text);
  if (f.app !== 'equip-vault') throw new Error('not a vault file');
  const key = await deriveKey(pass, unb64(f.salt));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv) }, key, unb64(f.data));
  return JSON.parse(new TextDecoder().decode(plain));
}
function backupAgeDays() {
  const t = localStorage.getItem(BK_KEY);
  return t ? Math.floor((Date.now() - new Date(t).getTime()) / 86400e3) : null;
}

function renderVault() {
  if (!adminSession()) { renderAdminLogin(); return; }
  const age = backupAgeDays();
  const last = localStorage.getItem(BK_KEY);
  const overdue = age === null || age >= 7;
  view.innerHTML = `
    <div class="card">
      <h2><span class="n">خ</span> الخزنة</h2>
      <p class="hint" style="margin:-4px 0 10px">نسخة كاملة من كل بيانات السيستم، مشفرة بكلمة سر من عندك. المسؤولين بس يشوفوها.</p>
      <div class="eq" style="background:${overdue ? '#b8860b' : '#12805c'};color:#fff;border:0">
        <div style="padding:12px;font-size:14px"><b>${last ? 'آخر نسخة: ' + new Date(last).toLocaleString('ar-EG') : 'لسه مفيش نسخة احتياطية'}</b>
        <div style="font-size:12.5px;margin-top:4px">${overdue ? 'اعمل نسخة دلوقتي. المفروض مرة كل أسبوع.' : 'تمام، النسخة حديثة (' + age + ' يوم).'}</div></div>
      </div>
    </div>
    <div class="card">
      <h2><span class="n">١</span> نسخة مشفرة بلمسة واحدة</h2>
      <div class="field" style="margin-bottom:8px"><label>كلمة سر النسخة (احفظها، من غيرها الملف مينفتحش)</label><input id="vkPass" type="password" placeholder="٨ حروف على الأقل" autocomplete="new-password"></div>
      <div class="field" style="margin-bottom:10px"><label>تأكيد كلمة السر</label><input id="vkPass2" type="password" autocomplete="new-password"></div>
      <button class="btn gold" id="vkExport" style="width:100%">تنزيل نسخة مشفرة</button>
      <p class="hint" style="margin-top:8px">فيها: كل التقارير بالتوقيعات، الأسعار وأنواع المعدات، وعداد الترقيم. مش فيها كلمات سر المسؤولين.</p>
    </div>
    <div class="card">
      <h2><span class="n">٢</span> نسخ يومية تلقائية</h2>
      <p class="hint" style="margin:-4px 0 8px">السيرفر بيحفظ نسخة كاملة لوحده أول ما البيانات تتغير كل يوم. دوس على أي يوم لتحميل نسخته.</p>
      <div id="bkDays"><div class="hint">بيحمّل…</div></div>
      <a class="btn small" href="/api/backup" style="display:block;text-align:center;margin-top:8px">تحميل نسخة كاملة دلوقتي</a>
    </div>
    <div class="card">
      <h2><span class="n">٣</span> استرجاع من نسخة</h2>
      <div class="field" style="margin-bottom:8px"><label>كلمة سر النسخة</label><input id="vkPassR" type="password" autocomplete="off"></div>
      <button class="btn ghost" id="vkImport" style="width:100%">اختيار ملف الخزنة</button>
      <input type="file" id="vkFile" accept=".vault,.json,application/json" hidden>
      <p class="hint" style="margin-top:8px">الاسترجاع بيضيف التقارير الناقصة بس (بالرقم) ويحدّث الأسعار، ومبيمسحش حاجة موجودة.</p>
    </div>
    <div class="card">
      <h2><span class="n">٤</span> إيه المحمي</h2>
      <p class="hint" style="margin:0">التشفير AES-256 داخل المتصفح، والملف مبيتبعتش لأي سيرفر. التذكير الأسبوعي بيظهر هنا وفي تاب «الحالة». وفوق ده فيه نسخة يومية تلقائية على السيرفر نفسه (كارت «نسخ يومية تلقائية» فوق).</p>
    </div>`;
  $('#vkExport').onclick = async () => {
    const a = $('#vkPass').value || '', b = $('#vkPass2').value || '';
    if (a.length < 8) { toast('كلمة السر ٨ حروف على الأقل'); return; }
    if (a !== b) { toast('كلمتين السر مش زي بعض'); return; }
    try {
      const counter = parseInt(localStorage.getItem('eq_counter') || '0', 10);
      const maxSeq = (S.reports || []).reduce((m, r) => Math.max(m, r.seq || 0), 0);
      const payload = { exportedAt: new Date().toISOString(), counter: Math.max(counter, maxSeq), reports: S.reports || [], prices: S.prices || {}, equipment: S.equipment || [], contractors: S.contractors || [] };
      const out = await encryptBackup(payload, a);
      download(`equipment-vault-${todayISO()}.vault`, out, 'application/json');
      localStorage.setItem(BK_KEY, new Date().toISOString());
      toast('نزلت النسخة المشفرة'); renderVault();
    } catch (e) { console.warn(e); logErr('خزنة', e.message); toast('حصلت مشكلة في التشفير'); }
  };
  $('#vkImport').onclick = () => { if (!($('#vkPassR').value || '')) { toast('اكتب كلمة سر النسخة الأول'); return; } $('#vkFile').value = ''; $('#vkFile').click(); };
  $('#vkFile').onchange = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const data = await decryptBackup(await file.text(), $('#vkPassR').value || '');
      let added = 0;
      if (api.mode === 'server') { added = await api.restore(data); await api.refresh(); }
      else {
        const existing = new Set((S.reports || []).map(r => r.seq));
        for (const rep of (data.reports || [])) {
          if (!rep || typeof rep.seq !== 'number' || existing.has(rep.seq)) continue;
          const copy = { ...rep }; delete copy.id;
          await api.addReport(copy); existing.add(rep.seq); added++;
        }
        for (const [t, v] of Object.entries(data.prices || {})) await api.setPrice(t, v);
        for (const n of (data.contractors || [])) { try { await api.ctAdd(n); } catch (x) { /* مكرر */ } }
        for (const e of (data.equipment || [])) { try { await api.eqSave(e); } catch (x) { /* مكرر */ } }
      }
      toast(`اتسترجع ${added} تقرير والأسعار`); renderVault();
    } catch (err) { console.warn(err); toast('كلمة السر غلط أو الملف مش من الخزنة'); }
  };
  if (api.mode === 'server') api.call('GET', '/api/backups').then((days) => {
    const el = $('#bkDays'); if (!el) return;
    el.innerHTML = days.length ? days.slice(0, 10).map(d => `<a class="rep" href="/api/backup-file?day=${d}" style="text-decoration:none;color:inherit"><div class="seq">↓</div><div class="body"><div class="t">نسخة يوم ${fmtDate(d)}</div><div class="m">backup-${d}.json</div></div></a>`).join('') : '<div class="empty">أول نسخة تلقائية هتتعمل مع أول تغيير في البيانات النهاردة.</div>';
  }).catch(() => { const el = $('#bkDays'); if (el) el.innerHTML = '<div class="empty">مش متاحة دلوقتي.</div>'; });
}

/* ================= server login (self-hosted mode) ================= */
function applySrvSession(me) {
  S.srv = me; S.role = me.role;
  localStorage.setItem('eq_role', me.role);
  const saved = JSON.parse(localStorage.getItem('eq_me') || '{}');
  if (me.role === 'employee') { S.me = { name: me.name || me.username, phone: '', contractor: '', srvUser: me.username }; }
  else if (me.role === 'contractor') { S.me = saved.srvUser === me.username ? saved : {}; }
  else S.me = { name: me.name || me.username, phone: '', contractor: '', srvUser: me.username };
  S.tab = (me.role === 'employee') ? 'new' : 'home';
  S.draft = newDraft();
  paintAppTitle();
}
function renderServerLogin(needSetup, user, admin) {
  const adminView = !!admin;
  view.innerHTML = `
    ${brandBlock()}
    <div class="card logincard">
      <h2><span class="n">${adminView ? 'م' : 'د'}</span> ${adminView ? 'دخول المسؤولين' : 'تسجيل الدخول'}</h2>
      <p class="hint" style="margin:-4px 0 12px">${adminView ? 'ادخل بإيميل حساب المسؤول وكلمة السر.' : (needSetup ? 'أول دخول لحسابك: اكتب كود الإعداد اللي اتسلملك، واختار كلمة السر بتاعتك.' : 'ادخل بالإيميل وكلمة السر.')}</p>
      <div class="field" style="margin-bottom:8px"><label>البريد الإلكتروني</label><input id="lgUser" type="text" inputmode="email" autocomplete="username" autocapitalize="none" value="${esc(user || '')}" placeholder="name@example.com"></div>
      ${needSetup ? `<div class="field" style="margin-bottom:8px"><label>كود الإعداد</label><input id="lgCode" autocapitalize="characters" placeholder="XXXXXXXXXX"></div>
        <div class="field" style="margin-bottom:8px"><label>اسمك</label><input id="lgName" placeholder="اسمك"></div>` : ''}
      <div class="field" style="margin-bottom:12px"><label>${needSetup ? 'كلمة السر الجديدة (٨ حروف على الأقل)' : 'كلمة السر'}</label><input id="lgPass" type="password" autocomplete="${needSetup ? 'new-password' : 'current-password'}"></div>
      <button class="btn gold" id="lgGo" style="width:100%">${needSetup ? 'تثبيت والدخول' : 'دخول'}</button>
      ${adminView
        ? '<p style="text-align:center;margin:14px 0 0"><a href="#" id="lgBack" style="font-size:10pt;color:#8b94a7;text-decoration:none">رجوع للدخول العادي</a></p>'
        : '<p style="text-align:center;margin:14px 0 0"><a href="#" id="lgAdm" style="font-size:10pt;color:#8b94a7;text-decoration:none">دخول المسؤولين</a></p>'}
    </div>`;
  const go = async () => {
    const body = { username: $('#lgUser').value.trim(), password: $('#lgPass').value };
    if (needSetup) { body.setupCode = $('#lgCode').value; body.name = $('#lgName').value; }
    try {
      const me = await api.call('POST', '/api/login', body);
      applySrvSession(me); api.startLive(); await api.refresh(); render();
    } catch (e) {
      if (e.status === 409 && !needSetup) { renderServerLogin(true, body.username); return; }
      toast(e.message || 'مشكلة في الدخول');
    }
  };
  $('#lgGo').onclick = go;
  if ($('#lgAdm')) $('#lgAdm').onclick = (e) => { e.preventDefault(); renderAdminLogin(); };
  if ($('#lgBack')) $('#lgBack').onclick = (e) => { e.preventDefault(); renderServerLogin(false); };
  view.querySelectorAll('input').forEach(i => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }));
}

/* ================= monthly close + contractor statements ================= */
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthLabel = (m) => { const [y, mo] = String(m).split('-'); return `${MONTHS_AR[(parseInt(mo, 10) || 1) - 1]} ${y}`; };
function statementsFor(month) { return statementsIn((S.reports || []).filter(r => monthOf(r) === month)); }
function statementsIn(reps, opts) {
  reps = (reps || []).filter(r => r.status !== 'canceled' && r.status !== 'rejected');
  const by = new Map();
  for (const r of reps) for (const c of (r.contractors || [])) {
    const name = ctName(c);
    const ck = ctKey(name);
    if (!by.has(ck)) by.set(ck, { name, rows: [], work: 0, wait: 0, discH: 0, gross: 0, discCash: 0, net: 0, unconfirmed: 0 });
    const st = by.get(ck);
    if (r.status !== 'confirmed') st.unconfirmed++;
    for (const x of (c.rows || [])) {
      const ndRow = noDrvOf(x);
      if (opts && opts.onlyND && !ndRow) continue; /* «بدون سائق» بيتحسب في كشف المقاول زي أي تقرير */
      const cc = rowCalc(x, c.name);
      if (cc.work > 0 && !num(cc.rate.work)) st.unpriced = (st.unpriced || 0) + 1;
      const row = { date: r.date, seq: r.seq, shift: r.shift, status: r.status, nd: noDrvOf(x), type: eqName(x), place: (r.place || '').trim(), code: x.code, work: cc.work, wait: cc.wait, discH: cc.discH, rateW: num(cc.rate.work), rateWt: cc.waitRate, gross: cc.money + cc.discCash, discCash: cc.discCash, net: cc.money };
      if (row.nd) st.ndIncluded = (st.ndIncluded || 0) + 1;
      st.rows.push(row); st.work += row.work; st.wait += row.wait; st.discH += row.discH; st.gross += row.gross; st.discCash += row.discCash; st.net += row.net;
    }
  }
  const list = Array.from(by.values());
  list.forEach(st => st.rows.sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.seq - b.seq));
  return list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}
function statementSheet(st, label, meta) {
  return `<section class="sheet">
    ${printBrand()}
    <div class="hdr"><div><h2>كشف حساب مقاول</h2><div style="font-size:10pt">${esc(st.name)}</div></div>
      <div class="meta">${meta ? `<div><b>رقم القفل:</b> ${esc(meta.no)}</div>` : ''}<div><b>الفترة:</b> ${esc(label)}</div><div><b>عدد التقارير:</b> ${new Set(st.rows.map(r => r.seq)).size}</div><div><b>حالة السداد:</b> ${meta ? (meta.paid ? 'مدفوع ✓' + (meta.paidAt ? ' ' + fmtDate(String(meta.paidAt).slice(0, 10)) : '') : 'غير مدفوع') : '—'}</div></div></div>
    <div class="kv"><div><b>ساعات العمل:</b> ${fmt(st.work)}</div><div><b>ساعات الانتظار:</b> ${fmt(st.wait)}</div><div><b>خصم ساعات:</b> ${fmt(st.discH)}</div>
      <div><b>المبلغ قبل الخصم:</b> ${fmt(Math.round(st.gross))} ج</div><div><b>خصم نقدي:</b> ${fmt(Math.round(st.discCash))} ج</div><div><b>المستحق:</b> ${fmt(Math.round(st.net))} ج</div></div>
    <table class="stm"><thead><tr>${['التاريخ', 'تقرير', 'المعدة', 'مكان العمل', 'الكود', 'ساعات العمل', 'انتظار', 'خصم ساعات', 'سعر الساعة', 'سعر الانتظار', 'قبل الخصم', 'خصم نقدي', 'المستحق'].map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${st.rows.map(r => `<tr><td>${fmtDate(r.date)}</td><td>${fmtSeq(r.seq)}${r.status !== 'confirmed' ? '*' : ''}</td><td>${esc(r.type)}${r.nd ? ' <b>· بدون سائق</b>' : ''}</td><td>${esc(r.place || '—')}</td><td>${esc(r.code)}</td><td>${fmt(r.work)}</td><td>${fmt(r.wait)}</td><td>${fmt(r.discH)}</td><td>${fmt(r.rateW)}</td><td>${fmt(r.rateWt)}</td><td>${fmt(Math.round(r.gross))}</td><td>${fmt(Math.round(r.discCash))}</td><td>${fmt(Math.round(r.net))}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="5">الإجمالي</td><td>${fmt(st.work)}</td><td>${fmt(st.wait)}</td><td>${fmt(st.discH)}</td><td>—</td><td>—</td><td>${fmt(Math.round(st.gross))}</td><td>${fmt(Math.round(st.discCash))}</td><td>${fmt(Math.round(st.net))}</td></tr></tfoot></table>
    ${st.unpriced ? `<div class="notes">⚠ ${st.unpriced} معدة بدون سعر مسجل (المبلغ صفر). سجّل سعرها في تبويب المعدات.</div>` : ''}
    ${st.ndIncluded ? `<div class="notes">ℹ ${st.ndIncluded} تقرير بدون سائق داخل الكشف ده ومحسوب ضمن الإجمالي، ومكتوب عليه «بدون سائق».</div>` : ''}
    ${st.unconfirmed ? `<div class="notes">* تقارير لسه غير معتمدة (${st.unconfirmed}). الكشف مبدئي لحد اعتمادها.</div>` : ''}
    <div class="foot"><div class="box">توقيع المقاول</div><div class="box">الحسابات</div><div class="box">إدارة التشغيل</div></div>
  </section>`;
}
function statementsCSV(list, month) {
  const rows = [['الشهر', 'المقاول', 'التاريخ', 'الوردية', 'رقم التقرير', 'المعدة', 'الكود', 'ساعات العمل', 'ساعات الانتظار', 'خصم ساعات', 'سعر الساعة', 'سعر الانتظار', 'المبلغ قبل الخصم', 'خصم نقدي', 'المستحق', 'معتمد']];
  for (const st of list) {
    st.rows.forEach(r => rows.push([month, st.name, r.date, r.shift, r.seq, r.type, r.code, r.work, r.wait, r.discH, r.rateW, r.rateWt, Math.round(r.gross), Math.round(r.discCash), Math.round(r.net), r.status === 'confirmed' ? 'نعم' : 'لا']));
    rows.push([month, st.name + ' (إجمالي)', '', '', '', '', '', st.work, st.wait, st.discH, '', '', Math.round(st.gross), Math.round(st.discCash), Math.round(st.net), '']);
  }
  return '\ufeff' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
}
function renderStatements(month, only) {
  const mFirst = month + '-01', mLast = monthEnd(month);
  const from = S.stmFrom || mFirst, to = S.stmTo || mLast;
  const label = (from === mFirst && to === mLast) ? monthLabel(month) : periodLabel(from, to);
  const pool = (S.reports || []).filter(r => inRange(r, from, to) && r.status !== 'canceled' && r.status !== 'rejected');
  const list = statementsIn(pool).filter(st => !only || st.name === only);
  view.innerHTML = `
    <div class="card noprint" style="display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap">
      <div><b>كشوف المقاولين — ${esc(label)}</b><div class="hint">مقاس A4 · كشف لكل مقاول (${list.length})</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn small gold" id="stPrint">طباعة</button>
        <button class="btn small" id="stXls">${only ? 'إكسل المقاول' : 'إكسل كل المقاولين'}</button>
        <button class="btn small ghost" id="stBack">رجوع</button>
      </div>
    </div>
    <div class="card noprint" style="padding:10px"><div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
      <div class="field" style="margin:0"><label>من</label><input type="date" id="stFrom" value="${from}"></div>
      <div class="field" style="margin:0"><label>إلى</label><input type="date" id="stTo" value="${to}"></div></div>
      <button class="btn small ghost" id="stGo" style="margin-top:8px">تطبيق الفترة</button>
      <div class="hint" style="margin:6px 0 0">غيّر الفترة عشان تطلّع كشف لأي مدة، مش بس الشهر.</div></div>
    ${list.length ? list.map(st => statementSheet(st, label)).join('') : '<div class="card"><div class="empty">مفيش تقارير في الفترة دي.</div></div>'}`;
  $('#stPrint').onclick = () => { const t = document.title; document.title = `contractor-statements-${month}`; window.print(); document.title = t; };
  $('#stXls').onclick = () => { const pool2 = only ? onlyCt(pool, only) : pool; if (!pool2.length) return toast('مفيش تقارير في الفترة دي'); exportContractorsXlsx(pool2, label, `contractors-${only || 'all'}-${from}-${to}.xlsx`); toast('نزل ملف الإكسل'); };
  $('#stGo').onclick = () => { S.stmFrom = $('#stFrom').value; S.stmTo = $('#stTo').value; renderStatements(month, only); };
  $('#stBack').onclick = () => { S.tab = 'close'; render(); };
}
function renderDayClose() {
  const placeOf = (r) => String(r.place || '').trim() || 'بدون مكان';
  const all = visibleReports().filter(r => r.status !== 'canceled' && !r.opsMonthClosed);
  const day = S.dcDay || '';
  const days = Array.from(new Set(all.filter(r => r.dayClosed).map(r => r.dayClosed))).sort().reverse();
  const group = (list) => {
    const cnt = {}; list.forEach(r => { const k = placeOf(r); cnt[k] = (cnt[k] || 0) + 1; });
    return { cnt, places: Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || a.localeCompare(b, 'ar')) };
  };
  const chipsHTML = (g, total) => `<div class="card" style="padding:10px"><div style="display:flex;flex-wrap:wrap;gap:6px">
      <button class="btn small ${S.dcPlace ? 'ghost' : 'gold'}" data-dcplace="">الكل (${total})</button>
      ${g.places.map(pl => `<button class="btn small ${S.dcPlace === pl ? 'gold' : 'ghost'}" data-dcplace="${esc(pl)}">${esc(pl)} (${g.cnt[pl]})</button>`).join('')}
    </div></div>`;
  const bind = (again) => {
    $$('[data-dcplace]').forEach(b => b.onclick = () => { S.dcPlace = b.dataset.dcplace; again(); });
    $$('[data-rep]').forEach(n => n.onclick = () => openReport(n.dataset.rep));
  };
  if (day) {
    const dl = all.filter(r => r.dayClosed === day).sort((x, y) => x.seq - y.seq);
    const g = group(dl);
    if (S.dcPlace && !g.cnt[S.dcPlace]) S.dcPlace = '';
    const shown = S.dcPlace ? dl.filter(r => placeOf(r) === S.dcPlace) : dl;
    view.innerHTML = `
      <div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <h2 style="margin:0">تقارير ${fmtDate(day)} <span class="pill" style="margin-inline-start:6px">${dl.length}</span></h2>
        <button class="btn small ghost" id="dcBack">رجوع</button>
      </div>
      ${chipsHTML(g, dl.length)}
      ${shown.map(r => reportCard(r)).join('') || '<div class="card"><div class="empty">مفيش تقارير.</div></div>'}`;
    $('#dcBack').onclick = () => { S.dcDay = ''; S.dcPlace = ''; renderDayClose(); };
    bind(renderDayClose);
    return;
  }
  const open = all.filter(r => r.status === 'confirmed' && !r.dayClosed).sort((x, y) => x.seq - y.seq);
  const pend = all.filter(r => r.status === 'submitted').length;
  const g = group(open);
  if (S.dcPlace && !g.cnt[S.dcPlace]) S.dcPlace = '';
  const shown = S.dcPlace ? open.filter(r => placeOf(r) === S.dcPlace) : open;
  const dates = Array.from(new Set(open.map(r => r.date))).sort().reverse();
  const shiftN = (s) => s === 'night' ? 'ليلي' : 'نهاري';
  view.innerHTML = `
    <div class="card">
      <h2 style="margin:0 0 6px">التقفيل اليومي <span class="pill" style="margin-inline-start:6px">${open.length}</span></h2>
      <p class="hint" style="margin:0">التقارير اللي اعتمدتها وما اتقفلتش، متقسمة حسب تاريخ التقرير والوردية. كل يوم له زرار تقفيل. تقدر تقفل نفس اليوم أكتر من مرة كل ما تعتمد تقارير جديدة.${pend ? ` <b style="color:#b8860b">فيه ${pend} تقرير لسه مستني اعتمادك في «التقارير».</b>` : ''}</p>
    </div>
    ${open.length ? chipsHTML(g, open.length) : ''}
    ${dates.map(d => { const dl = shown.filter(r => r.date === d); if (!dl.length) return ''; const sh = ['night', 'day'].map(s => ({ s, n: dl.filter(r => detectShift(r.contractors, r.shift) === s).length })).filter(x => x.n).map(x => `${shiftN(x.s)} ${x.n}`).join(' · ');
      return `<div class="card"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><div><b>${fmtDate(d)}</b> <span class="pill">${open.filter(r => r.date === d).length}</span><div class="hint" style="margin:2px 0 0">${sh}</div></div>
        <button class="btn small" data-dcclose="${esc(d)}">تقفيل يوم ${fmtDate(d)}</button></div>
        <div style="margin-top:8px">${dl.map(r => reportCard(r)).join('')}</div></div>`; }).join('') || '<div class="card"><div class="empty">مفيش تقارير معتمدة مستنية التقفيل.</div></div>'}
    <div class="card"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px"><h2 style="margin:0">الأيام المقفولة</h2>
      <label class="btn small ghost" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">📅 تقويم <input type="date" id="dcCal" ${days.length ? `min="${days[days.length - 1]}" max="${days[0]}"` : ''} style="border:0;background:transparent;font:inherit"></label></div>
      ${days.length ? days.map(d => `<button class="btn ghost" style="display:block;width:100%;margin:0 0 6px;text-align:start" data-dcday="${esc(d)}">تقارير ${fmtDate(d)} <span class="pill">${all.filter(r => r.dayClosed === d).length}</span></button>`).join('') : '<div class="empty">مفيش أيام مقفولة لسه.</div>'}
    </div>`;
  if ($('#dcCal')) $('#dcCal').onchange = (e) => { const v = e.target.value; if (!v) return; if (days.includes(v)) { S.dcDay = v; S.dcPlace = ''; renderDayClose(); } else toast('مفيش تقارير مقفولة في ' + fmtDate(v)); };
  $$('[data-dcday]').forEach(b => b.onclick = () => { S.dcDay = b.dataset.dcday; S.dcPlace = ''; renderDayClose(); });
  $$('[data-dcclose]').forEach(btn => btn.onclick = () => {
    const d = btn.dataset.dcclose, n = open.filter(r => r.date === d).length;
    modal(`<h3>تقفيل يوم ${fmtDate(d)}</h3><p>${n} تقرير معتمد بتاريخ ${fmtDate(d)} (كل الأماكن والورديات) هيتنقلوا لـ«تقارير ${fmtDate(d)}» في الأيام المقفولة. لو اعتمدت تقارير تانية بنفس التاريخ بعدين، تقفل اليوم تاني وهتنضم لنفس اليوم.${pend ? `<br>الـ${pend} تقرير المستنيين الاعتماد مش داخلين.` : ''}</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">إلغاء</button><button class="btn small" id="dcGo">تأكيد التقفيل</button></div>`);
    $('#dcGo').onclick = async () => {
      try { const r = await api.call('POST', '/api/close-day', { date: d }); await api.refresh(); closeModal(); S.dcPlace = ''; toast(`اتقفل يوم ${fmtDate(d)}: ${r.count} تقرير`); renderDayClose(); }
      catch (e) {
        await api.refresh().catch(() => {});
        blockedModal('مش هينفع تقفّل اليوم', e.message || 'حصل خطأ', e.data && e.data.duplicates);
      }
    };
  });
  bind(renderDayClose);
}
function shiftGroups(list) {
  const m = {};
  list.forEach(r => { const k = r.date + '|' + (detectShift(r.contractors, r.shift)); (m[k] = m[k] || []).push(r); });
  return Object.keys(m).sort().reverse().map(k => { const [date, shift] = k.split('|'); return { key: k, date, shift, reps: m[k].sort((x, y) => x.seq - y.seq) }; });
}
const shiftName = (s) => s === 'night' ? 'وردية ليلية' : 'وردية نهارية';
function startEdit(id) {
  const r = (S.reports || []).find(x => x.id === id); if (!r) return;
  S.draft = {
    editingId: r.id, editingSeq: r.seq, editingStatus: r.status, rejectReason: r.rejectReason || '',
    date: r.date, shift: r.shift, shiftStart: r.shiftStart || '', shiftEnd: r.shiftEnd || '', place: r.place, client: r.client, cargo: r.cargo, equipCount: r.equipCount || '', supervisor: r.supervisor,
    contractors: (r.contractors || []).map(c => ({ name: c.name, rows: (c.rows || []).map(x => ({ ...x, work: '' })) })),
    notes: r.notes, employeeName: r.employee?.name || '', employeePhone: r.employee?.phone || '', signature: r.signature || ''
  };
  S.tab = 'new'; S.formErrs = null; S.scrollErr = false; closeModal(); renderChrome(); render(); window.scrollTo(0, 0);
}
const editBtn = (r) => `<button class="btn small gold" data-startedit="${r.id}" style="margin:-4px 0 10px;width:100%">تعديل التقرير</button>`;
function renderMine() {
  if (S.dupRes) { renderDupResolve(S.dupRes); return; }
  const dupRet = visibleReports().filter(r => r.status === 'dup_returned');
  const drafts = visibleReports().filter(r => r.status === 'draft' || r.status === 'dup_returned');
  const groups = shiftGroups(drafts);
  view.innerHTML = `
    <div class="card"><h2 style="margin:0 0 6px">تقاريري <span class="pill" style="margin-inline-start:6px">${drafts.length}</span></h2>
      <p class="hint" style="margin:0">التقارير اللي في إيدك: مسودات لسه ما اتبعتتش، وتقارير راجعة محتاجة تعديل. تقدر تفتح أي تقرير وتعدّل فيه أو تحذفه. لما تخلص الوردية اضغط «تقفيل الوردية».</p></div>
    ${groups.length ? `<div class="card shiftwarn">
      <b>ورديات لسه مفتوحة: ${groups.length}</b>
      <div class="shiftlist">${groups.map(g => `<div>${fmtDate(g.date)} · ${shiftName(g.shift)} — ${repCountAr(g.reps.length)}</div>`).join('')}</div>
      <div class="hint" style="margin:6px 0 0">التقارير دي ما وصلتش للتشغيل لسه. افتح الوردية واضغط «تقفيل الوردية» عشان تتبعت.</div></div>` : ''}
    ${dupRet.length ? `<div class="card" style="border:2px solid #b8860b;padding:10px"><b>⏪ عندك ${dupRet.length} تقرير مرتجع عشان التكرار</b><div class="hint" style="margin:4px 0 0">موجودين تحت في القايمة وعليهم علامة «مرشحة للتكرار» و«متكرر» — افتح التقرير وعدّله أو احذفه.</div></div>` : ''}
    ${groups.length ? groups.map(g => `<div class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>${fmtDate(g.date)} · ${shiftName(g.shift)} <span class="pill">${g.reps.length}</span></b>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><span class="shiftopen">وردية لسه ما اتقفلتش</span><button class="btn small" data-closeshift="${g.key}">تقفيل الوردية</button></div></div>
      <div style="margin-top:8px">${g.reps.map(r => reportCard(r) + (r.status === 'draft' ? editBtn(r) : '')).join('')}</div></div>`).join('') : '<div class="card"><div class="empty">مفيش تقارير محفوظة. التقرير اللي تسلّمه هيظهر هنا لحد ما تقفل الوردية.</div></div>'}`;
  $$('[data-rep]').forEach(n => n.onclick = () => openReport(n.dataset.rep));
  $$('[data-startedit]').forEach(b => b.onclick = () => startEdit(b.dataset.startedit));
  $$('[data-closeshift]').forEach(b => b.onclick = () => {
    const g = groups.find(x => x.key === b.dataset.closeshift); if (!g) return;
    /* قبل التقفيل: كل بيانات التقرير لازم تكون كاملة (ما عدا مشرف الوردية) */
    const inc = g.reps.map(r => ({ r, miss: fullErrs(repToDraft(r)) })).filter(x => x.miss.length);
    if (inc.length) {
      try { if (window.__sndAlert) window.__sndAlert(); } catch (e) {}
      const list = inc.map(x => `<div style="margin:8px 0"><b>تقرير #${fmtSeq(x.r.seq)}</b><div class="hint" style="color:#b3261e;font-weight:700">ناقص: ${x.miss.map(m => esc(m.label)).join(' · ')}</div><button class="btn small ghost" data-opennac="${x.r.id}" style="margin-top:6px">افتح وكمّل</button></div>`).join('');
      modal(`<h3>مش هينفع تقفّل الوردية</h3>
        <p class="hint">${inc.length} تقرير فيهم خانات ناقصة. كل بيانات التقرير مطلوبة ما عدا «مشرف الوردية» — كمّلهم الأول وبعدها اقفل الوردية.</p>
        <div class="field">${list}</div>
        <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button></div>`);
      $$('[data-opennac]').forEach(b => b.onclick = () => { closeModal(); startEdit(b.dataset.opennac); });
      return;
    }
    /* قبل التقفيل: لو فيه تقرير مكرر لسه متحلش في الوردية دي — إنذار وفتح تاب المكرر */
    const ids = new Set(g.reps.map(r => r.id));
    const dup = findDupGroups((S.reports || []).filter(r => !isArchived(r) && r.status !== 'canceled' && (r.status === 'draft' || r.status === 'submitted' || r.status === 'dup_returned')))
      .filter(grp => grp.filter(z => ids.has(z.r.id)).length >= 2);
    if (dup.length) {
      try { if (window.__sndAlert) window.__sndAlert(); } catch (e) {}
      const list = dup.map(grp => `<div style="margin:6px 0"><b>${esc(grp[0].eq || '')}</b> · ${grp.map(z => '#' + fmtSeq(z.r.seq)).join(' · ')}</div>`).join('');
      modal(`<h3>فيه تكرار لسه متحلش (${dup.length} مجموعة)</h3>
        <p class="hint">مش هينفع تقفّل الوردية قبل ما تحل التكرار: افتح التقريرين من «تقاريري» (عليهم علامة «متكرر»)، قارن، وعدّل أو احذف التقرير الغلط.</p>
        <div class="field">${list}</div>
        <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button><button class="btn small gold" id="csDupGo">افتح تقاريري</button></div>`);
      $('#csDupGo').onclick = () => { closeModal(); S.tab = 'mine'; renderChrome(); render(); window.scrollTo(0, 0); };
      return;
    }
    modal(`<h3>تقفيل الوردية</h3><p>${g.reps.length} تقرير (${fmtDate(g.date)} · ${shiftName(g.shift)}) هيتبعتوا للتشغيل، وبعدها ما تقدرش تعدّل فيهم. نسختك هتتحفظ في «المخزون».</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">إلغاء</button><button class="btn small" id="csGo">تأكيد وإرسال للتشغيل</button></div>`);
    $('#csGo').onclick = async () => {
      try { const r = await api.call('POST', '/api/close-shift', { ids: g.reps.map(x => x.id) }); await api.refresh(); closeModal(); toast(`اتبعت ${r.count} تقرير للتشغيل`); renderMine(); }
      catch (e) {
        try { if (window.__sndAlert) window.__sndAlert(); } catch (e2) {}
        await api.refresh().catch(() => {});
        blockedModal('مش هينفع تقفّل الوردية', e.message || 'حصل خطأ', e.data && e.data.duplicates);
      }
    };
  });
}
function renderStock() {
  const placeOf = (r) => String(r.place || '').trim() || 'بدون مكان';
  const sent = visibleReports().filter(r => r.status !== 'draft' && r.status !== 'rejected');
  if (S.stockRep) {
    const r = sent.find(x => x.id === S.stockRep);
    if (r) {
      view.innerHTML = `<div class="card noprint" style="display:flex;gap:8px;align-items:center;justify-content:space-between">
        <div><b>تقرير رقم ${fmtSeq(r.seq)}</b><div class="hint">${fmtDate(r.date)} · ${esc(placeOf(r))}</div></div>
        <div style="display:flex;gap:6px"><button class="btn small gold" id="stPrint">طباعة</button><button class="btn small ghost" id="stBack">رجوع</button></div></div>
        ${sheetHTML(r, 'ops')}`;
      $('#stBack').onclick = () => { S.stockRep = ''; renderStock(); window.scrollTo(0, 0); };
      $('#stPrint').onclick = () => printReport(r);
      window.scrollTo(0, 0);
      return;
    }
    S.stockRep = '';
  }
  const pc = {}; sent.forEach(r => { const k = placeOf(r); pc[k] = (pc[k] || 0) + 1; });
  const pls = Object.keys(pc).sort((a, b) => pc[b] - pc[a] || a.localeCompare(b, 'ar'));
  if (S.stockPlace && !pc[S.stockPlace]) S.stockPlace = '';
  const list = S.stockPlace ? sent.filter(r => placeOf(r) === S.stockPlace) : sent;
  const groups = shiftGroups(list);
  view.innerHTML = `
    <div class="card"><h2 style="margin:0 0 6px">المخزون <span class="pill" style="margin-inline-start:6px">${list.length}</span></h2>
      <p class="hint" style="margin:0">نسختك من كل التقارير اللي بعتّها للتشغيل. اختار المكان، واضغط على التقرير يفتح صفحة التقرير كاملة تصوّرها وتبعتها.</p></div>
    ${pls.length ? `<div class="card" style="padding:10px"><div style="display:flex;flex-wrap:wrap;gap:6px">
      <button class="btn small ${S.stockPlace ? 'ghost' : 'gold'}" data-stplace="">الكل (${sent.length})</button>
      ${pls.map(pl => `<button class="btn small ${S.stockPlace === pl ? 'gold' : 'ghost'}" data-stplace="${esc(pl)}">${esc(pl)} (${pc[pl]})</button>`).join('')}
    </div></div>` : ''}
    ${groups.length ? groups.map(g => `<div class="card"><b>${fmtDate(g.date)} · ${shiftName(g.shift)} <span class="pill">${g.reps.length}</span></b>
      <div style="margin-top:8px">${g.reps.map(r => reportCard(r)).join('')}</div></div>`).join('') : '<div class="card"><div class="empty">لسه ما بعتّش تقارير.</div></div>'}`;
  $$('[data-stplace]').forEach(b => b.onclick = () => { S.stockPlace = b.dataset.stplace; renderStock(); });
  $$('[data-rep]').forEach(n => n.onclick = () => { S.stockRep = n.dataset.rep; renderStock(); });
}
function renderOpsMonth(month, back) {
  const months = Array.from(new Set((S.reports || []).map(monthOf).filter(Boolean))).sort().reverse();
  month = month || S.opsMonth || months[0] || todayISO().slice(0, 7); S.opsMonth = month;
  const monthReps = visibleReports().filter(r => monthOf(r) === month && r.status !== 'canceled').sort((x, y) => x.seq - y.seq);
  const placeOf = (r) => String(r.place || '').trim() || 'بدون مكان';
  const pc = {}; monthReps.forEach(r => { const k = placeOf(r); pc[k] = (pc[k] || 0) + 1; });
  const pls = Object.keys(pc).sort((a, b) => pc[b] - pc[a] || a.localeCompare(b, 'ar'));
  if (S.omPlace && !pc[S.omPlace]) S.omPlace = '';
  const reps = S.omPlace ? monthReps.filter(r => placeOf(r) === S.omPlace) : monthReps;
  view.innerHTML = `
    <div class="card noprint" style="display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap">
      <div><b>تقرير التشغيل الشهري — ${monthLabel(month)}</b><div class="hint">${reps.length} تقرير · بدون أسعار · A4</div></div>
      <div style="display:flex;gap:6px;align-items:center">
        <select id="omSel">${(months.length ? months : [month]).map(x => `<option value="${x}" ${x === month ? 'selected' : ''}>${monthLabel(x)}</option>`).join('')}</select>
        <button class="btn small gold" id="omPdf">تحميل PDF</button>
        <button class="btn small" id="omClose" ${monthReps.length && monthReps.every(r => r.opsMonthClosed) ? 'disabled' : ''}>${monthReps.length && monthReps.every(r => r.opsMonthClosed) ? 'الشهر مقفول' : 'تقفيل الشهر'}</button>
        ${back ? '<button class="btn small ghost" id="omBack">رجوع</button>' : ''}
      </div>
    </div>
    ${pls.length ? `<div class="card noprint" style="padding:10px"><div style="display:flex;flex-wrap:wrap;gap:6px">
      <button class="btn small ${S.omPlace ? 'ghost' : 'gold'}" data-omplace="">الكل (${monthReps.length})</button>
      ${pls.map(pl => `<button class="btn small ${S.omPlace === pl ? 'gold' : 'ghost'}" data-omplace="${esc(pl)}">${esc(pl)} (${pc[pl]})</button>`).join('')}
    </div></div>` : ''}
    <div class="card noprint"><div class="hint">اضغط «تحميل PDF» واختار «حفظ كـ PDF» من نافذة الطباعة، واحتفظ بالملف. التقارير القديمة بترجعلها من الملف ده.</div></div>
    ${reps.length ? reps.map(r => sheetHTML(r, 'ops')).join('') : '<div class="card"><div class="empty">مفيش تقارير في الشهر ده.</div></div>'}`;
  if ($('#omClose')) $('#omClose').onclick = () => {
    modal(`<h3>تقفيل شهر ${monthLabel(month)}</h3><p>الأيام المقفولة بتاعة الشهر ده هتتمسح من «التقفيل اليومي» وتفضل موجودة في تقرير الشهر هنا. وكمان نسخ الموظفين في «المخزون» للشهر ده هتتمسح. لازم كل التقارير تكون معتمدة الأول.</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">إلغاء</button><button class="btn small danger" id="omGo">تأكيد تقفيل الشهر</button></div>`);
    $('#omGo').onclick = async () => {
      try { const r = await api.call('POST', '/api/ops-close-month', { month }); await api.refresh(); closeModal(); toast(`اتقفل الشهر · ${r.count} تقرير`); renderOpsMonth(month, back); }
      catch (e) { closeModal(); toast(e.message || 'حصل خطأ', 6000); }
    };
  };
  $('#omSel').onchange = (e) => { S.omPlace = ''; renderOpsMonth(e.target.value, back); };
  $$('[data-omplace]').forEach(b => b.onclick = () => { S.omPlace = b.dataset.omplace; renderOpsMonth(month, back); });
  $('#omPdf').onclick = () => { const t = document.title; document.title = `ops-report-${month}`; window.print(); document.title = t; };
  if (back) $('#omBack').onclick = () => { S.tab = 'close'; render(); };
}
async function renderArchived() {
  if (api.mode === 'server' && !S.arch) {
    view.innerHTML = '<div class="card"><div class="hint">بيحمّل الأرشيف…</div></div>';
    try { S.arch = await api.archived(); } catch (e) { view.innerHTML = `<div class="card"><div class="empty">${esc(e.message || 'مشكلة في تحميل الأرشيف')}</div></div>`; return; }
    if (S.tab !== 'archived' || S.printing) return;
  }
  let months, reps;
  if (api.mode === 'server') {
    months = (S.arch?.months || []);
    reps = S.arch?.reports || [];
  } else {
    months = closedList().map(m => ({ month: m }));
    reps = (S.reports || []).filter(isArchived);
  }
  const names = Array.from(new Set([...months.map(x => x.month), ...reps.map(r => monthOf(r))])).filter(Boolean).sort().reverse();
  const info = (m) => months.find(x => x.month === m) || {};
  const selM = S.archMonth && names.includes(S.archMonth) ? S.archMonth : null;
  if (!selM) {
    view.innerHTML = `
      <div class="card">
        <h2><span class="n">أ</span> المؤرشف</h2>
        <p class="hint" style="margin:-4px 0 0">الشهور المقفولة، الأحدث فوق. اضغط على الشهر عشان تفتح تقاريره وكشوف المقاولين بتوعه.</p>
      </div>
      ${names.length ? names.map(m => {
        const list = reps.filter(r => monthOf(r) === m);
        const inf = info(m);
        return `<div class="rep" data-amonth="${m}"><div class="seq">${list.length}</div><div class="body"><div class="t">${monthLabel(m)}</div><div class="m">${list.length} تقرير${inf.closed_at ? ' · اتقفل ' + fmtDate(String(inf.closed_at).slice(0, 10)) : ''}${inf.closed_by ? ' · بواسطة ' + esc(inf.closed_by) : ''}</div></div><span style="color:var(--muted)">‹</span></div>`;
      }).join('') : '<div class="card"><div class="empty">مفيش شهور مؤرشفة لسه. لما تقفل شهر من «الإقفال الشهري» هيظهر هنا.</div></div>'}`;
    $$('[data-amonth]').forEach(n => n.onclick = () => { S.archMonth = n.dataset.amonth; S.archFrom = ''; S.archTo = ''; render(); window.scrollTo(0, 0); });
    return;
  }
  const m = selM;
  const list = reps.filter(r => monthOf(r) === m);
  const inf = info(m);
  const ctCnt = new Map();
  list.forEach(r => (r.contractors || []).forEach(c => { const nm = (c.name || '').trim() || 'بدون اسم'; const k = ctKey(nm); if (!ctCnt.has(k)) ctCnt.set(k, { nm, n: 0 }); ctCnt.get(k).n++; }));
  const cts = Array.from(ctCnt.values()).map(v => v.nm).sort((a, b) => a.localeCompare(b, 'ar'));
  const sel = (S.archCt || {})[m] || '';
  const repRow = (r) => `<div class="rep" data-arch="${r.id}"><div class="seq">#${fmtSeq(r.seq)}</div><div class="body"><div class="t">${esc(r.place || '—')}${r.client ? ' — ' + esc(r.client) : ''}</div><div class="m">${fmtDate(r.date)} · ${shiftLabel(r)} · ${(r.contractors || []).map(c => esc(c.name || '')).join('، ')}</div></div>${statusBadge(r.status, r)}</div>`;
  if (!sel) {
    // شاشة الشهر: قائمة المقاولين بس
    view.innerHTML = `
      <div class="card" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <button class="btn ghost small" id="archBack">→ المؤرشف</button>
        <div style="flex:1;min-width:140px"><b style="font-size:16px">${monthLabel(m)}</b>
          <div class="hint">${list.length} تقرير${inf.closed_at ? ' · اتقفل ' + fmtDate(String(inf.closed_at).slice(0, 10)) : ''}${inf.closed_by ? ' · بواسطة ' + esc(inf.closed_by) : ''}</div></div>
        <button class="btn small" id="archXlsAll">إكسل كل المقاولين</button>
        <button class="btn small gold" data-rest>إرجاع الشهر للتقارير</button>
      </div>
      <div class="card"><h2><span class="n">م</span> مقاولين الشهر <span class="pill" style="margin-inline-start:6px">${cts.length}</span></h2>
        <div class="rep" data-acts="ALL"><div class="seq">${list.length}</div><div class="body"><div class="t">الكل</div><div class="m">كل تقارير الشهر (${list.length})</div></div><span style="color:var(--muted)">‹</span></div>
        ${cts.map(nm => `<div class="rep" data-acts="${esc(nm)}"><div class="seq">${ctCnt.get(ctKey(nm)).n}</div><div class="body"><div class="t">${esc(nm)}</div><div class="m">${ctCnt.get(ctKey(nm)).n} تقرير</div></div><span style="color:var(--muted)">‹</span></div>`).join('')}
      </div>`;
    $('#archBack').onclick = () => { S.archMonth = null; render(); window.scrollTo(0, 0); };
    $('#archXlsAll').onclick = () => {
      exportContractorsXlsx(list, 'شهر ' + monthLabel(m), `contractors-${m}.xlsx`);
      toast('نزل ملف إكسل مقاولين ' + monthLabel(m));
    };
    $$('[data-acts]').forEach(n => n.onclick = () => { S.archCt = S.archCt || {}; S.archCt[m] = n.dataset.acts; S.archFrom = ''; S.archTo = ''; render(); window.scrollTo(0, 0); });
  } else {
    // شاشة تقارير مقاول (أو الكل)
    const isAll = sel === 'ALL';
    const base = isAll ? list : list.filter(r => (r.contractors || []).some(c => normName(ctName(c)) === normName(sel)));
    const mFirst = m + '-01', mLast = monthEnd(m);
    const from = S.archFrom || mFirst, to = S.archTo || mLast;
    const shown = base.filter(r => inRange(r, from, to));
    const shownDesc = shown.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.seq || 0) - (a.seq || 0));
    const label = (from === mFirst && to === mLast) ? monthLabel(m) : periodLabel(from, to);
    view.innerHTML = `
      <div class="card" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <button class="btn ghost small" id="archBack2">→ ${monthLabel(m)}</button>
        <div style="flex:1;min-width:140px"><b style="font-size:16px">${isAll ? 'كل المقاولين' : esc(sel)}</b>
          <div class="hint">${label} · ${shown.length} تقرير</div></div>
        <button class="btn small" id="archXlsCt">${isAll ? 'إكسل كل المقاولين' : 'إكسل المقاول'}</button>
        ${isAll ? '' : '<button class="btn small gold" id="archPrint">طباعة كشف</button>'}
      </div>
      <div class="card" style="padding:10px"><div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
        <div class="field" style="margin:0"><label>من</label><input type="date" id="archFrom" value="${from}"></div>
        <div class="field" style="margin:0"><label>إلى</label><input type="date" id="archTo" value="${to}"></div></div>
        <button class="btn small ghost" id="archGo" style="margin-top:8px">تطبيق الفترة</button></div>
      ${shownDesc.length ? `<div class="card" style="padding:10px"><div class="hint" style="margin:0">${shownDesc.length} تقرير · مرتبة بالأحدث الأول</div></div>${shownDesc.map(repRow).join('')}` : '<div class="card"><div class="empty">مفيش تقارير هنا.</div></div>'}`;
    $('#archBack2').onclick = () => { S.archCt[m] = null; S.archFrom = ''; S.archTo = ''; render(); window.scrollTo(0, 0); };
    $('#archGo').onclick = () => { S.archFrom = $('#archFrom').value; S.archTo = $('#archTo').value; render(); };
    $('#archXlsCt').onclick = () => {
      const pool = isAll ? shown : onlyCt(shown, sel);
      if (!pool.length) return toast('مفيش تقارير في الفترة دي');
      exportContractorsXlsx(pool, isAll ? 'شهر ' + monthLabel(m) : `${sel} · ${label}`, isAll ? `contractors-${m}.xlsx` : `contractor-${sel}-${from}-${to}.xlsx`);
      toast('نزل ملف الإكسل');
    };
    if ($('#archPrint')) $('#archPrint').onclick = () => { const one = onlyCt(shown, sel); if (!one.length) return toast('مفيش تقارير في الفترة دي'); printSheets(one, `${sel} · ${label}`); };
    $$('[data-arch]').forEach(n => n.onclick = () => openReport(n.dataset.arch));
  }
  $$('[data-rest]').forEach(n => n.onclick = () => {
    confirmBox(`إرجاع شهر ${monthLabel(m)} من الأرشيف؟ كل تقاريره هتظهر تاني في قايمة التقارير النشطة عند الحسابات والتشغيل والموظفين، وتقدر تقفله تاني في أي وقت.`).then(async (ok) => {
      if (!ok) return;
      try { await api.reopenMonth(m); S.arch = null; S.archMonth = null; toast('الشهر رجع للتقارير النشطة'); render(); }
      catch (e) { toast(e.message || 'مشكلة'); }
    });
  });


}

function renderClose() {
  const isAdm = S.role === 'admin' && !!adminSession();
  const all = S.reports || [];
  const months = Array.from(new Set([...all.map(monthOf).filter(Boolean), todayISO().slice(0, 7)])).sort().reverse();
  if (!S.closeMonth) S.closeMonth = todayISO().slice(0, 7);
  const m = S.closeMonth;
  const reps = all.filter(r => monthOf(r) === m);
  const closedByList = (S.closedMonths || []).some(x => x.month === m);
  const closed = closedByList || (reps.length ? reps.every(isArchived) : (api.mode === 'server' ? false : closedList().includes(m)));
  const live = reps.filter(r => r.status !== 'canceled');
  const unconf = live.filter(r => r.status !== 'confirmed').length;
  const sts = statementsFor(m);
  const closingsM = (S.weeks == null ? [] : (S.closings || [])).map(cl => ({ ...cl, list: reps.filter(r => r.closing && +r.closing.id === cl.id) })).filter(cl => cl.list.length);
  const clNetOf = (cl) => { const stt = statementsIn(cl.list, cl.kind === 'nd' ? { onlyND: true } : undefined).find(s => normName(s.name) === normName(cl.contractor)); return stt ? Math.round(stt.net) : 0; };
  const clLine = (cl) => `<div class="rep" data-clm="${cl.id}" style="margin-inline-start:16px;background:var(--bg)"><div class="seq">${cl.list.length}</div><div class="body"><div class="t">${clNo(cl)} · كشف مقفول ${cl.paid_at ? '<span class="badge conf">مدفوع ✓</span>' : '<span class="badge">غير مدفوع</span>'}</div><div class="m">من ${fmtDate(cl.from_date)} لـ ${fmtDate(cl.to_date)} · ${cl.list.length} تقرير · ${cl.kind === 'nd' ? 'مدمج في كشف المقاول (مفيش مبلغ منفصل)' : 'المستحق ' + fmt(clNetOf(cl)) + ' ج'}</div></div><span style="color:var(--muted)">‹</span></div>`;
  const cmRec = (S.closedMonths || []).find(x => x.month === m);
  const whoDid = (u) => { const s2 = String(u || ''); return s2.includes('@') ? s2.split('@')[0] : actorName(s2); };
  const stmQ = normName(S.stmQuery || '');
  const shownSts = sts.filter(st => !stmQ || normName(st.name).includes(stmQ));
  view.innerHTML = `
    <div class="card">
      <h2><span class="n">ش</span> التقفيل الشهري</h2>
      <div class="field" style="margin-bottom:10px"><label>اختار الشهر والسنة</label>
        <input type="month" id="clMonth" value="${esc(m)}" style="font:inherit;font-size:15px;padding:10px;border:1px solid var(--line);border-radius:12px;background:var(--bg);color:var(--ink)">
      </div>
      <p class="hint" style="margin:-6px 0 10px">${monthLabel(m)}${cmRec ? ` · اتقفل ${cmRec.closed_at ? 'يوم ' + fmtDate(String(cmRec.closed_at).slice(0, 10)) : ''}${cmRec.closed_by ? ' بواسطة ' + esc(whoDid(cmRec.closed_by)) : ''}` : ' · مفتوح'}</p>
      <div class="grid">
        <div class="field"><label>عدد التقارير</label><div><b>${live.length}</b></div></div>
        <div class="field"><label>معتمدة</label><div><b>${live.length - unconf}</b></div></div>
        <div class="field"><label>لسه غير معتمدة</label><div><b style="color:${unconf ? '#b8860b' : '#12805c'}">${unconf}</b></div></div>
        <div class="field"><label>الحالة</label><div><b>${closed ? 'مقفول (أرشيف)' : 'مفتوح'}</b></div>${cmRec && cmRec.closed_at ? `<div class="hint" style="margin-top:2px">${esc(whoDid(cmRec.closed_by || ''))} · ${fmtDate(String(cmRec.closed_at).slice(0, 10))}</div>` : ''}</div></div>
      </div>
      ${unconf && !closed ? '<p class="hint" style="margin-top:8px">فيه تقارير لسه متعتمدتش. الأفضل تتراجع قبل الإقفال، لكن الإقفال مش هيمنعك.</p>' : ''}
    </div>
    ${(() => {
      if (S.weeks == null) { ensureWeeks().then(() => { if (S.tab === 'close') render(); }); return ''; }
      const wkMap = new Map();
      for (const r of live) { const w = weekOfDate(r.date); if (!w) continue; if (!wkMap.has(w.start)) wkMap.set(w.start, { ...w, n: 0 }); wkMap.get(w.start).n++; }
      const wks = Array.from(wkMap.values()).sort((a, b) => a.start.localeCompare(b.start));
      if (!wks.length) return '';
      return `<div class="card"><h2><span class="n">أ</span> أسابيع الشهر</h2>
        ${wks.map(w => { const st = weekState(w); return `<div class="rep"><div class="seq">${w.n}</div><div class="body"><div class="t">من ${fmtDate(w.start)} لـ ${fmtDate(w.end)} ${st.closed ? '<span class="badge conf">مقفول</span>' : '<span class="badge">مفتوح</span>'}</div><div class="m">${w.n} تقرير${st.auto ? ' · اتقفل تلقائيًا' : ''}</div></div></div>`; }).join('')}
        <p class="hint" style="margin:6px 0 0">الأسابيع مش بتتقفل لوحدها — تقفيل المقاولين يدوي من تاب «التقفيل». إقفال الشهر بيأرشف كل تقاريره.</p></div>`;
    })()}
    <div class="card">
      <h2><span class="n">١</span> كشوف المقاولين</h2>
      ${sts.length > 1 ? `<div class="field" style="margin-bottom:8px"><input id="stmQ" value="${esc(S.stmQuery || '')}" placeholder="فلتر باسم المقاول…"></div>` : ''}
      ${sts.length ? shownSts.map(st => { const rc = new Set(st.rows.map(x => x.seq)).size; return `<div class="rep" data-stm="${esc(st.name)}"><div class="seq" title="عدد التقارير">${rc}</div><div class="body"><div class="t">${esc(st.name)}</div>
        <div class="m">${rc} تقرير · ${st.rows.length} معدة · عمل ${fmt(st.work)} س · خصم ${fmt(st.discH)} س / ${fmt(Math.round(st.discCash))} ج · <b>${fmt(Math.round(st.net))} ج</b>${st.unpriced ? ` · <span style="color:#b42318">⚠ ${st.unpriced} بدون سعر</span>` : ''}</div></div></div>` + closingsM.filter(cl => normName(cl.contractor) === normName(st.name)).map(clLine).join(''); }).join('') || '<div class="empty">مفيش مقاول بالاسم ده.</div>' : '<div class="empty">مفيش تقارير في الشهر ده.</div>'}
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="btn gold small" id="clAll" ${sts.length ? '' : 'disabled'}>تحميل PDF للحسابات</button>
        <button class="btn small" id="clOps" ${live.length ? '' : 'disabled'}>PDF التشغيل (بدون أسعار)</button>
        <button class="btn small" id="clCsv" ${sts.length ? '' : 'disabled'}>إكسل كل المقاولين</button>
      </div>
      <p class="hint" style="margin-top:8px">لكل مقاول: ساعات تشغيل معداته، المبلغ النقدي المستحق، والخصم (ساعات ونقدي). التقارير الملغية مش محسوبة.</p>
    </div>
    <div class="card">
      <h2><span class="n">٢</span> ${closed ? 'الشهر في الأرشيف' : 'إقفال الشهر'}</h2>
      <p class="hint" style="margin:-4px 0 10px">${closed ? 'التقارير مخفية من قوايم الموظفين والتشغيل والحسابات. البيانات محفوظة هنا للحسابات والمسؤولين.' : 'الإقفال بيخفي تقارير الشهر من قوايم الموظفين والتشغيل والحسابات، والبيانات بتفضل محفوظة للحسابات والمسؤولين. نزّل PDF الحسابات واتأكد إن التشغيل نزّل نسخته (تبويب «تقرير الشهر») قبل الإقفال.'}</p>
      ${closed ? '' : '<button class="btn gold" id="clClose" style="width:100%">إقفال الشهر وأرشفته</button>'}
      ${closed && isAdm ? `<button class="btn ghost" id="clReopen" style="width:100%;margin-bottom:8px">إعادة فتح الشهر (مسؤول)</button>
        <div class="field" style="margin:8px 0"><label>حذف نهائي: اكتب كلمة «حذف»</label><input id="clWord" autocomplete="off"></div>
        <button class="btn danger" id="clPurge" style="width:100%">حذف الشهر نهائيًا (مفيش رجوع)</button>
        <p class="hint" style="margin-top:6px">خد نسخة مشفرة من «الخزنة» قبل الحذف.</p>` : ''}
      ${closed && isAdm && api.mode === 'server' ? '<a class="btn small" style="display:block;margin-top:8px;text-align:center" href="/api/archive-file?month=' + m + '">تحميل الأرشيف المشفر (شبكة أمان)</a>' : ''}
    </div>`;
  $('#clMonth').onchange = (e) => { S.closeMonth = e.target.value; renderClose(); };
  if ($('#stmQ')) $('#stmQ').oninput = (e) => { S.stmQuery = e.target.value; const pos = e.target.selectionStart; renderClose(); const el = $('#stmQ'); el.focus(); el.setSelectionRange(pos, pos); };
  $$('[data-stm]').forEach(n => n.onclick = () => { S.stmFrom = ''; S.stmTo = ''; renderStatements(m, n.dataset.stm); });
  $$('[data-clm]').forEach(n => n.onclick = () => { S.clSel = +n.dataset.clm; S.closedCt = null; S.tab = 'closedst'; render(); window.scrollTo(0, 0); });
  if ($('#clOps')) $('#clOps').onclick = () => renderOpsMonth(m, true);
  if ($('#clAll')) $('#clAll').onclick = () => { S.stmFrom = ''; S.stmTo = ''; renderStatements(m); };
  if ($('#clCsv')) $('#clCsv').onclick = () => { const pool = live.filter(r => r.status !== 'rejected'); if (!pool.length) return toast('مفيش تقارير'); exportContractorsXlsx(pool, 'شهر ' + monthLabel(m), `contractors-${m}.xlsx`); toast('نزل إكسل كل المقاولين'); };
  if ($('#clClose')) $('#clClose').onclick = () => {
    const notDone = live.filter(r => r.status !== 'confirmed');
    if (notDone.length) {
      modal(`<h3>مش هينفع نقفل ${monthLabel(m)}</h3>
        <p class="hint">فيه ${notDone.length} تقرير في الشهر لسه مش معتمد. زي التقفيل اليومي: لازم كل تقارير الشهر تتعتمد الأول.</p>
        <div class="field" style="max-height:220px;overflow:auto">${notDone.slice(0, 20).map(r => `<div class="rep" style="padding:6px"><div class="seq">#${fmtSeq(r.seq)}</div><div class="body"><div class="t">${esc((r.contractors || []).map(c => c.name).filter(Boolean).join(' · ') || 'بدون مقاول')} ${statusBadge(r.status, r)}</div><div class="m">${fmtDate(r.date)} · ${shiftLabel(r)}</div></div></div>`).join('')}</div>
        <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button></div>`);
      return;
    }
    modal(`<h3>إقفال ${monthLabel(m)}؟</h3><p>التقارير (${live.length}) هتختفي من قوايم الموظفين والتشغيل والحسابات. البيانات محفوظة وتقدر ترجعها من المسؤول.</p>
      <div class="acts"><button class="btn small gold" id="clYes">أيوه، اقفل</button><button class="btn small ghost" onclick="__closeModal()">لأ</button></div>`);
    $('#clYes').onclick = async () => { try { await api.closeMonth(m); await api.refresh(); closeModal(); toast('اتقفل الشهر واتأرشف'); renderClose(); } catch (e) { toast(e.message || 'مشكلة'); } };
  };
  if ($('#clReopen')) $('#clReopen').onclick = async () => { try { await api.reopenMonth(m); await api.refresh(); toast('اتفتح الشهر'); renderClose(); } catch (e) { toast(e.message); } };
  if ($('#clPurge')) $('#clPurge').onclick = async () => { try { const n = await api.purgeMonth(m, ($('#clWord').value || '').trim()); toast(`اتحذف ${n} تقرير نهائيًا`); renderClose(); } catch (e) { toast(e.message || 'مشكلة'); } };
}

/* ================= التقفيل الأسبوعي ================= */
async function renderWeekly() {
  const scY = window.scrollY;
  await renderWeeklyInner();
  if (S.tab === 'weekly') requestAnimationFrame(() => window.scrollTo(0, scY));
}
async function renderWeeklyInner() {
  if (S.weeks == null) {
    if (!view.querySelector('.card')) view.innerHTML = '<div class="card"><div class="hint">بيحمّل التقفيلات الأسبوعية…</div></div>';
    await ensureWeeks();
    if (S.tab !== 'weekly') return;
  }
  const reps = (S.reports || []).filter(r => !isArchived(r) && r.status !== 'canceled' && r.status !== 'rejected');
  const byWk = new Map();
  for (const r of reps) {
    if (r.closing && r.closing.id) continue;
    const w = weekOfDate(r.date); if (!w) continue;
    if (!byWk.has(w.start)) byWk.set(w.start, { start: w.start, end: w.end, month: w.month, list: [] });
    byWk.get(w.start).list.push(r);
  }
  const weeks = Array.from(byWk.values()).sort((a, b) => b.start.localeCompare(a.start));
  const cur = weeks.find(x => x.start === S.wkSel);
  if (S.wkSel && !cur) { S.wkSel = null; S.wkCt = null; }
  if (cur && S.wkCt) {
    return renderCtPeriod({
      key: 'wk', name: S.wkCt, pool: cur.list,
      defFrom: cur.start, defTo: cur.end,
      title: esc(S.wkCt), subtitle: `أسبوع ${fmtDate(cur.start)} لـ ${fmtDate(cur.end)}`,
      back: () => { S.wkCt = null; render(); window.scrollTo(0, 0); }
    });
  }
  if (cur) {
    const st = weekState(cur);
    const canWk = api.mode === 'server';
    const ctCnt = new Map();
    cur.list.forEach(r => (r.contractors || []).forEach(c => { const nm = ctName(c); const k = ctKey(nm); if (!ctCnt.has(k)) ctCnt.set(k, { nm, n: 0 }); ctCnt.get(k).n++; }));
    const cts = Array.from(ctCnt.values()).map(v => v.nm).sort((a, b) => a.localeCompare(b, 'ar'));
    view.innerHTML = `
      <div class="card" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <button class="btn ghost small" id="wkBack">→ التقفيل الأسبوعي</button>
        <div style="flex:1;min-width:150px"><b style="font-size:16px">${monthLabel(cur.month)} · من ${fmtDate(cur.start)} لـ ${fmtDate(cur.end)}</b>
          <div class="hint">${cur.list.length} تقرير · ${st.closed ? 'مقفول' + (st.at ? ' ' + fmtDate(String(st.at).slice(0, 10)) : '') : 'مفتوح'}</div></div>
        <button class="btn small" id="wkXlsAll">إكسل كل المقاولين</button>
        ${canWk && st.closed ? `<button class="btn small gold" id="wkReopen">إعادة فتح الأسبوع</button>` : ''}
        ${canWk && st.reopened ? `<button class="btn small gold" id="wkClose">قفّل الأسبوع</button>` : ''}
      </div>
      <div class="card"><h2><span class="n">م</span> مقاولين الأسبوع <span class="pill" style="margin-inline-start:6px">${cts.length}</span></h2>
        ${cts.map(nm => `<div class="rep" data-wkct="${esc(nm)}"><div class="seq">${ctCnt.get(ctKey(nm)).n}</div><div class="body"><div class="t">${esc(nm)}</div><div class="m">${ctCnt.get(ctKey(nm)).n} تقرير</div></div><span style="color:var(--muted)">‹</span></div>`).join('') || '<div class="empty">مفيش تقارير في الأسبوع ده.</div>'}
      </div>`;
    $('#wkBack').onclick = () => { S.wkSel = null; S.wkCt = null; render(); window.scrollTo(0, 0); };
    $('#wkXlsAll').onclick = () => { exportContractorsXlsx(cur.list, `أسبوع ${fmtDate(cur.start)} لـ ${fmtDate(cur.end)}`, `week-${cur.start}.xlsx`); toast('نزل إكسل كل مقاولين الأسبوع'); };
    $$('[data-wkct]').forEach(n => n.onclick = () => { S.wkCt = n.dataset.wkct; render(); window.scrollTo(0, 0); });
    const wc = $('#wkClose');
    if (wc) wc.onclick = () => {
      modal(`<h3>تقفيل الأسبوع؟</h3><p>من ${fmtDate(cur.start)} لـ ${fmtDate(cur.end)} · التقارير (${cur.list.length}) هتتنقل من قايمة التقارير النشطة للتقفيل الأسبوعي، وتفضل تتجمع في التقفيل الشهري لحد ما الشهر يتقفل ويتأرشف.</p>
        <div class="acts"><button class="btn small gold" id="wkYes">أيوه، قفّل</button><button class="btn small ghost" onclick="__closeModal()">لأ</button></div>`);
      $('#wkYes').onclick = async () => { try { await api.closeWeek(cur.start, cur.end); closeModal(); toast('اتقفل الأسبوع'); render(); } catch (e) { toast(e.message || 'مشكلة'); } };
    };
    const wr = $('#wkReopen');
    if (wr) wr.onclick = () => {
      confirmBox('إعادة فتح الأسبوع ده؟ تقاريره هترجع للقايمة النشطة.').then(async (ok) => {
        if (!ok) return;
        try { await api.reopenWeek(cur.start); toast('اتفتح الأسبوع'); render(); } catch (e) { toast(e.message || 'مشكلة'); }
      });
    };
    return;
  }
  const open = reps.filter(r => !(r.closing && r.closing.id));
  const ctMap = new Map();
  for (const r of open) for (const c of (r.contractors || [])) {
    const nm = ctName(c);
    const ck = ctKey(nm);
    if (!ctMap.has(ck)) ctMap.set(ck, { name: nm, count: 0, unconf: 0, min: r.date, max: r.date, days: new Set() });
    const x = ctMap.get(ck); x.count++;
    if (r.status !== 'confirmed') x.unconf++;
    if (r.date < x.min) x.min = r.date;
    if (r.date > x.max) x.max = r.date;
    x.days.add(r.date);
  }
  const ctsOpen = Array.from(ctMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5);
  const readyMonthly = (x) => !!(x && x.min) && dayDiff(x.min, todayISO()) + 1 >= +String(monthEnd(x.min.slice(0, 7))).slice(8, 10);
  const badgeMonthly = '<span class="badge" style="background:#e0f2fe;color:#075985">جاهز للتقفيل الشهري</span>';
  const awaiting = ctsOpen.filter(x => x.days.size >= 7).sort((a, b) => b.days.size - a.days.size || a.name.localeCompare(b.name, 'ar'));
  const canCl = api.mode === 'server';
  if (S.wkPrev) {
    const pv = ctMap.get(ctKey(S.wkPrev));
    if (pv) {
      const one = onlyCt(open, pv.name);
      const sts = statementsIn(one).filter(st => ctKey(st.name) === ctKey(pv.name));
      const st0 = sts[0];
      const lbl = `من ${fmtDate(pv.min)} لـ ${fmtDate(pv.max)}`;
      view.innerHTML = `
        <div class="card noprint" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <button class="btn ghost small" id="wpBack">→ رجوع</button>
          <div style="flex:1;min-width:150px"><b style="font-size:16px">${esc(pv.name)}</b>
            <div class="hint">${lbl} · ${pv.count} تقرير · المستحق <b>${fmt(Math.round(st0 ? st0.net : 0))} ج</b>${pv.unconf ? ` · <span style="color:#b3261e">${pv.unconf} غير معتمد</span>` : ''}${readyMonthly(pv) ? ' · <span style="color:#075985;font-weight:700">جاهز للتقفيل الشهري</span>' : ''}</div></div>
          <button class="btn small" id="wpXls">إكسل</button>
          <button class="btn small gold" id="wpPrint">طباعة</button>
          <button class="btn small gold" id="wpClose" ${pv.unconf || !canCl ? 'disabled' : ''}>قفّل الكشف (أسبوعي)</button>
          ${readyMonthly(pv) ? `<button class="btn small gold" id="wpCloseM" style="background:#075985;border-color:#075985" ${pv.unconf || !canCl ? 'disabled' : ''}>قفّل تقفيل شهري</button>` : ''}
        </div>
        ${sts.length ? sts.map(st => statementPages(st, lbl)).join('') : '<div class="card"><div class="empty">مفيش تقارير مفتوحة للمقاول ده.</div></div>'}`;
      $('#wpBack').onclick = () => { S.wkPrev = null; render(); };
      $('#wpPrint').onclick = () => { const t = document.title; document.title = `statement-${pv.name}`; window.print(); document.title = t; };
      $('#wpXls').onclick = () => { if (!one.length) return toast('مفيش تقارير'); exportContractorsXlsx(one, `${pv.name} · ${lbl}`, `statement-${pv.name}.xlsx`); toast('نزل إكسل ' + pv.name); };
      const wc = $('#wpClose');
      if (wc) wc.onclick = () => {
        confirmBox(`قفل كشف «${pv.name}» (تقفيل أسبوعي)؟ هيشمل ${pv.count} تقرير من ${fmtDate(pv.min)} لـ ${fmtDate(pv.max)}. الكشف والإكسل هيجهزوا على طول في «التقارير المنتهية»، وتقدر تعيد فتح القفل في أي وقت قبل تقفيل الشهر.`).then(async (ok) => {
          if (!ok) return;
          try { const r = await api.closeContractor(pv.name); S.wkPrev = null; toast(`اتقفل كشف ${pv.name} · ${r.no}`); render(); } catch (e) { toast(e.message || 'مشكلة'); }
        });
      };
      const wm2 = $('#wpCloseM');
      if (wm2) wm2.onclick = () => {
        confirmBox(`تقفيل شهري لكشف «${pv.name}»؟ تقاريره المفتوحة (${pv.count} تقرير) مغطية شهر ميلادي كامل. هيترقم كقفل شهري في «التقارير المنتهية»، وتقدر تعيد فتحه في أي وقت قبل تقفيل الشهر.`).then(async (ok) => {
          if (!ok) return;
          try { const r = await api.closeContractor(pv.name, 'monthly'); S.wkPrev = null; toast(`اتقفل كشف ${pv.name} (تقفيل شهري) · ${r.no}`); render(); } catch (e) { toast(e.message || 'مشكلة'); }
        });
      };
      return;
    }
    S.wkPrev = null;
  }
  view.innerHTML = `
    <div class="card">
      <h2><span class="n">م</span> تقفيل مقاول</h2>
      <p class="hint" style="margin:-4px 0 0">لما مقاول يخلّص شغله مع الشركة، اقفل كشفه من هنا: القفل بيشمل كل تقاريره المفتوحة من أول يوم اشتغل فيه لآخر يوم، مهما كانت المدة. أول ما يتقفل، كشف الحساب والإكسل بيجهزوا على طول في تاب «التقارير المنتهية». لازم كل تقاريره تكون معتمدة قبل القفل. دوس على اسم المقاول عشان تشوف كشفه كامل بالمستحقات وتطبعه قبل القفل.</p>
    </div>
    <div class="card" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
      <button class="btn small ${S.wkView === 'await' ? 'ghost' : 'gold'}" id="wvMain">تقفيل مقاول</button>
      <button class="btn small ${S.wkView === 'await' ? 'gold' : 'ghost'}" id="wvAwait">انتظار التقفيل ${awaiting.length ? `<span class="pill">${awaiting.length}</span>` : ''}</button>
      ${S.wkView === 'await' ? '<span class="hint" style="margin:0">المقاول بيظهر هنا أول ما تقاريره المفتوحة تغطي 7 أيام مختلفة — حتى لو ورديتين في اليوم (14 تقرير). القفل يدوي زي ما هو، ولو تقاريره غطّت شهر ميلادي كامل (من أول يوم لآخره) هيظهر جنبه «جاهز للتقفيل الشهري» وتقدر تقفّله كتقفيل شهري من صفحة الكشف.</span>' : ''}
    </div>
    ${S.wkView === 'await'
      ? (awaiting.length ? awaiting.map(x => `<div class="rep" data-ctprev="${esc(x.name)}" style="cursor:pointer"><div class="seq">${x.days.size}</div><div class="body"><div class="t">${esc(x.name)} ${x.unconf ? `<span class="badge" style="background:#fde8e8;color:#b3261e">${x.unconf} غير معتمد</span>` : (readyMonthly(x) ? badgeMonthly : '<span class="badge conf">وصل 7 أيام ✓</span>')}</div><div class="m">${x.days.size} يوم شغل · ${x.count} تقرير · من ${fmtDate(x.min)} لـ ${fmtDate(x.max)}</div></div><button class="btn small gold" data-ctclose="${esc(x.name)}" ${x.unconf || !canCl ? 'disabled' : ''}>قفّل الكشف</button></div>`).join('') : '<div class="card"><div class="empty">مفيش مقاول وصل 7 أيام شغل لسه.</div></div>')
      : (ctsOpen.length ? ctsOpen.map(x => `<div class="rep" data-ctprev="${esc(x.name)}" style="cursor:pointer"><div class="seq">${x.count}</div><div class="body"><div class="t">${esc(x.name)} ${x.unconf ? `<span class="badge" style="background:#fde8e8;color:#b3261e">${x.unconf} غير معتمد</span>` : (readyMonthly(x) ? badgeMonthly : '<span class="badge conf">جاهز للقفل</span>')}</div><div class="m">من ${fmtDate(x.min)} لـ ${fmtDate(x.max)} · ${x.count} تقرير</div></div><button class="btn small gold" data-ctclose="${esc(x.name)}" ${x.unconf || !canCl ? 'disabled' : ''}>قفّل الكشف</button></div>`).join('') : '<div class="card"><div class="empty">مفيش مقاولين عندهم تقارير مفتوحة دلوقتي.</div></div>')}
    ${S.wkView === 'await' ? '' : (weeks.length ? weeks.map(w => {
      const st = weekState(w);
      return `<div class="rep" data-wk="${w.start}"><div class="seq">${w.list.length}</div><div class="body"><div class="t">${monthLabel(w.month)} · من ${fmtDate(w.start)} لـ ${fmtDate(w.end)} ${st.closed ? '<span class="badge conf">مقفول</span>' : '<span class="badge">مفتوح</span>'}</div><div class="m">${w.list.length} تقرير${st.manual && st.by ? ' · اتقفل بواسطة ' + esc(st.by) : ''}</div></div><span style="color:var(--muted)">‹</span></div>`;
    }).join('') : '<div class="card"><div class="empty">مفيش تقارير نشطة لسه. أول ما توصل تقارير هتظهر هنا متجمعة بالأسبوع.</div></div>')}`;
  $$('[data-wk]').forEach(n => n.onclick = () => { S.wkSel = n.dataset.wk; S.wkCt = null; render(); window.scrollTo(0, 0); });
  const wvM = $('#wvMain'), wvA = $('#wvAwait');
  if (wvM) wvM.onclick = () => { S.wkView = 'main'; render(); };
  if (wvA) wvA.onclick = () => { S.wkView = 'await'; render(); };
  $$('[data-ctprev]').forEach(n => n.onclick = (e) => { if (e.target.closest('button')) return; S.wkPrev = n.dataset.ctprev; render(); window.scrollTo(0, 0); });
  $$('[data-ctclose]').forEach(b => b.onclick = () => {
    const nm = b.dataset.ctclose, x = ctMap.get(ctKey(nm)); if (!x) return;
    confirmBox(`قفل كشف «${nm}»؟ هيشمل ${x.count} تقرير من ${fmtDate(x.min)} لـ ${fmtDate(x.max)}. الكشف والإكسل هيجهزوا على طول، وتقدر تعيد فتح القفل في أي وقت قبل تقفيل الشهر.`).then(async (ok) => {
      if (!ok) return;
      try { const r = await api.closeContractor(nm); toast(`اتقفل كشف ${nm} · ${r.no}`); render(); } catch (e) { toast(e.message || 'مشكلة'); }
    });
  });
}

/* ================= تاب المقاولين: مقاول → شهوره → كشف شهر للطباعة/إكسل ================= */
async function renderContractors() {
  const scY = window.scrollY;
  await renderContractorsInner();
  if (S.tab === 'cts') requestAnimationFrame(() => window.scrollTo(0, scY));
}
async function renderContractorsInner() {
  if (api.mode === 'server' && !S.arch) {
    if (!view.querySelector('.card')) view.innerHTML = '<div class="card"><div class="hint">بيحمّل بيانات المقاولين…</div></div>';
    try { S.arch = await api.archived(); } catch (e) { S.arch = { months: [], reports: [] }; }
    if (S.tab !== 'cts') return;
  }
  const seen = new Set(); const pool = [];
  for (const r of (S.reports || []).concat((S.arch && S.arch.reports) || [])) {
    if (seen.has(r.id) || r.status !== 'confirmed') continue;
    seen.add(r.id); pool.push(r);
  }
  const byCt = new Map();
  for (const r of pool) for (const c of (r.contractors || [])) {
    const nm = ctName(c), ck = ctKey(nm);
    if (!byCt.has(ck)) byCt.set(ck, { name: nm, reps: 0, months: new Set(), work: 0, wait: 0, money: 0 });
    const x = byCt.get(ck);
    x.reps++; x.months.add(monthOf(r));
    for (const row of (c.rows || [])) { const cc = rowCalc(row, c.name); x.work += cc.work || 0; x.wait += cc.wait || 0; x.money += cc.money || 0; }
  }
  if (!S.ctsCt) {
    const cts = Array.from(byCt.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    view.innerHTML = `
      <div class="card"><h2><span class="n">م</span> المقاولين</h2>
        <p class="hint" style="margin:-4px 0 0">كل مقاول اتعتمدله تقرير — قديم أو جديد — بيظهر هنا تلقائي بكل شهور شغله، من أول الشهر لآخره (٣٠ أو ٣١ يوم، وفبراير ٢٨ أو ٢٩ في السنة الكبيسة). دوس على المقاول عشان تشوف شهوره، وعلى الشهر عشان تطبع كشفه أو تصدّره إكسل. الكشف بيشمل التقارير المعتمدة بس.</p></div>
      ${cts.length ? cts.map(x => `<div class="rep" data-ctsct="${esc(x.name)}" style="cursor:pointer"><div class="seq">${x.reps}</div><div class="body"><div class="t">${esc(x.name)}</div><div class="m">${x.reps} تقرير معتمد · ${x.months.size} ${x.months.size > 2 ? 'شهور' : 'شهر'} · إجمالي المستحق ${fmt(Math.round(x.money))} ج</div></div><span style="color:var(--muted)">‹</span></div>`).join('') : '<div class="card"><div class="empty">مفيش تقارير معتمدة لسه. أول ما التشغيل يعتمد تقرير، المقاول بتاعه يظهر هنا.</div></div>'}`;
    $$('[data-ctsct]').forEach(n => n.onclick = () => { S.ctsCt = n.dataset.ctsct; S.ctsMonth = null; render(); window.scrollTo(0, 0); });
    return;
  }
  const ct = byCt.get(ctKey(S.ctsCt));
  if (!ct) { S.ctsCt = null; S.ctsMonth = null; return renderContractorsInner(); }
  const ck = ctKey(ct.name);
  const his = pool.filter(r => (r.contractors || []).some(c => ctKey(ctName(c)) === ck));
  if (!S.ctsMonth) {
    const byM = new Map();
    for (const r of his) {
      const m = monthOf(r); if (!m) continue;
      if (!byM.has(m)) byM.set(m, { m, count: 0, work: 0, wait: 0, money: 0, arch: true });
      const x = byM.get(m); x.count++; if (!r.archived) x.arch = false;
      for (const c of (r.contractors || [])) { if (ctKey(ctName(c)) !== ck) continue; for (const row of (c.rows || [])) { const cc = rowCalc(row, c.name); x.work += cc.work || 0; x.wait += cc.wait || 0; x.money += cc.money || 0; } }
    }
    const months = Array.from(byM.values()).sort((a, b) => b.m.localeCompare(a.m));
    view.innerHTML = `
      <div class="card" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <button class="btn ghost small" id="ctsBack">→ المقاولين</button>
        <div style="flex:1;min-width:150px"><b style="font-size:16px">${esc(ct.name)}</b>
          <div class="hint">${his.length} تقرير معتمد · ${months.length} ${months.length > 2 ? 'شهور' : 'شهر'} · إجمالي المستحق ${fmt(Math.round(ct.money))} ج</div></div>
      </div>
      <div class="card"><h2><span class="n">ش</span> شهور ${esc(ct.name)}</h2>
        ${months.length ? months.map(x => `<div class="rep" data-ctsm="${x.m}" style="cursor:pointer"><div class="seq">${x.count}</div><div class="body"><div class="t">تقرير شهر ${monthLabel(x.m)} ${x.arch ? '<span class="badge">مؤرشف</span>' : ''}</div><div class="m">من ${fmtDate(x.m + '-01')} لـ ${fmtDate(monthEnd(x.m))} · ${x.count} تقرير · ساعات العمل ${fmt(x.work)} · المستحق ${fmt(Math.round(x.money))} ج</div></div><span style="color:var(--muted)">‹</span></div>`).join('') : '<div class="empty">مفيش تقارير معتمدة للمقاول ده.</div>'}
      </div>`;
    $('#ctsBack').onclick = () => { S.ctsCt = null; S.ctsMonth = null; render(); window.scrollTo(0, 0); };
    $$('[data-ctsm]').forEach(n => n.onclick = () => { S.ctsMonth = n.dataset.ctsm; render(); window.scrollTo(0, 0); });
    return;
  }
  const m = S.ctsMonth;
  if (!/^\d{4}-\d{2}$/.test(m)) { S.ctsMonth = null; return renderContractorsInner(); }
  const from = m + '-01', to = monthEnd(m);
  const inM = his.filter(r => monthOf(r) === m).sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.seq - b.seq);
  const rows = [];
  let tm = 0;
  for (const r of inM) for (const c of (r.contractors || [])) {
    if (ctKey(ctName(c)) !== ck) continue;
    for (const x of (c.rows || [])) {
      const cc = rowCalc(x, c.name);
      rows.push({ seq: r.seq, type: eqName(x), place: (r.place || '').trim() || '—', code: String(x.code ?? '').trim() || '—', date: r.date, shift: shiftLabel(r), work: cc.work, wait: cc.wait, discH: cc.discH, stop: num(x.stop), rateW: num(cc.rate.work), rateWt: cc.waitRate, money: cc.money, nd: noDrvOf(x) });
      tm += cc.money || 0;
    }
  }
  const lbl = `تقرير شهر ${monthLabel(m)}`;
  const regRows = rows.filter(x => !x.nd), ndRows = rows.filter(x => x.nd);
  const regReps = new Set(regRows.map(x => x.seq)).size, ndReps = new Set(ndRows.map(x => x.seq)).size;
  const tm1 = regRows.reduce((a, x) => a + x.money, 0), tm2 = ndRows.reduce((a, x) => a + x.money, 0);
  const tw = regRows.reduce((a, x) => a + x.work, 0), tq = regRows.reduce((a, x) => a + x.wait, 0);
  const printSheet = (which) => {
    document.body.dataset.prsheet = which;
    const t = document.title; document.title = `${ct.name}-${m}${which === 'nd' ? '-بدون-سائق' : ''}`;
    const clr = () => { delete document.body.dataset.prsheet; };
    window.onafterprint = () => { clr(); document.title = t; };
    window.print();
    setTimeout(clr, 5000);
  };
  const sheetBar = (txt, btnId) => `<div class="card noprint" style="display:flex;align-items:center;gap:10px;padding:8px 14px"><b style="flex:1;font-size:13.5px">${txt}</b><button class="btn small gold" id="${btnId}">طباعة الكشف ده</button></div>`;
  const regSheet = regRows.length ? `
    ${sheetBar(`كشف المعدات — ${regRows.length} معدة · المستحق ${fmt(Math.round(tm1))} ج`, 'cmPrintReg')}
    <section class="sheet" id="sheetReg">
      ${printBrand()}
      <div class="hdr"><div><h2>${esc(lbl)}</h2><div style="font-size:10pt">${esc(ct.name)}</div></div>
        <div class="meta"><div><b>الفترة:</b> من ${fmtDate(from)} لـ ${fmtDate(to)}</div><div><b>عدد التقارير:</b> ${regReps}</div><div><b>المستحق:</b> ${fmt(Math.round(tm1))} ج</div></div></div>
      <div class="tblwrap"><table class="ctm"><thead><tr>${['المعدة', 'مكان العمل', 'الكود', 'التاريخ', 'الوردية', 'ساعات العمل', 'ساعات الانتظار', 'الخصم', 'التوقفات', 'سعر الساعة', 'سعر الانتظار', 'المستحق'].map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${regRows.map(x => `<tr><td>${esc(x.type)}</td><td>${esc(x.place)}</td><td class="nw">${esc(x.code)}</td><td class="nw">${fmtDate(x.date)}</td><td class="nw">${esc(x.shift)}</td><td class="nw">${fmt(x.work)}</td><td class="nw">${fmt(x.wait)}</td><td class="nw">${fmt(x.discH)}</td><td class="nw">${fmt(x.stop)}</td><td class="nw">${fmt(x.rateW)}</td><td class="nw">${fmt(x.rateWt)}</td><td class="nw"><b>${fmt(Math.round(x.money))}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="5">الإجمالي · ${regReps} تقرير</td><td class="nw">${fmt(tw)}</td><td class="nw">${fmt(tq)}</td><td>—</td><td>—</td><td>—</td><td>—</td><td class="nw">${fmt(Math.round(tm1))}</td></tr></tfoot></table></div>
      <div class="foot"><div class="box">توقيع المقاول</div><div class="box">الحسابات</div><div class="box">إدارة التشغيل</div></div>
    </section>` : '';
  const ndSheet = ndRows.length ? `
    ${sheetBar(`المعدات بدون سائق — ${ndRows.length} معدة · المستحق ${fmt(Math.round(tm2))} ج`, 'cmPrintND')}
    <section class="sheet" id="sheetND">
      ${printBrand()}
      <div class="hdr"><div><h2>${esc(lbl)} — معدات بدون سائق</h2><div style="font-size:10pt">${esc(ct.name)}</div></div>
        <div class="meta"><div><b>الفترة:</b> من ${fmtDate(from)} لـ ${fmtDate(to)}</div><div><b>عدد المعدات:</b> ${ndRows.length}</div><div><b>المستحق:</b> ${fmt(Math.round(tm2))} ج</div></div></div>
      <div class="tblwrap"><table class="ctnd"><thead><tr>${['المعدة', 'مكان العمل', 'الكود', 'التاريخ', 'الوردية', 'سعر بدون سائق', 'المستحق'].map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${ndRows.map(x => `<tr><td>${esc(x.type)}</td><td>${esc(x.place)}</td><td class="nw">${esc(x.code)}</td><td class="nw">${fmtDate(x.date)}</td><td class="nw">${esc(x.shift)}</td><td class="nw">${fmt(x.rateWt)}</td><td class="nw"><b>${fmt(Math.round(x.money))}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="5">الإجمالي · ${ndRows.length} معدة (${ndReps} تقرير)</td><td>—</td><td class="nw">${fmt(Math.round(tm2))}</td></tr></tfoot></table></div>
      <div class="foot"><div class="box">توقيع المقاول</div><div class="box">الحسابات</div><div class="box">إدارة التشغيل</div></div>
    </section>` : '';
  view.innerHTML = `
    <div class="card noprint" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <button class="btn ghost small" id="cmBack">→ ${esc(ct.name)}</button>
      <div style="flex:1;min-width:150px"><b style="font-size:16px">${esc(ct.name)} — ${lbl}</b>
        <div class="hint">من ${fmtDate(from)} لـ ${fmtDate(to)} · ${inM.length} تقرير · المستحق <b>${fmt(Math.round(tm))} ج</b>${ndRows.length ? ` · منهم ${ndRows.length} معدة بدون سائق` : ''}</div></div>
      <button class="btn small" id="cmXls">إكسل</button>
    </div>
    ${regSheet}
    ${ndSheet}`;
  $('#cmBack').onclick = () => { S.ctsMonth = null; render(); window.scrollTo(0, 0); };
  if ($('#cmPrintReg')) $('#cmPrintReg').onclick = () => printSheet('reg');
  if ($('#cmPrintND')) $('#cmPrintND').onclick = () => printSheet('nd');
  $('#cmXls').onclick = () => { const one = onlyCt(inM, ct.name); if (!one.length) return toast('مفيش تقارير في الشهر ده'); exportContractorsXlsx(one, `${ct.name} · ${lbl}`, `month-${m}-${ct.name}.xlsx`, { splitND: true }); toast('نزل إكسل ' + ct.name); };
}

/* تاب الربط بسيرفر (للمسؤول بس): حفظ بيانات الاتصال + اختبار + ترحيل مع تحقق */
function renderDbLink() {
  view.innerHTML = `
    <div class="card"><h2><span class="n">⇄</span> الربط بسيرفر</h2>
      <p class="hint" style="margin:-4px 0 0">ربط النظام بسيرفر قاعدة بيانات خارجي (PostgreSQL أو Oracle). البيانات بتتكتب هنا وتتحفظ على السيرفر — مش بتتبعت في أي شات. الترحيل بينسخ كل الجداول للسيرفر الجديد ويتحقق منها صف بصف، <b>ومش بيمسح ولا بيوقف السيرفر الحالي</b> — هو فضل الاحتياطي.</p></div>
    <div class="card" id="dlBody"><div class="empty">جاري التحميل…</div></div>`;
  api.dbLink().then(({ cfg, report }) => {
    const el = document.getElementById('dlBody'); if (!el || S.tab !== 'dblink') return;
    const repRows = (report && report.tables || []).filter(t => !t.skipped).map(t => `<tr><td>${esc(t.table)}</td><td class="nw">${t.source}</td><td class="nw">${t.target}</td><td>${t.ok ? '✓ مطابق' : '✗ غير مطابق'}</td></tr>`).join('');
    el.innerHTML = `
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
        <div class="field"><label>نوع القاعدة</label><select id="dlType"><option value="postgres" ${cfg && cfg.type === 'postgres' ? 'selected' : ''}>PostgreSQL</option><option value="oracle" ${cfg && cfg.type === 'oracle' ? 'selected' : ''}>Oracle</option></select></div>
        <div class="field"><label>العنوان (Host/IP)</label><input id="dlHost" value="${esc(cfg ? cfg.host : '')}" placeholder="مثال: 10.0.0.5 أو db.company.local" autocomplete="off"></div>
        <div class="field"><label>المنفذ (Port)</label><input id="dlPort" value="${esc(cfg ? cfg.port : '')}" placeholder="5432 / 1521" autocomplete="off"></div>
        <div class="field"><label>اسم القاعدة / الخدمة</label><input id="dlDb" value="${esc(cfg ? cfg.database : '')}" placeholder="اسم قاعدة البيانات أو الـService" autocomplete="off"></div>
        <div class="field"><label>المستخدم</label><input id="dlUser" value="${esc(cfg ? cfg.username : '')}" autocomplete="off"></div>
        <div class="field"><label>كلمة السر</label><input id="dlPass" type="password" value="" placeholder="${cfg && cfg.hasPassword ? 'محفوظة — سيبها فاضية لو مش هتغيرها' : ''}" autocomplete="new-password"></div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
        <button class="btn small" id="dlSave">حفظ البيانات</button>
        <button class="btn small gold" id="dlTest">اختبار الاتصال</button>
        <button class="btn small gold" id="dlMig">بدء الترحيل والتحقق</button>
      </div>
      <div id="dlMsg" style="margin-top:8px"></div>
      ${report ? `<div class="card" style="background:var(--soft,#f8fafc);margin-top:10px"><b>آخر ترحيل:</b> ${fmtDate(String(report.at).slice(0, 10))} ${String(report.at).slice(11, 16)} · ${report.ok ? '<span class="badge conf">ناجح ومطابق ✓</span>' : '<span class="badge" style="background:#fee2e2;color:#b91c1c">فيه عدم تطابق</span>'} · ${report.ms} مللي ثانية
        <div class="tblwrap" style="margin-top:6px"><table class="ctnd"><thead><tr><th>الجدول</th><th>صفوف النظام</th><th>صفوف السيرفر</th><th>الحالة</th></tr></thead><tbody>${repRows}</tbody></table></div></div>` : ''}
      <div class="hint" style="margin-top:10px">التفعيل النهائي (نقل التشغيل الفعلي للسيرفر الجديد) بيتم بعد نجاح الترحيل على سيرفر الشركة ومراجعة تقرير التحقق مع الـIT. لحد ما ده يحصل، النظام شغال على قاعدته الحالية والترحيل بيجهز النسخة بس.</div>`;
    const msg = (h) => { const m = document.getElementById('dlMsg'); if (m) m.innerHTML = h; };
    document.getElementById('dlSave').onclick = async () => {
      const b = { type: document.getElementById('dlType').value, host: document.getElementById('dlHost').value, port: document.getElementById('dlPort').value, database: document.getElementById('dlDb').value, username: document.getElementById('dlUser').value, password: document.getElementById('dlPass').value };
      try { await api.dbLinkSave(b); toast('اتحفظت بيانات الاتصال'); render(); } catch (e) { toast(e.message || 'مشكلة'); }
    };
    document.getElementById('dlTest').onclick = async () => {
      msg('<span class="hint">جاري اختبار الاتصال…</span>');
      try {
        const r = await api.dbLinkTest();
        msg(r.ok ? `<div class="card" style="background:#f0fdf4;border:1px solid #86efac">✓ الاتصال ناجح — ${esc(String(r.version).slice(0, 120))}</div>` : `<div class="card" style="background:#fef2f2;border:1px solid #fca5a5">✗ فشل الاتصال: ${esc(r.error || '')}</div>`);
      } catch (e) { msg(`<div class="card" style="background:#fef2f2">✗ ${esc(e.message || 'مشكلة')}</div>`); }
    };
    document.getElementById('dlMig').onclick = () => {
      confirmBox('بدء الترحيل؟ هينسخ كل الجداول (التقارير والمعدات والمستخدمين والتقفيلات) للسيرفر الجديد ويتحقق منها صف بصف. السيرفر الحالي مش بيتمس ولا بيتوقف.').then(async (ok) => {
        if (!ok) return;
        msg('<span class="hint">جاري الترحيل والتحقق… ممكن ياخد دقيقة للبيانات الكبيرة</span>');
        try {
          const rep = await api.dbLinkMigrate();
          if (rep.fatal) { msg(`<div class="card" style="background:#fef2f2">✗ فشل الترحيل: ${esc(rep.fatal)}</div>`); return; }
          toast(rep.ok ? 'الترحيل نجح وكل الجداول مطابقة ✓' : 'الترحيل تم لكن فيه عدم تطابق — راجع الجدول');
          render();
        } catch (e) { msg(`<div class="card" style="background:#fef2f2">✗ ${esc(e.message || 'مشكلة')}</div>`); }
      });
    };
  }).catch(() => { const el = document.getElementById('dlBody'); if (el) el.innerHTML = '<div class="empty">مشكلة في تحميل الإعدادات</div>'; });
}

/* كشف معدات بدون سائق للطباعة (نفس شكل شيت بدون سائق في صفحة الشهر) */
function ndStatementSheet(st, label, meta) {
  const tot = st.rows.reduce((a, r) => a + r.net, 0);
  return `<section class="sheet">
    ${printBrand()}
    <div class="hdr"><div><h2>كشف معدات بدون سائق</h2><div style="font-size:10pt">${esc(st.name)}</div></div>
      <div class="meta">${meta ? `<div><b>رقم القفل:</b> ${esc(meta.no)}</div>` : ''}<div><b>الفترة:</b> ${esc(label)}</div><div><b>عدد المعدات:</b> ${st.rows.length}</div><div><b>حالة السداد:</b> ${meta ? (meta.paid ? 'مدفوع ✓' + (meta.paidAt ? ' ' + fmtDate(String(meta.paidAt).slice(0, 10)) : '') : 'غير مدفوع') : '—'}</div></div></div>
    <div class="tblwrap"><table class="ctnd"><thead><tr>${['المعدة', 'مكان العمل', 'الكود', 'التاريخ', 'تقرير', 'سعر بدون سائق', 'المستحق'].map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${st.rows.map(r => `<tr><td>${esc(r.type)}</td><td>${esc(r.place || '—')}</td><td class="nw">${esc(r.code)}</td><td class="nw">${fmtDate(r.date)}</td><td class="nw">${fmtSeq(r.seq)}</td><td class="nw">${fmt(r.rateWt)}</td><td class="nw"><b>${fmt(Math.round(r.net))}</b></td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="5">الإجمالي · ${st.rows.length} معدة</td><td>—</td><td class="nw">${fmt(Math.round(tot))}</td></tr></tfoot></table>
    <div class="foot"><div class="box">توقيع المقاول</div><div class="box">الحسابات</div><div class="box">إدارة التشغيل</div></div>
  </section>`;
}

/* صفوف بدون سائق المقفولة بقفل معين (لربط تقارير تقفيل بدون سائق في التقارير المنتهية) */
function ndRowsOfClosing(r, cid) {
  const out = [];
  for (const c of (r.contractors || [])) for (const x of (c.rows || [])) { if (x.ndClosed && +x.ndClosed.id === +cid) out.push(x); }
  return out;
}

/* تاب التقارير بدون سائق: تجميع وتسوية بنود الانتظار بدون سائق من التقارير المعتمدة (حسابات/مسؤول) */
function renderNDReports() {
  const reps = (S.reports || []).filter(r => !isArchived(r) && r.status === 'confirmed');
  const open = [];
  for (const r of reps) for (const c of (r.contractors || [])) {
    for (const x of (c.rows || [])) {
      if (!noDrvOf(x) || x.ndClosed) continue;
      const cc = rowCalc(x, c.name);
      open.push({ id: r.id, ct: ctName(c), ck: ctKey(ctName(c)), m: monthOf(r), seq: r.seq, type: eqName(x), place: (r.place || '').trim() || '—', code: String(x.code ?? '').trim() || '—', date: r.date, shift: shiftLabel(r), rate: cc.waitRate, money: cc.money });
    }
  }
  if (!S.ndrCt) {
    const by = new Map();
    for (const e of open) { if (!by.has(e.ck)) by.set(e.ck, { name: e.ct, rows: [] }); by.get(e.ck).rows.push(e); }
    const cts = Array.from(by.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    view.innerHTML = `
      <div class="card"><h2><span class="n">${open.length}</span> التقارير بدون سائق</h2>
        <p class="hint" style="margin:-4px 0 0">«تقرير بدون سائق» بيتحسب في كشف حساب المقاول والتقفيل زي أي تقرير، ومكتوب عليه «بدون سائق» في الكشف. التاب ده بيوريك بنود «بدون سائق» اللي لسه مفتوحة، ولو قفلت بند من هنا بيتشال من الكشف العادي عشان ميتحاسبش مرتين. دوس على المقاول، اختار الشهر، واطبع أو صدّر إكسل أو قفّل الكشف.</p>
      ${cts.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 2px">${cts.map(x => { const tot = x.rows.reduce((a, e) => a + e.money, 0); return `<button class="btn small ghost" data-ndrct="${esc(x.name)}" style="display:flex;align-items:center;gap:6px"><b>${esc(x.name)}</b><span class="pill" style="margin:0">${x.rows.length}</span><span style="color:var(--muted);font-size:11px">${fmt(Math.round(tot))} ج</span></button>`; }).join('')}</div>` : '<div class="empty">مفيش بنود بدون سائق مفتوحة دلوقتي. أول ما تقرير فيه «انتظار بدون سائق» يتعتمد هيظهر هنا تلقائيًا.</div>'}</div>`;
    $$('[data-ndrct]').forEach(n => n.onclick = () => { S.ndrCt = n.dataset.ndrct; render(); window.scrollTo(0, 0); });
    return;
  }
  const ck = ctKey(S.ndrCt), ctRows = open.filter(e => e.ck === ck), name = ctRows.length ? ctRows[0].ct : S.ndrCt;
  if (!ctRows.length) { S.ndrCt = null; S.ndrM = null; return renderNDReports(); }
  if (!S.ndrM) {
    const byM = new Map();
    for (const e of ctRows) { if (!byM.has(e.m)) byM.set(e.m, []); byM.get(e.m).push(e); }
    const months = Array.from(byM, ([m, rows]) => ({ m, rows })).sort((a, b) => b.m.localeCompare(a.m));
    view.innerHTML = `
      <div class="card" style="display:flex;align-items:center;gap:10px"><button class="btn ghost small" id="ndrBack">→ التقارير بدون سائق</button><b style="font-size:16px">${esc(name)}</b></div>
      <div class="card"><h2><span class="n">${months.length}</span> شهور بدون سائق — ${esc(name)}</h2>
        ${months.map(x => { const tot = x.rows.reduce((a, e) => a + e.money, 0); return `<div class="rep" data-ndrm="${x.m}" style="cursor:pointer"><div class="seq">${x.rows.length}</div><div class="body"><div class="t">كشف بدون سائق شهر ${monthLabel(x.m)}</div><div class="m">من ${fmtDate(x.m + '-01')} لـ ${fmtDate(monthEnd(x.m))} · ${x.rows.length} معدة · المستحق ${fmt(Math.round(tot))} ج</div></div><span style="color:var(--muted)">‹</span></div>`; }).join('')}
      </div>`;
    $('#ndrBack').onclick = () => { S.ndrCt = null; render(); window.scrollTo(0, 0); };
    $$('[data-ndrm]').forEach(n => n.onclick = () => { S.ndrM = n.dataset.ndrm; render(); window.scrollTo(0, 0); });
    return;
  }
  const m = S.ndrM;
  if (!/^\d{4}-\d{2}$/.test(m)) { S.ndrM = null; return renderNDReports(); }
  const rows = ctRows.filter(e => e.m === m).sort((a, b) => (a.date || '').localeCompare(b.date) || a.seq - b.seq);
  if (!rows.length) { S.ndrM = null; return renderNDReports(); }
  const from = m + '-01', to = monthEnd(m), tot = rows.reduce((a, e) => a + e.money, 0);
  const nReps = new Set(rows.map(e => e.seq)).size;
  view.innerHTML = `
    <div class="card noprint" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <button class="btn ghost small" id="ndrBack2">→ ${esc(name)}</button>
      <div style="flex:1;min-width:150px"><b style="font-size:16px">${esc(name)} — كشف بدون سائق شهر ${monthLabel(m)}</b>
        <div class="hint">من ${fmtDate(from)} لـ ${fmtDate(to)} · ${rows.length} معدة · المستحق <b>${fmt(Math.round(tot))} ج</b></div></div>
      <button class="btn small" id="ndrXls">إكسل</button>
      <button class="btn small gold" id="ndrPrint">طباعة</button>
      <button class="btn small gold" id="ndrClose" disabled title="بقى بيتحسب في كشف حساب المقاول">قفّل كشف بدون سائق</button>
    </div>
    <section class="sheet" id="sheetNDR">
      ${printBrand()}
      <div class="hdr"><div><h2>كشف معدات بدون سائق — شهر ${monthLabel(m)}</h2><div style="font-size:10pt">${esc(name)}</div></div>
        <div class="meta"><div><b>الفترة:</b> من ${fmtDate(from)} لـ ${fmtDate(to)}</div><div><b>عدد المعدات:</b> ${rows.length}</div><div><b>المستحق:</b> ${fmt(Math.round(tot))} ج</div></div></div>
      <div class="tblwrap"><table class="ctnd2"><thead><tr>${['تقرير', 'المعدة', 'مكان العمل', 'الكود', 'التاريخ', 'الوردية', 'سعر بدون سائق', 'المستحق'].map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(x => `<tr><td class="nw"><button class="btn ghost small" data-ndrep="${esc(String(x.id))}" style="padding:2px 6px">${fmtSeq(x.seq)}</button></td><td>${esc(x.type)}</td><td>${esc(x.place)}</td><td class="nw">${esc(x.code)}</td><td class="nw">${fmtDate(x.date)}</td><td class="nw">${esc(x.shift)}</td><td class="nw">${fmt(x.rate)}</td><td class="nw"><b>${fmt(Math.round(x.money))}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="6">الإجمالي · ${rows.length} معدة (${nReps} تقرير)</td><td>—</td><td class="nw">${fmt(Math.round(tot))}</td></tr></tfoot></table></div>
      <div class="foot"><div class="box">توقيع المقاول</div><div class="box">الحسابات</div><div class="box">إدارة التشغيل</div></div>
    </section>`;
  $('#ndrBack2').onclick = () => { S.ndrM = null; render(); window.scrollTo(0, 0); };
  $$('[data-ndrep]').forEach(b => b.onclick = () => openReport(b.dataset.ndrep));
  $('#ndrPrint').onclick = () => { const t = document.title; document.title = `nd-${name}-${m}`; window.print(); document.title = t; };
  $('#ndrXls').onclick = () => { const pool = reps.filter(r => monthOf(r) === m && (r.contractors || []).some(c => ctKey(ctName(c)) === ck)); exportContractorsXlsx(pool, `${name} · معدات بدون سائق · شهر ${monthLabel(m)}`, `nd-${m}-${name}.xlsx`, { ndOnly: true }); toast('نزل إكسل بدون سائق'); };
  $('#ndrClose').onclick = () => {
    confirmBox(`قفل كشف بدون سائق لـ«${name}» شهر ${monthLabel(m)}؟ هيشمل ${rows.length} معدة بإجمالي ${fmt(Math.round(tot))} ج. الكشف هيترقم في «التقارير المنتهية» كتقفيل بدون سائق مع إمكانية تسجيل سداده، وتقدر تعيد فتحه في أي وقت قبل تقفيل الشهر.`).then(async (ok) => {
      if (!ok) return;
      try { const r = await api.ndClose(name, m); toast(`اتقفل كشف بدون سائق ${name} · ${r.no}`); S.ndrM = null; render(); } catch (e) { toast(e.message || 'مشكلة'); }
    });
  };
}

/* إعادة تفعيل تقرير ملغي: يرجع «بانتظار الاعتماد» وبعد الاعتماد بيتحسب تلقائي في كشوف المقاول */
function confirmReactivate(r) {
  const g = dupGroupOf(r);
  const conf = g ? g.filter(z => z.r.id !== r.id && z.r.status === 'confirmed') : [];
  if (!conf.length) {
    modal(`<h3>إعادة تفعيل التقرير</h3><p>التقرير رقم ${fmtSeq(r.seq)} (${fmtDate(r.date)}) هيرجع «بانتظار الاعتماد». بعد ما التشغيل يعتمده هيتحسب تلقائي في كشف المقاول وصفحة شهره.</p><div class="acts"><button class="btn small gold" id="rcYes">إعادة تفعيل</button><button class="btn small ghost" onclick="__closeModal()">رجوع</button></div>`);
    $('#rcYes').onclick = async () => { try { await api.updateReport(r.id, { status: 'submitted' }); closeModal(); toast('التقرير رجع بانتظار الاعتماد'); await api.refresh(); render(); } catch (e) { closeModal(); toast(e.message || 'مش مسموح'); } };
    return;
  }
  modal(`<h3>إعادة تفعيل التقرير ${fmtSeq(r.seq)}</h3>
    <p class="hint">فيه تقرير معتمد في نفس مجموعة التكرار: ${conf.map(z => '#' + fmtSeq(z.r.seq)).join(' · ')}. التقرير اللي هتفعّله مش هيتلغي أوتوماتيك بعد كده — اختار تحب تعمل إيه في المعتمد.</p>
    <div class="acts" style="flex-wrap:wrap">
      <button class="btn small danger" id="rcSwap">ألغي المعتمد وأفعّل ده</button>
      <button class="btn small gold" id="rcBoth">فعّل الاتنين</button>
      <button class="btn small ghost" onclick="__closeModal()">رجوع</button>
    </div>`);
  $('#rcBoth').onclick = async () => {
    try { await api.updateReport(r.id, { status: 'submitted' }); closeModal(); toast('اتفعّل التقرير، والمعتمد سايبه زي ما هو'); await api.refresh(); render(); }
    catch (e) { closeModal(); toast(e.message || 'مش مسموح'); }
  };
  $('#rcSwap').onclick = async () => {
    try {
      await api.updateReport(r.id, { status: 'submitted' });
      for (const z of conf) await api.call('POST', '/api/dup-action', { action: 'delete', ids: [z.r.id] });
      closeModal(); toast('اتفعّل التقرير، واتلغى المعتمد'); await api.refresh(); render();
    } catch (e) { toast(e.message || 'حصل خطأ'); }
  };
}

/* تاب «الملغي»: كل تقرير اتلغى أو دخل دورة المراجعة — عرض وسجل، وأزرار المراجعة في تاب «المراجعة» */
/* التقارير اللي لسه في دورة الإلغاء/المراجعة. اللي خلصت دورته ورجع معتمد مبيظهرش هنا تاني (تاريخه في سجل الحركات) */
function canceledInReview() {
  const live = (S.reports || []).filter(r => !isArchived(r));
  /* بس اللي لسه متوقف أو راجع للموظف. أي تقرير معتمد أو بانتظار الاعتماد خرج من الدورة */
  return live.filter(r => (r.status === 'canceled' || r.status === 'rejected') && !r.dismissed);
}
function revStageOf(r) { return (r.rev && r.rev.stage) ? r.rev.stage : (r.status === 'canceled' ? 'legacy' : 'done'); }
function revSortNew(a, b) {
  const k = (r) => String((r.rev && (r.rev.resolvedAt || r.rev.returnedAt || r.rev.at)) || (r.del && r.del.at) || r.date || '');
  return k(b).localeCompare(k(a)) || b.seq - a.seq;
}
function revBadge(r) {
  const st = revStageOf(r);
  if (st === 'ops') return '<span class="badge" style="background:#fff7e6;color:#92400e">مستني مراجعة التشغيل</span>';
  if (st === 'employee') return '<span class="badge" style="background:#eef2ff;color:#3730a3">رجع للموظف</span>';
  if (st === 'done') return r.rev && r.rev.resolved === 'ops_edit'
    ? '<span class="badge conf">التشغيل عدّله ✓</span>'
    : '<span class="badge conf">الموظف عدّله ✓</span>';
  return '<span class="badge canc">ملغي</span>';
}
function revHead(r, money) {
  const cts = (r.contractors || []).map(c => c.name).filter(Boolean).join(' · ') || 'بدون مقاول';
  const t = totalsOf(r);
  const eqN = (r.contractors || []).reduce((a, c) => a + (c.rows || []).length, 0);
  return `<div class="t">${esc(cts)} ${revBadge(r)}</div>
    <div class="m">#${fmtSeq(r.seq)} · ${fmtDate(r.date)} · ${shiftLabel(r)} · ${esc(r.employee?.name || '')} · ${eqN} معدة${money ? ` · <b>${fmt(t.money)} ج</b>` : ''}</div>`;
}
function revWhy(r) {
  const st = revStageOf(r), dt = (x) => x ? fmtDate(String(x).slice(0, 10)) : '';
  if (st === 'ops') return `<div class="m" style="color:#92400e"><b>سبب الإلغاء من الحسابات:</b> ${esc((r.rev && r.rev.reason) || (r.del && r.del.note) || '—')}${r.rev && r.rev.by ? ` · ${esc(r.rev.by)}${r.rev.at ? ' · ' + dt(r.rev.at) : ''}` : ''}</div>`;
  if (st === 'employee') return `<div class="m" style="color:#3730a3"><b>محتاجين من الموظف:</b> ${esc(r.rejectReason || '—')}${r.rev && r.rev.returnedBy ? ` · ${esc(r.rev.returnedBy)}${r.rev.returnedAt ? ' · ' + dt(r.rev.returnedAt) : ''}` : ''}</div>`;
  if (st === 'done') return `<div class="m" style="color:#166534"><b>خلصت المراجعة:</b> ${r.rev && r.rev.resolved === 'ops_edit' ? 'التشغيل عدّل التقرير' : 'الموظف عدّل التقرير'} · ${esc(actorName((r.rev && r.rev.resolvedBy) || '', r))}${r.rev && r.rev.resolvedAt ? ' · ' + dt(r.rev.resolvedAt) : ''} · <span style="color:#475569">نسخة وصلت للحسابات والتشغيل</span></div>
    ${r.rev && r.rev.reason ? `<div class="m">سبب الإلغاء الأصلي: ${esc(r.rev.reason)}</div>` : ''}`;
  const d = r.del || {};
  return `<div class="m">${d.by || d.at ? `اتلغى${d.by ? ' بواسطة ' + esc(d.by) : ''}${d.at ? ' يوم ' + dt(d.at) : ''}${d.reason === 'duplicate' ? ' (تقرير مكرر)' : ''}` : 'مين لغاه: غير مسجل'}</div>`;
}
function renderCanceled() {
  const money = seesMoney();
  const canRe = api.mode === 'server' && (S.role === 'accounting' || S.role === 'ops' || (S.role === 'admin' && adminSession()));
  const list = canceledInReview().slice().sort(revSortNew);
  const cnt = (st) => list.filter(r => revStageOf(r) === st).length;
  view.innerHTML = `
    <div class="card"><h2>التقارير الملغية <span class="pill" style="margin-inline-start:6px">${list.length}</span></h2>
      <p class="hint" style="margin:-4px 0 0">كل تقرير اتلغى بيظهر هنا مع السبب ومين لغاه وإمتى، وحالته في المراجعة. الإجراءات (تعديل / إرجاع للموظف) في تاب «المراجعة» عند إدارة التشغيل. «إعادة تفعيل» بترجّع التقرير بانتظار الاعتماد.</p></div>
    <div class="card" style="padding:10px;display:flex;gap:6px;flex-wrap:wrap">
      <span class="pill" style="background:#fff7e6;color:#92400e">مستني التشغيل: ${cnt('ops')}</span>
      <span class="pill" style="background:#eef2ff;color:#3730a3">مع الموظف: ${cnt('employee')}</span>
      <span class="pill" style="background:#ecfdf5;color:#166534">خلصت: ${cnt('done')}</span>
      <span class="pill" style="background:#f1f5f9;color:#475569">قديمة: ${cnt('legacy')}</span>
    </div>
    ${list.length ? list.map(r => `<div class="rep revrow" data-rep="${r.id}" style="cursor:pointer">
        <div class="seq">#${fmtSeq(r.seq)}</div>
        <div class="body">${revHead(r, money)}${revWhy(r)}</div>
        ${canRe ? `<div class="rev-acts"><button class="btn small gold" data-react="${r.id}">إعادة تفعيل</button><button class="btn small ghost" data-redirect="${r.id}">إعادة توجيه</button><button class="btn small danger" data-cancdel="${r.id}">حذف</button></div>` : ''}
      </div>`).join('') : '<div class="card"><div class="empty">مفيش تقارير ملغية. 👌</div></div>'}`;
  $$('[data-rep]').forEach(n => n.onclick = (e) => { if (e.target.closest('button')) return; openReport(n.dataset.rep); });
  $$('[data-react]').forEach(n => n.onclick = () => { const r = (S.reports || []).find(x => x.id === n.dataset.react); if (r) confirmReactivate(r); });
  $$('[data-redirect]').forEach(n => n.onclick = (e) => {
    e.stopPropagation();
    const r = (S.reports || []).find(x => x.id === n.dataset.redirect); if (!r) return;
    modal(`<h3>إعادة توجيه التقرير رقم ${fmtSeq(r.seq)}</h3>
      <p class="hint">التقرير هيرجع للدورة: يا للموظف يعدّله، يا لإدارة التشغيل تراجعه. اختار.</p>
      <div class="acts" style="flex-wrap:wrap">
        <button class="btn small gold" id="rdEmp">حوّل للموظف</button>
        <button class="btn small" id="rdOps">حوّل لإدارة التشغيل</button>
        <button class="btn small ghost" onclick="__closeModal()">رجوع</button>
      </div>`);
    $('#rdEmp').onclick = () => {
      modal(`<h3>تحويل التقرير ${fmtSeq(r.seq)} للموظف</h3><p class="hint">اكتب للموظف اللي محتاج تعديله (إجباري — هيظهر عنده في «الملغي»).</p>
        <div class="field"><textarea id="rdWhy" rows="3" placeholder="مثال: ساعات الانتظار ناقصة، صحّحها وابعت تاني"></textarea></div>
        <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button><button class="btn small gold" id="rdEmpGo">حوّل للموظف</button></div>`);
      $('#rdEmpGo').onclick = async () => {
        const why = ($('#rdWhy').value || '').trim();
        if (!why) { toast('اكتب للموظف اللي محتاج تعديله'); return; }
        try { await api.call('POST', '/api/dup-action', { action: 'redirect', ids: [r.id], to: 'employee', reason: why }); closeModal(); toast('اتحوّل للموظف'); await api.refresh(); render(); }
        catch (err) { toast(err.message || 'حصل خطأ'); }
      };
    };
    $('#rdOps').onclick = async () => {
      try { await api.call('POST', '/api/dup-action', { action: 'redirect', ids: [r.id], to: 'ops' }); closeModal(); toast('اتحوّل لإدارة التشغيل'); await api.refresh(); render(); }
      catch (err) { toast(err.message || 'حصل خطأ'); }
    };
  });
  $$('[data-cancdel]').forEach(n => n.onclick = (e) => {
    e.stopPropagation();
    const r = (S.reports || []).find(x => x.id === n.dataset.cancdel); if (!r) return;
    modal(`<h3>حذف التقرير رقم ${fmtSeq(r.seq)}</h3><p class="hint">التقرير هيتشال من تاب «الملغي» نهائيًا ومش هيرجع في القوايم، والحركة هتتسجل باسمك في سجل الحركات.</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button><button class="btn small danger" id="cancDelGo">احذف التقرير</button></div>`);
    $('#cancDelGo').onclick = async () => {
      try { await api.call('POST', '/api/dup-action', { action: 'dismiss', ids: [r.id] }); closeModal(); toast('اتحذف التقرير من الملغي'); await api.refresh(); render(); }
      catch (err) { toast(err.message || 'حصل خطأ'); }
    };
  });
}

function lastMoveAt(r) {
  const d = r.del || {}, rv = r.rev || {}, ra = r.reactivated || {};
  return String(ra.at || rv.returnedAt || rv.resolvedAt || rv.at || d.at || r.updatedAt || r.date || '');
}
/* تاب «المراجعة»: طابور التشغيل + اللي مع الموظف + اللي خلص */
function renderReview() {
  const money = seesMoney();
  const canOps = api.mode === 'server' && (S.role === 'ops' || (S.role === 'admin' && adminSession()));
  const all = canceledInReview().sort(revSortNew);
  const queue = all.filter(r => revStageOf(r) === 'ops');
  const withEmp = all.filter(r => revStageOf(r) === 'employee');
  const done = all.filter(r => revStageOf(r) === 'done');
  const row = (r, actions) => `<div class="rep revrow" data-rep="${r.id}" style="cursor:pointer">
      <div class="seq">#${fmtSeq(r.seq)}</div>
      <div class="body">${revHead(r, money)}${revWhy(r)}</div>
      ${actions || ''}
    </div>`;
  const opsBtns = (r) => canOps ? `<div class="rev-acts">
      <button class="btn small gold" data-revedit="${r.id}">أعدّل التقرير</button>
      <button class="btn small ghost" data-revreturn="${r.id}">أرجّعه للموظف</button>
      <button class="btn small danger" data-revdel="${r.id}">احذف التقرير</button>
    </div>` : '';
  /* سجل الحركات: أي تقرير اتلغى أو اتعمله إعادة توجيه أو إعادة تفعيل */
  const histAll = (S.reports || []).filter(r => r.del || r.rev || r.reactivated).map(r => ({ r, at: lastMoveAt(r) }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const histDay = S.revHistDate || '';
  const hist = (histDay ? histAll.filter(x => x.r.date === histDay) : histAll).slice(0, 60);
  const moveLine = (r) => {
    const d = r.del || {}, rv = r.rev || {}, ra = r.reactivated || {};
    const dt = (x) => x ? fmtDate(String(x).slice(0, 10)) : '';
    const parts = [];
    if (ra.at) parts.push(`اتفعّل تاني${ra.by ? ' بواسطة ' + esc(actorName(ra.by, r)) : ''}${ra.at ? ' · ' + dt(ra.at) : ''}`);
    if (rv.returnedAt) parts.push(`اتوجّه${rv.returnedBy ? ' بواسطة ' + esc(actorName(rv.returnedBy, r)) : ''} · ${dt(rv.returnedAt)}`);
    if (rv.resolvedAt) parts.push(`خلصت المراجعة${rv.resolvedBy ? ' · ' + esc(actorName(rv.resolvedBy, r)) : ''} · ${dt(rv.resolvedAt)}`);
    if (d.at) parts.push(`اتلغى${d.by ? ' بواسطة ' + esc(actorName(d.by, r)) : ''} · ${dt(d.at)}${d.reason === 'duplicate' ? ' (تقرير مكرر)' : ''}`);
    const why = rv.reason || r.rejectReason || (d.reason === 'duplicate' ? 'تقرير مكرر' : '');
    return `<div class="m">${parts.length ? 'آخر حركة: ' + parts[0] : 'مفيش حركة مسجلة'}${why ? ' · السبب: ' + esc(why) : ''}</div>`;
  };
  view.innerHTML = `
    <div class="card"><h2>المراجعة <span class="pill" style="margin-inline-start:6px">${queue.length}</span></h2>
      <p class="hint" style="margin:-4px 0 0">التقارير اللي الحسابات لغتها ومستنية التشغيل: تعدّلها بنفسك، أو ترجّعها للموظف بسبب. أول ما الموظف يعدّل، التقرير يرجع معتمد على طول وتوصل نسخة للحسابات والتشغيل من غير اعتماد تاني. كل حركة متسجلة باسم صاحبها ووقتها.</p></div>
    ${queue.length ? queue.map(r => row(r, opsBtns(r))).join('') : `<div class="card"><div class="empty">مفيش تقارير مستنية مراجعتك. 👌</div></div>`}
    ${withEmp.length ? `<div class="card" style="padding:10px"><b>راجعة للموظف</b><div class="hint" style="margin:2px 0 0">الموظف بيشوفها في تاب «الملغي» عنده ويعدّلها، وأول ما يبعتها ترجع معتمدة على طول.</div></div>${withEmp.map(r => row(r)).join('')}` : ''}
    ${done.length ? `<div class="card" style="padding:10px"><b>خلصت مراجعتها</b><div class="hint" style="margin:2px 0 0">اتعدّلت ورجعت معتمدة، ووصلت نسخة للحسابات والتشغيل.</div></div>${done.slice(0, 40).map(r => row(r)).join('')}` : ''}
    <div class="card"><h2>ملغية ومعاد توجيهها <span class="pill" style="margin-inline-start:6px">${hist.length}</span></h2>
      <p class="hint" style="margin:-4px 0 8px">آخر حركة على كل تقرير: مين لغاه أو وجّهه، السبب، والتاريخ — وحالته الحالية.</p>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px">
        <input type="date" id="revHistDate" value="${esc(histDay)}" style="font:inherit;font-size:13px;padding:6px 8px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink)">
        ${histDay ? '<button class="btn small ghost" id="revHistAll">كل التواريخ</button>' : ''}
      </div>
      ${hist.length ? hist.map(x => `<div class="rep revrow" data-rep="${x.r.id}" style="cursor:pointer">
        <div class="seq">#${fmtSeq(x.r.seq)}</div>
        <div class="body">${revHead(x.r, money)}${moveLine(x.r)}</div>
        <div class="rev-acts">${statusBadge(x.r.status, x.r)}</div>
      </div>`).join('') : '<div class="empty">مفيش حركات في الفترة دي.</div>'}</div>`;
  $$('[data-rep]').forEach(n => n.onclick = (e) => { if (e.target.closest('button')) return; openReport(n.dataset.rep); });
  const rhd = $('#revHistDate'); if (rhd) rhd.onchange = (e) => { S.revHistDate = e.target.value || ''; renderReview(); };
  if ($('#revHistAll')) $('#revHistAll').onclick = () => { S.revHistDate = ''; renderReview(); };
  $$('[data-revedit]').forEach(n => n.onclick = () => startReviewEdit(n.dataset.revedit));
  $$('[data-revdel]').forEach(n => n.onclick = (e) => {
    e.stopPropagation();
    const r = (S.reports || []).find(x => x.id === n.dataset.revdel);
    modal(`<h3>حذف التقرير رقم ${fmtSeq(r ? r.seq : 0)}</h3><p class="hint">التقرير هيتلغي ويتشال من التقفيل والحسابات. الحركة هتتسجل باسمك.</p>
      <div class="acts"><button class="btn small ghost" onclick="__closeModal()">رجوع</button><button class="btn small danger" id="revDelGo">أيوه، احذفه</button></div>`);
    $('#revDelGo').onclick = async () => {
      try { await api.call('POST', '/api/dup-action', { action: 'delete', ids: [n.dataset.revdel] }); closeModal(); toast('اتحذف التقرير'); await api.refresh(); render(); }
      catch (err) { toast(err.message || 'حصل خطأ'); }
    };
  });
  $$('[data-revreturn]').forEach(n => n.onclick = () => {
    const r = (S.reports || []).find(x => x.id === n.dataset.revreturn);
    if (!r) return;
    modal(`<h3>إرجاع التقرير رقم ${fmtSeq(r.seq)} للموظف</h3><p class="hint">الموظف هيشوف التقرير في تاب «الملغي» عنده مع السبب اللي هتكتبه. أول ما يعدّله ويبعته، بيرجع معتمد على طول وتوصل نسخة للحسابات والتشغيل.</p>
      <div class="field"><textarea id="rvWhy2" rows="3" placeholder="مثال: محتاج صورة التوقيع وساعات الانتظار للودر"></textarea></div>
      <div class="acts" style="margin-top:10px"><button class="btn small gold" id="rvGo2">إرجاع للموظف</button><button class="btn small ghost" onclick="__closeModal()">رجوع</button></div>`);
    $('#rvGo2').onclick = async () => {
      const why = ($('#rvWhy2').value || '').trim();
      if (!why) { toast('لازم تكتب السبب'); return; }
      try { await api.review({ action: 'ops-return', id: r.id, reason: why }); closeModal(); toast('التقرير رجع للموظف بالسبب'); render(); }
      catch (e) { toast(e.message || 'مش مسموح'); }
    };
  });
}

/* التشغيل يعدّل تقرير في المراجعة: نفس شاشة تحرير التقرير بس النتيجة تروح لدورة المراجعة */
function startReviewEdit(id) {
  const r = (S.reports || []).find(x => x.id === id);
  if (!r) return;
  S.draft = {
    editingId: r.id, editingSeq: r.seq, editingStatus: r.status, rejectReason: r.rejectReason || '',
    reviewEdit: true, reviewReason: (r.rev && r.rev.reason) || '',
    date: r.date, shift: r.shift, shiftStart: r.shiftStart || '', shiftEnd: r.shiftEnd || '', place: r.place, client: r.client, cargo: r.cargo, equipCount: r.equipCount || '', supervisor: r.supervisor,
    contractors: (r.contractors || []).map(c => ({ name: c.name, rows: (c.rows || []).map(x => ({ ...x, work: '' })) })),
    notes: r.notes, employeeName: r.employee?.name || '', employeePhone: r.employee?.phone || '', signature: r.signature || ''
  };
  S.tab = 'new'; closeModal(); renderChrome(); render();
}

/* تاب الكشوف المقفولة: مقاول → كشوفه المقفولة → فتح/طباعة/إكسل */
async function renderClosedStatements() {
  const scY = window.scrollY;
  await renderClosedStatementsInner();
  if (S.tab === 'closedst') requestAnimationFrame(() => window.scrollTo(0, scY));
}
async function renderClosedStatementsInner() {
  if (S.weeks == null) {
    if (!view.querySelector('.card')) view.innerHTML = '<div class="card"><div class="hint">بيحمّل التقارير المنتهية…</div></div>';
    await ensureWeeks();
    if (S.tab !== 'closedst') return;
  }
  const reps = (S.reports || []).filter(r => !isArchived(r) && r.status !== 'canceled');
  if (S.clSel) {
    const cl = (S.closings || []).find(x => +x.id === +S.clSel);
    const pool = cl ? (S.reports || []).filter(r => r.status !== 'canceled' && (cl.kind === 'nd' ? ndRowsOfClosing(r, cl.id).length : (r.closing && +r.closing.id === cl.id))) : [];
    if (cl && pool.length) {
      return renderCtPeriod({
        key: 'cl', name: cl.contractor, pool,
        defFrom: cl.from_date, defTo: cl.to_date,
        title: `قفل ${clNo(cl)} · ${esc(cl.contractor)}`,
        subtitle: `من ${fmtDate(cl.from_date)} لـ ${fmtDate(cl.to_date)}`,
        closing: cl,
        back: () => { S.clSel = null; render(); window.scrollTo(0, 0); }
      });
    }
    S.clSel = null;
  }
  const allClosings = (S.closings || []).map(cl => ({ ...cl, list: cl.kind === 'nd' ? reps.filter(r => ndRowsOfClosing(r, cl.id).length) : reps.filter(r => r.closing && +r.closing.id === cl.id) })).filter(cl => cl.list.length);
  /* فلتر الشهر: الكشوف اللي آخر فترة فيها جوه الشهر المختار — الافتراضي «كل الشهور» */
  const clMonthOf = (cl) => String(cl.to_date || cl.from_date || '').slice(0, 7);
  const curM = shiftDayISO().slice(0, 7);
  const prevM = (() => { const [y, mm] = curM.split('-').map(Number); const d = new Date(y, mm - 2, 1); return isoD(d).slice(0, 7); })();
  if (!S.clScope) S.clScope = 'all';
  let clPick = '';
  if (S.clScope === 'month') clPick = curM; else if (S.clScope === 'prev') clPick = prevM; else if (S.clScope === 'pick') clPick = S.clMonth || curM;
  const closings = clPick ? allClosings.filter(cl => clMonthOf(cl) === clPick) : allClosings;
  const clScopeLabel = clPick ? monthLabel(clPick) : 'كل الشهور';
  const clChips = `<div class="card" style="padding:10px">
      <div class="hint" style="margin:0 0 6px">الكشوف المقفولة: <b>${esc(clScopeLabel)}</b> · ${closings.length} كشف</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">
        <button class="btn small ${S.clScope === 'all' ? 'gold' : 'ghost'}" data-clscope="all">كل الشهور</button>
        <button class="btn small ${S.clScope === 'month' ? 'gold' : 'ghost'}" data-clscope="month">الشهر ده</button>
        <button class="btn small ${S.clScope === 'prev' ? 'gold' : 'ghost'}" data-clscope="prev">الشهر اللي فات</button>
      </div>
      <div class="field" style="margin:0"><label>شهر معيّن</label><input type="month" id="clMonthPick" value="${esc(S.clMonth || shiftDayISO().slice(0, 7))}"></div>
    </div>`;
  const netOf = (cl) => { const stt = statementsIn(cl.list, cl.kind === 'nd' ? { onlyND: true } : undefined).find(s => normName(s.name) === normName(cl.contractor)); return stt ? Math.round(stt.net) : 0; };
  const clCard = (cl) => `<div class="rep" data-cl="${cl.id}"><div class="seq">${cl.list.length}</div><div class="body"><div class="t">${clNo(cl)} <span class="badge" style="background:#e0f2fe;color:#075985">${cl.kind === 'nd' ? 'تقفيل بدون سائق (مدمج)' : cl.kind === 'monthly' ? 'تقفيل شهري' : 'تقفيل أسبوعي'}</span> ${cl.paid_at ? '<span class="badge conf">مدفوع ✓</span>' : '<span class="badge">غير مدفوع</span>'}</div><div class="m">من ${fmtDate(cl.from_date)} لـ ${fmtDate(cl.to_date)} · ${cl.list.length} تقرير · ${cl.kind === 'nd' ? 'مدمج في كشف المقاول (مفيش مبلغ منفصل)' : 'المستحق ' + fmt(netOf(cl)) + ' ج'} · اتقفل ${fmtDate(String(cl.closed_at || '').slice(0, 10))}</div></div><span style="color:var(--muted)">‹</span></div>`;
  if (S.closedCt) {
    const nm = S.closedCt;
    const mine = allClosings.filter(cl => normName(cl.contractor) === normName(nm))
      .sort((a, b) => String(b.closed_at || '').localeCompare(String(a.closed_at || '')) || (b.id || 0) - (a.id || 0));
    if (!mine.length) { S.closedCt = null; }
    else {
      const tot = mine.reduce((s, cl) => s + netOf(cl), 0);
      const unpaid = mine.filter(cl => !cl.paid_at).length;
      view.innerHTML = `
        <div class="card" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <button class="btn ghost small" id="csBack">→ التقارير المنتهية</button>
          <div style="flex:1;min-width:150px"><b style="font-size:16px">${esc(nm)}</b><div class="hint">${mine.length} كشف مقفول · إجمالي المستحق ${fmt(tot)} ج${unpaid ? ` · ${unpaid} غير مدفوع` : ' · الكل مدفوع ✓'}</div></div>
        </div>
        ${mine.map(clCard).join('')}`;
      $('#csBack').onclick = () => { S.closedCt = null; render(); window.scrollTo(0, 0); };
      $$('[data-cl]').forEach(n => n.onclick = () => { S.clSel = +n.dataset.cl; render(); window.scrollTo(0, 0); });
      return;
    }
  }
  const byCt = new Map();
  for (const cl of closings) {
    const ck = ctKey(cl.contractor);
    if (!byCt.has(ck)) byCt.set(ck, { name: cl.contractor, count: 0, tot: 0, unpaid: 0, last: '' });
    const x = byCt.get(ck); x.count++;
    x.tot += netOf(cl);
    if (!cl.paid_at) x.unpaid++;
    const d = String(cl.closed_at || '').slice(0, 10);
    if (d > x.last) x.last = d;
  }
  const cts = Array.from(byCt.values()).sort((a, b) => String(b.last).localeCompare(String(a.last)) || a.name.localeCompare(b.name, 'ar'));
  view.innerHTML = `
    <div class="card">
      <h2><span class="n">ك</span> التقارير المنتهية</h2>
      <p class="hint" style="margin:-4px 0 0">كل مقاول اتقفل كشفه بيطلع هنا مع كشوفه: رقم القفل والمدة والمستحق وحالة السداد. دوس على المقاول وبعدين على الكشف عشان تفتحه أو تطبعه أو تصدّره إكسل. الكشوف دي بتتجمع في «التقفيل الشهري» وبتتأرشف مع شهرها.</p>
    </div>
    ${clChips}
    ${cts.length ? cts.map(x => `<div class="rep" data-csct="${esc(x.name)}"><div class="seq">${x.count}</div><div class="body"><div class="t">${esc(x.name)} ${x.unpaid ? `<span class="badge">${x.unpaid} غير مدفوع</span>` : '<span class="badge conf">الكل مدفوع ✓</span>'}</div><div class="m">${x.count} كشف مقفول · إجمالي المستحق ${fmt(x.tot)} ج${x.last ? ' · آخر قفل ' + fmtDate(x.last) : ''}</div></div><span style="color:var(--muted)">‹</span></div>`).join('') : `<div class="card"><div class="empty">مفيش كشوف مقفولة في ${esc(clScopeLabel)}. جرّب «كل الشهور».</div></div>`}`;
  $$('[data-csct]').forEach(n => n.onclick = () => { S.closedCt = n.dataset.csct; render(); window.scrollTo(0, 0); });
  $$('[data-clscope]').forEach(b => b.onclick = () => { S.clScope = b.dataset.clscope; render(); window.scrollTo(0, 0); });
  if ($('#clMonthPick')) { $('#clMonthPick').onchange = (e) => { if (!e.target.value) return; S.clMonth = e.target.value; S.clScope = 'pick'; render(); window.scrollTo(0, 0); }; $('#clMonthPick').addEventListener('click', (e) => { try { if (e.target.showPicker) e.target.showPicker(); } catch (err) { /* مش مدعّم */ } }); }
}

/* صفحة تقارير مقاول لفترة (من/إلى) مع طباعة وإكسل — بتتستخدم في الأسبوعي وقايمة التقارير */
function renderCtPeriod(cfg) {
  const from = S[cfg.key + 'From'] || cfg.defFrom || '';
  const to = S[cfg.key + 'To'] || cfg.defTo || '';
  const inR = cfg.pool.filter(r => inRange(r, from, to));
  const shown = inR.filter(r => (r.contractors || []).some(c => normName(ctName(c)) === normName(cfg.name))).sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.seq - b.seq);
  const lbl = periodLabel(from, to);
  const row2 = (r) => `<div class="rep" data-rep="${r.id}"><div class="seq">#${fmtSeq(r.seq)}</div><div class="body"><div class="t">${esc(r.place || '—')}${r.client ? ' — ' + esc(r.client) : ''}</div><div class="m">${fmtDate(r.date)} · ${shiftLabel(r)}</div></div>${statusBadge(r.status, r)}</div>`;
  view.innerHTML = `
    <div class="card" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <button class="btn ghost small" id="ctb">→ رجوع</button>
      <div style="flex:1;min-width:150px"><b style="font-size:16px">${cfg.title}</b><div class="hint">${cfg.subtitle} · ${shown.length} تقرير${cfg.closing ? (cfg.closing.paid_at ? ' · مدفوع ✓' : ' · غير مدفوع') : ''}</div></div>
      <button class="btn small" id="ctXls">إكسل المقاول</button>
      <button class="btn small gold" id="ctPrint">طباعة كشف</button>
      ${cfg.closing ? `<button class="btn small ${cfg.closing.paid_at ? 'ghost' : 'gold'}" id="ctPay">${cfg.closing.paid_at ? 'إلغاء السداد' : 'تسجيل سداد ✓'}</button><button class="btn small ghost" id="ctReopen">إعادة فتح القفل</button>` : ''}
    </div>
    <div class="card" style="padding:10px"><div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
      <div class="field" style="margin:0"><label>من</label><input type="date" id="ctFrom" value="${from}"></div>
      <div class="field" style="margin:0"><label>إلى</label><input type="date" id="ctTo" value="${to}"></div></div>
      <button class="btn small ghost" id="ctGo" style="margin-top:8px">تطبيق الفترة</button>
      <div class="hint" style="margin:6px 0 0">تقدر تطبع أو تصدّر كشف المقاول لأي فترة.</div></div>
    ${shown.length ? shown.map(row2).join('') : '<div class="card"><div class="empty">مفيش تقارير للمقاول ده في الفترة دي.</div></div>'}`;
  $('#ctb').onclick = cfg.back;
  $('#ctGo').onclick = () => { S[cfg.key + 'From'] = $('#ctFrom').value; S[cfg.key + 'To'] = $('#ctTo').value; render(); };
  const meta = cfg.closing ? { no: clNo(cfg.closing), kind: cfg.closing.kind || null, paid: !!cfg.closing.paid_at, paidAt: cfg.closing.paid_at, paidBy: cfg.closing.paid_by } : null;
  const xlbl = meta ? `${meta.no} · ${cfg.name} · ${lbl}` : `${cfg.name} · ${lbl}`;
  $('#ctXls').onclick = () => { const one = onlyCt(shown, cfg.name); if (!one.length) return toast('مفيش تقارير في الفترة دي'); exportContractorsXlsx(one, xlbl, meta ? `closing-${meta.no}-${cfg.name}.xlsx` : `contractor-${cfg.name}-${from || 'all'}-${to || 'all'}.xlsx`, meta && meta.kind === 'nd' ? { ndOnly: true } : undefined); toast('نزل إكسل ' + cfg.name); };
  $('#ctPrint').onclick = () => { const one = onlyCt(shown, cfg.name); if (!one.length) return toast('مفيش تقارير في الفترة دي'); printSheets(one, xlbl, meta); };
  if (cfg.closing) {
    const cl = cfg.closing;
    $('#ctPay').onclick = () => {
      confirmBox(cl.paid_at ? 'إلغاء تسجيل سداد القفل ده؟' : `تسجيل سداد «${clNo(cl)} · ${cl.contractor}»؟ هيتحط عليه علامة مدفوع باسمك وتاريخ النهاردة.`).then(async (ok) => {
        if (!ok) return;
        try { await api.payClosing(cl.id, !cl.paid_at); toast(cl.paid_at ? 'اتشالت علامة السداد' : 'اتسجل السداد ✓'); render(); } catch (e) { toast(e.message || 'مشكلة'); }
      });
    };
    $('#ctReopen').onclick = () => {
      confirmBox(`إعادة فتح «${clNo(cl)}»؟ تقارير ${cl.contractor} هترجع مفتوحة تاني والقفل هيتمسح.`).then(async (ok) => {
        if (!ok) return;
        try { await api.reopenClosing(cl.id); S.clSel = null; toast('اتفتح القفل'); render(); } catch (e) { toast(e.message || 'مشكلة'); }
      });
    };
  }
  $$('[data-rep]').forEach(n => n.onclick = () => openReport(n.dataset.rep));
}

/* كشف الحساب للطباعة: صفحة لكل تقرير + صفحة ملخص في الآخر */
function statementPages(st, label, meta) {
  const bySeq = new Map();
  for (const r of st.rows) { if (!bySeq.has(r.seq)) bySeq.set(r.seq, []); bySeq.get(r.seq).push(r); }
  const seqs = [...bySeq.keys()];
  const stHead = ['التاريخ', 'المعدة', 'مكان العمل', 'الكود', 'ساعات العمل', 'انتظار', 'خصم ساعات', 'سعر الساعة', 'سعر الانتظار', 'قبل الخصم', 'خصم نقدي', 'المستحق'];
  const rowsHTML = (rows) => rows.map(r => `<tr><td>${fmtDate(r.date)}</td><td>${esc(r.type)}${r.nd ? ' <b>· بدون سائق</b>' : ''}</td><td>${esc(r.place || '—')}</td><td>${esc(r.code)}</td><td>${fmt(r.work)}</td><td>${fmt(r.wait)}</td><td>${fmt(r.discH)}</td><td>${r.nd ? '—' : fmt(r.rateW)}</td><td>${fmt(r.rateWt)}</td><td>${fmt(Math.round(r.gross))}</td><td>${fmt(Math.round(r.discCash))}</td><td>${fmt(Math.round(r.net))}</td></tr>`).join('');
  const sum = (rows) => rows.reduce((a, r) => ({ work: a.work + r.work, wait: a.wait + r.wait, discH: a.discH + r.discH, gross: a.gross + r.gross, discCash: a.discCash + r.discCash, net: a.net + r.net }), { work: 0, wait: 0, discH: 0, gross: 0, discCash: 0, net: 0 });
  const foot = `<div class="foot"><div class="box">توقيع المقاول</div><div class="box">الحسابات</div><div class="box">إدارة التشغيل</div></div>`;
  /* صفحة لكل يوم: جدول للوردية النهارية وجدول للوردية الليلية، كل واحد بعنوانه وإجماليه */
  const dates = Array.from(new Set(seqs.map(sq => bySeq.get(sq)[0].date))).sort();
  const shRank = (sq) => (bySeq.get(sq)[0].shift === 'night' ? 1 : 0);
  const shName = (sh) => (sh === 'night' ? 'الوردية الليلية' : 'الوردية النهارية');
  const pages = dates.map((d) => {
    const daySeqs = seqs.filter(sq => bySeq.get(sq)[0].date === d).sort((a, b) => shRank(a) - shRank(b) || a - b);
    const head0 = bySeq.get(daySeqs[0])[0];
    const blocks = daySeqs.map((sq) => {
      const rows = bySeq.get(sq), t = sum(rows), head = rows[0];
      return `<div class="shifthdr"><b>تقرير ${shName(head.shift)}</b><span>تقرير رقم ${fmtSeq(sq)}${head.status !== 'confirmed' ? ' *' : ''} · عدد المعدات: ${rows.length}</span></div>
      <table class="stm"><thead><tr>${stHead.map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${rowsHTML(rows)}</tbody>
      <tfoot><tr><td colspan="4">إجمالي ${shName(head.shift)}</td><td>${fmt(t.work)}</td><td>${fmt(t.wait)}</td><td>${fmt(t.discH)}</td><td>—</td><td>—</td><td>${fmt(Math.round(t.gross))}</td><td>${fmt(Math.round(t.discCash))}</td><td>${fmt(Math.round(t.net))}</td></tr></tfoot></table>`;
    }).join('');
    return `<section class="sheet">
      ${printBrand()}
      <div class="hdr"><div><h2>كشف حساب مقاول</h2><div style="font-size:10pt">${esc(st.name)}</div></div>
        <div class="meta"><div><b>التاريخ:</b> ${fmtDate(d)}</div><div><b>مكان العمل:</b> ${esc(head0.place || '—')}</div><div><b>تقارير اليوم:</b> ${daySeqs.length}</div><div><b>الفترة:</b> ${esc(label)}</div></div></div>
      ${blocks}
      ${foot}
    </section>`;
  });
  const perReport = seqs.map(sq => { const rows = bySeq.get(sq), t = sum(rows); return { sq, date: rows[0].date, shift: rows[0].shift, status: rows[0].status, n: rows.length, ...t }; });
  const shiftTot = (sh) => { const rs = st.rows.filter(r => (r.shift || 'day') === sh); const t = sum(rs); return { n: new Set(rs.map(r => r.seq)).size, ...t }; };
  const dayT = shiftTot('day'), nightT = shiftTot('night');
  return `<section class="sheet sumsheet">
    ${printBrand()}
    <div class="hdr"><div><h2>ملخص كشف الحساب</h2><div style="font-size:10pt">${esc(st.name)}</div></div>
      <div class="meta">${meta ? `<div><b>رقم القفل:</b> ${esc(meta.no)}</div>` : ''}<div><b>الفترة:</b> ${esc(label)}</div><div><b>عدد التقارير:</b> ${seqs.length}</div><div><b>حالة السداد:</b> ${meta ? (meta.paid ? 'مدفوع ✓' + (meta.paidAt ? ' ' + fmtDate(String(meta.paidAt).slice(0, 10)) : '') : 'غير مدفوع') : '—'}</div></div></div>
    <div class="kv"><div><b>ساعات العمل:</b> ${fmt(st.work)}</div><div><b>ساعات الانتظار:</b> ${fmt(st.wait)}</div><div><b>خصم ساعات:</b> ${fmt(st.discH)}</div>
      <div><b>المبلغ قبل الخصم:</b> ${fmt(Math.round(st.gross))} ج</div><div><b>خصم نقدي:</b> ${fmt(Math.round(st.discCash))} ج</div><div><b>المستحق:</b> ${fmt(Math.round(st.net))} ج</div></div>
    <table class="sumt"><thead><tr>${['تقرير', 'التاريخ', 'الوردية', 'عدد المعدات', 'ساعات العمل', 'انتظار', 'خصم ساعات', 'قبل الخصم', 'خصم نقدي', 'المستحق'].map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${perReport.map(p => `<tr><td>${fmtSeq(p.sq)}${p.status !== 'confirmed' ? '*' : ''}</td><td>${fmtDate(p.date)}</td><td>${esc(shiftLabel({ shift: p.shift }))}</td><td>${p.n}</td><td>${fmt(p.work)}</td><td>${fmt(p.wait)}</td><td>${fmt(p.discH)}</td><td>${fmt(Math.round(p.gross))}</td><td>${fmt(Math.round(p.discCash))}</td><td>${fmt(Math.round(p.net))}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="3">الإجمالي</td><td>${perReport.reduce((a, p) => a + p.n, 0)}</td><td>${fmt(st.work)}</td><td>${fmt(st.wait)}</td><td>${fmt(st.discH)}</td><td>${fmt(Math.round(st.gross))}</td><td>${fmt(Math.round(st.discCash))}</td><td>${fmt(Math.round(st.net))}</td></tr></tfoot></table>
    <table class="sumt" style="margin-top:6px"><thead><tr>${['الوردية', 'عدد التقارير', 'ساعات العمل', 'انتظار', 'قبل الخصم', 'خصم نقدي', 'المستحق'].map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>
      <tr><td>تقرير الوردية النهارية</td><td>${dayT.n}</td><td>${fmt(dayT.work)}</td><td>${fmt(dayT.wait)}</td><td>${fmt(Math.round(dayT.gross))}</td><td>${fmt(Math.round(dayT.discCash))}</td><td><b>${fmt(Math.round(dayT.net))}</b></td></tr>
      <tr><td>تقرير الوردية الليلية</td><td>${nightT.n}</td><td>${fmt(nightT.work)}</td><td>${fmt(nightT.wait)}</td><td>${fmt(Math.round(nightT.gross))}</td><td>${fmt(Math.round(nightT.discCash))}</td><td><b>${fmt(Math.round(nightT.net))}</b></td></tr>
    </tbody></table>
    ${st.unpriced ? `<div class="notes">⚠ ${st.unpriced} معدة بدون سعر مسجل (المبلغ صفر). سجّل سعرها في تبويب المعدات.</div>` : ''}
    ${st.ndIncluded ? `<div class="notes">ℹ ${st.ndIncluded} تقرير بدون سائق داخل الكشف ده ومحسوب ضمن الإجمالي، ومكتوب عليه «بدون سائق».</div>` : ''}
    ${st.unconfirmed ? `<div class="notes">* تقارير لسه غير معتمدة (${st.unconfirmed}). الكشف مبدئي لحد اعتمادها.</div>` : ''}
    ${foot}
  </section>` + pages.join('');
}

function printSheets(reps, label, meta) {
  const ndMode = !!(meta && meta.kind === 'nd');
  const list = statementsIn(reps, ndMode ? { onlyND: true } : {});
  view.innerHTML = `
    <div class="card noprint" style="display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap">
      <div><b>كشف مقاول — ${esc(label)}</b><div class="hint">مقاس A4 · كشف لكل مقاول (${list.length}) · صفحة ملخص أولاً وبعدها صفحة لكل تقرير</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn small gold" id="psPrint">طباعة</button>
        <button class="btn small ghost" id="psBack">رجوع</button>
      </div>
    </div>
    ${list.length ? list.map(st => ndMode ? ndStatementSheet(st, label, meta) : statementPages(st, label, meta)).join('') : '<div class="card"><div class="empty">مفيش تقارير.</div></div>'}`;
  $('#psPrint').onclick = () => { const t = document.title; document.title = meta ? `closing-${meta.no}` : 'contractor-statement'; window.print(); document.title = t; };
  $('#psBack').onclick = () => { render(); };
}

/* صفحة مقاول من قايمة التقارير النشطة */
function renderCtListPage() {
  const pool = (S.reports || []).filter(r => !isArchived(r) && r.status !== 'canceled');
  renderCtPeriod({ key: 'ls', name: S.lsCt, pool, defFrom: '', defTo: '', title: esc(S.lsCt), subtitle: 'كل التقارير النشطة', back: () => { S.lsCt = null; render(); } });
}

/* ================= branding (logo + Arabic/English name) ================= */
const BR_DEFAULT = { nameAr: 'سيسكو ترانس', nameEn: 'SESCO Trans', logo: 'logo.png', about: 'تأسست «سيسكو ترانس للخدمات اللوجستية المتطورة» (شركة مساهمة مصرية) عام 1964 بفرعها الأول في الإسكندرية.\nتقدّم خدمات متكاملة: شحن وتفريغ السفن، نقل البضائع، التخليص الجمركي، والتخزين.\nمجموعة سيسكو يعمل بها أكثر من 2000 متخصص وتمتد لأكثر من 70 دولة.' };
let BR = { ...BR_DEFAULT };
function loadBrandingLocal() { try { return { ...BR_DEFAULT, ...JSON.parse(localStorage.getItem('eq_brand') || '{}') }; } catch (e) { return { ...BR_DEFAULT }; } }
async function loadBranding() {
  try { const r = await fetch('/api/branding'); if (r.ok && (r.headers.get('content-type') || '').includes('json')) { BR = { ...BR_DEFAULT, ...(await r.json()) }; applyBranding(); return; } } catch (e) {}
  BR = loadBrandingLocal(); applyBranding();
}
function logoImg(cls) { return BR.logo ? `<img class="${cls || 'brlogo'}" src="${BR.logo}" alt="">` : ''; }
function applyBranding() {
  const mark = document.querySelector('.mark');
  if (mark) { if (!mark.dataset.svg) mark.dataset.svg = mark.innerHTML; mark.innerHTML = BR.logo ? `<img src="${BR.logo}" alt="">` : mark.dataset.svg; mark.classList.toggle('hasimg', !!BR.logo); }
  const h1 = document.querySelector('.titles h1'); if (h1) h1.textContent = BR.nameAr || BR_DEFAULT.nameAr;
  const sub = document.querySelector('.titles .sub'); if (sub) sub.textContent = BR.nameEn || 'تقرير المعدات';
  paintAppTitle();
}
/* اسم التطبيق المثبت على الجهاز بيبقى باسم دور الحساب (المسؤول/الموظف/التشغيل/الحسابات) */
const APP_ROLE_NAMES = { admin: 'المسؤول', employee: 'الموظف', ops: 'التشغيل', accounting: 'الحسابات' };
function paintAppTitle() {
  const t = (S.role && APP_ROLE_NAMES[S.role]) || `${BR.nameAr || ''} · تقرير المعدات`;
  document.title = t;
  const m = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (m) m.setAttribute('content', t);
}
function brandBlock() {
  return `<div class="brandblock">${BR.logo ? `<img src="${BR.logo}" alt="">` : '<div class="brandmark">⚙</div>'}<div class="bn-ar">${esc(BR.nameAr)}</div><div class="bn-en" dir="ltr">${esc(BR.nameEn)}</div>${BR.about ? `<div class="bn-about">${esc(BR.about).replace(/\n/g, '<br>')}</div>` : ''}</div>`;
}
function printBrand() {
  return `<div class="pbrand">${logoImg('plogo')}<div><div class="pn-ar">${esc(BR.nameAr)}</div><div class="pn-en" dir="ltr">${esc(BR.nameEn)}</div></div></div>`;
}
function brandingCard() {
  return `<div class="card">
    <h2><span class="n">ه</span> هوية الشركة</h2>
    <p class="hint" style="margin:-4px 0 10px">الشعار والاسم بيظهروا في شاشة الدخول والشريط العلوي وكل الكشوف والتقارير المطبوعة.</p>
    <div class="grid one">
      <div class="field"><label>اسم الشركة بالعربي</label><input id="brAr" value="${esc(BR.nameAr)}"></div>
      <div class="field"><label>Company name (English)</label><input id="brEn" dir="ltr" value="${esc(BR.nameEn)}"></div>
      <div class="field"><label>نبذة عن الشركة (٣ أسطر)</label><textarea id="brAbout" rows="4">${esc(BR.about || '')}</textarea></div>
      <div class="field"><label>الشعار (PNG أو JPG)</label><div style="display:flex;gap:10px;align-items:center"><div class="logoprev" id="brPrev">${BR.logo ? `<img src="${BR.logo}" alt="">` : '—'}</div><input id="brFile" type="file" accept="image/png,image/jpeg"></div></div>
    </div>
    <div style="display:flex;gap:8px;margin-top:12px"><button class="btn gold small" id="brSave">حفظ الهوية</button><button class="btn ghost small" id="brClear">شيل الشعار</button><button class="btn ghost small" id="brReset">رجوع للأصلي</button></div>
  </div>`;
}
function bindBranding() {
  let logo = BR.logo;
  $('#brFile').onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => { const k = Math.min(1, 320 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); logo = c.toDataURL('image/png'); $('#brPrev').innerHTML = `<img src="${logo}" alt="">`; URL.revokeObjectURL(url); };
    img.onerror = () => toast('الملف مش صورة صالحة'); img.src = url;
  };
  $('#brClear').onclick = () => { logo = ''; $('#brPrev').textContent = '—'; };
  $('#brReset') && ($('#brReset').onclick = () => { $('#brAr').value = BR_DEFAULT.nameAr; $('#brEn').value = BR_DEFAULT.nameEn; $('#brAbout').value = BR_DEFAULT.about; logo = BR_DEFAULT.logo; $('#brPrev').innerHTML = `<img src="${logo}" alt="">`; });
  $('#brSave').onclick = async () => {
    const v = { nameAr: $('#brAr').value.trim() || BR_DEFAULT.nameAr, nameEn: $('#brEn').value.trim() || BR_DEFAULT.nameEn, about: $('#brAbout').value.trim(), logo };
    try {
      if (api.mode === 'server') await api.call('PUT', '/api/branding', v); else localStorage.setItem('eq_brand', JSON.stringify(v));
      BR = v; applyBranding(); toast('اتحفظت هوية الشركة');
    } catch (e) { toast(e.message || 'مشكلة'); }
  };
}

/* ================= admin ================= */
const ADMIN_USERS = ['codex2', 'codex3', 'codex4', 'codex5'];

const admShort = (u) => String(u || '').split('@')[0];

async function adminRecords() {
  let list = [];
  try { list = await api.listAdmins(); } catch (e) { console.warn(e); }
  /* السيرفر بيرجّع الاسم كامل (codex2@demo.local) — بنعرض اللي راجع منه فعلًا، مش أسماء مكتوبة في الكود */
  const rows = [], seen = new Set();
  for (const a of (Array.isArray(list) ? list : [])) {
    const u = String((a && a.username) || '').trim();
    if (!u || seen.has(u.toLowerCase())) continue;
    seen.add(u.toLowerCase());
    rows.push({ username: u, name: (a && a.name) || '', hash: (a && a.hash) || '', salt: (a && a.salt) || '' });
  }
  /* وضع المعاينة من غير سيرفر: لو مفيش قايمة، نعرض الأسماء الثابتة */
  if (!rows.length && api.mode !== 'server') for (const u of ADMIN_USERS) rows.push({ username: u, name: '', hash: '', salt: '' });
  return rows;
}

async function renderAdminLogin() {
  /* على السيرفر قايمة الحسابات مش بتتقري قبل الدخول، فبنفتح شاشة دخول المسؤول مباشرة */
  if (api.mode === 'server' && !adminSession()) { renderServerLogin(false, '', true); return; }
  const recs = await adminRecords();
  const claimed = recs.filter(r => r.hash).length;
  view.innerHTML = `
    <div class="card">
      <h2><span class="n">م</span> دخول المسؤولين</h2>
      <p class="hint" style="margin:-4px 0 12px">${recs.length
        ? `حسابات المسؤول: ${esc(recs.map(r => admShort(r.username)).join(' · '))}. كل واحد بيدخل بحسابه ويحدد كلمة السر بتاعته أول مرة.`
        : 'مفيش حسابات مسؤول متاحة دلوقتي.'}</p>
      <div class="roles">
        ${recs.map(r => `<button class="role" data-adm="${esc(r.username)}">
          <span class="ic">${r.hash ? '✓' : '+'}</span>
          <span class="tx"><b>${esc(admShort(r.username))}</b><span>${r.hash ? esc(r.name || 'مقفول') : 'لسه مفتوح — حدد كلمة السر'}</span></span>
        </button>`).join('')}
      </div>
      <p class="hint" style="margin-top:10px">${claimed} من ${recs.length} مقفولين</p>
      <button class="btn ghost" id="adBack" style="margin-top:8px">رجوع</button>
    </div>`;
  $('#adBack').onclick = () => { S.role = ''; localStorage.removeItem('eq_role'); render(); };
  $$('[data-adm]').forEach(b => { b.onclick = () => {
    if (api.mode === 'server') { if (adminSession()) { S.tab = 'admin'; render(); } else renderServerLogin(false, b.dataset.adm, true); return; }
    renderAdminAuth(b.dataset.adm);
  }; });
}

async function renderAdminAuth(username) {
  const recs = await adminRecords();
  const rec = recs.find(r => r.username === username) || { username, hash: '', salt: '' };
  const fresh = !rec.hash;
  view.innerHTML = `
    <div class="card">
      <h2><span class="n">${fresh ? '+' : 'م'}</span> ${esc(username)}</h2>
      <p class="hint" style="margin:-4px 0 12px">${fresh
        ? 'الحساب ده لسه مفتوح. أول مرة تدخل عليه، حدد اسمك وكلمة السر بتاعتك — محدش تاني يعرفها.'
        : 'اكتب كلمة السر بتاعتك.'}</p>
      ${fresh ? `<div class="field" style="margin-bottom:8px"><label>اسمك</label><input id="adName" placeholder="اسمك"></div>` : ''}
      <div class="field" style="margin-bottom:8px"><label>كلمة السر</label><input id="adPass" type="password" autocomplete="${fresh ? 'new-password' : 'current-password'}" placeholder="••••••"></div>
      ${fresh ? `<div class="field" style="margin-bottom:8px"><label>تأكيد كلمة السر</label><input id="adPass2" type="password" autocomplete="new-password" placeholder="••••••"></div>` : ''}
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="btn gold" id="adGo">${fresh ? 'تثبيت كلمة السر والدخول' : 'دخول'}</button>
        <button class="btn ghost" id="adBack">رجوع</button>
      </div>
      ${fresh ? '<p class="hint" style="margin-top:10px">لو مش أنت صاحب الحساب، ارجع واختار حسابك.</p>' : ''}
    </div>`;
  $('#adBack').onclick = () => renderAdminLogin();
  $('#adGo').onclick = async () => {
    const pass = $('#adPass').value || '';
    if (pass.length < 6) { toast('كلمة السر ٦ حروف على الأقل'); return; }
    if (fresh) {
      const pass2 = $('#adPass2').value || '';
      if (pass !== pass2) { toast('كلمتين السر مش زي بعض'); return; }
      const nm = ($('#adName').value || '').trim() || username;
      const salt = makeSalt();
      await api.saveAdmin(username, { name: nm, salt, hash: await sha256(salt + pass), claimedAt: new Date().toISOString() });
      setAdminSession({ username, name: nm });
      toast('اتقفل الحساب بكلمة السر بتاعتك');
    } else {
      if (await sha256(rec.salt + pass) !== rec.hash) { toast('كلمة السر غلط'); return; }
      setAdminSession({ username, name: rec.name || username });
      toast('أهلاً ' + (rec.name || username));
    }
    const sess = adminSession();
    S.me = { name: (sess && sess.name) || username, phone: '', contractor: '' };
    localStorage.setItem('eq_me', JSON.stringify(S.me));
    S.role = 'admin';
    localStorage.setItem('eq_role', 'admin');
    S.tab = 'admin';
    render();
  };
}

const ROLE_AR = { admin: 'مسؤول', employee: 'موظف', ops: 'تشغيل', accounting: 'حسابات' };
async function renderUsersPanel(sess) {
  let users = []; try { users = await api.usersList(); } catch (e) { toast(e.message || 'مشكلة'); }
  const admins = users.filter(u => u.role === 'admin').length;
  view.innerHTML = `
    ${brandingCard()}
    <div class="card">
      <h2><span class="n">+</span> إضافة مستخدم</h2>
      <p class="hint" style="margin:-4px 0 10px">اكتب الإيميل واختار الدور. لو المستخدم اختار كلمة سر اكتبها، ولو سيبتها فاضية هيظهرلك كود إعداد يدخل بيه أول مرة ويحط كلمته بنفسه. تقدر تضيف أكتر من مستخدم لكل دور. الحد الأقصى للمسؤولين ٤.</p>
      <div class="field" style="margin-bottom:8px"><label>الإيميل (اسم الدخول)</label><input id="uaEmail" type="text" inputmode="email" autocapitalize="none" placeholder="name@example.com"></div>
      <div class="field" style="margin-bottom:8px"><label>الاسم</label><input id="uaName" placeholder="اسم الموظف"></div>
      <div class="field" style="margin-bottom:8px"><label>الدور</label><select id="uaRole"><option value="employee">موظف</option><option value="ops">تشغيل</option><option value="accounting">حسابات</option><option value="admin">مسؤول</option></select></div>
      <div class="field" style="margin-bottom:10px"><label>كلمة السر (اختياري، ٨ حروف على الأقل)</label><input id="uaPass" type="text" autocomplete="off" placeholder="سيبها فاضية لو هتديله كود إعداد"></div>
      <button class="btn gold" id="uaGo" style="width:100%">إضافة</button>
      <div id="uaOut"></div>
    </div>
    <div class="card">
      <h2><span class="n">${users.length}</span> المستخدمين (مسؤولين ${admins}/4)</h2>
      ${users.map(u => `<div class="rep" style="cursor:default;flex-wrap:wrap" data-u="${esc(u.username)}">
        <div class="seq">${u.disabled ? '⏸' : (u.claimed ? '✓' : '+')}</div>
        <div class="body"><div class="t" dir="ltr" style="text-align:right">${esc(u.username)}</div><div class="m">${esc(u.name || '')} · ${ROLE_AR[u.role] || esc(u.role)} · ${u.disabled ? 'متوقف' : (u.claimed ? 'شغال' : 'مستني الدخول الأول بكود الإعداد')}</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;width:100%;margin-top:8px">
          <button class="btn ghost small" data-act="pw">كلمة سر جديدة</button>
          <button class="btn ghost small" data-act="code">كود إعداد جديد</button>
          <button class="btn ghost small" data-act="role">تغيير الدور</button>
          <button class="btn ghost small" data-act="dis">${u.disabled ? 'تفعيل' : 'إيقاف'}</button>
          <button class="btn ghost small danger" data-act="del">حذف</button>
        </div>
        <div class="uaBox" style="width:100%"></div>
      </div>`).join('')}
    </div>
    <div class="card">
      <h2><span class="n">!</span> مسح البيانات التجريبية</h2>
      <p class="hint" style="margin:-4px 0 10px">قبل التشغيل الحقيقي: بيمسح كل التقارير والأسعار وعداد الترقيم، والحسابات بتفضل. مفيش رجوع، اعمل نسخة من «الخزنة» الأول لو محتاجها.</p>
      <div class="field" style="margin-bottom:8px"><label>اكتب كلمة: مسح</label><input id="rsWord" autocomplete="off"></div>
      <button class="btn danger" id="rsGo" style="width:100%">مسح كل البيانات</button>
    </div>
    <div class="card">
      <p class="hint" style="margin:0 0 10px">داخل باسم ${esc(sess.name || sess.username)} (${esc(sess.username)})</p>
      <button class="btn ghost small" id="adOut">خروج</button>
    </div>`;
  bindBranding();
  const again = () => renderUsersPanel(sess);
  const showCode = (box, email, code) => { box.innerHTML = `<div class="hint" style="margin-top:8px;padding:10px;background:#f1f9ff;border-radius:10px">كود الإعداد لـ <b dir="ltr">${esc(email)}</b>: <b dir="ltr" style="font-size:1.2em;letter-spacing:2px">${esc(code)}</b><br>اديه للمستخدم، بيدخل بيه أول مرة ويحط كلمة السر بتاعته. الكود بيظهر مرة واحدة هنا.</div>`; };
  $('#uaGo').onclick = async () => {
    try {
      const r = await api.userAdd({ email: $('#uaEmail').value, name: $('#uaName').value, role: $('#uaRole').value, password: $('#uaPass').value });
      toast('اتضاف المستخدم');
      if (r.setupCode) { await again(); showCode($('#uaOut'), '', r.setupCode); $('#uaOut').scrollIntoView(); }
      else again();
    } catch (e) { toast(e.message || 'مشكلة'); }
  };
  $$('[data-u]').forEach(row => {
    const u = row.dataset.u, box = row.querySelector('.uaBox');
    row.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
      const act = b.dataset.act;
      try {
        if (act === 'pw') {
          box.innerHTML = `<div class="field" style="margin-top:8px"><label>كلمة السر الجديدة (٨ حروف على الأقل)</label><input class="npw" type="text" autocomplete="off"></div><button class="btn small gold npwGo" style="margin-top:6px">حفظ</button>`;
          box.querySelector('.npwGo').onclick = async () => { try { await api.userSet(u, { password: box.querySelector('.npw').value }); toast('اتغيرت كلمة السر'); again(); } catch (e) { toast(e.message || 'مشكلة'); } };
        } else if (act === 'code') {
          const r = await api.userSet(u, { resetCode: true }); await again();
          const nb = document.querySelector(`[data-u="${CSS.escape(u)}"] .uaBox`); showCode(nb, u, r.setupCode);
        } else if (act === 'role') {
          box.innerHTML = `<div class="field" style="margin-top:8px"><label>الدور الجديد</label><select class="nrole"><option value="employee">موظف</option><option value="ops">تشغيل</option><option value="accounting">حسابات</option><option value="admin">مسؤول</option></select></div><button class="btn small gold nroleGo" style="margin-top:6px">حفظ</button>`;
          box.querySelector('.nroleGo').onclick = async () => { try { await api.userSet(u, { role: box.querySelector('.nrole').value }); toast('اتغير الدور'); again(); } catch (e) { toast(e.message || 'مشكلة'); } };
        } else if (act === 'dis') {
          const cur = users.find(x => x.username === u);
          await api.userSet(u, { disabled: !cur.disabled }); toast(cur.disabled ? 'اتفعّل' : 'اتوقف'); again();
        } else if (act === 'del') {
          box.innerHTML = `<div class="hint" style="margin-top:8px">متأكد إنك عايز تمسح <b dir="ltr">${esc(u)}</b>؟ التقارير اللي كتبها بتفضل.</div><button class="btn small danger delGo" style="margin-top:6px">أيوه امسح</button>`;
          box.querySelector('.delGo').onclick = async () => { try { await api.userDel(u); toast('اتمسح'); again(); } catch (e) { toast(e.message || 'مشكلة'); } };
        }
      } catch (e) { toast(e.message || 'مشكلة'); }
    });
  });
  $('#rsGo').onclick = async () => {
    try { await api.call('POST', '/api/reset', { confirm: ($('#rsWord').value || '').trim() }); await api.refresh(); toast('اتمسحت كل البيانات'); again(); }
    catch (e) { toast(e.message || 'مشكلة'); }
  };
  $('#adOut').onclick = async () => { try { await api.call('POST', '/api/logout'); } catch (e) { /* ignore */ } S.srv = null; S.role = ''; localStorage.removeItem('eq_role'); paintAppTitle(); render(); };
}

async function renderAdminPanel() {
  const sess = adminSession();
  if (!sess) { renderAdminLogin(); return; }
  if (api.mode === 'server') { await renderUsersPanel(sess); return; }
  const recs = await adminRecords();
  view.innerHTML = `
    ${brandingCard()}
    <div class="card">
      <h2><span class="n">٤</span> حسابات المسؤولين (${recs.filter(r => r.hash).length}/4)</h2>
      <p class="hint" style="margin:-4px 0 10px">دول بس اللي يقدروا يعدلوا إعدادات النظام ويصلحوا بيانات أي حد ويراقبوا تقارير كل الأقسام. الأسعار بيديرها الحسابات ومعاهم المسؤولين.</p>
      ${recs.map(r => `<div class="rep" style="cursor:default">
        <div class="seq">${r.hash ? '✓' : '+'}</div>
        <div class="body"><div class="t">${esc(r.username)}</div><div class="m">${r.hash ? esc(r.name || '—') : 'لسه مفتوح'}</div></div>
      </div>`).join('')}
    </div>
    ${api.mode === 'server' ? `<div class="card">
      <h2><span class="n">!</span> مسح البيانات التجريبية</h2>
      <p class="hint" style="margin:-4px 0 10px">قبل التشغيل الحقيقي: بيمسح كل التقارير والأسعار وعداد الترقيم، والحسابات بتفضل. مفيش رجوع، اعمل نسخة من «الخزنة» الأول لو محتاجها.</p>
      <div class="field" style="margin-bottom:8px"><label>اكتب كلمة: مسح</label><input id="rsWord" autocomplete="off"></div>
      <button class="btn danger" id="rsGo" style="width:100%">مسح كل البيانات</button>
    </div>` : ''}
    <div class="card">
      <h2><span class="n">إ</span> إعدادات النظام</h2>
      <p class="hint" style="margin:-4px 0 10px">أنواع المعدات وأسعار الساعة من تاب «الأسعار». البيانات تتصدّر وتترجع من تاب «التقارير».</p>
      <button class="btn ghost small" id="goPrices">فتح المعدات</button>
    </div>
    <div class="card">
      <p class="hint" style="margin:0 0 10px">داخل باسم ${esc(sess.name || sess.username)} (${esc(sess.username)})</p>
      <button class="btn ghost small" id="adOut">خروج من حساب المسؤول</button>
    </div>`;
  bindBranding();
  $('#goPrices').onclick = () => { S.tab = 'equip'; render(); };
  if ($('#rsGo')) $('#rsGo').onclick = async () => {
    try { await api.call('POST', '/api/reset', { confirm: ($('#rsWord').value || '').trim() }); await api.refresh(); toast('اتمسحت كل البيانات'); renderAdminPanel(); }
    catch (e) { toast(e.message || 'مشكلة'); }
  };
  $('#adOut').onclick = () => {
    setAdminSession(null);
    S.role = ''; localStorage.removeItem('eq_role');
    S.tab = 'new';
    render();
  };
}

/* ================= router ================= */
function render() {
  if (api.mode === 'server' && !S.srv) { renderServerLogin(false); renderChrome(); return; }
  if (!S.role || !S.me.name) { renderEntry(); renderChrome(); return; }
  renderChrome(); updateBadges();
  if (S.role === 'admin' && !adminSession()) { renderAdminLogin(); return; }
  if (S.tab === 'home') renderHome();
  else if (S.tab === 'new') renderForm();
  else if (S.tab === 'list') renderList();
  else if (S.tab === 'mine') { if (S.role === 'employee') renderMine(); else renderList(); }
  else if (S.tab === 'ndalerts') renderNdAlerts();
  else if (S.tab === 'empdup') { if (S.role === 'employee') renderEmpDups(); else renderHome(); }
  else if (S.tab === 'accret') { if (S.role === 'employee') renderAccReturned(); else renderHome(); }
  else if (S.tab === 'stock') { if (S.role === 'employee') renderStock(); else renderList(); }
  else if (S.tab === 'rejected') { if (S.role === 'employee') renderRejected(); else renderList(); }
  else if (S.tab === 'prices' || S.tab === 'equip') renderEquip();
  else if (S.tab === 'pricing') renderEquip(false);
  else if (S.tab === 'health') renderHealth(false);
  else if (S.tab === 'dayclose') { if (S.role === 'ops' || S.role === 'admin') renderDayClose(); else renderForm(); }
  else if (S.tab === 'opsmonth') { if (S.role === 'ops' || S.role === 'admin') renderOpsMonth(); else renderForm(); }
  else if (S.tab === 'weekly') { if (S.role === 'accounting' || S.role === 'admin') renderWeekly(); else renderForm(); }
  else if (S.tab === 'cts') { if (seesMoney()) renderContractors(); else renderHome(); }
  else if (S.tab === 'excel') { if (seesMoney()) renderExcel(); else renderHome(); }
  else if (S.tab === 'dups') { S.tab = 'list'; S.listTab = 'dups'; if (S.role === 'accounting' || S.role === 'ops' || S.role === 'admin') renderList(); else renderHome(); }
  else if (S.tab === 'closedst') { if (S.role === 'accounting' || S.role === 'admin') renderClosedStatements(); else renderForm(); }
  else if (S.tab === 'canc') { if (S.role === 'accounting' || S.role === 'ops' || S.role === 'admin') renderCanceled(); else renderHome(); }
  else if (S.tab === 'revw') { if (S.role === 'accounting' || S.role === 'ops' || S.role === 'admin') renderReview(); else renderHome(); }
  else if (S.tab === 'ndr') { if (S.role === 'accounting' || S.role === 'admin') renderNDReports(); else renderHome(); }
  else if (S.tab === 'close') { if (S.role === 'accounting' || S.role === 'admin') renderClose(); else renderForm(); }
  else if (S.tab === 'archived') { if (S.role === 'accounting' || S.role === 'admin') renderArchived(); else renderForm(); }
  else if (S.tab === 'vault') renderVault();
  else if (S.tab === 'dblink') { if (S.role === 'admin') renderDbLink(); else renderHome(); }
  else if (S.tab === 'admin') { if (adminSession()) renderAdminPanel(); else renderAdminLogin(); }
  view.querySelectorAll('input:not([autocomplete])').forEach(i => { i.setAttribute('autocomplete', 'off'); i.setAttribute('autocorrect', 'off'); i.setAttribute('autocapitalize', 'off'); i.setAttribute('spellcheck', 'false'); });
}

$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('.tab');
  if (!b || b.hidden) return;
  S.printing = false; S.tab = b.dataset.tab;
  S.stockRep = '';
  if (S.tab === 'list') { S.listTab = 'reports'; S.dupCt = ''; }
  if (S.tab === 'equip' || S.tab === 'pricing') S.eqView = null;
  if (S.tab === 'archived') { S.arch = null; S.archMonth = null; }
  if (S.tab === 'ndr') { S.ndrCt = null; S.ndrM = null; }
  render();
});
view.addEventListener('click', (e) => {
  const b = e.target.closest('[data-role]');
  if (!b) return;
  S.role = b.dataset.role;
  localStorage.setItem('eq_role', S.role);
  S.draft = newDraft();
  if (S.role === 'admin') S.tab = 'admin';
  render();
});

view.addEventListener('change', (e) => {
  const k = e.target.dataset && e.target.dataset.k;
  if (S.tab === 'new' && S.draft && k && /^c\.\d+\.name$/.test(k)) { const y = window.scrollY; render(); window.scrollTo(0, y); }
});
view.addEventListener('input', (e) => {
  if (S.tab === 'new' && S.draft) {
    onFormInput(e);
    const rows = S.draft.contractors.flatMap(c => c.rows);
    let w = 0, h = 0;
    rows.forEach(r => { const c = rowCalc(r); w += c.work; h += c.wait; });
    const sum = $('#sumTxt');
    if (sum) sum.textContent = `${fmt(w)} · ${fmt(h)}`;
  }
});

/* ================= boot ================= */
/* شاشة تحميل محايدة: مفيش شاشة أدوار ولا دخول مسؤولين قبل ما نعرف إحنا على السيرفر ولا لأ */
function renderBoot() {
  view.innerHTML = `${brandBlock()}<div class="card"><div class="empty">جارٍ التحميل…</div></div>`;
}

(async function boot() {
  await loadBranding();
  renderBoot();
  await api.init();
  paintConn();
  render();
})();

// تحديث تلقائي: يفحص نسخة الملفات، ولا يعيد التحميل أبداً وفيه كتابة أو تقرير مفتوح
(function autoUpdate() {
  let base = null, pending = false, banner = null;
  const getV = async () => { try { const r = await fetch('/api/version', { cache: 'no-store' }); const j = await r.json(); return j.v || null; } catch (e) { return null; } };
  const busy = () => {
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;
    const md = document.getElementById('modal'); if (md && !md.hidden) return true;
    try { if (S.role === 'employee' && S.draft && (S.tab === 'new' || S.draft.editingId) && JSON.stringify(S.draft) !== JSON.stringify(newDraft())) return true; } catch (e) { return true; }
    try { if (JSON.parse(localStorage.getItem('eq_offq') || '[]').length) return true; } catch (e) { /* ignore */ }
    return false;
  };
  const showBanner = () => {
    if (banner) return;
    banner = document.createElement('div');
    banner.style.cssText = 'position:fixed;left:10px;right:10px;bottom:10px;z-index:9999;background:#0d2b45;color:#fff;padding:10px 12px;border-radius:10px;display:flex;gap:10px;align-items:center;justify-content:space-between;font-size:11pt';
    banner.innerHTML = '<span>فيه تحديث جديد للتطبيق (هيتحدث لوحده بعد ما تخلّص)</span><button style="background:#fff;color:#0d2b45;border:0;border-radius:8px;padding:6px 12px;font-family:inherit;font-weight:700">حدّث دلوقتي</button>';
    banner.querySelector('button').onclick = () => location.reload();
    document.body.appendChild(banner);
  };
  const check = async () => {
    const v = await getV(); if (!v) return;
    if (base === null) { base = v; return; }
    if (v === base) return;
    pending = true;
    if (!busy()) location.reload(); else showBanner();
  };
  getV().then(v => { base = v; });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(check, 400); });
  setInterval(() => { if (document.visibilityState === 'visible') check(); }, 300000);
  setInterval(() => { if (pending && !busy()) location.reload(); }, 15000);
})();
