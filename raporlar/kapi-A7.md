# Kapı raporu · A7

## 1. Özet

**Koşullu geçti.**

- **Kapı komutu:** temiz ağaçta geçti (`9acc454`, işlenmemiş dosya 0). Bu kapının bütün grupları yeşil:

  | Grup | Test |
  | --- | --- |
  | BRM-GUVENLIK | 133 |
  | BRM-KARNE | 91 |
  | ALT-GUVENLIK | 6 |
  | U2U-KARNE | 21 |

  Önceki aşamaların grupları da yeşil.
- **Denetçiler:** güvenlik, test ve sade dil denetçileri çalıştı. 32 bulgu geldi, altısı yüksek. Güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyenlerin hepsi bu kapıda düzeltildi (karar 0026). Biri teknik olarak kapatılamayan bir sınıra dayanıyor; kalan risk olarak yazıldı (TH-22). Ertelenen iki madde düşük önemli (§8).
- **Neden koşullu:** güvenlik merceği ve karne yalnız örnek projelerde sınandı. Gerçek bir projede bulguların ve karnenin doğru çıkıp çıkmadığına Enes bakacak (§9). TH-22'nin kabulü de DK2'de Enes'e soruluyor (§8).
<!-- gate:auto:start -->
Komutun hükmü: **geçti** · aşama A7 · HEAD 9acc454 · işlenmemiş dosya 0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 260 ms |
| tsc tsconfig.json | geçti | 413 ms |
| tsc packages/adapters/tsconfig.json | geçti | 250 ms |
| tsc packages/core/tsconfig.json | geçti | 286 ms |
| tsc packages/engine/tsconfig.json | geçti | 483 ms |
| tsc packages/mapper/tsconfig.json | geçti | 382 ms |
| tsc apps/cli/tsconfig.json | geçti | 411 ms |
| tsc apps/web/e2e/tsconfig.json | geçti | 282 ms |
| tsc apps/web/tsconfig.json | geçti | 413 ms |
| dependency-cruiser | geçti | 1001 ms |
| unit tests (core, adapters, architecture) | geçti | 1086 ms |
| vitest (132 files) | geçti | 70676 ms |
| playwright (8 files) | geçti | 146369 ms |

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
| ENT-AKIS | 8 | 73 | 73 | 0 | 0 |  |
| ENT-KURULUM | 4 | 48 | 48 | 0 | 0 |  |
| GUV-YEREL | 15 | 172 | 172 | 0 | 0 |  |
| GUV-SIR | 10 | 65 | 65 | 0 | 0 |  |
| TKR-OYNAT | 4 | 17 | 17 | 0 | 0 |  |
| PRF-ALIM | 1 | 1 | 1 | 0 | 0 |  |
| CNL-CC | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| BRM-KOMUT | 4 | 117 | 117 | 0 | 0 |  |
| BRM-ANLATICI | 5 | 142 | 142 | 0 | 0 |  |
| ALT-ANLATICI | 1 | 6 | 6 | 0 | 0 |  |
| U2U-IZLE | 1 | 14 | 14 | 0 | 0 |  |
| U2U-KURULUM | 1 | 7 | 7 | 0 | 0 |  |
| U2U-DIL | 1 | 7 | 7 | 0 | 0 |  |
| ERS-ARAYUZ | 1 | 6 | 6 | 0 | 0 |  |
| GUV-XSS | 1 | 4 | 4 | 0 | 0 |  |
| PRF-ARAYUZ | 1 | 2 | 2 | 0 | 0 |  |
| BRM-PLAN | 4 | 89 | 89 | 0 | 0 |  |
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
| **BRM-GUVENLIK** | 9 | 133 | 133 | 0 | 0 |  |
| **BRM-KARNE** | 5 | 91 | 91 | 0 | 0 |  |
| **ALT-GUVENLIK** | 1 | 6 | 6 | 0 | 0 |  |
| **U2U-KARNE** | 2 | 21 | 21 | 0 | 0 |  |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- Bu kapıda canlı test yok.

## 5. Eşikler

