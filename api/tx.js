// Foydalanuvchining daromad va xarajatlari.
const L = require('./_lib');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function clean(t) {
  const type = t.type === 'income' ? 'income' : t.type === 'expense' ? 'expense' : null;
  const amount = Math.round(Number(t.amount));
  const date = String(t.date || '');
  if (!type) throw L.httpError(400, "Turi noto'g'ri.");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e15) throw L.httpError(400, "Summa noto'g'ri.");
  if (!DATE_RE.test(date) || isNaN(Date.parse(date))) throw L.httpError(400, "Sana noto'g'ri.");
  return { type, amount, date, category: L.str(t.category, 40) || 'Boshqa', note: L.str(t.note, 200) };
}

// Postgres DATE maydoni drayverda mahalliy yarim tunga o'giriladi.
// toISOString() vaqt mintaqasi tufayli kunni surib yuborishi mumkin, shuning uchun mahalliy qismlardan yig'amiz.
function dateStr(d) {
  if (typeof d === 'string') return d.slice(0, 10);
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function out(r) {
  return { id: r.id, type: r.type, amount: Number(r.amount), category: r.category, note: r.note, date: dateStr(r.date) };
}

module.exports = L.handler(async (req) => {
  const sql = await L.db();
  const p = L.requireRole(req, 'user');
  const users = await sql`SELECT id, blocked FROM users WHERE id = ${p.uid}`;
  if (!users.length) throw L.httpError(401, 'Hisob topilmadi. Qaytadan kiring.');
  if (users[0].blocked) throw L.httpError(403, 'Hisobingiz administrator tomonidan bloklangan.');
  const uid = p.uid;

  if (req.method === 'GET') {
    const rows = await sql`SELECT * FROM transactions WHERE user_id = ${uid} ORDER BY date DESC, id DESC LIMIT 5000`;
    return { items: rows.map(out) };
  }

  if (req.method === 'POST') {
    const b = L.body(req);
    if (b.action === 'import') {
      const items = Array.isArray(b.items) ? b.items.slice(0, 2000).map(clean) : [];
      for (const t of items) {
        await sql`INSERT INTO transactions (user_id, type, amount, category, date, note)
                  VALUES (${uid}, ${t.type}, ${t.amount}, ${t.category}, ${t.date}, ${t.note})`;
      }
      return { imported: items.length };
    }
    const t = clean(b);
    const rows = await sql`INSERT INTO transactions (user_id, type, amount, category, date, note)
                           VALUES (${uid}, ${t.type}, ${t.amount}, ${t.category}, ${t.date}, ${t.note}) RETURNING *`;
    return { item: out(rows[0]) };
  }

  if (req.method === 'DELETE') {
    const id = Number(req.query.id);
    if (!id) throw L.httpError(400, "Id ko'rsatilmagan.");
    await sql`DELETE FROM transactions WHERE id = ${id} AND user_id = ${uid}`;
    return { ok: true };
  }

  throw L.httpError(405, "Bu usul qo'llanmaydi.");
});
