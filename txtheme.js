// txtheme.js: ไฟล์ธีม (ไม่มีข้อมูลลับ จึงไม่ต้องล็อกอิน)
const path = require('path');

module.exports = function mountTheme(app) {
  [['theme.css', 'text/css'], ['theme.js', 'application/javascript'], ['nav.js', 'application/javascript']].forEach(([f, t]) => {
    app.get('/' + f, (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.type(t);
      res.sendFile(path.join(__dirname, 'public', f));
    });
  });
};
