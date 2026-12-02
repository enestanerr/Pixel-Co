# Kabul raporu

`pnpm gate A13` yazar (docs/23 §6, docs/24 §4); elle düzenlenmez. Kapının hükmü: **koşullu (canlı testler çalıştırılmadı)** · HEAD 8ac99ac · işlenmemiş dosya 0 · Node v26.13.0 · win32.

Özellikler: tamam 38, kısmi 8, yok 0. İlkeler: tamam 12, kısmi 1, yok 0. Durumlar: **tamam** her kanıt dosyası koştu ve geçti; **kısmi** kanıtın bir parçası canlı test ister ya da sonucu yok; **yok** bir test kaldı ya da hiçbiri geçmedi.

## 1. Özellikler (docs/24 §2)

| No | Ad | Durum | Kanıt (dosya ve geçen test sayısı) | Not ve bilinen sınır |
| --- | --- | --- | --- | --- |
| Ö-01 | Geçmişi içe aktarma | tamam | `packages/adapters/src/claude-code/transcript.test.ts` (16), `packages/engine/test/import-history.test.ts` (14), `apps/cli/test/import.test.ts` (5) | kayıt dosyası biçimi içtir, yalnız geçmiş için okunur (İ-04) |
| Ö-02 | Canlı akış | kısmi | `packages/engine/test/ingest.test.ts` (44), `packages/engine/test/stream.test.ts` (35), `packages/engine/test/perf-intake.test.ts` (1), `tools/live/cnl-cc.test.ts` (çalıştırılmadı) | canlı test çalıştırılmadı: CNL-CC |
| Ö-03 | Anlatıcı | tamam | `packages/core/src/narrator/narrator.test.ts` (108), `packages/core/src/classify/classify.test.ts` (95), `packages/engine/test/alt-anlatici.test.ts` (6) | — |
| Ö-04 | "Şu an" kartı | tamam | `packages/core/src/narrator/narrator.test.ts` (108), `packages/core/src/session/states.test.ts` (121), `apps/web/e2e/izle.spec.ts` (17) | — |
| Ö-05 | Oturum listesi ve durumlar | tamam | `packages/core/src/session/reduce.test.ts` (18), `packages/core/src/session/states.test.ts` (121), `packages/engine/test/tracker.test.ts` (35), `packages/engine/test/api.test.ts` (28) | — |
| Ö-06 | Alt ajan ağacı | tamam | `packages/core/src/session/reduce.test.ts` (18), `packages/core/src/narrator/agent-lines.test.ts` (5), `apps/web/e2e/izle.spec.ts` (17) | — |
| Ö-07 | Sayaçlar | tamam | `packages/core/src/usage/usage.test.ts` (13), `packages/adapters/src/claude-code/otlp.test.ts` (11), `packages/adapters/src/claude-code/prices.test.ts` (6) | — |
| Ö-08 | Zaman çizelgesi ve özet | tamam | `packages/engine/test/alt-anlatici.test.ts` (6), `apps/web/e2e/izle.spec.ts` (17) | — |
| Ö-09 | Bildirimler | tamam | `packages/core/src/alerts/book.test.ts` (19), `packages/engine/test/alerts.test.ts` (6), `apps/web/e2e/izle.spec.ts` (17) | — |
| Ö-10 | Kipler ve sözlükçe | tamam | `packages/core/src/i18n/check.test.ts` (14), `packages/core/src/narrator/gloss.test.ts` (7), `apps/web/e2e/dil.spec.ts` (7) | — |
| Ö-11 | Plan ve ilerleme | tamam | `packages/core/src/plan/parse.test.ts` (52), `packages/core/src/plan/progress.test.ts` (22), `packages/engine/test/plans.test.ts` (18) | — |
| Ö-12 | Süre tahmini | tamam | `packages/core/src/forecast/forecast.test.ts` (28), `packages/engine/test/alt-tahmin.test.ts` (2) | isabet gerçek bir oturumla ölçülmedi (ILERLEME §7, A4) |
| Ö-13 | Belirteç ve maliyet tahmini | tamam | `packages/core/src/forecast/forecast.test.ts` (28), `packages/core/src/session/pace.test.ts` (10), `packages/engine/test/alt-tahmin.test.ts` (2) | isabet gerçek bir oturumla ölçülmedi (ILERLEME §7, A4); `cost_usd` liste fiyatıyla tahmin |
| Ö-14 | Sınır tahmini | kısmi | `packages/engine/test/limits.test.ts` (14), `packages/core/src/forecast/forecast.test.ts` (28), `tools/live/cnl-cc.test.ts` (çalıştırılmadı) | canlı test çalıştırılmadı: CNL-CC; sınır yüzdesi yalnız Claude Code verdiğinde; abonelikte ve ilk cevaptan sonra |
| Ö-15 | Bağlam tahmini | tamam | `packages/core/src/session/pace.test.ts` (10), `packages/adapters/src/claude-code/statusline.test.ts` (4) | — |
| Ö-16 | Takılma belirtileri | tamam | `packages/core/src/forecast/stuck.test.ts` (16), `packages/core/src/alerts/book-a4.test.ts` (11) | — |
| Ö-17 | Envanter ve katmanlar | tamam | `packages/mapper/test/scanner.test.ts` (24), `packages/mapper/test/layers.test.ts` (129), `packages/mapper/test/samples.test.ts` (209) | — |
| Ö-18 | Mimari harita ve canlı ısı | tamam | `packages/engine/test/heat.test.ts` (22), `apps/web/src/map/model.test.ts` (23), `apps/web/e2e/harita.spec.ts` (10) | — |
| Ö-19 | API merceği | tamam | `packages/mapper/test/endpoints-next.test.ts` (7), `packages/mapper/test/endpoints-python.test.ts` (9), `packages/mapper/test/endpoints-script.test.ts` (10) | — |
| Ö-20 | Veritabanı merceği | tamam | `packages/mapper/test/database-orm.test.ts` (16), `packages/mapper/test/database-sql.test.ts` (10), `packages/mapper/test/alembic.test.ts` (5) | — |
| Ö-21 | Model merceği | tamam | `packages/mapper/test/app-model-calls.test.ts` (10), `packages/mapper/test/samples.test.ts` (209) | — |
| Ö-22 | Bağımlılık çizgesi ve etki | tamam | `packages/mapper/test/graph.test.ts` (22) | — |
| Ö-23 | Kütüphaneler | tamam | `packages/mapper/test/libraries.test.ts` (11), `packages/mapper/test/manifests.test.ts` (39) | — |
| Ö-24 | Ortam değişkenleri | tamam | `packages/mapper/test/env-lens.test.ts` (44), `packages/mapper/test/detectors.test.ts` (67) | çözümleyicisi olmayan dillerin okumaları görünmez, mercek "okunamadı" der (ILERLEME §7, A5) |
| Ö-25 | Arayüz merceği | tamam | `packages/mapper/test/app-ui.test.ts` (11) | — |
| Ö-26 | Test merceği | tamam | `packages/mapper/test/app-tests.test.ts` (8), `packages/mapper/test/run-kinds.test.ts` (55) | — |
| Ö-27 | Güvenlik görünümü | tamam | `packages/mapper/test/security-code.test.ts` (19), `packages/mapper/test/security-secrets.test.ts` (9), `packages/mapper/test/auth-trace.test.ts` (27), `packages/engine/test/osv.test.ts` (11), `packages/engine/test/alt-guvenlik.test.ts` (6) | — |
| Ö-28 | Karne ve eksikler | tamam | `packages/mapper/test/scorecard-criteria.test.ts` (45), `packages/mapper/test/scorecard-score.test.ts` (15), `apps/web/e2e/karne.spec.ts` (11) | — |
| Ö-29 | Kod ve fark görüntüleyici | tamam | `packages/engine/test/diff.test.ts` (45), `packages/core/src/diff/lines.test.ts` (9), `apps/web/e2e/harita.spec.ts` (10) | — |
| Ö-30 | MCP: harita sorguları | kısmi | `packages/engine/test/mcp-tools.test.ts` (52), `packages/engine/test/mcp-engine.test.ts` (10), `tools/live/cnl-mcp.test.ts` (çalıştırılmadı) | canlı test çalıştırılmadı: CNL-MCP |
| Ö-31 | MCP: plan ve ilerleme bildirimi | kısmi | `packages/engine/test/mcp-tools.test.ts` (52), `packages/engine/test/plans.test.ts` (18), `packages/engine/test/mcp-engine.test.ts` (10), `tools/live/cnl-mcp.test.ts` (çalıştırılmadı) | canlı test çalıştırılmadı: CNL-MCP |
| Ö-32 | İzlenebilirlik sözleşmesi | tamam | `packages/engine/test/setup-level2.test.ts` (23), `apps/cli/test/init.test.ts` (5) | — |
| Ö-33 | Eksikleri ajana gönder | kısmi | `apps/web/src/queue-model.test.ts` (6), `apps/web/e2e/kuyruk.spec.ts` (5), `packages/engine/test/mcp-tools.test.ts` (52), `tools/live/cnl-mod.test.ts` (çalıştırılmadı) | canlı test çalıştırılmadı: CNL-MOD |
| Ö-34 | Ajanın sorusu | tamam | `packages/engine/test/mcp-engine.test.ts` (10), `packages/engine/test/mcp-tools.test.ts` (52) | — |
| Ö-35 | Bant ve pano | kısmi | `tools/mod/band.test.ts` (34), `packages/core/src/band/layout.test.ts` (15), `plugin/test/pane.test.tsx` (çalıştırılmadı) | canlı test çalıştırılmadı: CNL-MOD |
| Ö-36 | Emniyet kemeri | kısmi | `packages/core/src/guard/match.test.ts` (146), `packages/core/src/guard/decide.test.ts` (12), `packages/engine/test/guard-routes.test.ts` (43) | canlı test çalıştırılmadı: CNL-CC; bir güvenlik sınırı değildir, kalıplarla çalışır (docs/20 TH-24); Codex ve Gemini için yok |
| Ö-37 | Bütçe freni | tamam | `packages/core/src/budget/budget.test.ts` (43), `packages/engine/test/budget.test.ts` (21) | — |
| Ö-38 | Kontrol noktaları | tamam | `packages/engine/test/git-checkpoint.test.ts` (12), `packages/engine/test/auto-checkpoints.test.ts` (4), `packages/engine/test/checkpoint-routes.test.ts` (7) | — |
| Ö-39 | Raporlar | tamam | `packages/core/src/report/day.test.ts` (5), `packages/core/src/report/project.test.ts` (5), `packages/engine/test/reports-routes.test.ts` (10), `packages/engine/test/report-secrets.test.ts` (8) | — |
| Ö-40 | Önizleme tezgâhı | tamam | `packages/engine/test/preview-server.test.ts` (15), `packages/engine/test/preview-guard.test.ts` (13), `apps/web/e2e/onizleme.spec.ts` (2) | — |
| Ö-41 | Görsel zaman tüneli | tamam | `packages/engine/test/shots-book.test.ts` (14), `apps/web/src/preview/pixels.test.ts` (9) | — |
| Ö-42 | API deneme alanı | tamam | `packages/engine/test/preview-guard.test.ts` (13), `apps/web/src/preview/model.test.ts` (22) | — |
| Ö-43 | Kurulum sihirbazı | tamam | `packages/adapters/src/claude-code/setup.test.ts` (34), `packages/engine/test/setup.test.ts` (20), `apps/web/e2e/kurulum.spec.ts` (10) | npx ile çalışırken durum satırı ve kanca komutu kurulmaz (karar 0033 madde 31) |
| Ö-44 | Çoklu ajan | kısmi | `packages/adapters/src/codex/setup.test.ts` (33), `packages/adapters/src/gemini-cli/setup.test.ts` (26), `packages/engine/test/setup-agents.test.ts` (19), `apps/web/e2e/ajanlar.spec.ts` (5), `tools/live/cnl-codex.test.ts` (çalıştırılmadı), `tools/live/cnl-gemini.test.ts` (çalıştırılmadı) | canlı test çalıştırılmadı: CNL-CODEX, CNL-GEMINI; Codex ve Gemini için emniyet kemeri yok; Codex kullanımı tahmin (karar 0032) |
| Ö-45 | Masaüstü uygulaması | tamam | `apps/web/e2e/masaustu.spec.ts` (4), `apps/desktop/src/policy.test.ts` (16), `tools/desktop.test.ts` (7), `tools/pack.test.ts` (6) | yalnız Windows x64; imzasız (SmartScreen uyarır); güncelleme adresi yok; motor dosyaları asar dışında (TH-25); uygulamada silme düğmesi yok (karar 0033) |
| Ö-46 | İzlenebilir proje başlatıcı | tamam | `apps/cli/test/init.test.ts` (5) | — |

