// theme.js: จุดสีตามแบรนด์ธนาคาร (window.__bankDot)
(function () {
  'use strict';
  var MAP = [
    [['ไทยพาณิชย์', 'scb'], '#4e2e7f'],
    [['กสิกร', 'kbank', 'kasikorn'], '#138f2d'],
    [['กรุงเทพ', 'bbl', 'bangkok bank'], '#1e4598'],
    [['กรุงไทย', 'ktb', 'krungthai'], '#1ba5e0'],
    [['ทหารไทย', 'ธนชาต', 'ttb', 'tmb'], '#f26b21'],
    [['กรุงศรี', 'krungsri'], '#fec43b'],
    [['ออมสิน', 'gsb'], '#eb198d'],
    [['ธ.ก.ส', 'ธกส', 'baac'], '#3c8d3a'],
    [['ยูโอบี', 'uob'], '#0b3979'],
    [['ซีไอเอ็มบี', 'cimb'], '#7e2f36'],
    [['อาคารสงเคราะห์', 'ghb'], '#f57d20'],
    [['เกียรตินาคิน', 'kkp'], '#1c4f9c'],
    [['ทิสโก้', 'tisco'], '#1b3c8b'],
    [['truemoney', 'ทรูมันนี่'], '#ff7a00'],
  ];
  function color(bank) {
    var b = String(bank || '').toLowerCase();
    for (var i = 0; i < MAP.length; i++) {
      for (var j = 0; j < MAP[i][0].length; j++) {
        if (b.indexOf(MAP[i][0][j]) >= 0) return MAP[i][1];
      }
    }
    return '';
  }
  window.__bankColor = color;
  window.__bankDot = function (bank) {
    var d = document.createElement('i');
    d.className = 'bk-dot';
    var c = color(bank);
    if (c) d.style.setProperty('--bank', c); else d.className += ' bk-none';
    return d;
  };
})();
