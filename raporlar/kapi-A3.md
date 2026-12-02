# Kapı raporu · A3

## 1. Özet

**Koşullu geçti.**

- Kapı komutu temiz ağaçta geçti: `020b4a1`, işlenmemiş dosya 0. Bu kapının bütün grupları yeşil: BRM-KOMUT, BRM-ANLATICI, BRM-DIL, ALT-ANLATICI, ENT-AKIS (uyarılar), U2U-IZLE, U2U-KURULUM, U2U-DIL, ERS-ARAYUZ, GUV-XSS, PRF-ARAYUZ.
- Dört denetçi çalıştı. Bulguların hepsi bu kapıda düzeltildi; ertelenen yok.
- Hüküm koşullu, çünkü planın istediği bir adım yapılmadı: Enes'in gerçek bir oturumu Atölye'den izlemesi (docs/23 §2).
- A2'den kalan CNL-CC canlı testi de çalıştırılmadı (karar 0003).

<!-- gate:auto:start -->
Komutun hükmü: **geçti** · aşama A3 · HEAD 020b4a1 · işlenmemiş dosya 0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 148 ms |
| tsc tsconfig.json | geçti | 293 ms |
| tsc packages/adapters/tsconfig.json | geçti | 226 ms |
| tsc packages/core/tsconfig.json | geçti | 233 ms |
| tsc packages/engine/tsconfig.json | geçti | 307 ms |
| tsc packages/mapper/tsconfig.json | geçti | 86 ms |
| tsc apps/cli/tsconfig.json | geçti | 275 ms |
| tsc apps/web/e2e/tsconfig.json | geçti | 228 ms |
| tsc apps/web/tsconfig.json | geçti | 273 ms |
| dependency-cruiser | geçti | 549 ms |
| unit tests (core, adapters, architecture) | geçti | 674 ms |
| vitest (50 files) | geçti | 63351 ms |
| playwright (6 files) | geçti | 175601 ms |

## 3. Test grupları

| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |
| --- | --- | --- | --- | --- | --- | --- |
| BRM-MIMARI | 3 | 18 | 18 | 0 | 0 |  |
| **BRM-DIL** | 3 | 23 | 23 | 0 | 0 |  |
| BRM-OLAY | 3 | 53 | 53 | 0 | 0 |  |
| BRM-SIR | 3 | 113 | 113 | 0 | 0 |  |
| BRM-KANCA | 4 | 52 | 52 | 0 | 0 |  |
| BRM-OTEL | 2 | 14 | 14 | 0 | 0 |  |
| BRM-KAYIT | 4 | 27 | 27 | 0 | 0 |  |
| ENT-DEPO | 2 | 51 | 51 | 0 | 0 |  |
| ENT-ALICI | 2 | 37 | 37 | 0 | 0 |  |
| BRM-OTURUM | 3 | 149 | 149 | 0 | 0 |  |
| BRM-KULLANIM | 2 | 17 | 17 | 0 | 0 |  |
| ENT-API | 5 | 32 | 32 | 0 | 0 |  |
| **ENT-AKIS** | 4 | 35 | 35 | 0 | 0 |  |
| ENT-KURULUM | 4 | 47 | 47 | 0 | 0 |  |
| GUV-YEREL | 9 | 70 | 70 | 0 | 0 |  |
| GUV-SIR | 3 | 14 | 14 | 0 | 0 |  |
| TKR-OYNAT | 4 | 17 | 17 | 0 | 0 |  |
| PRF-ALIM | 1 | 1 | 1 | 0 | 0 |  |
| CNL-CC | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| **BRM-KOMUT** | 4 | 114 | 114 | 0 | 0 |  |
| **BRM-ANLATICI** | 3 | 118 | 118 | 0 | 0 |  |
| **ALT-ANLATICI** | 1 | 6 | 6 | 0 | 0 |  |
| **U2U-IZLE** | 1 | 7 | 7 | 0 | 0 |  |
| **U2U-KURULUM** | 1 | 7 | 7 | 0 | 0 |  |
| **U2U-DIL** | 1 | 5 | 5 | 0 | 0 |  |
| **ERS-ARAYUZ** | 1 | 3 | 3 | 0 | 0 |  |
| **GUV-XSS** | 1 | 2 | 2 | 0 | 0 |  |
| **PRF-ARAYUZ** | 1 | 1 | 1 | 0 | 0 |  |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- Bu kapıda canlı test yok.

## 5. Eşikler

