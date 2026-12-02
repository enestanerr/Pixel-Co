# 03 · Ürün tasarımı

Ürünün ne yaptığını kullanıcı gözünden anlatır. Ekranların yerleşimi docs/17'de, her özelliğin iç işleyişi kendi konu dokümanındadır.

## 1. Bir bakışta

Seyir üç yerde görünür:

| Yüzey | Ne zaman | Ne gösterir |
| --- | --- | --- |
| **Atölye** (tarayıcıda ya da masaüstü uygulamasında) | Kullanıcı projeye bakmak istediğinde | Her şey: canlı akış, ilerleme, yakıt, harita, karne, önizleme, geçmiş |
| **Bant ve pano** (Claude Code'un içinde) | Kullanıcı ajanla çalışırken | Tek satır: şu an ne yapıyor, ilerleme, sınır tahmini, dikkat isteyen şey; ayrıntı panoda |
| **MCP araçları** (ajanın gördüğü) | Ajan çalışırken | Harita sorguları, plan bildirimi, eksik listesi, kullanıcıya soru |

## 2. Beş sorudan ekranlara

```text
S1 Şu an ne yapıyor?          → "Şu an" kartı · anlatımlı akış · oturum durumu · alt ajan ağacı
S2 Neresinde, ne kadar kaldı? → İlerleme kartı: adımlar, yüzde, kalan süre aralığı
S3 Ne kadar, sınır ne zaman?  → Yakıt kartı: belirteç, maliyet, yanma hızı, sınır çubukları ve tahmin, bağlam
S4 Ne var, nerede?            → Harita: katmanlar ve mercekler (API, veritabanı, model, kütüphane, ortam, arayüz, test, güvenlik)
S5 Ne eksik, sırada ne var?   → Karne ve eksikler · "ajana gönder" · görev kuyruğu
   Göster                     → Önizleme tezgâhı · görsel zaman tüneli
```

## 3. Sade ve Uzman kip

Aynı olay iki biçimde gösterilir. Kip her yerde tek tuşla değişir ve hatırlanır.

| Olay | Sade | Uzman |
| --- | --- | --- |
| `Bash: uv run alembic upgrade head` | Veritabanını güncelliyor | Veritabanını güncelliyor · `uv run alembic upgrade head` |
| `Edit: src/api/routes/orders.py` | Sunucu tarafındaki bir işlevi düzenliyor | Sunucu tarafındaki bir işlevi düzenliyor · `orders.py` |
| `Bash: pytest` çıkış kodu 1 | Komut hata verdi (çıkış kodu 1) | aynı cümle ve hata çıktısının ilk satırları |
| Sınır tahmini | "Bu hızla sınır 2 saat 10 dk sonra dolar; sıfırlanmaya 3 saat var" | aynı cümle, yüzde/saat eğimi, örnek sayısı, aralık |

Sade kipte teknik sözcük geçtiğinde altı noktalı çizilir; üzerine gelince **sözlükçe** bir cümleyle açıklar ("Göç: veritabanının yapısını değiştiren adım"). Sözlükçe metinleri ileti kataloğundadır (docs/08 §6).

## 4. Özellik kataloğu

"Aşama" özelliğin ilk çalıştığı aşamadır; sonraki aşamalar onu zenginleştirebilir.

### 4.1 İzle

| No | Özellik | Davranış | Aşama |
| --- | --- | --- | --- |
| Ö-01 | Geçmişi içe aktarma | İlk açılışta makinedeki Claude Code kayıt dosyaları okunur; projeler, oturumlar ve kullanım toplamları hiçbir ayar yapmadan görünür | A1 |
| Ö-02 | Canlı akış | Bağlı oturumların olayları saniyenin altında gecikmeyle akar | A2 |
| Ö-03 | Anlatıcı | Her olay Türkçe ya da İngilizce tek cümle olur; model çağrılmaz | A3 |
| Ö-04 | "Şu an" kartı | En son anlamlı cümle, etkinlik evresi, o adımın süresi, işi yapan (ana ajan ya da alt ajan) | A3 |
| Ö-05 | Oturum listesi | Her oturum bir durumla: çalışıyor, iznini bekliyor, sırası sende, arka planda, sessiz, hata, bitti | A2 |
| Ö-06 | Alt ajan ağacı | Alt ajanlar ana ajanın altında, durum ve süreleriyle | A3 |
| Ö-07 | Sayaçlar | Oturum ve proje için belirteç (girdi, çıktı, önbellek), maliyet, bağlam doluluğu | A2 |
| Ö-08 | Zaman çizelgesi ve özet | Oturumun turları ve adımları zaman ekseninde; oturum bitince "bu oturumda ne oldu" özeti | A3 |
| Ö-09 | Bildirimler | İzin bekliyor, bitti, hata, sınır yaklaşıyor, takılmış olabilir; tarayıcı ve işletim sistemi bildirimi | A3 |
| Ö-10 | Kipler ve sözlükçe | §3 | A3 |

### 4.2 Tahmin et

| No | Özellik | Davranış | Aşama |
| --- | --- | --- | --- |
| Ö-11 | Plan ve ilerleme | Plan dosyasından, plan kipinden ya da ajanın bildiriminden adım listesi; ağırlıklı yüzde | A4 |
| Ö-12 | Süre tahmini | Kalan etkin çalışma süresi, aralıkla; en az iki adım bitmeden tahmin verilmez | A4 |
| Ö-13 | Belirteç ve maliyet tahmini | Projenin kalan ve toplam belirteci, aralıkla | A4 |
| Ö-14 | Sınır tahmini | 5 saatlik ve haftalık pencere için "bu hızla ne zaman dolar, sıfırlanmadan önce mi" | A4 |
| Ö-15 | Bağlam tahmini | Bağlam penceresi kaç tur sonra özetlemeye gider | A4 |
| Ö-16 | Takılma belirtileri | Aynı komutun art arda hatası, aynı dosyanın tekrar tekrar düzenlenmesi, uzun sessizlik | A4 |

### 4.3 Gör

| No | Özellik | Davranış | Aşama |
| --- | --- | --- | --- |
| Ö-17 | Envanter ve katmanlar | Diller, çatılar, dosyaların katmanlara dağılımı, giriş noktaları, çalıştırma komutları | A5 |
| Ö-18 | Mimari harita ve canlı ısı | Katmanlar ve aralarındaki akış çizimi; ajanın dokunduğu öğeler parlar | A6 |
| Ö-19 | API merceği | Uç noktalar: yöntem, yol, işleyen dosya ve satır, kimlik denetimi var mı | A6 |
| Ö-20 | Veritabanı merceği | Tablolar, kolonlar, ilişkiler, satır güvenliği durumu; hangi dosyada tanımlı | A6 |
| Ö-21 | Model merceği | Yapay zekâ modellerinin çağrıldığı yerler, model adları, istem dosyaları | A6 |
| Ö-22 | Bağımlılık çizgesi ve etki | Hangi dosya hangisini içe aktarıyor; "bunu değiştirirsem neler etkilenir" | A5 |
| Ö-23 | Kütüphaneler | Her kütüphane ne işe yarar, sürümü, bilinen açığı var mı | A5 |
| Ö-24 | Ortam değişkenleri | Hangi ayar nerede okunuyor; örnek dosyada eksik olan hangisi | A5 |
| Ö-25 | Arayüz merceği | Arayüz çatısı, sayfalar, bileşenler, geliştirme komutu | A6 |
| Ö-26 | Test merceği | Test dosyaları ve sayıları; ajanın son koşusunun sonucu | A6 |
| Ö-27 | Güvenlik görünümü | Kanıtlı bulgular ve alınmış önlemler, alan alan | A7 |
| Ö-28 | Karne ve eksikler | Sekiz kategoride puan; her eksik için kanıt ve hazır görev metni | A7 |
| Ö-29 | Kod ve fark görüntüleyici | Salt okunur; oturumun değiştirdiği dosyalarda fark | A6 |

### 4.4 Yönlendir

| No | Özellik | Davranış | Aşama |
| --- | --- | --- | --- |
| Ö-30 | MCP: harita sorguları | Ajan depoyu taramadan "API nerede, bu dosyaya kim bağlı" sorar | A8 |
| Ö-31 | MCP: plan ve ilerleme bildirimi | Ajan planını ve adım durumlarını bildirir; kararlarını not düşer | A8 |
| Ö-32 | İzlenebilirlik sözleşmesi | Projenin talimat dosyasına onayla eklenen kısa bölüm; ajandan plan bildirmesini ve haritaya danışmasını ister | A8 |
| Ö-33 | Eksikleri ajana gönder | Karnedeki bir eksik ya da güvenlik bulgusu tek tıkla göreve dönüşür: kuyruk, pano, VS Code bağlantısı ya da mod ile iletilir | A7 (pano), A8 (kuyruk), A9 (mod) |
| Ö-34 | Ajanın sorusu | Ajan kullanıcıya soru sorar; soru Atölye'de ve bantta görünür | A8 |
| Ö-35 | Bant ve pano | Claude Code'un içinde tek satırlık durum ve ayrıntı bölmesi | A9 |
| Ö-36 | Emniyet kemeri | Riskli komut öncesinde düz dille açıklama; kullanıcı açarsa durdurma | A11 |
| Ö-37 | Bütçe freni | Belirteç ya da sınır eşiğinde uyarı; kullanıcı açarsa tur sonunda durdurma | A11 |
| Ö-38 | Kontrol noktaları | Belirli anlarda git başvurusu, karne ve ekran görüntüsü kaydı; ikisi arasında fark | A11 |
| Ö-39 | Raporlar | Oturum ve gün raporu; Markdown ve HTML dışa aktarım | A11 |

### 4.5 Göster

| No | Özellik | Davranış | Aşama |
| --- | --- | --- | --- |
| Ö-40 | Önizleme tezgâhı | Geliştirme sunucusu algılanır, onayla başlatılır; uygulama Seyir içinde, cihaz çerçeveleriyle görünür ve değişince yenilenir | A10 |
| Ö-41 | Görsel zaman tüneli | Kontrol noktalarında ekran görüntüsü; öncesi ve sonrası yan yana | A10 |
| Ö-42 | API deneme alanı | Haritadaki uç noktaya Seyir içinden istek gönderme | A10 |

### 4.6 Platform

| No | Özellik | Davranış | Aşama |
| --- | --- | --- | --- |
| Ö-43 | Kurulum sihirbazı | Bağlantı seviyesini yükseltir; yazacağı değişikliği fark olarak gösterir; tek adımda geri alır | A2, A3 |
| Ö-44 | Çoklu ajan | Codex CLI ve Gemini CLI oturumları aynı ekranlarda | A12 |
| Ö-45 | Masaüstü uygulaması | Kurulum dosyası, sistem tepsisi, yerel bildirim | A13 |
| Ö-46 | İzlenebilir proje başlatıcı | Boş klasöre plan dosyası, ilerleme dosyası ve sözleşme bölümü içeren iskelet kurar | A8 |

## 5. Bir günün akışı

**Kod bilmeyen kullanıcı, ilk gün.** Seyir'i kurar ve açar. Hiçbir ayar yapmadan geçmiş oturumları ve projeleri görür (Ö-01). Sihirbaz "canlı izlemek ister misin" diye sorar; yazılacak ayarı gösterir, kullanıcı onaylar (Ö-43). Claude Code'da bir istek yazar. Atölye'de "Kodu okuyor", "Veritabanı değişikliği yazıyor", "Testleri çalıştırıyor" cümleleri akar (Ö-03). Ajan izin isteyince bildirim gelir: "Devam etmek için iznini bekliyor" (Ö-09). Tur bitince: "Bu turu bitirdi, sıra sende".

**Aynı kullanıcı, uzun bir iş.** Proje bir plan dosyasıyla yürüyor. İlerleme kartı "14 adımın 5'i bitti, kalan etkin süre yaklaşık 1 sa 50 dk – 2 sa 40 dk" der (Ö-12). Yakıt kartı "bu hızla 5 saatlik sınır 40 dk sonra dolar; sıfırlanmaya 1 sa 20 dk var" diye uyarır (Ö-14). Kullanıcı işi bölmeye karar verir.

**Geliştirici.** Haritayı açar; API merceğinde 23 uçtan 4'ünde kimlik denetimi görünmüyor (Ö-19, Ö-27). Birini seçer, "ajana gönder" der; görev Claude Code'un istem kutusuna düşer (Ö-33). Ajan MCP ile haritaya bakar, ilgili dosyaları bulur, düzeltir ve adımı bitti diye bildirir (Ö-30, Ö-31).

## 6. Bağlantı seviyeleri

Kullanıcı ne kadar izin verirse ürün o kadar görür. Her seviye bir öncekini içerir. Seviye yükseltmek sihirbazla, indirmek tek tuşla olur (İ-03).

| Seviye | Ad | Seyir ne yapar | Kullanıcının makinesinde ne değişir | Kazanılan |
| --- | --- | --- | --- | --- |
| 0 | Yalnız oku | Kayıt dosyalarını ve proje klasörünü okur | Hiçbir şey | Geçmiş, toplam kullanım, harita, karne. Canlı akış yok |
| 1 | Canlı izle | Kancaları ve telemetriyi alır | `~/.claude/settings.json`: `hooks` ve `env` girdileri (docs/06 §7) | Canlı akış, anlatım, kesin kullanım, bildirimler, tahminler |
| 2 | Ajanla konuş | MCP sunucusunu ajana tanıtır | Kullanıcı ya da proje kapsamında MCP kaydı; isteğe bağlı sözleşme bölümü | Harita sorguları, plan bildirimi, görev kuyruğu, ajanın sorusu |
| 3 | Oturumun içinde | Eklentiyi ve modu kurar | Claude Code eklentisi | Bant ve pano, sınır yüzdesi (VS Code paneli dahil), görevin doğrudan iletimi, emniyet kemeri |

Seviye 1'de sınır yüzdesi yalnız terminalde ve durum satırı sarmalayıcısı kuruluysa gelir (docs/06 §4); VS Code panelinde ancak seviye 3'te gelir. Arayüz hangi verinin neden eksik olduğunu ve nasıl açılacağını söyler; boş bir sayaç göstermez.

## 7. Tasarım kuralları

1. **Önce cümle, sonra sayı.** Her kartın başında bir cümle vardır; sayı onu destekler.
2. **Her sayı kaynağını taşır.** Ölçüm, tahmin ya da bilinmiyor; tahminin dayanağı bir dokunuş uzakta.
3. **Boş durum bir yol gösterir.** "Plan bulunamadı" yerine "Plan yok. Ajandan plan çıkarmasını iste" ve hazır istek metni.
4. **Kırmızı azdır.** Risk tonu yalnız geri alınamayan işler ve gerçek hatalar içindir.
5. **Dikkat tek yerde toplanır.** Kullanıcının bir şey yapmasını gerektiren her şey "Dikkat" şeridindedir; başka yerde aranmaz.
6. **Hiçbir şey kendiliğinden ajana gitmez.** Görev göndermek, sözleşme eklemek, komut durdurmak kullanıcının açık eylemidir.
