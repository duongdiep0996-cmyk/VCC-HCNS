const express = require('express');
const db = require('../db');
const { verifyPassword, hashPassword, passwordPolicy } = require('../lib/security');
const { createSession, destroySession, audit, requireLogin } = require('../lib/auth');
const { h } = require('./util');

const r = express.Router();
const attempts = new Map(); // giới hạn số lần đăng nhập theo IP

r.post('/login', h((req, res) => {
  const ip = req.ip;
  const a = attempts.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - a.t > 15 * 60e3) { a.n = 0; a.t = Date.now(); }
  if (a.n >= 20) return res.status(429).json({ error: 'Quá nhiều lần đăng nhập. Thử lại sau 15 phút.' });
  const { username, password } = req.body || {};
  const u = db.one('SELECT * FROM users WHERE username=?', [String(username || '').trim()]);
  const fail = msg => { a.n++; attempts.set(ip, a); audit(req, 'LOGIN_FAIL', 'user', u?.id, String(username || '')); return res.status(401).json({ error: msg }); };
  if (!u || !u.active) return fail('Sai tên đăng nhập hoặc mật khẩu.');
  if (u.locked_until && u.locked_until > new Date().toISOString()) return res.status(423).json({ error: 'Tài khoản tạm khoá do nhập sai mật khẩu nhiều lần. Thử lại sau 15 phút hoặc liên hệ quản trị.' });
  if (!verifyPassword(password, u.password_hash)) {
    const n = u.failed_attempts + 1;
    db.run('UPDATE users SET failed_attempts=?, locked_until=? WHERE id=?', [n, n >= 5 ? new Date(Date.now() + 15 * 60e3).toISOString() : null, u.id]);
    return fail(n >= 5 ? 'Sai mật khẩu 5 lần – tài khoản bị khoá 15 phút.' : 'Sai tên đăng nhập hoặc mật khẩu.');
  }
  db.run("UPDATE users SET failed_attempts=0, locked_until=NULL, last_login_at=datetime('now','localtime') WHERE id=?", [u.id]);
  attempts.delete(ip);
  createSession(res, u, req);
  req.user = u;
  audit(req, 'LOGIN', 'user', u.id);
  res.json({ ok: true, mustChangePassword: !!u.must_change_password });
}));

r.post('/logout', (req, res) => { if (req.user) audit(req, 'LOGOUT', 'user', req.user.id); destroySession(req, res); res.json({ ok: true }); });

r.get('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Chưa đăng nhập.' });
  const u = req.user;
  res.json({ id: u.id, username: u.username, full_name: u.full_name, role: u.role_code, roleName: db.one('SELECT name FROM roles WHERE code=?', [u.role_code])?.name, mustChangePassword: !!u.must_change_password, permissions: [...u.perms] });
});

r.post('/change-password', requireLogin, h((req, res) => {
  const { oldPassword, newPassword } = req.body || {};
  const u = db.one('SELECT * FROM users WHERE id=?', [req.user.id]);
  if (!verifyPassword(oldPassword, u.password_hash)) return res.status(400).json({ error: 'Mật khẩu hiện tại không đúng.' });
  const err = passwordPolicy(newPassword);
  if (err) return res.status(400).json({ error: err });
  if (oldPassword === newPassword) return res.status(400).json({ error: 'Mật khẩu mới phải khác mật khẩu cũ.' });
  db.run('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?', [hashPassword(newPassword), u.id]);
  audit(req, 'CHANGE_PASSWORD', 'user', u.id);
  res.json({ ok: true });
}));

module.exports = r;
