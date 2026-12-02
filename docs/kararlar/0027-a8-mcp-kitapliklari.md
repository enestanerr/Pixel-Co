# 0027 · A8 bağımlılıkları: MCP sunucu ve istemci kitaplıkları

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A8.1, A8.7
- **Durum:** kabul edildi
- **Tür:** yeni bağımlılık

## Bağlam

A8'de motor ajanla MCP üzerinden konuşur (docs/12). K-05 kitaplığı seçti: `@modelcontextprotocol/server` 2.x, protokol 2026-07-28, durumsuz HTTP. Testler gerçek istemci kitaplığını ister (docs/12 §9, ENT-MCP). Sürümler docs/kaynak/kaynaklar.md §4'teki gibidir; `reference/` aynı sürümlerle sınanmıştı.

## Karar

1. **`@modelcontextprotocol/server` 2.4.0 (engine).**
   - `createMcpHandler` web standardında bir işleyici döndürür (istek → cevap). Motor zaten Hono kullandığı için işleyici motorun kendi uygulamasına `POST /mcp` olarak bağlanır.
   - `Host` ve `Origin` denetimlerinin web standardındaki karşılıkları da bu pakette. Docs/20 §3'ün istediği kitaplık denetimleri buradan gelir.
   - Lisansı Apache-2.0. Bağımlılıkları: `zod` (motorda zaten var) ve `@modelcontextprotocol/core` 2.4.0 (Apache-2.0, yalnız `zod`'a bağlı). Kurulum betiği yok, ağa çıkmaz.
2. **`@modelcontextprotocol/client` 2.4.0 (yalnız geliştirme, kök).**
   - Yalnız testlerde: araç listeleme ve çağrı, stdio köprüsünün sınanması.
   - Lisansı Apache-2.0. Bağımlılıkları: `cross-spawn`, `eventsource`, `eventsource-parser`, `jose`, `pkce-challenge`, `zod`, `@modelcontextprotocol/core`. Ürün paketine girmez.
3. **`@modelcontextprotocol/node` eklenmedi.** `reference/` onu düğüm sunucusuna bağlamak için kullanıyordu (`toNodeHandler`, düğüm biçimli `Host`/`Origin` denetimleri). Motor Hono ile web standardında çalıştığı için gerekmez.
4. Sürümler tam sabitlenir (`--save-exact`); kilit dosyası güncellendi.

## Seçilmeyen seçenekler

- **MCP'yi elle yazmak:** protokolün durumsuz sürümü, eski istemciler için geri dönüş ve şema doğrulaması yeniden yazılırdı. K-05 bu işi kitaplığa verdi.
- **`seyir mcp` köprüsünde kitaplık kullanmak:** köprü yalnız satırları motorun `/mcp` ucuna aktarır. Düz `fetch` yeter; `apps/cli` MCP kitaplığına bağlanmaz.

## Etkisi

- **Paketler:** `packages/engine/package.json`, kök `package.json`, `pnpm-lock.yaml`.
- **Değişmez ilkeler:** dokunulmadı. Kitaplık ağa çıkmaz; sunucu yalnız `127.0.0.1` üzerinde, belirteçle çalışır.

## Enes'in onayı

Gerekmiyor: kitaplık K-05'te seçilmişti.
