# 0017 · A2 bulgularının A3'te kapanışı

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A3 kapısı (A3.4–A3.9)
- **Durum:** kabul edildi
- **Tür:** denetim bulgusu · doküman boşluğunu doldurma

## Bağlam

A2 kapısında bazı bulgular A3 işlerine ertelendi (ILERLEME §7): P4, P6, P7, P8, P9, P12, P14, T8 ve T10. Bunlar plandaki işlere dokunuyor (alt ajan ağacı, fiyat tarihi, sihirbazın "Sına" adımı, `doctor --rebuild`). Bu yüzden A3 kapısında kapatıldılar. Aşağıda, belgelerin açık bıraktığı noktalarda verilen kararlar var.

## Kararlar

1. **İç içe alt ajanın üstü telemetriden gelir (P4).**
   - Olay zarfına isteğe bağlı `parentAgentId` alanı eklendi.
   - Bağdaştırıcı, OTLP kaydındaki `parent_agent_id` değerini taşır; bunu yalnız kayıtta `agent_id` de varsa yapar.
   - Kancalar üst kimliği vermez: `SubagentStart` yalnız yeni alt ajanın kimliğini taşır.
   - Oturum özeti, bir düğümün üstünü gelen ilk değerle bir kez kurar. Sonradan gelen farklı bir değer ve düğümün kendisini gösteren değer yok sayılır. Hiç başlamamış bir alt ajan için gelen değer düğüm açmaz.
2. **"Şu an" kartında alt ajan ağacı (docs/07 §3).**
   - Kart, çalışan alt ajanları ağaç sırasıyla verir: önce üst, sonra onun çocukları. Her birinin `depth` değeri 0, 1 ya da 2'dir.
   - Üstü işini bitirmiş bir alt ajan, hâlâ çalışan en yakın atasının altına geçer.
   - Üç düzeyden derindekiler çizilmez; sayıları `moreSubagents` alanında gelir ve kartta "ve N yardımcı ajan daha" yazar.
   - Birbirini üst gösteren kayıtlar köke varmaz. Bunlarda önce başlayan, kendi ağacının kökü olur.
3. **Fiyat tablosunun tarihi (P6, P14).**
   - `ModelPrice` artık tablonun okunduğu günü (`asOf`) taşır.
   - Maliyet tablodan hesaplandıysa kullanım toplamı `pricesAsOf` alanını taşır. Birden çok tablo tarihi varsa en eskisi yazılır.
   - Yakıt kartı bu durumda "liste fiyatı, 20 Kasım 2026 tarihli tablo" der. Maliyet telemetriden geldiyse tarih yazmaz.
   - Fiyat sayfasının adresi `CLAUDE_PRICES_SOURCE` sabitinde durur. Hiçbir kod bu adrese istek atmaz; fiyatlar elle denetlenir.
   - Tablonun `config.json` ile ezilmesi A4'te gelir.
4. **Sihirbazın "Sına" adımı (P7, docs/06 §7.1 adım 6).**
   - Yazmadan hemen önce, sağlık ucundan kanca kanalının son olay zamanı okunur. Ondan daha yeni bir kanca olayı gelince sihirbaz "Bağlandı" der.
   - Bu sırada 2 saniyede bir sorar; olay gelince sormayı bırakır.
   - 60 saniyede olay gelmezse dört neden sıralanır: oturum yazmadan önce açılmıştı, klasöre güven onayı verilmedi, `disableAllHooks` açık, kurum politikası.
   - "Ayarlar yazıldı" ile "Bağlandı" artık ayrı iletilerdir: yazmak, bağlanmak demek değildir.
   - Bağlantı sayfasında sihirbaz, yazmadan sonra yerini "bağlı" kartına bırakır. Sınama o kartta sürer.
5. **Proje ayrıntısında bağlantı seviyesi (P8).** `GET /api/v1/projects/:id` cevabına `connection` eklendi: projede görülen her ajanın seviyesi. Seviye ajanın ayar dosyasından okunur; projeye ait değildir. Bu yüzden aynı ajanın bütün projeleri aynı seviyeyi gösterir.
6. **`doctor --rebuild` (P9, docs/05 §5).**
   - Motor dururken depodaki olaylardan oturum özetlerini ve kullanım toplamlarını yeniden yazar.
   - Satırlar önce silinmez, üzerine yazılır. Böylece saklama süresinin olaylarını sildiği günlerin toplamları kaybolmaz.
   - Motor çalışıyorsa komut yazmaz ve 1 ile çıkar; depo yoksa "yeniden yazılacak bir şey yok" der.
   - `doctor` ayrıca her kanal için son olayın ne kadar önce geldiğini yazar.
