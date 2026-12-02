# PLAN · Seyir

Bu dosya işin sırasını ve her aşamanın bitiş ölçütünü verir. Neyin nasıl yapılacağı `docs/` altındadır; burada yalnız hangi aşamada neyin yazılacağı, neyin okunacağı ve kapının nasıl geçileceği yazar.

- Kapsam ve değişmez ilkeler: `docs/00-kapsam-ve-kararlar.md`
- İlerleme, sapmalar ve açık sorular: `ILERLEME.md`
- Bu dosya değiştirilmez. Plandan sapma gerekiyorsa `docs/kararlar/` altına karar kaydı yazılır ve `ILERLEME.md`ye işlenir.

## 1. Aşamalar

```mermaid
flowchart LR
  A0[A0 İskelet] --> A1[A1 Olay omurgası]
  A1 --> A2[A2 Oturum ve<br/>canlı sunucu]
  A2 --> A3[A3 Atölye]
  A3 --> A4[A4 Tahmin ve<br/>uyarılar]
  A4 --> DK1{{DK1}}
  DK1 --> A5[A5 Harita I]
  A5 --> A6[A6 Harita II]
  A6 --> A7[A7 Güvenlik ve<br/>karne]
  A7 --> DK2{{DK2}}
  DK2 --> A8[A8 MCP ve<br/>sözleşme]
  A8 --> A9[A9 Eklenti ve mod]
  DK2 -.-> A10[A10 Önizleme]
  A9 --> A11[A11 Koruma ve<br/>kontrol]
  A10 --> A11
  A11 --> DK3{{DK3}}
  DK3 --> A12[A12 Çoklu ajan]
  A12 --> A13[A13 Masaüstü ve<br/>kabul]
```

| Aşama | Ad | Sonunda çalışan şey | Büyüklük |
| --- | --- | --- | --- |
| A0 | İskelet ve çalışma düzeni | Boş ama kurulabilen, denetlenen depo | Küçük |
| A1 | Olay omurgası | Kancadan, telemetriden ve kayıt dosyasından gelen veri tek şemada depoda | Orta |
| A2 | Oturum, kullanım ve canlı sunucu | Oturum durumları ve sayaçlar API'den; tek komutla bağlanma ve geri alma | Büyük |
| A3 | Atölye | Tarayıcıda düz dille canlı izleme, iki dilde, iki kipte | Büyük |
| A4 | Tahmin ve uyarılar | İlerleme, kalan süre, sınır ve bağlam tahmini; takılma belirtileri | Orta |
| A5 | Harita I | Envanter, katmanlar, bağımlılık çizgesi, kütüphaneler, ortam değişkenleri | Büyük |
| A6 | Harita II | API, veritabanı, model, arayüz ve test mercekleri; canlı ısılı mimari çizim | Çok büyük |
| A7 | Güvenlik görünümü ve karne | Kanıtlı bulgular, sekiz kategoride karne, eksikten görev | Büyük |
| A8 | MCP ve izlenebilirlik sözleşmesi | Ajan haritayı sorar, planını bildirir, kuyruktan görev alır | Orta |
| A9 | Eklenti ve mod | Claude Code'un içinde bant ve pano; tek adımda kurulum | Orta |
| A10 | Önizleme tezgâhı | Çalışan uygulama Atölye'de; görsel zaman tüneli; API deneme alanı | Orta |
| A11 | Koruma ve kontrol | Emniyet kemeri, bütçe freni, kontrol noktaları, raporlar | Orta |
| A12 | Çoklu ajan | Codex CLI ve Gemini CLI oturumları aynı ekranlarda | Orta |
| A13 | Masaüstü, yayın hazırlığı, kabul | Kurulum dosyası, npm paketi, kabul raporu | Büyük |

**Teslim düzeyleri** (docs/00 §3.1): T1 İzle = A0–A4 · T2 Gör = A5–A7 · T3 Yönlendir ve göster = A8–A11 · T4 Yay = A12–A13. T1 tek başına kullanılabilir bir üründür.

**Doğrulama kapıları** DK1, DK2, DK3 (docs/22 §4) yazılımı değil ürünü sınar ve Enes'indir: ajan bu kapıları geçemez, yalnız hazırlığını yapar. DK1 geçilmeden A5'e, DK2 geçilmeden A8'e, DK3 geçilmeden A12'ye başlanmaz.

A10, DK2 geçildikten sonra A8–A9 ile koşut yürüyebilir (ayrı çalışma ağacında); teknik olarak yalnız A6'ya dayanır. Sonraki işler `docs/25-ileri-asamalar.md` içindeki B aşamalarıdır.

