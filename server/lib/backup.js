// Sao lưu: ảnh chụp CSDL (VACUUM INTO) được mã hoá + sao chép thư mục tài liệu (đã mã hoá sẵn)
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const db = require('../db');
const { encrypt, decrypt } = require('./security');

function stamp() {
  const d = new Date(); const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function copyDir(src, dst) {
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(dst, { recursive: true });
  let n = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), t = path.join(dst, e.name);
    if (e.isDirectory()) n += copyDir(s, t);
    else { fs.copyFileSync(s, t); n++; }
  }
  return n;
}

// Các thư mục tài liệu cần sao lưu: chứng từ đính kèm (đã mã hoá)
const EXTRA_DIRS = () => [
  [config.UPLOAD_DIR, 'uploads'],
];

function runBackup(label = 'auto') {
  const dir = path.join(config.BACKUP_DIR, `${stamp()}-${label}`);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, 'db.sqlite.tmp');
  db.get().exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  fs.writeFileSync(path.join(dir, 'db.sqlite.enc'), encrypt(fs.readFileSync(tmp)));
  fs.unlinkSync(tmp);
  let files = 0;
  for (const [src, name] of EXTRA_DIRS()) files += copyDir(src, path.join(dir, name));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ created: new Date().toISOString(), label, files, version: 1 }, null, 2));
  cleanup();
  syncMirror();
  return { dir, files };
}

// Bản sao thứ 2 (ví dụ thư mục OneDrive): chép các bản sao lưu gần nhất sang, giữ BACKUP_MIRROR_KEEP_DAYS ngày.
// Chỉ chép bản đã mã hoá – KHÔNG chép khoá mã hoá. Lỗi ở đây không làm hỏng bản sao lưu chính.
function syncMirror() {
  const mirror = config.BACKUP_MIRROR_DIR;
  if (!mirror || !fs.existsSync(config.BACKUP_DIR)) return 0;
  try {
    fs.mkdirSync(mirror, { recursive: true });
    const limit = Date.now() - config.BACKUP_MIRROR_KEEP_DAYS * 86400e3;
    let n = 0;
    for (const e of fs.readdirSync(config.BACKUP_DIR, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const src = path.join(config.BACKUP_DIR, e.name), dst = path.join(mirror, e.name);
      if (!fs.existsSync(path.join(src, 'manifest.json')) || fs.statSync(src).mtimeMs < limit) continue;
      if (fs.existsSync(path.join(dst, 'manifest.json'))) continue;
      // chép vào thư mục tạm rồi đổi tên -> OneDrive không đồng bộ bản chép dở
      const part = dst + '.dang-chep';
      fs.rmSync(part, { recursive: true, force: true });
      copyDir(src, part);
      fs.renameSync(part, dst);
      n++;
    }
    for (const e of fs.readdirSync(mirror, { withFileTypes: true })) {
      const p = path.join(mirror, e.name);
      const m = e.isDirectory() && e.name.match(/^(\d{4})(\d{2})(\d{2})-\d{6}-/);
      if (m && new Date(+m[1], +m[2] - 1, +m[3]).getTime() < limit) fs.rmSync(p, { recursive: true, force: true });
    }
    if (n) console.log('[SAO LƯU] Đã chép', n, 'bản sao lưu sang', mirror);
    return n;
  } catch (e) { console.error('[SAO LƯU] Không chép được sang', mirror, '-', e.message); return 0; }
}

function cleanup() {
  if (!fs.existsSync(config.BACKUP_DIR)) return;
  const limit = Date.now() - config.BACKUP_KEEP_DAYS * 86400e3;
  for (const e of fs.readdirSync(config.BACKUP_DIR, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const p = path.join(config.BACKUP_DIR, e.name);
    if (fs.statSync(p).mtimeMs < limit && /-auto$/.test(e.name)) fs.rmSync(p, { recursive: true, force: true });
  }
}

function listBackups() {
  if (!fs.existsSync(config.BACKUP_DIR)) return [];
  return fs.readdirSync(config.BACKUP_DIR, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => {
    const p = path.join(config.BACKUP_DIR, e.name);
    let m = {}; try { m = JSON.parse(fs.readFileSync(path.join(p, 'manifest.json'), 'utf8')); } catch {}
    const st = fs.existsSync(path.join(p, 'db.sqlite.enc')) ? fs.statSync(path.join(p, 'db.sqlite.enc')).size : 0;
    return { name: e.name, created: m.created, files: m.files, dbSize: st };
  }).sort((a, b) => b.name.localeCompare(a.name));
}

// Khôi phục (chạy khi máy chủ đã DỪNG): giải mã CSDL và chép lại tài liệu
// name: tên bản sao lưu trong BACKUP_DIR, hoặc đường dẫn đầy đủ tới thư mục bản sao lưu (ví dụ trong OneDrive)
function restore(name) {
  const dir = path.isAbsolute(name) ? name : path.join(config.BACKUP_DIR, name);
  if (!fs.existsSync(path.join(dir, 'db.sqlite.enc'))) throw new Error('Không tìm thấy bản sao lưu ' + name);
  const buf = decrypt(fs.readFileSync(path.join(dir, 'db.sqlite.enc')));
  if (fs.existsSync(config.DB_FILE)) fs.renameSync(config.DB_FILE, config.DB_FILE + '.before-restore-' + stamp());
  for (const ext of ['-wal', '-shm']) if (fs.existsSync(config.DB_FILE + ext)) fs.unlinkSync(config.DB_FILE + ext);
  fs.writeFileSync(config.DB_FILE, buf);
  for (const [dst, name] of EXTRA_DIRS()) copyDir(path.join(dir, name), dst);
  return true;
}

let timer = null;
// Mỗi ngày 1 bản: chạy lúc BACKUP_HOUR; nếu giờ đó máy tắt thì chạy bù ngay khi phần mềm đang mở sau giờ đó
function hasAutoToday(now) {
  const p = n => String(n).padStart(2, '0');
  const prefix = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-`;
  try { return fs.readdirSync(config.BACKUP_DIR).some(n => n.startsWith(prefix) && n.endsWith('-auto')); } catch { return false; }
}
function scheduleDaily() {
  let lastTry = 0;
  const tick = () => {
    const now = new Date();
    if (now.getHours() < config.BACKUP_HOUR || hasAutoToday(now)) return;
    if (Date.now() - lastTry < 60 * 60e3) return; // lỗi (ví dụ ổ sao lưu chưa cắm) thì 1 giờ sau thử lại
    lastTry = Date.now();
    try { const r = runBackup('auto'); console.log('[SAO LƯU] Đã sao lưu tự động:', r.dir); }
    catch (e) { console.error('[SAO LƯU] Lỗi:', e.message); }
  };
  setTimeout(() => { tick(); syncMirror(); }, 60e3).unref();
  timer = setInterval(tick, 5 * 60 * 1000);
  timer.unref();
}

module.exports = { runBackup, listBackups, restore, scheduleDaily, syncMirror };
