# Kapı raporu · A10

## 1. Özet

**Geçti.**

- **Kapı komutu:** temiz ağaçta geçti (`8ce8d1c`, işlenmemiş dosya 0). Bu kapının bütün grupları yeşil:

  | Grup | Test |
  | --- | --- |
  | ENT-ONIZLEME | 63 |
  | GUV-ONIZLEME | 45 |
  | U2U-ONIZLEME | 22 |
  | ERS-ARAYUZ | 8 |

  Önceki aşamaların grupları da yeşil. CNL-* grupları yazıldı, çalıştırılmadı (bu aşamaya ait canlı test yok).
- **Denetçi:** güvenlik denetçisi çalıştı: 7 bulgu (ikisi orta) ve bir gerileme. Hepsi bu kapıda düzeltildi (karar 0030 madde 18–27). Ertelenen bulgu yok.
- **Önizleme gerçek tarayıcıyla sınandı:** örnek bir Vite projesi Atölye'den başlatıldı, çerçevede açıldı, iki kontrol noktasında sistemdeki Edge başsız görüntü aldı, karşılaştırma değişen bölgeyi çerçeveledi. Enes'in kendi projesinde denemesi §9'da.

<!-- gate:auto:start -->
Komutun hükmü: **geçti** · aşama A10 · HEAD 8ce8d1c · işlenmemiş dosya 0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 285 ms |
| tsc tsconfig.json | geçti | 503 ms |
| tsc packages/adapters/tsconfig.json | geçti | 258 ms |
| tsc packages/core/tsconfig.json | geçti | 298 ms |
| tsc packages/engine/tsconfig.json | geçti | 646 ms |
| tsc packages/mapper/tsconfig.json | geçti | 388 ms |
| tsc apps/cli/tsconfig.json | geçti | 528 ms |
| tsc apps/web/e2e/tsconfig.json | geçti | 288 ms |
| tsc apps/web/tsconfig.json | geçti | 434 ms |
| tsc plugin/tsconfig.json | geçti | 228 ms |
| dependency-cruiser | geçti | 1152 ms |
| unit tests (core, adapters, architecture) | geçti | 1274 ms |
| vitest (162 files) | geçti | 72794 ms |
| playwright (10 files) | geçti | 184046 ms |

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
| ENT-DEPO | 4 | 66 | 66 | 0 | 0 |  |
| ENT-ALICI | 2 | 38 | 38 | 0 | 0 |  |
| BRM-OTURUM | 3 | 173 | 173 | 0 | 0 |  |
| BRM-KULLANIM | 3 | 24 | 24 | 0 | 0 |  |
| ENT-API | 18 | 102 | 102 | 0 | 0 |  |
| ENT-AKIS | 11 | 85 | 85 | 0 | 0 |  |
| ENT-KURULUM | 9 | 114 | 114 | 0 | 0 |  |
| GUV-YEREL | 20 | 195 | 195 | 0 | 0 |  |
| GUV-SIR | 12 | 67 | 67 | 0 | 0 |  |
| TKR-OYNAT | 4 | 17 | 17 | 0 | 0 |  |
| PRF-ALIM | 1 | 1 | 1 | 0 | 0 |  |
| CNL-CC | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| BRM-KOMUT | 4 | 117 | 117 | 0 | 0 |  |
| BRM-ANLATICI | 6 | 147 | 147 | 0 | 0 |  |
| ALT-ANLATICI | 1 | 6 | 6 | 0 | 0 |  |
| U2U-IZLE | 1 | 14 | 14 | 0 | 0 |  |
| U2U-KURULUM | 1 | 7 | 7 | 0 | 0 |  |
| U2U-DIL | 1 | 7 | 7 | 0 | 0 |  |
| ERS-ARAYUZ | 1 | 8 | 8 | 0 | 0 |  |
| GUV-XSS | 1 | 4 | 4 | 0 | 0 |  |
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
| BRM-MCP | 1 | 45 | 45 | 0 | 0 |  |
| ENT-MCP | 3 | 17 | 17 | 0 | 0 |  |
| GUV-ENJ | 1 | 2 | 2 | 0 | 0 |  |
| CNL-MCP | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| BRM-MOD | 6 | 113 | 113 | 0 | 0 |  |
| CNL-MOD | 3 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| **ENT-ONIZLEME** | 4 | 63 | 63 | 0 | 0 |  |
| **GUV-ONIZLEME** | 6 | 45 | 45 | 0 | 0 |  |
| **U2U-ONIZLEME** | 4 | 22 | 22 | 0 | 0 |  |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- Bu kapıda canlı test yok.

## 5. Eşikler

