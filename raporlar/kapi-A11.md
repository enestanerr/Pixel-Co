# Kapı raporu · A11

## 1. Özet

**Koşullu geçti.**

- **Kapı komutu:** temiz ağaçta koşuldu (`e91f961`, işlenmemiş dosya 0) ve "koşullu" çıktı: bütün gruplar yeşil; CNL-CC, CNL-MCP ve CNL-MOD yazıldı, çalıştırılmadı. Bu kapının grupları:

  | Grup | Test |
  | --- | --- |
  | BRM-KORUMA | 201 |
  | ENT-ALICI | 89 |
  | ENT-DEPO | 88 |
  | BRM-KULLANIM | 83 |
  | GUV-SIR | 75 |
  | ALT-ANLATICI | 18 |

- **Denetçiler:** dört denetçi 78 bulgu verdi. Güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyenlerin hepsi bu kapıda düzeltildi (karar 0031 ek 10–24). Güvenliği etkilemeyen üç madde ertelendi (ILERLEME §7). Ajanın belirteçle "izin ver" ve "bu kez devam" uçlarını kendisi çağırabilmesi Enes'e açık soru olarak gitti (ILERLEME §3, soru 7).
- **Canlı deneme:** emniyet kemerinin gerçek Claude Code oturumunda "Sor" ve "Durdur" düzeyleri ile bütçe freninin durdurması Enes'te (§9). Ö-36 ve Ö-37 bu yüzden kısmi.
<!-- gate:auto:start -->
Komutun hükmü: **koşullu (canlı testler çalıştırılmadı)** · aşama A11 · HEAD e91f961 · işlenmemiş dosya 0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 314 ms |
| tsc tsconfig.json | geçti | 540 ms |
| tsc packages/adapters/tsconfig.json | geçti | 298 ms |
| tsc packages/core/tsconfig.json | geçti | 341 ms |
| tsc packages/engine/tsconfig.json | geçti | 695 ms |
| tsc packages/mapper/tsconfig.json | geçti | 398 ms |
| tsc apps/cli/tsconfig.json | geçti | 597 ms |
| tsc apps/web/e2e/tsconfig.json | geçti | 322 ms |
| tsc apps/web/tsconfig.json | geçti | 519 ms |
| tsc plugin/tsconfig.json | geçti | 260 ms |
| dependency-cruiser | geçti | 1238 ms |
| unit tests (core, adapters, architecture) | geçti | 1432 ms |
| vitest (188 files) | geçti | 76476 ms |
| playwright (10 files) | geçti | 204258 ms |

## 3. Test grupları

| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |
| --- | --- | --- | --- | --- | --- | --- |
| BRM-MIMARI | 3 | 18 | 18 | 0 | 0 |  |
| BRM-DIL | 3 | 26 | 26 | 0 | 0 |  |
| BRM-OLAY | 3 | 53 | 53 | 0 | 0 |  |
| BRM-SIR | 3 | 145 | 145 | 0 | 0 |  |
| BRM-KANCA | 5 | 67 | 67 | 0 | 0 |  |
| BRM-OTEL | 2 | 14 | 14 | 0 | 0 |  |
| BRM-KAYIT | 4 | 28 | 28 | 0 | 0 |  |
| **ENT-DEPO** | 7 | 88 | 88 | 0 | 0 |  |
| **ENT-ALICI** | 5 | 89 | 89 | 0 | 0 |  |
| BRM-OTURUM | 3 | 173 | 173 | 0 | 0 |  |
| **BRM-KULLANIM** | 6 | 83 | 83 | 0 | 0 |  |
| ENT-API | 25 | 141 | 141 | 0 | 0 |  |
| ENT-AKIS | 11 | 94 | 94 | 0 | 0 |  |
| ENT-KURULUM | 10 | 120 | 120 | 0 | 0 |  |
| GUV-YEREL | 26 | 213 | 213 | 0 | 0 |  |
| **GUV-SIR** | 13 | 75 | 75 | 0 | 0 |  |
| TKR-OYNAT | 4 | 17 | 17 | 0 | 0 |  |
| PRF-ALIM | 1 | 1 | 1 | 0 | 0 |  |
| **CNL-CC** | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| BRM-KOMUT | 4 | 119 | 119 | 0 | 0 |  |
| BRM-ANLATICI | 8 | 157 | 157 | 0 | 0 |  |
| **ALT-ANLATICI** | 4 | 18 | 18 | 0 | 0 |  |
| U2U-IZLE | 1 | 16 | 16 | 0 | 0 |  |
| U2U-KURULUM | 1 | 10 | 10 | 0 | 0 |  |
| U2U-DIL | 1 | 7 | 7 | 0 | 0 |  |
| ERS-ARAYUZ | 1 | 10 | 10 | 0 | 0 |  |
| GUV-XSS | 2 | 16 | 16 | 0 | 0 |  |
| PRF-ARAYUZ | 1 | 2 | 2 | 0 | 0 |  |
| BRM-PLAN | 5 | 94 | 94 | 0 | 0 |  |
| BRM-TAHMIN | 8 | 82 | 82 | 0 | 0 |  |
| BRM-TAKILMA | 1 | 16 | 16 | 0 | 0 |  |
| ALT-TAHMIN | 1 | 2 | 2 | 0 | 0 |  |
| BRM-TARAYICI | 7 | 268 | 268 | 0 | 0 |  |
| BRM-CIZGE | 1 | 22 | 22 | 0 | 0 |  |
| BRM-DEDEKTOR | 19 | 288 | 288 | 0 | 0 |  |
| ENT-DIZIN | 5 | 21 | 21 | 0 | 0 |  |
| GUV-YOL | 6 | 112 | 112 | 0 | 0 |  |
| PRF-TARAMA | 1 | 1 | 1 | 0 | 0 |  |
| ALT-HARITA | 1 | 200 | 200 | 0 | 0 |  |
| U2U-HARITA | 3 | 38 | 38 | 0 | 0 |  |
| BRM-GUVENLIK | 9 | 133 | 133 | 0 | 0 |  |
| BRM-KARNE | 5 | 91 | 91 | 0 | 0 |  |
| ALT-GUVENLIK | 1 | 6 | 6 | 0 | 0 |  |
| U2U-KARNE | 2 | 21 | 21 | 0 | 0 |  |
| BRM-MCP | 2 | 45 | 45 | 0 | 0 |  |
| ENT-MCP | 3 | 17 | 17 | 0 | 0 |  |
| GUV-ENJ | 1 | 2 | 2 | 0 | 0 |  |
| CNL-MCP | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| BRM-MOD | 7 | 154 | 154 | 0 | 0 |  |
| CNL-MOD | 3 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| ENT-ONIZLEME | 4 | 63 | 63 | 0 | 0 |  |
| GUV-ONIZLEME | 6 | 45 | 45 | 0 | 0 |  |
| U2U-ONIZLEME | 4 | 23 | 23 | 0 | 0 |  |
| **BRM-KORUMA** | 4 | 201 | 201 | 0 | 0 |  |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- CNL-CC: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)

## 5. Eşikler

- ALT-ANLATICI: flows 6, lines 86, matched 86
- ALT-TAHMIN: forecasts 8, inRange 6, share 0.75, open 1, deviations 0 / 0.2857 / 0.1 / 0.1667 / 0.3125 / 0.2 / 0.0667 / 0.1667
- PRF-TARAMA: files 10002, firstScanMs 1863, updateMs 206,188,175,170,221, slowestUpdateMs 221
- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 3.2, processingMaxMs 33.3, streamSamples 572, streamP95Ms 155, streamMaxMs 174
- PRF-ARAYUZ: lines 5051, coldOpenMs 145, burstMessages 12, burstBytes 48995, burstLargestBytes 23063, firstPageLines 2020, firstDrawMs 140, scrollP95Ms 17, scrollMaxMs 21, liveLines 101, sockets 1, map A6
- PRF-ARAYUZ: part map, mapItems 2000, mapFirstDrawMs 72, mapRows 500, mapScrollP95Ms 4, mapScrollMaxMs 4
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Bu kapıda dört denetçi çalıştı: `test-denetcisi` (10 bulgu), `plan-uyum-denetcisi` (15), `guvenlik-denetcisi` (11) ve `sade-dil-denetcisi` (42). Güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyen bulguların hepsi bu kapıda düzeltildi ve testle sabitlendi. Kuralların ayrıntısı karar 0031'in eklerinde (1–24). Ertelenen üç madde güvenliği etkilemez (ILERLEME §7).

