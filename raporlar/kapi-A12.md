# Kapı raporu · A12

## 1. Özet

**Koşullu geçti.** A12.1–A12.7 bitti: Codex CLI ve Gemini CLI bağdaştırıcıları, sessiz iletici, ajan başına biçim bekçisi, yalnız MCP kipi ve arayüzde ajan rozetleri ile yetenek tablosu. Dört denetçinin güvenlik, gizlilik ve gereksinim bulgularının hepsi `a6e60ef` ile düzeltildi (karar 0032 ek 13); güvenliği etkilemeyen üç plan maddesi ILERLEME §7'de. Kapı temiz ağaçta `a6e60ef`'te koştu: 213 vitest ve 11 Playwright dosyası geçti, işlenmemiş dosya 0. Kapının grupları BRM-MIMARI 19, BRM-KAYIT 88, ENT-BAGDASTIRICI 102 test. BRM-KAYIT'ın önceki koşudan az olması, eşleyici testlerinin doğru gruplarına (BRM-KANCA, BRM-OTEL) geçmesindendir. CNL-CODEX ve CNL-GEMINI yazıldı ama çalıştırılmadı: gerçek Codex ve Gemini oturumu ister, Enes'te. Koşullu olmasının nedeni budur.
<!-- gate:auto:start -->
Komutun hükmü: **koşullu (canlı testler çalıştırılmadı)** · aşama A12 · HEAD a6e60ef · işlenmemiş dosya 0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 323 ms |
| tsc tsconfig.json | geçti | 564 ms |
| tsc packages/adapters/tsconfig.json | geçti | 313 ms |
| tsc packages/core/tsconfig.json | geçti | 331 ms |
| tsc packages/engine/tsconfig.json | geçti | 688 ms |
| tsc packages/mapper/tsconfig.json | geçti | 415 ms |
| tsc apps/cli/tsconfig.json | geçti | 518 ms |
| tsc apps/web/e2e/tsconfig.json | geçti | 325 ms |
| tsc apps/web/tsconfig.json | geçti | 485 ms |
| tsc plugin/tsconfig.json | geçti | 260 ms |
| dependency-cruiser | geçti | 1331 ms |
| unit tests (core, adapters, architecture) | geçti | 1850 ms |
| vitest (213 files) | geçti | 77357 ms |
| playwright (11 files) | geçti | 211925 ms |

## 3. Test grupları

| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |
| --- | --- | --- | --- | --- | --- | --- |
| **BRM-MIMARI** | 3 | 19 | 19 | 0 | 0 |  |
| BRM-DIL | 3 | 26 | 26 | 0 | 0 |  |
| BRM-OLAY | 3 | 53 | 53 | 0 | 0 |  |
| BRM-SIR | 3 | 145 | 145 | 0 | 0 |  |
| BRM-KANCA | 7 | 113 | 113 | 0 | 0 |  |
| BRM-OTEL | 3 | 28 | 28 | 0 | 0 |  |
| **BRM-KAYIT** | 9 | 88 | 88 | 0 | 0 |  |
| ENT-DEPO | 7 | 88 | 88 | 0 | 0 |  |
| ENT-ALICI | 9 | 118 | 118 | 0 | 0 |  |
| BRM-OTURUM | 3 | 173 | 173 | 0 | 0 |  |
| BRM-KULLANIM | 6 | 83 | 83 | 0 | 0 |  |
| ENT-API | 25 | 142 | 142 | 0 | 0 |  |
| ENT-AKIS | 11 | 96 | 96 | 0 | 0 |  |
| ENT-KURULUM | 12 | 136 | 136 | 0 | 0 |  |
| GUV-YEREL | 28 | 222 | 222 | 0 | 0 |  |
| GUV-SIR | 16 | 109 | 109 | 0 | 0 |  |
| TKR-OYNAT | 4 | 17 | 17 | 0 | 0 |  |
| PRF-ALIM | 1 | 1 | 1 | 0 | 0 |  |
| CNL-CC | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| BRM-KOMUT | 4 | 119 | 119 | 0 | 0 |  |
| BRM-ANLATICI | 9 | 161 | 161 | 0 | 0 |  |
| ALT-ANLATICI | 4 | 20 | 20 | 0 | 0 |  |
| U2U-IZLE | 2 | 17 | 17 | 0 | 0 |  |
| U2U-KURULUM | 2 | 14 | 14 | 0 | 0 |  |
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
| GUV-YOL | 8 | 117 | 117 | 0 | 0 |  |
| PRF-TARAMA | 1 | 1 | 1 | 0 | 0 |  |
| ALT-HARITA | 1 | 200 | 200 | 0 | 0 |  |
| U2U-HARITA | 3 | 40 | 40 | 0 | 0 |  |
| BRM-GUVENLIK | 9 | 133 | 133 | 0 | 0 |  |
| BRM-KARNE | 5 | 91 | 91 | 0 | 0 |  |
| ALT-GUVENLIK | 1 | 6 | 6 | 0 | 0 |  |
| U2U-KARNE | 2 | 21 | 21 | 0 | 0 |  |
| BRM-MCP | 2 | 45 | 45 | 0 | 0 |  |
| ENT-MCP | 4 | 23 | 23 | 0 | 0 |  |
| GUV-ENJ | 1 | 2 | 2 | 0 | 0 |  |
| CNL-MCP | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| BRM-MOD | 7 | 154 | 154 | 0 | 0 |  |
| CNL-MOD | 3 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| ENT-ONIZLEME | 4 | 63 | 63 | 0 | 0 |  |
| GUV-ONIZLEME | 6 | 45 | 45 | 0 | 0 |  |
| U2U-ONIZLEME | 4 | 23 | 23 | 0 | 0 |  |
| BRM-KORUMA | 4 | 201 | 201 | 0 | 0 |  |
| **ENT-BAGDASTIRICI** | 7 | 102 | 102 | 0 | 0 |  |
| **CNL-CODEX** | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| **CNL-GEMINI** | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- CNL-CODEX: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)
- CNL-GEMINI: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)

