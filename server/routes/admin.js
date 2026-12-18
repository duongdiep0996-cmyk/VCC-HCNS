// Quản trị: tài khoản, phân quyền, nhật ký, sao lưu
const express = require('express');
const db = require('../db');
const { hashPassword, passwordPolicy } = require('../lib/security');
const { requirePerm, audit } = require('../lib/auth');
const B = require('../lib/backup');
const { PERMISSIONS } = require('../seed');
const { h, page, pageMeta, wantsPage, paginate } = require('./util');

const r = express.Router();

// ---------- TÀI KHOẢN ----------
r.get('/admin/users', requirePerm('user.manage'), (req, res) => {
  const users = db.all('SELECT u.id, u.username, u.full_name, u.role_code, r.name role_name, u.active, u.must_change_password, u.failed_attempts, u.locked_until, u.last_login_at, u.created_at FROM users u LEFT JOIN roles r ON r.code=u.role_code ORDER BY u.id');
  for (const u of users) {
    u.overrides = db.all('SELECT permission, allow FROM user_permissions WHERE user_id=?', [u.id]);
  }
  const q = String(req.query.q || '').trim().toLowerCase();
  const list = q ? users.filter(u => `${u.username} ${u.full_name}`.toLowerCase().includes(q)) : users;
  res.json(wantsPage(req) ? paginate(req, list) : list);
});
r.post('/admin/users', requirePerm('user.manage'), h((req, res) => {
  const { username, full_name, role_code, password } = req.body || {};
  if (!username || !full_name || !role_code) return res.status(400).json({ error: 'Thiếu tên đăng nhập, họ tên hoặc vai trò.' });
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) return res.status(400).json({ error: 'Tên đăng nhập 3–40 ký tự, chỉ gồm chữ không dấu, số, dấu chấm, gạch.' });
  const err = passwordPolicy(password); if (err) return res.status(400).json({ error: err });
  if (db.one('SELECT 1 FROM users WHERE username=?', [username])) return res.status(409).json({ error: 'Tên đăng nhập đã tồn tại.' });
  if (!db.one('SELECT 1 FROM roles WHERE code=?', [role_code])) return res.status(400).json({ error: 'Vai trò không tồn tại.' });
  const id = db.insert('users', { username, full_name, role_code, password_hash: hashPassword(password), must_change_password: 1 });
  audit(req, 'USER_CREATE', 'user', id, `${username} (${role_code})`);
  res.json({ id });
}));
r.patch('/admin/users/:id', requirePerm('user.manage'), h((req, res) => {
  const id = +req.params.id;
  const { full_name, role_code, active, password, overrides, unlock } = req.body || {};
  if (id === req.user.id && (active === 0 || active === false || (role_code && role_code !== 'admin' && req.user.role_code === 'admin'))) return res.status(400).json({ error: 'Không thể tự khoá hoặc tự hạ quyền tài khoản của mình.' });
  db.tx(() => {
    db.update('users', id, { full_name, role_code, active: active === undefined ? undefined : active ? 1 : 0 });
    if (password) { const err = passwordPolicy(password); if (err) throw Object.assign(new Error(err), { status: 400 }); db.run('UPDATE users SET password_hash=?, must_change_password=1 WHERE id=?', [hashPassword(password), id]); db.run('DELETE FROM sessions WHERE user_id=?', [id]); }
    if (unlock) db.run('UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=?', [id]);
    if (active === 0 || active === false) db.run('DELETE FROM sessions WHERE user_id=?', [id]);
    if (Array.isArray(overrides)) { db.run('DELETE FROM user_permissions WHERE user_id=?', [id]); for (const o of overrides) if (PERMISSIONS[o.permission]) db.run('INSERT INTO user_permissions VALUES(?,?,?)', [id, o.permission, o.allow ? 1 : 0]); }
  });
  audit(req, 'USER_UPDATE', 'user', id, JSON.stringify({ role_code, active, overrides, password: password ? '***' : undefined, unlock }));
  res.json({ ok: true });
}));

// ---------- VAI TRÒ ----------
r.get('/admin/roles', requirePerm('user.manage'), (req, res) => {
  res.json({ permissions: PERMISSIONS, roles: db.all('SELECT * FROM roles').map(x => ({ ...x, permissions: db.all('SELECT permission FROM role_permissions WHERE role_code=?', [x.code]).map(p => p.permission) })) });
});
r.put('/admin/roles/:code', requirePerm('user.manage'), h((req, res) => {
  const code = req.params.code;
  if (code === 'admin') return res.status(400).json({ error: 'Vai trò Quản trị luôn có toàn quyền.' });
  const perms = (req.body?.permissions || []).filter(p => PERMISSIONS[p]);
  db.tx(() => { db.run('DELETE FROM role_permissions WHERE role_code=?', [code]); for (const p of perms) db.run('INSERT INTO role_permissions VALUES(?,?)', [code, p]); });
  audit(req, 'ROLE_UPDATE', 'role', code, perms.join(','));
  res.json({ ok: true });
}));

// ---------- NHẬT KÝ ----------
r.get('/admin/audit', requirePerm('audit.view'), h((req, res) => {
  const pg = page(req, 100, 500), { size, offset } = pg;
  const w = ['1=1'], p = [];
  if (req.query.user) { w.push('username LIKE ?'); p.push(`%${req.query.user}%`); }
  if (req.query.action) { w.push('action = ?'); p.push(req.query.action); }
  if (req.query.from) { w.push('date(at) >= ?'); p.push(req.query.from); }
  if (req.query.to) { w.push('date(at) <= ?'); p.push(req.query.to); }
  if (req.query.q) { w.push('(detail LIKE ? OR entity_id = ?)'); p.push(`%${req.query.q}%`, req.query.q); }
  const total = db.one(`SELECT COUNT(*) n FROM audit_logs WHERE ${w.join(' AND ')}`, p).n;
  res.json({ ...pageMeta(total, pg), rows: db.all(`SELECT * FROM audit_logs WHERE ${w.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`, [...p, size, offset]), actions: db.all('SELECT DISTINCT action FROM audit_logs ORDER BY action').map(x => x.action) });
}));

// ---------- SAO LƯU ----------
r.get('/admin/backups', requirePerm('backup.run'), (req, res) => { const list = B.listBackups(); res.json(wantsPage(req) ? paginate(req, list) : list); });
r.post('/admin/backups', requirePerm('backup.run'), h((req, res) => {
  const out = B.runBackup('manual');
  audit(req, 'BACKUP', 'backup', null, out.dir);
  res.json({ ok: true, ...out });
}));

module.exports = r;
