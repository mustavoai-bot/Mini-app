// FINORA backend uchun umumiy yordamchilar: baza, tokenlar, parollar, javoblar.
// "_" bilan boshlangan fayl Vercel'da alohida endpoint bo'lmaydi.
const crypto = require('crypto');

let sqlPromise = null;

function dbUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.NEON_DATABASE_URL || '';
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

async function initSchema(sql) {
  await sql`CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    login TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    pass_hash TEXT NOT NULL,
    budget BIGINT NOT NULL DEFAULT 0,
    blocked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS transactions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('income','expense')),
    amount BIGINT NOT NULL CHECK (amount > 0),
    category TEXT NOT NULL,
    date DATE NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS tx_user_date ON transactions(user_id, date DESC)`;
  await sql`ALTER TABLE transactions ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT ''`;
  await sql`CREATE TABLE IF NOT EXISTS announcements (
    id SERIAL PRIMARY KEY,
    text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS debts (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    direction TEXT NOT NULL CHECK (direction IN ('to','from')),
    date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // Loyihalar (ishlar): do'kon, buyurtma, ishlab chiqarish va h.k. Tranzaksiya loyihaga bog'lanishi mumkin.
  await sql`CREATE TABLE IF NOT EXISTS projects (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    start_date DATE NOT NULL DEFAULT current_date,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','done')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  await sql`ALTER TABLE transactions ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL`;
  // To'lov turi: karta, naqd yoki o'tkazma (bo'sh bo'lishi ham mumkin).
  await sql`ALTER TABLE transactions ADD COLUMN IF NOT EXISTS method TEXT NOT NULL DEFAULT ''`;
  // Maqsadlar: jamg'arma rejalari (masalan, yangi uskuna, ta'til).
  await sql`CREATE TABLE IF NOT EXISTS goals (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    target BIGINT NOT NULL CHECK (target > 0),
    saved BIGINT NOT NULL DEFAULT 0 CHECK (saved >= 0),
    deadline DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  // Yangiliklar jadvali birinchi marta yaratilganda 3 ta boshlang'ich maqola qo'shiladi.
  const [{ exists }] = await sql`SELECT to_regclass('public.news') IS NOT NULL AS exists`;
  if (!exists) {
    await sql`CREATE TABLE IF NOT EXISTS news (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'YANGILIK',
      icon TEXT NOT NULL DEFAULT '✦',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    const seed = [
      ['Xarajatlarni kuzatishning foydasi', "Har bir xarajatni qayd etish pul qayerga ketayotganini tushunishga va ongli qaror qilishga yordam beradi.", 'NAZORAT • 5 daqiqa', '🧾'],
      ['Kichik qadamlar katta natija beradi', "Maqsadni aniq belgilang. Oz-ozdan, lekin muntazam jamg‘arish odatini shakllantiring.", 'JAMG‘ARMA • 3 daqiqa', '🌱'],
      ['Oylik budjetni qanday tuzish kerak?', "Daromadingizni oldindan rejalashtiring, zarur xarajatlarni ajrating va jamg‘arma uchun ham mablag‘ belgilang.", 'REJA • 4 daqiqa', '📊'],
    ];
    for (const [t, b, c, i] of seed) await sql`INSERT INTO news (title, body, category, icon) VALUES (${t}, ${b}, ${c}, ${i})`;
  }
}

// Postgres DATE maydoni drayverda mahalliy yarim tunga o'giriladi; kunni surmaslik uchun mahalliy qismlardan yig'amiz.
function dateStr(d) {
  if (d == null) return '';
  if (typeof d === 'string') return d.slice(0, 10);
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

async function db() {
  const url = dbUrl();
  if (!url) throw httpError(503, "Ma'lumotlar bazasi hali ulanmagan.");
  if (!sqlPromise) {
    sqlPromise = (async () => {
      const { neon } = require('@neondatabase/serverless');
      const sql = neon(url);
      await initSchema(sql);
      return sql;
    })().catch((e) => {
      sqlPromise = null;
      throw e;
    });
  }
  return sqlPromise;
}

function secret() {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  // AUTH_SECRET berilmasa, baza manzilidan barqaror kalit hosil qilinadi.
  return crypto.createHash('sha256').update('finora-secret:' + dbUrl()).digest('hex');
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function signToken(payload, hours) {
  const body = b64url(JSON.stringify({ ...payload, exp: Date.now() + hours * 3600 * 1000 }));
  const mac = b64url(crypto.createHmac('sha256', secret()).update(body).digest());
  return body + '.' + mac;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const expected = b64url(crypto.createHmac('sha256', secret()).update(body).digest());
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
    if (!p.exp || p.exp < Date.now()) return null;
    return p;
  } catch {
    return null;
  }
}

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : '';
}

function requireRole(req, role) {
  const p = verifyToken(bearer(req));
  if (!p || p.role !== role) throw httpError(401, 'Qaytadan kiring.');
  return p;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return salt + ':' + hash;
}

function checkPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(crypto.scryptSync(password, salt, 64).toString('hex'));
  const b = Buffer.from(hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function safeEqual(x, y) {
  const a = crypto.createHash('sha256').update(String(x)).digest();
  const b = crypto.createHash('sha256').update(String(y)).digest();
  return crypto.timingSafeEqual(a, b);
}

function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try {
    return JSON.parse(req.body || '{}');
  } catch {
    return {};
  }
}

function handler(fn) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.status(200).json(out || { ok: true });
    } catch (e) {
      const status = e.status || 500;
      if (status === 500) console.error(e);
      res.status(status).json({ error: status === 500 ? 'Serverda xatolik yuz berdi.' : e.message });
    }
  };
}

function str(v, max) {
  return String(v == null ? '' : v).trim().slice(0, max);
}

module.exports = {
  db, httpError, signToken, verifyToken, requireRole, hashPassword, checkPassword,
  safeEqual, body, handler, str, dateStr, activeUser,
};

// Kirgan foydalanuvchini tekshiradi: token to'g'ri, hisob bor va bloklanmagan.
async function activeUser(req, sql) {
  const p = requireRole(req, 'user');
  const rows = await sql`SELECT * FROM users WHERE id = ${p.uid}`;
  if (!rows.length) throw httpError(401, 'Hisob topilmadi. Qaytadan kiring.');
  if (rows[0].blocked) throw httpError(403, 'Hisobingiz administrator tomonidan bloklangan.');
  return rows[0];
}
