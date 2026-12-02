# İlerleme

Bu dosyayı ajan günceller, Enes okur. Her oturumun başında ilk okunan, sonunda son yazılan dosyadır. Plan `PLAN.md`dedir ve değişmez; burada yalnız nerede olduğumuz, ne öğrendiğimiz ve neyin beklediği durur.

## 1. Durum

| Aşama | Ad | Durum | Kapı raporu | Not |
| --- | --- | --- | --- | --- |
| A0 | İskelet ve çalışma düzeni | Geçti | [kapi-A0](raporlar/kapi-A0.md) | CI yazıldı; uzak depo olmadığı için hiç koşmadı |
| A1 | Olay omurgası | Koşullu geçti | [kapi-A1](raporlar/kapi-A1.md) | Gerçek kayıt ve `/usage` karşılaştırması Enes'te (§5 satır 4–7) |
| A2 | Oturum, kullanım ve canlı sunucu | Koşullu geçti | [kapi-A2](raporlar/kapi-A2.md) | CNL-CC canlı testi ve masaüstü denetimi (§5 satır 9, 17) Enes'te |
| A3 | Atölye | Kapıda | [kapi-A3](raporlar/kapi-A3.md) | |
| A4 | Tahmin ve uyarılar | Başlamadı | | |
| DK1 | Doğrulama: ilk kullanım (Enes) | Bekliyor | | docs/22 §4 |
| A5 | Harita I | Başlamadı | | |
| A6 | Harita II | Başlamadı | | |
| A7 | Güvenlik görünümü ve karne | Başlamadı | | |
| DK2 | Doğrulama: değer (Enes) | Bekliyor | | docs/22 §4 |
| A8 | MCP ve izlenebilirlik sözleşmesi | Başlamadı | | |
| A9 | Eklenti ve mod | Başlamadı | | |
| A10 | Önizleme tezgâhı | Başlamadı | | DK2'den sonra A8–A9 ile koşut yürüyebilir |
| A11 | Koruma ve kontrol | Başlamadı | | |
| DK3 | Doğrulama: yayın kararı (Enes) | Bekliyor | | docs/22 §4 |
| A12 | Çoklu ajan | Başlamadı | | |
| A13 | Masaüstü, yayın hazırlığı, kabul | Başlamadı | | |

Durum değerleri: Başlamadı · Sürüyor · Kapıda · Koşullu geçti · Geçti. Doğrulama kapıları için: Bekliyor · Geçti · Geçmedi.

## 2. Etkin aşama

**A3 · Atölye.** Kod bilmeyen birinin ajanı izleyebildiği ekran: anlatım, şu an kartı, yakıt, oturum özeti; ilk açılış ve gösteri kipi.

Başlangıç commit'i: `28c2b78` (A3.1–A3.3, A2 kapısından önce yazıldı). A2 kapı düzeltmeleri: `3b086bb`, `04254e4`. A3 işleri: `af3ca68`, `571c1ce`, `bd9b17b`; A2'den ertelenen bulgular `6fb4a83`; kararlar ve belgeler `72be333`.

### Çalışma planı

1. `core`: sınıflandırıcı, anlatıcı, oturum özeti (A3.1–A3.3, bitti).
2. `engine`: akış, özet ve şu an uçları; `feed.appended` iletisi; `replay --print-feed`; uyarı motoru (U-01, U-02, U-03, U-08…U-11).
3. `apps/web`: React 19, Vite 8, Tailwind 4, TanStack Query, Zustand; kabuk, Atölye, Projeler, Geçmiş, Bağlantı ve sihirbaz; ilk açılış ve gösteri kipi.
4. Testler: ALT-ANLATICI (kayıtlı üç akışın elle yazılmış beklenen anlatımı), Playwright ile U2U, axe ile ERS, GUV-XSS, PRF-ARAYUZ; `pnpm test:e2e` kapıya bağlanır.
5. Riskler: Playwright tarayıcısı (sistemdeki Chrome kullanılırsa indirme yok); TypeScript 7 ile JSX; başsız Chrome'da çizim hızı; arayüz metinlerinin iki dilde taşmaması.

