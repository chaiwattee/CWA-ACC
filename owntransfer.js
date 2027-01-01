// owntransfer.js: ตรวจสลิปโอนระหว่างบัญชีตัวเอง (ใช้กับบอท LINE)
const digits = (s) => String(s == null ? '' : s).replace(/\D/g, '');
const DT = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/;
const label = (w) => String(w.nickname || (w.bank + ' ' + w.account_no)).slice(0, 30);

module.exports = function ownTransfer(supabase) {
  async function find(slip) {
    try {
      const amt = Number(slip.amount);
      const dt = String(slip.datetime || '');
      if (!(amt > 0) || !DT.test(dt)) return null;
      const cd = digits(slip.counterparty);
      if (cd.length < 4) return null;
      const { data: ws, error } = await supabase.from('wallets').select('id,bank,account_no,nickname');
      if (error || !ws || !ws.length) return null;
      let me = ws.filter((w) => w.account_no === slip.account_no);
      if (me.length > 1) me = me.filter((w) => w.bank === slip.bank);
      const others = ws.filter((w) => /^\d{4}$/.test(w.account_no) && w.account_no !== slip.account_no && w.account_no === cd.slice(-4));
      if (me.length !== 1 || others.length !== 1) return null;
      const out = slip.type === 'income';
      return { from: out ? others[0] : me[0], to: out ? me[0] : others[0] };
    } catch (e) {
      console.error('ตรวจโอนระหว่างบัญชีไม่สำเร็จ:', e.message);
      return null;
    }
  }

  function prompt(slip, own) {
    const btn = (lb, data, shown) => ({ type: 'action', action: { type: 'postback', label: lb, data, displayText: shown } });
    const dt = encodeURIComponent(slip.datetime);
    return {
      type: 'text',
      text: 'สลิปนี้ดูเหมือนโอนระหว่างบัญชีของคุณ\n' + label(own.from) + ' → ' + label(own.to) + '\nจำนวน ' + slip.amount
        + ' บาท\nบันทึกเป็นการโอน (ไม่นับเป็นรายรับ/รายจ่าย) ใช่ไหม',
      quickReply: { items: [
        btn('🔁 บันทึกเป็นโอน', 'tr=1&f=' + own.from.id + '&t=' + own.to.id + '&amt=' + Number(slip.amount) + '&dt=' + dt, 'บันทึกเป็นการโอน'),
        btn('ไม่ใช่ เลือกหมวด', 'tr=no&amt=' + Number(slip.amount) + '&type=' + slip.type + '&acc=' + slip.account_no + '&bank=' + encodeURIComponent(slip.bank || '') + '&dt=' + dt, 'ไม่ใช่ เลือกหมวด'),
      ] },
    };
  }

  async function handle(params, event, client, buildQR) {
    const tr = params.get('tr');
    if (!tr) return false;
    const reply = (text, extra) => client.replyMessage({ replyToken: event.replyToken, messages: [Object.assign({ type: 'text', text }, extra || {})] });
    try {
      if (tr === 'no') {
        const slip = { amount: params.get('amt'), type: params.get('type'), account_no: params.get('acc'), bank: params.get('bank') || '', datetime: params.get('dt') };
        await reply('เลือกหมวดหมู่ของรายการนี้', { quickReply: buildQR(slip) });
        return true;
      }
      const f = Number(params.get('f')), t = Number(params.get('t')), amt = Number(params.get('amt'));
      const dt = params.get('dt') || '';
      if (tr !== '1' || !Number.isInteger(f) || !Number.isInteger(t) || f < 1 || t < 1 || f === t || !(amt > 0) || !DT.test(dt)) {
        await reply('ข้อมูลไม่ถูกต้อง ลองส่งสลิปใหม่อีกครั้ง');
        return true;
      }
      const { data: dup } = await supabase.from('transfers').select('id')
        .eq('from_wallet', f).eq('to_wallet', t).eq('amount', amt).eq('transfer_datetime', dt).limit(1);
      if (dup && dup.length) { await reply('รายการโอนนี้ถูกบันทึกไปแล้ว'); return true; }
      const { error } = await supabase.from('transfers').insert({ from_wallet: f, to_wallet: t, amount: amt, note: 'จากสลิป LINE', transfer_datetime: dt });
      if (error) throw error;
      await reply('บันทึกการโอนแล้ว ✓ ยอดสองบัญชีจะปรับในการ์ดกระเป๋า');
    } catch (e) {
      console.error('บันทึกโอนจากสลิปไม่สำเร็จ:', e.message);
      await reply('บันทึกไม่สำเร็จ ลองใหม่อีกครั้งได้ไหม').catch(() => {});
    }
    return true;
  }

  return { find, prompt, handle };
};
