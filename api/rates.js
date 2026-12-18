// FINORA backend: O'zbekiston Markaziy banki valyuta kurslari.
// Brauzer cbu.uz ga to'g'ridan-to'g'ri ulana olmaydi (CORS), shuning uchun shu funksiya orqali olinadi.
// Natija Vercel'da 1 soat keshlanadi.

const SOURCE = 'https://cbu.uz/uz/arkhiv-kursov-valyut/json/';
const PICK = ['USD', 'EUR', 'RUB', 'GBP', 'KZT', 'CNY', 'TRY', 'AED'];

module.exports = async (req, res) => {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const r = await fetch(SOURCE, { signal: controller.signal });
    clearTimeout(timer);
    if (!r.ok) throw new Error('CBU ' + r.status);

    const data = await r.json();
    const rates = data
      .filter((x) => PICK.includes(x.Ccy))
      .map((x) => ({
        code: x.Ccy,
        name: x.CcyNm_UZ,
        nominal: Number(x.Nominal) || 1,
        rate: parseFloat(x.Rate),
        diff: parseFloat(x.Diff),
        date: x.Date,
      }))
      .sort((a, b) => PICK.indexOf(a.code) - PICK.indexOf(b.code));

    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
    res.status(200).json({ rates, source: 'cbu.uz' });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: "Kurslarni olib bo'lmadi. Keyinroq urinib ko'ring." });
  }
};
