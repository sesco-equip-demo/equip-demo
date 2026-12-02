// الربط بسيرفر قاعدة بيانات خارجي: اختبار اتصال + ترحيل كل الجداول + تحقق صف بصف.
// يدعم PostgreSQL فعليًا (pg)، وأوراكل عند تثبيت درايفر oracledb على السيرفر.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const LINK_TABLES = ['reports', 'prices', 'users', 'closed_months', 'closed_weeks', 'reopened_weeks', 'closings', 'equipment', 'contractors', 'meta', 'audit'];

async function makeClient(cfg) {
  if (cfg.type === 'oracle') {
    let oracledb;
    try { oracledb = (await import('oracledb')).default; }
    catch { throw new Error('درايفر أوراكل (oracledb + Instant Client) غير مثبت على السيرفر بعد — بيتثبت لما فريق الـIT يجهز السيرفر'); }
    const conn = await oracledb.getConnection({ user: cfg.username, password: cfg.password, connectString: `${cfg.host}:${cfg.port}/${cfg.database}` });
    return {
      kind: 'oracle',
      query: async (sql, params = []) => { const r = await conn.execute(sql, params); return { rows: r.rows || [] }; },
      version: async () => { const r = await conn.execute('SELECT * FROM v$version WHERE ROWNUM = 1'); return (r.rows[0] || [])[0] || 'Oracle'; },
      close: async () => { await conn.close(); }
    };
  }
  const { Client } = await import('pg');
  const c = new Client({ host: cfg.host, port: +cfg.port || 5432, database: cfg.database, user: cfg.username, password: cfg.password, connectionTimeoutMillis: 8000, statement_timeout: 60000 });
  await c.connect();
  return {
    kind: 'postgres',
    query: (sql, params = []) => c.query(sql, params),
    version: async () => (await c.query('SELECT version()')).rows[0].version,
    close: async () => { await c.end(); }
  };
}

export async function testLink(cfg) {
  const cl = await makeClient(cfg);
  try { return { ok: true, version: await cl.version() }; }
  finally { await cl.close(); }
}

const pgType = (t) => {
  t = String(t || '').toUpperCase();
  if (t.includes('INT')) return 'BIGINT';
  if (t.includes('REAL') || t.includes('FLOA') || t.includes('DOUB')) return 'DOUBLE PRECISION';
  return 'TEXT';
};

const normVal = (v) => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return v;
};
const hashRows = (rows, cols) => {
  const h = crypto.createHash('sha256');
  for (const r of rows) h.update(JSON.stringify(cols.map(c => normVal(r[c]))) + '\n');
  return h.digest('hex').slice(0, 16);
};

export async function migrateAndVerify(sqlitePath, cfg) {
  const t0 = Date.now();
  const sdb = new DatabaseSync(sqlitePath, { readOnly: true });
  const cl = await makeClient(cfg);
  const report = { at: new Date().toISOString(), type: cfg.type, host: cfg.host, database: cfg.database, tables: [], ok: true, ms: 0 };
  try {
    for (const t of LINK_TABLES) {
      let cols;
      try { cols = sdb.prepare(`PRAGMA table_info(${t})`).all(); } catch { continue; }
      if (!cols.length) { report.tables.push({ table: t, skipped: true }); continue; }
      const names = cols.map(c => c.name);
      const rows = sdb.prepare(`SELECT ${names.map(n => `"${n}"`).join(',')} FROM "${t}"`).all();
      if (cfg.type === 'postgres') {
        const defs = cols.map(c => `"${c.name}" ${pgType(c.type)}${c.pk ? ' PRIMARY KEY' : ''}`).join(', ');
        await cl.query(`DROP TABLE IF EXISTS "${t}"`);
        await cl.query(`CREATE TABLE "${t}" (${defs})`);
        for (const r of rows) {
          await cl.query(`INSERT INTO "${t}" (${names.map(n => `"${n}"`).join(',')}) VALUES (${names.map((_, i) => '$' + (i + 1)).join(',')})`, names.map(n => r[n]));
        }
      } else {
        const defs = cols.map(c => `"${c.name}" ${pgType(c.type) === 'TEXT' ? 'CLOB' : 'NUMBER'}${c.pk ? ' PRIMARY KEY' : ''}`).join(', ');
        try { await cl.query(`DROP TABLE "${t}"`); } catch {}
        await cl.query(`CREATE TABLE "${t}" (${defs})`);
        for (const r of rows) {
          await cl.query(`INSERT INTO "${t}" (${names.map(n => `"${n}"`).join(',')}) VALUES (${names.map((_, i) => ':' + (i + 1)).join(',')})`, names.map(n => r[n]));
        }
      }
      const back = await cl.query(`SELECT * FROM "${t}"`);
      const sortRows = (a) => a.map(r => names.map(n => r[n])).sort((x, y) => String(x[0]).localeCompare(String(y[0])));
      const hSrc = hashRows(sortRows(rows), names.map((_, i) => i));
      const hDst = hashRows(sortRows(back.rows), names.map((_, i) => i));
      const ok = back.rows.length === rows.length && hSrc === hDst;
      report.tables.push({ table: t, source: rows.length, target: back.rows.length, hash: hSrc === hDst, ok });
      if (!ok) report.ok = false;
    }
  } finally {
    sdb.close(); await cl.close();
    report.ms = Date.now() - t0;
  }
  return report;
}

// إعدادات الربط: ملف JSON على القرص بصلاحيات مقيدة (كلمة السر مش بتتبعت في الشات ولا بتتعرض في الواجهة)
export function loadLinkCfg(dataDir) {
  try { return JSON.parse(fs.readFileSync(dataDir + '/dblink.json', 'utf8')); } catch { return null; }
}
export function saveLinkCfg(dataDir, cfg) {
  fs.writeFileSync(dataDir + '/dblink.json', JSON.stringify(cfg, null, 1), { mode: 0o600 });
}
export function loadLinkReport(dataDir) {
  try { return JSON.parse(fs.readFileSync(dataDir + '/dblink-report.json', 'utf8')); } catch { return null; }
}
export function saveLinkReport(dataDir, rep) {
  fs.writeFileSync(dataDir + '/dblink-report.json', JSON.stringify(rep, null, 1), { mode: 0o600 });
}