- ALT-TAHMIN: forecasts 8, inRange 6, share 0.75, open 1, deviations 0 / 0.2857 / 0.1 / 0.1667 / 0.3125 / 0.2 / 0.0667 / 0.1667
- ALT-ANLATICI: flows 6, lines 86, matched 86
- PRF-TARAMA: files 10002, firstScanMs 2002, updateMs 208,190,194,239,198, slowestUpdateMs 239
- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 3.2, processingMaxMs 22.7, streamSamples 572, streamP95Ms 155, streamMaxMs 173
- PRF-ARAYUZ: lines 5051, coldOpenMs 180, burstMessages 12, burstBytes 47100, burstLargestBytes 23063, firstPageLines 2020, firstDrawMs 133, scrollP95Ms 21, scrollMaxMs 25, liveLines 101, sockets 1, map A6
- PRF-ARAYUZ: part map, mapItems 2000, mapFirstDrawMs 73, mapRows 500, mapScrollP95Ms 4, mapScrollMaxMs 5
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Bu kapıda `guvenlik-denetcisi` çalıştı: 7 bulgu (ikisi orta, beşi düşük) ve bir gerileme. Denetçi bulguların çoğunu kendi betikleriyle, birini kendi başsız Edge'iyle doğruladı. Hepsi `8ce8d1c` ile düzeltildi ve testle sabitlendi. Kuralların ayrıntısı karar 0030'un 18–27. maddelerinde. Ertelenen bulgu yok.

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| S1 (orta) | Onay kutusu `npm run dev` gösteriyor ama betiğin gövdesini ve npm'in onunla çalıştırdığı `predev`/`postdev`'i göstermiyordu; başlatma dosyası `cmd.exe /c "…"` gibi bir komutu engelsiz önerebiliyordu | Aday `runs` taşır: betiğin gövdesi ve yöneticinin gerçekten çalıştırdığı `pre`/`post` betikleri, başlatma dosyasında çözülmüş program; kabuklar, betik yorumlayıcıları ve satır içi kod engellenir; okunamayacak kadar uzun gövde de (madde 18) |
| S2 (orta) | README'deki `uvicorn … --host 0.0.0.0` satırı çalıştırılabiliyordu; proje ve hata sayfaları yerel ağa açılırdı | README çalıştırma kaynağı değil; Python komutu haritanın çatı bilgisinden kurulur ve `127.0.0.1`'e bağlanır; ağa açan argüman ya da gövde adayı engeller (madde 19) |
| S3 | Çerçevedeki uygulamanın açtığı pencere Atölye kökenine gidince `sessionStorage` kopyasıyla, yani oturum açmış başlıyordu | Atölye sayfası `Cross-Origin-Opener-Policy: same-origin` gönderir (madde 20) |
| S4 | Sunucu çıktısı ve deneme alanı cevabı süzgeçten önce kesiliyordu; sınırda bölünen bir `ghp_` anahtarının 26 karakteri görünüyordu | Süzgeç en az 4 KiB örtüşmeyle önce çalışır, sonra kesilir (madde 21) |
| S5 | Başlatma dosyasındaki U+202E onay satırını ters sırayla gösterebiliyordu | Denetim, biçim ya da yön karakteri taşıyan giriş kaçışlı gösterilir ve engellenir (madde 22) |
| S6 | Başlatılan sunucu, motor bir Claude Code oturumundan açıldıysa belirteci taşıyan OpenTelemetry değişkenlerini alıyordu; `NoDefaultCurrentDirectoryInExePath` yoktu | Belirteci içeren her değişken ve motora giden telemetri değişkenleri düşer; Windows değişkeni verilir (madde 23) |
| S7 | Dosya sunucusunun çerezi her yerel porta gidiyordu; başka bir yerel porttaki sayfa sitenin dosyalarını betik olarak yükleyebilirdi | `Cross-Origin-Resource-Policy: same-origin`, `frame-ancestors` yalnız Atölye, çapraz site gezinme dışı istek `403` (madde 24) |
| Gerileme | Yalnız `::1`'de dinleyen sunucu `localhost` olarak bildiriliyor ama Atölye bunu, başsız tarayıcı da `[::1]`'i kabul etmiyordu | Atölye üç yerel kökeni tam olarak kabul eder (kendi portunu hiçbir adla değil); tarayıcı `[::1]` hedefini çeker (madde 25) |

Geliştirme sırasında bulunup düzeltilenler:

| Konu | Nasıl düzeltildi |
| --- | --- |
| Windows'ta Vite `localhost`'u yalnız `::1`'de açabiliyor; yalnız `127.0.0.1`'e bakan yoklama sunucuyu bulamıyor, başlatma zaman aşımına düşüyordu | İki yerel adres birlikte yoklanır, ikisi de cevap verirse `127.0.0.1` seçilir (madde 5) (`cec0b03`) |
| CSP kaynak dilbilgisi IPv6 adresini yazmaya izin vermiyor; `http://[::1]:*` `frame-src`'te yok sayılırdı | `::1` sunucusu çerçevede `http://localhost:<port>` olarak açılır (madde 5) (`efe1d15`) |
| Uçtan uca testte başsız Edge, geçici kullanıcı klasöründe `AppData` olmadığı için açılmıyordu | Düzenek `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`'yı geçici klasöre yönlendirir ve klasörleri kurar (madde 27) (`efe1d15`) |
| Ajanın `checkpoint` cevabı ekran görüntüsünün kapsam dışı olduğunu söylüyordu | Cevap görüntülerin uygulama çalışırken arka planda alındığını söyler (`cec0b03`) |

## 7. Doğrulananlar

