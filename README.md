# FINORA

Daromad va xarajatlarni hisoblash uchun veb-ilova va Android ilova.

Sayt: https://mini-app-eight-gilt.vercel.app
Super admin: https://mini-app-eight-gilt.vercel.app/#admin

Backend `api/` papkasida (Vercel funksiyalari). Vercel sozlamalari: `DATABASE_URL` (Neon, o'zi qo'shiladi), `ADMIN_LOGIN`, `ADMIN_PASSWORD`.

## APK'ni olish
1. Repozitoriyada **Actions** bo'limini oching.
2. Eng oxirgi "APK yig'ish" ishga tushirilishini tanlang.
3. Pastdagi **Artifacts** qismidan `FINORA-apk` ni yuklab oling, ZIP ichida APK bor.

## Sayt manzilini o'zgartirish
Hozir ilova `http://10.53.228.66:3000` manzilini ochadi. Bu manzil faqat o'sha Wi-Fi tarmog'ida ishlaydi.
Sayt Vercel'ga joylangach:
- **Actions → APK yig'ish → Run workflow** bosing va `site_url` maydoniga yangi manzilni yozing, yoki
- `app/build.gradle` fayl ichidagi `siteUrl` qiymatini o'zgartiring.

## Asl APK'ga nisbatan yaxshilanganlar
- Yuklanish chizig'i
- Internet yoki server bo'lmasa "Qayta urinish" ekrani (oq ekran o'rniga)
- `tel:`, `mailto:`, Telegram havolalari tegishli ilovada ochiladi
- Saytdagi fayl yuklash tugmalari ishlaydi
- Manzil bitta joyda turadi, kodni o'zgartirmasdan almashtiriladi