### Güvenlik (S1–S11)

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| S1 | Koruma cevabı 1,5 saniyeyi aşınca kanca 204 alıyor ama motor yine "soruldu" ya da "durduruldu" kaydı yazıyordu | Geç çıkan cevap kaydedilmez; uç önce geç sayar, sonra 204 döner (ek 10) |
| S2 | 64 KiB'ı aşan gövde hiç okunmuyordu; büyük bir `.env` yazması E-06'dan kaçıyordu | Büyük gövde akışlı okuyucuyla, yalnız kuralların alanlarıyla okunur, en çok 64 MiB (ek 19) |
| S3 | E-06 ve E-07 yolu çözmeden karşılaştırıyordu (`a/../.env`); E-07 istisnası `..` ile dışarı çıkılabiliyordu | Çekirdekte sözlüksel yol temizleyici; istisna ajan klasörüne göre sınanır (ek 12, 20) |
| S4 | Geri alma koruma kancalarını bırakıyordu | Tam geri alma koruma girdilerini de kaldırır (ek 3) |
| S5 | Bazı koruma ve bütçe metinleri ajanın neyi yapamayacağını olduğundan güçlü anlatıyordu | Metinler ajanın kendi izin ayarlarına uyduğunu ve izinsiz adım atabileceğini söyler |
| S6 | Kesilmiş bir hedefe verilen "bu oturumda izin ver" daha uzun başka komutları da susturabilirdi | Kesilmiş hedefe izin uygulanmaz; Atölye o uyarıda düğmeyi göstermez (ek 21) |
| S7 | Mod, koruma kancası kurulu değilken de çağrıyı tutup soruyordu | Mod yalnız kanca tümüyle kuruluyken sorar (ek 11) |
| S8 | "İzin ver" ve "bu kez devam" günlüğe düşmüyordu; ajan bu uçları ortamındaki belirteçle çağırabilir | İki uç günlüğe satır düşer (ek 22); belirteç ayrımı açık soru 7 |
| S9 | Dal okuması bağlantı ve ağ yolu izleyebiliyordu | Bağlantı, junction, UNC, başka sürücü ve sürücüye göreli yol reddedilir (ek 1) |
| S10 | Ajanın `checkpoint` aracı `.git` içine sınırsız yazdırabiliyordu; docs/12 §7 ve docs/20 §7 bunu söylemiyordu | Ajan bir projede dakikada en çok bir git kaydı aldırır (ek 23); iki doküman istisnayı yazar |
| S11 | İzlenen `.env` git kaydının nesnesine girer | Seyir okumaz, fark ekranı vermez; karar ve docs/20 §7'de yazılı (ek 18) |

### Plan (P1–P15)

- P1 = S1. P7: docs/18 kontrol noktası, fark ve rapor uçlarının hata cevapları. P12: fiyatı bilinmeyen gün "bilinmiyor" sayılır (ek 16).
- P2 ve P15: metinler (sade dil düzeltmeleriyle birlikte).
- P3 ve P5: ILERLEME kayıtları. P4: bilinen sınırlar bu raporun §8'inde. P6: Ö-36 ve Ö-37 kısmi (§8).
- P8: sözlükte `guard`, `allowance`, `report`. P9: docs/08'de E-08 ve E-09 komut satırları. P10: docs/04'te `seyir report`.
- P11: kontrol noktasının kullanımı `missing` listesinde adlandırılmaz (ek 17). P13: 10 saniyelik kayıt tekrarı (ek 13). P14: U-12 %80 ve %100, kimlik biçimi, E-01'in ağır hali (ek 14, 15; docs/09 §8).