## 5. Eşikler

- ALT-TAHMIN: forecasts 8, inRange 6, share 0.75, open 1, deviations 0 / 0.2857 / 0.1 / 0.1667 / 0.3125 / 0.2 / 0.0667 / 0.1667
- ALT-ANLATICI: flows 6, lines 86, matched 86
- PRF-TARAMA: files 10002, firstScanMs 1848, updateMs 190,180,214,169,180, slowestUpdateMs 214
- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 3.1, processingMaxMs 37.3, streamSamples 572, streamP95Ms 156, streamMaxMs 175
- PRF-ARAYUZ: lines 5051, coldOpenMs 162, burstMessages 9, burstBytes 51865, burstLargestBytes 23066, firstPageLines 2020, firstDrawMs 142, scrollP95Ms 17, scrollMaxMs 21, liveLines 101, sockets 1, map A6
- PRF-ARAYUZ: part map, mapItems 2000, mapFirstDrawMs 75, mapRows 500, mapScrollP95Ms 4, mapScrollMaxMs 13
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Bu kapıda dört denetçi çalıştı: `guvenlik-denetcisi` (S1–S6), `test-denetcisi` (T1–T17), `plan-uyum-denetcisi` (B1–B17) ve `sade-dil-denetcisi`. Güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyen bulguların hepsi `a6e60ef` ile düzeltildi ve testle sabitlendi (karar 0032 ek 13). Güvenliği etkilemeyen üç plan maddesi ILERLEME §7'de.