## 2. Çalışma düzeni

### 2.1 Aşamaya başlarken

1. `ILERLEME.md`yi oku: hangi aşamadayız, açık sorular neler.
2. Aşamanın "Oku" listesindeki dokümanları oku. Listede olmayan dokümanı gerektiğinde, ilgili bölümüyle oku.
3. O dokümanlardaki **"Doğrula"** maddelerini yap: resmî belgeyi oku ya da Enes'ten canlı deneme iste. Belgeden sapma varsa `docs/kararlar/` altına yaz.
4. Aşamanın işlerini hangi sırayla ve hangi dosyalarda yapacağını `ILERLEME.md`ye kısa bir çalışma planı olarak yaz; o anki commit'i "başlangıç commit'i" olarak not et (kapıda değişen dosyalar buradan çıkar).

### 2.2 Her işte

1. İşi `ILERLEME.md`de "sürüyor" yap.
2. Davranış belliyse önce testi yaz; test başarısız olsun.
3. Uygula; ilgili dar testleri koştur.
4. `pnpm check` geçsin.
5. Commit et; iletide iş numarası bulunsun: `A3.2: add narrator message catalog`.
6. `ILERLEME.md`de işi "bitti" yap; varsa not düş.

### 2.3 Kapı

Kapı iki komutla yürür. `/asama` işleri bitirir, kapı komutunu yeşile getirir (adım 1) ve durur. `/kapi` her şeyi yeniden koşturur, denetçileri çalıştırır ve raporu tamamlar (adım 1–4); temiz bir oturumda çalıştırılması yeğlenir.

1. `pnpm gate <aşama>` çalıştır; başarısız test kalmasın.
2. Aşamada adı geçen denetçi alt ajanları çalıştır (`.claude/agents/`: `guvenlik-denetcisi`, `test-denetcisi`, `plan-uyum-denetcisi`, `sade-dil-denetcisi`). Doğruluğu, güvenliği ya da bu plandaki bir gereksinimi etkileyen bulguları düzelt; diğerlerini rapora "ertelendi" diye yaz.
3. `raporlar/kapi-<aşama>.md` raporunu tamamla (docs/19 §8).
4. `ILERLEME.md`yi güncelle ve **dur**. Enes'e şunları özetle: ne yazıldı, kapının kanıtı, plandan sapmalar, açık sorular, ondan beklenen ve deneyeceği üç adım. Bir sonraki aşamaya Enes "devam" deyince geçilir.

### 2.4 Kurallar

- Kapı testleri geçmeden aşama bitmiş sayılmaz. Canlı testler Enes hazır olmadığı için koşmadıysa kapı "koşullu" yazılır ve Enes'e bildirilir.
- Önceki aşamaların kapı testleri her zaman yeşil kalır; `pnpm test` her kapıda yeniden koşar.
- Bir belirsizlikte en temkinli seçeneği uygula, soruyu `ILERLEME.md`deki "Açık sorular"a yaz, devam et. Kullanıcının dosyalarına yazan, veri saklayan ya da dışarı istek atan bir konuda belirsizlik varsa dur ve sor.
- Aynı hatada üç deneme sonuç vermediyse dur; durumu ve seçenekleri yaz.
- Bu planda olmayan özellik ekleme; kapsam dışı sayılanlar (docs/00 §3.3) ve B aşamaları için kod ya da yer tutucu yazma.
- Kitaplık ve ajan arayüzlerini ezberden yazma (CLAUDE.md "Çalışma kuralları").
- Test yazımıyla ilgili yasaklar docs/19 §9'da.

## 3. Aşamalar

### A0 · İskelet ve çalışma düzeni

**Amaç.** Sonraki her aşamanın üzerine oturacağı depo, araçlar ve test altyapısı.

**Oku.** docs/00, docs/01, docs/04 §3–5 ve §8, docs/19 §1–3, docs/21 §6.

**İşler.**

