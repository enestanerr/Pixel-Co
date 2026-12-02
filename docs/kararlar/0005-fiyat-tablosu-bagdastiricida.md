# 0005 · Fiyat tablosu bağdaştırıcıda; bilinmeyen maliyet boş kalır

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A2.1, A2.2
- **Durum:** kabul edildi
- **Tür:** belgeler arası çelişkinin çözümü ve küçük sapma

## Bağlam

docs/07 §5 fiyat tablosunu `packages/core/src/usage/prices.ts` içine koyar. docs/16 §2 ise her bağdaştırıcıya bir `pricing(model)` işlevi verir ("Başka ajanların fiyatları kendi bağdaştırıcılarının tablosundadır"). Mimari testi (BRM-MIMARI) de çekirdek dizgilerinde ajan adı geçmesini yasaklar; `claude-opus-5-5` gibi kimlikler bu kurala takılır.

Ayrıca `usage_rollup.cost_usd` sütunu `NOT NULL` idi. docs/07 §5 tanınmayan model için "sıfır yazılmaz" der; boş kalabilen bir sütun gerekir.

## Karar

1. Çekirdek yalnız genel hesabı tutar: `ModelPrice`, `Pricing`, `matchPrefix` (en uzun önek), `requestCost`, kullanım toplamları, bağlam ve günlük toplamlar (`packages/core/src/usage/`). Fiyat tablosu `packages/adapters/src/claude-code/prices.ts` içindedir (`claudeCodePricing`).
2. Tablo 2026-11-20'de resmî sayfadan (R-18) yeniden okundu; docs/07 §5 ile aynı. Haiku 5.5'in üst satırı istem 100.000 belirteci aşınca geçerlidir; istem, girdi ile önbellek okuma ve yazmanın toplamıdır (sayfanın tanımı). Bulut kimlikleri (`us.anthropic.claude-…`, `…@tarih`) `claude-` kısmından okunur. `[1m]` eki bağlam penceresini 1.000.000 yapar; başka durumda pencere tablodan gelmez.
3. `UsageTotals` alanına `costProvenance` eklendi: belirteçler telemetriden ölçülmüş olsa bile maliyetin bir kısmı tablodan hesaplanmışsa maliyet "tahmini" sayılır (docs/07 §4 kural 3). Fiyatı bilinmeyen bir model varsa toplam maliyet boş kalır; model başına bilinen maliyetler görünür.
4. `usage_rollup.cost_usd` boş kalabilir. Henüz hiçbir kurulum ve kullanıcı veritabanı olmadığı için değişiklik `001-core.sql` içinde yapıldı. Bundan sonra göçler yalnız eklenir.
5. Bağlam doluluğu: son durum satırı ölçümü varsa o kullanılır (ölçülmüş); yoksa ana konuşmanın son isteğinden tahmin edilir. Pencere önceki bir ölçümden ya da `[1m]` ekinden gelir; bilinmiyorsa yüzde verilmez.

## Gerekçe

Tablo ajana özgüdür ve docs/16 bağdaştırıcı arayüzünü bu yüzden kurar; çekirdek ajandan bağımsız kalır. Boş maliyet, yanlış bir sıfırdan dürüsttür (İ-05).
