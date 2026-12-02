# Kapı raporu · A13

## 1. Özet

**Koşullu geçti.** A13.1–A13.7 bitti. Kapı temiz ağaçta koştu (`8ac99ac`, işlenmemiş dosya 0) ve bütün adımları yeşil: biome, her `tsc`, bağımlılık kuralları, 227 vitest dosyası, masaüstü uygulaması dahil 12 Playwright dosyası, yayın paketinden koşan 10 Playwright dosyasında 81 test ve kapsama. Kapsama hedeflerinin hepsi tuttu (web bileşen mantığı %60,2 ile hedefin hemen üstünde). Dört denetçinin bulgularından güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyenlerin hepsi `db0b6c1` ve `8ac99ac` ile düzeltildi ya da karar kaydına yazıldı; güvenliği etkilemeyen maddeler ILERLEME §7'de. Koşul canlı testlerdir: CNL-CC, CNL-MCP, CNL-MOD, CNL-CODEX ve CNL-GEMINI çalıştırılmadı. Kabul raporu (`raporlar/kabul.md`) özelliklerde tamam 38, kısmi 8, yok 0; ilkelerde tamam 12, kısmi 1, yok 0 der; kısmi satırların hepsi canlı test ister. Kurulum dosyası derlendi, gerçek makinede kurulup kaldırılmadı. DK1–DK3 "Bekliyor".

<!-- gate:auto:start -->
Komutun hükmü: **koşullu (canlı testler çalıştırılmadı)** · aşama A13 · HEAD 8ac99ac · işlenmemiş dosya 0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 340 ms |
| tsc tsconfig.json | geçti | 573 ms |
| tsc packages/adapters/tsconfig.json | geçti | 327 ms |
| tsc packages/core/tsconfig.json | geçti | 350 ms |
| tsc packages/engine/tsconfig.json | geçti | 722 ms |
| tsc packages/mapper/tsconfig.json | geçti | 393 ms |
| tsc apps/cli/tsconfig.json | geçti | 544 ms |
| tsc apps/desktop/tsconfig.json | geçti | 503 ms |
| tsc apps/web/e2e/tsconfig.json | geçti | 306 ms |
| tsc apps/web/tsconfig.json | geçti | 489 ms |
| tsc plugin/tsconfig.json | geçti | 252 ms |
| dependency-cruiser | geçti | 1302 ms |
| unit tests (core, adapters, architecture) | geçti | 1853 ms |
| vitest (227 files) | geçti | 83595 ms |
| playwright (12 files) | geçti | 259630 ms |
| playwright, published package (10 files) — 81 passed, 0 not passed | geçti | 151381 ms |
| kapsama (vitest, unit) | geçti | 28915 ms |

## 3. Test grupları

| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |
| --- | --- | --- | --- | --- | --- | --- |
| **BRM-MIMARI** | 5 | 30 | 30 | 0 | 0 |  |
| **BRM-DIL** | 3 | 26 | 26 | 0 | 0 |  |
| **BRM-OLAY** | 3 | 53 | 53 | 0 | 0 |  |
| **BRM-SIR** | 3 | 145 | 145 | 0 | 0 |  |
| **BRM-KANCA** | 7 | 113 | 113 | 0 | 0 |  |
| **BRM-OTEL** | 3 | 28 | 28 | 0 | 0 |  |
| **BRM-KAYIT** | 9 | 88 | 88 | 0 | 0 |  |
| **ENT-DEPO** | 9 | 110 | 110 | 0 | 0 |  |
| **ENT-ALICI** | 9 | 118 | 118 | 0 | 0 |  |
| **BRM-OTURUM** | 3 | 173 | 173 | 0 | 0 |  |
| **BRM-KULLANIM** | 6 | 84 | 84 | 0 | 0 |  |
| **ENT-API** | 26 | 149 | 149 | 0 | 0 |  |
| **ENT-AKIS** | 11 | 96 | 96 | 0 | 0 |  |
| **ENT-KURULUM** | 17 | 177 | 177 | 0 | 0 |  |
| **GUV-YEREL** | 36 | 262 | 262 | 0 | 0 |  |
| **GUV-SIR** | 16 | 109 | 109 | 0 | 0 |  |
| **TKR-OYNAT** | 4 | 17 | 17 | 0 | 0 |  |
| **PRF-ALIM** | 1 | 1 | 1 | 0 | 0 |  |
| **CNL-CC** | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| **BRM-KOMUT** | 4 | 119 | 119 | 0 | 0 |  |
| **BRM-ANLATICI** | 9 | 161 | 161 | 0 | 0 |  |
| **ALT-ANLATICI** | 4 | 20 | 20 | 0 | 0 |  |
| **U2U-IZLE** | 3 | 19 | 19 | 0 | 0 |  |
| **U2U-KURULUM** | 2 | 14 | 14 | 0 | 0 |  |
| **U2U-DIL** | 2 | 10 | 10 | 0 | 0 |  |
| **ERS-ARAYUZ** | 1 | 10 | 10 | 0 | 0 |  |
| **GUV-XSS** | 2 | 16 | 16 | 0 | 0 |  |
| **PRF-ARAYUZ** | 1 | 2 | 2 | 0 | 0 |  |
| **BRM-PLAN** | 5 | 94 | 94 | 0 | 0 |  |
| **BRM-TAHMIN** | 8 | 82 | 82 | 0 | 0 |  |
| **BRM-TAKILMA** | 1 | 16 | 16 | 0 | 0 |  |
| **ALT-TAHMIN** | 1 | 2 | 2 | 0 | 0 |  |
| **BRM-TARAYICI** | 7 | 268 | 268 | 0 | 0 |  |
| **BRM-CIZGE** | 1 | 22 | 22 | 0 | 0 |  |
| **BRM-DEDEKTOR** | 20 | 294 | 294 | 0 | 0 |  |
| **ENT-DIZIN** | 5 | 21 | 21 | 0 | 0 |  |
| **GUV-YOL** | 8 | 117 | 117 | 0 | 0 |  |
| **PRF-TARAMA** | 1 | 1 | 1 | 0 | 0 |  |
| **ALT-HARITA** | 1 | 209 | 209 | 0 | 0 |  |
| **U2U-HARITA** | 3 | 40 | 40 | 0 | 0 |  |
| **BRM-GUVENLIK** | 9 | 134 | 134 | 0 | 0 |  |
| **BRM-KARNE** | 5 | 91 | 91 | 0 | 0 |  |
| **ALT-GUVENLIK** | 1 | 6 | 6 | 0 | 0 |  |
| **U2U-KARNE** | 2 | 21 | 21 | 0 | 0 |  |
| **BRM-MCP** | 2 | 45 | 45 | 0 | 0 |  |
| **ENT-MCP** | 4 | 23 | 23 | 0 | 0 |  |
| **GUV-ENJ** | 1 | 2 | 2 | 0 | 0 |  |
| **CNL-MCP** | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| **BRM-MOD** | 7 | 154 | 154 | 0 | 0 |  |
| **CNL-MOD** | 3 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| **ENT-ONIZLEME** | 4 | 63 | 63 | 0 | 0 |  |
| **GUV-ONIZLEME** | 6 | 46 | 46 | 0 | 0 |  |
| **U2U-ONIZLEME** | 5 | 24 | 24 | 0 | 0 |  |
| **BRM-KORUMA** | 4 | 201 | 201 | 0 | 0 |  |
| **ENT-BAGDASTIRICI** | 7 | 105 | 105 | 0 | 0 |  |
| **CNL-CODEX** | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| **CNL-GEMINI** | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- CNL-CC: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)
- CNL-MCP: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)
- CNL-MOD: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)
- CNL-CODEX: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)
- CNL-GEMINI: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)