## 2. İlkeler (docs/24 §3)

| No | Ad | Durum | Kanıt (dosya ve geçen test sayısı) | Not ve bilinen sınır |
| --- | --- | --- | --- | --- |
| İ-01 | Yerel öncelik | tamam | `tools/architecture.test.ts` (8), `packages/engine/test/network.test.ts` (2), `packages/engine/test/data.test.ts` (15), `packages/engine/test/data-route.test.ts` (9), `apps/cli/test/data.test.ts` (13) | — |
| İ-02 | Sıfır belirteç | tamam | `tools/architecture.test.ts` (8), `packages/engine/test/alt-anlatici.test.ts` (6), `packages/mapper/test/samples.test.ts` (209), `packages/engine/test/network.test.ts` (2) | — |
| İ-03 | Önce izle, sonra dokun | tamam | `packages/engine/test/setup.test.ts` (20), `packages/engine/test/setup-level2.test.ts` (23), `packages/engine/test/setup-level3.test.ts` (40), `apps/web/e2e/kurulum.spec.ts` (10) | — |
| İ-04 | Belgelenmiş arayüz önce | tamam | `packages/adapters/src/claude-code/transcript.test.ts` (16), `packages/engine/test/replay.test.ts` (6), `packages/core/src/replay/replay.test.ts` (6) | — |
| İ-05 | Dürüst gösterge | tamam | `packages/core/src/forecast/forecast.test.ts` (28), `packages/core/src/usage/usage.test.ts` (13), `packages/engine/test/alt-tahmin.test.ts` (2), `packages/core/src/i18n/check.test.ts` (14) | — |
| İ-06 | Ajanı yavaşlatma | kısmi | `packages/engine/test/ingest.test.ts` (44), `apps/cli/test/hook.test.ts` (10), `packages/engine/test/perf-guard.test.ts` (3), `tools/live/cnl-cc.test.ts` (çalıştırılmadı) | canlı test çalıştırılmadı: CNL-CC |
| İ-07 | Sır saklanmaz | tamam | `packages/core/src/redact/redact.test.ts` (138), `packages/engine/test/ingest.test.ts` (44), `packages/engine/test/report-secrets.test.ts` (8), `packages/adapters/src/claude-code/private.test.ts` (13), `packages/adapters/src/codex/private.test.ts` (17), `packages/adapters/src/gemini-cli/private.test.ts` (16) | — |
| İ-08 | Yalnız bu makine | tamam | `packages/engine/test/hardening.test.ts` (25), `packages/engine/test/api.test.ts` (28), `apps/web/e2e/masaustu.spec.ts` (4), `packages/engine/test/preview-guard.test.ts` (13), `apps/web/e2e/onizleme.spec.ts` (2) | — |
| İ-09 | İki dil, iki kip | tamam | `packages/core/src/i18n/check.test.ts` (14), `apps/web/e2e/dil.spec.ts` (7) | — |
| İ-10 | Ajandan bağımsız çekirdek | tamam | `tools/architecture.test.ts` (8), `packages/adapters/src/contract.test.ts` (25) | — |
| İ-11 | Belirlenimci çekirdek | tamam | `tools/architecture.test.ts` (8), `packages/core/src/replay/replay.test.ts` (6) | — |
| İ-12 | Kanıtsız bulgu yok | tamam | `packages/core/src/map-model/model.test.ts` (6), `packages/mapper/test/detectors.test.ts` (67), `packages/core/src/map-model/findings.test.ts` (8), `packages/mapper/test/samples.test.ts` (209) | — |
| İ-13 | Proje içeriği talimat değil | tamam | `packages/engine/test/mcp-engine.test.ts` (10), `apps/web/e2e/xss.spec.ts` (4), `packages/core/src/report/doc.test.ts` (12) | — |

