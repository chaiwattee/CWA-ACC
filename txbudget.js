// txbudget.js: งบประมาณต่อหมวด (รายเดือนตามรอบเงินเดือน / รายสัปดาห์ จันทร์-อาทิตย์)
const path = require('path');
const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const { getPeriod } = require('./shared');

const T = 'budgets';
const ALL = '__all__';
const OTHER = 'อื่นๆ';
const DAY = 86400000;
const BKK = 7 * 3600000;
const MAX_BUDGETS = 40;
const clean = (v) => String(v == null ? '' : v).trim().slice(0, 100);
const round = (x) => Math.round(x * 100) / 100;

function weekRange() {
  const now = new Date(Date.now() + BKK);
  const dow = (now.getUTCDay() + 6) % 7;
  const mon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - dow));
  const startMs = mon.getTime() - BKK;
  return {
    start: mon.toISOString().slice(0, 10) + 'T00:00:00',
    end: new Date(mon.getTime() + 7 * DAY).toISOString().slice(0, 10) + 'T00:00:00',
    startDate: mon.toISOString().slice(0, 10),
    lastDate: new Date(mon.getTime() + 6 * DAY).toISOString().slice(0, 10),
  };
}

function monthRange() {
  const p = getPeriod(0);
  return {
    start: p.start, end: p.end, startDate: p.startDate,
    lastDate: new Date(Date.parse(p.endDate + 'T00:00:00Z') - DAY).toISOString().slice(0, 10),
  };
}

module.exports = function mountBudget(app, requireLogin) {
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

  // รวมรายจ่ายในช่วงเวลา: ยอดรวม + แยกตามหมวด (หมวดว่างนับเป็น "อื่นๆ")
  async function sums(from, to) {
    let total = 0;
    const by = new Map();
    for (let f = 0; f < 20000; f += 1000) {
      const { data, error } = await sb.from('transactions').select('type, amount, category')
        .gte('transaction_datetime', from).lt('transaction_datetime', to)
        .order('transaction_datetime', { ascending: true }).order('id', { ascending: true }).range(f, f + 999);
      if (error) throw error;
      for (const r of data) {
        if (r.type === 'income') continue;
        const a = Number(r.amount) || 0;
        const c = String(r.category || '').trim() || OTHER;
        total += a;
        by.set(c, (by.get(c) || 0) + a);
      }
      if (data.length < 1000) break;
    }
    return { total, by };
  }

  app.get('/budget.js', requireLogin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type('application/javascript');
    res.sendFile(path.join(__dirname, 'public', 'budget.js'));
  });

  app.get('/api/budgets', apiAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const { data, error } = await sb.from(T).select('id, category, period, amount').order('id', { ascending: true });
      if (error) throw error;
      const rows = data || [];
      const ranges = { month: monthRange(), week: weekRange() };
      const got = {};
      for (const k of ['month', 'week']) {
        if (rows.some((b) => b.period === k)) got[k] = await sums(ranges[k].start, ranges[k].end);
      }
      const budgets = rows.map((b) => {
        const g = got[b.period];
        const spent = round(b.category === ALL ? g.total : g.by.get(b.category) || 0);
        const amount = Number(b.amount) || 0;
        return {
          id: b.id, category: b.category, period: b.period, amount, spent,
          remaining: round(amount - spent), pct: amount > 0 ? Math.round((spent / amount) * 100) : 0,
          startDate: ranges[b.period].startDate, lastDate: ranges[b.period].lastDate,
        };
      });
      res.json({ budgets });
    } catch (e) {
      console.error('budget list error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/budgets', apiAuth, csrf, json, async (req, res) => {
    try {
      const b = req.body || {};
      const category = clean(b.category);
      const period = b.period === 'week' ? 'week' : b.period === 'month' ? 'month' : '';
      const amount = Math.round(Number(b.amount) * 100) / 100;
      if (!category || !period || !Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
        return res.status(400).json({ error: 'invalid' });
      }
      const ex = await sb.from(T).select('id').eq('category', category).eq('period', period).limit(1);
      if (ex.error) throw ex.error;
      if (!ex.data.length) {
        const c = await sb.from(T).select('id', { count: 'exact', head: true });
        if (c.error) throw c.error;
        if ((c.count || 0) >= MAX_BUDGETS) return res.status(400).json({ error: 'too_many' });
      }
      const { error } = await sb.from(T).upsert({ category, period, amount }, { onConflict: 'category,period' });
      if (error) throw error;
      res.json({ ok: true });
    } catch (e) {
      console.error('budget save error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/budgets/delete', apiAuth, csrf, json, async (req, res) => {
    try {
      const id = Number((req.body || {}).id);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid' });
      const { error } = await sb.from(T).delete().eq('id', id);
      if (error) throw error;
      res.json({ ok: true });
    } catch (e) {
      console.error('budget delete error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });
};
