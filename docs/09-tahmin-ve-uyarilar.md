# 09 · Tahmin ve uyarılar

"Ne kadar kaldı", "kaç belirteç yer", "sınır ne zaman dolar" sorularının cevabı. Ürünün en çok güven isteyen parçasıdır: yanlış ama kendinden emin bir sayı, sayı vermemekten kötüdür (İ-05). Hesaplar saf işlevlerdir; çalışan çekirdek `packages/core/src/forecast/` altında, beklenen değerleri elle hesaplanmış testleriyle birlikte durur.

## 1. Gösterim kuralları

1. Her tahmin üç şey taşır: orta değer, aralık, dayanak ("son 45 dakikadaki 9 ölçüme göre").
2. Veri yetmiyorsa sayı yoktur; neden ve ne yapılacağı vardır.

| `reason` | Arayüzde |
| --- | --- |
| `no-data` | Henüz ölçüm yok |
| `too-few-samples` | Tahmin için biraz daha çalışması gerekiyor |
| `not-rising` | Şu an kullanım artmıyor |
| `no-plan` | Plan yok. Ajandan plan çıkarmasını iste → hazır istek |
| `too-early` | En az iki adım bitince süre tahmini verebilirim |
| `already-done` | Planın bütün adımları tamamlandı |
| `untracked` | Bu planda hangi adımın bittiği görünmüyor; süre tahmini veremem (plan modu, §3.3) → planı onay kutularıyla PLAN.md'ye yazdıran hazır istek |

3. Süreler yuvarlanır: 10 dakikanın altı dakikaya, 2 saatin altı 5 dakikaya, bir günün altı çeyrek saate, üstü saate. "1 sa 53 dk" yerine "yaklaşık 1 sa 50 dk – 2 sa 40 dk". Bir gün ve üstü gün ve saatle söylenir: "3 gün 4 sa" (karar 0020).
4. Süre tahmini **etkin çalışma süresidir**; kullanıcının onay verdiği ve uzakta olduğu süre dahil değildir. Kart bunu yazar.
5. Tahmin en çok 30 saniyede bir yeniden hesaplanır ve ekrandaki değer %10'dan az değiştiyse güncellenmez; sayı titremez.

## 2. Etkin süre

`activeMs(events, idleMs = 2 dk)`: ardışık olaylar arasındaki süre toplanır; `idleMs` değerini aşan boşluk `idleMs` kadar sayılır. Böylece gece kapalı kalan oturum süreyi şişirmez.

İnce ayarlar: bir araç koşarken (başlamış, bitmemiş) geçen süre boşluk sayılmaz, tamamı sayılır; `waiting-permission` ve `waiting-user` durumlarında geçen süre hiç sayılmaz.

## 3. Plan ve ilerleme

### 3.1 Plan kaynakları

Öncelik sırasıyla; yüksek öncelikli kaynak varsa düşük olan yalnız karşılaştırma için tutulur.

| Kaynak | Nasıl | Güven |
| --- | --- | --- |
| `mcp` | Ajan `plan_report` ve `step_update` araçlarını çağırır (docs/12 §3) | En yüksek: ajanın kendi beyanı |
| `plan-file` | Depodaki plan dosyaları ayrıştırılır (§3.2) | Yüksek |
| `plan-mode` | `ExitPlanMode` aracının `plan` metni ayrıştırılır | Orta: adımlar başlangıçta bilinir, durumları bilinmez |
| `tasks` | `task.created` ve `task.completed` olayları | Orta; yeni modellerde görev araçları varsayılan olarak kapalıdır (docs/02 §3) |

### 3.2 Plan dosyası ayrıştırıcı

Aranan dosyalar (kökte ve `docs/`, `.kiro/specs/*/`, `specs/*/`, `openspec/` altında): `PLAN.md`, `ILERLEME.md`, `PROGRESS.md`, `TODO.md`, `ROADMAP.md`, `tasks.md`, `plan.md`.

Tanınan biçimler:

| Biçim | Örnek | Adım |
| --- | --- | --- |
| Onay kutusu listesi | `- [x] A1.3 Depo göçleri` · `- [ ] A1.4 …` | Her satır; girintili satırlar alt adım |
| Durum tablosu | `\| A3 Atölye \| Sürüyor \| … \|` | Her satır; durum sözcüğü eşlemeyle (aşağıda) |
| Numaralı başlık ve işler | `### A3 · Atölye` altında `- **A3.1** …` | Başlık üst adım, işler alt adım |

Durum sözcükleri (Türkçe ve İngilizce, büyük-küçük harf duyarsız): bitti/geçti/tamam/done/completed/✅ → `done`; sürüyor/devam/kapıda/in progress/doing/🚧 → `active`; başlamadı/bekliyor/todo/pending → `pending`; atlandı/skipped → `skipped`; engellendi/blocked → `blocked`. Tanınmayan sözcük `pending` sayılır ve "durumu okunamadı" notu düşülür.