- ALT-ANLATICI: flows 6, lines 86, matched 86
- ALT-TAHMIN: forecasts 8, inRange 6, share 0.75, open 1, deviations 0 / 0.2857 / 0.1 / 0.1667 / 0.3125 / 0.2 / 0.0667 / 0.1667
- PRF-TARAMA: files 10002, firstScanMs 1668, updateMs 184,169,170,165,207, slowestUpdateMs 207
- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 3, processingMaxMs 21.1, streamSamples 572, streamP95Ms 154, streamMaxMs 171
- PRF-ARAYUZ: lines 5051, coldOpenMs 135, burstMessages 12, burstBytes 49238, burstLargestBytes 23063, firstPageLines 2020, firstDrawMs 139, scrollP95Ms 17, scrollMaxMs 21, liveLines 101, sockets 1, map A6
- PRF-ARAYUZ: part map, mapItems 2000, mapFirstDrawMs 71, mapRows 500, mapScrollP95Ms 4, mapScrollMaxMs 13
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Bu kapıda üç denetçi çalıştı:

- `guvenlik-denetcisi` (G): 8 bulgu, biri yüksek;
- `test-denetcisi` (T): 9 bulgu, ikisi yüksek;
- `sade-dil-denetcisi` (D): 15 bulgu, üçü yüksek.

Güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyenlerin hepsi bu kapıda düzeltildi. Bir güvenlik bulgusu (G4) düzeltilemez bir sınıra dayanıyor: kalan risk olarak kaydedildi (TH-22) ve önlemi yazıldı. Kararların ayrıntısı karar 0026'da.

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| G1 (yüksek) | G-13 bulgusu koda yazılmış JWT imza sırrını alıntıda düz saklıyordu; çekirdeğin süzgeci konumsal değişmezi ve PyJWT `key="…"` biçimini tanımıyordu. Sır depoya, API'ye, arayüze ve görev metnine gidiyordu | Sırrın sütun aralığı, alıntı kırpılmadan önce `«gizli»` ile örtülür; `issue()` her değeri süzer. Test: Python (konumsal ve `key=`), `jwt.sign`, `TextEncoder` alıntılarında değer yok (`3fab876`) |
| G2 | Kilit dosyasındaki "tam sürüm" git adresi, `file:` yolu ya da arşiv adresi olabiliyordu; bunlar OSV'ye gidebiliyordu | Yalnız sürüm biçimindeki sürüm sorulur, öteki sayılır. Test: altı biçim istek gövdesine hiç girmiyor (`4d550c1`) |
| G3 | Görev metninde projeden gelen değerler (`{endpoint}`, `{path}`) alıntı notunun dışında kalıyordu; U+2028 yeni satır gibi görünebiliyordu | Her değer ters tırnak içinde; uç yol karakterlerine iner; satır ayırıcılar boşluk olur; not ters tırnaklı değerleri de kapsar (`4d550c1`, `1d9849c`) |
| G4 | Yerel belirteci tutan ajan güvenlik açığı sorgusunu açabiliyor ya da bulgu kapatabiliyordu | Ajan belirteç dosyasını okuyabildiği için ayrı belirteç bir sınır kurmaz (docs/20 kapsam dışı notu). Her değişiklik motor günlüğüne tek satır düşer ve arayüzde görünür, geri alınır. TH-22 olarak yazıldı; kabulü Enes'e soruluyor (§8) (`4d550c1`, `9acc454`) |
| G5 | Başarısız OSV sorgusu her taramadan sonra yeniden gidiyordu | Sorgu zamanı istekten önce yazılır; hata da günde bir sayılır, saklı bulgular kalır (`4d550c1`) |
| G6 | G-01 `"supersecret123"` ve `"Password123!"` gibi sırları yer tutucu sanıyordu; Markdown, HTML ve öteki dosyalardaki önekli anahtarlara hiç bakılmıyordu | Yer tutucu yalnız değerin tamamı ya da başıysa sayılır; önekli kurallar her metin dosyasında çalışır (`3fab876`) |
| G7 | Yolunda `docs`, `token` ya da `static` geçen yazan uçlar G-04 riski olmuyordu; adı `authRouter` olan çözülemeyen yönlendirici her şeyi korumalı gösteriyordu | Açık uç metoda ve parçanın yerine bakar; çözülemeyen yönlendirici bilinmeyen sayılır, uçlar `unsure` olur (`3fab876`) |
| G8 | `issue()` değerleri yalnız kırpıyordu | Süzgeç ve denetim karakteri temizliği `issue()` içinde (`3fab876`) |
| T1 (yüksek) | ALT-GUVENLIK eşiği yalnız veri dosyasındaydı; bir ekili sorun silinse test boşa geçerdi | Test, bad-app'te G-01…G-20'nin her birinden tam bir ekili sorun ve clean-app'te `noCriticalOrHigh` ister. clean-app'te G-01, G-07, G-10, G-11 ve G-18'den hiç bulgu yok (`4d550c1`) |
| T2 (yüksek) | G-04'ü gizleyebilecek D-19 dallarının testi yoktu: DRF, Nest, FastAPI, Next, Hono, Fastify ve güvenli ara katmanlar | Dal başına bir proje, elle bulunmuş `auth` değeriyle; 0026'daki 18 ara katman; sürüm 1 çıkarımının yeniden yapılması (`3fab876`) |
| T3 | docs/11 §3.1'deki birçok kalıbın testi yoktu | Her kalıp için bir risk ve bir değişmez satırı. Hepsi zaten tanınıyordu. Bu sırada G-13 `verify_signature` hatası bulundu (§6 sonu) (`3fab876`) |
| T4 | Kapatılmış bulgunun kanıtı kalkıp dönerse ne olacağı sınanmıyordu | Kapatılmış, sonra kapandı, sonra açık; birimde ve uçlarda (`4d550c1`) |
| T5 | `attach()` ve `schedule()` hiç sınanmıyordu; OSV önem eşlemesinin üç değeri, 10 sn, 5 kimlik sınırı ve aralıklı sayısı sınanmıyordu | Sahte zamanlayıcıyla gecikme, birleşme, `afterScan` ve kayıt defterine soru; öteki değerler sabitlendi (`4d550c1`) |
| T6 | Karne e2e'si sayfayı yenileyerek bekliyordu; `findings.changed` sınanmıyordu | Yenilemeden bekler. Yeni testler: bakılmayanlar satırı, en iyi durum cümlesi, VS Code bağlantısının "gönderildi" yazması, kapatan oturum (`1d9849c`) |
| T7 | Beş motor testinde ve bir çekirdek testinde ham U+202E ve U+200D vardı | `\u` kaçışı; kaynak taraması temiz (`4d550c1`) |
| T8 | G-17'de yalnız boyut ya da yalnız tür denetimi sınanmıyordu | İkisi de risk; tür ve Flask `MAX_CONTENT_LENGTH` önlem (`3fab876`) |
| T9 | Zaman testinde açık süre yok; `reopen` belirsiz kimlik; git bağlantısı; izlenen `.env.example` | Dördü de eklendi (`4d550c1`) |
| D-H1, H2 (yüksek) | Önlem başlıkları ve karne cümlesi "güvenli" ya da "hepsi yerinde" diyordu (docs/11: ürün "güvenli" demez) | "Değerden çalıştırılan kod görmedim", "bakılan ölçütlerin hepsi geçti" gibi bakılanı söyleyen cümleler. Katalogda "güvenli" iddiası arayan yeni test (`1d9849c`) |
| D-H3 (yüksek) | Bağlantı sayfası "bütün veri bu bilgisayarda kalır" deyip OSV'ye gideni de söylüyordu | "Kodun ve oturumların bu bilgisayarda kalır. Güvenlik açığı sorgusu açık: yalnız paket adları, sürümleri ve ekosistemleri OSV'ye gider." (`1d9849c`) |
| D-M1…M5 | "Açık sorgusu açık" çift anlamı; kapatma açıklaması; G-06 cümlesi; Sade kipte sözlük yoktu; görev metinleri ajanın göremeyeceği ekranları ve koşamayacağı taramayı anıyordu | "Güvenlik açığı sorgusu"; sözlük bulgu başlığına, alan ve kategori cümlesine bağlandı, altı yeni terim; görev metinleri yalnız kanıta ve teste dayanıyor (`1d9849c`) |
| D-L1…L7 | Terim birliği (commit, tür denetimi, parola), yazım, çift iki nokta, TR ve EN farkları, ajanın ham kimliği | Hepsi düzeltildi; ajan adı tek yardımcıdan (`agents.ts`) gelir (`1d9849c`) |

