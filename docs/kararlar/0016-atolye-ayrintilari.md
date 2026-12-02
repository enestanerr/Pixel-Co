# 0016 · Atölye ayrıntıları

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A3.4–A3.9
- **Durum:** kabul edildi
- **Tür:** doküman boşluğunu doldurma · belgeden farklı davranış

## Bağlam

docs/08, docs/09 §8, docs/17 ve docs/18 Atölye'yi, uyarıları ve canlı akışı tanımlıyor. Kodu ve uçtan uca testleri yazarken belgelerin açık bıraktığı ya da tutmayan noktalar çıktı. Aşağıdakiler bu aşamada verilen kararlardır.

## Kararlar

### Akış ve anlatım

1. **Akış sayfası turlardan oluşur.** `GET /api/v1/sessions/:id/feed` sayfa başına 20 tur verir (`?limit=` 1–200). Turlar eskiden yeniye sıralanır. "Şu an" kartı (`now`) yalnız en yeni sayfayla gelir. Motor anlatımı oturumun olayları değişene dek önbellekte tutar.
2. **Canlı akış turu bütün olarak taşır.** `feed.appended` iletisi değişen turların tamamını ve "şu an" kartını taşır. Tek satır göndermek, birleştirilen satırların ("Kodu okuyor (12 dosya)") istemcide yeniden kurulmasını gerektirirdi. İstemci, aldığı satırların dilini ve sesini `subscribe` iletisinin `lang` ve `voice` alanlarıyla seçer. Verilmezse motorun varsayılanı geçer.
3. **Tur başlığı ve oturum satırları.** İlk istemden önceki olaylar ayrı bir turdur; başlığı "Oturumun başı" olur. `session.started` ve `session.ended` olayları "Oturum başladı" ve "Oturum kapandı" satırlarını üretir (`info`). docs/08 §4 tablosuna eklendi.
4. **Eski adıyla yardımcı ajan aracı.** Claude Code'un eski sürümlerindeki `Task` aracı da `delegate` sınıfına düşer ve "Yardımcı ajana iş veriyor" olarak anlatılır.
5. **Test sayıları dar tutulur.** Bağdaştırıcı, test sayısını yalnız kabuk komutunun sınıfı `cmd.test`, `cmd.run-script` ya da `cmd.run-task` ise okur. Çıktının yalnız son 64 KB'ına bakılır. Saklanan şey üç sayıdır (geçen, kalan, toplam); çıktının kendisi saklanmaz.
6. **Tekil biçimler.** Sayı 1 olduğunda katalogdaki `.one` anahtarı kullanılır: "1 tur", "1 dosya değişti", "Bir kez iznin beklendi".

### Uyarılar (docs/09 §8)

7. **Uyarılar bellekte tutulur.** Her açık oturum için bir kural defteri çekirdekte durur. Motor yeniden başladığında, koşulu süren uyarılar açık oturumlardan yeniden türetilir. Riskli komut (U-08) ve hassas dosya (U-09) gibi olay uyarıları yeniden başlatmadan sonra geri gelmez.
8. **Kimlik ve bildirim.** Uyarı kimliği `<oturum>:<kural>:<sıra>` biçimindedir. `alert.raised` iletisi bir `notify` alanı taşır:
   - `loud`: ilk açılış ya da yeni bir riskli komut;
   - `silent`: U-01'in 5 dakikalık yinelemesi;
   - `none`: yalnız sayaç güncellemesi.
   Tarayıcı bildirimi yalnız izin verilmişse ve kullanıcı o düzey için açtıysa çıkar.
9. **Kapatma.** Koşul uyarısı (U-01, U-02, U-03, U-10, U-11) kapatılınca koşulu bitene dek yeniden açılmaz. Riskli komut uyarısı, yeni bir riskli komutla yeniden açılır. Hassas dosya uyarısı oturum başına bir kez çıkar.
10. **U-11 bu aşamada yalnız kanca kanalı içindir.** Uyarı şu üç durum birlikte olunca açılır:
    - oturumda daha önce olay getiren kanca kanalı artık kopuk görünüyor;
    - ajan çalışıyor;
    - başka bir kanal hâlâ olay getiriyor.
    Öbür kanallar kendi aşamalarında eklenir.
11. **"Rahatsız etme" saatleri A4.6'ya kaldı.** A3'te bildirim düzey başına açılıp kapanır. Saat aralığı, kalan uyarılarla birlikte A4.6'da gelir.

### Arayüz

