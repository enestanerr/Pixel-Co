# 0020 · A4 denetim düzeltmeleri ve A2'den kalanların kapanışı

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A4 kapısı; A2'den A4'e ertelenen P6, P11, T13 ve T14
- **Durum:** kabul edildi
- **Tür:** belgeden farklı davranış · açık sorunun kapanması

## Bağlam

A4 kapısında üç denetçi çalıştı: sade dil (D1–D16), test (T1–T11) ve güvenlik (G1–G4). A2'den A4'e ertelenen dört iş de bu kapıda kapandı:

- P6: fiyatların `config.json` ile ezilmesi.
- P11: dış istek olmadığını sınayan ağ testi.
- T13: bir saatlik önbellek yazma fiyatı.
- T14: kapsama ölçümü.

Bu kayıt verilen kararları toplar. Bulguların tablosu kapı raporunda: [kapi-A4](../../raporlar/kapi-A4.md) §6.

## Karar

### A2'den kalanlar

1. **Fiyat ayarı (P6).**
   - `config.json` içindeki `prices` bloğu bir tarih (`asOf`) ve model öneki başına beş fiyat taşır. İsteğe bağlı olarak `label` ve kademeler (`above`) verilebilir.
   - Satır, aynı önekli satırın yerine kademeleriyle birlikte bütünüyle geçer. Yeni önek tabloya satır ekler. En uzun önek kuralı birleşik tabloda da geçerlidir.
   - Bu satırlarla hesaplanan maliyet bloğun tarihini taşır.
   - Bir satırı bozuk olan blok bütünüyle yok sayılır ve günlüğe "config key ignored" yazılır.
   - Biçim docs/07 §5'te.
2. **Bir saatlik önbellek yazımı (T13).**
   - Kayıt dosyası `cache_creation.ephemeral_1h_input_tokens` verirse bu belirteçler olaya `cacheWrite1hTokens` alanıyla girer. Bunlar bir saatlik fiyatla, kalan yazım beş dakikalık fiyatla hesaplanır.
   - Alan yoksa bütün yazım beş dakikalık fiyatla hesaplanır.
   - Telemetri yazımın süresini vermez; maliyeti zaten kendisi verir.
3. **Ağ testi (P11).**
   - `network.test.ts` (GUV-YEREL) motoru şu işlerde izler: kayıtlı bir akışı alırken, kayıt içe aktarırken, bütün okuma uçlarına cevap verirken ve kurulum planlarken.
   - Bu işler sürerken süreç geri döngü adresinden başka yere bağlanmaz, `localhost` dışında ad sormaz.
   - Sahte ağ her girişimi reddeder ve kaydeder. Testin boşa geçmemesi için sahte ağın çalıştığı önce bir belge adresiyle gösterilir.
4. **Kapsama (T14).** Kapsama kapının sonunda ölçülür ve rapora yazılır (rapor §7). docs/19'daki eşikler son kapının (A13) ölçütüdür; A4'teki ölçüm ara ölçümdür.

### Sade dil (D)

5. **"Tur" yalnız konuşma turu için kullanılır.** Testin yeniden koşulması "deneme" diye sayılır: "Testler 4 denemedir düzelmiyor".
6. **24 saat ve üstü gün ile yazılır.** Örnekler: "1 gün", "3 gün 4 sa". Bir günün üstündeki süre saate yuvarlanır.
7. **Tahmin işaretlenir.**
   - Sınırın dolma anını ve "bu hızla" cümlelerini taşıyan metin tahmindir. Başında "~" vardır, altı noktalı çizilir (docs/17 §7).
   - Cümleler şunlardır: "→ bu hızla ~3 gün 4 sa sonra dolar", "→ bu hızla bir dakika içinde dolar", "dolma aralığı: …", "en erken dolma: …", "bu hızla yeter".
8. **Abonelikte para.**
   - Abonelik varken saatlik tutar şöyle yazılır: "aboneliğin dışında olsaydı saatte ~1,08 $". Böylece ödenen bir tutar gibi okunmaz.
   - Sınır kartı şunu söyler: "Bu bilgisayardaki ve başka cihazlardaki bütün kullanımın dahil".
9. **İzlenmeyen planda ne istenir.**
   - Plan kipinin planında "süre tahmini veremem" cümlesinin altında hazır bir istek durur: adımları PLAN.md dosyasına "- [ ] adım" satırları olarak yazmak, her adımı bitirince "- [x]" yapmak.
   - Kopyalama olmazsa sayfa bunu söyler; metin seçilip kopyalanabilir kalır.
10. **Etkin çalışma açıklanır.**
    - Dayanak "(etkin çalışma; biten N adıma göre)" diye yazılır. Üzerine gelince bekleme süresinin sayılmadığı yazar.
    - Hızın dayanağı şöyledir: "son 10 dk içindeki N model çağrısına göre, etkin …".
11. **Uyarı satırı.** Sözlükteki terimler işaretlenir. Komut ya da dosya adı kesilmez, alt satıra geçer (docs/17 §10).

### Güvenlik (G)

