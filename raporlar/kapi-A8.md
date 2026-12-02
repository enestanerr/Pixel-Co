# Kapı raporu · A8

## 1. Özet

**Koşullu geçti.**

- **Kapı komutu:** temiz ağaçta geçti (`eb79347`, işlenmemiş dosya 0). Bu kapının bütün grupları yeşil:

  | Grup | Test |
  | --- | --- |
  | BRM-MCP | 45 |
  | ENT-MCP | 17 |
  | GUV-ENJ | 2 |
  | ENT-KURULUM | 73 |
  | ENT-AKIS | 85 |
  | BRM-PLAN | 94 |

  Önceki aşamaların grupları da yeşil. CNL-MCP yazıldı, çalıştırılmadı.
- **Denetçiler:** güvenlik ve plan uyumu denetçileri çalıştı. 16 bulgu geldi; biri yüksek. Hepsi bu kapıda düzeltildi (karar 0028). Ertelenen bulgu yok.
- **Neden koşullu:** MCP gerçek bir Claude Code oturumunda denenmedi (CNL-MCP). Şunlar Enes'te (§9): sunucunun bağlı görünmesi, ajanın aracı çağırması, Atölye'de planın görünmesi, çalışan Claude Code'un `.claude.json` girdisini koruması.

<!-- gate:auto:start -->
Komutun hükmü: **koşullu (canlı testler çalıştırılmadı)** · aşama A8 · HEAD eb79347 · işlenmemiş dosya 0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 282 ms |
| tsc tsconfig.json | geçti | 548 ms |
| tsc packages/adapters/tsconfig.json | geçti | 265 ms |
| tsc packages/core/tsconfig.json | geçti | 323 ms |
| tsc packages/engine/tsconfig.json | geçti | 607 ms |
| tsc packages/mapper/tsconfig.json | geçti | 403 ms |
| tsc apps/cli/tsconfig.json | geçti | 524 ms |
| tsc apps/web/e2e/tsconfig.json | geçti | 339 ms |
| tsc apps/web/tsconfig.json | geçti | 439 ms |
| dependency-cruiser | geçti | 1098 ms |
| unit tests (core, adapters, architecture) | geçti | 1184 ms |
| vitest (140 files) | geçti | 72395 ms |
| playwright (9 files) | geçti | 167985 ms |

## 3. Test grupları

| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |
| --- | --- | --- | --- | --- | --- | --- |
| BRM-MIMARI | 3 | 18 | 18 | 0 | 0 |  |
| BRM-DIL | 3 | 26 | 26 | 0 | 0 |  |
| BRM-OLAY | 3 | 53 | 53 | 0 | 0 |  |
| BRM-SIR | 3 | 145 | 145 | 0 | 0 |  |
| BRM-KANCA | 5 | 67 | 67 | 0 | 0 |  |
| BRM-OTEL | 2 | 14 | 14 | 0 | 0 |  |
| BRM-KAYIT | 4 | 28 | 28 | 0 | 0 |  |
| ENT-DEPO | 4 | 66 | 66 | 0 | 0 |  |
| ENT-ALICI | 2 | 38 | 38 | 0 | 0 |  |
| BRM-OTURUM | 3 | 173 | 173 | 0 | 0 |  |
| BRM-KULLANIM | 3 | 24 | 24 | 0 | 0 |  |
| ENT-API | 17 | 88 | 88 | 0 | 0 |  |
| **ENT-AKIS** | 11 | 85 | 85 | 0 | 0 |  |
| **ENT-KURULUM** | 7 | 73 | 73 | 0 | 0 |  |
| GUV-YEREL | 17 | 174 | 174 | 0 | 0 |  |
| GUV-SIR | 11 | 67 | 67 | 0 | 0 |  |
| TKR-OYNAT | 4 | 17 | 17 | 0 | 0 |  |
| PRF-ALIM | 1 | 1 | 1 | 0 | 0 |  |
| CNL-CC | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| BRM-KOMUT | 4 | 117 | 117 | 0 | 0 |  |
| BRM-ANLATICI | 6 | 147 | 147 | 0 | 0 |  |
| ALT-ANLATICI | 1 | 6 | 6 | 0 | 0 |  |
| U2U-IZLE | 1 | 14 | 14 | 0 | 0 |  |
| U2U-KURULUM | 1 | 7 | 7 | 0 | 0 |  |
| U2U-DIL | 1 | 7 | 7 | 0 | 0 |  |
| ERS-ARAYUZ | 1 | 8 | 8 | 0 | 0 |  |
| GUV-XSS | 1 | 4 | 4 | 0 | 0 |  |
| PRF-ARAYUZ | 1 | 2 | 2 | 0 | 0 |  |
| **BRM-PLAN** | 5 | 94 | 94 | 0 | 0 |  |
| BRM-TAHMIN | 8 | 82 | 82 | 0 | 0 |  |
| BRM-TAKILMA | 1 | 16 | 16 | 0 | 0 |  |
| ALT-TAHMIN | 1 | 2 | 2 | 0 | 0 |  |
| BRM-TARAYICI | 7 | 268 | 268 | 0 | 0 |  |
| BRM-CIZGE | 1 | 22 | 22 | 0 | 0 |  |
| BRM-DEDEKTOR | 18 | 288 | 288 | 0 | 0 |  |
| ENT-DIZIN | 5 | 21 | 21 | 0 | 0 |  |
| GUV-YOL | 6 | 112 | 112 | 0 | 0 |  |
| PRF-TARAMA | 1 | 1 | 1 | 0 | 0 |  |
| ALT-HARITA | 1 | 200 | 200 | 0 | 0 |  |
| U2U-HARITA | 3 | 38 | 38 | 0 | 0 |  |
| BRM-GUVENLIK | 9 | 133 | 133 | 0 | 0 |  |
| BRM-KARNE | 5 | 91 | 91 | 0 | 0 |  |
| ALT-GUVENLIK | 1 | 6 | 6 | 0 | 0 |  |
| U2U-KARNE | 2 | 21 | 21 | 0 | 0 |  |
| **BRM-MCP** | 1 | 45 | 45 | 0 | 0 |  |
| **ENT-MCP** | 3 | 17 | 17 | 0 | 0 |  |
| **GUV-ENJ** | 1 | 2 | 2 | 0 | 0 |  |
| **CNL-MCP** | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- CNL-MCP: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)