## 5. Eşikler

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
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Bu kapıda dört denetçi çalıştı: `guvenlik-denetcisi` (G1–G14), `test-denetcisi` (T1–T17, ardından ikinci tur U1–U12), `plan-uyum-denetcisi` (P1–P20) ve `sade-dil-denetcisi` (S1–S25). Güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyen bulguların hepsi `db0b6c1` ve `8ac99ac` ile düzeltildi ya da belgelenip karar kaydına yazıldı (karar 0033 ek 28–35, karar 0034). Güvenliği etkilemeyen maddeler ILERLEME §7'de.

### Güvenlik (G1–G14)

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| G1 | Kurulum dosyası klasör seçtiriyordu; kaldırıcı klasörü bütünüyle sildiği için kişinin kendi dosyalarının olduğu bir klasör seçilirse onlar da giderdi | Klasör kurulumun kendi klasörüdür (`%LOCALAPPDATA%\Programs\<ad>`), seçtirilmez; `tools/desktop.test.ts` |
| G2 | Bu bulgunun ayrıntılı kaydı oturum özetinde kayboldu | Düzeltmesi `db0b6c1` içindedir; kod yorumlarında kimliğiyle geçmiyor, bu yüzden burada adı yazılamadı |
| G3 | Silme ve yeniden kurma sırasında tutulan kilit port 1 taşıyordu; istemci, kanca ve durum satırı orada bir motor arayıp belirteci gönderebilirdi | Bakım kilidi portsuz; bu sırada motor başlamaz (`runtime/lock.ts`, `data.test.ts`) |
| G4 | Tümünü silmek projeye özgü ayarları ve içe aktarma kaydını bırakıyordu; ikisi de proje adlarını ve klasörlerini taşır | Kayıtlarla birlikte silinir (`data.test.ts`) |
| G5 | Ajan da belirteci tuttuğu için "bu oturumda izin ver" önceden, "bu kez devam" sınırsız çağrılabiliyordu | İzin yalnız oturumda görülmüş bir eşleşmeye; "devam" yalnız fren durdurmuşken ve oturum başına en çok 3 kez; açık soru 7 güncellendi |
| G6 | Motor kapalıyken porta başka bir sürecin oturması ve emniyet kemerinin bir sınır olmaması belgelenmemişti | docs/20 TH-23 ve TH-24, SECURITY.md "Known limits" |
| G7 | Dışa aktarma bütün depoyu tek seferde okuyup olay döngüsünü tutuyordu; bu sürede kancalar cevapsız kalırdı | Sayfa sayfa akış (500 olay), her sayfadan sonra döngüye dönülür; çıktı bayt bayt aynıdır (`data-route.test.ts`) |
| G8 | Dışa aktarılan dosya herkesin okuyabileceği izinle yazılabiliyordu | Kipleri olan sistemde yalnız sahibine açık (`cli/test/data.test.ts`) |
| G9 | Klasör adı denetim karakterleriyle silme sorusunu yeniden yazabiliyordu | Ad tek satıra indirilir, denetim karakterleri atılır (`cli/test/data.test.ts`) |
| G10 | Asar bütünlük denetiminin motoru da kapsadığı yazıyordu; motor asar dışında düz dosyadır | İddia düzeltildi (karar 0033 madde 15, 28), docs/20 TH-25, SECURITY.md; özet listesi ILERLEME §7 |
| G11 | "Yalnız 127.0.0.1" yalnız motorun portunda ölçülüyordu | Uygulamanın bütün süreç ağacındaki TCP ve UDP dinleyicileri ölçülür (`masaustu.spec.ts`) |
| G12 | Kaldırıcı neyin kaldığını söylemiyordu | Kaldırmadan önce iki dilde uyarı: ajan ayarlarındaki girdiler ve Seyir klasörü kalır; İptal kaldırmayı durdurur (`tools/desktop.test.ts`) |
| G13 | İki başlatma eski kilidi birlikte bulursa biri ötekinin yeni yazdığı kilidi silebiliyordu | Eski kilit ikinci bir dışlayıcı dosyayla ve yalnız hâlâ aynı kilitse değiştirilir (`runtime/lock.ts`) |
| G14 | Masaüstünde önizleme çerçevesi açılır pencere açabiliyordu; uygulama adresi kişinin tarayıcısına verir ve hangi çerçevenin istediğini bilemez | Masaüstünde çerçevenin sandbox'ı açılır pencereye izin vermez; projenin sayfaları uygulamanın önizleme penceresinde açılır |