Kapı öncesinde, birleştirme sırasında bulunup düzeltilenler:

| Konu | Nasıl düzeltildi |
| --- | --- |
| Next.js `basePath: '/docs'` her ucu "açık olması beklenir" yapıyor, G-04 hiçbir şeyi göstermiyordu | Sözcükler rotanın kendisinde aranır (0026 madde 3) (`9927b77`) |
| ALT-GUVENLIK altı farkla düşüyordu: G-12 md5 (fonksiyon adı), G-19 kanıt satırı, G-09 ve G-13 ayardan okunan önlem, G-15 kanıt dosyası, G-17 boyut sözcükleri | Her fark örnek kaynağına bakılarak çözüldü; beklenenler karar 0025 ile tutarlıydı, kod düzeltildi (0026 madde 7–11) (`9927b77`) |
| Sağlık sayfası taramadan 1 sn sonra biten denetimi görmüyordu | Yeni akış iletisi `findings.changed` (0026 madde 1) (`a29b7ea`) |
| KR-Y3 yalnız dosyadan dosyaya kenarları sayıp kütüphaneye içe aktaran projeyi uygulanamaz yapıyordu | Karar 0025'e göre yalnız hiç içe aktarma kenarı yoksa uygulanamaz (`9927b77`) |
| G-13 `options={"verify_signature": …}` seçeneklerdeki herhangi bir `False`'a bakıyordu | O anahtarın kendi değerine bakar (`3fab876`) |

## 7. Doğrulananlar

