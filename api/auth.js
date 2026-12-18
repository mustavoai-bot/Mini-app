// Foydalanuvchi: ro'yxatdan o'tish, kirish, profil, byudjet.
const L = require('./_lib');

const LOGIN_RE = /^[a-z0-9_.]{3,32}$/;

function publicUser(u) {
  return { id: u.id, login: u.login, name: u.name, budget: Number(u.budget), created_at: u.created_at };
}

module.exports = L.handler(async (req) => {
  const sql = await L.db();
  const action = req.query.action || L.body(req).action;

  if (req.method === 'POST' && action === 'register') {
    const b = L.body(req);
    const login = L.str(b.login, 32).toLowerCase();
    const name = L.str(b.name, 60);
    const password = String(b.password || '');
    if (!LOGIN_RE.test(login)) throw L.httpError(400, "Login 3–32 belgi: lotin harflari, raqam, _ yoki . bo'lsin.");
    if (!name) throw L.httpError(400, 'Ismingizni kiriting.');
    if (password.length < 6) throw L.httpError(400, "Parol kamida 6 belgidan iborat bo'lsin.");
    const exists = await sql`SELECT id FROM users WHERE login = ${login}`;
    if (exists.length) throw L.httpError(409, 'Bu login band. Boshqasini tanlang.');
    const rows = await sql`INSERT INTO users (login, name, pass_hash) VALUES (${login}, ${name}, ${L.hashPassword(password)}) RETURNING *`;
    return { token: L.signToken({ uid: rows[0].id, role: 'user' }, 24 * 30), user: publicUser(rows[0]) };
  }

  if (req.method === 'POST' && action === 'login') {
    const b = L.body(req);
    const login = L.str(b.login, 32).toLowerCase();
    const rows = await sql`SELECT * FROM users WHERE login = ${login}`;
    const u = rows[0];
    if (!u || !L.checkPassword(String(b.password || ''), u.pass_hash)) throw L.httpError(401, "Login yoki parol noto'g'ri.");
    if (u.blocked) throw L.httpError(403, "Hisobingiz administrator tomonidan bloklangan.");
    await sql`UPDATE users SET last_seen = now() WHERE id = ${u.id}`;
    return { token: L.signToken({ uid: u.id, role: 'user' }, 24 * 30), user: publicUser(u) };
  }

  // Quyidagilar uchun kirgan bo'lish kerak.
  const p = L.requireRole(req, 'user');
  const rows = await sql`SELECT * FROM users WHERE id = ${p.uid}`;
  const u = rows[0];
  if (!u) throw L.httpError(401, 'Hisob topilmadi. Qaytadan kiring.');
  if (u.blocked) throw L.httpError(403, 'Hisobingiz administrator tomonidan bloklangan.');

  if (req.method === 'GET' && action === 'me') {
    await sql`UPDATE users SET last_seen = now() WHERE id = ${u.id}`;
    const ann = await sql`SELECT id, text, created_at FROM announcements ORDER BY created_at DESC LIMIT 3`;
    return { user: publicUser(u), announcements: ann };
  }

  if (req.method === 'POST' && action === 'budget') {
    const v = Math.max(0, Math.round(Number(L.body(req).budget) || 0));
    await sql`UPDATE users SET budget = ${v} WHERE id = ${u.id}`;
    return { budget: v };
  }

  if (req.method === 'POST' && action === 'profile') {
    const name = L.str(L.body(req).name, 60);
    if (!name) throw L.httpError(400, 'Ismingizni kiriting.');
    const rows = await sql`UPDATE users SET name = ${name} WHERE id = ${u.id} RETURNING *`;
    return { user: publicUser(rows[0]) };
  }

  if (req.method === 'POST' && action === 'password') {
    const b = L.body(req);
    if (!L.checkPassword(String(b.old || ''), u.pass_hash)) throw L.httpError(400, "Eski parol noto'g'ri.");
    if (String(b.password || '').length < 6) throw L.httpError(400, "Yangi parol kamida 6 belgidan iborat bo'lsin.");
    await sql`UPDATE users SET pass_hash = ${L.hashPassword(String(b.password))} WHERE id = ${u.id}`;
    return { ok: true };
  }

  throw L.httpError(404, "Noma'lum so'rov.");
});
