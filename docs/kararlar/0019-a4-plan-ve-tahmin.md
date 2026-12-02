# 0019 · A4 plan ve tahmin kararları

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A4.2 (plan kaynakları, adım başına süre ve belirteç), A4.4 (sınır tahmini, hız ve bağlam), A4.5 (takılma işaretleri), A4.6 (uyarılar U-04–U-07), A4.7 (arayüzün tahminleri), A4.8 (tahminler ne kadar tuttu)
- **Durum:** kabul edildi
- **Tür:** doküman boşluğunu doldurma · belgeden farklı davranış

## Bağlam

docs/09 §3 planın dört kaynağını, adım başına süre ve belirteci ve ilerlemeyi tanımlar. Birkaç yer açık kalmıştı: plan dosyasının ne zaman okunacağı, onay kutusu listesinde "sürüyor" bilgisi olmadığında sürenin kime yazılacağı, görev listesinin hangi oturuma ait olduğu ve plan modunda tahmin yerine ne söyleneceği. Bu kayıt A4'te verilen kararları toplar; A4'ün sonraki işleri (sınır tahmini, takılma, uyarılar) de buraya eklenir.

## Kararlar

### Plan dosyası

1. **Dosya üç anda okunur.**
   - Canlı bir oturum başlarken.
   - Ajan bir plan dosyasını düzenleyip başarıyla bitirince.
   - Her tur bitince; dosyanın boyutu ve değişme zamanı aynıysa okunmaz.
   - Proje klasörüne dosya izleyici kurulmaz. docs/09 §3.3'teki "dosyanın değişme anı" bu üç anla yakalanır; tur sonu yeterince sık bir andır.
2. **Okunan plan oturuma olay olarak yazılır.**
   - Plan, okumayı başlatan oturuma `plan.reported` olayı olarak girer (kanal `fs`, kaynak `plan-file`).
   - Olay yalnız plan öncekinden farklıysa yazılır. Motor yeniden başlayınca son okumayı depodaki olaylardan bilir; aynı plan yeniden yazılmaz.
   - Plan dosyası silinirse bir kez boş plan yazılır.
   - Hiç plan dosyası olmayan proje için hiçbir şey yazılmaz.
3. **Hangi dosya okunur.**
   - Önce kök, sonra `docs/`, `.kiro/specs/*/`, `specs/*/` ve `openspec/` aranır. Plan dosyası bulunan ilk klasör kullanılır.
   - `*` altında birden çok klasör varsa plan dosyası en son değişen klasör seçilir.
   - O klasörde plan dosyası şu sırayla aranır: `PLAN.md`, `TODO.md`, `ROADMAP.md`, `tasks.md`, `plan.md`. İlerleme dosyası `ILERLEME.md` ya da `PROGRESS.md` olur.
4. **Okuma yalnız okur.**
   - Kısayol bağlantıları (sembolik bağlantı, junction) izlenmez.
   - 2 MiB'tan büyük dosya plan sayılmaz.
   - Ağ klasörüne bakılmaz.
   - Dosyaya hiçbir şey yazılmaz.
5. **Demo ve içe aktarılan kayıtlar dosya okutmaz.** Okumayı yalnız ajanın canlı kanalları (`hook`, `mod`) başlatır. Demonun klasörleri bu makinede değildir; eski bir kaydın oturumuna bugünün planı yazılmamalıdır.

### Adım başına süre ve belirteç

6. **Onay kutusu listesinde adım, son değişiklikten beri elde sayılır.**
   - Onay kutusunda "sürüyor" bilgisi yoktur. İşaretlenen adım, planda son durum değişikliğinin olduğu andan işaretlendiği ana kadar elde sayılır. Adım o değişiklikten sonra eklendiyse eklendiği andan sayılır.
   - Aynı anda işaretlenen adımlar bu süreyi eşit böler.
   - "Sürüyor" yazan tablolarda ve ajanın kendi bildiriminde adım, gerçekten "sürüyor" olduğu süre boyunca elde sayılır.
7. **Süre, o arada bütün oturumlarda geçen etkin süredir.**
   - Etkin süre docs/09 §2'deki kurallarla hesaplanır: koşan komutun süresi sayılır; kişiyi ya da izni beklerken geçen süre sayılmaz.
   - Projenin birden çok oturumu aynı anda çalıştıysa süreleri toplanır.
   - Belirteç, o arada sayılan isteklerin girdi, çıktı ve önbelleğe yazma toplamıdır.
   - Birden çok adım aynı anda eldeyse süre ve belirteç aralarında eşit bölünür.