### İşler

| İş | Durum | Commit | Not |
| --- | --- | --- | --- |
| A3.1 Komut sınıflandırıcı | Bitti | `28c2b78` | BRM-KOMUT; proje görevlerine bakma, konu çıkarma, PowerShell; karar 0014 |
| A3.2 Anlatıcı | Bitti | `28c2b78` | BRM-ANLATICI; dosya rolleri, iki dilde katalog, gruplama, şu an kartı; `tool.started` kabuk işareti (karar 0014) |
| A3.3 Oturum özeti | Bitti | `28c2b78` | BRM-ANLATICI; sayılardan ve dosya rollerinden şablon cümleler |
| A3.4 Arayüz kabuğu | Bitti | `571c1ce` | Yönlendirme, üst çubuk, kip ve dil, bağlantı durumu, tema; giriş kodu durumda tutulur; sayfa `unsafe-eval` olmadan çalışır (`no-eval`, karar 0016) |
| A3.5 Atölye | Bitti | `af3ca68`, `571c1ce`, `6fb4a83` | Şu an kartı, akış (20 turluk sayfalar), yakıtın ölçülen kısmı ve tablo tarihi, dikkat şeridi, oturum sekmeleri, en çok üç düzeylik alt ajan ağacı (karar 0016, 0017) |
| A3.6 Projeler, Geçmiş, Bağlantı | Bitti | `571c1ce`, `6fb4a83` | Geçmişte başlık kolonu; proje ayrıntısında `connection`; sihirbazın "Sına" adımı; `doctor --rebuild` (karar 0016, 0017) |
| A3.7 Uyarılar | Bitti | `af3ca68`, `571c1ce` | U-01, U-02, U-03, U-08…U-11; bellekte; tarayıcı bildirimi `notify` alanıyla; rahatsız etme saatleri A4.6'ya (karar 0016); durum tablosu testi 7 durum × 17 olay |
| A3.8 İlk açılış ve gösteri | Bitti | `af3ca68`, `571c1ce` | Gösteri, kayıtlı akışı motorun kendi alım yolundan yeni oturum kimliğiyle oynatır (karar 0016) |
| A3.9 Uçtan uca testler, erişilebilirlik, performans | Bitti | `bd9b17b`, `6fb4a83` | Playwright ve sistemdeki Chrome (başsız), axe; U2U-IZLE, U2U-KURULUM, U2U-DIL, ERS-ARAYUZ, GUV-XSS, PRF-ARAYUZ; canlı patlama; PRF-ARAYUZ'un harita yarısı A6'ya (karar 0016) |

A2 işleri (`fc14a99` … `04254e4`) ve kapı sonucu: [kapi-A2](raporlar/kapi-A2.md). A1: [kapi-A1](raporlar/kapi-A1.md).

## 3. Açık sorular

Ajanın karar veremediği ya da varsayılanla ilerlediği konular. Cevaplanan soru silinmez; "Karar" kolonu doldurulur.

| No | Soru | Bu arada uygulanan varsayılan | Kimde | Karar |
| --- | --- | --- | --- | --- |
| 1 | Ürün adı Seyir kalsın mı; npm adı ayrılsın mı | `seyir`; ad yalnız `brand.ts` içinde; npm adı ayrılmadı. Enes'in cevabı beklenmeden bu varsayılanla ilerleniyor (karar 0003) | Enes, A0 başında | |
| 2 | Lisans ve depo düzeni | Apache-2.0, tek depo, ücretli özellik yok | Enes, A13'ten önce | |
| 3 | İlk hedef kitle: kod bilmeyen mi, geliştirici mi | İkisi de; varsayılan kip Sade | Enes, DK1 sonucuna göre | |
| 4 | Varsayılan arayüz dili | İşletim sistemi dili | Enes | |
| 5 | Claude Code eklenti dizinine başvuru | A9 sonunda hazırlanır; başvurulmaz | Enes, A9 sonrası | |
| 6 | Ham kayda (`fixtures/private/`) Bash ile okuma da ret kuralıyla kapatılsın mı (A1 güvenlik denetimi G9) | Ret kuralı yalnız Read aracını kapatıyor; ajan kuralı ham kaydı yalnız `tools/record.ts` ile okutur. İzin ayarını ajan değiştirmez | Enes | |