## 3. Eşikler ve kapsama

- ALT-ANLATICI: flows 6, lines 86, matched 86
- ALT-TAHMIN: forecasts 8, inRange 6, share 0.75, open 1, deviations 0 / 0.2857 / 0.1 / 0.1667 / 0.3125 / 0.2 / 0.0667 / 0.1667
- PRF-TARAMA: files 10002, firstScanMs 1712, updateMs 171,172,220,164,167, slowestUpdateMs 220
- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 2.9, processingMaxMs 44.4, streamSamples 572, streamP95Ms 156, streamMaxMs 174
- PRF-ARAYUZ: lines 5051, coldOpenMs 174, burstMessages 12, burstBytes 48744, burstLargestBytes 23063, firstPageLines 2020, firstDrawMs 156, scrollP95Ms 17, scrollMaxMs 21, liveLines 101, sockets 1, map A6
- PRF-ARAYUZ: part map, mapItems 2000, mapFirstDrawMs 73, mapRows 500, mapScrollP95Ms 4, mapScrollMaxMs 4

### Kapsama (docs/19 §10)

| Alan | Dosya | Satır | Kapsama | Hedef | Sonuç |
| --- | --- | --- | --- | --- | --- |
| core | 111 | 3579/3614 | %99,0 | %95 | tuttu |
| adapters | 37 | 2363/2402 | %98,3 | %90 | tuttu |
| mapper | 82 | 11054/11879 | %93,0 | %85 | tuttu |
| engine | 142 | 9391/9862 | %95,2 | %80 | tuttu |
| apps/web, bileşen mantığı (.ts) | 15 | 715/1187 | %60,2 | %60 | tuttu |
| apps/web, tümü (.ts ve .tsx) | 61 | 864/4023 | %21,4 | — | bilgi |
| apps/cli | 19 | 979/1137 | %86,1 | — | bilgi |