Kimlik: satırda `A3.4`, `1.2`, `T-12` gibi bir önek varsa o; yoksa başlığın kararlı özeti. Ağırlık: satırda "(büyük)", "[3]", "S/M/L" gibi bir ipucu varsa ondan; yoksa 1.

İki dosya varsa (plan ve ilerleme), adımlar plandan, durumlar ilerlemeden alınır ve kimlikle eşlenir. Ayrıştırıcı dosyayı **değiştirmez**.

### 3.3 Adım başına süre ve belirteç

Bir adımın `activeMs` ve `tokens` değeri, o adım `active` iken geçen etkin süre ve harcanan belirteçtir. Adımın ne zaman `active` olduğu kaynağa göre bilinir: MCP'de `step_update` olayından; plan dosyasında dosyanın değişme anından (içerik farkı). Plan dosyası oturum başlarken, ajan bir plan dosyasını düzenleyince ve her tur bitince okunur (karar 0019). Birden çok adım aynı anda `active` ise süre ve belirteç aralarında eşit bölünür.

Onay kutusu listesinde "sürüyor" bilgisi yoktur: işaretlenen adım, planın son değiştiği andan işaretlendiği ana kadar elde sayılır (karar 0019).

Durumu izlenemeyen kaynakta (`plan-mode`) süre tahmini verilmez; yalnız adım listesi gösterilir.

### 3.4 İlerleme yüzdesi

Ağırlıkla: `(biten ağırlık + etkin adımın harcanmış payı) / toplam ağırlık`. Atlanan adımlar toplamdan düşer. Etkin adımın payı: `min(ağırlık, harcanan süre / birim ağırlık başına ortanca süre)`.

## 4. Proje tahmini

`forecastProject(steps)`:

1. Biten adımlardan birim ağırlık başına süre ve belirteç oranlarını çıkar.
2. Oranların **ortancasını** ve çeyreklerini al (ortalama değil: tek bir uzayan adım tahmini bozmasın).
3. Kalan ağırlık × oran = kalan etkin süre ve kalan belirteç; çeyrekler aralığı verir.
4. İkiden az biten adım varsa `too-early`.
5. Beşten az biten adımda güven `low`; arayüz "kaba tahmin" yazar.

Türetilenler:

- **Toplam belirteç tahmini** = şimdiye kadar harcanan + kalan (aralıkla).
- **Maliyet tahmini** = kalan belirteç × oturumun şimdiye kadarki belirteç başına ortalama maliyeti; "liste fiyatıyla" etiketiyle.
- **Bitiş anı** verilmez. Etkin süre takvim süresine çevrilemez (kullanıcı ne zaman onay verecek, bilinmez). İstenirse "hiç ara vermeden çalışırsa en erken HH:MM" denir.
- **Sınırla karşılaştırma:** kalan belirteç tahmini ile sınır tahmini (§5) birlikte okunur: "Kalan iş bu oturumun 5 saatlik penceresine sığmayabilir" (U-05).

Sınanan örnek (`packages/core/src/forecast/forecast.test.ts`): dört adım 10, 12, 14, 16 dakikada bitmiş; biri 6,5 dakikadır sürüyor; beşi bekliyor. Çeyrekler 11,5 / 13 / 14,5 dk; etkin adımın yarısı harcanmış; kalan ağırlık 5,5. Kalan süre 63,25 – 79,75 dk, orta 71,5 dk; ilerleme %45.

## 5. Sınır tahmini

Girdi: `limit_sample` tablosundaki (zaman, yüzde) ölçümleri. Kaynağı mod (`session.measure`) ya da durum satırıdır; ikisi de yoksa tahmin yoktur ve arayüz nasıl açılacağını söyler.

`forecastLimit(samples, now, resetsAt)`:

1. Yalnız son 45 dakikanın ölçümleri kullanılır; 3'ten azsa `too-few-samples`.
2. Eğim **Theil–Sen** ile bulunur (ikili eğimlerin ortancası); tek bir sıçrama eğimi bozmaz. Eğim sıfır ya da negatifse `not-rising`.
3. `%100`'e varış anı = son ölçüm + kalan yüzde / eğim. Erken ve geç sınır, ikili eğimlerin çeyreklerinden.
4. Sıfırlanma anıyla karşılaştırılır:

| Sonuç | Cümle (Sade) |
| --- | --- |
| `after-reset` | bu hızla yeter · sıfırlanmaya 1 sa 20 dk |
| `before-reset` | → bu hızla ~40 dk sonra dolar · sıfırlanmaya 1 sa 20 dk |
| `unknown-reset` | → bu hızla ~40 dk sonra dolar |

