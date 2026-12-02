# Kapı raporu · A0

## 1. Özet

**Geçti.** Çalışma alanı, paket sınırları, ileti katalogları ve kapı aracı kuruldu. `pnpm check` Windows'ta yeşil; BRM-MIMARI (16 test) ve BRM-DIL (18 test) geçiyor; `reference/` altındaki 103 test ve tip denetimi temiz. Temiz bir klonda `pnpm install --frozen-lockfile` ve `pnpm test` çalıştı (denetçi ayrıca doğruladı). Plan uyum denetçisinin yedi bulgusundan beşi kod düzeltmesiydi; hepsi `091f298` commit'inde düzeltildi ve kapı bu commit üzerinde yeniden koşturuldu. Sürekli tümleştirme iş akışı yazıldı, ama uzak depo olmadığı için hiç koşmadı (aşağıda "Sapmalar").

<!-- gate:auto:start -->
Komutun hükmü: **geçti** · aşama A0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 104 ms |
| tsc tsconfig.json | geçti | 135 ms |
| tsc packages/adapters/tsconfig.json | geçti | 141 ms |
| tsc packages/core/tsconfig.json | geçti | 216 ms |
| tsc packages/engine/tsconfig.json | geçti | 105 ms |
| tsc packages/mapper/tsconfig.json | geçti | 107 ms |
| tsc apps/cli/tsconfig.json | geçti | 141 ms |
| tsc apps/web/tsconfig.json | geçti | 96 ms |
| dependency-cruiser | geçti | 423 ms |
| unit tests (core, adapters, architecture) | geçti | 584 ms |
| vitest (4 files) | geçti | 601 ms |
| reference tests + typecheck — Tests 103 passed (103) | geçti | 906 ms |

## 3. Test grupları

| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |
| --- | --- | --- | --- | --- | --- | --- |
| **BRM-MIMARI** | 2 | 16 | 16 | 0 | 0 |  |
| **BRM-DIL** | 2 | 18 | 18 | 0 | 0 |  |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- Bu kapıda canlı test yok.

## 5. Eşikler

- Bu kapıda ölçüm yok.
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Denetçi: `plan-uyum-denetcisi` (temiz klonda komutları yeniden koşturdu).

| # | Bulgu | Durum |
| --- | --- | --- |
| 1 | Grup kalıbı `^[A-Z]{3}-` U2U-* etiketlerini atıyordu; A3, A6, A7, A10 kapıları var olan testleri görmeyecekti | Düzeltildi: `GROUP_ID` rakama izin veriyor; tablo için test eklendi |
| 2 | Canlı (CNL-) gruplar "testi yok" denetiminden muaftı | Düzeltildi: canlı grubun test dosyası da istenir; yalnız koşturulması Enes'e kalır |
| 3 | Keşfedilen ama vitest'in koşmadığı test dosyası sessizce geçiyordu (`samples/` alt klasörleri, `.spec.ts`) | Düzeltildi: "sonuç yok" kapı sorunu sayılır; `samples/` ve `fixtures/` için yalnız üst düzey test dosyaları keşfedilir (vitest kalıplarıyla aynı) |
| 4 | swc yüklenemezse dependency-cruiser 0 modül tarayıp 0 koduyla çıkıyordu | Düzeltildi: taranan modül sayısı 0 ise adım düşer; testi var |
| 5 | BRM-MIMARI kısmi: core'da `fetch`, zamanlayıcı, `process.stdout` yakalanmıyordu; İ-01, İ-02 ve uygulamalar arası içe aktarma kuralı yoktu | Düzeltildi: core `types: []` ile derleniyor; mimari testine yeni kalıplar; dependency-cruiser'a `network-only-in-engine`, `no-model-library`, `apps-import-no-other-app` eklendi. Üç ihlal örneğiyle denendi, üçü de yakalandı |
| 6 | A0.7 "Bitti" görünüyor ama CI hiç koşmadı | Kabul: iş akışı yazıldı, doğrulanmadı. ILERLEME'de not düşüldü; uzak depo açılınca ilk koşu doğrulama sayılır |
| 7 | Süreç: ad sorusunun "Karar" kolonu doluydu; A1 başlangıç commit'i yazılmamıştı | Düzeltildi: karar kolonu boşaltıldı, varsayılan kolona not; A1 başlangıç commit'i `23ac915` |

## 7. Doğrulananlar

| No | Ne | Sonuç |
| --- | --- | --- |
| 1 | Paket sürümleri | Belgeyle aynı; yalnız `@tanstack/react-query` 5.108.2. pnpm için karar 0001 |
| 2 | Node 24'te `node:sqlite` uyarısız ve `.ts` doğrudan koşuyor | Belgeyle aynı: Node 24.22.3 ve 26.13.0, Windows |
| 3 | `reference/` testleri Windows'ta | Belgeyle aynı: 103 test, tip denetimi temiz |

## 8. Sapmalar ve açık sorular

- Karar 0001: pnpm 12.21.0 yerine 10.5.0 sabitlendi (12'nin yerel ikilisi bu makinede kurulmuyor).
- Karar 0002: dependency-cruiser TypeScript 7.0'ı ayrıştıramıyor; `@swc/core` ayrıştırıcısı kullanılıyor.
- Karar 0003: plan kapılarda onay beklenmeden yürütülüyor; DK1–DK3 ve canlı testler Enes'te kalıyor.
- CI doğrulanmadı: `.github/workflows/ci.yml` yazıldı (Windows ve Ubuntu, Node 24 ve 26), ama depo yalnız yerelde; Ubuntu ayağı hiç koşmadı.
- Açık soru 1 (ürün adı): Enes karar vermedi; varsayılan "Seyir" ile ilerleniyor. Ad yalnız `packages/core/src/brand.ts` içinde olduğu için değiştirmek tek dosyalık iştir.

## 9. Enes'in deneyeceği şey

1. Depo klasöründe `pnpm install` ve ardından `pnpm check` çalıştır; son satırda `check: all steps passed` görmelisin.
2. `pnpm seyir --version` çalıştır; `Seyir 0.0.0` yazmalı. `pnpm seyir nane` ise iki satırlık "Bilinmeyen komut" iletisi verip 2 koduyla çıkmalı.
3. `packages/core/src/index.ts` dosyasına geçici olarak `import 'node:fs';` satırı ekle ve `pnpm check` çalıştır; denetim düşmeli: dependency-cruiser `core-imports-no-node-builtin` ihlalini, tsc de modülün bulunamadığını yazar. Satırı geri sil.
