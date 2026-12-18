// Kết nối CSDL SQLite (module node:sqlite tích hợp sẵn trong Node.js)
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

let db;

function open(file = config.DB_FILE) {
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  // Phân hệ chi phí hành chính
  db.exec(fs.readFileSync(path.join(__dirname, 'schema-expense.sql'), 'utf8'));
  migrateColumns();
  return db;
}

// Bổ sung cột mới cho CSDL đã có (không xoá / không đổi dữ liệu cũ)
const NEW_COLUMNS = {};
function migrateColumns() {
  for (const [table, cols] of Object.entries(NEW_COLUMNS)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
    for (const [c, type] of Object.entries(cols)) if (!have.has(c)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${c} ${type}`);
  }
}

function get() { if (!db) open(); return db; }

// Tiện ích truy vấn
const stmtCache = new Map();
function prep(sql) {
  let s = stmtCache.get(sql);
  if (!s) { s = get().prepare(sql); stmtCache.set(sql, s); }
  return s;
}
function clean(params) {
  // node:sqlite không nhận undefined -> chuyển thành null
  if (Array.isArray(params)) return params.map(v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
  if (params && typeof params === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(params)) o[k] = v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v;
    return o;
  }
  return params;
}
function all(sql, params = []) { const p = clean(params); return Array.isArray(p) ? prep(sql).all(...p) : prep(sql).all(p); }
function one(sql, params = []) { const p = clean(params); return Array.isArray(p) ? prep(sql).get(...p) : prep(sql).get(p); }
function run(sql, params = []) { const p = clean(params); return Array.isArray(p) ? prep(sql).run(...p) : prep(sql).run(p); }

// Giao dịch: BEGIN IMMEDIATE để khoá ghi, tránh 2 người cùng cấp một số phiếu
let depth = 0;
function tx(fn) {
  if (depth > 0) return fn();
  get().exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const r = fn();
    depth--;
    get().exec('COMMIT');
    return r;
  } catch (e) {
    depth--;
    try { get().exec('ROLLBACK'); } catch {}
    throw e;
  }
}

function insert(table, obj) {
  const keys = Object.keys(obj).filter(k => obj[k] !== undefined);
  const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
  return Number(run(sql, keys.map(k => obj[k])).lastInsertRowid);
}
function update(table, id, obj) {
  const keys = Object.keys(obj).filter(k => obj[k] !== undefined);
  if (!keys.length) return;
  run(`UPDATE ${table} SET ${keys.map(k => `${k}=?`).join(',')} WHERE id=?`, [...keys.map(k => obj[k]), id]);
}

function getSetting(key, def = null) {
  const r = one('SELECT value FROM settings WHERE key=?', [key]);
  if (!r) return def;
  try { return JSON.parse(r.value); } catch { return r.value; }
}
function setSetting(key, value) {
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [key, JSON.stringify(value)]);
}

module.exports = { open, get, all, one, run, tx, insert, update, getSetting, setSetting };
