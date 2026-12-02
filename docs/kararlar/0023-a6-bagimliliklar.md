# 0023 · A6 bağımlılıkları: SQL ayrıştırıcı ve harita çizimi

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A6.3, A6.8
- **Durum:** kabul edildi
- **Tür:** yeni bağımlılık

## Bağlam

A6'da iki iş, K-06 ve K-07'de seçilmiş iki kitaplığı ister:

- veritabanı dedektörlerinin SQL ayrıştırması (docs/10 §6.3);
- mimari merceğin çizimi (docs/17 §3).

Sürümler docs/kaynak/kaynaklar.md §4'teki gibidir.

## Karar

1. **`node-sql-parser` 5.4.0 (mapper).**
   - PostgreSQL, MySQL ve SQLite lehçelerinde `CREATE TABLE`, `ALTER TABLE` ve `CREATE INDEX` ifadelerini ayrıştırır. Ayrıştıramadığı ifadeye hoşgörülü yedek ayrıştırıcı bakar (docs/10 §6.3).
   - Lisansı Apache-2.0. İki bağımlılığı var: `big-integer` ve `@types/pegjs`. Kurulum betiği yok, ağa çıkmaz.
   - Diskte 88 MB tutar, çünkü her lehçe için ayrı derleme taşır. Harita yalnız üç lehçenin derlemesini yükler. Paketlemede (A13) kullanılmayan derlemeler ayıklanır.
2. **`@xyflow/react` 13.0.2 (web).**
   - Katman kutularını ve aralarındaki akışı çizer. Yerleşimi Seyir verir; kitaplık yalnız çizer ve kaydırır.
   - Lisansı MIT. Bağımlılıkları: `@xyflow/system`, `classcat`, `react-compiler-runtime`, `zustand`. Kurulum betiği yok, ağa çıkmaz.
   - `@xyflow/system` dolaylı olarak dokuz d3 paketi getirir: `d3-color`, `d3-dispatch`, `d3-drag`, `d3-interpolate`, `d3-selection`, `d3-timer`, `d3-transition`, `d3-zoom` (ISC) ve `d3-ease` (BSD-3-Clause). Altı tür paketi de gelir (`@types/d3-color`, `-drag`, `-interpolate`, `-selection`, `-transition`, `-zoom`; MIT). A13'ün lisans listesi bunları da sayar (A6 güvenlik denetimi).
   - Kurulum betiği olan tek paket `classcat`'tir (`prepare`); bu betik yalnız paketin kendi deposunda çalışır, kayıt defterinden kurulurken çalışmaz.
3. Sürümler tam sabitlenir (`--save-exact`); kilit dosyası güncellendi.

## Seçilmeyen seçenekler

- **Yalnız hoşgörülü yedek ayrıştırıcı:** `ALTER TABLE`, yabancı anahtar ve `CREATE POLICY` gibi ifadeleri tek başına güvenle okuyamaz. Docs/10 önce gerçek ayrıştırıcıyı ister.
- **Çizimi elde SVG ile yapmak:** kaydırma, yakınlaştırma ve klavye erişimi yeniden yazılırdı. K-07 bu işi `@xyflow/react`'e verdi.

## Etkisi

- **Paketler:** `packages/mapper/package.json`, `apps/web/package.json`, `pnpm-lock.yaml`.
- **Değişmez ilkeler:** dokunulmadı. İki kitaplık da ağa çıkmaz; harita model çağırmaz (İ-02).

## Enes'in onayı

Gerekmiyor: iki kitaplık da K-06 ve K-07'de seçilmişti.