Cümle tahmin olarak işaretlenir (docs/17 §7); üzerine gelince dolma aralığı ve dayanak okunur: "dolma aralığı: 30 dk – 55 dk · son 45 dk içindeki 9 ölçüme göre". Abonelikte hız satırındaki tutar "aboneliğin dışında olsaydı saatte ~1,08 $" diye söylenir (karar 0020).

Ek kurallar:

- Pencere sıfırlanınca (yüzde düşer ya da `resetsAt` değişir) eski ölçümler tahmine girmez.
- Sınır hesaba aittir, oturuma değil: aynı anda çalışan bütün oturumların harcaması aynı yüzdeyi yükseltir. Kart bunu yazar ("bu bilgisayardaki ve başka cihazlardaki bütün kullanımın dahil").
- Haftalık pencere için bakılan süre 24 saattir ve cümle gün cinsindendir.
- API anahtarıyla çalışan kullanıcıda pencere yoktur; kart harcama hızını (dakikada belirteç, saatte dolar) gösterir.
- Seyir sınır yüzdesini **hesaplamaz**; yalnız Claude Code'un verdiğini okur. Belirteç sayısından sınır yüzdesi türetmek güvenilir değildir (sınırlar belirteç olarak yayımlanmıyor) ve yapılmaz.

## 6. Yanma hızı ve bağlam

- **Yanma hızı** (`burnRate`): son 10 dakikanın etkin dakikası başına belirteç; "toplam belirteç" tanımıyla (docs/07 §4). Kartta küçük bir çizgi grafikle.
- **Bağlam tahmini:** ana konuşmanın tur başına bağlam yüzdesi artışının ortancası (son 8 tur). "Bu gidişle yaklaşık 6 tur sonra konuşma özetlenecek." Özetleme eşiği bilinmiyorsa %90 varsayılır ve "yaklaşık" denir. `compact.finished` sonrası hesap sıfırlanır.

## 7. Takılma belirtileri

`detectStuck(recent, now)` üç işaret verir; hiçbiri hüküm değildir ve arayüz "olabilir" der.

| İşaret | Koşul (varsayılan) | Cümle |
| --- | --- | --- |
| `repeated-failure` | Aynı komut art arda 3 kez hata verdi (arada başarılı koşu yok) | Aynı komut 3 kez hata verdi; takılmış olabilir |
| `edit-loop` | Aynı dosya son 20 araç çağrısında 6 kez düzenlendi | Aynı dosyayı tekrar tekrar değiştiriyor |
| `silent` | 5 dakikadır olay yok ve oturum `working` | 5 dakikadır yeni bir şey olmadı |

Dördüncü işaret `test-loop`: test koşusu → düzenleme → test koşusu döngüsü 4 kez döndü ve başarısız test sayısı azalmıyor (sayı çıktıdan okunabiliyorsa). Cümle: "Testler 4 denemedir düzelmiyor; takılmış olabilir" ("tur" sözcüğü konuşma turu için ayrılmıştır, karar 0020).

Ayrıntılar (karar 0019):

- Çağrılar ajan başına okunur. Alt ajanın döngüsü kendi işaretidir; ana konuşmanın başarılı koşusu onu bitirmez.
- Kişinin durdurduğu ve hâlâ koşan çağrı hata sayılmaz.
- `repeated-failure` en son kabuk komutuna bakar. O komutun son başarısından beri kaç kez hata verdiğini sayar; arada başka komutlar olabilir.
- `test-loop` en son test koşusundan geriye okunur. Her koşu başarısız olmalı, iki koşu arasında en az bir düzenleme olmalı. Sayı biliniyorsa başarısız test sayısı bir koşudan ötekine düşmemeli.
- Başarısız test koşuları aynı zamanda aynı komutun hatalarıdır: test döngüsü sürerken `repeated-failure` de görünür.

## 8. Uyarılar

Uyarı, kullanıcının bakması gereken durumdur. Her kuralın kimliği, düzeyi, yinelenme süresi ve kapatma koşulu vardır. Uyarılar olaylardan türetilir ve `engine` kanalından `alert.raised` / `alert.cleared` olarak yayılır; Atölye'de "Dikkat" şeridinde, modda bantta, işletim sisteminde bildirim olarak görünür.