`apps/web` hedefi bileşen mantığı içindir: bileşenlerin yanındaki `.ts` dosyaları. Sayfaları çizen `.tsx` dosyaları tarayıcı testlerinde koşar, vitest'te koşmaz; "tümü" satırı bu payı gösterir.

## 4. Canlı testler

- CNL-CC: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)
- CNL-MCP: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)
- CNL-MOD: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)
- CNL-CODEX: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)
- CNL-GEMINI: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)

## 5. Açık bulgular (ILERLEME §7)

- A2 · plan · P10: portu tutan sürecin kimliği → İlk yayından sonra; README `netstat` ve `lsof` yolunu gösterir
- A2 · test · T3: POSIX izin denetimleri hiç koşmadı → İlk CI koşusunda
- A2 · test · T14: kapsama ölçümü → A4 kapısında ölçüldü ([kapi-A4](raporlar/kapi-A4.md) §7); son ölçüt A13
- A2 · test · T15: elle kurulmuş akışlardaki maliyetler ve 2.1.329 klasöründeki 2.1.90 sürümlü durum satırı → Gerçek kayıt gelince (A1.10 kaydı Enes'te); A3.9'da kayıt yoktu
- A4 · test · T2, T11: ALT-TAHMIN elle kurulmuş `tahmin-gorevler` akışıyla koşuyor; tahminlerin isabeti ölçülmedi → Gerçek kayıt gelince; kabul raporunda Enes'in adımı ([raporlar/kabul.md](raporlar/kabul.md), docs/23 §3 S2, S3)
- A5 · test · Yalnız envanterdeki dillerin (Go gibi) ortam okumaları görünmüyor; örnek dosyadaki ad `unusedInCode` listesine düşüyor (polyglot: `PORT`) → Bir dilin çözümleyicisi eklenince (B aşaması); A13'te yapılmadı, mercek "okunamadı" der
- A5 · test · Defter (`.ipynb`) içe aktarmaları okunmuyor; yalnız defterde kullanılan kütüphane "kullanılmıyor olabilir" görünür → B aşaması; A13'te yapılmadı
- A5 · test · compose dosya adını tanıyan ifade iki yerde yazılı → Dosyalardan biri değişirken
- A6 · test · T8: PRF-ARAYUZ'un 2.000 öğelik haritası yalnız dosya ve kütüphanelerden oluşuyor; kutular arası akışlar, API ve veri tabloları, varlık-ilişki çizimi ölçülmüyor → A13'te yapılmadı; B aşamasında ya da büyük bir gerçek projede yavaşlık görülürse
- A6 · test · T9: örnek projelerde tablo politikaları, yabancı anahtarlar, `provider` ve güven alanı karşılaştırılmıyor → A7: ALT-GUVENLIK satır güvenliği ve politikaları bad-app ile clean-app'te sınar; kalan alanlar A13'te eklenmedi, B aşaması
- A7 · test · T10: güvenlik merceğindeki bulgu düğmelerinin başlıklarında sözlük işareti yok → A13'te değişmedi; erişilebilirlik kabulü Enes'in el testinde (docs/23)
- A7 · test · T11: sırrı örten `«gizli»` sabiti çekirdekten dışa aktarılmadığı için mapper'da ikinci kez yazılı → Dosyalardan biri değişirken
- A11 · sade dil · P24, P25: sözlükteki iki terimin (Atölye'de "Emniyet kemeri" bölümü ile koddaki `guard` adı) adlandırması → A13 sade dil düzeltmesinde arayüz ve README "Emniyet kemeri / Safety belt" adında birleşti; kod adı `guard` kalır. Son karar DK3'te Enes'in
- A11 · güvenlik · Ajanın geri tutulan kontrol noktasında Atölye git kaydını 2 dakika boyunca (60 × 2 sn) boşuna yeniden sorar → A13'te yapılmadı; ilk yayından sonra
- A12 · plan · B8: sözleşme yalnız `CLAUDE.md` ya da `AGENTS.md`'ye yazılır; `GEMINI.md`'ye yazılmaz, araç adlarının öneki istemciye göre değişmez (docs/12 §8) → B aşamasında; Enes'in önceliğine göre (A13'te yapılmadı)
- A12 · plan · B10: arayüzde Claude Code kurulumuna özgü iki kural kalır: sınama adımının nedenleri ve sihirbazın ilk adımı → A13'te yapılmadı; ilk yayından sonra
- A12 · plan · B17: Gemini kancayı temizlenmiş ortamda koşar; `SEYIR_HOME` ileticiye geçmez, iletici varsayılan klasördeki motoru arar → A13'te yapılmadı; ilk yayından sonra
- A13 · güvenlik · G10: motor dosyaları asar dışında, bütünlük denetimi onları kapsamaz → İlk yayından sonra: motor dosyalarının SHA-256 listesi asar içinde, yüklemeden önce karşılaştırma (karar 0033 madde 28)
- A13 · plan · P5: Windows uygulamasında veri silme düğmesi yok; silme `npx` ile komut satırından → İlk yayından sonra
- A13 · plan · P7: `seyir doctor` Windows'ta Seyir klasörünün ACL'sini denetlemez → İlk yayından sonra
- A13 · plan · P10: `/api/v1/health` içinde `minPlugin` yok → Eklenti ile motor sözleşmesi ilk kez değiştiğinde
- A13 · plan · P11: CI'de `release` işi yok → İlk yayından önce, Enes'in kararlarıyla
- A13 · plan · P16: `pnpm dev` betiği yok; CLAUDE.md onu "motor ve Atölye, izleme kipinde" diye anar → İlk yayından sonra
- A13 · sade dil · S14: sözlükte "Bağlantı anahtarı" girdisi yok → İlk yayından sonra
- A13 · test · U10: ekran görüntüsü tarayıcısında WebRTC (UDP), izin ve indirme reddi tarayıcı içinde sınanmadı → İlk yayından sonra
- A13 · test · U12: motorun başlayamadığı durumdaki hata metinleri ve `doctor`'un bakım kilidi iletisi uçtan uca sınanmadı → İlk yayından sonra

## 6. Bilinen sınırlar (SECURITY.md)

- The port while the engine is stopped
- The engine files of the Windows app
- Setup backups are full copies
- The safety belt (guard) is not a security boundary

## 7. Enes'in tamamlayacağı

- docs/23 §3 (beş soru testi) ve §5 (dayanıklılık): yayından önce bu raporla birlikte.
- Canlı testler (§4) ve DK1–DK3 doğrulama kapıları (ILERLEME §1).
