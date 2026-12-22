// Super admin paneli uchun backend.
// Kirish ma'lumotlari Vercel sozlamalarida: ADMIN_LOGIN va ADMIN_PASSWORD.
const L = require('./_lib');

module.exports = L.handler(async (req) => {
  const action = req.query.action || L.body(req).action;

  if (req.method === 'POST' && action === 'login') {
    const want = process.env.ADMIN_LOGIN;
    const pass = process.env.ADMIN_PASSWORD;
    if (!want || !pass) throw L.httpError(503, "Admin hali sozlanmagan: Vercel'da ADMIN_LOGIN va ADMIN_PASSWORD qo'shing.");
    const b = L.body(req);
    const okLogin = L.safeEqual(String(b.login || '').trim().toLowerCase(), want.trim().toLowerCase());
    const okPass = L.safeEqual(String(b.password || ''), pass);
    if (!okLogin || !okPass) {
      await new Promise((r) => setTimeout(r, 800));
      throw L.httpError(401, "Login yoki parol noto'g'ri.");
    }
    return { token: L.signToken({ role: 'admin' }, 12) };
  }

  L.requireRole(req, 'admin');
  const sql = await L.db();

  if (req.method === 'GET' && action === 'stats') {
    const [u] = await sql`SELECT
        COUNT(*)::int AS users,
        COUNT(*) FILTER (WHERE created_at > now() - interval '1 day')::int AS new_today,
        COUNT(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS new_week,
        COUNT(*) FILTER (WHERE last_seen > now() - interval '1 day')::int AS active_today,
        COUNT(*) FILTER (WHERE blocked)::int AS blocked
      FROM users`;
    const [t] = await sql`SELECT
        COUNT(*)::int AS count,
        COALESCE(SUM(amount) FILTER (WHERE type = 'income'), 0)::text AS income,
        COALESCE(SUM(amount) FILTER (WHERE type = 'expense'), 0)::text AS expense
      FROM transactions`;
    const [dn] = await sql`SELECT (SELECT COUNT(*)::int FROM debts) AS debts, (SELECT COUNT(*)::int FROM news) AS news, (SELECT COUNT(*)::int FROM projects) AS projects`;
    t.debts = dn.debts; t.news = dn.news; t.projects = dn.projects;
    const daily = await sql`SELECT to_char(d, 'YYYY-MM-DD') AS day,
        (SELECT COUNT(*)::int FROM users WHERE created_at::date = d) AS users
      FROM generate_series(current_date - 13, current_date, interval '1 day') AS g(d)`;
    return { users: u, tx: { count: t.count, income: Number(t.income), expense: Number(t.expense) }, debts: t.debts, news: t.news, projects: t.projects, daily };
  }

  if (req.method === 'GET' && action === 'users') {
    const q = '%' + L.str(req.query.q, 40).toLowerCase() + '%';
    const rows = await sql`SELECT u.id, u.login, u.name, u.blocked, u.created_at, u.last_seen,
        (SELECT COUNT(*)::int FROM transactions t WHERE t.user_id = u.id) AS tx_count,
        (SELECT COUNT(*)::int FROM debts d WHERE d.user_id = u.id) AS debt_count
      FROM users u
      WHERE lower(u.login) LIKE ${q} OR lower(u.name) LIKE ${q}
      ORDER BY u.created_at DESC LIMIT 300`;
    return { items: rows };
  }

  if (req.method === 'POST' && action === 'block') {
    const b = L.body(req);
    await sql`UPDATE users SET blocked = ${!!b.blocked} WHERE id = ${Number(b.id)}`;
    return { ok: true };
  }

  if (req.method === 'POST' && action === 'delete') {
    await sql`DELETE FROM users WHERE id = ${Number(L.body(req).id)}`;
    return { ok: true };
  }

  if (req.method === 'GET' && action === 'announcements') {
    return { items: await sql`SELECT id, text, created_at FROM announcements ORDER BY created_at DESC LIMIT 50` };
  }

  if (req.method === 'POST' && action === 'announce') {
    const text = L.str(L.body(req).text, 500);
    if (!text) throw L.httpError(400, "E'lon matnini yozing.");
    await sql`INSERT INTO announcements (text) VALUES (${text})`;
    return { ok: true };
  }

  if (req.method === 'POST' && action === 'unannounce') {
    await sql`DELETE FROM announcements WHERE id = ${Number(L.body(req).id)}`;
    return { ok: true };
  }

  throw L.httpError(404, "Noma'lum so'rov.");
});
