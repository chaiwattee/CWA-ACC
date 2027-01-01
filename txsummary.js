// txsummary.js: สรุปรายเดือนด้วย AI (เก็บผลไว้ในตาราง ai_summaries)
const path = require('path');
const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const { getPeriod } = require('./shared');

const T = 'ai_summaries';
const MODEL = 'claude-sonnet-5';
const DAY = 86400000;
const BKK = 7 * 3600000;
const OTHER = 'อื่นๆ';
const round = (x) => Math.round(x * 100) / 100;
const cat = (c) => String(c || '').trim().slice(0, 60) || OTHER;

module.exports = function mountSummary(app, requireLogin) {
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
  const json = express.json({ limit: '5kb' });
  const apiAuth = (req, res, next) => {
    res.redirect = () => res.status(401).json({ error: 'unauthorized' });
    requireLogin(req, res, next);
  };
  const csrf = (req, res, next) => {
    if (req.get('X-Requested-With') !== 'fetch') return res.status(403).json({ error: 'forbidden' });
    next();
  };
  let busy = false;
  let lastGen = 0;

  const offsetOf = (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n <= 0 && n >= -12 ? n : null;
  };

  async function rows(start, end) {
    let all = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await sb.from('transactions')
        .select('type,amount,category')
        .gte('transaction_datetime', start).lt('transaction_datetime', end)
        .order('id').range(from, from + 999);
      if (error) throw error;
      all = all.concat(data || []);
      if (!data || data.length < 1000) break;
    }
    return all;
  }

  function sum(list) {
    const out = { income: 0, expense: 0, cats: {}, n: list.length };
    for (const r of list) {
      const a = Number(r.amount) || 0;
      if (r.type === 'income') out.income += a;
      else { out.expense += a; const c = cat(r.category); out.cats[c] = (out.cats[c] || 0) + a; }
    }
    return out;
  }

  function dayInfo(p) {
    const s = Date.parse(p.start.slice(0, 10));
    const e = Date.parse(p.end.slice(0, 10));
    const today = Date.parse(new Date(Date.now() + BKK).toISOString().slice(0, 10));
    const total = Math.max(1, Math.round((e - s) / DAY));
    const passed = Math.min(total, Math.max(0, Math.floor((today - s) / DAY) + 1));
    return { total, passed };
  }

  async function budgetsInfo(cur) {
    const { data } = await sb.from('budgets').select('category,period,amount').eq('period', 'month');
    return (data || []).map((b) => {
      const spent = b.category === '__all__' ? cur.expense : (cur.cats[b.category] || 0);
      return { category: b.category === '__all__' ? 'ทุกหมวดรวม' : b.category, budget: round(Number(b.amount)), spent: round(spent) };
    });
  }

  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([name, v]) => ({ category: name, amount: round(v) }));

  async function askAI(data, live) {
    const prompt = 'คุณคือผู้ช่วยการเงินส่วนตัว สรุปรายรับรายจ่ายของรอบเดือนนี้เป็นภาษาไทย อ่านง่าย ไม่เกิน 180 คำ\n'
      + 'รูปแบบ (ข้อความล้วน ไม่ใช้ตาราง ไม่ใช้เครื่องหมาย # หรือ **): 3 ส่วน คือ "ภาพรวม", "ที่ควรระวัง", "คำแนะนำ" (1-2 ข้อ)\n'
      + 'ใช้เฉพาะตัวเลขในข้อมูลที่ให้ ห้ามเดา หน่วยเป็นบาท'
      + (live ? ' รอบนี้ยังไม่จบ ให้พูดถึงจังหวะการใช้จ่ายเทียบกับจำนวนวันที่ผ่านไปด้วย' : '') + '\n\nข้อมูล JSON:\n' + JSON.stringify(data);
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: 700, messages: [{ role: 'user', content: prompt }] }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error('Anthropic API error ' + r.status);
    if (!d.content || !d.content[0] || typeof d.content[0].text !== 'string' || !d.content[0].text.trim()) throw new Error('AI ไม่ตอบข้อความกลับมา');
    return d.content[0].text.trim().slice(0, 4000);
  }

  app.get('/summary.js', requireLogin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.type('application/javascript');
    res.sendFile(path.join(__dirname, 'public', 'summary.js'));
  });

  app.get('/api/aisum', apiAuth, async (req, res) => {
    const off = offsetOf(req.query.offset == null ? 0 : req.query.offset);
    if (off === null) return res.status(400).json({ error: 'bad_offset' });
    try {
      const p = getPeriod(off);
      const { data, error } = await sb.from(T).select('content,created_at').eq('period_key', p.startDate).maybeSingle();
      if (error) throw error;
      res.json({ offset: off, startDate: p.startDate, endDate: p.endDate, content: data ? data.content : null, created_at: data ? data.created_at : null });
    } catch (e) {
      console.error('summary get error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/aisum/generate', apiAuth, csrf, json, async (req, res) => {
    const off = offsetOf(req.body && req.body.offset);
    if (off === null) return res.status(400).json({ error: 'bad_offset' });
    if (busy || Date.now() - lastGen < 15000) return res.status(429).json({ error: 'wait' });
    busy = true;
    try {
      const p = getPeriod(off);
      const pp = getPeriod(off - 1);
      const [curRows, prevRows] = await Promise.all([rows(p.start, p.end), rows(pp.start, pp.end)]);
      if (!curRows.length) return res.status(400).json({ error: 'no_data' });
      const cur = sum(curRows);
      const prev = sum(prevRows);
      const live = off === 0;
      const di = dayInfo(p);
      const cats = Object.keys(Object.assign({}, cur.cats, prev.cats)).map((c) => ({
        category: c, this_period: round(cur.cats[c] || 0), last_period: round(prev.cats[c] || 0),
      })).sort((a, b) => b.this_period - a.this_period).slice(0, 12);
      const data = {
        period: p.startDate + ' ถึง ' + p.endDate,
        days_total: di.total, days_passed: live ? di.passed : di.total,
        this_period: { income: round(cur.income), expense: round(cur.expense), items: cur.n },
        last_period: { income: round(prev.income), expense: round(prev.expense), items: prev.n },
        expense_by_category: cats,
        monthly_budgets: await budgetsInfo(cur),
      };
      const content = await askAI(data, live);
      const { error } = await sb.from(T).upsert({ period_key: p.startDate, content, created_at: new Date().toISOString() }, { onConflict: 'period_key' });
      if (error) throw error;
      lastGen = Date.now();
      res.json({ ok: true, content });
    } catch (e) {
      console.error('summary generate error:', e.message);
      res.status(500).json({ error: 'server' });
    } finally {
      busy = false;
    }
  });
};