12. **Geçmiş tablosunda başlık sütunu var.** docs/17 §5 tabloda "özetin ilk satırı"nı istiyor. Özet, oturum seçilince yan kartta bütünüyle görünür. Tabloda ise oturumun başlığı durur. Liste başına bir özet hesaplamak, 50 oturumluk bir sayfada 50 anlatım demektir.
13. **Gösteri kipi motorun kendi yolundan geçer.** `POST /api/v1/demo` kayıtlı akışı yeni bir oturum kimliğiyle motorun alım yolundan oynatır. Gösteri projesi, kayıttaki klasörün adıyla "shop" olarak görünür. Uç da belirteç ister.
14. **Sayfa `unsafe-eval` olmadan çalışır.** İçerik güvenlik politikası `unsafe-eval` içermez (docs/18 §7). zod, nesne ayrıştırıcılarını `new Function` ile derler. Politikaya takılan şey yalnız bu derleme değil, zod'un "derleyebilir miyim" yoklaması da konsola ihlal olarak düşüyor. Bu yüzden Atölye, ilk iş olarak `@seyir/core/no-eval` girişini yükler. Bu giriş zod'u derlemeden ayrıştırmaya alır. Sonuç aynıdır, ayrıştırma biraz yavaşlar. Motor bu girişi yüklemez.
15. **Giriş kodu durumda tutulur.** Bağlantıdaki tek kullanımlık kod, giriş bitene dek uygulamanın durumunda saklanır. Canlı akış ancak giriş bitince açılır. Kod adres çubuğundan silinse de giriş yarıda kalmaz.
16. **Ürün adı yer tutucuyla gelir.** Katalogdaki `{app}` yer tutucusunu arayüz her metinde marka adıyla doldurur. Ürün adı yalnız `brand.ts` içinde yazar.
17. **Kaydırılan bölgeler klavyeyle odaklanır.** Akış, olaylar, sihirbazın farkı ve geçmiş tablosu `ScrollBox` içindedir. Bu kutu, adı olan ve sekmeyle odaklanan bir bölgedir; klavye kullanıcısı içeriği kaydırabilir (axe `scrollable-region-focusable`).

### Testler

18. **Tekrar oynatma kısa aralıkları toplar.** Windows'ta saatin bir adımı yaklaşık 16 ms. Satır başına ayrı bekleme, hızlı oynatmayı satır başına 16 ms'ye yavaşlatıyordu (5000 satırlık akış 2,9 dakika sürdü). Oynatıcı 16 ms'den kısa aralıkları toplar ve toplam bu süreyi geçince bekler. Kayıtlı sıra ve zaman damgaları değişmez.
19. **Uçtan uca testlerin motoru.** Her test, motoru gerçek komut satırından, ön planda başlatır. Ev, ajan ve kullanıcı klasörleri geçicidir; gerçek `~/.claude` ve `~/.seyir` okunmaz. Port 0 verilir: boş portu sistem seçer, test portu giriş bağlantısından okur. Böylece test kodu soket açmaz ve "ağ yalnız motorda" kuralı `apps/web/e2e` için de geçerli kalır. Tarayıcı, sistemdeki Chrome'dur; başsız koşar.
20. **PRF-ARAYUZ'un harita yarısı A6'ya kaldı.** Harita A5–A6'da gelir. Bu kapıda yalnız akış ölçüldü: 5051 satır, ilk çizim, kaydırma p95 ve en uzun kare.

## Seçilmeyen seçenekler

- **Canlı akışta satır satır göndermek:** birleştirme kuralları iki yerde yazılmış olurdu.
- **Uyarıları depoya yazmak:** koşul uyarıları zaten olaylardan türetilebiliyor. Kapatma kaydını kalıcı tutmak, A4'teki uyarı ayarlarıyla birlikte ele alınacak.
- **CSP'ye `unsafe-eval` eklemek:** saldırı yüzeyini büyütür. Derlenmeyen ayrıştırıcı yeterince hızlı (PRF-ARAYUZ: ilk çizim 287 ms).
- **Test için boş portu önceden bulmak:** soket açmak gerekir. Ayrıca bulunan port, motor başlayana dek başkası tarafından alınabilir.

## Etkisi

- docs/08 §4 ve §5, docs/18 §3, §5 ve §7, docs/19 §2 bu karara atıfla güncellendi.
- Testler: U2U-IZLE, U2U-KURULUM, U2U-DIL, ERS-ARAYUZ, GUV-XSS, PRF-ARAYUZ (yeni); ENT-AKIS'e uyarı defteri tablosu; TKR-OYNAT'a kısa aralık testi.
- Değişmez ilkelere dokunmuyor.

## Enes'in onayı

Gerekmiyor.