12. **Plan ayrıştırıcısı doğrusal çalışır (G1).**
    - Bir satırın ilk 4096 karakteri okunur (`MAX_PLAN_LINE`).
    - Bağlantıları temizleyen işlev metni bir kez geçer. Düzenli ifadeler geri izlemeye düşmez.
    - Kötü niyetle kurulmuş on bir biçimin her biri bir saniyeden kısa sürede ayrışır.
    - Kanca alıcısı böyle bir plan kipi planına da bir saniye içinde 204 döner.
13. **Yoldaki klasör bağlantısı izlenmez (G2).**
    - Plan dosyasına giden yoldaki her klasör (`docs/`, `openspec/`, `.kiro/`, `.kiro/specs/`, `specs/`) bağlantı değilse kullanılır.
    - Okumadan hemen önce aynı denetim yeniden yapılır.
    - Bu madde karar 0019 madde 4'ü tamamlar.
14. **Sır, başlık kesilmeden önce süzülür (G3).** Adım başlığı önce süzgeçten geçer, sonra 160 karaktere kesilir. Böylece kesilen bir sırrın parçası başlıkta kalmaz.
15. **Durum satırı komutu yeni yola taşınır (G4).**
    - Ayar dosyasındaki durum satırı komutu bizim yazdığımız biçimdeyse ve başka bir kurulum yolunu gösteriyorsa, kurulum onu bu kurulumun yoluna taşır. Sarmaladığı komut aynen kalır.
    - Kişinin kendi yazdığı komut yeniden yazılmaz.
    - `status` bu durumda uyarır ve `setup --status-line` komutunu yeniden çalıştırmayı söyler.

### Test (T)

16. **U-04 her pencere için bir kez söylenir ve pencere sıfırlanana kadar açık kalır (T1).**
    - Hız düşüp koşul ortadan kalksa da uyarı kapanmaz. Hız yeniden artınca yeni uyarı açılmaz.
    - Sıfırlanma, tahminin okuduğu gibi okunur: yüzde bir puandan fazla düşer ya da sıfırlanma anı bir dakikadan fazla kayar.
    - Kapatılan dikkat uyarısı yalnız %95'e varınca döner.
    - Bkz. docs/09 §8 ve karar 0019 madde 26.
17. **Yüzde eşiklerine varmak yeterlidir (T7).**
    - %80 gösteren pencere ve %85 gösteren bağlam uyarı açar.
    - U-06 önceden "%85'in üstü" kuralıyla çalışıyordu; artık %85'te açılır.
    - Karar 0019 madde 26 ve 28'deki "geçince", "varınca" diye okunur.
18. **Eklenen testler.**
    - T3–T5: takılma. Önceki geçen koşu sayımı durdurur. 4 koşu 3 tur eder ve yetmez. Çıkışı temiz ama özeti başarısızlık sayan koşu başarısız sayılır.
    - T6: sonradan eklenen adım.
    - T8: sessiz saatler; bir birim testi ve sabit saatli bir tarayıcı testi.
    - T9: düşen ve aynı anda alınmış sınır ölçümleri.
    - T10: A4 şemalarının ret testleri.

### Saklama

19. **Tahmin kayıtları ve sınır ölçümleri saklama tablosunda (güvenlik notu).**
    - `forecast_check` satırları sonuçlanmadıysa 8 gün, sonuçlandıysa 90 gün tutulur (karar 0019).
    - `limit_sample` süresiz tutulur. Yalnız pencere türünü, yüzdeyi, sıfırlanma anını, ajanı ve kanalı taşır; proje bilgisi taşımaz.
    - Veri silme ucu (docs/18 `DELETE /api/v1/data`) yazılırken proje silme `forecast_check` satırlarını, her şeyi silme iki tabloyu da silmelidir. Silme ucu henüz yok; bu kural docs/20 §5'e yazıldı.

## Seçilmeyen seçenekler

- **U-04'ü hız düşünce kapatmak.** Hız dalgalandıkça uyarı aynı pencerede açılıp kapanırdı, her açılışta da yeniden sesli söylenirdi.
- **Eşikleri "geçince" diye okumak.** Ekranda %80 yazarken uyarı görünmezdi. Karar 0019'daki "%95'te" ve "%95'e varınca" sözleriyle de uyuşmazdı.
- **Durum satırındaki her komutu yeni yola taşımak.** Kişinin kendi komutu da değişirdi.
- **Bozuk fiyat satırını atlayıp blokta kalanı kullanmak.** Yarım bir tablo sessizce yanlış maliyet verirdi.
- **Bir saatlik yazımı telemetriden tahmin etmek.** Telemetri yazımın süresini vermez; maliyeti kendisi verir.
- **Yoldaki bağlantıyı izleyip hedefin proje içinde olduğuna bakmak.** Bakılan anla okunan an arasında bağlantı değişebilir. Bağlantıyı hiç izlememek hem daha basit hem daha güvenli.

## Etkisi

- **Belgeler:**
  - docs/05 §2: `cacheWrite1hTokens`.
  - docs/06 §5: kayıttan okunan alanlar.
  - docs/07 §5: önbellek yazımı ve `config.json` biçimi.
  - docs/09 §1 ve §5: gün, tahmin cümleleri ve işaretleri. §7: "deneme". §8: eşikler ve U-04.
  - docs/20 §5: `forecast_check` ve `limit_sample` satırları.
- **Testler:** her maddenin yanında yazılı.
- Değişmez ilkelere dokunmuyor.

## Enes'in onayı

Gerekmiyor.