8. **Üst adım alt adımlarından okunur.** Üst adımın durumu alt adımlarının durumundan çıkar; süresi ve belirteci alt adımlarınınkinin toplamıdır.

### Kaynaklar

9. **Görev listesi oturuma aittir.** Görev kimlikleri her oturumda yeniden başlar. Projenin görev listesi, listesi en son değişen oturumun listesidir.
10. **Plan modunda yalnız adım başlıkları saklanır.**
    - `ExitPlanMode` başarıyla bitince (kişi planı onayladı) planın metni ayrıştırılır. Olaya yalnız adım başlıkları girer, metnin kendisi saklanmaz.
    - Reddedilen plan bir şey bildirmez.
    - Metin tanınan bir plan biçiminde değilse liste maddeleri (numaralı ya da değil) adım olur. Girintili madde alt adım olur, en çok iki seviye okunur. Kod blokları okunmaz.
11. **Plan modunda süre tahmini verilmez.** Bu planın adımlarının durumu izlenmez. Tahmin yerine yeni `untracked` nedeni döner: "Bu planın adımları izlenmiyor; süre tahmini verilmez" (docs/09 §1 tablosuna eklendi).

### API ve akış

12. **`GET /api/v1/projects/:id/plan`** etkin planı, ilerlemeyi, proje tahminini ve hesap anını (`at`) döner. Proje ayrıntısında kısa bir özet de vardır: kaynak, alt adımı olmayan adım sayısı, bitenler, ilerleme ve şu an eldeki adımın adı.
13. **`plan.updated` yalnız o projeye abone olanlara gider.**
    - Bir plan olayı gelince hemen gönderilir. Art arda gelenler birleştirilir ve saniyede en çok bir ileti gider.
    - Elde bir adım varken tahmin en çok 30 saniyede bir tazelenir (docs/09 §1.5).
14. **Hesap sınırlıdır.**
    - Plan olayı gelmedikçe hesaplanan plan 30 saniye yeniden kullanılır.
    - Biten oturumun etkin süresi bir kez hesaplanır.
    - Bir projenin en yeni 500 oturumuna bakılır. En çok 200 oturumun etkin süresi bellekte tutulur.

### Sınır tahmini (A4.4)

PLAN.md'deki A4.4 maddesi durum satırı sarmalayıcısını, kurulumunu ve `limit_sample` tablosunu sayar. Bunlar A2.8'de yazıldı (karar 0009, 0015). A4.4'te ölçümün üstüne tahmin eklendi.

15. **Tahmini motor hesaplar; API ile akış aynı tahminciyi kullanır.**
    - `GET /limits` ve `limits.updated` her pencereyle birlikte `forecast` taşır: `forecastLimit` sonucu ya da sayı olmama nedeni.
    - docs/09 §1.5 motorda uygulanır. Tahmin en çok 30 saniyede bir yeniden hesaplanır; arada gelen ölçüm gösterilen tahmini değiştirmez.
    - Yeni tahmin, kalan süre %10'dan az değiştiyse ve sonuç (`before-reset` gibi) aynıysa eskisinin yerine geçmez.
    - Pencere sıfırlanınca (yüzde düşer ya da sıfırlanma anı değişir) 30 saniye beklenmez, tahmin hemen yeniden hesaplanır.
    - API ve akış ayrı hesaplasaydı biri eski tahmini tutarken öbürü yenisini gösterebilirdi.
16. **Çok ölçüm seyreltilir; dayanak hepsini sayar.**
    - Durum satırı birkaç saniyede bir ölçüm getirebilir. Haftalık pencerenin 24 saatinde on binlerce ölçüm birikir; ikili eğimlerin sayısı ölçüm sayısının karesiyle büyür.
    - 240'tan fazla ölçüm varsa bakılan süre 240 dilime bölünür ve her dilimin son ölçümü alınır. En yeni ölçüm her zaman kalır.
    - Dayanaktaki sayı ("9 ölçüme göre") bakılan süredeki bütün ölçümlerdir.
17. **Sayı olmayan iki durumun nedeni.**
    - Sıfırlanma anı geçti ve o andan sonra ölçüm yok: `no-data`. Yeni pencere hakkında henüz bir şey bilinmiyor.
    - Ölçüm var ama son 45 dakikada (haftalıkta son 24 saatte) yok: `too-few-samples`. "Henüz ölçüm yok" demek yanlış olurdu, ölçüm vardır.

