# Kapı raporu · A9

## 1. Özet

**Koşullu geçti.**

- **Kapı komutu:** temiz ağaçta geçti (`d223ea4`, işlenmemiş dosya 0). Bu kapının bütün grupları yeşil:

  | Grup | Test |
  | --- | --- |
  | BRM-MOD | 113 |
  | ENT-API | 102 |
  | GUV-YEREL | 195 |

  Önceki aşamaların grupları da yeşil. CNL-MOD yazıldı, çalıştırılmadı.
- **Denetçiler:** güvenlik ve sade dil denetçileri çalıştı. 31 bulgu geldi: 8 güvenlik, 23 sade dil. Hepsi bu kapıda düzeltildi (karar 0029 madde 30–37). Ertelenen bulgu yok.
- **Neden koşullu:** eklenti gerçek bir Claude Code oturumunda denenmedi (CNL-MOD). Şunlar Enes'te (§9): kurulum komutları, terminalde ve VS Code panelinde bant, `/seyir` panosu, "Şimdi gönder", seviye 3'ün ikinci aşaması.

<!-- gate:auto:start -->
Komutun hükmü: **koşullu (canlı testler çalıştırılmadı)** · aşama A9 · HEAD d223ea4 · işlenmemiş dosya 0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 275 ms |
| tsc tsconfig.json | geçti | 506 ms |
| tsc packages/adapters/tsconfig.json | geçti | 278 ms |
| tsc packages/core/tsconfig.json | geçti | 306 ms |
| tsc packages/engine/tsconfig.json | geçti | 584 ms |
| tsc packages/mapper/tsconfig.json | geçti | 396 ms |
| tsc apps/cli/tsconfig.json | geçti | 486 ms |
| tsc apps/web/e2e/tsconfig.json | geçti | 306 ms |
| tsc apps/web/tsconfig.json | geçti | 393 ms |
| tsc plugin/tsconfig.json | geçti | 233 ms |
| dependency-cruiser | geçti | 1045 ms |
| unit tests (core, adapters, architecture) | geçti | 1254 ms |
| vitest (151 files) | geçti | 71540 ms |
| playwright (9 files) | geçti | 167099 ms |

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
| **ENT-API** | 18 | 102 | 102 | 0 | 0 |  |
| ENT-AKIS | 11 | 85 | 85 | 0 | 0 |  |
| ENT-KURULUM | 9 | 114 | 114 | 0 | 0 |  |
| **GUV-YEREL** | 20 | 195 | 195 | 0 | 0 |  |
| GUV-SIR | 12 | 67 | 67 | 0 | 0 |  |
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
| BRM-PLAN | 5 | 94 | 94 | 0 | 0 |  |
| BRM-TAHMIN | 8 | 82 | 82 | 0 | 0 |  |
| BRM-TAKILMA | 1 | 16 | 16 | 0 | 0 |  |
| ALT-TAHMIN | 1 | 2 | 2 | 0 | 0 |  |
| BRM-TARAYICI | 7 | 268 | 268 | 0 | 0 |  |
| BRM-CIZGE | 1 | 22 | 22 | 0 | 0 |  |
| BRM-DEDEKTOR | 19 | 288 | 288 | 0 | 0 |  |
| ENT-DIZIN | 5 | 21 | 21 | 0 | 0 |  |
| GUV-YOL | 6 | 112 | 112 | 0 | 0 |  |
| PRF-TARAMA | 1 | 1 | 1 | 0 | 0 |  |
| ALT-HARITA | 1 | 200 | 200 | 0 | 0 |  |
| U2U-HARITA | 3 | 38 | 38 | 0 | 0 |  |
| BRM-GUVENLIK | 9 | 133 | 133 | 0 | 0 |  |
| BRM-KARNE | 5 | 91 | 91 | 0 | 0 |  |
| ALT-GUVENLIK | 1 | 6 | 6 | 0 | 0 |  |
| U2U-KARNE | 2 | 21 | 21 | 0 | 0 |  |
| BRM-MCP | 1 | 45 | 45 | 0 | 0 |  |
| ENT-MCP | 3 | 17 | 17 | 0 | 0 |  |
| GUV-ENJ | 1 | 2 | 2 | 0 | 0 |  |
| CNL-MCP | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| **BRM-MOD** | 6 | 113 | 113 | 0 | 0 |  |
| **CNL-MOD** | 3 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- CNL-MOD: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)