- **A0.1** Ad: Enes'e sor (docs/00 §8). `packages/core/src/brand.ts` (docs/04 §8).
- **A0.2** Çalışma alanı: `pnpm-workspace.yaml`, `tsconfig.base.json`, Biome, Vitest; paket iskeletleri (`core`, `adapters`, `mapper`, `engine`, `apps/cli`, `apps/web`). Sürümleri npm'den denetle ve sabitle (docs/kaynak/kaynaklar.md §4 başlangıç noktasıdır).
- **A0.3** Paket sınırları (docs/04 §3) `dependency-cruiser` kurallarıyla.
- **A0.4** `tools/check.ts`, `tools/gate.ts` (grup kimliğinden test bulma, rapor taslağı) ve `pnpm check`, `pnpm test`, `pnpm gate`, `pnpm seyir` betikleri (docs/19 §2). Henüz yazılmamış bir grubun kapısı açık bir iletiyle düşer.
- **A0.5** İleti katalogları iskeleti (`tr`, `en`) ve katalog denetimi.
- **A0.6** `reference/` altında `npm ci && npm test && npm run typecheck` çalıştır; sonuç yeşil olmalı. Değilse sürüm farkını bul, düzelt, karar kaydı yaz. Aynı işte Node 24'te `node:sqlite` modülünün uyarısız açıldığını ve bir `.ts` dosyasının doğrudan koştuğunu dene (docs/kaynak/kaynaklar.md §4).
- **A0.7** Sürekli tümleştirme: Windows ve Ubuntu, Node 24 ve 26 (docs/21 §6).
- **A0.8** `.gitignore`, `ILERLEME.md`, ilk commit.

**Kapı.** `pnpm check` Windows'ta yeşil. BRM-MIMARI, BRM-DIL. `reference/` testleri geçer. Temiz klasörde `pnpm install` ve `pnpm test` çalışır. Denetçi: `plan-uyum-denetcisi`.

### A1 · Olay omurgası

**Amaç.** Veri hangi kanaldan gelirse gelsin tek şemaya döner, süzülür ve depoya yazılır. Ürünün geri kalanı yalnız bu olayları okur.

**Oku.** docs/05, docs/06 §1–5 ve §8, docs/18 §1–2, docs/19 §6, docs/20 §2.

**İşler.**

- **A1.1** Olay şeması, taslak tipi ve tekilleştirme anahtarı: `reference/src/events.ts` dosyasını `core` içine taşı.
- **A1.2** Sır süzgeci ve hassas yol kümesi (`reference/src/redact.ts`); eksik kalıpları ekle.
- **A1.3** Claude Code kanca eşleyicisi ve örnek yükler (`reference/src/hook-map.ts`, `reference/fixtures/hooks/`).
- **A1.4** OTLP eşleyicisi (`reference/src/otlp.ts`).
- **A1.5** Durum satırı eşleyicisi.
- **A1.6** `Store` portu, `SqliteStore` (`node:sqlite`, göçler), `MemoryStore` (docs/05 §5).
- **A1.7** Olay hattı (docs/05 §6): süzgeç, şema, kimlik ve zaman, tekilleştirme ve kanal önceliği, yayın.
- **A1.8** Alıcı uçları: `/ingest/claude-code/hooks`, `/ingest/otlp/v1/logs`, `/ingest/claude-code/statusline`; belirteç; gövde sınırı (docs/18 §2).
- **A1.9** Kayıt dosyası içe aktarımı: keşif, hoşgörülü ayrıştırıcı, tanınma oranı, `seyir import` (docs/06 §5).
- **A1.10** `tools/record.ts` (`--scrub`, `--shape`; docs/19 §6) ve docs/06'daki A1 "Doğrula" maddeleri: Enes'le birlikte gerçek kanca yüklerini ve bir OTLP dışa aktarımını kaydet; alan adlarını `--shape` çıktısıyla karşılaştır, örnek veriyi düzelt. Ham kaydı okuma. Kurulum sihirbazı A2'de geldiği için bu işte bağlantıyı Enes elle ve geçici olarak kurar: docs/06 §2.1 ve §3.1'deki blokları kendi kullanıcı ayarına ekler, iş bitince çıkarır. Yapıştırılacak metni ve geri alma adımını sen yaz; dosyaya sen yazma.

**Kapı.** BRM-OLAY, BRM-SIR, BRM-KANCA, BRM-OTEL, BRM-KAYIT, ENT-DEPO, ENT-ALICI. Enes kendi geçmişini içe aktarır ve toplamı `/usage` ile karşılaştırır. Denetçiler: `guvenlik-denetcisi`, `test-denetcisi`.

### A2 · Oturum, kullanım ve canlı sunucu

**Amaç.** Olaylardan oturum durumu ve sayaçlar; bunları sunan API; kullanıcının ayarına güvenle yazan kurulum.

**Oku.** docs/07, docs/18, docs/04 §5 ve §9, docs/05 §5–6, docs/06 §7–9, docs/19 §6–7, docs/20 §3 ve §7.

**İşler.**

