# 24 · İzlenebilirlik

Her özelliğin ve her ilkenin hangi aşamada yazıldığını ve hangi testle kanıtlandığını gösterir. A13'te tablolar gerçek test dosyalarının adlarıyla güncellendi; kabul raporu ([raporlar/kabul.md](../raporlar/kabul.md)) bu tablolardan doldurulur.

Dosya adlarında kısaltmalar:

| Kısaltma | Klasör |
| --- | --- |
| `core:` | `packages/core/src/` |
| `adp:` | `packages/adapters/src/` |
| `map:` | `packages/mapper/test/` |
| `eng:` | `packages/engine/test/` |
| `cli:` | `apps/cli/test/` |
| `web:` | `apps/web/src/` |
| `e2e:` | `apps/web/e2e/` |
| `live:` | `tools/live/` (canlı testler; bu sürümde çalıştırılmadı) |

Her test dosyası ilk satırlarında grup kimliğini taşır (`// group: …`). Bir grubun bütün dosyaları `tools/groups.ts` ve kapı raporundan bulunur; aşağıda her özelliğin asıl kanıtı olan dosyalar yazılıdır.

## 1. Sorular ve özellikler

| Soru | Özellikler |
| --- | --- |
| S1 Şu an ne yapıyor? | Ö-01…Ö-06, Ö-08…Ö-10, Ö-35 |
| S2 Neresinde, ne kadar kaldı? | Ö-11, Ö-12, Ö-16, Ö-31 |
| S3 Ne kadar, sınır ne zaman? | Ö-07, Ö-13, Ö-14, Ö-15, Ö-37 |
| S4 Ne var, nerede? | Ö-17…Ö-27, Ö-29, Ö-30 |
| S5 Ne eksik, sırada ne var? | Ö-28, Ö-32, Ö-33, Ö-34, Ö-46 |
| Göster | Ö-40, Ö-41, Ö-42 |
| Koruma ve kayıt | Ö-36, Ö-38, Ö-39 |
| Platform | Ö-43, Ö-44, Ö-45 |

## 2. Özellik → aşama → doküman → test