### Hız ve bağlam (A4.4)

18. **Oturumun hızı ve bağlam tahmini yeni bir uçtan gelir: `GET /api/v1/sessions/:id/pace`.**
    - Yakıt kartı hızı ve "kaç tur sonra özetlenecek" bilgisini gösterir (docs/17 §2), ama docs/18'de bunları taşıyan uç yoktu.
    - Bu değerler oturum özetine konmadı. Özet saklanır ve yalnız olaylar değişince yeniden hesaplanır; hız ise olay gelmese de zamanla değişir.
    - Arayüz bu ucu en çok 30 saniyede bir okur (docs/09 §1.5).
19. **Hız son 10 dakikadan hesaplanır.**
    - Hız, penceredeki sayılan isteklerin toplam belirtecinin (girdi, çıktı, önbelleğe yazma) penceredeki etkin süreye bölümüdür. Kişiyi beklerken geçen süre hızı düşürmez.
    - Fiyat biliniyorsa saatte dolar da verilir. Bilinmeyen fiyat sıfır sayılmaz; dolar hiç verilmez.
    - Hiç istek görülmediyse `no-data`; son 10 dakikada istek yoksa `not-rising`.
20. **Bağlam tahmini tur sonundaki dolulukları kullanır.**
    - Her turun sonundaki doluluk docs/07 §4 kural 5 ile okunur: önce durum satırı, yoksa son ana istek.
    - Konuşma özetlenince seri baştan başlar. Özetlemeden sonra yeni bir okuma gelmeden biten tur seriye girmez; yoksa eski doluluk sayılırdı.

### Takılma işaretleri (A4.5)

21. **Çağrılar ajan başına okunur.** Alt ajan ile ana konuşma aynı anda çalışabilir. Karışık okunsalardı birinin başarısı öbürünün hata serisini bitirirdi, birinin düzenlemeleri öbürünün test döngüsüne sayılırdı.
22. **Durdurulan ve süren çağrı sayılmaz.** Kişinin durdurduğu komut hata vermiş sayılmaz; henüz bitmemiş çağrının sonucu bilinmez.
23. **`test-loop` için başarısız koşu:** çıkış kodu başarısız ya da test özeti başarısız test sayar. Sayı yoksa yalnız başarısız koşular döngüyü oluşturur. "Azalmıyor" iki ardışık koşunun sayısıyla denetlenir.
24. **İki işaret birlikte görünebilir.** Test döngüsündeki koşular aynı komutun hatalarıdır; `repeated-failure` üçüncü hatada, `test-loop` beşinci koşuda belirir. Biri öbürünü bastırmaz: ikisi de doğrudur ve farklı şey söyler.
25. **Yalnız son 200 çağrıya bakılır.** İşaretlerin hepsi yakın geçmişe aittir; uzun oturumda her özet için bütün çağrıları okumak gerekmez.

### Uyarılar (A4.6)

26. **U-04 hesabındır.**
    - Kullanım sınırı bir oturumun değil hesabın sınırıdır. Her pencere (ajan ve pencere türü) için tek uyarı açılır.
    - Uyarı her projenin listesinde görünür ve bütün abonelere gider. Proje ve oturum alanı boştur, `account: true` taşır.
    - "Eşik başına bir kez" şöyle uygulanır: pencere %80'i geçince ya da sıfırlanmadan önce dolacak ve 30 dakikadan az kalınca dikkat düzeyinde bir kez söylenir. %95'te aynı uyarı acil düzeyde bir kez daha, sesli söylenir.
    - Kapatılan dikkat uyarısı yalnız %95'e varınca döner. Kapatılan acil uyarı pencere sıfırlanana kadar susar. Pencere sıfırlanınca uyarı kapanır.