- **A2.1** Oturum indirgeyicisi ve durum makinesi (docs/07 §1–2).
- **A2.2** Kullanım muhasebesi, fiyat tablosu, bağlam (docs/07 §4–5). Fiyatları resmî sayfadan yeniden denetle.
- **A2.3** Proje çözme (`cwd` → kök), proje ve oturum kayıtları.
- **A2.4** HTTP uçları: docs/18 §3; şemalar, hata modeli (docs/04 §9).
- **A2.5** WebSocket akışı (docs/18 §5).
- **A2.6** Sunucu sertleştirme: belirteç, `Host` ve `Origin`, tek kullanımlık kod, onay kodu (docs/20 §3).
- **A2.7** Kurulum, seviye 1: keşif, plan, fark, uygulama, yedek, geri alma (docs/06 §7).
- **A2.8** CLI: `start`, `stop`, `status`, `setup`, `import`, `doctor`, `replay` (docs/04 §5).
- **A2.9** Tekrar oynatma: üç elle kurulmuş akış (docs/19 §6).
- **A2.10** Biçim bekçisi (docs/06 §8) ve `/api/v1/health`.
- **A2.11** Alım performansı ölçümü.

**Kapı.** BRM-OTURUM, BRM-KULLANIM, ENT-API, ENT-AKIS, ENT-KURULUM, GUV-YEREL, GUV-SIR, TKR-OYNAT, PRF-ALIM. Canlı: CNL-CC (docs/19 §7). Denetçiler: `guvenlik-denetcisi`, `test-denetcisi`, `plan-uyum-denetcisi`.

### A3 · Atölye

**Amaç.** Kod bilmeyen birinin ajanı izleyebildiği ekran. Bu aşamanın sonunda ürün ilk kez gösterilebilir.

**Oku.** docs/08, docs/17, docs/03, docs/07 §6, docs/09 §8.

**İşler.**

- **A3.1** Komut sınıflandırıcı: `reference/src/classify.ts` dosyasını taşı; proje görevlerinin içine bakma, konu çıkarma ve PowerShell örnekleriyle genişlet (docs/08 §3).
- **A3.2** Anlatıcı: dosya rolleri, ileti katalogları, gruplama, etkinlik evresi, sözlükçe (docs/08 §2, §4–6, §8).
- **A3.3** Oturum özeti (docs/07 §6).
- **A3.4** Arayüz kabuğu: yönlendirme, üst çubuk, kip ve dil, bağlantı durumu, tema (docs/17 §1, §7–8).
- **A3.5** Atölye: şu an, akış, yakıtın ölçülen kısmı, dikkat şeridi, oturum sekmeleri, alt ajan ağacı (docs/17 §2).
- **A3.6** Projeler, Geçmiş (oturum listesi ve özet) ve Bağlantı sayfaları; sihirbazın arayüzü.
- **A3.7** Uyarılar U-01, U-02, U-03, U-08, U-09, U-10, U-11 ve tarayıcı bildirimleri (docs/09 §8).
- **A3.8** İlk açılış akışı ve gösteri kipi (docs/17 §6).
- **A3.9** Uçtan uca testler, erişilebilirlik taraması, arayüz performansı.

**Kapı.** BRM-KOMUT, BRM-ANLATICI, BRM-DIL, ALT-ANLATICI, ENT-AKIS (uyarılar), U2U-IZLE, U2U-KURULUM, U2U-DIL, ERS-ARAYUZ, GUV-XSS, PRF-ARAYUZ. Enes gerçek bir oturumu Atölye'den izler (docs/23 §2). Denetçiler: dördü de.

### A4 · Tahmin ve uyarılar

**Amaç.** "Ne kadar kaldı" ve "sınır ne zaman dolar" sorularına aralıklı, dayanaklı cevap.

**Oku.** docs/09, docs/06 §4, docs/17 §2, docs/23 §3.

**İşler.**

- **A4.1** Plan dosyası ayrıştırıcı (docs/09 §3.2). Bu paketin kendi `PLAN.md` ve `ILERLEME.md` dosyaları test girdisidir.
- **A4.2** Plan kaynakları ve önceliği; adım başına etkin süre ve belirteç (docs/09 §3.1, §3.3–3.4). MCP kaynağı A8'de bağlanır.
- **A4.3** Tahmin işlevleri: `reference/src/forecast.ts` dosyasını taşı; yuvarlama ve gösterim kuralları (docs/09 §1–2, §4–6).
- **A4.4** Sınır ölçümü: `seyir statusline` sarmalayıcısı ve kurulumu; `limit_sample` (docs/06 §4).
- **A4.5** Takılma belirtileri, `test-loop` dahil (docs/09 §7).
- **A4.6** Uyarılar U-04, U-05, U-06, U-07.
- **A4.7** Arayüz: ilerleme kartı, yakıt kartının tahminleri, boş durumlar ve hazır istekler.
- **A4.8** Geriye dönük doğruluk ölçümü ve Geçmiş'teki bölümü (docs/09 §9).

