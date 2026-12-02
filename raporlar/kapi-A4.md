# Kapı raporu · A4

## 1. Özet

**Koşullu geçti.**

- Kapı komutu temiz ağaçta geçti: `2ffb75d`, işlenmemiş dosya 0. Bu kapının bütün grupları yeşil: BRM-PLAN, BRM-TAHMIN, BRM-TAKILMA, ALT-TAHMIN, ENT-AKIS (U-04…U-07). Önceki aşamaların grupları da yeşil.
- Üç denetçi çalıştı: güvenlik, test ve sade dil. Bulguların hepsi bu kapıda düzeltildi; ertelenen yok. A2'den bu kapıya bırakılan P6, P11, T13 ve T14 de kapandı.
- Hüküm koşullu, çünkü CNL-CC canlı testinin sınır ölçümü adımı çalıştırılmadı (karar 0003). Sürücüyle kuru koşu da yapılmadı.
- ALT-TAHMIN elle kurulmuş bir akışla geçti: yöntem sınandı, isabet ölçülmedi (§7).

<!-- gate:auto:start -->
Komutun hükmü: **koşullu (canlı testler çalıştırılmadı)** · aşama A4 · HEAD 2ffb75d · işlenmemiş dosya 0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 171 ms |
| tsc tsconfig.json | geçti | 310 ms |
| tsc packages/adapters/tsconfig.json | geçti | 236 ms |
| tsc packages/core/tsconfig.json | geçti | 260 ms |
| tsc packages/engine/tsconfig.json | geçti | 341 ms |
| tsc packages/mapper/tsconfig.json | geçti | 92 ms |
| tsc apps/cli/tsconfig.json | geçti | 283 ms |
| tsc apps/web/e2e/tsconfig.json | geçti | 275 ms |
| tsc apps/web/tsconfig.json | geçti | 316 ms |
| dependency-cruiser | geçti | 621 ms |
| unit tests (core, adapters, architecture) | geçti | 971 ms |
| vitest (69 files) | geçti | 63739 ms |
| playwright (6 files) | geçti | 94997 ms |

## 3. Test grupları

| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |
| --- | --- | --- | --- | --- | --- | --- |
| BRM-MIMARI | 3 | 18 | 18 | 0 | 0 |  |
| BRM-DIL | 3 | 23 | 23 | 0 | 0 |  |
| BRM-OLAY | 3 | 53 | 53 | 0 | 0 |  |
| BRM-SIR | 3 | 113 | 113 | 0 | 0 |  |
| BRM-KANCA | 4 | 54 | 54 | 0 | 0 |  |
| BRM-OTEL | 2 | 14 | 14 | 0 | 0 |  |
| BRM-KAYIT | 4 | 28 | 28 | 0 | 0 |  |
| ENT-DEPO | 2 | 53 | 53 | 0 | 0 |  |
| ENT-ALICI | 2 | 38 | 38 | 0 | 0 |  |
| BRM-OTURUM | 3 | 149 | 149 | 0 | 0 |  |
| BRM-KULLANIM | 3 | 24 | 24 | 0 | 0 |  |
| ENT-API | 10 | 49 | 49 | 0 | 0 |  |
| **ENT-AKIS** | 7 | 55 | 55 | 0 | 0 |  |
| ENT-KURULUM | 4 | 48 | 48 | 0 | 0 |  |
| GUV-YEREL | 10 | 75 | 75 | 0 | 0 |  |
| GUV-SIR | 3 | 14 | 14 | 0 | 0 |  |
| TKR-OYNAT | 4 | 17 | 17 | 0 | 0 |  |
| PRF-ALIM | 1 | 1 | 1 | 0 | 0 |  |
| **CNL-CC** | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| BRM-KOMUT | 4 | 114 | 114 | 0 | 0 |  |
| BRM-ANLATICI | 3 | 118 | 118 | 0 | 0 |  |
| ALT-ANLATICI | 1 | 6 | 6 | 0 | 0 |  |
| U2U-IZLE | 1 | 14 | 14 | 0 | 0 |  |
| U2U-KURULUM | 1 | 7 | 7 | 0 | 0 |  |
| U2U-DIL | 1 | 5 | 5 | 0 | 0 |  |
| ERS-ARAYUZ | 1 | 3 | 3 | 0 | 0 |  |
| GUV-XSS | 1 | 2 | 2 | 0 | 0 |  |
| PRF-ARAYUZ | 1 | 1 | 1 | 0 | 0 |  |
| **BRM-PLAN** | 4 | 89 | 89 | 0 | 0 |  |
| **BRM-TAHMIN** | 8 | 82 | 82 | 0 | 0 |  |
| **BRM-TAKILMA** | 1 | 16 | 16 | 0 | 0 |  |
| **ALT-TAHMIN** | 1 | 2 | 2 | 0 | 0 |  |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- CNL-CC: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)

