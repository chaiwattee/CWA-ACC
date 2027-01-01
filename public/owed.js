// owed.js: การ์ดเงินค้างรับ/ค้างจ่าย + หน้าจัดการ (ใช้สไตล์ .bg-* ร่วมกับ budget.js)
(function () {
  const main = document.querySelector('main');
  if (!main) return;
  const MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const fmt = (n) => Number(n).toLocaleString('th-TH', { maximumFractionDigits: 2 });
  const dm = (iso) => { const d = new Date(String(iso).slice(0, 10) + 'T00:00:00Z'); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; };
  const today = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };
  const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' };
  const DIR = { receivable: 'ค้างรับ', payable: 'ค้างจ่าย' };

  async function api(url, body) {
    const opt = body ? { method: 'POST', headers: H, body: JSON.stringify(body) } : {};
    opt.credentials = 'same-origin';
    const r = await fetch(url, opt);
    if (r.status === 401) { location.reload(); throw new Error('401'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'error');
    return d;
  }

  let OPEN = [];
  let DONE = [];
  const card = el('section', 'bg-card');
  const all = document.querySelectorAll('.bg-card');
  if (all.length) all[all.length - 1].after(card); else main.insertBefore(card, main.children.length > 1 ? main.children[1] : null);
  const sum = (dir) => OPEN.filter((o) => o.direction === dir).reduce((a, o) => a + o.amount, 0);
  const cnt = (dir) => OPEN.filter((o) => o.direction === dir).length;

  function drawCard() {
    clear(card);
    const h = el('div', 'bg-h');
    h.appendChild(el('span', '', 'เงินค้างรับ / ค้างจ่าย'));
    const open = el('button', 'bg-btn', OPEN.length ? 'จัดการ' : '+ เพิ่ม');
    open.type = 'button';
    open.addEventListener('click', openSheet);
    h.appendChild(open);
    card.appendChild(h);
    if (!OPEN.length) {
      card.appendChild(el('div', 'bg-sub', 'จดเงินที่ยืมให้คนอื่น หรือที่ยืมมา แล้วกด "คืนแล้ว" เมื่อได้รับ/จ่ายคืน'));
      return;
    }
    ['receivable', 'payable'].forEach((dir) => {
      const r = el('div', 'bg-row');
      const top = el('div', 'bg-top');
      top.appendChild(el('span', '', DIR[dir] + ' (' + cnt(dir) + ' รายการ)'));
      top.appendChild(el('span', '', '฿' + fmt(sum(dir))));
      r.appendChild(top);
      card.appendChild(r);
    });
  }

  async function load() {
    try {
      const d = await api('/api/owed');
      OPEN = d.open || [];
      DONE = d.done || [];
    } catch (e) { OPEN = []; DONE = []; }
    drawCard();
  }

  function openSheet() {
    const sheet = el('div', 'bg-sheet');
    const box = el('div');
    sheet.appendChild(box);
    document.body.appendChild(sheet);
    const blank = () => ({ direction: tab, person: '', amount: '', note: '', date: today() });
    let tab = 'receivable';
    let form = blank();
    let editId = null;
    function close() { sheet.remove(); load(); }
    async function act(url, body, reload) {
      try { await api(url, body); if (reload) { location.reload(); return; } await load(); } catch (e) { /* แสดงรายการเดิม */ }
      draw();
    }
    function btn(text, fn, cls) {
      const b = el('button', cls || 'bg-btn', text);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    }
    function armed(text, armedText, fn, cls) {
      const b = btn(text, () => {
        if (b.dataset.armed) { fn(); return; }
        b.dataset.armed = '1';
        b.textContent = armedText;
      }, cls);
      return b;
    }
    function itemRow(o) {
      const r = el('div', 'bg-row');
      const top = el('div', 'bg-top');
      top.appendChild(el('span', '', o.person));
      top.appendChild(el('span', '', '฿' + fmt(o.amount)));
      r.appendChild(top);
      r.appendChild(el('div', 'bg-sub', dm(o.date) + (o.note ? ' · ' + o.note : '')));
      const a = el('div');
      a.style.cssText = 'display:flex;gap:8px;margin-top:6px;align-items:center;flex-wrap:wrap';
      a.appendChild(armed('✓ คืนแล้ว', 'แตะอีกครั้ง = ลงรายการ ' + (o.direction === 'receivable' ? 'รายรับ' : 'รายจ่าย') + ' ฿' + fmt(o.amount),
        () => act('/api/owed/return', { id: o.id }, true)));
      a.appendChild(btn('แก้ไข', () => {
        editId = o.id;
        form = { direction: o.direction, person: o.person, amount: o.amount, note: o.note, date: String(o.date).slice(0, 10) };
        draw();
      }));
      a.appendChild(armed('ลบ', 'แตะอีกครั้งเพื่อยืนยันลบ', () => act('/api/owed/delete', { id: o.id }), 'bg-del'));
      r.appendChild(a);
      return r;
    }
    function field(key, type, ph) {
      const n = el('input', 'bg-in');
      n.type = type;
      if (ph) n.placeholder = ph;
      if (type === 'number') n.inputMode = 'decimal';
      n.value = form[key];
      n.addEventListener('input', () => { form[key] = n.value; });
      box.appendChild(n);
    }
    function draw() {
      clear(box);
      const h = el('div', 'bg-h');
      h.appendChild(el('span', '', 'เงินค้างรับ / ค้างจ่าย'));
      h.appendChild(btn('ปิด', close));
      box.appendChild(h);
      const tabs = el('div');
      tabs.style.cssText = 'display:flex;gap:8px;margin:8px 0';
      ['receivable', 'payable'].forEach((dir) => {
        const t = btn(DIR[dir] + ' ฿' + fmt(sum(dir)), () => {
          tab = dir;
          if (!editId) form.direction = dir;
          draw();
        });
        if (dir === tab) t.style.background = 'var(--line)';
        tabs.appendChild(t);
      });
      box.appendChild(tabs);
      const list = OPEN.filter((o) => o.direction === tab);
      list.forEach((o) => box.appendChild(itemRow(o)));
      if (!list.length) box.appendChild(el('div', 'bg-sub', 'ไม่มีรายการ' + DIR[tab] + 'ที่ค้างอยู่'));
      const dn = DONE.filter((o) => o.direction === tab);
      if (dn.length) {
        box.appendChild(el('div', 'bg-sub', 'คืนแล้วล่าสุด: ' + dn.slice(0, 5).map((o) => o.person + ' ฿' + fmt(o.amount)).join(', ')));
      }
      box.appendChild(el('div', 'bg-h', editId ? 'แก้ไขรายการ' : 'เพิ่มรายการใหม่'));
      const sel = el('select', 'bg-in');
      [['receivable', 'ค้างรับ (คนอื่นยืมเรา)'], ['payable', 'ค้างจ่าย (เรายืมเขา)']].forEach((p) => {
        const o = el('option', '', p[1]);
        o.value = p[0];
        sel.appendChild(o);
      });
      sel.value = form.direction;
      sel.addEventListener('input', () => { form.direction = sel.value; });
      box.appendChild(sel);
      field('person', 'text', 'ชื่อคน');
      field('amount', 'number', 'จำนวนเงิน (บาท)');
      field('note', 'text', 'หมายเหตุ เช่น ค่าข้าว (ไม่บังคับ)');
      field('date', 'date');
      const err = el('div', 'bg-err');
      box.appendChild(err);
      const sv = el('button', 'bg-save', editId ? 'บันทึกการแก้ไข' : 'เพิ่มรายการ');
      sv.type = 'button';
      sv.addEventListener('click', async () => {
        const amount = Number(form.amount);
        if (!form.person.trim()) { err.textContent = 'ใส่ชื่อคน'; return; }
        if (!(amount > 0)) { err.textContent = 'กรอกจำนวนเงินมากกว่า 0'; return; }
        sv.disabled = true;
        try {
          await api('/api/owed/save', { id: editId || undefined, direction: form.direction, person: form.person,
            amount, note: form.note, date: form.date || undefined });
          tab = form.direction;
          form = blank();
          editId = null;
          await load();
          draw();
        } catch (e) {
          err.textContent = e.message === 'too_many' ? 'มีรายการค้างได้สูงสุด 200 รายการ' : 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง';
          sv.disabled = false;
        }
      });
      box.appendChild(sv);
      if (editId) box.appendChild(btn('ยกเลิกการแก้ไข', () => { form = blank(); editId = null; draw(); }));
    }
    draw();
  }

  load();
})();
