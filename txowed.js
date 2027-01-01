// txowed.js: เงินค้างรับ / ค้างจ่าย (กด "คืนแล้ว" = ลงรายการรายรับ/รายจ่ายให้)
const path = require('path');
const express = require('express');
const { createClient } = require('@supabase/supabase-js');

const T = 'owed';
const UNK = 'ไม่ทราบ';
const BKK = 7 * 3600000;
const MAX_OPEN = 200;
const CAT_IN = 'เงินคืนที่ให้ยืม';
const CAT_OUT = 'คืนเงินที่ยืมมา';
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const nowLocal = () => new Date(Date.now() + BKK).toISOString().slice(0, 19);
const isDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x) && !isNaN(Date.parse(x + 'T00:00:00Z'));
const out = (r) => ({
  id: r.id, direction: r.direction, person: r.person, amount: Number(r.amount), note: r.note || '',
  date: r.owed_date, returnedAt: r.returned_at || null,
});

module.exports = function mountOwed(app, requireLogin) {
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
  const json = express.json({ limit: '5kb' });
  const apiAuth = (req, res, next) => {
    const fakeRes = Object.create(res, {
      redirect: { value: () => res.status(401).json({ error: 'unauthorized' }) },
    });
    requireLogin(req, fakeRes, next);
  };
  const csrf = (req, res, next) => {
    if (req.get('x-requested-with') !== 'fetch') return res.status(403).json({ error: 'forbidden' });
    next();
  };
  const idOf = (req) => {
    const id = Number((req.body || {}).id);
    return Number.isInteger(id) && id > 0 ? id : 0;
  };

  app.get('/owed.js', requireLogin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type('application/javascript');
    res.sendFile(path.join(__dirname, 'public', 'owed.js'));
  });

  app.get('/api/owed', apiAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const o = await sb.from(T).select('*').eq('returned', false).order('id', { ascending: true });
      if (o.error) throw o.error;
      const d = await sb.from(T).select('*').eq('returned', true).order('id', { ascending: false }).limit(20);
      if (d.error) throw d.error;
      res.json({ open: o.data.map(out), done: d.data.map(out) });
    } catch (e) {
      console.error('owed list error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/owed/save', apiAuth, csrf, json, async (req, res) => {
    try {
      const b = req.body || {};
      const direction = b.direction === 'receivable' ? 'receivable' : b.direction === 'payable' ? 'payable' : '';
      const person = str(b.person, 100);
      const amount = Math.round(Number(b.amount) * 100) / 100;
      const date = b.date ? String(b.date) : nowLocal().slice(0, 10);
      if (!direction || !person || !Number.isFinite(amount) || amount <= 0 || amount > 1e9 || !isDate(date)) {
        return res.status(400).json({ error: 'invalid' });
      }
      const f = { direction, person, amount, note: str(b.note, 200), owed_date: date };
      if (b.id != null) {
        const id = idOf(req);
        if (!id) return res.status(400).json({ error: 'invalid' });
        const { error } = await sb.from(T).update(f).eq('id', id).eq('returned', false);
        if (error) throw error;
        return res.json({ ok: true });
      }
      const c = await sb.from(T).select('id', { count: 'exact', head: true }).eq('returned', false);
      if (c.error) throw c.error;
      if ((c.count || 0) >= MAX_OPEN) return res.status(400).json({ error: 'too_many' });
      const { error } = await sb.from(T).insert(f);
      if (error) throw error;
      res.json({ ok: true });
    } catch (e) {
      console.error('owed save error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  // คืนแล้ว: จองสถานะก่อน (กันกดซ้ำ) แล้วลงรายการ ถ้าลงไม่สำเร็จคืนสถานะเดิม
  app.post('/api/owed/return', apiAuth, csrf, json, async (req, res) => {
    try {
      const id = idOf(req);
      if (!id) return res.status(400).json({ error: 'invalid' });
      const now = nowLocal();
      const cl = await sb.from(T).update({ returned: true, returned_at: now }).eq('id', id).eq('returned', false).select('*');
      if (cl.error) throw cl.error;
      if (!cl.data.length) return res.status(409).json({ error: 'already' });
      const it = cl.data[0];
      const rec = it.direction === 'receivable';
      const ins = await sb.from('transactions').insert({
        type: rec ? 'income' : 'expense',
        amount: Number(it.amount),
        category: rec ? CAT_IN : CAT_OUT,
        counterparty: ('[ค้าง] ' + it.person).slice(0, 200),
        bank: UNK,
        account_no: UNK,
        transaction_datetime: now,
      }).select('id');
      if (ins.error) {
        await sb.from(T).update({ returned: false, returned_at: null }).eq('id', id);
        throw ins.error;
      }
      res.json({ ok: true });
    } catch (e) {
      console.error('owed return error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/owed/delete', apiAuth, csrf, json, async (req, res) => {
    try {
      const id = idOf(req);
      if (!id) return res.status(400).json({ error: 'invalid' });
      const { error } = await sb.from(T).delete().eq('id', id);
      if (error) throw error;
      res.json({ ok: true });
    } catch (e) {
      console.error('owed delete error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });
};
