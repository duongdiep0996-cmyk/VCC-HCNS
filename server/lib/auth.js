// Xác thực phiên đăng nhập, phân quyền, nhật ký thao tác
const db = require('../db');
const config = require('../config');
const { newToken, sha256 } = require('./security');

const COOKIE = 'vhr_sid';

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function loadPermissions(user) {
  const set = new Set(db.all('SELECT permission FROM role_permissions WHERE role_code=?', [user.role_code]).map(r => r.permission));
  for (const o of db.all('SELECT permission, allow FROM user_permissions WHERE user_id=?', [user.id])) {
    if (o.allow) set.add(o.permission); else set.delete(o.permission);
  }
  return set;
}

function createSession(res, user, req) {
  const token = newToken();
  const exp = new Date(Date.now() + config.SESSION_HOURS * 3600e3);
  db.run('INSERT INTO sessions(token_hash,user_id,expires_at,ip,user_agent) VALUES(?,?,?,?,?)',
    [sha256(token), user.id, exp.toISOString(), req.ip, String(req.headers['user-agent'] || '').slice(0, 200)]);
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${config.SESSION_HOURS * 3600}${config.COOKIE_SECURE ? '; Secure' : ''}`);
}
function destroySession(req, res) {
  const t = parseCookies(req.headers.cookie)[COOKIE];
  if (t) db.run('DELETE FROM sessions WHERE token_hash=?', [sha256(t)]);
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
}

// Gắn req.user nếu có phiên hợp lệ
function sessionMiddleware(req, res, next) {
  const t = parseCookies(req.headers.cookie)[COOKIE];
  if (t) {
    const s = db.one('SELECT * FROM sessions WHERE token_hash=?', [sha256(t)]);
    if (s && s.expires_at > new Date().toISOString()) {
      const u = db.one('SELECT id, username, full_name, role_code, active, must_change_password FROM users WHERE id=?', [s.user_id]);
      if (u && u.active) {
        u.perms = loadPermissions(u);
        req.user = u;
      }
    } else if (s) db.run('DELETE FROM sessions WHERE token_hash=?', [s.token_hash]);
  }
  next();
}

function requireLogin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Chưa đăng nhập hoặc phiên đã hết hạn.' });
  // Chống CSRF: API chỉ nhận yêu cầu có header X-Requested-With từ giao diện
  if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'vhr') return res.status(403).json({ error: 'Yêu cầu không hợp lệ.' });
  if (req.user.must_change_password && !req.originalUrl.startsWith('/api/auth/')) {
    return res.status(403).json({ error: 'Bạn cần đổi mật khẩu trước khi sử dụng.', mustChangePassword: true });
  }
  next();
}

function can(user, perm) { return !!(user && user.perms && user.perms.has(perm)); }

function requirePerm(...perms) {
  return (req, res, next) => {
    if (perms.some(p => can(req.user, p))) return next();
    audit(req, 'DENIED', null, null, `Thiếu quyền: ${perms.join(' | ')} - ${req.method} ${req.originalUrl}`);
    res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này.' });
  };
}

function audit(req, action, entity, entityId, detail) {
  try {
    db.run('INSERT INTO audit_logs(user_id,username,action,entity,entity_id,detail,ip) VALUES(?,?,?,?,?,?,?)', [
      req?.user?.id ?? null, req?.user?.username ?? null, action, entity, entityId == null ? null : String(entityId),
      typeof detail === 'string' ? detail : detail ? JSON.stringify(detail) : null, req?.ip ?? null,
    ]);
  } catch (e) { console.error('audit error', e.message); }
}

module.exports = { sessionMiddleware, requireLogin, requirePerm, can, audit, createSession, destroySession, loadPermissions, COOKIE };
