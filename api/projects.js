// Loyihalar (ishlar): foydalanuvchi ish boshlaydi va uning daromad-xarajatlarini alohida kuzatadi.
const L = require('./_lib');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function clean(p) {
  const name = L.str(p.name, 80);
  if (!name) throw L.httpError(400, 'Loyiha nomini kiriting.');
  const start = p.start_date ? String(p.start_date) : null;
  if (start && (!DATE_RE.test(start) || isNaN(Date.parse(start)))) throw L.httpError(400, "Sana noto'g'ri.");
  return { name, note: L.str(p.note, 300), start_date: start, status: p.status === 'done' ? 'done' : 'active' };
}

function out(r) {
  return { id: r.id, name: r.name, note: r.note, start_date: L.dateStr(r.start_date), status: r.status };
}

module.exports = L.handler(async (req) => {
  const sql = await L.db();
  const u = await L.activeUser(req, sql);

  if (req.method === 'GET') {
    const rows = await sql`SELECT * FROM projects WHERE user_id = ${u.id} ORDER BY start_date ASC, id ASC LIMIT 500`;
    return { items: rows.map(out) };
  }

  if (req.method === 'POST') {
    const b = L.body(req);

    // Mehmon rejimidagi loyihalarni hisobga ko'chirish: eski id -> yangi id jadvalini qaytaradi.
    if (b.action === 'import') {
      const items = Array.isArray(b.items) ? b.items.slice(0, 500) : [];
      const map = {};
      for (const it of items) {
        const p = clean(it);
        const rows = await sql`INSERT INTO projects (user_id, name, note, start_date, status)
          VALUES (${u.id}, ${p.name}, ${p.note}, COALESCE(${p.start_date}::date, current_date), ${p.status}) RETURNING id`;
        map[String(it.id)] = rows[0].id;
      }
      return { map };
    }

    if (b.action === 'update') {
      const id = Number(b.id);
      const p = clean(b);
      const rows = await sql`UPDATE projects SET name = ${p.name}, note = ${p.note}, status = ${p.status},
          start_date = COALESCE(${p.start_date}::date, start_date)
        WHERE id = ${id} AND user_id = ${u.id} RETURNING *`;
      if (!rows.length) throw L.httpError(404, 'Loyiha topilmadi.');
      return { item: out(rows[0]) };
    }

    const p = clean(b);
    const rows = await sql`INSERT INTO projects (user_id, name, note, start_date, status)
      VALUES (${u.id}, ${p.name}, ${p.note}, COALESCE(${p.start_date}::date, current_date), 'active') RETURNING *`;
    return { item: out(rows[0]) };
  }

  if (req.method === 'DELETE') {
    const id = Number(req.query.id);
    if (!id) throw L.httpError(400, "Id ko'rsatilmagan.");
    // Loyiha o'chsa, uning tranzaksiyalari saqlanib qoladi (loyihasiz bo'ladi).
    await sql`DELETE FROM projects WHERE id = ${id} AND user_id = ${u.id}`;
    return { ok: true };
  }

  throw L.httpError(405, "Bu usul qo'llanmaydi.");
});
