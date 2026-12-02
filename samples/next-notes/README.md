# Notlar

Next.js (uygulama yönlendiricisi) ile yazılmış küçük bir not uygulaması. Notlar PostgreSQL'de
Prisma ile tutulur, giriş GitHub hesabıyla NextAuth üzerinden yapılır ve her yeni notun tek
cümlelik özetini Vercel AI SDK aracılığıyla Claude çıkarır.

## Kurulum

```bash
npm install
cp .env.example .env
# veritabanını hazırla
npx prisma migrate dev
npm run dev
```

Uygulama http://localhost:3000 adresinde açılır. `/notes` altındaki sayfalar ve `/api/notes`
uçları giriş ister (`middleware.ts`). `ANTHROPIC_API_KEY` boşsa notlar özetsiz kaydedilir.

## Testler

```bash
npm test
```

## Klasörler

```text
app/         sayfalar ve route.ts uçları
components/  arayüz bileşenleri
lib/         veritabanı, oturum, özet ve doğrulama
prisma/      şema ve örnek veri
tests/       Vitest testleri
```