- **Kapı:** `node tools/gate.ts A10` temiz ağaçta iki kez koşuldu: ilk koşu `efe1d15`'te geçti (161 vitest dosyası, 10 Playwright dosyası); denetçi bulguları `8ce8d1c` ile düzeltildi; ikinci koşu `8ce8d1c`'te geçti (162 vitest dosyası, 10 Playwright dosyası, işlenmemiş dosya 0).
- **Gerçek tarayıcıyla (U2U-ONIZLEME):** örnek bir Vite projesi geçici klasörde Atölye'den başlatıldı. Şunlar sınandı:
  - onay kutusu komutu, klasörü ve betiğin gövdesini gösterir;
  - çerçeve uygulamanın kendi kökeninden açılır, `sandbox` tam olarak dört izindir;
  - dosya değişince çerçeve güncellenir;
  - iki kontrol noktasında sistemdeki Edge başsız olarak görüntü alır;
  - karşılaştırma değişen bölgeyi çerçeveler;
  - adres çubuğu başka kökeni reddeder; belirteç hiçbir adreste görünmez;
  - test bitince motor başlattığı sunucuyu durdurur.
- **Süreç (ENT-ONIZLEME):** Windows'ta gerçek bir süreç ağacı (bir `node` ve onun başlattığı bir `node`) durdurulunca ikisi de kalkar. Başlatma dosyası, betikler, Python, katılma, dolu port ve 60 saniyelik süre aşımı da sınandı.
- **Güvenlik (GUV-ONIZLEME):**
  - önizleme kökeninden gelen API isteği beş uçta da `403` alır;
  - deneme alanı yalnız `127.0.0.1` ya da `::1`'e bağlanır (bağlantı casusuyla gösterildi);
  - `GET` dışı istek onaysız dinleyiciye hiç ulaşmaz;
  - dosya sunucusu `.env`'i, her `..` biçimini, kökten çıkan bağlantıyı, anahtarsız ve yabancı `Host`'lu isteği reddeder;
  - başsız tarayıcının süzgeci yalnız hedef kökeni geçirir.
- **Erişilebilirlik (ERS-ARAYUZ):** Önizleme sayfası açık ve koyu düzende axe taramasında temiz.
- **Gizlilik:** hiçbir test gerçek `~/.claude`, `~/.claude.json` ya da `~/.seyir` klasörüne yazmadı, gerçek `claude` komutunu çalıştırmadı; testler başka oturumların sunucularına bağlanmadı ve hiçbir süreci adıyla ya da portuyla öldürmedi.

## 8. Sapmalar ve açık sorular

- **Karar:** 0030, türleri "yeni bağımlılık" (`playwright-core` 1.65.1), "belgeden farklı davranış" ve "doküman boşluğunu doldurma". docs/04, docs/14 ve docs/18 güncellendi.
- **Belgeden farklı davranışlar:**
  - `execa` yerine `node:child_process` (`NodeRunner`);
  - yoklama `127.0.0.1` ile birlikte `::1`'e de bakar, `::1` sunucusu çerçevede `localhost` olur;
  - README satırları çalıştırılmaz;
  - görüntü karşılaştırması Atölye'de tuvalde yapılır;
  - beş yeni uç (madde 17).
- **Bilinen sınırlar:**
  - başlatılan ilk süreç çıkar da çocukları portu tutarsa motor onları durduramaz (madde 26);
  - başsız tarayıcı dışarıya gitmediği için görüntüde dış yazı tipleri ve görseller eksik olabilir (madde 11);
  - uçtan uca düzenek motoru komut satırıyla başlattığı için yoklanan port listesini daraltamıyor. Motor bilinen portlara yalnız TCP bağlantısıyla bakar; başka oturumların sunucularına istek atmaz ve onlara dokunmaz.
- **Ertelenen bulgu yok.**
- **Hüküm:** bu aşamada canlı test yok; kapı tam geçti. Kişinin kendi projesinde denemesi yine §9'da.

## 9. Enes'in deneyeceği şey

1. **Kendi web projen:**
   - Atölye'de projeyi aç, Önizleme sekmesine geç.
   - Önerilen komutu, klasörü ve betiğin gövdesini oku, "Başlat"a bas.
   - Uygulama çerçevede görünmeli; telefon, tablet ve masaüstü boylarını dene.
   - Bir dosya değiştir; çerçeve yenilenmeli.
2. **Zaman tüneli:**
   - "Kontrol noktası al"a bas; bir süre sonra noktanın küçük resmi çıkmalı.
   - Arayüzde bir şey değiştir, bir nokta daha al, iki noktayı seç ve karşılaştır; değişen yer çerçevelenmeli.
3. **API ve durağan site:**
   - Arka uç projesinde uç noktalardan birini seç, `GET` gönder; `POST`'ta onay sorulmalı.
   - Yalnız `index.html` olan bir klasörde Önizleme durağan sunucuyla açılmalı.
   - Kitaplık gibi ekranı olmayan bir projede "gösterilecek ekran yok" ve çalıştırma komutları görünmeli.
4. **Claude masaüstü uygulamasının `launch.json` dosyası varsa**, onun adayı ilk sırada görünmeli.
