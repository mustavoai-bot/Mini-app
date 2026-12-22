// Foydalanuvchining daromad va xarajatlari (tranzaksiyalar).
const L = require('./_lib');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function clean(t) {
  const type = t.type === 'income' ? 'income' : t.type === 'expense' ? 'expense' : null;
  const amount = Math.round(Number(t.amount));
  const date = String(t.date || '');
  if (!type) throw L.httpError(400, "Turi noto'g'ri.");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e15) throw L.httpError(400, "Summa noto'g'ri.");
  if (!DATE_RE.test(date) || isNaN(Date.parse(date))) throw L.httpError(400, "Sana noto'g'ri.");
  return {
    type, amount, date,
    name: L.str(t.name, 80),
    category: L.str(t.category, 40) || 'Umumiy',
    note: L.str(t.note, 200),
    project_id: t.project_id ? Number(t.project_id) || null : null,
  };
}

// Loyiha shu foydalanuvchiga tegishli ekanini tekshiradi; aks holda loyihasiz saqlanadi.
async function ownProject(sql, uid, pid) {
  if (!pid) return null;
  const rows = await sql`SELECT id FROM projects WHERE id = ${pid} AND user_id = ${uid}`;
  return rows.length ? pid : null;
}

function out(r) {
  return {
    id: r.id, type: r.type, amount: Number(r.amount), name: r.name || r.note || r.category,
    category: r.category, note: r.note, date: L.dateStr(r.date), project_id: r.project_id || null,
  };
}

module.exports = L.handler(async (req) => {
  const sql = await L.db();
  const u = await L.activeUser(req, sql);

  if (req.method === 'GET') {
    const rows = await sql`SELECT * FROM transactions WHERE user_id = ${u.id} ORDER BY date DESC, id DESC LIMIT 5000`;
    return { items: rows.map(out) };
  }

  if (req.method === 'POST') {
    const b = L.body(req);
    if (b.action === 'import') {
      const items = Array.isArray(b.items) ? b.items.slice(0, 2000).map(clean) : [];
      for (const t of items) {
        const pid = await ownProject(sql, u.id, t.project_id);
        await sql`INSERT INTO transactions (user_id, type, amount, name, category, date, note, project_id)
                  VALUES (${u.id}, ${t.type}, ${t.amount}, ${t.name}, ${t.category}, ${t.date}, ${t.note}, ${pid})`;
      }
      return { imported: items.length };
    }
    const t = clean(b);
    if (!t.name) throw L.httpError(400, 'Nomini kiriting.');
    const pid = await ownProject(sql, u.id, t.project_id);
    const rows = await sql`INSERT INTO transactions (user_id, type, amount, name, category, date, note, project_id)
                           VALUES (${u.id}, ${t.type}, ${t.amount}, ${t.name}, ${t.category}, ${t.date}, ${t.note}, ${pid}) RETURNING *`;
    return { item: out(rows[0]) };
  }

  if (req.method === 'DELETE') {
    const id = Number(req.query.id);
    if (!id) throw L.httpError(400, "Id ko'rsatilmagan.");
    await sql`DELETE FROM transactions WHERE id = ${id} AND user_id = ${u.id}`;
    return { ok: true };
  }

  throw L.httpError(405, "Bu usul qo'llanmaydi.");
});
