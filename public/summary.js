// summary.js: การ์ดสรุปรายเดือนด้วย AI (ใช้ textContent ทั้งหมด)
(function () {
  'use strict';
  var H = { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function css() {
    var s = document.createElement('style');
    s.textContent = '.sm-btn{border:1px solid currentColor;background:none;color:inherit;border-radius:10px;padding:8px 14px;font:inherit;cursor:pointer}'
      + '.sm-btn[disabled]{opacity:.5}.sm-row{display:flex;gap:8px;align-items:center;justify-content:space-between}'
      + '.sm-sub{opacity:.7;font-size:13px;margin-top:4px}'
      + '.sm-sheet{position:fixed;inset:0;z-index:9999;overflow:auto;padding:16px;box-sizing:border-box}'
      + '.sm-body{white-space:pre-wrap;line-height:1.65;margin:14px 0;font-size:15px}'
      + '.sm-tabs{display:flex;gap:8px;margin:12px 0}.sm-tabs .on{font-weight:700;text-decoration:underline}';
    document.head.appendChild(s);
  }
  function getJSON(u) {
    return fetch(u, { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); });
  }
  function postJSON(u, body) {
    return fetch(u, { method: 'POST', credentials: 'same-origin', headers: H, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); });
  }
  function errText(r) {
    var e = r.j && r.j.error;
    if (r.status === 401) return 'กรุณาเข้าสู่ระบบใหม่';
    if (e === 'no_data') return 'ช่วงนี้ยังไม่มีรายการให้สรุป';
    if (e === 'wait') return 'กำลังทำงานอยู่ รอสักครู่แล้วลองใหม่';
    return 'สร้างสรุปไม่สำเร็จ ลองใหม่อีกครั้ง';
  }
  function fmt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' });
  }

  function openSheet(onChange) {
    var cs = getComputedStyle(document.body);
    var sheet = el('div', 'sm-sheet');
    sheet.style.background = cs.backgroundColor;
    sheet.style.color = cs.color;
    var head = el('div', 'sm-row');
    head.appendChild(el('strong', '', 'สรุปรายเดือน (AI)'));
    var close = el('button', 'sm-btn', '✕');
    head.appendChild(close);
    var tabs = el('div', 'sm-tabs');
    var tNow = el('button', 'sm-btn on', 'รอบนี้');
    var tPrev = el('button', 'sm-btn', 'รอบก่อน');
    tabs.appendChild(tNow); tabs.appendChild(tPrev);
    var range = el('div', 'sm-sub');
    var body = el('div', 'sm-body');
    var msg = el('div', 'sm-sub');
    var gen = el('button', 'sm-btn', 'สร้างสรุป');
    sheet.appendChild(head); sheet.appendChild(tabs); sheet.appendChild(range);
    sheet.appendChild(body); sheet.appendChild(gen); sheet.appendChild(msg);
    document.body.appendChild(sheet);
    var off = 0;

    function load() {
      body.textContent = 'กำลังโหลด...'; msg.textContent = ''; gen.disabled = true;
      tNow.className = 'sm-btn' + (off === 0 ? ' on' : '');
      tPrev.className = 'sm-btn' + (off === -1 ? ' on' : '');
      var mine = off;
      getJSON('/api/aisum?offset=' + off).then(function (r) {
        if (mine !== off) return;
        if (!r.ok) { body.textContent = ''; msg.textContent = errText(r); gen.disabled = false; return; }
        range.textContent = 'รอบ ' + r.j.startDate + ' ถึง ' + r.j.endDate;
        body.textContent = r.j.content || 'ยังไม่มีสรุปของรอบนี้ กด "สร้างสรุป" ได้เลย';
        msg.textContent = r.j.created_at ? 'สร้างเมื่อ ' + fmt(r.j.created_at) : '';
        gen.textContent = r.j.content ? 'สร้างใหม่' : 'สร้างสรุป';
        gen.disabled = false;
      }).catch(function () { body.textContent = ''; msg.textContent = 'เชื่อมต่อไม่ได้'; gen.disabled = false; });
    }
    gen.onclick = function () {
      var mine = off;
      gen.disabled = true; msg.textContent = 'AI กำลังสรุป รอประมาณ 10-20 วินาที...';
      postJSON('/api/aisum/generate', { offset: off }).then(function (r) {
        if (mine !== off) return;
        if (!r.ok) { msg.textContent = errText(r); gen.disabled = false; return; }
        onChange();
        load();
      }).catch(function () { msg.textContent = 'เชื่อมต่อไม่ได้'; gen.disabled = false; });
    };
    tNow.onclick = function () { off = 0; load(); };
    tPrev.onclick = function () { off = -1; load(); };
    close.onclick = function () { sheet.remove(); };
    load();
  }

  function build() {
    var card = el('section', 'bg-card');
    var row = el('div', 'sm-row');
    var left = el('div');
    left.appendChild(el('strong', '', 'สรุปรายเดือน (AI)'));
    var sub = el('div', 'sm-sub', 'กำลังโหลด...');
    left.appendChild(sub);
    var open = el('button', 'sm-btn', 'ดูสรุป');
    row.appendChild(left); row.appendChild(open);
    card.appendChild(row);
    function refresh() {
      getJSON('/api/aisum?offset=0').then(function (r) {
        if (!r.ok) { sub.textContent = ''; return; }
        var c = r.j.content;
        sub.textContent = c ? c.split('\n').filter(function (x) { return x.trim(); }).slice(0, 2).join(' ').slice(0, 90) + '…'
          : 'ยังไม่ได้สรุปรอบนี้ กด "ดูสรุป" เพื่อให้ AI สรุป';
      }).catch(function () { sub.textContent = ''; });
    }
    open.onclick = function () { openSheet(refresh); };
    refresh();
    return card;
  }

  function place(card, tries) {
    var main = document.querySelector('main');
    if (!main) { if (tries < 10) setTimeout(function () { place(card, tries + 1); }, 300); return; }
    var cards = main.querySelectorAll('.bg-card');
    if (cards.length) {
      var last = cards[cards.length - 1];
      last.parentNode.insertBefore(card, last.nextSibling);
    } else if (tries < 6) {
      setTimeout(function () { place(card, tries + 1); }, 400);
    } else {
      main.insertBefore(card, main.children[1] || null);
    }
  }

  function start() { css(); place(build(), 0); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