### Test (T1–T17 ve ikinci tur)

**İlk tur (T1–T17).** Düzeltmeler `db0b6c1` içinde. Dosyalarda numarasıyla kayıtlı olanlar: T1 kapsama kapıda ölçülür (karar 0033 madde 35); T7 CI'ye `e2e` ve `pack` işleri (madde 34); T8 masaüstü girişinin Node seçimi ve tepsi özeti testli (`apps/cli/test/desktop.test.ts`); T9 güncelleme denetimi uygulamadaki gibi sınanır (`apps/desktop/src/updates.test.ts`). Aynı turda: ekran görüntüsü tarayıcısının önizleme kökeni dışına istek atmadığı olumlu kontrolle gösterilir; harita şeması kanıtsız öğeyi reddeder ve her örnek projenin kanıtı gerçek bir satırı gösterir; git isteyen testler git yoksa geçmiş sayılmaz, kalır; npm önbelleği ve ayar dosyası testin klasöründe kalır; başlatıcının Node 24 denetimi sınanır; docs/24'ün her satırı dosya ve grupla denetlendi. Bu turun numara numara listesi oturum özetinde kayboldu; yukarıdaki numaralar dosyalarda kayıtlı olanlardır.

**İkinci tur (U1–U12).** Kapı yeniden koşmadan önce düzeltildi; iki madde ertelendi.

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| U1 | Masaüstü ekran görüntüsü testi uygulamanın kendi tarayıcısını sistemdeki bir tarayıcıya düşmekten ayıramıyordu | Testte sistem tarayıcılarının arandığı klasörler boş bir klasörü gösterir; küçük resim ancak uygulamanın kendi tarayıcısından gelebilir (`masaustu.spec.ts`) |
| U2 | Yeniden kurma kilidi testi bakım kilidini tam sınamıyordu | Kilit portsuz ve bakım işaretli; bu sırada ne istemci ne kanca bir motor bulur; aynı belirteçle motor kilidi bulunur, olumlu kontrol (`rebuild.test.ts`) |
| U3 | Risk ve önlem bulgusu kanıtsız kabul ediliyordu; yığın bilgisi de | Şema en az bir kanıt ister, yalnız eksiklik (gap) bulgusu kanıtsız olabilir; kayıtlı bulgu (`Finding`) kuralı devralır; ret örnekleri (`findings.test.ts`, `model.test.ts`) |
| U4 | Paket testi `Host` denetimini hiç sınamıyordu; dış adres yoksa denetim sessizce atlanıyordu | Ham isteklerle yabancı `Host` API'de, sayfada ve POST'ta 403, motorun kendi adları 200; doğru POST doğrulamada `422 invalid-request` ile durur, bir şey değiştirmez; 127.0.0.2'ye bağlanılamaz; koşamayan denetim rapora not düşer (`pack.test.ts`) |
| U5 | Masaüstünün motoru başlatması (`startDesktop`) sınanmıyordu | Başka motor çalışırken uygulama onu gösterir, kapanınca kilidine dokunmaz; Node yokken motor açılır ve durum satırı `setup.blocked.noNode` nedeniyle reddedilir, Node varken reddedilmez (`desktop.test.ts`) |
| U6 | Paket kapsaması başka paketlerin testlerinin geçtiği satırları da sayıyor | Karar 0033 madde 35'e yazıldı; çekirdeği yalnız kendi testleriyle ölçmenin yolu da orada |
| U7 | Örnek dosyaların satır sayısı sondaki satır sonu yüzünden bir fazla çıkıyordu | Düzeltildi; yığın ve bulgu kanıtları da aynı denetime girdi (`samples.test.ts`) |
| U8 | Belgeler `x-user-staging-id` için "gönderilmez" ve "boşaltılır" diyordu; kod her kurulumda aynı sıfır kimliği gönderir | docs/20 §6 ve karar 0033 madde 29 koda uyduruldu; test belgeyi anar (`update-request.test.ts`) |
| U9 | Önizleme penceresinin uygulamaya köprüsünün olmadığı ve başka kökene gidemediği sınanmıyordu | Önizleme penceresinde köprü yok, ana pencerede var; başka kökene gidiş uygulamanın korumasına takılır, hiçbir gezinme işlenmez, dış port bir şey duymaz (`masaustu.spec.ts`). Dış adrese pencere açılmaz |
| U10 | Ekran görüntüsü tarayıcısında WebRTC, izin ve indirme reddi tarayıcı içinde sınanmadı | Ertelendi (ILERLEME §7): kurallar kodda, testleri yok |
| U11 | Bağlantı yönlendirmesi IPv6 biçimli geri döngü adreslerini sınamıyordu | `[::ffff:127.0.0.1]`, `[::ffff:7f00:1]` ve `[::]` ret listesinde (`policy.test.ts`) |
| U12 | Motor başlayamadığında çıkan metinler ve `doctor`'un bakım kilidi iletisi uçtan uca sınanmadı | Ertelendi (ILERLEME §7) |