## 5. Eşikler

- ALT-TAHMIN: forecasts 8, inRange 6, share 0.75, open 1, deviations 0 / 0.2857 / 0.1 / 0.1667 / 0.3125 / 0.2 / 0.0667 / 0.1667
- ALT-ANLATICI: flows 6, lines 86, matched 86
- PRF-TARAMA: files 10002, firstScanMs 1820, updateMs 191,180,189,185,174, slowestUpdateMs 191
- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 3.4, processingMaxMs 397.5, streamSamples 572, streamP95Ms 157, streamMaxMs 421
- PRF-ARAYUZ: lines 5051, coldOpenMs 133, burstMessages 12, burstBytes 48514, burstLargestBytes 23063, firstPageLines 2020, firstDrawMs 143, scrollP95Ms 17, scrollMaxMs 21, liveLines 101, sockets 1, map A6
- PRF-ARAYUZ: part map, mapItems 2000, mapFirstDrawMs 72, mapRows 500, mapScrollP95Ms 4, mapScrollMaxMs 4
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Bu kapıda iki denetçi çalıştı:

- `guvenlik-denetcisi` (S): 8 bulgu, beşi orta, üçü düşük;
- `plan-uyum-denetcisi` (P): 8 bulgu, biri yüksek, üçü orta, dördü düşük.