| No | Uyarı | Koşul | Düzey | Bildirim |
| --- | --- | --- | --- | --- |
| U-01 | İznini bekliyor | Durum `waiting-permission` | urgent | Hemen; 5 dakikada bir yinele |
| U-02 | Tur bitti | Durum `waiting-user`, tur 60 saniyeden uzun sürdü | attention | Bir kez |
| U-03 | Hata ile durdu | Durum `failed` | urgent | Hemen |
| U-04 | Sınır yaklaşıyor | Pencere %80'e vardı ya da tahmin `before-reset` ve 30 dakikadan az kaldı | attention; %95'te urgent | Eşik başına bir kez |
| U-05 | İş sınıra sığmayabilir | Kalan belirteç tahmini ile sınır tahmini çelişiyor | attention | Bir kez |
| U-06 | Bağlam doluyor | Bağlam %85'e vardı | info | Bir kez |
| U-07 | Takılmış olabilir | §7 işaretlerinden biri | attention | İşaret başına bir kez |
| U-08 | Riskli komut | `tool.started` ve komut sınıfı riskli | attention | Hemen |
| U-09 | Hassas dosyaya dokunuldu | Yol `isSensitivePath` | info | Bir kez |
| U-10 | Sessiz | Durum `silent` | info | Bir kez |
| U-11 | Bağlantı koptu | Bağlı bir kanaldan 10 dakikadır olay yok ama oturum açık | info | Bir kez |
| U-12 | Bütçe aşıldı | Kullanıcının koyduğu belirteç ya da tutar eşiğinin %80'i ve %100'ü geçildi (docs/15 §3); aynı anda geçilen eşiklerden yalnız en yükseği uyarır | attention | Eşik başına bir kez |

Yüzde eşikleri varınca geçerlidir: %80 gösteren pencere için uyarı açılır, %79 için açılmaz (karar 0020).

Kurallar: uyarı düzeyi başına ses ve işletim sistemi bildirimi ayarlanır; "rahatsız etme" saatleri vardır; bir uyarı aynı oturumda aynı nedenle iki kez `urgent` olmaz (yinelenenler sessizdir).

Uyarının sahibi (karar 0019, madde 26–30):

- U-04 hesabındır. Her pencere için tek uyarıdır, her projede görünür ve bütün abonelere gider. Pencere sıfırlanınca kapanır. Hız düşüp koşul kalksa da sıfırlanmaya kadar açık kalır; hız yeniden artınca yeni uyarı açılmaz. Kapatılan dikkat uyarısı yalnız %95'e varınca döner (karar 0020).
- U-05 projenindir. Projenin açık oturumları için tek uyarıdır. Kalan iş ile sınır zamanla karşılaştırılır: şimdi ile kalan etkin sürenin ortasının toplamı, sıfırlanmadan önce dolacak bir pencerenin dolma anını geçerse çelişki vardır.
- Öbür uyarılar oturumundur. U-07'de her işaret ayrı uyarıdır; sessizliği U-10 söyler.
- Ses ve rahatsız etme saatleri kişinin tarayıcısında ayarlanır. Bu saatlerde bildirim de ses de yoktur; uyarı şeritte görünür.

## 9. Geriye dönük doğruluk ölçümü

Tahminin iyi olup olmadığını ürünün kendisi ölçer: her tahmin, yapıldığı anla birlikte saklanır; adım ya da pencere gerçekleşince sapma hesaplanır. Geçmiş ekranında "tahminlerim ne kadar tuttu" bölümü: ortanca mutlak yüzde sapma ve gerçek değerin verilen aralığa düşme oranı. Aralığa düşme oranı %50'nin altındaysa aralıklar çok dar demektir; kapı raporuna yazılır.

Her yeniden hesap saklanmaz (karar 0019, madde 38–45):

- Adım için ilk tahmin saklanır: adım ele alındığı anda verilen.
- Sınır penceresi için en çok geriye bakma süresinin dörtte birinde bir tahmin saklanır.
- Pencere dolmadan sıfırlanırsa tahmin kesik sayılır. Kesik tahmin, aralığı sıfırlanmanın ötesine uzanıyorsa aralıkta sayılır; sapmaya girmez.
- Ölçüm en az 5 sonuçlanmış tahminle başlar.

## 10. Testler

| Kimlik | Kapsam |
| --- | --- |
| BRM-PLAN | Plan dosyası ayrıştırıcı: üç biçim, durum sözcükleri (iki dil), kimlik ve ağırlık çıkarımı, plan ve ilerleme dosyasının eşlenmesi; bu paketin kendi `PLAN.md` ve `ILERLEME.md` dosyaları örnek girdidir |
| BRM-TAHMIN | Etkin süre, ortanca ve çeyrekler, Theil–Sen, sınır tahmini (üç sonuç ve dört ret nedeni), proje tahmini (ağırlık, atlanan adım, uzayan adım), yuvarlama |
| BRM-TAKILMA | Her işaret için tetikleyen ve tetiklemeyen dizi |
| ALT-TAHMIN | Kayıtlı bir oturum oynatılır; her tahminin gerçekleşen değere sapması raporlanır; aralığa düşme oranı %50 ve üzeri |
| ENT-AKIS | Uyarı yaşam döngüsü: doğma, yinelenme, kapanma, bildirim sayısı |