## 5. Eşikler

- ALT-TAHMIN: forecasts 8, inRange 6, share 0.75, open 1, deviations 0 / 0.2857 / 0.1 / 0.1667 / 0.3125 / 0.2 / 0.0667 / 0.1667
- ALT-ANLATICI: flows 6, lines 86, matched 86
- PRF-TARAMA: files 10002, firstScanMs 1831, updateMs 196,185,178,172,223, slowestUpdateMs 223
- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 3.2, processingMaxMs 22.6, streamSamples 572, streamP95Ms 155, streamMaxMs 174
- PRF-ARAYUZ: lines 5051, coldOpenMs 182, burstMessages 12, burstBytes 48908, burstLargestBytes 23063, firstPageLines 2020, firstDrawMs 123, scrollP95Ms 21, scrollMaxMs 25, liveLines 101, sockets 1, map A6
- PRF-ARAYUZ: part map, mapItems 2000, mapFirstDrawMs 67, mapRows 500, mapScrollP95Ms 4, mapScrollMaxMs 13
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Bu kapıda iki denetçi çalıştı:

- `guvenlik-denetcisi`: 8 bulgu;
- `sade-dil-denetcisi`: 23 bulgu.

Hepsi bu kapıda düzeltildi (`8043b3b`, `ed3bdad`) ve testle sabitlendi. Kuralların ayrıntısı karar 0029'un 30–37. maddelerinde. Ertelenen bulgu yok.

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| Güvenlik · TH-17/18 | `claude` ve git PATH'te göreli, UNC ya da `\\?\` klasörlerde de aranıyordu; Windows'ta çalışma klasöründeki bir `claude.exe` önce bulunabilirdi | Yalnız mutlak, yerel klasörler; çocuk süreç ev klasöründe ve `NoDefaultCurrentDirectoryInExePath=1` ile çalışır; plan programın mutlak yolunu gösterir (madde 33) |
| Güvenlik · TH-11 | Pazar yeri olarak eklenen klasör doğrulanmıyordu | Klasör motorun kendi yerinden bulunur, `marketplace.json` ve `plugin.json` adları denetlenir; değilse plan engellenir (madde 33) |
| Güvenlik · TH-07 | Bant ve pano metinleri (proje adı, görev, uyarı) terminale kaçış dizisi taşıyabiliyordu (OSC 52, imleç dizileri, yön karakterleri) | Motor tike giden her metni temizler; mod da gelen her metni çizmeden önce temizler (madde 34) |
| Güvenlik · TH-15 | "Şimdi gönder" kişiye ne gönderileceğini göstermiyordu; motor taklit edilirse başka bir metin gidebilirdi | Dikkat sekmesi gönderilecek metni olduğu gibi gösterir; görev önce `sent` ile kapatılır, metin yalnız `2xx` cevabında gider; istekler en çok 2 saniye bekler. Kalan risk (portu önce kapan süreç) karara yazıldı (madde 35) |
| Güvenlik · seviye 3 | Eklenti kurulup çalışmazsa seviye 1 kancaları ve MCP girdisi kalkmış, olay akışı kesilmiş olurdu | Eklentinin kancaları ve MCP girdisi `?via=plugin` taşır; eski girdiler ancak bu trafik duyulunca kalkar (madde 31) |
| Güvenlik · İ-03 | Komutlar ayar dosyalarına kendileri yazabildiği hâlde yedek komutlardan sonra alınıyordu; yarım kalan koşunun kaydı yoktu | İki dosyanın yedeği komutlardan önce alınır; yarım koşu `setup_change` satırı yazar; `503` ayrıntısı yedeği söyler (madde 32) |
| Güvenlik · kabuk | Kişiye kopyalanacak komut, kurulu klasörün yolunda `$`, ters tırnak ya da tırnak varsa kabukta yanlış açılırdı | Bu karakterlerde plan engellenir ve nedenini söyler (madde 36) |
| Güvenlik · bekleme | `sent` ve `cancel` süresiz bekleyebiliyordu; geç gelen cevap eski görevi işleyebilirdi | Üç istek de 2 saniyeyle sınırlı, geç cevap yok sayılır (madde 35) |
| Sade dil (23) | Bant, pano, kurulum sihirbazı, komut satırı ve Bağlantı sayfası metinleri: teknik adlar (`spend_limit`, `stdin`, "pane"), belirsiz hata cümleleri, komut sırasının anlatılmaması, geri alma ve yeniden kurma metinleri, sınırın sıfırlanma ve bitme cümleleri | Metinler katalogda yeniden yazıldı (TR ve EN); `spend_limit` "harcama sınırı" olarak okunur; komut hatası yedek alındıysa bunu söyler; girdiden okunan değerler adıyla anlatılır. Katalog denetimi ve testler geçti |