Hepsi `99d06a1` ile düzeltildi ve birer testle sabitlendi. Kararların ayrıntısı karar 0028'de.

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| P1 (yüksek) | Harita yokken (ilk tarama, düşen tarama, reddedilen klasör) `find` ve `gaps` kitaplıktan şema hatası dönüyordu; sözleşmenin ilk adımı tam bu araçları istiyor | Dört okuyan araç her durumda kendi çıktı şemasına uyar ve "harita hazırlanıyor" gibi düzeltilebilir bir cevap verir. Gerçek istemciyle dört durumun testi |
| S1 | Aynı metinli soru, durumu ve oturumu ne olursa olsun eski cevabı alıyordu; günler önceki bir "evet" yeni soruya onay sayılabilirdi | Yalnız bekleyen soruya ya da aynı oturuma bağlanır; sonuçlanan soru 5 dakika sonra unutulur (0028 madde 15) |
| S2 | `project` verilmeyince araçlar en son etkin oturumun projesini alıyordu; oturumu izlenmeyen bir istemci başka projenin görevini alabilirdi | `next_task` ve `ask_user` `project` ister (kök ya da içindeki klasör, en uzun eşleşen kök); her cevap kökü adlandırır (madde 4) |
| S3 | Sözleşme farkı projenin talimat dosyasındaki ESC ve OSC 52 dizilerini terminale olduğu gibi basıyordu | Komut satırının yazdığı her satırda denetim karakterleri görünür biçime çevrilir (madde 27b) |
| S4 | Etiket karakterleri, yumuşak tire, görünmez işleçler, değişke seçicileri ve benzer açılı tırnaklar veri işaretinden geçiyordu | `\p{Cf}`, etiket bloğu ve seçiciler atılır; benzer tırnaklar düz tırnak olur (madde 8) |
| S5 | Projenin `.mcp.json` dosyası ya da `local` kapsam aynı adla başka bir sunucu tanımlayıp kullanıcı kapsamının önüne geçebiliyordu | Durum `foreign` olur, sihirbaz uyarır; dosyalar yalnız okunur (madde 19) |
| S6 | Kod çitindeki işaretler bölüm sayılıyordu; dosyalar boyut sınırsız okunuyordu | Çit içi işaretler sayılmaz, kapanmamış çitte yazılmaz; 1 MiB ve 8 MiB sınırları (madde 25, 27a) |
| S7 | Yapılandırılmış cevap bildirim cümlesini taşımıyordu | Her cevapta sabit `notice` alanı (madde 8) |
| S8 | 200 kontrol noktası sınırı ajan ile kişi arasında ortaktı | Sınır kaydı yapan başına (madde 17) |
| P2 | Ajanın notu ve biten adımı kişiye hiç görünmüyordu | Anlatıcıya `plan.step` (bitti) ve `note.logged` satırları; docs/08 §4 (madde 30a) |
| P3 | Kişinin elle yazdığı görev ve cevabı sır süzgecinden geçmiyordu | Süzgeç ve denetim karakteri temizliği; boş kalan metin `422` (madde 8) |
| P4 | `make-trackable` sözleşmenin nasıl ekleneceğini söylemiyordu | Kişiden `seyir setup --contract` ya da Bağlantı sayfasını ister; docs/12 §4 (madde 30b) |
| P5 | `ask_user` açıklaması istemcinin kendi soru aracını öncelikli saymıyordu | Açıklamaya eklendi |
| P6 | `step_update`, `next_task` ve `ask_user` metinleri kökü adlandırmıyordu | Kök satırı eklendi |
| P7 | docs/06 §7.3 ve docs/04 §5 koddan geri kalmıştı; bazı yorumlar yanlış madde numarası anıyordu | Belgeler ve yorumlar düzeltildi |
| P8 | MCP planı ile plan dosyasının birlikte olduğu motor testi yoktu; plan dosyasının adımında `step_update` ilerleme vermiyordu | Test eklendi; cevap her kaynakta yüzde, kalan adım ve kaynağı söyler (madde 30c) |

Kapı koşularında bulunup düzeltilenler:

| Konu | Nasıl düzeltildi |
| --- | --- |
| Köprü testi kendi HTTP sunucusunu açıyordu; ağ yalnız motorda olabilir (dependency-cruiser) | Sahte motor, motorun kendi dinleyicisiyle çalışır (`060ebc7`) |
| A6'nın 4.000 nesneli git zaman testi kapının paralel yükünde 2.127 ms sürdü (sınır 2.000) | Sınırı aynı kalarak tek başına koşan ölçüm projesine taşındı (`perf-git-vet.test.ts`, karar 0018) (`99d06a1`) |
| 512 KiB'i aşan gövde testi soket yarışıyla `ECONNRESET` alıyordu | `413` denetimi süreç içinden, `app.fetch` ile; 401, 403 ve 405 HTTP üzerinden kaldı (`99d06a1`) |
| `ask_user` artık `project` istediği için uçtan uca testlerin ajan yardımcısı | Kuyruk ve erişim testleri proje kökünü verir; 20 test geçti |

## 7. Doğrulananlar

- **Kapı:** `node tools/gate.ts A8` temiz ağaçta üç kez koştu.
  - İlk koşu `86ccd82`'de bağımlılık kuralında kaldı.
  - İkinci koşu `060ebc7`'de iki testte kaldı: 2.828 testten 2'si (§6).
  - Üçüncü koşu `eb79347`'de geçti: 140 vitest dosyası (72,4 sn), 9 Playwright dosyası (168,0 sn).