**Kapı.** BRM-PLAN, BRM-TAHMIN, BRM-TAKILMA, ALT-TAHMIN, ENT-AKIS (U-04…U-07). Canlı: CNL-CC sınır ölçümü adımı. Denetçiler: `guvenlik-denetcisi` (durum satırı kurulumu), `test-denetcisi`, `sade-dil-denetcisi`.

**T1 teslimi.** Kapıdan sonra dur: DK1 doğrulama kapısı Enes'indir (docs/22 §4). Hazırlık olarak beş soru testinin S1–S3 bölümünü (docs/23 §3) rapora ekle.

### A5 · Harita I: envanter ve çizge

**Amaç.** Projede ne olduğunu belirteç harcamadan çıkarmak ve güncel tutmak.

**Oku.** docs/10 §1–6, §8.1–8.2, §9–10, §12; docs/17 §3; docs/18 §4; docs/19 §5.

**İşler.**

- **A5.1** Harita modeli (`core`), tarayıcı, yok sayma kuralları, hassas dosyalar, bütçe (docs/10 §1–2).
- **A5.2** Dedektör arayüzü ve kaydı (docs/10 §6); yığın algılama ve çalıştırma komutları, D-18 (docs/10 §3).
- **A5.3** Dil çözümleme altyapısı: `reference/src/tree-sample.ts` yaklaşımı, iş parçacığı, bellek yönetimi (docs/10 §4).
- **A5.4** İçe aktarma çizgesi, çözme kuralları, etki, döngü, yetim (docs/10 §5).
- **A5.5** Katman sınıflandırma.
- **A5.6** Kütüphaneler ve sözlük verisi; `Registry` portu, kapalı (docs/10 §8.1).
- **A5.7** Ortam değişkenleri, D-15 (docs/10 §8.2).
- **A5.8** Artımlı dizin ve izleyici (docs/10 §9).
- **A5.9** Harita uçları ve dosya ucu (docs/18 §4).
- **A5.10** Örnek projeler ve elle yazılmış beklenen dosyalarının envanter, çizge ve kütüphane bölümleri; `seyir scan`.
- **A5.11** Harita sayfası: katman kutuları, Kütüphaneler ve Ortam mercekleri, kapsam satırı.
- **A5.12** Tarama performansı ölçümü.

**Kapı.** BRM-TARAYICI, BRM-CIZGE, BRM-DEDEKTOR (D-15, D-18), ENT-DIZIN, GUV-YOL, GUV-SIR (ortam değişkeni değerleri), PRF-TARAMA, ALT-HARITA (envanter, çizge, kütüphane dilimi). Denetçiler: `test-denetcisi`, `guvenlik-denetcisi`.

### A6 · Harita II: mercekler ve canlı ısı

**Amaç.** "API nerede, tablolar nerede, model nerede çağrılıyor" sorularının cevabı ve ajanın haritadaki izi. Projenin en çok özen isteyen aşamasıdır: haritanın yanlışı ürüne güveni bitirir.

**Oku.** docs/10 §6–8 ve §11, docs/17 §3, docs/08 §2, docs/19 §5.

**İşler.**

- **A6.1** Dedektörlerin `finalize` aşaması: dosyalar arası çözme (docs/10 §6).
- **A6.2** Uç nokta dedektörleri D-01…D-06; önek birleştirme.
- **A6.3** Veritabanı dedektörleri D-07…D-12 ve D-20; göç sırası; SQL yedek ayrıştırıcı; kaynak birleştirme.
- **A6.4** Model çağrıları ve dış servisler, D-13 ve D-14 (docs/10 §7).
- **A6.5** Arayüz ve test dedektörleri, D-16 ve D-17; test özeti ayıklama (docs/10 §8.3–8.4).
- **A6.6** Kenarlar: `handles`, `reads`, `writes`, `tests`, `calls`.
- **A6.7** Canlı ısı ve iz haritası (docs/10 §11).
- **A6.8** Arayüz: mimari çizim, liste mercekleri, yan panel, arama, "ajanı izle" (docs/17 §3).
- **A6.9** Kod ve fark görüntüleyici (salt okunur).
- **A6.10** Anlatıcının dosya rolünü haritadan sorması (docs/08 §2).
- **A6.11** Örnek projelerin beklenen dosyalarının tamamı.