Kapı koşularında bulunup düzeltilenler:

| Konu | Nasıl düzeltildi |
| --- | --- |
| biome, adaptörün dışa aktarımlarını sırasız buldu | `biome check --write` (`94b8058`) |
| dependency-cruiser, eklentinin canlı testlerindeki `claude-code/testing` adını çözemedi | Kural bu adı (Claude Code'un kendi test takımı, yalnız `claude plugin test` altında var) çözülemeyen içe aktarma saymaz (`94b8058`) |
| Merceklerin zaman testi kapının paralel yükünde 1.547 ms sürdü (sınır 1.500) | Sınırı aynı kalarak tek başına koşan ölçüm projesine taşındı (`perf-lenses.test.ts`, madde 37) (`94b8058`) |
| Seviye 3'ün yeniden çalıştırılmasında kayıtlı adımlar plandan düşüyordu; yarıda kalmış kurulum tamamlanamıyordu | Plan her seferinde üç komutu gösterir; bu motorun daha önce yaptığı adımın hatası koşuyu durdurmaz (madde 30) (`94b8058`) |
| Yeni çekirdek testinin örnek yollarında ajan adı vardı (BRM-MIMARI) | Yollar adsız yazıldı (`d223ea4`) |

## 7. Doğrulananlar

- **Kapı:** `node tools/gate.ts A9` temiz ağaçta üç kez koştu.
  - İlk koşu `3169509`'da üç yerde kaldı: biome, bağımlılık kuralı ve merceklerin zaman testi (§6).
  - İkinci koşu `ef0dc3d`'de bir testte kaldı (BRM-MIMARI, §6).
  - Üçüncü koşu `d223ea4`'te geçti: 151 vitest dosyası (71,5 sn), 9 Playwright dosyası (167,1 sn).
- **Mod (BRM-MOD):** sahte bir ana bilgisayara karşı derlenmiş `plugin/hooks/register.js` ile sınandı:
  - bant her genişlikte çizilir; parçalar kalan süre, ilerleme, sınır sırasıyla düşer, cümle kalır, hiçbir metin kesilmez;
  - motor yokken, belirteç reddedilince ve cevap gelmeden önce yedek satır;
  - "Şimdi gönder" önce `sent`, sonra `$.prompt.submit`; `sent` başarısızsa hiçbir şey gönderilmez;
  - kaçış dizili ve görünmez karakterli metinler temizlenir;
  - derlenmiş dosya kaynağıyla aynı (tazelik testi), bildirim dosyası ve kancalar doğru.
- **Uç (ENT-API, GUV-YEREL):** `POST /api/v1/mod/tick` belirteç, `Host` ve `Origin` ister; 16 KiB sınırı; ölçüm `usage.snapshot` olarak yazılır; özet 2 saniyeyi aşmaz.
- **Kurulum (ENT-KURULUM):** seviye 3 planı, uygulaması, geri alması, yeniden çalıştırma, iki aşamalı kaldırma, yedekler ve kabuk karakterleri geçici bir `CLAUDE_CONFIG_DIR` ve sahte bir komut çalıştırıcıyla sınandı. Gerçek `claude` komutu hiçbir testte çalışmadı.
- **Gizlilik:** mod motoru başlatmaz, dışarıya istek yapmaz, yalnız `127.0.0.1`'deki motora gider. Hiçbir test gerçek `~/.claude`, `~/.claude.json` ya da `~/.seyir` klasörüne yazmadı.
- **ILERLEME §5:** satır 11, 13, 14 ve 15 bildirimlerden ve `claude plugin --help` çıktısından okundu (karar 0029 madde 1–11); satır 12 CNL-MOD'da bekliyor.

## 8. Sapmalar ve açık sorular

- **Karar:** 0029, türleri "belgeden farklı davranış", "yeni bağımlılık" (`rolldown` 1.2.19) ve "doküman boşluğunu doldurma". docs/06, docs/13 ve docs/18 güncellendi.
- **Belgeden farklı davranışlar:**
  - mod motoru başlatmaz (`$.process.spawn` ile başlatılan süreç oturumla ölür);
  - bantta her eklentinin kendi satırı var, Seyir başka satırları sarmaz;
  - `$.state` yerine modül değişkenleri;
  - seviye 3, eski kancaları ancak eklentinin trafiği duyulunca kaldırır.
- **Bilinen riskler:**
  - kurulumdan hemen sonra Bağlantı sayfası ilk tik gelene dek seviyeyi 1 ya da 2 gösterir;
  - `claude plugin marketplace add` ve `install`'ın ikinci çalıştırmada ne döndüğü canlı denenmedi (madde 30 bunu varsayar);
  - `${user_config.*}` yer tutucusunun kancalarda ve `.mcp.json` içinde açılması canlı denenmedi (ILERLEME §5 satır 12);
  - motorun portunu önce kapan bir süreç eklentinin belirtecini alabilir (madde 35).
- **Ertelenen bulgu yok.**
- **Hüküm koşullu:** eklenti gerçek bir oturumda denenmedi (CNL-MOD, §9).

## 9. Enes'in deneyeceği şey

1. **Eklentiyi kur:**
   - `pnpm seyir setup --level 3` ile planı oku; üç `claude plugin` komutu ve (ilk seferde) dosya farkı olmadığını görmeli.
   - Onayla. `npm` ile kurulmuş bir `claude` ise komutları kendin çalıştır.
   - Claude Code'u yeniden başlat; `/plugin` içinde `seyir` kurulu görünmeli.
2. **Bandı gör:**
   - Bir projede ajana iş ver; istem üstünde Seyir satırı çıkmalı: durum, cümle, ilerleme, sınır.
   - Terminali daralt; önce kalan süre, sonra çubuk, en son sınır düşmeli.
   - VS Code panelinde de bant ve sınır yüzdesi görünmeli.
3. **Pano ve görev:**
   - `/seyir` yaz; dört sekme açılmalı.
   - Sağlık sayfasında elle bir görev yaz; Dikkat sekmesinde metni ve "Şimdi gönder" düğmesi görünmeli; basınca görev gitmeli.
4. **Seviye 3'ü tamamla:**
   - Birkaç dakika sonra `pnpm seyir setup --level 3` yeniden çalıştır; bu kez seviye 1 kancalarının ve `.claude.json` girdisinin kaldırılacağı fark görünmeli.
   - Onayla; olaylar Atölye'ye gelmeye devam etmeli.
5. **Canlı testler:** `claude plugin validate --strict plugin` ve `claude plugin test plugin` temiz geçmeli (CNL-MOD).