- ALT-ANLATICI: flows 6, lines 86, matched 86
- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 4, processingMaxMs 34.5, streamSamples 572, streamP95Ms 156, streamMaxMs 173
- PRF-ARAYUZ: lines 5051, coldOpenMs 178, burstMessages 6, burstBytes 53939, burstLargestBytes 23066, firstPageLines 2020, firstDrawMs 129, scrollP95Ms 25, scrollMaxMs 33, liveLines 101, sockets 1, map A6
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Denetçiler: `guvenlik-denetcisi` (G), `test-denetcisi` (T), `plan-uyum-denetcisi` (P), `sade-dil-denetcisi` (D). Bütün bulgular `020b4a1` ile düzeltildi; ayrıntılar karar 0018'de (madde numaraları "m." ile). Plan uyumu, sade dil ve testin bazı bulguları tabloda numarasız, konusuyla yazıldı.

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| G1 | Gösterinin oturumları kişinin sınır ölçümlerine ve kanal zamanlarına karışıyordu | Gösteri oturumları ayrı tutulur (m.12) |
| G2 | Çok uzun bir yol ya da Makefile satırı anlatımı yavaşlatabilirdi | 1024 ve 4096 karakter sınırları; 100 ms bütçeli süre testleri (m.13) |
| G3 | Çok uzun bir hassas dosya yolu olaydan düşüyordu; uyarı da çıkmıyordu | Yol, sonu korunarak kısaltılır (m.14) |
| G4 | `doctor --rebuild` sürerken motor başlayabiliyordu | Yeniden yazma motorun kilidini tutar (m.15) |
| T1 | Beklenen dosyalarındaki metin değişiklikleri notlarda yoktu | `fixtures/replays/expected/NOTLAR.md` |
| T2 | "Yalnız değişiklikler" süzgeci anahtar anahtar sınanmıyordu; önek kalıbı yanlış satırları alıyordu | `isChangeLine`, iki listeli test (m.8) |
| T3 | PRF-ARAYUZ ilk açılışı ölçmüyordu ve kaydırma kutusunun taştığını denetlemiyordu; ölçüm öbür tarayıcı testleriyle yan yana koşuyordu | Soğuk açılış eşiği, taşma denetimi; ölçüm testleri tek işçiyle (m.18, m.19) |
| T4 | Canlı patlamanın ileti sayısı ve boyu ölçülmüyordu; karar 0017 "200 ileti" diyordu | Artık ölçülüyor (§5). İlk ölçüm 55.147 baytlık bir ileti buldu; akış düzeltildi (m.16). 0017 madde 8 düzeltildi |
| T5 | GUV-SIR arayüz testi, sırrın yerine gizleme işaretinin geldiğini göstermiyordu | «gizli» işaretli metinler aranır |
| T7 | Aynı anda iki içe aktarma sınanmıyordu | Biri okur, öbürü 409 alır; üçüncü içe aktarma hiçbir şeyi yeniden yazmaz |
| T8 | Dosya rolleri yalnız eşleşen örneklerle sınanıyordu | Her rol için ona benzeyen ama düşmeyen bir yol (m.9) |
| T9 | Uyarıların zaman kuralları ve tarayıcı bildirimleri gerçek motorla sınanmıyordu | `alert-sweep.test.ts`: U-01 sessiz yineleme, U-10, U-02; bildirim sayacıyla uçtan uca test |
| T10 | Uçtan uca testlerdeki beklenen metinler elle yazılmamıştı | Uzman satırları, tablo tarihli maliyet ve kurulum nedenleri elle yazıldı |
| T11 | Kapı, temiz olmayan ağaçta da "geçti" diyebiliyordu | Hüküm "koşullu" olur; rapor commit'i ve farklı dosya sayısını yazar (m.20) |
| T12 | `--print-feed` çıktısı beklenenlerle karşılaştırılmıyordu | Üç akış × iki dil, motor çalışmadan |
| T | Uyarı testleri beklenen süreleri test edilen koddaki sabitlerden alıyordu | Süreler testte elle yazıldı (5 dk, 60 sn) |
| P2 | Son turu hata ile biten oturum kapanınca özet hatayı söylemiyordu | Özet "Dikkat: oturum hata ile durdu." der (m.4) |
| P | docs/08 §3–§5 kodun gerisinde kalmıştı: komut tablosu, başarısızlık satırları, birleştirme, aynı sinyal | Belge koda göre yazıldı (m.1–m.7) |
| P | Sade kipte sözlükçe terimleri açıklanmıyordu (docs/08 §6) | İşaret ve açıklama; U2U-DIL testi (m.10) |
| P | Bitmiş oturumdan açık oturuma gitmenin yolu yoktu; durum satırı kurulumdan sonra eklenemiyordu | Bitmiş oturum bunu yazar ve açık oturuma götürür; durum satırı aynı sihirbazda sonradan eklenir |
| P | İlerleme kartı, A3 plan okumadığı hâlde "Ajandan plan çıkarmasını iste" diyordu | Geçici metin: "İlerleme takibi bir sonraki sürümde gelecek"; kart A4.7'de |
| D8 | Birleşen satır, dosya sayısıyla çağrı sayısını karıştırıyordu | "(2 dosya, 3 kez)" (m.1) |
| D | Durma nedenleri, test başarısızlığı, özet satırları ve "Sına" adımının nedenleri yeni başlayana kapalıydı | Katalog metinleri yeniden yazıldı (m.2, m.3, m.5) |