**Kapı.** BRM-DEDEKTOR, BRM-KANCA (test özeti), ENT-AKIS (ısı iletileri), ALT-HARITA (tamamı; eşikler docs/19 §5), U2U-HARITA. Denetçiler: `guvenlik-denetcisi` (dosya ve fark uçları), `test-denetcisi`, `plan-uyum-denetcisi`.

### A7 · Güvenlik görünümü ve sağlık karnesi

**Amaç.** Haritanın üstünde kanıtlı bulgular ve "ne eksik" listesi; eksiğin göreve dönüşmesi.

**Oku.** docs/11, docs/17 §4, docs/20 §6.

**İşler.**

- **A7.1** Bulgu modeli ve deposu (docs/11 §2).
- **A7.2** Kimlik izi dedektörü D-19 (docs/11 §3.2).
- **A7.3** Güvenlik denetimleri G-01…G-20.
- **A7.4** `bad-app` ve `clean-app` örnek projeleri ve beklenenleri.
- **A7.5** Karne ölçütleri ve puan hesabı (docs/11 §4).
- **A7.6** Eksikten göreve: görev metni şablonları; panoya kopyalama ve VS Code bağlantısı (docs/11 §5).
- **A7.7** Arayüz: Güvenlik merceği ve Sağlık sayfası (docs/17 §4).
- **A7.8** Açık sorgusu (`Registry`; kapalı başlar; docs/20 §6).

**Kapı.** BRM-GUVENLIK, BRM-KARNE, ALT-GUVENLIK, U2U-KARNE. Denetçiler: `guvenlik-denetcisi`, `test-denetcisi`, `sade-dil-denetcisi`.

**T2 teslimi.** Kapıdan sonra dur: DK2 doğrulama kapısı.

### A8 · MCP ve izlenebilirlik sözleşmesi

**Amaç.** Ajanla iki yönlü konuşma: ajan haritayı sorar, planını bildirir; kullanıcı ajana görev iletir.

**Oku.** docs/12, docs/06 §6, docs/09 §3.1, docs/15 §4, docs/17 §2 ve §4, docs/18 §6.

**İşler.**