27. **U-05 projenindir; kalan iş ile sınır zamanla karşılaştırılır.**
    - docs/09 §8 "kalan belirteç tahmini ile sınır tahmini çelişiyor" der. Sınır tahmini bir an verir: pencerenin dolacağı an. Proje tahmininin kalan etkin süresi de zamana çevrilmiş iştir. Belirteç tahmini her projede yoktur, süre tahmini vardır.
    - Çelişki: şimdi ile kalan etkin sürenin ortasının toplamı, sıfırlanmadan önce dolacak bir pencerenin dolma anını geçer. Birden çok pencere çelişirse önce dolacak olanın adı söylenir.
    - Karşılaştırma temkinlidir. Etkin süre beklemeyi saymaz; uyarı ancak hiç beklenmese bile iş sığmıyorsa çıkar.
    - Projenin birden çok oturumu olabilir. Uyarı proje başına tektir ve her pencere için bir kez söylenir. Çelişki bitince ya da projenin son oturumu bitince kapanır.
    - Plan yalnız sıfırlanmadan önce dolacak bir pencere varken okunur; yoksa U-05 olamaz. Bakılan pencereler projenin açık oturumlarındaki ajanlarınkidir.
28. **U-06 her doluşta bir kez.** Bağlam %85'i geçince bilgi düzeyinde açılır. Özetleme yer açınca kapanır; bağlam yeniden dolarsa yeniden açılır.
29. **U-07 işaret başına, oturumda bir kez.**
    - Her işaret (tür, ajan ve hedef) ayrı uyarıdır. Aynı komutun yeniden hata vermesi yeni bir neden değildir.
    - İşaret bitince (komut geçti) uyarı kapanır. Aynı işaret aynı oturumda yeniden belirirse susar.
    - `silent` işareti U-07 açmaz; sessizliği U-10 söyler.
    - Uyarı komutu (düzenleme döngüsünde dosyanın adını) taşır. Uzman sesinde komut da gösterilir.
30. **Ses ve rahatsız etme saatleri tarayıcıda ayarlanır.**
    - docs/09 §8 düzey başına ses ve bildirim ayarı ile "rahatsız etme" saatleri ister. Bu tercihler bildirim seçimiyle aynı yerde, kişinin tarayıcısında tutulur; motora gitmez.
    - Ses, bildirimin sesidir. Sesi kapalı düzeyin bildirimi sessiz gösterilir. Bildirimi kapalı düzeyin sesi seçilemez.
    - Varsayılan: acil ve dikkat sesli, bilgi sessiz. Rahatsız etme saatleri kapalıdır; açılınca 22:00–08:00 önerilir. Gece yarısını aşan aralık geçerlidir; başlangıç ile bitiş aynıysa aralık yoktur.
    - Bu saatlerde ne bildirim ne ses vardır. Uyarı şeritte ve zilde yine görünür.

### Arayüzün tahminleri (A4.7)

31. **Titremeyi önleme kuralı hıza, bağlama ve proje tahminine de uygulanır.**
    - docs/09 §1.5 her tahmin için geçerlidir. A4.4'te yalnız sınır tahmininde uygulanıyordu.
    - Hız ve bağlam: aynı oturum için 30 saniye içinde sorulursa aynı yanıt döner. Yeniden hesaplanınca hız %10'dan az değiştiyse ve fiyatlanması aynıysa gösterilen kalır. Bağlamda aynı kural kalan tur sayısının ortasına uygulanır. Biten oturumun hızı saklanmaz.
    - Proje tahmini: plan olayı gelmeden yeniden hesaplanınca (eldeki adımın süresi büyüdükçe) biten adım sayısı ve güven aynıysa, kalan sürenin ortası da %10'dan az değiştiyse gösterilen kalır. Bir adım değişince yeni tahmin hemen görünür.
32. **Kalan süre cümlesi.**
    - Üst uç bir dakikadan azsa "Kalan: bir dakikadan az" denir. Alt uç sıfıra yuvarlanıyorsa bir dakikadan başlar. İki uç eşitse tek değer söylenir.
    - Dayanak tahminin altında yazar: kaç adıma göre olduğu, güven düşükse "kaba tahmin" sözüyle.
33. **Sınır penceresinin tahmini çubuğun altındaki satırdadır.**
    - "→ 40 dk sonra dolar" ya da "yeterli", ardından "sıfırlanmaya …". Aralık ve ölçüm sayısı üzerine gelince okunur.
    - Aralığın erken ucu aşağı, geç ucu yukarı yuvarlanır. Bir dakikadan az kalan uç "hemen" olur.
    - Sıfırlanma zamanı geçmiş pencere eski payı göstermez: "sıfırlandı; yeni ölçüm bekleniyor".
    - Taslakta tahmin çubukla aynı satırdadır. Nedeni anlatan uzun cümleler ("Tahmin için biraz daha çalışması gerekiyor") çubuğu daraltmasın diye ikinci satıra alındı.