7. **GUV-SIR arayüz kapsamı (P12).**
   - Yeni test: sır taşıyan kancalar HTTP üzerinden çalışan bir motora gönderilir.
   - Sonra şunlar okunur: akış (iki ses, iki dil), oturum özeti, uyarılar, ham olaylar, oturum, projenin oturum listesi ve canlı akış. Hiçbirinde sır yoktur.
   - Testteki sırlar süzgecin tanıyabileceği biçimdedir: komut bayrağı, bağlantı adresi, `AD=değer`, bilinen anahtar öneki. Bağlamsız tek bir sözcük hiçbir süzgeçle tanınamaz (docs/05 §3).
8. **Yavaş istemci eşiği gerçek tarayıcıyla sınandı (T8).**
   - PRF-ARAYUZ, 5051 satırdan sonra, sayfa açıkken 100 çağrılık bir turu canlı akıştan gönderir. Bu, 202 kanca çağrısıdır: her çağrı başlar ve biter, sonra tur biter.
   - Motor bir oturumun değişikliklerini 100 ms boyunca toplayıp tek iletiyle gönderir. Bu yüzden 202'den çok daha az ileti gelir. İleti sayısı, toplam boyut ve en büyük ileti ölçülür ve kapı raporunun §5'ine yazılır (karar 0018).
   - Her satır görünür. Sayfanın açtığı tek bağlantı kapanmaz.
   - *Düzeltme (2026-11-21, karar 0018):* bu maddenin ilk hâli "200 ileti gelir" diyordu. Bu yanlıştı: ileti sayısı ölçülmemişti.
   - Böylece varsayılan 4 MiB eşiği, işini yetiştiren bir tarayıcıyı kapatmıyor. Eşiği aşan istemcinin kapandığını ENT-AKIS zaten sınıyor.
9. **409 ve sınır ucu testleri (T10).**
   - Şu durumların her biri HTTP üzerinden 409 alır: kullanılmış plan, süresi geçmiş plan (`plan`), arada değişen dosya (`changed`), aynı anda ikinci içe aktarma (`import`).
   - Henüz ölçüm yokken sınır ucu boş liste döner; sıfır uydurmaz.

## Seçilmeyen seçenekler

- **Alt ajan ağacını kancalardan çıkarmak:** kanca yükü üst kimliği taşımıyor. Araç çağrısının sırası tahmin olurdu.
- **"Sına" adımında motora özel bir bekleme ucu açmak:** sağlık ucu, kanal başına son olay zamanını zaten veriyor. Yeni bir uç, yeni bir saldırı yüzeyi demek.
- **`--rebuild` sırasında türetilmiş tabloları silmek:** saklama süresi dolmuş günlerin kullanım toplamları geri gelmezdi.
- **Serbest metinde `ad:parola` biçimini gizlemek:** `dosya.ts:42`, `localhost:8080` ve saat gibi sayısız zararsız dizgiyi bozardı. Parola bir adresin içindeyse zaten gizleniyor.

## Etkisi

- Değişen belgeler: docs/04 §5 (`doctor --rebuild`), docs/05 §1 (`parentAgentId`), docs/07 §5 (fiyat tarihi), docs/18 §3 (proje ayrıntısı).
- Testler:
  - BRM-OTEL: `parent_agent_id` eşlemesi.
  - BRM-OTURUM: iç içe alt ajanın üstü.
  - BRM-ANLATICI: şu an kartındaki ağaç.
  - BRM-KULLANIM: fiyat tarihi.
  - U2U-KURULUM: iki yeni test, "Sına" adımı için.
  - ENT-API: proje ayrıntısı, içe aktarma 409'u, boş sınır listesi.
  - ENT-KURULUM ve GUV-YEREL: planın ömrü.
  - TKR-OYNAT: `doctor --rebuild`.
  - GUV-SIR: yeni dosya `secrets-ui.test.ts`.
  - PRF-ARAYUZ: canlı patlama.
- Değişmez ilkelere dokunmuyor.

## Enes'in onayı

Gerekmiyor.