**Kapıdan önceki son koşuda çıkan.** `db0b6c1` altı bant testi kalmış hâlde atıldı: eklenti demeti son tam koşudan sonra yeniden derlenmişti ve bant cümleleri sade dil düzeltmesinde değişmişti. Testlerin elle yazılmış cümleleri yeni metne göre `8ac99ac` ile güncellendi; kapı yeşil koştu.

### Plan (P1–P20)

- **Kod:** npx'ten çalışan kurulum durum satırını ve kanca komutunu yazmaz (P6, karar 0033 madde 31); depo yükseltilmeden önce kopyası alınır ve yükseltme tek işlemdir (P10, madde 32); dış istekler kartında güncelleme satırı ne zaman, nereye, ne gitmez diye yazar, Anlatıcı+ yer tutucusu kaldırıldı (P4, P15, madde 29–30); CI'ye `e2e` ve `pack` işleri (P11, madde 34); kapı kapsamayı ölçer ve `raporlar/kabul.md` yazar (P2, P3, madde 35).
- **Belgeler:** docs/20 §3, §5, §6 ve TH-04; docs/21 §1, §5, §6; README ve README.tr; SECURITY; CHANGELOG; docs/24 tablosunun her satırı dosya ve grupla denetlendi; kaynaklar.md'de sonradan giren sürümler (P19).
- **Kayıt altına alınan sapmalar:** masaüstünde silme düğmesi yok (P5), Windows izinleri kalıtımla (P7), portu tutan süreç adlandırılmaz (P9), `minPlugin` yok (P10), `release` işi yazılmadı (P11), güncelleme denetimi `Registry` portunun dışında (P4, açık soru 10).
- **Ertelenenler (ILERLEME §7):** P5, P7, P10 (`minPlugin`), P11 (`release`), P16 (`pnpm dev` betiği).

### Sade dil (S1–S25)

Masaüstü, Bağlantı, bant, CLI ve README metinleri kod bilmeyen birine göre yeniden yazıldı. Öne çıkanlar:

- "Guard" her yerde "Emniyet kemeri / Safety belt" oldu; README ve CHANGELOG bunu sınır değil yardım diye anlatır.
- Bant ve hata metinleri iki yolu birlikte söyler: "uygulama ya da `seyir start`", "Bağlantı sayfasında 3. seviye ya da `seyir setup --level 3`".
- Tepsideki sayılar çoğul sorunu olmadan yazılır ("Seni bekleyen oturumlar: 2").
- İçe aktarma başarısız olunca komut yerine "Yeniden dene" düğmesi çıkar.
- Silme sorusu neyin kaldığını söyler: Seyir ayarları ve kurulum kayıtları; kurulum yine geri alınabilir. Kapıdan önceki son koşu bu cümlede doldurulmayan bir `{app}` buldu; düzeltildi.
- Ertelenen: S14, sözlükte "Bağlantı anahtarı" girdisi (ILERLEME §7).

