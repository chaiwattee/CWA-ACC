// wallet.js: การ์ดกระเป๋า/บัญชี + หน้าจัดการ (ใช้สไตล์ .bg-* ร่วมกับ budget.js)
(function () {
  const main = document.querySelector('main');
  if (!main) return;
  const fmt = (n) => Number(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };
  const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' };
  const KIND = { bank: 'บัญชีธนาคาร', cash: 'เงินสด', credit: 'บัตรเครดิต' };
  const color = (p) => (p >= 90 ? '#fb7185' : p >= 60 ? '#fbbf24' : '#34d399');

  async function api(url, body) {
    const opt = body ? { method: 'POST', headers: H, body: JSON.stringify(body) } : {};
    opt.credentials = 'same-origin';
    const r = await fetch(url, opt);
    if (r.status === 401) { location.reload(); throw new Error('401'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'error');
    return d;
  }

  let D = { wallets: [], unconfigured: [], transfers: [], totals: { cash: 0, debt: 0 }, truncated: false };
  const card = el('section', 'bg-card');
  const first = document.querySelector('.bg-card');
  if (first) first.before(card); else main.insertBefore(card, main.children.length > 1 ? main.children[1] : null);

  function walletRow(w) {
    const r = el('div', 'bg-row');
    const top = el('div', 'bg-top');
    const nmEl = el('span', '', w.label);
    if (window.__bankDot && w.bank) nmEl.insertBefore(window.__bankDot(w.bank), nmEl.firstChild);
    top.appendChild(nmEl);
    const credit = w.kind === 'credit';
    const amt = el('span', '', credit ? 'ค้าง ฿' + fmt(w.owed) : '฿' + fmt(w.balance));
    if (!credit && w.balance < 0) amt.style.color = 'var(--r)';
    top.appendChild(amt);
    r.appendChild(top);
    if (credit && w.limit) {
      const track = el('div', 'bg-track');
      const fill = el('div', 'bg-fill');
      fill.style.width = Math.max(0, Math.min(100, w.pct)) + '%';
      fill.style.background = color(w.pct);
      track.appendChild(fill);
      r.appendChild(track);
      r.appendChild(el('div', 'bg-sub', 'ใช้ไป ' + w.pct + '% ของวงเงิน ฿' + fmt(w.limit)));
    } else if (w.nickname && w.kind !== 'cash') {
      r.appendChild(el('div', 'bg-sub', w.bank + ' · ' + w.account));
    }
    return r;
  }

  function drawCard() {
    clear(card);
    const h = el('div', 'bg-h');
    h.appendChild(el('span', '', 'กระเป๋า / บัญชี'));
    const open = el('button', 'bg-btn', D.wallets.length ? 'จัดการ' : '+ ตั้งค่า');
    open.type = 'button';
    open.addEventListener('click', openSheet);
    h.appendChild(open);
    card.appendChild(h);
    if (!D.wallets.length) {
      const n = D.unconfigured.length;
      card.appendChild(el('div', 'bg-sub', n ? 'พบ ' + n + ' บัญชีจากสลิป — กด "ตั้งค่า" เพื่อตั้งชื่อเล่นและยอดเงิน' : 'เพิ่มบัญชีธนาคาร เงินสด หรือบัตรเครดิต เพื่อดูยอดคงเหลือ'));
      return;
    }
    const t = el('div', 'bg-row');
    const top = el('div', 'bg-top');
    top.appendChild(el('span', '', 'เงินรวมในบัญชี'));
    top.appendChild(el('span', '', '฿' + fmt(D.totals.cash)));
    t.appendChild(top);
    if (D.wallets.some((w) => w.kind === 'credit')) {
      t.appendChild(el('div', 'bg-sub', 'ค้างบัตรเครดิตรวม ฿' + fmt(D.totals.debt)));
    }
    card.appendChild(t);
    D.wallets.forEach((w) => card.appendChild(walletRow(w)));
    if (D.truncated) card.appendChild(el('div', 'bg-sub', 'ข้อมูลมากเกินไป ยอดอาจไม่ครบทุกรายการ'));
  }

  async function load() {
    try { D = await api('/api/wallets'); } catch (e) { /* ใช้ข้อมูลเดิม */ }
    drawCard();
  }

  function openSheet() {
    const sheet = el('div', 'bg-sheet');
    const box = el('div');
    sheet.appendChild(box);
    document.body.appendChild(sheet);
    let form = null;
    let msg = '';
    const tr = { from: '', to: '', amount: '', note: '' };
    function close() { sheet.remove(); load(); }
    async function act(url, body) {
      msg = '';
      try { await api(url, body); await load(); } catch (e) { msg = e.message === 'has_transfers' ? 'ลบไม่ได้ เพราะมีรายการโอน ลบรายการโอนก่อน' : 'ทำรายการไม่สำเร็จ'; }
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
    function actions(parts) {
      const a = el('div');
      a.style.cssText = 'display:flex;gap:8px;margin-top:6px;align-items:center;flex-wrap:wrap';
      parts.forEach((p) => a.appendChild(p));
      return a;
    }
    function startForm(kind, pre) {
      form = Object.assign({ id: null, kind, bank: '', account: '', nickname: '', balance: '', limit: '' }, pre || {});
      draw();
    }
    function field(obj, key, type, ph, ro) {
      const n = el('input', 'bg-in');
      n.type = type;
      n.placeholder = ph;
      if (type === 'number') n.inputMode = 'decimal';
      if (ro) n.readOnly = true;
      n.value = obj[key];
      n.addEventListener('input', () => { obj[key] = n.value; });
      box.appendChild(n);
    }
    function select(obj, key, opts, redraw) {
      const s = el('select', 'bg-in');
      opts.forEach((o) => { const x = el('option', '', o[1]); x.value = String(o[0]); s.appendChild(x); });
      s.value = String(obj[key]);
      s.addEventListener('change', () => { obj[key] = s.value; if (redraw) draw(); });
      box.appendChild(s);
    }
    function walletItem(w) {
      const r = walletRow(w);
      r.appendChild(actions([
        btn('แก้ไข', () => startForm(w.kind, { id: w.id, bank: w.bank, account: w.account, nickname: w.nickname, limit: w.limit == null ? '' : w.limit })),
        armed('ลบ', 'แตะอีกครั้งเพื่อยืนยันลบ', () => act('/api/wallets/delete', { id: w.id }), 'bg-del'),
      ]));
      return r;
    }
    function formBlock() {
      box.appendChild(el('div', 'bg-h', form.id ? 'แก้ไข: ' + (form.nickname || form.bank) : 'เพิ่ม' + KIND[form.kind]));
      if (!form.id) select(form, 'kind', [['bank', KIND.bank], ['cash', KIND.cash], ['credit', KIND.credit]], true);
      if (form.kind !== 'cash') {
        field(form, 'bank', 'text', 'ธนาคาร เช่น KBANK', !!form.id);
        field(form, 'account', 'text', 'เลขบัญชี / 4 ตัวท้ายบัตร', !!form.id);
      }
      field(form, 'nickname', 'text', 'ชื่อเล่น เช่น กสิกรหลัก (ไม่บังคับ)');
      const cr = form.kind === 'credit';
      field(form, 'balance', 'number', (cr ? 'ยอดค้างบัตรตอนนี้ (บาท)' : 'ยอดเงินตอนนี้ (บาท)') + (form.id ? ' — เว้นว่าง = ไม่เปลี่ยน' : ''));
      if (cr) field(form, 'limit', 'number', 'วงเงินบัตร (บาท)');
      const err = el('div', 'bg-err');
      box.appendChild(err);
      const sv = el('button', 'bg-save', form.id ? 'บันทึกการแก้ไข' : 'เพิ่ม');
      sv.type = 'button';
      sv.addEventListener('click', async () => {
        if (form.kind !== 'cash' && (!form.bank.trim() || !form.account.trim())) { err.textContent = 'ใส่ธนาคารและเลขบัญชี'; return; }
        sv.disabled = true;
        try {
          await api('/api/wallets/save', { id: form.id || undefined, kind: form.kind, bank: form.bank, account: form.account,
            nickname: form.nickname, balance_now: form.balance, credit_limit: form.limit });
          form = null;
          await load();
          draw();
        } catch (e) {
          err.textContent = e.message === 'exists' ? 'มีบัญชีนี้อยู่แล้ว' : e.message === 'too_many' ? 'ตั้งได้สูงสุด 30 บัญชี' : 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง';
          sv.disabled = false;
        }
      });
      box.appendChild(sv);
      box.appendChild(btn('ยกเลิก', () => { form = null; draw(); }));
    }

    function transferBlock() {
      box.appendChild(el('div', 'bg-h', 'โอนระหว่างบัญชี / จ่ายบิลบัตรเครดิต'));
      box.appendChild(el('div', 'bg-sub', 'ไม่นับเป็นรายรับ/รายจ่าย — แค่ย้ายยอดระหว่างบัญชี'));
      const opts = D.wallets.map((w) => [w.id, w.label]);
      if (!tr.from) tr.from = String(opts[0][0]);
      if (!tr.to) tr.to = String(opts[1][0]);
      box.appendChild(el('div', 'bg-sub', 'จาก'));
      select(tr, 'from', opts);
      box.appendChild(el('div', 'bg-sub', 'ไป'));
      select(tr, 'to', opts);
      field(tr, 'amount', 'number', 'จำนวนเงิน (บาท)');
      field(tr, 'note', 'text', 'หมายเหตุ (ไม่บังคับ)');
      const err = el('div', 'bg-err');
      box.appendChild(err);
      const sv = el('button', 'bg-save', 'โอน');
      sv.type = 'button';
      sv.addEventListener('click', async () => {
        if (tr.from === tr.to) { err.textContent = 'เลือกบัญชีต้นทางและปลายทางให้ต่างกัน'; return; }
        if (!(Number(tr.amount) > 0)) { err.textContent = 'กรอกจำนวนเงินมากกว่า 0'; return; }
        sv.disabled = true;
        try {
          await api('/api/transfers/save', { from: Number(tr.from), to: Number(tr.to), amount: Number(tr.amount), note: tr.note });
          tr.amount = '';
          tr.note = '';
          await load();
          draw();
        } catch (e) {
          err.textContent = 'โอนไม่สำเร็จ ลองใหม่อีกครั้ง';
          sv.disabled = false;
        }
      });
      box.appendChild(sv);
    }

    function draw() {
      clear(box);
      const h = el('div', 'bg-h');
      h.appendChild(el('span', '', 'กระเป๋า / บัญชี'));
      h.appendChild(btn('ปิด', close));
      box.appendChild(h);
      if (msg) box.appendChild(el('div', 'bg-err', msg));
      if (form) { formBlock(); return; }
      D.wallets.forEach((w) => box.appendChild(walletItem(w)));
      box.appendChild(actions([
        btn('+ บัญชีธนาคาร', () => startForm('bank')),
        btn('+ เงินสด', () => startForm('cash')),
        btn('+ บัตรเครดิต', () => startForm('credit')),
      ]));
      if (D.unconfigured.length) {
        box.appendChild(el('div', 'bg-h', 'บัญชีที่พบจากสลิป (ยังไม่ได้ตั้งค่า)'));
        D.unconfigured.forEach((u) => {
          const r = el('div', 'bg-row');
          const tp = el('div', 'bg-top');
          const tn = el('span', '', u.bank + ' · ' + u.account);
          if (window.__bankDot) tn.insertBefore(window.__bankDot(u.bank), tn.firstChild);
          tp.appendChild(tn);
          r.appendChild(tp);
          r.appendChild(el('div', 'bg-sub', u.count + ' รายการ'));
          r.appendChild(actions([btn('ตั้งค่า', () => startForm('bank', { bank: u.bank, account: u.account }))]));
          box.appendChild(r);
        });
      }
      if (D.wallets.length > 1) transferBlock();
      if (D.transfers.length) {
        box.appendChild(el('div', 'bg-h', 'รายการโอนล่าสุด'));
        D.transfers.forEach((t) => {
          const r = el('div', 'bg-row');
          const top = el('div', 'bg-top');
          top.appendChild(el('span', '', t.from + ' → ' + t.to));
          top.appendChild(el('span', '', '฿' + fmt(t.amount)));
          r.appendChild(top);
          r.appendChild(el('div', 'bg-sub', String(t.datetime).slice(0, 16).replace('T', ' ') + (t.note ? ' · ' + t.note : '')));
          r.appendChild(actions([armed('ลบ', 'แตะอีกครั้งเพื่อยืนยันลบ', () => act('/api/transfers/delete', { id: t.id }), 'bg-del')]));
          box.appendChild(r);
        });
      }
    }
    draw();
  }

  load();
})();