## 4. Kararlar ve sapmalar

Plandan ya da dokümanlardan her sapma. Ayrıntısı `docs/kararlar/` altındaki kayıttadır.

| Tarih | Aşama | Karar | Kayıt |
| --- | --- | --- | --- |
| 2026-11-20 | A0.2 | pnpm 12.21.0 yerine kurulu 10.5.0 sabitlendi | 0001 |
| 2026-11-20 | A0.3 | dependency-cruiser TypeScript 7.0'ı ayrıştıramıyor; `@swc/core` ayrıştırıcı eklendi | 0002 |
| 2026-11-20 | Tümü | Plan kapılarda onay beklemeden yürütülür; DK ve canlı testler Enes'te kalır | 0003 |
| 2026-11-20 | A1.9 | Kayıt dosyasından `cwd` okunur; içe aktarma bayt konumuyla kaldığı yerden sürer; A1'de CLI veritabanını kendisi açar (A2.8'de motora devredilir) | 0004 |
| 2026-11-20 | A2.1, A2.2 | Fiyat tablosu bağdaştırıcıda, genel hesap çekirdekte; bilinmeyen maliyet sıfır değil boş (`cost_usd` boş kalabilir) | 0005 |
| 2026-11-20 | A1 kapısı | Kayıt bağlantısı kullanıcı ayarı yerine deneme klasörüne kurulur (PLAN A1.10'dan sapma); sır süzgeci ve sınıflandırıcı doğrusal, uzun metin süzülmeden önce kesilir | 0006 |
| 2026-11-20 | A2.4 | Okuma uçlarından verisi olanlar açıldı; anlatım, özet metni, plan ve uyarı uçları verisini üreten işle (A3.2, A3.3, A3.7, A4) gelir; `limit_sample` tablosuna ölçen kanal eklendi (göç 2) | 0007 |
| 2026-11-20 | A2.7 | Ürün belirteci çakışma sayılmaz, yenilenir; ajan sürümü komut çalıştırılarak alınmaz; durum satırı POSIX tek tırnakla sarmalanır; eklenen env adları depoda tutulur; yönetimli ayar yalnız dosyadan okunur; farktaki sırlar gizlenir | 0008 |
| 2026-11-20 | A2.8 | Denetim uçları `engine/stop` ve `import` eklendi; `stop` pid öldürmez; kurulum motor kapalıyken de çalışır; `statusline` A2.8'de, `replay` A2.9'da; `SEYIR_PORT=0` boş port; olay başına günlük satırı yalnız `debug` | 0009 |
| 2026-11-20 | A2.9 | Oynatma yalnız alım yollarına gönderir; kayıttaki zamanlar hızla ölçeklenerek "şimdi"ye taşınır, sıfırlanma anları yalnız kaydırılır; `--print-feed` anlatıcıyla A3.2'de; gösteri kipi her oynatmaya yeni oturum kimliği verecek (A3) | 0010 |
| 2026-11-20 | A2.10 | Tanınma = ad bilinir, zorunlu alanlar var, gövde okunur (eşleyiciden ayrı denetim); düşük oran için en az 20 kayıt; kayıt dosyası kanalı içe aktarma başına; sürüm durum satırı ve OTLP `service.version`dan, depoda saklanır | 0011 |
| 2026-11-20 | A2.11 | PRF-ALIM'da "ekrandaki cümle" yerine canlı akış iletisi ölçülür (ekran A3); süre `PRF_ALIM_SECONDS` ile kısaltılabilir, kapı tam dakikayı koşar; ölçüm testleri ayrı vitest projesinde en sonda tek başına koşar (paralelde p95 57 ms çıkıyordu) | 0012 |
| 2026-11-20 | A2 kapısı | CNL-CC canlı testi hiçbir şey yazmaz ve oturum başlatmaz; kurulumu ve geri almayı Enes yapar. Kanca yükleri kaydedilmez; docs/06 §2.3 karşılaştırması biçim bekçisinin ad düzeyindeki sayımıyla yapılır. Geri alma, ayar dosyasının sıralı JSON özetiyle karşılaştırılır | 0013 |
| 2026-11-20 | A3.1–A3.3 | `tool.started` olayına isteğe bağlı kabuk işareti; istem dosyası rolü belge rolünden önce; proje görevine bakılmayan betik adları listesi; veritabanı silme arama araçlarını kapsamaz; kurulum konusu ve paket adları; cevapsız hata kuralı | 0014 |
| 2026-11-20 | A2 kapısı | Denetim düzeltmeleri: mutlak program yolları, ağ yolu yoklanmaz, başka OTLP hedefi çakışma, farkta değer gizleme, bağlı dosyaya yazmama, yedek budama, kurulum günlüğü, OTLP servis süzgeci, oynatmada sürüm atma, A13'e dek mutlak durum satırı komutu, maliyet kaynağı (depo v3), bekçinin zorunlu alanları, kapının tam ölçümü | 0015 |
| 2026-11-20 | A3.4–A3.9 | Akış 20 turluk sayfalarla, eskiden yeniye; `feed.appended` bütün turu taşır, abonelik dil ve ses alır; "Oturumun başı" turu; eski `Task` aracı iş verme sayılır; test sayıları yalnız test komutlarından; tekil biçimler; uyarılar bellekte, kimlik `<oturum>:<kural>:<sıra>`, `notify`; U-11 yalnız kanca; rahatsız etme saatleri A4.6'ya; geçmişte başlık kolonu; gösteri motorun alım yolundan; `no-eval`; giriş kodu durumda; `{app}`; oynatmada 16 ms alt sınırı; uçtan uca motor port 0; PRF-ARAYUZ'un harita yarısı A6'ya | 0016 |
| 2026-11-20 | A3 kapısı | A2'den ertelenenler: `parentAgentId` ve alt ajan ağacı, fiyat tablosunun tarihi (`pricesAsOf`), sihirbazın "Sına" adımı, proje ayrıntısında `connection`, `doctor --rebuild`, GUV-SIR arayüz testi, canlı patlama, 409 testleri | 0017 |

## 5. Doğrulananlar

Bu paket yazılırken Claude Code çalıştırılamadı; aşağıdakiler belgeden okundu ve canlı görülmedi. Her satır ilgili işe başlamadan kapatılır. Sonuç "belgeyle aynı" ya da fark ve karar kaydı olur.

| No | Ne doğrulanacak | Nerede yazıyor | Ne zaman | Sonuç | Tarih |
| --- | --- | --- | --- | --- | --- |
| 1 | Paket sürümleri (npm) | docs/kaynak/kaynaklar.md §4 | A0.2 | Belgeyle aynı; yalnız `@tanstack/react-query` 5.108.2 (belgede 5.108.1). pnpm farkı: karar 0001 | 2026-11-20 |
| 2 | Node 24'te `node:sqlite` uyarısız açılıyor ve `.ts` doğrudan koşuyor | docs/kaynak/kaynaklar.md §4 | A0.6 | Belgeyle aynı: Node 24.22.3 ve 26.13.0, Windows | 2026-11-20 |
| 3 | `reference/` testleri Windows'ta geçiyor | reference/README.md | A0.6 | Belgeyle aynı: 7 dosya, 103 test, `tsc --noEmit` temiz (Node 26.13.0) | 2026-11-20 |
| 4 | Dinlenen her kanca olayının gerçek yükü ve alan adları | docs/06 §2 | A1.10 | Bekliyor | |
| 5 | Gerçek bir OTLP dışa aktarımının öznitelik adları ve kodlaması | docs/06 §3 | A1.10 | Bekliyor | |
| 6 | Kullanıcı ayar dosyasındaki `env` değişkenleri terminalde ve VS Code panelinde etkili | docs/06 §3 | A1.10 | Bekliyor | |
| 7 | Kayıt dosyası içe aktarımının toplamı `/usage` ile aynı büyüklükte | docs/06 §5 | A1 kapısı | Bekliyor | |
| 8 | Model fiyat tablosu | docs/07 §5 | A2.2 | Belgeyle aynı: resmî sayfa yeniden okundu (karar 0005) | 2026-11-20 |
| 9 | Masaüstü uygulamasında kullanıcı düzeyindeki kancalar ve `env` | docs/06 §9 | A2 ve A9 | Bekliyor | |
| 10 | MCP kitaplığının çok turlu istek arayüzü ve Claude Code'un bunu gösterimi | docs/12 §3 | A8.5 | Bekliyor | |
| 11 | Modların Enes'in sürümünde çalıştığı; mod belgelerinin güncel hali | docs/13 §9 | A9.1 | Bekliyor | |
| 12 | `${user_config.*}` yer tutucusunun HTTP kanca ve `.mcp.json` içinde açılması; aynı kancanın iki kez çalışmaması | docs/13 §1 | A9.2 | Bekliyor | |
| 13 | `rateLimits[].kind` değerleri; `$.session.id()` ve `$.session.cwd()`; `session.measure` alanları | docs/13 §4 | A9.5 | Bekliyor | |
| 14 | `$.process.spawn` ile başlatılan sürecin oturumdan sonra yaşaması | docs/13 §6 | A9.8 | Bekliyor | |
| 15 | Eklentiyi kaldırma yolu ve komut adı | docs/06 §7 | A9.10 | Bekliyor | |
| 16 | Codex CLI ve Gemini CLI: kancalar, oturum dosyaları, telemetri | docs/16 §3–4 | A12.1 | Bekliyor | |
| 17 | Kurulumun yazdığı mutlak yollu durum satırı komutu Claude Code'da çalışıyor (Windows, Git Bash) | karar 0015 madde 9 | A2 canlı testi | Bekliyor | |

Ajan yeni bir "Doğrula" gereği görürse buraya satır ekler.

## 6. Enes'ten beklenenler

| Ne | Ne zaman | Durum |
| --- | --- | --- |
| Ad kararı; isterse npm adının ayrılması | A0 başında | Bekliyor |
| Her kapıda raporu okuyup denemeyi yapmak ve "devam" demek | Her kapıda | |
| Kendi geçmiş oturumlarını içe aktarıp toplamı `/usage` ile karşılaştırmak | A1 kapısı | Bekliyor ([kapi-A1](raporlar/kapi-A1.md) §9) |
| Deneme klasöründe kayıt oturumu ([tools/record.md](tools/record.md)) | A1 kapısı | Bekliyor |
| Canlı testler için bir Claude Code oturumu açmak (yaklaşık 10 dakika) | A1, A2, A4, A8, A9, A11 kapıları; A12'de Codex ya da Gemini CLI | |
| DK1: 5 kişiyle ilk kullanım denemesi | A4 kapısından sonra | |
| DK2: 10 kişiyle harita ve karne görüşmesi | A7 kapısından sonra | |
| DK3: kapalı deneme ve yayın kararı | A11 kapısından sonra | |
| Lisans ve iş modeli kararı | A13'ten önce | |

## 7. Ertelenen denetçi bulguları

Kapıda düzeltilmeyip sonraya bırakılan bulgular. Güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyen bulgu buraya yazılamaz; o kapıda düzeltilir.

| Aşama | Denetçi | Bulgu | Neden ertelendi | Ne zaman ele alınacak |
| --- | --- | --- | --- | --- |
| A1 | test | T17: kapsama ölçülmüyor; çekirdek yalnız kendi testleriyle %94,9 (hedef %95) | Kapsama hedefleri son kapının ölçütü (PLAN A13, docs/19 §10) | A13 kapısı; ara ölçüm A4 kapısında |
| A1 | test | T18: 90 günlük saklama süresi yok | Motor süpürmesi A2.3'ün işi | A2.3, `98afa43` ile kapandı |
| A2 | güvenlik | G5: eski kilit dosyası, kilit sahibinin doğrulanması, "zaten çalışıyor" çıkış kodu | Aynı kullanıcı adına çalışan yazılım kapsam dışı (docs/20 §2); sağlamlık işi | A13 (paketleme ve süreç denetimi) |
| A2 | plan | P4: alt ajanın üst ajan kimliği (`parent_agent_id`) | Alt ajan ağacı A3.5'in işi | A3.5, `6fb4a83` ile kapandı |
| A2 | plan | P6: fiyat tablosunun tarihi arayüzde; `config.json` ile fiyat geçersiz kılma | Gösterim A3.5'te; ayar dosyası A4'te | Tarih gösterimi `6fb4a83` ile kapandı; `config.json` A4 |
| A2 | plan | P7: kurulumun 6. adımı "Sına" | Sihirbaz arayüzü A3.6'nın işi | A3.6, `6fb4a83` ile kapandı |
| A2 | plan | P8: proje ayrıntısında bağlantı seviyesi | Seviye ajan başına; ilk açılış akışıyla gelir (karar 0007 eki) | A3.6, `6fb4a83` ile kapandı |
| A2 | plan | P9: `doctor --rebuild` ve kanal başına son olay zamanı | Bağlantı sayfasıyla birlikte | A3.6, `6fb4a83` ile kapandı |
| A2 | plan | P10: portu tutan sürecin kimliği | İleti düzeltildi; süreç bulma platforma özgü | A13 |
| A2 | plan | P11: dış ağ isteği olmadığını sınayan sahte ağ testi | Dış istek ilk kez A4'te (fiyat güncelleme) gelir | A4 |
| A2 | plan | P12: GUV-SIR kapsamı | Kurulum farkı ve günlük testleri eklendi; arayüz metinleri A3'te | A3 kapısı, `6fb4a83` ile kapandı |
| A2 | plan | P14: fiyat sayfasının adresi ve okunma tarihi tabloda yok | Fiyat tarihi gösterimiyle birlikte | A3.5, `6fb4a83` ile kapandı |
| A2 | test | T3: POSIX izin denetimleri hiç koşmadı | Makine Windows; uzak depo ve CI yok | İlk CI koşusunda |
| A2 | test | T5: durum makinesinin tablo testi | Uyarılar (U-01) durum makinesine dayanır | A3.7, `af3ca68` ile kapandı |
| A2 | test | T8: yavaş istemci eşiği testi | Arayüz performansıyla ölçülür | A3.9, `6fb4a83` ile kapandı |
| A2 | test | T10: 409 ve sınır ucu testleri | Uçlar A3.4'te genişliyor | A3.4, `6fb4a83` ile kapandı |
| A2 | test | T13: 1 saatlik önbellek yazma fiyatı | Tahmin ve fiyat ayarıyla birlikte | A4 |
| A2 | test | T14: kapsama ölçümü | Kapsama hedefleri son kapının ölçütü; ara ölçüm | A4 kapısı |
| A2 | test | T15: elle kurulmuş akışlardaki maliyetler ve 2.1.329 klasöründeki 2.1.90 sürümlü durum satırı | Akışlar gerçek kayıtla yenilenecek (A2 canlı testinden sonra) | Gerçek kayıt gelince (A1.10 kaydı Enes'te); A3.9'da kayıt yoktu |

## 8. Oturum günlüğü

Her çalışma oturumunun sonunda bir satır: tarih, aşama, yapılan, kalan.

| Tarih | Aşama | Yapılan | Kalan |
| --- | --- | --- | --- |
| 2026-11-20 | — | Plan paketi hazırlandı; kod yok | A0 |
| 2026-11-20 | A0–A2 | A0 geçti; A1 koşullu geçti (iki denetçi, 27 bulgu, 25'i düzeltildi); A2.1 ve A2.2 bitti. Enes'in istediği gibi onay beklenmeden ilerleniyor; Enes'e kalan adımlar "Bekliyor" | A2.3–A2.11, A2 kapısı |
| 2026-11-20 | A2–A3 | A2.3–A2.11 bitti; A2 koşullu geçti (üç denetçi; düzeltmeler `3b086bb`, `04254e4`; kalanlar §7); A3.1–A3.3 bitti (`28c2b78`) | A3.4–A3.9, A3 kapısı |