- **Komutlar (son commit'lerden önce, aynı kod):**
  - vitest: 128 dosya, 2.716 test geçti;
  - `tsc --noEmit` yedi projede 0;
  - biome 0, yalnız eski üç uyarı;
  - uçtan uca: `karne.spec` 11, `xss.spec` 4, `dil.spec` 7, `erisim.spec` 6, `harita.spec` 9 test, hepsi geçti.
- **Kaynakta ham görünmez karakter:** taramada hiç çıkmadı.
- **Kapı:** `node tools/gate.ts A7` iki kez temiz ağaçta koştu.
  - İlk koşu `bbddc8e`'de geçti: 132 vitest dosyası, 8 Playwright dosyası.
  - Denetçi düzeltmelerinden sonraki koşu `9acc454`'de geçti: 132 vitest dosyası (70,7 sn), 8 Playwright dosyası (146,4 sn).
- **ALT-GUVENLIK:**
  - `bad-app` içinde ekili 20 sorunun 20'si yolunda ve satırında bulunuyor, görev metni her birini anıyor.
  - `clean-app` içinde açık `critical` ve `high` yok; G-01, G-07, G-10, G-11 ve G-18'den hiç bulgu yok; beklenen önlemler görülüyor.
  - Test denetçisi 20 ekili satırı kaynakla elle karşılaştırdı.
- **BRM-KARNE:**
  - 36 ölçütün her birinin geçen ve kalan durumu sınanıyor; uygulanamaz olabilen her ölçütün uygulanamaz durumu da.
  - Dört örneğin (`bad-app`, `clean-app`, `flask-legacy`, `script-only`) 36 ölçütü ve 8 puanı elle yazılmış beklenenle eşleşiyor.
  - Test denetçisi 32 puanı yeniden hesapladı, kopya değer bulmadı.
- **Gizlilik:**
  - Güvenlik açığı sorgusu kapalı başlar.
  - Açıkken OSV'ye yalnız ekosistem, paket adı ve sürüm biçimindeki sürüm gider.
  - İstek 10 sn'de kesilir, yanıt 5 MB ile sınırlıdır, yönlendirme izlenmez.
  - Her istek motor günlüğüne tek satır düşer.
  - Testler bunları gerçek bir `OsvRegistry` ve sahte bir sunucuyla sınıyor; gerçek OSV'ye istek atılmadı.
- **Sırlar:**
  - G-02 izlenen hassas dosyanın içeriğini açmaz.
  - G-13 alıntısında sır yok.
  - G-20 yalnız değişken adını tutar.
  - Örneklerdeki bütün sırlar `SAHTE` taşır ve gerçek anahtar biçimine uymaz.

## 8. Sapmalar ve açık sorular

- **Kararlar:** bu kapının kararları 0025 ve 0026'da. Türleri "doküman boşluğunu doldurma" ve "belgeden farklı davranış".
  - docs/05, 11, 18 ve 20 güncellendi.
  - docs/20'ye TH-22 eklendi.
- **Belgeden farklı davranışlar:**
  - açık uçlar metoda ve parçanın yerine bakar;
  - G-06 Supabase'siz PostgreSQL'de `low`;
  - yeni akış iletisi `findings.changed`;
  - `dismiss` ve `reopen` belirsiz kimlikte `?project=` ister.
- **Açık soru (DK2'de Enes'e):** TH-22'nin kalan riski kabul edilsin mi? Proje içeriğiyle yönlendirilen bir ajan, kullanıcının yerel belirteciyle güvenlik açığı sorgusunu açabilir ya da bulgu kapatabilir. Ayrı belirteç bunu engellemez, çünkü ajan belirteç dosyasını okuyabilir.
  - Bugünkü önlem: her değişiklik günlükte görünür ve geri alınır.
  - Daha sıkısı istenirse bir seçenek, bu iki işlemin yalnız tarayıcıdaki bir tıklamayla onaylanması olabilir. Ancak aynı kullanıcının yazılımına karşı o da tam sınır değildir.
- **Hüküm koşullu:** güvenlik merceği ve karne yalnız örnek projelerde sınandı (§9). TH-22 de Enes'in kararını bekliyor.
- **Ertelenen iki madde (ILERLEME §7):**
  - T10: güvenlik merceğindeki bulgu düğmelerinin içindeki başlıklarda sözlük işareti yok, çünkü düğme içinde düğme olamaz. Sade kip açıklaması bulgu ayrıntısında görünür.
  - T11: sırrı örten `«gizli»` sabiti çekirdekten dışa aktarılmadığı için mapper'da ikinci kez yazılı; değer aynı.
- **DK2:** A7 T2 teslimini tamamlar. Plan "kapıdan sonra dur" diyor; karar 0003 gereği iş A8 ile sürüyor. DK2 "Bekliyor".

## 9. Enes'in deneyeceği şey

1. **Kendi projende karne:** `pnpm seyir start` ile Atölye'yi aç, projeni seç ve **Sağlık** sayfasına geç.
   - Sekiz çubuk ve her kategorinin cümlesi projen için doğru mu?
   - **En önemli 3 eksiği gönder**'e bas. Açılan metin ajanına verilebilecek kadar açık mı, kanıt satırları doğru mu?
2. **Güvenlik merceği:** **Harita** sayfasında **Güvenlik** merceğini aç.
   - Riskler kanıtlarıyla doğru dosyayı ve satırı gösteriyor mu?
   - Yanlış bulduğun birini gerekçe yazarak kapat, sonra **Sağlık** sayfasındaki **Kapattıkların** sekmesinden geri aç.
   - Hiçbir yerde "güvenli" yazmamalı.
3. **Güvenlik açığı sorgusu:** **Bağlantı** sayfasında sorguyu aç ve onayla, sonra yeniden tara.
   - Motor günlüğünde istek satırında yalnız `ad@sürüm` listesi görünmeli.
   - Bağımlılıklar alanında sonuç ya da "bakılmadı" nedeni çıkmalı.
4. **DK2 sorusu:** §8'deki TH-22 için kararını ver: bugünkü önlem yeterli mi, yoksa tarayıcı onayı mı istenir?