## 5. Eşikler

- ALT-TAHMIN: forecasts 8, inRange 6, share 0.75, open 1, deviations 0 / 0.2857 / 0.1 / 0.1667 / 0.3125 / 0.2 / 0.0667 / 0.1667
- ALT-ANLATICI: flows 6, lines 86, matched 86
- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 4.4, processingMaxMs 26.9, streamSamples 572, streamP95Ms 157, streamMaxMs 175
- PRF-ARAYUZ: lines 5051, coldOpenMs 148, burstMessages 6, burstBytes 46302, burstLargestBytes 23066, firstPageLines 2020, firstDrawMs 159, scrollP95Ms 21, scrollMaxMs 25, liveLines 101, sockets 1, map A6
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Denetçiler: `guvenlik-denetcisi` (G), `test-denetcisi` (T), `sade-dil-denetcisi` (D). Bütün bulgular `2ffb75d` ile düzeltildi; ayrıntılar karar 0020'de (madde numaraları "m." ile). Sade dilin on altı bulgusu (D1–D16) konularına göre toplandı. Güvenlik denetçisinin numarasız notları "G" satırlarında.

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| G1 | Plan ayrıştırıcının düzenli ifadeleri uzun ve kötü niyetle kurulmuş bir satırda geri izlemeye düşebilirdi. Kanca alıcısı plan kipinin planını da aynı ayrıştırıcıyla okuyor | Satırın ilk 4096 karakteri okunur; bağlantı temizleyici metni bir kez geçer. On bir kötü biçim ve kanca alıcısı için bir saniyelik süre testleri var (m.12) |
| G2 | Plan dosyasının yolundaki klasör bağlantısı (junction) izleniyordu | Yoldaki her klasör denetlenir; okumadan hemen önce bir kez daha (m.13) |
| G3 | Başlık süzgeçten önce kesiliyordu; kesilen bir sırrın parçası başlıkta kalabilirdi | Önce süzgeç, sonra kesme (m.14) |
| G4 | Kurulum başka bir yola taşınınca durum satırı eski yolu gösteriyordu; hiçbir şey uyarmıyordu | Bizim yazdığımız komut yeni yola taşınır, sarmalanan komut kalır; `status` uyarır (m.15) |
| G | Plan ve isabet uçları yerel güvenlik testinin uç listesinde yoktu | GUV-YEREL listesine eklendi: belirteç, `Host` ve `Origin` denetimi bu iki uçta da sınanıyor |
| G | `forecast_check` ve `limit_sample` saklama tablosunda yoktu | docs/20 §5'e yazıldı. Silme ucu yazılırken iki tablo da silinecek (m.19; ILERLEME §7) |
| T1 | U-04, hız düşüp yeniden artınca aynı pencerede ikinci kez, sesli açılıyordu | Pencere başına bir kez söylenir, sıfırlanana kadar açık kalır (m.16) |
| T2, T11 | ALT-TAHMIN elle kurulmuş bir akışla koşuyor; rapor isabetin ölçüldüğünü ima etmemeli | §7'de "yöntem sınandı, isabet ölçülmedi" yazılı; gerçek kayıtla ölçüm ILERLEME §7'de |
| T3–T5 | Takılma işaretinin sınırları sınanmıyordu: önce geçen bir koşu, dört koşu, çıkışı temiz ama özeti başarısızlık sayan koşu | Üç test (m.18) |
| T6 | Sonradan eklenen adımın süresi sınanmıyordu | 20. dakikada eklenip 25. dakikada biten adım 5 dakika alır, 15 değil |
| T7 | Belge "%80'i geçti" diyor, kod %80'de açıyordu. U-06 ise "%85'in üstü" ile çalışıyordu | Eşiklere varmak yeter; U-06 artık %85'te açılır (m.17) |
| T8 | Sessiz saatlerin birim testi yoktu; tarayıcı testi gerçek saate bağlıydı | `isQuiet` birim testi; tarayıcı testi sabit saatle (23:30, gece yarısını aşan aralık) |
| T9 | Düşen seri ve aynı anda alınan ölçümler sınanmıyordu | Elle hesaplanmış üç durum; ikisi aynı anda olan üç ölçümde dolma 169 dakika sonra |
| T10 | A4'ün yeni şemalarının ret testleri yoktu | `api/a4.test.ts`: her şemaya geçen bir gövde ve her biri bir kuralı bozan gövdeler |
| D | Sınırın dolma anı tahmin olduğu belli olmadan yazılıyordu | "~" ve noktalı alt çizgi; "→ bu hızla ~… sonra dolar", "dolma aralığı", "bu hızla yeter" (m.7) |
| D | 24 saat ve üstü saatle yazılıyordu | Gün ile: "3 gün 4 sa" (m.6) |
| D | "Tur" hem konuşma turu hem testin yeniden koşulması için kullanılıyordu | Testler "deneme" ile sayılır: "Testler 4 denemedir düzelmiyor" (m.5) |
| D | Abonelikte saatlik tutar ödenen para gibi okunuyordu; sınırın bütün cihazları kapsadığı yazmıyordu | "aboneliğin dışında olsaydı saatte ~1,08 $"; "Bu bilgisayardaki ve başka cihazlardaki bütün kullanımın dahil" (m.8) |
| D | Plan kipinde "tahmin veremem" deniyor, ne yapılacağı söylenmiyordu; kopyalama olmayınca sayfa sessiz kalıyordu | Hazır istek ve "Kopyalanamadı; metni seçip kendin kopyala" (m.9) |
| D | "Etkin çalışma" ve hızın dayanağı yeni başlayana kapalıydı | Üzerine gelince açıklama; "son 10 dk içindeki N model çağrısına göre" (m.10) |
| D | Uyarı satırında terimler açıklanmıyor, uzun komut kesiliyordu | Sözlük işaretleri; komut alt satıra geçer (m.11) |
| D | İsabet kartının açıklamaları, "önceki adımlar", "engellendi", bağlam ve sessiz saat cümleleri | Katalogda yeniden yazıldı; iki dilde aynı anahtarlar |