### Test (T1–T10)

- T1, T2: geç cevap ve kancasız mod testleri (`guard-routes`).
- T3, T9: rapor üreticilerinin elle yazılmış beklenenli testleri: biçimleyici ve kaçış (`doc.test.ts`), metin (`text.test.ts`), gün raporu (`day.test.ts`), proje raporu (`project.test.ts`).
- T4: bütçe freni gerçek motorda (`runtime-belt.test.ts`); bu test bir hata buldu: İngilizce durdurma cümlesindeki "tokens: 1,050" sır süzgecine takılıyordu, cümle değişti.
- T5: dal okuma testleri, gerçek junction ile (`guard-branch.test.ts`).
- T6: süre sınırları elle yazılmış 3 ve 3000.
- T7: ayar ret örnekleri (17 kötü yama) ve günlük kuralı.
- T8: kontrol noktasından sonra `.git` içindeki dosyalar bayt bayt aynı, yalnız başvuru eklenir.
- T10: proje raporunda sayfa yolu sade kipte görünmez.

### Sade dil (42)

Koruma, bütçe, kontrol noktası ve rapor metinleri kod bilmeyen birine göre yeniden yazıldı; ayrıntı yalnız Uzman kipte. Öne çıkanlar:

- izin metinleri ajanın kendi izin ayarlarına uyduğunu söyler;
- geri dönüş uyarısı neyin silineceğini bekleme tonunda söyler; istek komutu ayrı satıra koyar ve `git status` ile biter;
- U-12 başlıkları eşiği adlandırır (%80, doldu, doldu ve durduracak);
- "Bu kez devam" yalnız dolmuş durdurma eşiğinde görünür;
- dolu çubuk kırmızı değil bekleme renginde;
- CLI iletileri bir sonraki adımı söyler;
- git kaydı olmayan noktanın isteği noktayı adı ve saatiyle anar (A5, ek 24).

P24 ve P25 (iki terim seçimi) ürün kararı ister; P5, P8, P11, P16, P20, P21 yalnız genel geçişle elden geçti. İkisi de ILERLEME §7'de.

## 7. Doğrulananlar

- **Kapı:** `node tools/gate.ts A11` temiz ağaçta iki kez koşuldu. İlk koşu `10e238c`'te koşullu çıktı (179 vitest dosyası, 10 Playwright dosyası). Denetçi bulguları `e0e699f` ve `e91f961` ile düzeltildi. İkinci koşu `e91f961`'de koşullu çıktı (188 vitest dosyası, 10 Playwright dosyası, işlenmemiş dosya 0).
- **Emniyet kemeri (BRM-KORUMA, ENT-ALICI):**
  - E-01…E-09'un her biri için tetikleyen ve tetiklemeyen girdi;
  - hiçbir koşulda `allow` dönmez; eşleşme yokken 204 ve boş gövde;
  - 1,5 saniyeyi aşan cevap kaydedilmez;
  - 16 MB'lık gövde 3 saniye içinde cevaplanır;
  - kesilmiş hedefe izin uygulanmaz;
  - dal okuması gerçek junction'ı izlemez.
- **Bütçe freni (BRM-KULLANIM):**
  - gerçek motorda eşiği aşan oturumun istemi 200 `block` ile durur, aşmayan geçer;
  - "bu kez devam" sınırı yükseltir;
  - fiyatı bilinmeyen gün ne uyarır ne durdurur.
