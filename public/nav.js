// nav.js: ปุ่ม Back ของมือถือปิดเมนูย่อยทีละชั้น + ปุ่ม 🏠 กลับหน้าหลัก
(function () {
  'use strict';
  var IDS = ['am', 'em', 'cm', 'tm'];
  var SHEETS = ['bg-sheet', 'sm-sheet', 'vc-sheet'];
  var stack = [];
  var skip = 0;
  var home = null;
  var st = document.createElement('style');
  st.textContent = 'html.ov-open #fab,html.ov-open .vc-fab{display:none!important}';
  document.head.appendChild(st);

  try { if (history.state && history.state.ov) history.replaceState(null, ''); } catch (e) { /* ไม่เป็นไร */ }

  function showHome() {
    if (!home) {
      home = document.createElement('button');
      home.type = 'button';
      home.textContent = '🏠';
      home.setAttribute('aria-label', 'หน้าหลัก');
      home.style.cssText = 'position:fixed;left:14px;bottom:calc(14px + env(safe-area-inset-bottom));width:46px;height:46px;border-radius:50%;'
        + 'z-index:100000;font-size:20px;cursor:pointer;background:var(--card,#fff);color:var(--tx,#000);border:1px solid var(--line,#ccc);box-shadow:0 6px 18px #0000002e';
      home.addEventListener('click', goHome);
      document.body.appendChild(home);
    }
    home.style.display = 'block';
    document.documentElement.classList.add('ov-open');
  }
  function hideHome() {
    if (home) home.style.display = 'none';
    document.documentElement.classList.remove('ov-open');
  }

  function closeIt(o) {
    try {
      if (o.kind === 'class') {
        var f = window.__closers && window.__closers[o.id];
        if (f) f();
        else { o.el.classList.remove('on'); document.body.style.overflow = ''; }
      } else {
        var btns = [].slice.call(o.el.querySelectorAll('button'));
        var b = btns.filter(function (x) { return /^(✕|×|ปิด)$/.test(x.textContent.trim()); })[0];
        if (b) b.click(); else o.el.remove();
      }
    } catch (e) { /* ไม่เป็นไร */ }
  }

  function opened(el, kind, id) {
    if (stack.some(function (o) { return o.el === el; })) return;
    stack.push({ el: el, kind: kind, id: id });
    history.pushState({ ov: stack.length }, '');
    showHome();
  }

  function closedOutside(el) {
    var i = -1;
    stack.forEach(function (o, k) { if (o.el === el) i = k; });
    if (i < 0) return;
    stack.splice(i, 1);
    skip++;
    history.back();
    if (!stack.length) hideHome();
  }

  window.addEventListener('popstate', function () {
    if (skip > 0) { skip--; return; }
    var top = stack.pop();
    if (top) closeIt(top);
    if (!stack.length) hideHome();
  });

  function goHome() {
    var n = stack.length;
    if (!n) { hideHome(); return; }
    while (stack.length) closeIt(stack.pop());
    skip++;
    history.go(-n);
    hideHome();
    window.scrollTo(0, 0);
  }

  function watchIds() {
    IDS.forEach(function (id) {
      var e = document.getElementById(id);
      if (!e || e.__nv) return;
      e.__nv = 1;
      new MutationObserver(function () {
        var on = e.classList.contains('on');
        var inS = stack.some(function (o) { return o.el === e; });
        if (on && !inS) opened(e, 'class', id);
        else if (!on && inS) closedOutside(e);
      }).observe(e, { attributes: true, attributeFilter: ['class'] });
    });
  }

  function isSheet(n) {
    return n.nodeType === 1 && SHEETS.some(function (c) { return n.classList.contains(c); });
  }

  new MutationObserver(function (muts) {
    watchIds();
    muts.forEach(function (m) {
      [].forEach.call(m.addedNodes, function (n) { if (isSheet(n)) opened(n, 'sheet', ''); });
      [].forEach.call(m.removedNodes, function (n) { if (isSheet(n)) closedOutside(n); });
    });
  }).observe(document.body, { childList: true });

  watchIds();
})();