## 7. Doğrulananlar

- **Masaüstü e2e** (`masaustu.spec.ts`) 4/4: sigortalar; uygulamanın bütün süreç ağacı yalnız 127.0.0.1'de dinler; belirteç, Host ve Origin; kayıtlı akış; çıkışta motorun durması; önizleme penceresinde köprü yok ve başka kökene gidiş işlenmez; sistem tarayıcıları bulunamazken ekran görüntüsü yine alınır, yani uygulamanın kendi tarayıcısından gelir; o tarayıcı önizleme kökeni dışına hiç istek atmaz (aynı sayfa önizleme penceresinde dış porta iki istek atar, olumlu kontrol).
- **Paket** (`pack.test.ts`) 6/6: ağsız kurulum, npm önbelleği ve ayar dosyası geçici klasörde; başlatıcı Node 18, 22 ve 23'ü iki dilde reddeder, 24 ve 26'da açılır; paketten başlayan motor yabancı `Host`'u API'de, sayfada ve POST'ta 403 ile reddeder, 127.0.0.2'den ve makinenin dış adresinden bağlanılamaz.
- **Tam takım** kapıdan önce: 227 vitest dosyası, 4144 test, hepsi geçti; atlanan yok.
- **Windows izinleri** geçici klasörde `icacls` ile ölçüldü: yeni klasör ve dosya yalnız SYSTEM, Administrators ve kullanıcıya açık, hepsi kalıtımla (karar 0033 madde 33).
- **Kurulum dosyası** derlendi; gerçek makinede kurulup kaldırılmadı (Enes'in el testi).
- Gerçek `~/.claude`, `~/.seyir`, `~/.codex` ve `~/.gemini` klasörlerine dokunulmadı; testler geçici ev klasörleri kullanır. Gerçek `claude`, `codex` ve `gemini` çalıştırılmadı.

## 8. Sapmalar ve açık sorular

- **Kararlar:** 0033 (madde 1–27, ek 28–35) ve 0034.
- **Plandan farklar:** yayın paketi `tsc -b` yerine rolldown demeti; `DELETE /api/v1/data` yerine motor dururken `seyir data delete`; motor salt okunur açılmaz, eski sürüm dosyayı açmayı sürdürür; `minPlugin` yok; `release` işi yok; `DesktopNotifier` yerine Atölye'nin bildirimi.
- **Açık sorular:** 7 (kanca belirteci, G5 ile daraltıldı), 8 (yayın adresi, `appId`, imza), 9 (güvenlik bildirimi adresi), 10 (güncelleme denetimi `Registry` dışında, yeni). Hepsi ilk yayından önce Enes'in.
- **Kapsama:** bütün hedefler tuttu; web bileşen mantığı %60,2 ile hedefin hemen üstünde. `.tsx` dahil web toplamı %21,4: sayfalar tarayıcı testlerinde koşar (karar 0033 madde 35).

## 9. Enes'in deneyeceği şey

1. **Kurulum dosyası:** `dist/desktop/release` altındaki kurulum dosyasını bir deneme kullanıcısında kur. SmartScreen uyarısını gör (imzasız). Uygulamayı aç, Bağlantı sayfasında seviye seç, bir Claude Code oturumunu izle. Sonra Denetim Masası'ndan kaldır: önce iki dilli uyarı gelmeli; kaldırınca başlatma girdisi ve tarayıcı profili gitmeli, Seyir klasörü kalmalı.
2. **npm paketi:** temiz bir klasörde `npx seyir --version`, sonra `npm i -g` ile kalıcı kurulum ve `seyir setup`. npx ile denerken durum satırının kurulmadığını ve nedenini söylediğini gör.
3. **Kabul:** `raporlar/kabul.md`'yi oku; "kısmi" satırlar canlı testlerdir (CNL-CC, CNL-MCP, CNL-MOD, CNL-CODEX, CNL-GEMINI). docs/23 §3 (beş soru testi) ve §5 (dayanıklılık) ile birlikte tamamla. Ardından DK1–DK3 ve açık sorular 1, 2, 7–10.