- **Kontrol noktası (ENT-DEPO):** kayıttan sonra çalışma ağacı, dizin ve `.git` içindeki nesne dışı her dosya bayt bayt aynıdır; yalnız `refs/seyir/checkpoints/<kimlik>` eklenir. Ajan bir projede dakikada bir git kaydı aldırabilir.
- **Raporlar (GUV-SIR, ALT-ANLATICI, GUV-XSS):**
  - dikilen hiçbir anahtar, belirteç ya da `.env` değeri hiçbir rapora girmez;
  - HTML'de CSP var, betik yok; yalnız gerçek PNG gömülür;
  - gün ve proje raporları elle yazılmış beklenenle aynıdır.
- **Gizlilik:** hiçbir test gerçek `~/.claude`, `~/.claude.json` ya da `~/.seyir` klasörüne yazmadı, gerçek `claude` komutunu çalıştırmadı. Kurulum testleri geçici `CLAUDE_CONFIG_DIR` ve `SEYIR_HOME` ile koştu.
## 8. Sapmalar ve açık sorular

- **Karar:** 0031 ve ekleri 1–24.
- **Belgeden farklı davranışlar:**
  - 64 KiB'ı aşan gövde de alanlarıyla okunur (madde 4'ten sapma, ek 19);
  - tam geri alma koruma girdilerini kaldırır (ek 3);
  - ajanın kontrol noktası git kaydı dakikada bir (ek 23);
  - kullanım `missing` listesinde adlandırılmaz (ek 17).
- **Bilinen sınırlar:**
  - `MAX_COMMAND`'i aşan komut metni eşleşmez;
  - `$(…)` alt kabukları sınıflanmaz;
  - `iwr` ve `irm` takma adları E-09'da yanlış eşleşme verebilir;
  - kontrol noktasının git kaydı arka planda alınır, arada değişen dosyayı da tutabilir (ek 4);
  - genel git ayarlarındaki süzgeç sürücüleri kapatılmaz (ek 4).
- **Kısmi özellikler:**
  - Ö-36 (emniyet kemeri): gerçek Claude Code oturumunda "Sor" düzeyi CNL-CC'de, çalıştırılmadı;
  - Ö-37 (bütçe freni): durdurmanın gerçek oturumda görünüşü CNL-CC'de, çalıştırılmadı.
- **Açık soru 7:** ajan, ortamındaki belirteçle "izin ver" ve "bu kez devam" uçlarını kendisi çağırabilir. Öneri ayrı kanca belirteci; kurulum biçimini değiştirdiği için Enes'e soruluyor.
- **Ertelenen:** üç madde, güvenliği etkilemez (ILERLEME §7).

## 9. Enes'in deneyeceği şey

1. **Emniyet kemeri (CNL-CC):** Bağlantı sayfasının "Emniyet kemeri" bölümünde "Koruma kancasını kur"a bas, farkı okuyup onayla, "Klasör silme" kuralını "Sor"a al. Bir Claude Code oturumunda ajandan bir klasörü `rm -rf` ile silmesini iste: Claude Code izin sormalı ve nedeni göstermeli. Sonra kuralı "Durdur"a al ve aynısını dene: komut çalışmamalı. Bitince kancaları kaldır.
2. **Bütçe freni:** Bütçe kartında küçük bir oturum belirteci eşiği koy ("durdur"). Eşik dolunca bir sonraki istek ajana gitmemeli ve nedeni görünmeli; dikkat şeridinde "Bu kez devam"a basınca istek yeniden gönderilebilmeli.
3. **Kontrol noktası:** Zaman tünelinde iki nokta al, arada bir dosya değiştir, iki noktayı karşılaştır: dosya listesi ve fark görünmeli; "geri dön" isteğini kopyala ve okumadan çalıştırma.
4. **Raporlar:** Geçmiş'te bir oturumun raporunu Markdown ve HTML olarak al; `seyir report day <bugün> --out rapor.md` ile gün raporunu yaz. Sade kipte komut ve yol görünmemeli.
5. **DK3:** kapalı deneme ve yayın kararı (docs/22 §4).
