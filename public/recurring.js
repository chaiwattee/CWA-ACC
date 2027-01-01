// recurring.js: การ์ดรายการประจำ + หน้าจัดการ (ใช้สไตล์ .bg-* ร่วมกับ budget.js)
(function () {
  const main = document.querySelector('main');
  if (!main) return;
  const MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const fmt = (n) => Number(n).toLocaleString('th-TH', { maximumFractionDigits: 2 });
  const dm = (iso) => { const d = new Date(iso + 'T00:00:00Z'); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; };
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };
  const sign = (i) => (i.type === 'income' ? '+' : '-') + '฿' + fmt(i.amount);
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

  let ITEMS = [];
  const card = el('section', 'bg-card');
  const bc = document.querySelector('.bg-card');
  if (bc) bc.after(card); else main.insertBefore(card, main.children.length > 1 ? main.children[1] : null);

  function drawCard() {
    clear(card);
    const h = el('div', 'bg-h');
    h.appendChild(el('span', '', 'รายการประจำ'));
    const open = el('button', 'bg-btn', ITEMS.length ? 'จัดการ' : '+ เพิ่ม');
    open.type = 'button';
    open.addEventListener('click', openSheet);
    h.appendChild(open);
    card.appendChild(h);
    if (!ITEMS.length) {
      card.appendChild(el('div', 'bg-sub', 'ตั้งค่าเช่า ค่าเน็ต ฯลฯ ให้ลงรายการทุกเดือนโดยอัตโนมัติ'));
      return;
    }
    ITEMS.filter((i) => i.due && i.mode === 'confirm').forEach((i) => {
      const r = el('div', 'bg-row');
      const top = el('div', 'bg-top');
      top.appendChild(el('span', '', i.name + ' · ถึงกำหนดแล้ว'));
      top.appendChild(el('span', '', sign(i)));
      r.appendChild(top);
      const b = el('button', 'bg-btn', 'ลงรายการ');
      b.type = 'button';
      b.style.marginTop = '6px';
      b.addEventListener('click', async () => {
        b.disabled = true;
        try { await api('/api/recurring/post', { id: i.id }); location.reload(); } catch (e) { location.reload(); }
      });
      r.appendChild(b);
      card.appendChild(r);
    });
    const next = ITEMS.filter((i) => i.active && !(i.due && i.mode === 'confirm'))
      .sort((a, b) => (a.nextDate < b.nextDate ? -1 : 1))[0];
    if (next) card.appendChild(el('div', 'bg-sub', 'ถัดไป: ' + next.name + ' · ' + dm(next.nextDate) + ' · ' + sign(next)));
  }

  async function load() {
    try { ITEMS = (await api('/api/recurring')).items || []; } catch (e) { ITEMS = []; }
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
    const blank = () => ({ name: '', type: 'expense', amount: '', category: '', day: '', mode: 'confirm' });
    let form = blank();
    let editId = null;
    let sug = null;
    function close() { sheet.remove(); load(); }
    async function act(url, body) {
      try { await api(url, body); await load(); } catch (e) { /* แสดงรายการเดิม */ }
      draw();
    }
    function btn(text, fn, cls) {
      const b = el('button', cls || 'bg-btn', text);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    }
    function itemRow(i) {
      const r = el('div', 'bg-row');
      const top = el('div', 'bg-top');
      top.appendChild(el('span', '', i.name + (i.active ? '' : ' (พักไว้)')));
      top.appendChild(el('span', '', sign(i)));
      r.appendChild(top);
      r.appendChild(el('div', 'bg-sub', 'ทุกวันที่ ' + i.day + ' · ' + (i.mode === 'auto' ? 'อัตโนมัติ' : 'ถามก่อน') +
        (i.category ? ' · ' + i.category : '') + ' · ถัดไป ' + dm(i.nextDate)));
      const a = el('div');
      a.style.cssText = 'display:flex;gap:8px;margin-top:6px;align-items:center';
      a.appendChild(btn('แก้ไข', () => {
        editId = i.id;
        form = { name: i.name, type: i.type, amount: i.amount, category: i.category || '', day: i.day, mode: i.mode };
        draw();
      }));
      a.appendChild(btn(i.active ? 'พัก' : 'เปิดใช้', () => act('/api/recurring/active', { id: i.id, active: !i.active })));
      const d = btn('ลบ', () => {
        if (d.dataset.armed) { act('/api/recurring/delete', { id: i.id }); return; }
        d.dataset.armed = '1';
        d.textContent = 'แตะอีกครั้งเพื่อยืนยันลบ';
      }, 'bg-del');
      a.appendChild(d);
      r.appendChild(a);
      return r;
    }
    function field(node, key) {
      node.classList.add('bg-in');
      node.value = form[key];
      node.addEventListener('input', () => { form[key] = node.value; });
      box.appendChild(node);
      return node;
    }
    function sel(key, opts) {
      const s = el('select');
      opts.forEach((o) => { const x = el('option', '', o[1]); x.value = o[0]; s.appendChild(x); });
      return field(s, key);
    }
    function draw() {
      clear(box);
      const h = el('div', 'bg-h');
      h.appendChild(el('span', '', 'รายการประจำ'));
      h.appendChild(btn('ปิด', close));
      box.appendChild(h);
      ITEMS.forEach((i) => box.appendChild(itemRow(i)));
      if (!ITEMS.length) box.appendChild(el('div', 'bg-sub', 'ยังไม่มีรายการประจำ'));
      box.appendChild(btn('แนะนำจากประวัติ', async () => {
        try { sug = (await api('/api/recurring/suggest')).suggestions || []; } catch (e) { sug = []; }
        draw();
      }));
      if (sug) {
        if (!sug.length) box.appendChild(el('div', 'bg-sub', 'ไม่พบรายการที่ซ้ำกันอย่างน้อย 3 เดือน'));
        sug.forEach((s) => {
          const r = el('div', 'bg-row');
          r.appendChild(el('div', 'bg-top', s.name + ' · ' + sign(s)));
          r.appendChild(el('div', 'bg-sub', 'พบ ' + s.months + ' เดือน · ราววันที่ ' + s.day + (s.category ? ' · ' + s.category : '')));
          r.appendChild(btn('ใช้รายการนี้', () => {
            editId = null;
            form = { name: s.name, type: s.type, amount: s.amount, category: s.category, day: s.day, mode: 'confirm' };
            sug = null;
            draw();
          }));
          box.appendChild(r);
        });
      }
      box.appendChild(el('div', 'bg-h', editId ? 'แก้ไขรายการประจำ' : 'เพิ่มรายการประจำ'));
      const nm = field(el('input'), 'name');
      nm.placeholder = 'ชื่อ เช่น ค่าเช่าห้อง';
      sel('type', [['expense', 'รายจ่าย'], ['income', 'รายรับ']]);
      const am = field(el('input'), 'amount');
      am.type = 'number';
      am.inputMode = 'decimal';
      am.placeholder = 'จำนวนเงิน (บาท)';
      const list = cats.slice();
      if (form.category && list.indexOf(form.category) < 0) list.push(form.category);
      sel('category', [['', '(ไม่ระบุหมวด)']].concat(list.map((c) => [c, c])));
      const dy = field(el('input'), 'day');
      dy.type = 'number';
      dy.inputMode = 'numeric';
      dy.placeholder = 'ทุกวันที่ (1-31)';
      sel('mode', [['confirm', 'ถามก่อน (ขึ้นการ์ดให้กดลงรายการ)'], ['auto', 'อัตโนมัติ (ลงรายการให้เองเมื่อถึงวัน)']]);
      const err = el('div', 'bg-err');
      box.appendChild(err);
      const sv = el('button', 'bg-save', editId ? 'บันทึกการแก้ไข' : 'เพิ่มรายการประจำ');
      sv.type = 'button';
      sv.addEventListener('click', async () => {
        const amount = Number(form.amount);
        const day = Number(form.day);
        if (!form.name.trim()) { err.textContent = 'ใส่ชื่อรายการ'; return; }
        if (!(amount > 0)) { err.textContent = 'กรอกจำนวนเงินมากกว่า 0'; return; }
        if (!Number.isInteger(day) || day < 1 || day > 31) { err.textContent = 'วันที่ต้องเป็น 1-31'; return; }
        sv.disabled = true;
        try {
          await api('/api/recurring/save', { id: editId || undefined, name: form.name, type: form.type, amount,
            category: form.category, day_of_month: day, mode: form.mode });
          form = blank();
          editId = null;
          await load();
          draw();
        } catch (e) {
          err.textContent = e.message === 'too_many' ? 'ตั้งได้สูงสุด 30 รายการ' : 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง';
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
