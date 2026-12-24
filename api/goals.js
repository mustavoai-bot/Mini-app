// Maqsadlar (jamg'arma rejalari): nomi, kerakli summa, yig'ilgan summa va muddat.
const L = require('./_lib');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function money(v, allowZero) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 1e15 || (!allowZero && n === 0)) throw L.httpError(400, "Summa noto'g'ri.");
  return n;
}

function clean(g) {
  const name = L.str(g.name, 80);
  if (!name) throw L.httpError(400, 'Maqsad nomini kiriting.');
  const deadline = g.deadline ? String(g.deadline) : null;
  if (deadline && (!DATE_RE.test(deadline) || isNaN(Date.parse(deadline)))) throw L.httpError(400, "Sana noto'g'ri.");
  return { name, target: money(g.target), saved: money(g.saved || 0, true), deadline };
}

function out(r) {
  return { id: r.id, name: r.name, target: Number(r.target), saved: Number(r.saved), deadline: L.dateStr(r.deadline) };
}

module.exports = L.handler(async (req) => {
  const sql = await L.db();
  const u = await L.activeUser(req, sql);

  if (req.method === 'GET') {
    const rows = await sql`SELECT * FROM goals WHERE user_id = ${u.id} ORDER BY created_at ASC, id ASC LIMIT 500`;
    return { items: rows.map(out) };
  }

  if (req.method === 'POST') {
    const b = L.body(req);

    if (b.action === 'import') {
      const items = Array.isArray(b.items) ? b.items.slice(0, 500).map(clean) : [];
      for (const g of items) {
        await sql`INSERT INTO goals (user_id, name, target, saved, deadline) VALUES (${u.id}, ${g.name}, ${g.target}, ${g.saved}, ${g.deadline})`;
      }
      return { imported: items.length };
    }

    // Maqsadga pul qo'shish (manfiy bo'lsa, ayirish); yig'ilgan summa noldan kam bo'lmaydi.
    if (b.action === 'deposit') {
      const amount = Math.round(Number(b.amount));
      if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1e15) throw L.httpError(400, "Summa noto'g'ri.");
      const rows = await sql`UPDATE goals SET saved = GREATEST(0, saved + ${amount})
        WHERE id = ${Number(b.id)} AND user_id = ${u.id} RETURNING *`;
      if (!rows.length) throw L.httpError(404, 'Maqsad topilmadi.');
      return { item: out(rows[0]) };
    }

    // Maqsadni tahrirlash: nomi, kerakli summa va muddat (yig'ilgan summa o'zgarmaydi)
    if (b.action === 'update') {
      const g = clean(b);
      const rows = await sql`UPDATE goals SET name = ${g.name}, target = ${g.target}, deadline = ${g.deadline}
        WHERE id = ${Number(b.id)} AND user_id = ${u.id} RETURNING *`;
      if (!rows.length) throw L.httpError(404, 'Maqsad topilmadi.');
      return { item: out(rows[0]) };
    }
    const g = clean(b);
    const rows = await sql`INSERT INTO goals (user_id, name, target, saved, deadline)
      VALUES (${u.id}, ${g.name}, ${g.target}, ${g.saved}, ${g.deadline}) RETURNING *`;
    return { item: out(rows[0]) };
  }

  if (req.method === 'DELETE') {
    const id = Number(req.query.id);
    if (!id) throw L.httpError(400, "Id ko'rsatilmagan.");
    await sql`DELETE FROM goals WHERE id = ${id} AND user_id = ${u.id}`;
    return { ok: true };
  }

  throw L.httpError(405, "Bu usul qo'llanmaydi.");
});