A2'den bu kapıya ertelenenler:

| Bulgu | Konu | Nasıl kapandı |
| --- | --- | --- |
| P6 | Fiyatların `config.json` ile ezilmesi | `prices` bloğu: satır aynı önekli satırın yerine geçer, maliyet bloğun tarihini taşır, bozuk blok yok sayılır (m.1; docs/07 §5) |
| T13 | Bir saatlik önbellek yazma fiyatı | Kayıt dosyası süreyi verirse bir saatlik yazım kendi fiyatıyla (m.2) |
| P11 | Dış istek olmadığını sınayan ağ testi | `network.test.ts`: geri döngü dışına bağlantı ve ad sorgusu yok; sahte ağın çalıştığı önce gösterilir (m.3) |
| T14 | Kapsama | Ara ölçüm §7'de; son ölçüt A13 (m.4) |

## 7. Doğrulananlar

- **Komutlar (`2ffb75d` öncesi, aynı kod):**
  - `node tools/check.ts`: bütün adımlar geçti.
  - Bütün birim testleri: 69 dosya, 1253 test geçti.
  - Uçtan uca tam koşu: 31 test (1,4 dk) ve tek işçiyle koşan ölçüm testi geçti.
  - Değişen tarayıcı testleri ikişer kez, plan kipi testi üç kez koşuldu; hepsi geçti.
- **Kapı:** `node tools/gate.ts A4` temiz ağaçta (`2ffb75d`) koştu: biome, tür denetimleri, bağımlılık denetimi, 69 vitest dosyası (63,7 sn) ve 6 Playwright dosyası (95,0 sn) geçti. Hüküm koşullu
- **Kapsama (T14, birim takımı, satır, v8):**

  | Paket | Ölçülen | Hedef (docs/19 §10, A13) |
  | --- | --- | --- |
  | `core` | %99,6 (1989/1997) | %95 |
  | `adapters` | %98,5 (584/593) | %90 |
  | `engine` | %97,3 (2312/2376) | %80 |
  | `apps/cli` | %80,9 (386/477) | — |
  | `apps/web` | %3,9 (35/888) | %60 (bileşen mantığı) |
  | `mapper` | kod yok (A5) | %85 |

  `apps/web` bileşenleri uçtan uca testlerde sınanıyor; birim testi yalnız `store.ts`'de. Hedef A13'ün ölçütü; ILERLEME §7'ye yazıldı.
