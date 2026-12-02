# Yapılacaklar

Vite ve React ile yazılmış, verisini Supabase'de tutan küçük bir yapılacaklar listesi. Giriş
e-posta bağlantısıyla yapılır. Yeni bir iş eklenince `notify` kenar işlevi etkinlik kaydı yazar
ve tanımlıysa bir web kancasına haber verir.

## Yerelde çalıştırma

Docker açıkken:

```bash
npm install
npx supabase start
npx supabase db reset
npx supabase functions serve notify
npm run dev
```

`npx supabase start` çıktısındaki API adresini ve anon anahtarını `.env.local` dosyasına yaz
(örnek: `.env.example`). Kenar işlevinin web kancası adresi `supabase/functions/.env`
dosyasından okunur (örnek: `supabase/functions/.env.example`).

## Göçler

- `20250101000000_create_todos.sql`: `todos` tablosu, satır güvenliği ve sahiplik kuralı
- `20250102000000_create_activity_log.sql`: `activity_log` tablosu
