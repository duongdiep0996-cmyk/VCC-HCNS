// Danh mục công ty (dùng chung mọi phân hệ) và dữ liệu nền cho giao diện (meta)
const express = require('express');
const db = require('../db');
const D = require('../lib/dates');
const { requirePerm, audit } = require('../lib/auth');
const { PERMISSIONS } = require('../seed');
const { h, wantsPage, paginate } = require('./util');

const r = express.Router();

r.get('/meta', h((req, res) => {
  res.json({
    companies: db.all('SELECT id, code, name, active FROM companies ORDER BY code'),
    permissions: PERMISSIONS,
    today: D.today(),
  });
}));

// ---------- CÔNG TY ----------
const FIELDS = ['code', 'name', 'short_name', 'tax_code', 'address', 'representative', 'rep_title', 'active'];
r.get('/catalog/companies', requirePerm('catalog.view', 'catalog.manage'), h((req, res) => {
  const rows = db.all('SELECT * FROM companies ORDER BY code');
  const q = String(req.query.q || '').trim().toLowerCase();
  const list = q ? rows.filter(x => [x.code, x.name, x.short_name, x.tax_code].some(v => String(v || '').toLowerCase().includes(q))) : rows;
  res.json(wantsPage(req) ? paginate(req, list) : list);
}));
r.post('/catalog/companies', requirePerm('catalog.manage'), h((req, res) => {
  const b = req.body || {};
  if (!b.code) return res.status(400).json({ error: 'Thiếu mã công ty' });
  if (!b.name) return res.status(400).json({ error: 'Thiếu tên công ty' });
  const code = String(b.code).trim().toUpperCase();
  if (db.one('SELECT 1 FROM companies WHERE code=?', [code])) return res.status(409).json({ error: `Mã công ty ${code} đã tồn tại.` });
  const obj = {}; for (const f of FIELDS) if (b[f] !== undefined && b[f] !== '') obj[f] = b[f];
  obj.code = code;
  const id = db.insert('companies', obj);
  audit(req, 'CATALOG_CREATE', 'companies', id, code);
  res.json({ id });
}));
r.patch('/catalog/companies/:id', requirePerm('catalog.manage'), h((req, res) => {
  const b = req.body || {};
  const obj = {}; for (const f of FIELDS) if (b[f] !== undefined && f !== 'code') obj[f] = b[f] === '' ? null : b[f];
  if (obj.name === null) return res.status(400).json({ error: 'Thiếu tên công ty' });
  db.update('companies', +req.params.id, obj);
  audit(req, 'CATALOG_UPDATE', 'companies', req.params.id, JSON.stringify(obj));
  res.json({ ok: true });
}));

module.exports = r;
