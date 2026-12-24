// Foydalanuvchining daromad va xarajatlari (tranzaksiyalar).
const L = require('./_lib');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const METHODS = ['karta', 'naqd', 'otkazma'];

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
    method: METHODS.includes(t.method) ? t.method : '',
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
    method: r.method || '', created_at: r.created_at,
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
      const items = Array.isArray(b.items) ? b.items.slice(0, 2000).map((x) => {
        const t = clean(x);
        const c = Date.parse(x.created_at);
        t.created_at = Number.isFinite(c) && c < Date.now() + 864e5 ? new Date(c).toISOString() : null;
        return t;
      }) : [];
      for (const t of items) {
        const pid = await ownProject(sql, u.id, t.project_id);
        await sql`INSERT INTO transactions (user_id, type, amount, name, category, date, note, project_id, method, created_at)
                  VALUES (${u.id}, ${t.type}, ${t.amount}, ${t.name}, ${t.category}, ${t.date}, ${t.note}, ${pid}, ${t.method}, ${t.created_at || new Date().toISOString()})`;
      }
      return { imported: items.length };
    }
    // Operatsiyani tahrirlash (vaqti saqlanib qoladi)
    if (b.action === 'update') {
      const t = clean(b);
      if (!t.name) t.name = t.category;
      const pid = await ownProject(sql, u.id, t.project_id);
      const rows = await sql`UPDATE transactions SET type = ${t.type}, amount = ${t.amount}, name = ${t.name}, category = ${t.category},
          date = ${t.date}, note = ${t.note}, project_id = ${pid}, method = ${t.method}
        WHERE id = ${Number(b.id)} AND user_id = ${u.id} RETURNING *`;
      if (!rows.length) throw L.httpError(404, 'Operatsiya topilmadi.');
      return { item: out(rows[0]) };
    }
    const t = clean(b);
    if (!t.name) throw L.httpError(400, 'Nomini kiriting.');
    const pid = await ownProject(sql, u.id, t.project_id);
    const rows = await sql`INSERT INTO transactions (user_id, type, amount, name, category, date, note, project_id, method)
                           VALUES (${u.id}, ${t.type}, ${t.amount}, ${t.name}, ${t.category}, ${t.date}, ${t.note}, ${pid}, ${t.method}) RETURNING *`;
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