- **A8.1** MCP sunucusu: `reference/src/mcp-hello.ts` dosyasını taşı; proje bağlamı; sunucu yönergeleri (docs/12 §1).
- **A8.2** Okuyan araçlar: `project_map`, `find`, `impact`, `gaps`.
- **A8.3** Yazan araçlar: `plan_report`, `step_update`, `log_note`, `checkpoint` (yalnız kayıt ve etiket; kontrol noktasının aşamalara dağılımı docs/15 §4'te).
- **A8.4** Görev kuyruğu ve `next_task`; Sağlık sayfasında kuyruk (docs/12 §5).
- **A8.5** `ask_user` ve arayüzde soru.
- **A8.6** Kaynaklar ve istemler (docs/12 §4).
- **A8.7** stdio köprüsü `seyir mcp`.
- **A8.8** Kurulum, seviye 2: MCP kaydı; sözleşme ekleme ve kaldırma (docs/12 §6).
- **A8.9** `seyir init` (Ö-46).
- **A8.10** Enjeksiyon savunması (docs/12 §7).
- **A8.11** MCP'nin plan kaynağı olarak tahmin motoruna bağlanması (docs/09 §3.1).

**Kapı.** BRM-MCP, ENT-MCP, GUV-ENJ, ENT-KURULUM (sözleşme), ENT-AKIS (ajanın sorusu), BRM-PLAN (`seyir init` iskeleti). Canlı: CNL-MCP. Denetçiler: `guvenlik-denetcisi`, `plan-uyum-denetcisi`.

### A9 · Claude Code eklentisi ve mod

**Amaç.** Kullanıcı pencere değiştirmeden durumu görür; kurulum tek adıma iner; VS Code panelinde sınır yüzdesi gelir.

**Oku.** docs/13, docs/06 §9, docs/18 §6.

**İşler.**

- **A9.1** Hazırlık: docs/13 §9'daki dört adım; bulguları karar kaydına yaz.
- **A9.2** Eklenti iskeleti: `plugin.json`, `userConfig`, HTTP kancalar, `.mcp.json` (docs/13 §1).
- **A9.3** `/api/v1/mod/tick` ve `BandSummary`.
- **A9.4** Mod: bant; önce yedek cümle, sonra motor özeti; genişliğe göre kısalma (docs/13 §3).
- **A9.5** Mod: ölçüm, `session.measure` → `usage.snapshot` (docs/13 §4).
- **A9.6** Mod: pano ve `/seyir` komutu (docs/13 §5).
- **A9.7** Mod: görev iletimi (varsayılan kapalı).
- **A9.8** Motoru başlatma: önce doğrula; olmuyorsa yalnız bildirim (docs/13 §6).
- **A9.9** Beceriler (docs/13 §7).
- **A9.10** Kurulum, seviye 3; pazar yeri dosyası; seviye 1 kancalarının kaldırılması.
- **A9.11** `claude plugin validate --strict` ve mod testleri.

**Kapı.** BRM-MOD, ENT-API (mod ucu), GUV-YEREL (mod ucu). Canlı: CNL-MOD, terminalde ve VS Code panelinde. Denetçiler: `guvenlik-denetcisi`, `sade-dil-denetcisi`.

### A10 · Önizleme tezgâhı

**Amaç.** Proje görüntülenebiliyorsa Atölye'nin içinde görmek; zaman içindeki değişimini izlemek.

**Oku.** docs/14, docs/17 §5, docs/18 §4 ve §6.

**İşler.**

- **A10.1** Geliştirme sunucusu: algılama, bağlanma, onayla başlatma, durdurma (docs/14 §2).
- **A10.2** Gömülü önizleme: çerçeve, cihazlar, yenileme, durum şeridi (docs/14 §3).
- **A10.3** `Browser` portu ve ekran görüntüsü (docs/14 §4).
- **A10.4** Görsel zaman tüneli ve karşılaştırma (docs/14 §5). Kontrol noktasını elle alma düğmesi ve kaydın görüntü bölümü bu işte; git başvurusu, karne ve kendiliğinden alma A11.5'te.
- **A10.5** API deneme alanı (docs/14 §6).
- **A10.6** Durağan site sunucusu ve "gösterilecek ekran yok" durumu.

**Kapı.** ENT-ONIZLEME, GUV-ONIZLEME, U2U-ONIZLEME. Denetçi: `guvenlik-denetcisi`.

### A11 · Koruma ve kontrol

**Amaç.** Kullanıcı isterse araya giren özellikler; proje durumunun kaydı ve raporu.

**Oku.** docs/15, docs/17 §5, docs/18 §2 ve §6.

**İşler.**

- **A11.1** Emniyet kemeri kuralları E-01…E-09 (docs/15 §2.2).
- **A11.2** Koruma uçları ve ayrı kancanın kurulumu; düzeyler (docs/15 §2.1).
- **A11.3** Mod: çağrıyı tutma ve açıklama (seviye 3).
- **A11.4** Bütçe freni ve U-12 (docs/15 §3).
- **A11.5** Kontrol noktaları: git başvurusu, karne, görüntü; kendiliğinden alma (docs/15 §4).
- **A11.6** Raporlar (docs/15 §5).
- **A11.7** Arayüz: koruma ayarları, kontrol noktası ekranı, rapor düğmeleri.

**Kapı.** BRM-KORUMA, ENT-ALICI (koruma uçları), ENT-DEPO (kontrol noktası), BRM-KULLANIM (bütçe), ALT-ANLATICI (rapor), GUV-SIR (raporlar). Canlı: CNL-CC "Sor" düzeyi. Denetçiler: dördü de.

**T3 teslimi.** Kapıdan sonra dur: DK3 doğrulama kapısı.

### A12 · Çoklu ajan

**Amaç.** Aynı ekranlar Codex CLI ve Gemini CLI oturumlarıyla da çalışır.

**Oku.** docs/16.

**İşler.**

- **A12.1** O günün resmî belgelerini oku; docs/16 §3–4'ü güncelle.
- **A12.2** Bağdaştırıcı arayüzünü Claude Code bağdaştırıcısından ayıkla; sözleşme testi (docs/16 §2).
- **A12.3** `seyir hook <ajan>` iletici.
- **A12.4** Codex CLI bağdaştırıcısı.
- **A12.5** Gemini CLI bağdaştırıcısı.
- **A12.6** Yalnız MCP kipi (docs/16 §5).
- **A12.7** Arayüz: ajan rozetleri, yetenek matrisi, eksik özelliklerin gösterimi.

**Kapı.** ENT-BAGDASTIRICI, BRM-KAYIT (Codex ve Gemini), BRM-MIMARI. Canlı: CNL-CODEX, CNL-GEMINI. Denetçiler: `guvenlik-denetcisi` (başka ajanların ayar dosyalarına yazma), `plan-uyum-denetcisi`.

### A13 · Masaüstü, yayın hazırlığı, kabul

**Amaç.** Kod bilmeyen birinin kurabileceği paket ve yayına hazır depo.

**Oku.** docs/21, docs/19 §10, docs/20 §8, docs/23, docs/24.

**İşler.**

- **A13.1** npm paketi: toplama ve temiz kurulum testi (docs/21 §2–3).
- **A13.2** Electron kabuğu: ana süreç, pencere güvenliği, tepsi, bildirim (docs/21 §4).
- **A13.3** Masaüstünde önizleme görünümü ve ekran görüntüsü.
- **A13.4** Kurulum dosyaları (önce Windows) ve güncelleme.
- **A13.5** Yayın öncesi güvenlik denetimi (docs/20 §8).
- **A13.6** README (Türkçe ve İngilizce), kayıtlı gösteri, `SECURITY.md`, `CHANGELOG.md` (docs/21 §7). `reference/` klasörünü kaldır; her dosyası taşınmış olmalı.
- **A13.7** docs/24'ün gerçek test adlarıyla güncellenmesi; `pnpm gate A13` ve `raporlar/kabul.md` (docs/23 §6).

**Kapı.** Bütün test grupları; kapsama hedefleri (docs/19 §10); paketlenmiş uygulamada U2U-IZLE ve GUV-YEREL; `raporlar/kabul.md` içinde docs/24 §4 tablosu kanıtlarıyla. Denetçiler: dördü de.

## 4. Aşama, doküman ve test eşlemesi

Bir test grubu ilk açıldığı aşamadan sonra da büyür: bir kapıda daha önce açılmış bir grubun adı geçiyorsa o aşama gruba yeni testler ekler (docs/19 §4).

| Aşama | Dokümanlar | Kapı test grupları |
| --- | --- | --- |
| A0 | 00, 01, 04, 19, 21 | BRM-MIMARI, BRM-DIL |
| A1 | 05, 06, 18, 19, 20 | BRM-OLAY, BRM-SIR, BRM-KANCA, BRM-OTEL, BRM-KAYIT, ENT-DEPO, ENT-ALICI |
| A2 | 07, 18, 04, 05, 06, 19, 20 | BRM-OTURUM, BRM-KULLANIM, ENT-API, ENT-AKIS, ENT-KURULUM, GUV-YEREL, GUV-SIR, TKR-OYNAT, PRF-ALIM, CNL-CC |
| A3 | 08, 17, 03, 07, 09 | BRM-KOMUT, BRM-ANLATICI, BRM-DIL, ALT-ANLATICI, ENT-AKIS, U2U-IZLE, U2U-KURULUM, U2U-DIL, ERS-ARAYUZ, GUV-XSS, PRF-ARAYUZ |
| A4 | 09, 06, 17, 23 | BRM-PLAN, BRM-TAHMIN, BRM-TAKILMA, ALT-TAHMIN, ENT-AKIS, CNL-CC |
| A5 | 10, 17, 18, 19 | BRM-TARAYICI, BRM-CIZGE, BRM-DEDEKTOR, ENT-DIZIN, GUV-YOL, GUV-SIR, PRF-TARAMA, ALT-HARITA |
| A6 | 10, 17, 08, 19 | BRM-DEDEKTOR, BRM-KANCA, ENT-AKIS, ALT-HARITA, U2U-HARITA |
| A7 | 11, 17, 20 | BRM-GUVENLIK, BRM-KARNE, ALT-GUVENLIK, U2U-KARNE |
| A8 | 12, 06, 09, 15, 17, 18 | BRM-MCP, ENT-MCP, GUV-ENJ, ENT-KURULUM, ENT-AKIS, BRM-PLAN, CNL-MCP |
| A9 | 13, 06, 18 | BRM-MOD, ENT-API, GUV-YEREL, CNL-MOD |
| A10 | 14, 17, 18 | ENT-ONIZLEME, GUV-ONIZLEME, U2U-ONIZLEME |
| A11 | 15, 17, 18 | BRM-KORUMA, ENT-ALICI, ENT-DEPO, BRM-KULLANIM, ALT-ANLATICI, GUV-SIR, CNL-CC |
| A12 | 16 | ENT-BAGDASTIRICI, BRM-KAYIT, BRM-MIMARI, CNL-CODEX, CNL-GEMINI |
| A13 | 21, 19, 20, 23, 24 | Tümü |
