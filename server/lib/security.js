// Băm mật khẩu (scrypt), sinh token phiên, mã hoá tài liệu AES-256-GCM
const crypto = require('node:crypto');
const config = require('../config');

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
function verifyPassword(pw, stored) {
  try {
    const [algo, s, h] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const hash = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), 64, { N: 16384, r: 8, p: 1 });
    return crypto.timingSafeEqual(hash, Buffer.from(h, 'base64'));
  } catch { return false; }
}
function passwordPolicy(pw) {
  if (!pw || pw.length < 8) return 'Mật khẩu tối thiểu 8 ký tự.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Mật khẩu phải có cả chữ và số.';
  return null;
}
function newToken() { return crypto.randomBytes(32).toString('base64url'); }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

// File mã hoá: [4 byte "VHR1"][12 byte IV][16 byte TAG][dữ liệu mã hoá]
const MAGIC = Buffer.from('VHR1');
function encrypt(buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', config.MASTER_KEY, iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), enc]);
}
function decrypt(buf) {
  if (!buf.subarray(0, 4).equals(MAGIC)) throw new Error('File không đúng định dạng mã hoá');
  const iv = buf.subarray(4, 16), tag = buf.subarray(16, 32);
  const d = crypto.createDecipheriv('aes-256-gcm', config.MASTER_KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(buf.subarray(32)), d.final()]);
}

module.exports = { hashPassword, verifyPassword, passwordPolicy, newToken, sha256, encrypt, decrypt };