- **ALT-TAHMIN:** el ile kurulmuş `tahmin-gorevler` akışında sekiz tahminden altısı aralıkta (0,75). Bu, ölçme yönteminin çalıştığını gösterir. Gerçek bir oturumun adım süreleri ve sınır ölçümleri olmadığı için tahminlerin isabeti ölçülmedi.
- **G1:** kötü niyetle kurulmuş on bir plan biçiminin her biri bir saniyeden kısa sürede ayrıştı. Kanca alıcısı 128 satırlık geri izleme planına bir saniye içinde 204 döndü.
- **T1:** U-04 için elle yazılmış okuma dizisi: hız düşünce uyarı açık kaldı; hız yeniden artınca, kapatılmış olsa da olmasa da, yeni uyarı açılmadı; yüzde 62'den 3'e düşünce sıfırlanma sayıldı ve yeni pencere konuştu.

## 8. Sapmalar ve açık sorular

- Bu kapının kararları karar 0020'de. A4 işlerinin kararları karar 0019'da. Karar 0013'e A4 eki yazıldı.
- Hüküm koşullu:
  - CNL-CC'nin sınır ölçümü adımı yazıldı ama çalıştırılmadı (karar 0003).
  - Sürücüyle kuru koşu da yapılmadı. Otomatik izin denetimi, sürücünün kurulum komutunu geçici klasörde de olsa çalıştırmasına izin vermedi; denetim aşılmadı (karar 0013 eki).
  - A3'ten kalan gerçek oturum gözlemi (docs/23 §2) de Enes'te.
- PLAN "T1 teslimi: Kapıdan sonra dur" diyor. Enes'in talimatıyla iş A5'e geçer; DK1 "Bekliyor" kalır. S1–S3 hazırlığı §9'da.
- `apps/web` birim kapsaması hedefin çok altında (§7). Ölçüt A13'ündür.
- Açık soru yok.

## 9. Enes'in deneyeceği şey

1. **Kur ve başlat:** depoda `pnpm seyir setup --status-line` çalıştır. Gösterilen farkı okuyup onayla; gerçek ayar dosyana yalnız sen yazarsın. Sonra `pnpm seyir start` çalıştır.
2. **Gerçek bir işin ilerlemesi:** Claude Code'a üç dört adımlı bir iş ver. Atölye'deki ilerleme kartında "Hazır isteği kopyala" düğmesine bas ve metni Claude Code'a yapıştır. Ajan adımları PLAN.md'ye "- [ ]" satırları olarak yazmalı. Kartta şunlara bak:
   - Adım sayısı ve yüzde ilerliyor mu?
   - "Kalan: yaklaşık …" ve "(etkin çalışma; biten N adıma göre)" çıkıyor mu?
   - Plan kipinde bir plan onayladıysan kart "süre tahmini veremem" deyip hazır isteği gösteriyor mu?
3. **Sınır ve canlı test:**
   - Yakıt kartında beş saatlik pencerenin yüzdesini ve "→ bu hızla ~… sonra dolar" cümlesini Claude Code'daki `/usage` ile karşılaştır.
   - Sonra `pnpm test:live` ile CNL-CC'yi koş. Bu rapora yalnız sondaki sonuç tablosunu yapıştır; başka çıktı yapıştırma.

DK1 hazırlığı: beş soru testinin T1 bölümü (docs/23 §3). Gerçek bir işle, ajan çalışırken doldurulur.

| Soru | Nasıl denetlersin | Seyir'de nereye bakılır | Kabul | Sonuç |
| --- | --- | --- | --- | --- |
| S1 Şu an ne yapıyor? | Rastgele 10 anda Atölye'deki cümleyi oku, sonra Claude Code'a bak | "Şu an" kartı ve akış | 10 andan en az 9'u doğru | |
| S2 Ne kadar kaldı? | İşin başında ve ortasında tahmini yaz; bitince gerçek süreyle karşılaştır | İlerleme kartı: "Kalan: yaklaşık …" ve dayanağı | Gerçek süre aralıkta ya da en çok %30 dışında | |
| S3 Sınır ne zaman dolar? | Tahmini yaz; `/usage` ile ve gerçekleşenle karşılaştır | Yakıt kartı: pencere çubuğu, "→ bu hızla ~… sonra dolar", "dolma aralığı" | Sapma 15 dakikadan az | |
