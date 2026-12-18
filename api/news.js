// Yangiliklar va maslahatlar. O'qish hamma uchun ochiq, qo'shish va o'chirish faqat super admin uchun.
const L = require('./_lib');

function out(r) {
  return { id: r.id, title: r.title, body: r.body, category: r.category, icon: r.icon, created_at: r.created_at };
}

module.exports = L.handler(async (req) => {
  const sql = await L.db();

  if (req.method === 'GET') {
    const rows = await sql`SELECT * FROM news ORDER BY created_at DESC, id DESC LIMIT 100`;
    return { items: rows.map(out) };
  }

  L.requireRole(req, 'admin');

  if (req.method === 'POST') {
    const b = L.body(req);
    const title = L.str(b.title, 140);
    const body = L.str(b.body, 2000);
    if (!title || !body) throw L.httpError(400, 'Sarlavha va matnni kiriting.');
    const category = L.str(b.category, 40) || 'YANGILIK';
    const icon = L.str(b.icon, 8) || '✦';
    const rows = await sql`INSERT INTO news (title, body, category, icon) VALUES (${title}, ${body}, ${category}, ${icon}) RETURNING *`;
    return { item: out(rows[0]) };
  }

  if (req.method === 'DELETE') {
    const id = Number(req.query.id);
    if (!id) throw L.httpError(400, "Id ko'rsatilmagan.");
    await sql`DELETE FROM news WHERE id = ${id}`;
    return { ok: true };
  }

  throw L.httpError(405, "Bu usul qo'llanmaydi.");
});