34. **Hız satırı.**
    - "dakikada 18 bin belirteç · saatte ~1,08 $"; üzerine gelince "son 10 dk içindeki 2 isteğe göre, etkin 5 dk".
    - Kullanım bilgisi hiç yoksa satır görünmez. Eksik kanalı oturum satırındaki "Nasıl açarım" söyler.
35. **Bağlam satırı.** Doluluğun yanında "~6 tur sonra özet" yazar. Sayı yoksa ek yazı yoktur; doluluk zaten görünür. Özetleme eşiği bilinmiyorsa dayanak "özetleme eşiği %90 sayıldı" der.
36. **İlerleme kartı.**
    - Adımlar tahminin saydığı gibi sayılır: alt adımı olmayan adımlar, atlananlar hariç. Yüzde ağırlıkla ve eldeki adımın harcanan payıyla hesaplanır. Bu yüzden "5 / 14 adım · %38" gibi sayıdan farklı olabilir.
    - Listede üst düzey adımlardan dördü görünür: eldeki adımdan bir önceki ve sonrakiler. Eldeki adım yoksa sıradaki, o da yoksa sonuncusu esas alınır. Kalanlar "… n adım daha" ile sayılır.
    - Esas alınan adımın alt adımları altında açılır, en çok sekizi.
    - Plan modu planında çubuk ve sayı yoktur; adımlar durum işareti olmadan listelenir.
    - Uzman seste adım başına süre ve belirteç yazar. Planın kaynağı kartın altında yazar.
37. **Hazır istek.**
    - Plan yokken kart "Plan yok. Ajandan plan çıkarmasını iste" der ve kopyalanacak bir istek gösterir.
    - İstek, ajandan adımları PLAN.md dosyasına "- [ ] adım" satırları olarak yazmasını ve biteni "- [x]" yapmasını ister. Plan dosyasını her ajan yazabilir. Görev listesi ise yalnız görev aracı olan ajanda vardır.
    - Kopyalama düğmesi isteği tarayıcının panosuna yazar. Yazamazsa istek tek tıkla seçilebilir durur.
38. **Her hesap değil, seçilen tahminler saklanır (docs/09 §9, belgeden farklı).**
    - docs/09 §9 her tahminin saklanmasını ister. Plan her oturum olayından sonra yeniden hesaplanır; her hesap saklansaydı bir oturum binlerce kayıt üretirdi.
    - Adım için ilk tahmin saklanır: adım ele alındığı anda verilen.
    - Sınır penceresi için gösterilen tahmin saklanır, en çok geriye bakma süresinin dörtte birinde bir (`keepEvery`: 5 saatlik pencerede 11,25 dk, haftalıkta 6 sa).
    - Ölçüm en az 5 sonuçlanmış tahminle başlar (`MIN_SETTLED`). Daha azında kart yalnız sayıyı söyler.
39. **Adım tahmini.**
    - Eldeki adımlar için tutulur: süren yaprak adımlar; yoksa sıradaki bekleyen ya da engelli adım. Eldeki adım yoksa tahmin tutulmaz.
    - İki adım bitip etkin süresi ölçülünce başlar. Aralık, bitmiş adımların ağırlık başına etkin süresinin çeyrekleridir; adımın ağırlığıyla çarpılır (`stepRate`, proje tahmini de bunu kullanır).
    - Konusu proje, plan kaynağı, adım kimliği ve başlığıdır. Başlık konuya girer: yeniden numaralanan bir planda aynı numarayı alan yeni adım, eski adımın tahminini devralmaz.
    - Adım bitince ve etkin süresi sıfırdan büyükse sonuçlanır; gerçek değer adımın etkin süresidir. Başlığı değişen, atlanan ya da süresi ölçülmeyen adımın tahmini açık kalır, 8 gün sonra silinir.
40. **Sınır tahmini.**
    - Tahmin geçerliyse, sıfırlanma anı biliniyorsa ve gelecekteyse, dolma anı da gelecekteyse tutulur.
    - Uçlar tahminin verildiği andan ölçülür: alt uç erken uca (sıfırın altına inmez), orta dolma anına, üst uç geç uca kadar geçen süredir. Geç ucu olmayan tahminin üst ucu yoktur.
    - Tahminden sonra pencerenin %100 okunduğu ilk durum satırıyla sonuçlanır; gerçek değer o okumaya kadar geçen süredir. Sıfırlanmadan sonra gelen okuma sayılmaz.
    - Pencere dolmadan sıfırlanırsa tahmin kesik sonuçlanır; gerçek değer sıfırlanmaya kadar geçen süredir. Kesik tahmin, üst ucu sıfırlanmadan sonraysa ya da üst ucu yoksa aralıkta sayılır. Gerçek dolma anı bilinmediği için tipik sapmaya girmez.
    - Sınır hesabındır. Ölçümü projeye bölünmez; her projenin geçmiş sayfası aynı sınır ölçümünü gösterir ve bunu söyler.
