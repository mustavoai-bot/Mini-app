// Qarzlar: "to" — menga qarz (menga qarzdorlar), "from" — men qarzman.
const L = require('./_lib');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function clean(d) {
  const name = L.str(d.name, 80);
  const amount = Math.round(Number(d.amount));
  const direction = d.direction === 'from' ? 'from' : d.direction === 'to' ? 'to' : null;
  const date = d.date ? String(d.date) : null;
  if (!name) throw L.httpError(400, 'Shaxs nomini kiriting.');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e15) throw L.httpError(400, "Summa noto'g'ri.");
  if (!direction) throw L.httpError(400, "Qarz turi noto'g'ri.");
  if (date && (!DATE_RE.test(date) || isNaN(Date.parse(date)))) throw L.httpError(400, "Sana noto'g'ri.");
  return { name, amount, direction, date };
}

function out(r) {
  return { id: r.id, name: r.name, amount: Number(r.amount), direction: r.direction, date: L.dateStr(r.date) };
}

module.exports = L.handler(async (req) => {
  const sql = await L.db();
  const u = await L.activeUser(req, sql);

  if (req.method === 'GET') {
    const rows = await sql`SELECT * FROM debts WHERE user_id = ${u.id} ORDER BY created_at DESC, id DESC LIMIT 2000`;
    return { items: rows.map(out) };
  }

  if (req.method === 'POST') {
    const b = L.body(req);
    if (b.action === 'import') {
      const items = Array.isArray(b.items) ? b.items.slice(0, 1000).map(clean) : [];
      for (const d of items) {
        await sql`INSERT INTO debts (user_id, name, amount, direction, date) VALUES (${u.id}, ${d.name}, ${d.amount}, ${d.direction}, ${d.date})`;
      }
      return { imported: items.length };
    }
    // Qarzni tahrirlash
    if (b.action === 'update') {
      const d = clean(b);
      const rows = await sql`UPDATE debts SET name = ${d.name}, amount = ${d.amount}, direction = ${d.direction}, date = ${d.date}
        WHERE id = ${Number(b.id)} AND user_id = ${u.id} RETURNING *`;
      if (!rows.length) throw L.httpError(404, 'Qarz topilmadi.');
      return { item: out(rows[0]) };
    }
    const d = clean(b);
    const rows = await sql`INSERT INTO debts (user_id, name, amount, direction, date)
                           VALUES (${u.id}, ${d.name}, ${d.amount}, ${d.direction}, ${d.date}) RETURNING *`;
    return { item: out(rows[0]) };
  }

  if (req.method === 'DELETE') {
    const id = Number(req.query.id);
    if (!id) throw L.httpError(400, "Id ko'rsatilmagan.");
    await sql`DELETE FROM debts WHERE id = ${id} AND user_id = ${u.id}`;
    return { ok: true };
  }

  throw L.httpError(405, "Bu usul qo'llanmaydi.");
});