## 7. Doğrulananlar

- **Komutlar:**
  - `node tools/check.ts`: bütün adımlar geçti.
  - Bütün birim testleri: A4'ün ilk dosyaları ağaçtayken 53 dosya, 1087 test geçti.
  - Kapı A4 dosyaları olmadan koştu (50 dosya) ve geçti.
- **Uçtan uca iki tam koşu:** ikisinde de öbür testlerin 24'ü (yaklaşık 2,2 dk) ve tek işçiyle koşan ölçüm testi (yaklaşık 1,3 dk) geçti. Kapının kendi koşusu üçüncüsüdür.
- **T4 düzeltmesi:** geç gelen abone testi, düzeltme geri alınınca kaldı, düzeltmeyle geçti. PRF-ARAYUZ'da canlı patlama 6 ileti, toplam 53.939 bayt; en büyük ileti 23.066 bayt, eşik 40 KB.
- **Canlı önbellek yarışı:**
  - Nasıl bulundu: uyarı ucunda 4 uyarı vardı, sayfanın önbelleğinde 2.
  - Neden: TanStack Query'nin `fetch()` kodu, veri yokken süren ilk okumayı yenilemede iptal etmiyor (node_modules'ta okundu).
  - Sonuç: düzeltmeden sonra bildirim ve bitmiş oturum testleri iki tam koşuda da geçti.
- **PRF-ARAYUZ:** soğuk açılış 178 ms (eşik 1.500 ms); yeniden yükleme sonrası ilk çizim 129 ms; kaydırmada p95 25 ms, en uzun 33 ms.

## 8. Sapmalar ve açık sorular

- Bu kapının kararları karar 0018'de. Karar 0017 madde 8 düzeltildi: ileti sayısı ölçülmemişti.
- Hüküm koşullu. Enes'in gerçek bir oturumu Atölye'den izlemesi (docs/23 §2) yapılmadı. A2'den kalan CNL-CC canlı testi çalıştırılmadı.
- A4'ün ilk iki işi kapıdan önce yazılmıştı: A4.1 plan ayrıştırıcı, A4.3 tahmin işlevleri. Kapı bu dosyaları dışarıda bırakarak temiz ağaçta koştu; dosyalar A4'te commit'lenecek.
- PRF-ARAYUZ'un harita yarısı A6'da gelecek, rahatsız etme saatleri A4.6'da (karar 0016).
- Açık soru yok.

## 9. Enes'in deneyeceği şey

1. **Başlat:** depoda `pnpm seyir setup` çalıştır. Gösterilen farkı okuyup onayla; gerçek ayar dosyana yalnız sen yazarsın. Sonra `pnpm seyir start` çalıştır. Atölye açılır; açılmazsa komutun yazdığı bağlantıyı kullan (5 dakika geçerli).
2. **Gerçek bir oturumu izle (docs/23 §2):** yeni bir terminalde Claude Code'a küçük bir iş ver, örneğin bir işlev ve onun testini yazdır. Atölye'de şunlara bak:
   - "Şu an" kartı yalnız ajan çalışırken görünüyor mu?
   - Akış "Kodu okuyor (N dosya)" gibi satırlarla ilerliyor mu?
   - Sade kipte işaretli bir terimin üzerine gelince açıklaması açılıyor mu?
   - "Yalnız değişiklikler" süzgeci yalnız yazma ve kaydetme satırlarını bırakıyor mu?
3. **Uyarılar:** Claude Code izin sorduğunda Dikkat şeridinde "İznini bekliyor" çıkmalı, izin verince kapanmalı. Üst çubuktaki zil menüsünden masaüstü bildirimlerine izin verdiysen bir bildirim de gelmeli. Sonra oturumu kapat ve Geçmiş'te o oturumu seç: özet "Bu oturumda …" diye başlamalı.