### Güvenlik (S1–S6)

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| S1 | Harita, kök koruması ve emniyet kemeri yalnız Claude Code'un kendi dosyalarını tanıyordu; Codex'in oturum açma dosyası, ayarları ve oturum dosyaları, Gemini'nin ayarları ve sohbetleri haritada okunabilir ya da sunulabilirdi | Her bağdaştırıcı kendi gizli dosya kalıplarını ve klasörlerini verir; kayıt defteri birleştirir. Harita okumaz ve sunmaz, kök koruması her ajanın klasörünü reddeder, emniyet kemeri başka ajanın oturum açma dosyasının okunmasını hassas sayar |
| S2 | Ortamdaki genel OTLP değişkenleri (`OTEL_EXPORTER_OTLP_*`) Gemini'nin dışa aktarıcısını başka bir adrese yöneltebilir; Seyir'in belirteci ve araç girdileri oraya gidebilirdi | Bu değişkenlerden biri varsa telemetri bloğu yazılmaz ve elle eklenecek parçaya girmez |
| S3 | Gemini'nin `settings.json` farkında yalnız adı sır gibi görünen değerler gizleniyordu | Anahtar adları ve Seyir'in kendi yazdığı değerler dışındaki her dizgi gizlenir (Codex'teki gibi) |
| S4 | PowerShell tipografik tek tırnakları da tırnak sayar; böyle bir program yolunda dize erken biter ve yolun geri kalanı Gemini'nin kanca komutunda kod olarak çalışabilirdi | Bu karakterlerden birini taşıyan yol kanca komutuna yazılmaz |
| S5 | Göreli ya da ağ yolu olan bir `CODEX_HOME`, motorun kendi çalışma klasörüne (belki bir projeye) yazmasına yol açabilirdi | Bu bilgisayarın kurallarıyla mutlak olmayan `CODEX_HOME` kurulumu durdurur |
| S6 | Codex kancayı Windows dışında `$SHELL -lc` ile koşar; POSIX dışı kabukta sarmalayıcının tırnakları bozulur, profilin bastığı satır kancanın cevabı sayılabilir | POSIX dışı kabukta plan uyarı taşır. Profil çıktısı kalan risktir (Windows'ta `cmd.exe` AutoRun dahil); CNL-CODEX'te isteğe bağlı adım olarak denenir |

Düzeltmeler sırasında iki kural daha eklendi: bağlantı olan bir Codex ya da Gemini ayar dosyası yerine yazılmaz; emniyet kemeri olmayan ajan için kemer isteği adıyla reddedilir.

### Test (T1–T17)

Hepsi düzeltildi. Başlıcaları:

- T1: Codex ve Gemini alıcıları motorun içinde, gerçek uçlardan sınanır (`ingest-agents.test.ts`).
- T4: içe aktarıldıktan sonra geri sarılan Gemini sohbeti. Test bir hata buldu: önceden gönderilenleri yerle saymak geri sarmadan sonraki iletileri kaybediyordu; artık tür ve kimlikle tanınır.
- T7: iletici süreci, gövdeyi alıp hiç cevap vermeyen bir motora ve hiç kapanmayan bir girdiye karşı 1,5 saniyenin altında, sessiz ve 0 ile çıkar. Motorun yerine geçen sunucu `tools/stand-ins/` altında ayrı süreçtir: test içindeki `node:http` İ-01 bağımlılık kuralını bozuyordu, kural gevşetilmedi.
- T9: seviye 3 ve durum satırı reddi çekirdekten motora taşındı; çekirdek ajan bilmez (İ-10).
- T10, T12: sınırlar elle yazıldı (sıkıştırılmış dosyada 23 ve 24 bayt, 30 dakika).
- T11: canlı dosya testleri duvar saatini beklemez.
- T13: iletici testi gerçek ev klasörünü hiç okumaz.
- T15: Gemini kanca eşleyicisinde belirteç kuralı değeri gizler, atama kuralı adı tutar.
- T16: başka ajanın içe aktarılan kayıtları yalnız o ajanın kanalında sayılır; `--dir` verilince yalnız Claude Code okunur.
- T17: `/api/v1/agents` retleri durum koduyla sabitlendi (403 önce, 401 sonra).
- Eşleyici testlerinin grubu düzeldi (BRM-KANCA, BRM-OTEL); mimari kuralı ajanların görünen adlarını da yakalar.

### Plan (B1–B17)

- **Kod:** iki ajan bir projede çalışırken haritada ısınan öğelerde ajan işaretleri ve açıklama satırı (docs/16 §6); günlük raporda ve `GET /api/v1/usage?by=agent` ile ajanlara göre kullanım; Gemini'nin geçmişi "Son 30 gün" (`historyDays`); Codex kullanımı tahmin etiketiyle (karar maddesi 15 düzeltildi).
- **Belgeler:** docs/16 §2'de gerçek bağdaştırıcı arayüzü; docs/18'de Gemini OTLP satırları (`200` ve `{}`, karar maddesi 3 düzeltildi); kanallar kaynağı R-45 (docs/02, 12, 25); docs/19'da yeni canlı adımlar (dosya yazma, tanınma oranları, içe aktarma, profil çıktısı); docs/04'te `setup --agent`; ILERLEME'de A12.7'nin commit'i.
- **Kayıt altına alınanlar:** `AfterAgent` gövdesi istemi ve cevabı taşır; iletici okumadan yalnız yerel motora akıtır, eşleyici okumaz, depoya girmez (ek 13).
- **Ertelenenler (ILERLEME §7):** B8 sözleşmenin `GEMINI.md`'ye yazılması ve istemciye göre araç öneki; B10 arayüzde Claude Code kurulumuna özgü iki kural; B17 Gemini'nin temizlenmiş ortamında `SEYIR_HOME`'un ileticiye geçmemesi.

### Sade dil

Bağlantı, Atölye ve CLI metinleri kod bilmeyen birine göre yeniden yazıldı. Öne çıkanlar:

- Codex'in kanca onayı bir adım olarak söylenir: "Codex CLI içinde /hooks yaz ve yeni kancaları onayla".
- Kancaları kapatan ayar ne yapılacağını söyler.
- Gemini'nin telemetri çakışması anahtar adını cümleye koymaz.
- İngilizce yetenek tablosunda "Gives" yerine "Given"; eksikler "… oturumunda olmayanlar:" diye başlar.
- Bağlı ama olay göndermemiş ajan "henüz olay göndermedi" der.
- Kayıtları tanınmayan ajan "güncellenmiş olabilir" der.
- Kullanımı henüz gelmeyen ajan "henüz kullanım bilgisi göndermedi" der.
- `status` kanalları ayrı adlarla yazar (kancalar · kullanım ölçümü · durum satırı); `doctor` başka ajanın kanalını ajanın adıyla anar; yardımda `--agent` var.

## 7. Doğrulananlar

- **ILERLEME §5 satır 16** (Codex ve Gemini belgeleri): A12.1'de belgeden ve resmî depodan okundu. Gerçek oturum CNL-CODEX ve CNL-GEMINI'de; çalıştırılmadı, Bekliyor.
- **İletici üç gerçek kabukta** bu makinede sınandı: `cmd.exe /C`, `powershell.exe -NoProfile -NonInteractive -Command` ve Git Bash. Üçünde de standart çıktı ve hata boş, çıkış 0 (ek 3).
- Gerçek `codex` ve `gemini` bu oturumda çalıştırılmadı. Gerçek `~/.codex` ve `~/.gemini` klasörlerine dokunulmadı; testler geçici `CODEX_HOME` ve `GEMINI_CLI_HOME` kullanır, e2e motoru ikisi olmadan başlar.

## 8. Sapmalar ve açık sorular

- **Karar:** 0032, madde 1–17 ve ek 1–13.
- **Belgeden farklı davranışlar:**
  - Gemini OTLP'si kendi yolundan gelir (`/ingest/gemini-cli/otlp`; madde 3);
  - Codex kullanımı ve sınırı oturum dosyasının kuyruğundan okunur (İ-04 istisnası, madde 1–2);
  - Gemini'nin canlı izlenen oturumu yeniden içe aktarılmaz (ek 9);
  - sözleşme `GEMINI.md`'ye yazılmaz (docs/12 §8; ertelendi).
- **Bilinen sınırlar:**
  - Codex'in `PostToolUse` gövdesi başarısızlık bildirmediği için araç sonucu hep başarılı yazılır (ek 8);
  - Gemini sohbet dosyasındaki `$patch` biçimi varsayımdır (ek 9);
  - profil ya da AutoRun çıktısı Codex kancasının cevabı sayılabilir (ek 13);
  - Gemini'nin kancası `SEYIR_HOME` olmadan koşar (ek 13);
  - Codex ve Gemini modellerinin fiyatı doğrulanmadı; maliyet "fiyat bilinmiyor" (madde 15).
- **Kısmi özellik:** Ö-44 (çoklu ajan). Gerçek oturumda canlı akış ve kullanım CNL-CODEX ve CNL-GEMINI'de; çalıştırılmadı.
- **Açık soru 7** (A11'den) sürüyor. Bu kapıda yeni açık soru yok.

## 9. Enes'in deneyeceği şey

1. **Codex CLI (CNL-CODEX):** Codex kuruluysa motoru başlat, sonra `pnpm test:live CNL-CODEX`. Betik her adımı söyler:
   - `seyir setup --agent codex` ile farkı okuyup onayla, Codex'te `/hooks` yazıp kancaları onayla;
   - bir deneme klasöründe oturum aç, dosyaları listelet, `canli-deneme.txt` dosyasını yazdırıp sildir;
   - Atölye'de rozeti ve "oturumunda olmayanlar" satırını gör;
   - isteğe bağlı profil adımını dene, `seyir import` yaz;
   - en sonda `--undo` ile geri al.

   Sonuç tablosunu bu rapora yapıştır.
2. **Gemini CLI (CNL-GEMINI):** Aynısı `pnpm test:live CNL-GEMINI` ile. Yakıt kartında "Gemini CLI sınır yüzdesi vermiyor" yazmalı; kullanım telemetriden gelmeli.
3. **İki ajan bir arada:** Aynı projede bir Claude Code ve bir Codex ya da Gemini oturumu açıp ikisine de dosya okut ya da düzenlet.
   - Harita'da ısınan öğelerin yanında iki ajanın işareti görünmeli; öğenin panelinde "Dokunan:" iki adı saymalı.
   - Ertesi gün `seyir report day <tarih>` raporunda "Ajanlara göre kullanım" bölümü olmalı.
4. **DK3:** kapalı deneme ve yayın kararı (docs/22 §4).
