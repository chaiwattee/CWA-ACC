// budget.js: การ์ดงบประมาณบนหน้าแรก + หน้าจัดการงบ (เต็มจอ)
(function () {
  const main = document.querySelector('main');
  if (!main) return;
  const ALL = '__all__';
  const MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const fmt0 = (n) => Number(n).toLocaleString('th-TH', { maximumFractionDigits: 0 });
  const dm = (iso) => { const d = new Date(iso + 'T00:00:00Z'); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; };
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };
  const label = (b) => (b.category === ALL ? 'รายจ่ายทั้งหมด' : b.category);
  const per = (b) => (b.period === 'week' ? 'ต่อสัปดาห์' : 'ต่อรอบเดือน');
  const color = (p) => (p >= 100 ? '#fb7185' : p >= 80 ? '#fbbf24' : '#34d399');
  const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' };

  async function api(url, body) {
    const opt = body ? { method: 'POST', headers: H, body: JSON.stringify(body) } : {};
    opt.credentials = 'same-origin';
    const r = await fetch(url, opt);
    if (r.status === 401) { location.reload(); throw new Error('401'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'error');
    return d;
  }

  const st = el('style');
  st.textContent = '.bg-card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;margin:12px 0;color:var(--tx)}' +
    '.bg-h{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font-weight:600}' +
    '.bg-btn{background:none;border:1px solid var(--line);color:var(--g);border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer}' +
    '.bg-row{margin:12px 0}.bg-top{display:flex;justify-content:space-between;gap:8px;font-size:14px}' +
    '.bg-sub{color:var(--mut);font-size:12px;margin-top:3px}' +
    '.bg-track{height:8px;border-radius:6px;background:var(--line);overflow:hidden;margin-top:6px}.bg-fill{height:100%;border-radius:6px}' +
    '.bg-sheet{position:fixed;top:0;right:0;bottom:0;left:0;z-index:1000;background:var(--bg);color:var(--tx);overflow:auto;padding:16px}' +
    '.bg-in{width:100%;box-sizing:border-box;background:var(--card);color:var(--tx);border:1px solid var(--line);border-radius:10px;padding:10px;font:inherit;margin:4px 0 10px}' +
    '.bg-del{background:none;border:none;color:var(--r);font:inherit;font-size:13px;cursor:pointer;padding:4px 0}' +
    '.bg-save{width:100%;background:var(--g);color:#06281c;border:none;border-radius:12px;padding:12px;font:inherit;font-weight:600;cursor:pointer}' +
    '.bg-err{color:var(--r);font-size:13px;min-height:18px;margin:6px 0}';
  document.head.appendChild(st);

  function row(b, del, onDel) {
    const r = el('div', 'bg-row');
    const top = el('div', 'bg-top');
    top.appendChild(el('span', '', label(b)));
    top.appendChild(el('span', '', '฿' + fmt0(b.spent) + ' / ฿' + fmt0(b.amount)));
    r.appendChild(top);
    const track = el('div', 'bg-track');
    const fill = el('div', 'bg-fill');
    fill.style.width = Math.min(100, b.pct) + '%';
    fill.style.background = color(b.pct);
    track.appendChild(fill);
    r.appendChild(track);
    const rest = b.remaining >= 0 ? 'เหลือ ฿' + fmt0(b.remaining) : 'เกินงบ ฿' + fmt0(-b.remaining);
    r.appendChild(el('div', 'bg-sub', per(b) + ' · ' + rest + ' · ' + dm(b.startDate) + '–' + dm(b.lastDate)));
    if (del) {
      const x = el('button', 'bg-del', 'ลบ');
      x.type = 'button';
      let armed = false;
      x.addEventListener('click', () => {
        if (!armed) { armed = true; x.textContent = 'แตะอีกครั้งเพื่อยืนยันลบ'; return; }
        onDel(b);
      });
      r.appendChild(x);
    }
    return r;
  }

  let DATA = [];
  const card = el('section', 'bg-card');
  const kids = main.children;
  main.insertBefore(card, kids.length > 1 ? kids[1] : null);

  function drawCard() {
    clear(card);
    const h = el('div', 'bg-h');
    h.appendChild(el('span', '', 'งบประมาณ'));
    const open = el('button', 'bg-btn', DATA.length ? 'จัดการ' : '+ ตั้งงบ');
    open.type = 'button';
    open.addEventListener('click', openSheet);
    h.appendChild(open);
    card.appendChild(h);
    if (!DATA.length) {
      card.appendChild(el('div', 'bg-sub', 'ยังไม่ได้ตั้งงบ — ตั้งงบต่อหมวดเพื่อดูว่าใช้ไปเท่าไหร่แล้ว'));
      return;
    }
    DATA.slice().sort((a, b) => b.pct - a.pct).slice(0, 3).forEach((b) => card.appendChild(row(b)));
    if (DATA.length > 3) card.appendChild(el('div', 'bg-sub', 'และอีก ' + (DATA.length - 3) + ' งบ — กด "จัดการ" เพื่อดูทั้งหมด'));
  }

  async function load() {
    try { DATA = (await api('/api/budgets')).budgets || []; } catch (e) { DATA = []; }
    drawCard();
  }
  async function catNames() {
    try {
      const d = await api('/api/categories');
      return (d.categories || []).map((c) => (typeof c === 'string' ? c : c && c.name)).filter(Boolean);
    } catch (e) { return []; }
  }

  async function openSheet() {
    const cats = await catNames();
    const sheet = el('div', 'bg-sheet');
    const box = el('div');
    sheet.appendChild(box);
    document.body.appendChild(sheet);
    function close() { sheet.remove(); load(); }
    async function onDel(b) {
      try { await api('/api/budgets/delete', { id: b.id }); await load(); draw(); } catch (e) { draw(); }
    }
    function draw() {
      clear(box);
      const h = el('div', 'bg-h');
      h.appendChild(el('span', '', 'จัดการงบประมาณ'));
      const x = el('button', 'bg-btn', 'ปิด');
      x.type = 'button';
      x.addEventListener('click', close);
      h.appendChild(x);
      box.appendChild(h);
      DATA.forEach((b) => box.appendChild(row(b, true, onDel)));
      if (!DATA.length) box.appendChild(el('div', 'bg-sub', 'ยังไม่มีงบ'));
      box.appendChild(el('div', 'bg-h', 'ตั้งงบใหม่ / แก้จำนวนเงิน'));
      const sel = el('select', 'bg-in');
      const o0 = el('option', '', 'รายจ่ายทั้งหมด');
      o0.value = ALL;
      sel.appendChild(o0);
      cats.forEach((c) => { const o = el('option', '', c); o.value = c; sel.appendChild(o); });
      box.appendChild(sel);
      const pd = el('select', 'bg-in');
      [['month', 'ต่อรอบเดือน (ตามวันเงินเดือน)'], ['week', 'ต่อสัปดาห์ (จันทร์–อาทิตย์)']].forEach((p) => {
        const o = el('option', '', p[1]);
        o.value = p[0];
        pd.appendChild(o);
      });
      box.appendChild(pd);
      const am = el('input', 'bg-in');
      am.type = 'number';
      am.inputMode = 'decimal';
      am.min = '1';
      am.placeholder = 'จำนวนเงิน (บาท)';
      box.appendChild(am);
      const err = el('div', 'bg-err');
      box.appendChild(err);
      const sv = el('button', 'bg-save', 'บันทึกงบ');
      sv.type = 'button';
      sv.addEventListener('click', async () => {
        const amount = Number(am.value);
        if (!(amount > 0)) { err.textContent = 'กรอกจำนวนเงินมากกว่า 0'; return; }
        sv.disabled = true;
        try {
          await api('/api/budgets', { category: sel.value, period: pd.value, amount });
          await load();
          draw();
        } catch (e) {
          err.textContent = e.message === 'too_many' ? 'ตั้งงบได้สูงสุด 40 รายการ' : 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง';
          sv.disabled = false;
        }
      });
      box.appendChild(sv);
    }
    draw();
  }

  load();
})();