41. **Hesap.**
    - Tipik sapma, tahminin ortasıyla gerçek değer arasındaki farkın gerçek değere oranının ortancasıdır (docs/09 §9'daki ortanca mutlak yüzde sapma).
    - Aralıkta kalan pay, gerçek değeri aralığa düşen tahminlerin payıdır. Pay yarıdan azsa aralıklar çok dar sayılır ve kart bunu söyler.
    - Gerçek değeri sıfır olan tahmin hesaba girmez.
42. **Saklama.**
    - Tahminler `forecast_check` tablosundadır (göç 004). Bir tahmin bir kez yazılır, bir kez sonuçlanır.
    - Açık tahmin 8 günden, sonuçlanmış tahmin 90 günden eskiyse silinir. Silme en çok saatte bir çalışır. Rapor en yeni 500 sonuçlanmış tahmini okur.
    - Türetilmiş veri yeniden kurulurken tahminler kalır. Geçmişte verilmiş bir tahmin, verildiği andaki bilgiyle yeniden üretilemez.
43. **Ölçüm ucu ve okuma uçlarının yan etkisi.**
    - `GET /api/v1/projects/:id/accuracy` önce plan raporunu çalıştırır; biten adımların tahminleri böylece sonuçlanır. Sonra açık sınır tahminlerini son okumaya göre sonuçlandırır.
    - Plan, proje ve sınır uçları tahmini hesaplarken tutulacak tahmini de yazar. Okuma uçlarının bu yan etkisi API dosyasının başında yazılıdır.
44. **Geçmiş sayfası kartı.** "Tahminlerim ne kadar tuttu" kartının iki satırı var: adım süreleri ve sınırın dolma anı. Her satır sonuçlanan tahmin sayısını, tipik sapmayı ve aralıkta kalan payı söyler. Nasıl hesaplandığı üzerine gelince okunur.
45. **ALT-TAHMIN.**
    - El ile kurulmuş `tahmin-gorevler` akışı sekiz görevi ve durum satırlarını oynatır. Beklenen tahminler el ile hesaplandı (fixtures/replays/expected/NOTLAR.md).
    - Sonuçlanan sekiz tahminin altısı aralıkta kaldı: pay 0,75. Haftalık pencerenin tahmini açık kalır.
    - Akış el ile kurulduğu için bu sayı yöntemi sınar, gerçek oturumlardaki isabeti değil. Gerçek ölçüm Enes'in kaydıyla (A1.10) ve CNL-CC sınır adımıyla gelir.

## Reddedilen seçenekler

- **Proje klasörüne dosya izleyici.** Çalışma ağacında sürekli açık bir izleyici gerekirdi. Bu izleyici büyük depolarda ve ağ klasörlerinde pahalıdır. Harita (A5) kendi taramasını getirdiğinde yeniden ele alınabilir.
- **Plan metnini olaya koymak.** Gereksiz veri olurdu. Gereken yalnız adımlardır.
- **Görev listelerini proje boyunca birleştirmek.** Her oturumun "1" numaralı görevi aynı adım sayılırdı.
- **Titremeyi önleme kuralını arayüze bırakmak.** Her sekme kendi gösterdiği değeri tutardı; API ve akış farklı tahminler verebilirdi.
- **U-04'ü her oturumda ayrı açmak.** Aynı sınır her projede ayrı bir uyarı olurdu; birini kapatmak öbürlerini kapatmazdı.
- **U-05'i projenin en son oturumuna bırakmak.** İlk yazılış buydu. İki oturum sırayla en son olunca biri uyarıyı kapatıyor, öbürü "bir kez" kuralı yüzünden yeniden açamıyordu. Çelişki sürerken uyarı kayboluyordu.
- **Ses ve sessiz saatleri motorda tutmak.** Bildirimi tarayıcı gösterir. Motorda tutmak yeni bir uç ve bir ayar dosyası gerektirirdi.
- **Hızı ve bağlam tahminini oturum özetine koymak.** Özet her değiştiğinde saklanır ve iletilir; zamanla değişen bir değer özeti olay gelmeden de değiştirirdi. Tekrar oynatma testlerinin özet beklentileri de bozulurdu.
- **Hız için küçük çizgi grafiği.** Taslakta var. Uç tek bir değer döner; dizi için yeni bir uç ya da akış iletisi gerekirdi. Sayı ve dayanağı yeterli görüldü.
- **Hazır isteği görev listesine yöneltmek.** Yalnız görev kancaları kurulu Claude Code'da görünürdü.
- **Uzun adım başlığını tek satırda kesmek.** docs/17 §10 kesilen metne izin vermez; uzun başlık alt satıra geçer.
- **Her tahmin hesabını saklamak.** Bir oturum binlerce kayıt üretirdi. Adım bitmeye yaklaştıkça verilen tahminler de ölçümü olduğundan iyi gösterirdi.
- **Adımın son tahminini ölçmek.** Son tahmin adım bitmeden hemen önce, en çok bilgiyle verilir. Kişi ise adımın süresini adım başlarken görür.
- **Kesik sınır tahminlerini atmak.** Pencere çoğu zaman dolmadan sıfırlanır. Kesikler atılsaydı yalnız dolan pencereler ölçülür, "dolacak" deyip dolmayan tahminler hiç sayılmazdı.
- **Tahminleri yeniden kurulumda silmek.** Türetilmiş veri olaylardan yeniden kurulur; geçmişte verilmiş tahmin kurulamaz.

## Etki

- docs/09 §1'e `untracked` nedeni eklendi. §3.3'e plan dosyasının okunduğu anlar yazıldı.
- Çekirdek: `buildPlan`, `sessionActivity`, `parsePlanText` ve `deriveStatus` eklendi; API şemaları `ProjectPlanReport`, `PlanBrief` ve `plan.updated` oldu.
- Motor: plan dosyası okuyucusu ve `PlanService` eklendi; plan ucu ve proje özeti bağlandı.
- Bağdaştırıcı: `ExitPlanMode` sonrasında `plan.reported` (kaynak `plan-mode`) üretiliyor.
- A4.4: `LimitWindow` şemasına `forecast` eklendi; yeni şemalar `LimitForecastReport`, `BurnReport`, `ContextForecastReport` ve `SessionPace`. Çekirdeğe `sessionBurn`, `sessionContextForecast` ve `contextByTurn` eklendi. Motorda `LimitForecaster` ve `GET /sessions/:id/pace` ucu var. docs/18 §3'e uç eklendi.
- A4.6: `Alert` şemasına `account`, `limit`, `contextPct` ve `stuck` alanları, `alert.cleared` iletisine `account` eklendi. Çekirdekte `AccountAlerts` (U-04) ve `ProjectAlerts` (U-05) var; `SessionAlerts` U-06 ve U-07'yi de tutar. Motorda uyarı merkezi sınır tahmincisini, plan servisini ve takılma işaretlerini okur; hesap uyarısı bütün abonelere gider. Arayüzde düzey başına ses ve rahatsız etme saatleri var. docs/09 §8'e uyarıların sahibi yazıldı.
- A4.7: Çekirdekte `words.ts` tahminleri cümleye çevirir (`remainingText`, `projectText`, `limitText`, `burnText`, `contextText`, `reasonText`). `steadyProject`, `steadyContext` ve `steadyBurn` titremeyi önler. Motorda hız ve proje tahmini gösterilen değeri tutar. Arayüzde ilerleme kartı ile hazır istek, yakıt kartında hız satırı, bağlam ve sınır tahminleri var; `plan.updated` önbelleğe yazılır.
- A4.8: Çekirdekte `forecastAccuracy`, `withinRange`, `stepRate` ve `MIN_SETTLED`, API şeması `ForecastAccuracy` var. Motorda `forecast_check` tablosu (göç 004), `ForecastChecks` ve `GET /projects/:id/accuracy` ucu var; sınır tahmincisi ve plan servisi tahminlerini buraya verir. Geçmiş sayfasında "Tahminlerim ne kadar tuttu" kartı var. ALT-TAHMIN testi ve `tahmin-gorevler` akışı eklendi. docs/05 §5'e tablo, docs/18 §3'e uç, docs/09 §9'a saklama kuralı eklendi.