| No | Özellik | Aşama | Doküman | Test grupları | Kanıtlayan dosyalar |
| --- | --- | --- | --- | --- | --- |
| Ö-01 | Geçmişi içe aktarma | A1 | 06 §5 | BRM-KAYIT, ENT-DEPO | `adp:claude-code/transcript.test.ts`, `eng:import-history.test.ts`, `cli:import.test.ts` |
| Ö-02 | Canlı akış | A2 | 04 §6.1, 05 §6 | ENT-ALICI, ENT-AKIS, PRF-ALIM, CNL-CC | `eng:ingest.test.ts`, `eng:stream.test.ts`, `eng:perf-intake.test.ts`, `live:cnl-cc.test.ts` (çalıştırılmadı) |
| Ö-03 | Anlatıcı | A3 | 08 | BRM-KOMUT, BRM-ANLATICI, BRM-DIL, ALT-ANLATICI | `core:narrator/narrator.test.ts`, `core:classify/classify.test.ts`, `eng:alt-anlatici.test.ts` |
| Ö-04 | "Şu an" kartı (ve yanındaki proje binası, karar 0035) | A3 | 08 §5, 17 §2 | BRM-ANLATICI, BRM-OTURUM, U2U-IZLE | `core:narrator/narrator.test.ts` ("the now card"), `core:session/states.test.ts`, `web:workshop/scene-model.test.ts`, `web:workshop/layout.test.ts`, `web:workshop/motion.test.ts`, `e2e:izle.spec.ts` ("the building puts the agent…") |
| Ö-05 | Oturum listesi ve durumlar | A2 | 07 §2 | BRM-OTURUM, ENT-API | `core:session/reduce.test.ts`, `core:session/states.test.ts`, `eng:tracker.test.ts`, `eng:api.test.ts` |
| Ö-06 | Alt ajan ağacı | A3 | 07 §3 | BRM-OTURUM, BRM-ANLATICI, U2U-IZLE | `core:session/reduce.test.ts`, `core:narrator/agent-lines.test.ts`, `e2e:izle.spec.ts` |
| Ö-07 | Sayaçlar | A2 | 07 §4–5 | BRM-KULLANIM, BRM-OTEL, ENT-API | `core:usage/usage.test.ts`, `adp:claude-code/otlp.test.ts`, `adp:claude-code/prices.test.ts` |
| Ö-08 | Zaman çizelgesi ve özet | A3 | 07 §6 | ALT-ANLATICI, U2U-IZLE | `eng:alt-anlatici.test.ts`, `e2e:izle.spec.ts` |
| Ö-09 | Bildirimler | A3 | 09 §8 | ENT-AKIS, U2U-IZLE | `core:alerts/book.test.ts`, `eng:alerts.test.ts`, `e2e:izle.spec.ts` |
| Ö-10 | Kipler ve sözlükçe | A3 | 03 §3, 08 §6 | BRM-DIL, U2U-DIL | `core:i18n/check.test.ts`, `core:narrator/gloss.test.ts`, `e2e:dil.spec.ts` |
| Ö-11 | Plan ve ilerleme | A4 | 09 §3 | BRM-PLAN, BRM-TAHMIN | `core:plan/parse.test.ts`, `core:plan/progress.test.ts`, `eng:plans.test.ts` |
| Ö-12 | Süre tahmini | A4 | 09 §4 | BRM-TAHMIN, ALT-TAHMIN | `core:forecast/forecast.test.ts`, `eng:alt-tahmin.test.ts` |
| Ö-13 | Belirteç ve maliyet tahmini | A4 | 09 §4 | BRM-TAHMIN, ALT-TAHMIN | `core:forecast/forecast.test.ts`, `core:session/pace.test.ts`, `eng:alt-tahmin.test.ts` |
| Ö-14 | Sınır tahmini | A4 | 09 §5 | BRM-TAHMIN, CNL-CC | `eng:limits.test.ts`, `core:forecast/forecast.test.ts`, `live:cnl-cc.test.ts` (çalıştırılmadı) |
| Ö-15 | Bağlam tahmini | A4 | 09 §6 | BRM-TAHMIN, BRM-KANCA | `core:session/pace.test.ts`, `adp:claude-code/statusline.test.ts` |
| Ö-16 | Takılma belirtileri | A4 | 09 §7 | BRM-TAKILMA, ENT-AKIS | `core:forecast/stuck.test.ts`, `core:alerts/book-a4.test.ts` |
| Ö-17 | Envanter ve katmanlar | A5 | 10 §2–3 | BRM-TARAYICI, ALT-HARITA | `map:scanner.test.ts`, `map:layers.test.ts`, `map:samples.test.ts` |
| Ö-18 | Mimari harita ve canlı ısı | A6 | 10 §11, 17 §3 | U2U-HARITA, ENT-AKIS | `eng:heat.test.ts`, `web:map/model.test.ts`, `e2e:harita.spec.ts` |
| Ö-19 | API merceği | A6 | 10 §6.2 | BRM-DEDEKTOR, ALT-HARITA | `map:endpoints-next.test.ts`, `map:endpoints-python.test.ts`, `map:endpoints-script.test.ts` |
| Ö-20 | Veritabanı merceği | A6 | 10 §6.3 | BRM-DEDEKTOR, ALT-HARITA | `map:database-orm.test.ts`, `map:database-sql.test.ts`, `map:alembic.test.ts` |
| Ö-21 | Model merceği | A6 | 10 §7 | BRM-DEDEKTOR, ALT-HARITA | `map:app-model-calls.test.ts`, `map:samples.test.ts` |
| Ö-22 | Bağımlılık çizgesi ve etki | A5 | 10 §5 | BRM-CIZGE, ALT-HARITA | `map:graph.test.ts` |
| Ö-23 | Kütüphaneler | A5 | 10 §8.1 | BRM-TARAYICI, ALT-HARITA | `map:libraries.test.ts`, `map:manifests.test.ts` |
| Ö-24 | Ortam değişkenleri | A5 | 10 §8.2 | BRM-DEDEKTOR, GUV-SIR | `map:env-lens.test.ts`, `map:detectors.test.ts` |
| Ö-25 | Arayüz merceği | A6 | 10 §8.3 | BRM-DEDEKTOR, ALT-HARITA | `map:app-ui.test.ts` |
| Ö-26 | Test merceği | A6 | 10 §8.4 | BRM-DEDEKTOR, BRM-KANCA | `map:app-tests.test.ts`, `map:run-kinds.test.ts` |
| Ö-27 | Güvenlik görünümü | A7 | 11 §3 | BRM-GUVENLIK, ALT-GUVENLIK | `map:security-code.test.ts`, `map:security-secrets.test.ts`, `map:auth-trace.test.ts`, `eng:osv.test.ts`, `eng:alt-guvenlik.test.ts` |
| Ö-28 | Karne ve eksikler | A7 | 11 §4–5 | BRM-KARNE, U2U-KARNE | `map:scorecard-criteria.test.ts`, `map:scorecard-score.test.ts`, `e2e:karne.spec.ts` |
| Ö-29 | Kod ve fark görüntüleyici | A6 | 18 §4 | GUV-YOL, ENT-API, U2U-HARITA | `eng:diff.test.ts`, `core:diff/lines.test.ts`, `e2e:harita.spec.ts` |
| Ö-30 | MCP: harita sorguları | A8 | 12 §3 | BRM-MCP, ENT-MCP, CNL-MCP | `eng:mcp-tools.test.ts`, `eng:mcp-engine.test.ts`, `live:cnl-mcp.test.ts` (çalıştırılmadı) |
| Ö-31 | MCP: plan ve ilerleme bildirimi | A8 | 12 §3 | BRM-MCP, BRM-PLAN, ENT-MCP, CNL-MCP | `eng:mcp-tools.test.ts`, `eng:plans.test.ts`, `eng:mcp-engine.test.ts`, `live:cnl-mcp.test.ts` (çalıştırılmadı) |
| Ö-32 | İzlenebilirlik sözleşmesi | A8 | 12 §6 | ENT-KURULUM | `eng:setup-level2.test.ts`, `cli:init.test.ts` |
| Ö-33 | Eksikleri ajana gönder | A7, A8, A9 | 11 §5, 12 §5 | U2U-KARNE, ENT-AKIS, BRM-MCP, ENT-MCP, CNL-MOD | `web:queue-model.test.ts`, `e2e:kuyruk.spec.ts`, `eng:mcp-tools.test.ts`, `live:cnl-mod.test.ts` (çalıştırılmadı) |
| Ö-34 | Ajanın sorusu | A8 | 12 §3 | ENT-MCP, ENT-AKIS | `eng:mcp-engine.test.ts`, `eng:mcp-tools.test.ts` |
| Ö-35 | Bant ve pano | A9 | 13 | BRM-MOD, CNL-MOD | `tools/mod/band.test.ts`, `core:band/layout.test.ts`, `plugin/test/pane.test.tsx` (`claude plugin test` ile, CNL-MOD; çalıştırılmadı) |
| Ö-36 | Emniyet kemeri | A11 | 15 §2 | BRM-KORUMA, ENT-ALICI, CNL-CC | `core:guard/match.test.ts`, `core:guard/decide.test.ts`, `eng:guard-routes.test.ts` |
| Ö-37 | Bütçe freni | A11 | 15 §3 | BRM-KULLANIM, ENT-ALICI | `core:budget/budget.test.ts`, `eng:budget.test.ts` |
| Ö-38 | Kontrol noktaları | A11 | 15 §4 | ENT-DEPO, ENT-API | `eng:git-checkpoint.test.ts`, `eng:auto-checkpoints.test.ts`, `eng:checkpoint-routes.test.ts` |
| Ö-39 | Raporlar | A11 | 15 §5 | ALT-ANLATICI, GUV-SIR, ENT-API | `core:report/day.test.ts`, `core:report/project.test.ts`, `eng:reports-routes.test.ts`, `eng:report-secrets.test.ts` |
| Ö-40 | Önizleme tezgâhı | A10 | 14 §2–3 | ENT-ONIZLEME, GUV-ONIZLEME, U2U-ONIZLEME | `eng:preview-server.test.ts`, `eng:preview-guard.test.ts`, `e2e:onizleme.spec.ts` |
| Ö-41 | Görsel zaman tüneli | A10 | 14 §4–5 | ENT-ONIZLEME, U2U-ONIZLEME | `eng:shots-book.test.ts`, `web:preview/pixels.test.ts` |
| Ö-42 | API deneme alanı | A10 | 14 §6 | GUV-ONIZLEME, ENT-ONIZLEME | `eng:preview-guard.test.ts`, `web:preview/model.test.ts` |
| Ö-43 | Kurulum sihirbazı | A2, A3 | 06 §7 | ENT-KURULUM, U2U-KURULUM | `adp:claude-code/setup.test.ts`, `eng:setup.test.ts`, `e2e:kurulum.spec.ts` |
| Ö-44 | Çoklu ajan | A12 | 16 | ENT-BAGDASTIRICI, ENT-KURULUM, U2U-KURULUM, CNL-CODEX, CNL-GEMINI | `adp:codex/setup.test.ts`, `adp:gemini-cli/setup.test.ts`, `eng:setup-agents.test.ts`, `e2e:ajanlar.spec.ts`, `live:cnl-codex.test.ts` ve `live:cnl-gemini.test.ts` (çalıştırılmadı) |
| Ö-45 | Masaüstü uygulaması | A13 | 21 §4 | U2U-IZLE (paketlenmiş uygulamada), GUV-YEREL, ENT-KURULUM | `e2e:masaustu.spec.ts`, `apps/desktop/src/policy.test.ts`, `tools/desktop.test.ts`, `tools/pack.test.ts` |
| Ö-46 | İzlenebilir proje başlatıcı | A8 | 12 §6 | ENT-KURULUM, BRM-PLAN | `cli:init.test.ts` |

