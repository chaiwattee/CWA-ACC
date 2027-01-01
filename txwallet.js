// txwallet.js: กระเป๋า/บัญชี — ชื่อเล่น ยอดคงเหลือ บัตรเครดิต โอนระหว่างบัญชี
// ต้อง mount ก่อน txadd เพราะ GET /api/accounts ตัวนี้ต้องมาก่อนตัวเดิม
const path = require('path');
const express = require('express');
const { createClient } = require('@supabase/supabase-js');

const UNK = 'ไม่ทราบ';
const CASH = 'เงินสด';
const BKK = 7 * 3600000;
const KINDS = ['bank', 'cash', 'credit'];
const MAX_WALLETS = 30;
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const num = (v) => Number(v) || 0;
const r2 = (x) => Math.round(x * 100) / 100;
const nowLocal = () => new Date(Date.now() + BKK).toISOString().slice(0, 19);
const keyOf = (b, a) => (str(b, 100) || UNK) + '\u0001' + (str(a, 50) || UNK);
const label = (w) => w.nickname || (w.kind === 'cash' ? CASH : w.bank + ' · ' + w.account_no);
const DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

module.exports = function mountWallet(app, requireLogin) {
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
  const idOf = (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : 0;
  };

  // รวมรายรับ/รายจ่ายทั้งหมดต่อบัญชี
  async function allSums() {
    const by = new Map();
    let truncated = false;
    for (let f = 0; f < 100000; f += 1000) {
      const { data, error } = await sb.from('transactions').select('type, amount, bank, account_no')
        .order('id', { ascending: true }).range(f, f + 999);
      if (error) throw error;
      for (const r of data) {
        const k = keyOf(r.bank, r.account_no);
        let s = by.get(k);
        if (!s) by.set(k, (s = { inc: 0, exp: 0, n: 0, bank: str(r.bank, 100) || UNK, account: str(r.account_no, 50) || UNK }));
        if (r.type === 'income') s.inc += num(r.amount); else s.exp += num(r.amount);
        s.n++;
      }
      if (data.length < 1000) break;
      if (f === 99000) truncated = true;
    }
    return { by, truncated };
  }

  async function transferMaps() {
    const { data, error } = await sb.from('transfers').select('*').order('id', { ascending: true });
    if (error) throw error;
    const tin = new Map(), tout = new Map();
    for (const t of data) {
      tin.set(t.to_wallet, (tin.get(t.to_wallet) || 0) + num(t.amount));
      tout.set(t.from_wallet, (tout.get(t.from_wallet) || 0) + num(t.amount));
    }
    return { rows: data, tin, tout };
  }

  // ผลรวมที่ "ไม่รวมยอดตั้งต้น": ยอดคงเหลือ = opening + raw (บัตรเครดิต: ยอดค้าง = opening + raw)
  const rawOf = (w, s, tin, tout) => {
    const x = s || { inc: 0, exp: 0 };
    const mv = num(tin.get(w.id)) - num(tout.get(w.id));
    return w.kind === 'credit' ? x.exp - x.inc - mv : x.inc - x.exp + mv;
  };

  app.get('/wallet.js', requireLogin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type('application/javascript');
    res.sendFile(path.join(__dirname, 'public', 'wallet.js'));
  });

  // แทนตัวเดิมของ txadd: บัญชีที่ตั้งไว้ก่อน (มี label ชื่อเล่น) แล้วตามด้วยบัญชีที่เคยใช้
  app.get('/api/accounts', apiAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const w = await sb.from('wallets').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true });
      if (w.error) throw w.error;
      const { data, error } = await sb.from('transactions').select('bank,account_no')
        .order('transaction_datetime', { ascending: false }).limit(1000);
      if (error) throw error;
      const out = w.data.map((x) => ({ bank: x.bank, account: x.account_no, label: label(x) }));
      const seen = new Set(w.data.map((x) => keyOf(x.bank, x.account_no)));
      const count = new Map();
      for (const r of data) {
        const k = keyOf(r.bank, r.account_no);
        if (!seen.has(k)) count.set(k, (count.get(k) || 0) + 1);
      }
      [...count.keys()].sort((a, b) => count.get(b) - count.get(a)).slice(0, 20).forEach((k) => {
        const p = k.split('\u0001');
        out.push({ bank: p[0], account: p[1] });
      });
      res.json({ accounts: out });
    } catch (e) {
      console.error('accounts error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.get('/api/wallets', apiAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const w = await sb.from('wallets').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true });
      if (w.error) throw w.error;
      const { by, truncated } = await allSums();
      const tm = await transferMaps();
      let cash = 0, debt = 0;
      const names = new Map(w.data.map((x) => [x.id, label(x)]));
      const wallets = w.data.map((x) => {
        const s = by.get(keyOf(x.bank, x.account_no));
        const v = r2(num(x.opening) + rawOf(x, s, tm.tin, tm.tout));
        const o = { id: x.id, bank: x.bank, account: x.account_no, nickname: x.nickname, kind: x.kind, label: label(x), count: s ? s.n : 0 };
        if (x.kind === 'credit') {
          const lim = x.credit_limit == null ? null : num(x.credit_limit);
          Object.assign(o, { owed: v, limit: lim, pct: lim ? Math.round((v / lim) * 100) : null });
          debt += v;
        } else {
          o.balance = v;
          cash += v;
        }
        return o;
      });
      const have = new Set(w.data.map((x) => keyOf(x.bank, x.account_no)));
      const unconfigured = [...by.entries()].filter(([k]) => !have.has(k))
        .map(([, s]) => ({ bank: s.bank, account: s.account, count: s.n })).sort((a, b) => b.count - a.count).slice(0, 20);
      const transfers = tm.rows.slice(-15).reverse().map((t) => ({
        id: t.id, from: names.get(t.from_wallet) || '?', to: names.get(t.to_wallet) || '?',
        amount: num(t.amount), note: t.note || '', datetime: t.transfer_datetime,
      }));
      res.json({ wallets, unconfigured, transfers, totals: { cash: r2(cash), debt: r2(debt) }, truncated });
    } catch (e) {
      console.error('wallets list error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/wallets/save', apiAuth, csrf, json, async (req, res) => {
    try {
      const b = req.body || {};
      const kind = KINDS.includes(b.kind) ? b.kind : 'bank';
      const hasLim = b.credit_limit !== '' && b.credit_limit != null;
      const lim = hasLim ? r2(Number(b.credit_limit)) : null;
      const hasBal = b.balance_now !== '' && b.balance_now != null;
      const bal = hasBal ? r2(Number(b.balance_now)) : null;
      if ((hasLim && !(lim >= 0 && lim <= 1e10)) || (hasBal && !(Math.abs(bal) <= 1e11))) {
        return res.status(400).json({ error: 'invalid' });
      }
      const f = { nickname: str(b.nickname, 50), kind, credit_limit: kind === 'credit' ? lim : null };
      let w;
      if (b.id != null) {
        const id = idOf(b.id);
        if (!id) return res.status(400).json({ error: 'invalid' });
        const u = await sb.from('wallets').update(f).eq('id', id).select('*');
        if (u.error) throw u.error;
        if (!u.data.length) return res.status(404).json({ error: 'missing' });
        w = u.data[0];
      } else {
        const bank = kind === 'cash' ? CASH : str(b.bank, 100);
        const account = kind === 'cash' ? CASH : str(b.account, 50);
        if (!bank || !account) return res.status(400).json({ error: 'invalid' });
        const c = await sb.from('wallets').select('id', { count: 'exact', head: true });
        if (c.error) throw c.error;
        if ((c.count || 0) >= MAX_WALLETS) return res.status(400).json({ error: 'too_many' });
        const ins = await sb.from('wallets').insert({ ...f, bank, account_no: account, opening: 0 }).select('*');
        if (ins.error) {
          if (ins.error.code === '23505') return res.status(409).json({ error: 'exists' });
          throw ins.error;
        }
        w = ins.data[0];
      }
      if (hasBal) {
        const { by } = await allSums();
        const tm = await transferMaps();
        const opening = r2(bal - rawOf(w, by.get(keyOf(w.bank, w.account_no)), tm.tin, tm.tout));
        const { error } = await sb.from('wallets').update({ opening }).eq('id', w.id);
        if (error) throw error;
      }
      res.json({ ok: true });
    } catch (e) {
      console.error('wallet save error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/wallets/delete', apiAuth, csrf, json, async (req, res) => {
    try {
      const id = idOf((req.body || {}).id);
      if (!id) return res.status(400).json({ error: 'invalid' });
      const { error } = await sb.from('wallets').delete().eq('id', id);
      if (error) {
        if (error.code === '23503') return res.status(409).json({ error: 'has_transfers' });
        throw error;
      }
      res.json({ ok: true });
    } catch (e) {
      console.error('wallet delete error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/transfers/save', apiAuth, csrf, json, async (req, res) => {
    try {
      const b = req.body || {};
      const from = idOf(b.from), to = idOf(b.to);
      const amount = r2(Number(b.amount));
      const dt = b.datetime ? String(b.datetime) : nowLocal();
      if (!from || !to || from === to || !(amount > 0 && amount <= 1e9) || !DT.test(dt)) {
        return res.status(400).json({ error: 'invalid' });
      }
      const { error } = await sb.from('transfers').insert({
        from_wallet: from, to_wallet: to, amount, note: str(b.note, 200), transfer_datetime: dt.length === 16 ? dt + ':00' : dt,
      });
      if (error) {
        if (error.code === '23503') return res.status(400).json({ error: 'invalid' });
        throw error;
      }
      res.json({ ok: true });
    } catch (e) {
      console.error('transfer save error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });

  app.post('/api/transfers/delete', apiAuth, csrf, json, async (req, res) => {
    try {
      const id = idOf((req.body || {}).id);
      if (!id) return res.status(400).json({ error: 'invalid' });
      const { error } = await sb.from('transfers').delete().eq('id', id);
      if (error) throw error;
      res.json({ ok: true });
    } catch (e) {
      console.error('transfer delete error:', e.message);
      res.status(500).json({ error: 'server' });
    }
  });
};
