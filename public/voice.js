// voice.js: พูดเพื่อจด (ใช้ textContent ทั้งหมด)
(function () {
  'use strict';
  var H = { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' };
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function css() {
    var s = document.createElement('style');
    s.textContent = '.vc-fab{position:fixed;left:16px;bottom:16px;width:56px;height:56px;border-radius:50%;border:1px solid currentColor;background:#111;color:#fff;font-size:24px;z-index:900;cursor:pointer}'
      + '.vc-sheet{position:fixed;inset:0;z-index:9999;overflow:auto;padding:16px;box-sizing:border-box}'
      + '.vc-btn{border:1px solid currentColor;background:none;color:inherit;border-radius:10px;padding:10px 14px;font:inherit;cursor:pointer}.vc-btn[disabled]{opacity:.5}'
      + '.vc-row{display:flex;gap:8px;align-items:center;justify-content:space-between;margin:8px 0}'
      + '.vc-in{width:100%;box-sizing:border-box;padding:10px;font:inherit;border-radius:8px;border:1px solid #888;background:transparent;color:inherit}'
      + '.vc-sub{opacity:.75;font-size:13px;margin:6px 0}.vc-lb{display:block;margin:10px 0 4px;font-size:13px;opacity:.8}';
    document.head.appendChild(s);
  }
  function call(method, u, body) {
    var o = { method: method, credentials: 'same-origin', headers: method === 'GET' ? { 'X-Requested-With': 'fetch' } : H };
    if (body) o.body = JSON.stringify(body);
    return fetch(u, o).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); });
  }
  function nowBkk() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 16); }
  function field(parent, label, node) {
    parent.appendChild(el('label', 'vc-lb', label));
    node.className = 'vc-in';
    parent.appendChild(node);
    return node;
  }
  function opt(sel, value, text) {
    var o = document.createElement('option');
    o.value = value; o.textContent = text;
    sel.appendChild(o);
    return o;
  }

  function openSheet() {
    var cs = getComputedStyle(document.body);
    var sheet = el('div', 'vc-sheet');
    sheet.style.background = cs.backgroundColor; sheet.style.color = cs.color;
    var head = el('div', 'vc-row');
    head.appendChild(el('strong', '', 'พูดเพื่อจด'));
    var close = el('button', 'vc-btn', '✕');
    head.appendChild(close);
    var ta = el('textarea');
    ta.rows = 2; ta.placeholder = 'พูด หรือพิมพ์ เช่น "ข้าวมันไก่ 60 บาท"';
    var status = el('div', 'vc-sub');
    var btns = el('div', 'vc-row');
    var bMic = el('button', 'vc-btn', '🎤 พูด');
    var bParse = el('button', 'vc-btn', 'แยกรายการ');
    btns.appendChild(bMic); btns.appendChild(bParse);
    var form = el('div'); form.style.display = 'none';
    sheet.appendChild(head); sheet.appendChild(ta); sheet.appendChild(btns); sheet.appendChild(status); sheet.appendChild(form);
    document.body.appendChild(sheet);
    ta.className = 'vc-in';

    var cats = [], accts = [], rec = null, gotErr = false;
    call('GET', '/api/categories').then(function (r) { if (r.ok && r.j.categories) cats = r.j.categories; });
    call('GET', '/api/accounts').then(function (r) {
      if (!r.ok) return;
      accts = Array.isArray(r.j) ? r.j : (r.j.accounts || []);
    });

    function listen() {
      if (!SR) { status.textContent = 'เบราว์เซอร์นี้ไม่รองรับการพูด พิมพ์ข้อความแล้วกด "แยกรายการ" ได้'; return; }
      gotErr = false; rec = new SR();
      rec.lang = 'th-TH'; rec.interimResults = true; rec.continuous = false;
      rec.onresult = function (e) {
        var t = '';
        for (var i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
        ta.value = t;
      };
      rec.onerror = function (e) {
        gotErr = true;
        status.textContent = e.error === 'not-allowed' ? 'ไม่ได้รับอนุญาตให้ใช้ไมโครโฟน' : 'ฟังไม่สำเร็จ ลองพูดใหม่หรือพิมพ์แทน';
      };
      rec.onend = function () {
        bMic.textContent = '🎤 พูด';
        if (!gotErr && ta.value.trim()) parse();
        else if (!gotErr) status.textContent = 'ไม่ได้ยินเสียง ลองใหม่';
      };
      bMic.textContent = '⏹ หยุด'; status.textContent = 'กำลังฟัง... พูดได้เลย';
      try { rec.start(); } catch (e) { status.textContent = 'เริ่มฟังไม่ได้ ลองใหม่'; }
    }

    function parse() {
      var text = ta.value.trim();
      if (!text) { status.textContent = 'ยังไม่มีข้อความ'; return; }
      status.textContent = 'AI กำลังแยกรายการ...'; bParse.disabled = true;
      call('POST', '/api/voice/parse', { text: text, categories: cats.slice(0, 60) }).then(function (r) {
        bParse.disabled = false;
        if (r.status === 401) { status.textContent = 'กรุณาเข้าสู่ระบบใหม่'; return; }
        if (!r.ok) { status.textContent = r.j && r.j.error === 'wait' ? 'รอสักครู่แล้วลองใหม่' : 'แยกรายการไม่สำเร็จ แก้ข้อความแล้วลองใหม่'; return; }
        status.textContent = 'ตรวจรายการด้านล่าง แก้ได้ แล้วกดบันทึก';
        showForm(r.j);
      }).catch(function () { bParse.disabled = false; status.textContent = 'เชื่อมต่อไม่ได้'; });
    }

    function showForm(p) {
      form.textContent = ''; form.style.display = 'block';
      var type = field(form, 'ประเภท', el('select'));
      opt(type, 'expense', 'รายจ่าย'); opt(type, 'income', 'รายรับ'); type.value = p.type;
      var amt = field(form, 'จำนวนเงิน (บาท)', el('input'));
      amt.type = 'number'; amt.step = '0.01'; amt.inputMode = 'decimal'; amt.value = p.amount || '';
      var cat = field(form, 'หมวด', el('select'));
      var list = cats.slice();
      if (p.category && list.indexOf(p.category) < 0) list.unshift(p.category);
      if (list.indexOf('อื่นๆ') < 0) list.push('อื่นๆ');
      list.forEach(function (c) { opt(cat, c, c); });
      cat.value = p.category || 'อื่นๆ';
      var who = field(form, 'รายละเอียด', el('input'));
      who.maxLength = 100; who.value = p.counterparty || '';
      var acc = field(form, 'บัญชี', el('select'));
      opt(acc, '', 'ไม่ระบุบัญชี');
      accts.forEach(function (a, i) { opt(acc, String(i), a.label || (a.bank + ' · ' + a.account)); });
      var when = field(form, 'วันเวลา', el('input'));
      when.type = 'datetime-local';
      when.value = (p.date ? p.date + 'T' + nowBkk().slice(11) : nowBkk());
      var save = el('button', 'vc-btn', 'บันทึก'); save.style.marginTop = '14px';
      var msg = el('div', 'vc-sub');
      form.appendChild(save); form.appendChild(msg);
      save.onclick = function () {
        var a = Number(amt.value);
        if (!(a > 0)) { msg.textContent = 'กรุณาใส่จำนวนเงิน'; return; }
        var body = { type: type.value, amount: a, category: cat.value, counterparty: who.value.trim(), transaction_datetime: when.value };
        if (acc.value !== '') { var x = accts[Number(acc.value)]; if (x) { body.bank = x.bank; body.account_no = x.account; } }
        save.disabled = true; msg.textContent = 'กำลังบันทึก...';
        call('POST', '/api/transactions', body).then(function (r) {
          if (!r.ok) { save.disabled = false; msg.textContent = r.status === 401 ? 'กรุณาเข้าสู่ระบบใหม่' : 'บันทึกไม่สำเร็จ ตรวจข้อมูลแล้วลองใหม่'; return; }
          msg.textContent = 'บันทึกแล้ว ✓';
          setTimeout(function () { location.reload(); }, 600);
        }).catch(function () { save.disabled = false; msg.textContent = 'เชื่อมต่อไม่ได้'; });
      };
    }

    bMic.onclick = function () { if (rec && bMic.textContent.indexOf('หยุด') >= 0) { try { rec.stop(); } catch (e) {} } else listen(); };
    bParse.onclick = parse;
    close.onclick = function () { try { if (rec) rec.abort(); } catch (e) {} sheet.remove(); };
  }

  function start() {
    css();
    var fab = el('button', 'vc-fab', '🎤');
    fab.setAttribute('aria-label', 'พูดเพื่อจด');
    fab.onclick = openSheet;
    document.body.appendChild(fab);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