## 3. İlke → test

| İlke | Kanıtlayan test |
| --- | --- |
| İ-01 Yerel öncelik | BRM-MIMARI (ağ kitaplığı yalnız `engine` içinde `Registry` portunda; `tools/architecture.test.ts`); GUV-YEREL (dış istek anahtarları kapalıyken motor hiçbir dış adrese bağlanmaz: ağ sahtesi her çağrıda testi düşürür; `eng:network.test.ts`); veri dışa aktarma ve silme (`eng:data.test.ts`, `eng:data-route.test.ts`, `cli:data.test.ts`) |
| İ-02 Sıfır belirteç | BRM-MIMARI (`core`, `mapper`, `adapters` model kitaplığı almaz; `tools/architecture.test.ts`); ALT-ANLATICI ve ALT-HARITA model anahtarı olmadan koşar (`eng:alt-anlatici.test.ts`, `map:samples.test.ts`); GUV-YEREL (dış istek anahtarları kapalıyken motor hiçbir dış adrese, dolayısıyla hiçbir model sağlayıcısına bağlanmaz; `eng:network.test.ts`) |
| İ-03 Önce izle, sonra dokun | ENT-KURULUM (plan yazmaz; onaysız `apply` reddedilir; yedek ve geri alma; `eng:setup.test.ts`, `eng:setup-level2.test.ts`, `eng:setup-level3.test.ts`); U2U-KURULUM (`e2e:kurulum.spec.ts`) |
| İ-04 Belgelenmiş arayüz önce | BRM-KAYIT (hoşgörü ve tanınma oranı; `adp:claude-code/transcript.test.ts`); TKR-OYNAT (kayıt dosyası olmadan tam oturum; `eng:replay.test.ts`, `core:replay/replay.test.ts`) |
| İ-05 Dürüst gösterge | BRM-TAHMIN (ret nedenleri; `core:forecast/forecast.test.ts`); BRM-KULLANIM (`provenance`; `core:usage/usage.test.ts`); ALT-TAHMIN (aralığa düşme oranı; `eng:alt-tahmin.test.ts`); BRM-DIL ("güvenli" sözcüğü ileti kataloğunda güvenlik bağlamında geçmez; `core:i18n/check.test.ts`) |
| İ-06 Ajanı yavaşlatma | ENT-ALICI (bozuk gövdede `204`, yük altında gecikme, motor yokken kanca engellemez; `eng:ingest.test.ts`, `cli:hook.test.ts`, `eng:perf-guard.test.ts`); CNL-CC (gerçek oturumda kanca ve telemetri gecikmesi; `live:cnl-cc.test.ts`, çalıştırılmadı) |
| İ-07 Sır saklanmaz | BRM-SIR (`core:redact/redact.test.ts`); GUV-SIR (`eng:ingest.test.ts`, `eng:report-secrets.test.ts`, `adp:*/private.test.ts`) |
| İ-08 Yalnız bu makine | GUV-YEREL (`eng:hardening.test.ts`, `eng:api.test.ts`, `e2e:masaustu.spec.ts`); GUV-ONIZLEME (`eng:preview-guard.test.ts`, `e2e:onizleme.spec.ts`) |
| İ-09 İki dil, iki kip | BRM-DIL (`core:i18n/check.test.ts`); U2U-DIL (`e2e:dil.spec.ts`) |
| İ-10 Ajandan bağımsız çekirdek | BRM-MIMARI (`tools/architecture.test.ts`); ENT-BAGDASTIRICI (`adp:contract.test.ts`) |
| İ-11 Belirlenimci çekirdek | BRM-MIMARI (saat ve rastgelelik yok; `tools/architecture.test.ts`); TKR-OYNAT (`core:replay/replay.test.ts`) |
| İ-12 Kanıtsız bulgu yok | BRM-DEDEKTOR (boş ya da eksik kanıtlı öğe şemadan geçmez; `core:map-model/model.test.ts`, `map:detectors.test.ts`); BRM-GUVENLIK (bulgu kimliği ve kanıtı; `core:map-model/findings.test.ts`); ALT-HARITA (her örnek projede harita şemadan geçer ve her kanıt örneğin bir dosyasının var olan bir satırını gösterir; `map:samples.test.ts`) |
| İ-13 Proje içeriği talimat değil | GUV-ENJ (`eng:mcp-engine.test.ts`); GUV-XSS (`e2e:xss.spec.ts`, `core:report/doc.test.ts`) |

## 4. Kabul tablosu

[raporlar/kabul.md](../raporlar/kabul.md) her özellik için durumu (tamam, kısmi, yok), kanıtı (test dosyası ve sayısı) ve bilinen sınırı yazar.
