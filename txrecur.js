// txrecur.js: รายการประจำ (ลงอัตโนมัติ / ถามก่อน) + แนะนำจากประวัติ
const path = require('path');
const express = require('express');
const { createClient } = require('@supabase/supabase-js');

const T = 'recurring';
const UNK = 'ไม่ทราบ';
const BKK = 7 * 3600000;
const DAY = 86400000;
const MAX_ITEMS = 30;
const TAG = '[ประจำ] ';
const s100 = (v) => String(v == null ? '' : v).trim().slice(0, 100);
const pad = (n) => String(n).padStart(2, '0');
const nowLocal = () => new Date(Date.now() + BKK).toISOString().slice(0, 19);
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function info(it, now) {
  const y = Number(now.slice(0, 4)), m = Number(now.slice(5, 7)), d = Number(now.slice(8, 10));
  const dueDay = Math.min(it.day_of_month, dim(y, m));
  const done = it.last_period === now.slice(0, 7);
  let ny = y, nm = m, nd = dueDay;
  if (done) {
    nm = m === 12 ? 1 : m + 1;
    ny = m === 12 ? y + 1 : y;
    nd = Math.min(it.day_of_month, dim(ny, nm));
  }
  return { dueDay, due: !!it.active && !done && d >= dueDay, nextDate: ny + '-' + pad(nm) + '-' + pad(nd) };
}