- **Gerçek istemci:** ENT-MCP, `@modelcontextprotocol/client` 2.4.0 ile şunları sınar:
  - araç, istem ve kaynak listesi;
  - her aracın çağrısı;
  - belirteçsiz `401`, yabancı `Origin` `403`, öteki yöntem `405`, büyük gövde `413`;
  - stdio köprüsü, 2026-07-28 ve eski kipte.
- **Enjeksiyon (GUV-ENJ):** dosya adına, koddaki yoruma ve README'ye ekili talimat cümleleri `find`, `project_map`, `gaps` ve `impact` cevaplarında yalnız veri işaretinin içinde kalıyor. Bildirim satırından önce, yönergelerde ya da açıklamalarda hiç görünmüyorlar.
- **Kurulum (ENT-KURULUM):**
  - seviye 2 planı, uygulaması ve geri alması geçici bir `CLAUDE_CONFIG_DIR` içinde sınandı; belirteç farkta ve sayfada gizli;
  - sözleşme boş dosyaya, dolu dosyaya, zaten ekli dosyaya, CRLF ve İngilizce dosyaya yazıldı ve kaldırıldı; işaretlerin dışı bayt bayt aynı kaldı.
- **Plan:** `seyir init` iskeletinin `PLAN.md` dosyası çekirdeğin plan ayrıştırıcısıyla adımlara çözülüyor (BRM-PLAN). Ajanın planı plan dosyasının önüne geçiyor.
- **Gizlilik:**
  - araçlar komut çalıştırmıyor, proje dosyası yazmıyor, ağ isteği yapmıyor;
  - hiçbir test gerçek `~/.claude`, `~/.claude.json` ya da `~/.seyir` klasörüne yazmadı, gerçek `claude` komutunu çalıştırmadı.
- **ILERLEME §5 satır 10:** kitaplık tarafı belgeden okundu ve farklı çıktı. `input_required` ile sunucu istemciden girdi istemeden bekleyemiyor; bu yüzden yeniden çağırma yolu kullanıldı (0028 madde 16).

## 8. Sapmalar ve açık sorular

- **Kararlar:** bağımlılıklar 0027'de, kurallar 0028'de. 0028'in türleri "doküman boşluğunu doldurma" ve "belgeden farklı davranış". docs/04, 05, 06, 08, 12 ve 18 güncellendi.
- **Belgeden farklı davranışlar:**
  - veri işareti `«data»`, çünkü cevap İngilizce;
  - `ask_user` yeniden çağırma yolunu kullanıyor;
  - planı olmayan ajanın bilinmeyen adımı reddediliyor;
  - bulgudan çıkan görev 8 KiB'e dek uzayabiliyor;
  - `next_task` ve `ask_user` `project` istiyor;
  - MCP kaydı `claude mcp add` komutuyla değil, farkı gösterilerek yazılıyor.
- **Bilinen risk:** Claude Code `.claude.json` dosyasını sık yeniden yazıyor. Plan ile uygulama arasında `409` görülebilir. Eklenen girdinin çalışan bir Claude Code'da korunup korunmadığı canlı denenmedi (ILERLEME §5 satır 18).
- **Ertelenen bulgu yok.**
- **Hüküm koşullu:** MCP gerçek oturumda denenmedi (§9).

## 9. Enes'in deneyeceği şey

1. **MCP'yi bağla:**
   - `pnpm seyir setup --level 2` ile farkı gör ve onayla;
   - Claude Code'u yeniden başlat, `/mcp` içinde `seyir` sunucusu bağlı görünmeli.
   - Bağlantı sayfasındaki MCP satırı da bağlı görünmeli.
2. **Ajana sor:**
   - Bir projede ajana "bu projede API uçları nerede" diye sor; ajan `project_map` ya da `find` çağırmalı (docs/23, A8 satırı).
   - Çok adımlı bir iş ver: `plan_report` sonrası plan Atölye'de görünmeli, biten adımlar akışta "Bir adım tamamlandı" diye çıkmalı.
3. **Kuyruk ve sözleşme:**
   - Sağlık sayfasında elle bir görev yaz; ajanın turu bitmeden `next_task` ile alıp aldığını görmeli.
   - Bağlantı sayfasında projene sözleşme bölümünü ekle, farkı oku, sonra kaldır; dosyanın geri kalanı aynı kalmalı.
   - Bir gün sonra `.claude.json` içinde `seyir` girdisi hâlâ duruyor mu bak (ILERLEME §5 satır 18).