module.exports = function mountRecurring(app, requireLogin) {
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

  // ลงรายการของเดือนนี้ 1 ครั้ง: จองสิทธิ์ก่อน (กันลงซ้ำ) แล้วค่อยเพิ่มรายการ ถ้าเพิ่มไม่สำเร็จคืนสิทธิ์
  async function post(id, manual) {
    const now = nowLocal();
    const cur = now.slice(0, 7);
    const g = await sb.from(T).select('*').eq('id', id).limit(1);
    if (g.error) throw g.error;
    const it = g.data[0];
    if (!it || !it.active || it.last_period === cur) return null;
    const cl = await sb.from(T).update({ last_period: cur }).eq('id', id)
      .or('last_period.is.null,last_period.neq.' + cur).select('id');
    if (cl.error) throw cl.error;
    if (!cl.data.length) return null;
    const dueDay = info(it, now).dueDay;
    const t = cur + '-' + pad(dueDay) + 'T08:00:00';
    const row = {
      type: it.type,
      amount: Number(it.amount),
      category: it.category || (it.type === 'expense' ? 'อื่นๆ' : ''),
      counterparty: (TAG + it.name).slice(0, 200),
      bank: UNK,
      account_no: UNK,
      transaction_datetime: manual || t > now ? now : t,
    };
    const ins = await sb.from('transactions').insert(row).select('id');
    if (ins.error) {
      await sb.from(T).update({ last_period: it.last_period }).eq('id', id);
      throw ins.error;
    }
    return ins.data && ins.data[0] ? ins.data[0].id : 0;
  }

  async function runAuto() {
    try {
      const { data, error } = await sb.from(T).select('*').eq('active', true).eq('mode', 'auto');
      if (error) throw error;
      const now = nowLocal();
      for (const it of data) {
        if (!info(it, now).due) continue;
        const id = await post(it.id, false);
        if (id !== null) console.log('recurring auto-posted item=' + it.id + ' tx=' + id);
      }
    } catch (e) {
      console.error('recurring run error:', e.message);
    }
  }
  setTimeout(runAuto, 20000).unref();
  setInterval(runAuto, 30 * 60000).unref();

  app.get('/recurring.js', requireLogin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type('application/javascript');
    res.sendFile(path.join(__dirname, 'public', 'recurring.js'));
  });

  app.get('/api/recurring', apiAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const { data, error } = await sb.from(T).select('*').order('id', { ascending: true });
      if (error) throw error;
      const now = nowLocal();
      res.json({ items: data.map((it) => {
        const f = info(it, now);
        return { id: it.id, name: it.name, type: it.type, amount: Number(it.amount), category: it.category,
          day: it.day_of_month, mode: it.mode, active: it.active, due: f.due, nextDate: f.nextDate };
      }) });
    } catch (e) {
      console.error('recurring list error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/recurring/save', apiAuth, csrf, json, async (req, res) => {
    try {
      const b = req.body || {};
      const name = s100(b.name);
      const type = b.type === 'income' ? 'income' : b.type === 'expense' ? 'expense' : '';
      const amount = Math.round(Number(b.amount) * 100) / 100;
      const day = Number(b.day_of_month);
      const mode = b.mode === 'auto' ? 'auto' : b.mode === 'confirm' ? 'confirm' : '';
      if (!name || !type || !mode || !Number.isInteger(day) || day < 1 || day > 31
        || !Number.isFinite(amount) || amount <= 0 || amount > 1e9) return res.status(400).json({ error: 'invalid' });
      const f = { name, type, amount, category: s100(b.category), day_of_month: day, mode };
      if (b.id != null) {
        const id = Number(b.id);
        if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid' });
        const { error } = await sb.from(T).update(f).eq('id', id);
        if (error) throw error;
        return res.json({ ok: true });
      }
      const c = await sb.from(T).select('id', { count: 'exact', head: true });
      if (c.error) throw c.error;
      if ((c.count || 0) >= MAX_ITEMS) return res.status(400).json({ error: 'too_many' });
      const now = nowLocal();
      // ถ้าวันกำหนดของเดือนนี้ผ่านไปแล้ว ให้เริ่มเดือนหน้า (ไม่ลงย้อนหลังทันที)
      if (Number(now.slice(8, 10)) > info(f, now).dueDay) f.last_period = now.slice(0, 7);
      const { error } = await sb.from(T).insert(f);
      if (error) throw error;
      res.json({ ok: true });
    } catch (e) {
      console.error('recurring save error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/recurring/active', apiAuth, csrf, json, async (req, res) => {
    try {
      const id = Number((req.body || {}).id);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid' });
      const { error } = await sb.from(T).update({ active: !!req.body.active }).eq('id', id);
      if (error) throw error;
      res.json({ ok: true });
    } catch (e) {
      console.error('recurring active error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/recurring/delete', apiAuth, csrf, json, async (req, res) => {
    try {
      const id = Number((req.body || {}).id);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid' });
      const { error } = await sb.from(T).delete().eq('id', id);
      if (error) throw error;
      res.json({ ok: true });
    } catch (e) {
      console.error('recurring delete error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/recurring/post', apiAuth, csrf, json, async (req, res) => {
    try {
      const id = Number((req.body || {}).id);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid' });
      const tx = await post(id, true);
      if (tx === null) return res.status(409).json({ error: 'already' });
      res.json({ ok: true, id: tx });
    } catch (e) {
      console.error('recurring post error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  // แนะนำจากประวัติ: รายการที่ประเภท/หมวด/ผู้รับ/ยอด ซ้ำกันอย่างน้อย 3 เดือนปฏิทินในช่วง ~4 เดือนหลัง
  app.get('/api/recurring/suggest', apiAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const from = new Date(Date.now() + BKK - 125 * DAY).toISOString().slice(0, 10) + 'T00:00:00';
      const groups = new Map();
      for (let f = 0; f < 20000; f += 1000) {
        const { data, error } = await sb.from('transactions').select('type, amount, category, counterparty, transaction_datetime')
          .gte('transaction_datetime', from).order('transaction_datetime', { ascending: true }).order('id', { ascending: true }).range(f, f + 999);
        if (error) throw error;
        for (const r of data) {
          const cp = String(r.counterparty || '').trim();
          const dt = String(r.transaction_datetime || '');
          if (cp.startsWith(TAG.trim()) || dt.length < 10) continue;
          const key = [r.type, String(r.category || '').trim(), cp, Number(r.amount).toFixed(2)].join('|');
          let g = groups.get(key);
          if (!g) groups.set(key, (g = { type: r.type, category: String(r.category || '').trim(), cp, amount: Number(r.amount), months: new Set(), days: [] }));
          g.months.add(dt.slice(0, 7));
          g.days.push(Number(dt.slice(8, 10)));
        }
        if (data.length < 1000) break;
      }
      const ex = await sb.from(T).select('type, amount, category');
      if (ex.error) throw ex.error;
      const have = new Set(ex.data.map((r) => [r.type, r.category || '', Number(r.amount).toFixed(2)].join('|')));
      const out = [...groups.values()]
        .filter((g) => g.months.size >= 3 && g.amount > 0 && !have.has([g.type, g.category, g.amount.toFixed(2)].join('|')))
        .sort((a, b) => b.months.size - a.months.size || b.amount - a.amount).slice(0, 10)
        .map((g) => {
          g.days.sort((a, b) => a - b);
          return { name: (g.cp || g.category || 'รายการประจำ').slice(0, 100), type: g.type, amount: g.amount,
            category: g.category, day: g.days[Math.floor(g.days.length / 2)], months: g.months.size };
        });
      res.json({ suggestions: out });
    } catch (e) {
      console.error('recurring suggest error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });
};
