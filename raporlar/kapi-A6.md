# Kapı raporu · A6

## 1. Özet

**Koşullu geçti.**

- Kapı komutu temiz ağaçta geçti: `b908613`, işlenmemiş dosya 0. Bu kapının bütün grupları yeşil: BRM-DEDEKTOR (288 test), BRM-KANCA (test özeti), ENT-AKIS (ısı iletileri), ALT-HARITA (yedi örneğin tamamı, 156 test), U2U-HARITA (37 test). Önceki aşamaların grupları da yeşil.
- Üç denetçi çalıştı: güvenlik (dosya ve fark uçları), test ve plana uygunluk. 27 bulgu geldi, üçü yüksek. Güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyenlerin hepsi bu kapıda düzeltildi; düzeltirken bulunan üç güvenlik açığı da kapatıldı (karar 0024). Yalnız iki test kapsamı maddesi ertelendi (§8).
- Hüküm koşullu, çünkü harita yalnız örnek projelerde ve sentetik depolarda sınandı. Gerçek bir projede uçların, tabloların ve okuma-yazma kenarlarının doğru çıkıp çıkmadığına Enes bakacak (§9).

<!-- gate:auto:start -->
Komutun hükmü: **geçti** · aşama A6 · HEAD b908613 · işlenmemiş dosya 0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 231 ms |
| tsc tsconfig.json | geçti | 382 ms |
| tsc packages/adapters/tsconfig.json | geçti | 264 ms |
| tsc packages/core/tsconfig.json | geçti | 274 ms |
| tsc packages/engine/tsconfig.json | geçti | 450 ms |
| tsc packages/mapper/tsconfig.json | geçti | 329 ms |
| tsc apps/cli/tsconfig.json | geçti | 382 ms |
| tsc apps/web/e2e/tsconfig.json | geçti | 266 ms |
| tsc apps/web/tsconfig.json | geçti | 358 ms |
| dependency-cruiser | geçti | 870 ms |
| unit tests (core, adapters, architecture) | geçti | 1250 ms |
| vitest (116 files) | geçti | 69083 ms |
| playwright (7 files) | geçti | 134287 ms |

## 3. Test grupları

| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |
| --- | --- | --- | --- | --- | --- | --- |
| BRM-MIMARI | 3 | 18 | 18 | 0 | 0 |  |
| BRM-DIL | 3 | 23 | 23 | 0 | 0 |  |
| BRM-OLAY | 3 | 53 | 53 | 0 | 0 |  |
| BRM-SIR | 3 | 144 | 144 | 0 | 0 |  |
| **BRM-KANCA** | 5 | 67 | 67 | 0 | 0 |  |
| BRM-OTEL | 2 | 14 | 14 | 0 | 0 |  |
| BRM-KAYIT | 4 | 28 | 28 | 0 | 0 |  |
| ENT-DEPO | 4 | 66 | 66 | 0 | 0 |  |
| ENT-ALICI | 2 | 38 | 38 | 0 | 0 |  |
| BRM-OTURUM | 3 | 173 | 173 | 0 | 0 |  |
| BRM-KULLANIM | 3 | 24 | 24 | 0 | 0 |  |
| ENT-API | 16 | 75 | 75 | 0 | 0 |  |
| **ENT-AKIS** | 8 | 72 | 72 | 0 | 0 |  |
| ENT-KURULUM | 4 | 48 | 48 | 0 | 0 |  |
| GUV-YEREL | 15 | 172 | 172 | 0 | 0 |  |
| GUV-SIR | 10 | 65 | 65 | 0 | 0 |  |
| TKR-OYNAT | 4 | 17 | 17 | 0 | 0 |  |
| PRF-ALIM | 1 | 1 | 1 | 0 | 0 |  |
| CNL-CC | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| BRM-KOMUT | 4 | 117 | 117 | 0 | 0 |  |
| BRM-ANLATICI | 5 | 142 | 142 | 0 | 0 |  |
| ALT-ANLATICI | 1 | 6 | 6 | 0 | 0 |  |
| U2U-IZLE | 1 | 14 | 14 | 0 | 0 |  |
| U2U-KURULUM | 1 | 7 | 7 | 0 | 0 |  |
| U2U-DIL | 1 | 7 | 7 | 0 | 0 |  |
| ERS-ARAYUZ | 1 | 6 | 6 | 0 | 0 |  |
| GUV-XSS | 1 | 3 | 3 | 0 | 0 |  |
| PRF-ARAYUZ | 1 | 2 | 2 | 0 | 0 |  |
| BRM-PLAN | 4 | 89 | 89 | 0 | 0 |  |
| BRM-TAHMIN | 8 | 82 | 82 | 0 | 0 |  |
| BRM-TAKILMA | 1 | 16 | 16 | 0 | 0 |  |
| ALT-TAHMIN | 1 | 2 | 2 | 0 | 0 |  |
| BRM-TARAYICI | 7 | 267 | 267 | 0 | 0 |  |
| BRM-CIZGE | 1 | 22 | 22 | 0 | 0 |  |
| **BRM-DEDEKTOR** | 18 | 288 | 288 | 0 | 0 |  |
| ENT-DIZIN | 5 | 21 | 21 | 0 | 0 |  |
| GUV-YOL | 6 | 112 | 112 | 0 | 0 |  |
| PRF-TARAMA | 1 | 1 | 1 | 0 | 0 |  |
| **ALT-HARITA** | 1 | 156 | 156 | 0 | 0 |  |
| **U2U-HARITA** | 3 | 37 | 37 | 0 | 0 |  |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- Bu kapıda canlı test yok.

## 5. Eşikler

- ALT-TAHMIN: forecasts 8, inRange 6, share 0.75, open 1, deviations 0 / 0.2857 / 0.1 / 0.1667 / 0.3125 / 0.2 / 0.0667 / 0.1667
- ALT-ANLATICI: flows 6, lines 86, matched 86
- PRF-TARAMA: files 10002, firstScanMs 1485, updateMs 137,133,127,169,131, slowestUpdateMs 169
- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 3.3, processingMaxMs 46, streamSamples 572, streamP95Ms 155, streamMaxMs 173
- PRF-ARAYUZ: lines 5051, coldOpenMs 175, burstMessages 9, burstBytes 52963, burstLargestBytes 23066, firstPageLines 2020, firstDrawMs 112, scrollP95Ms 17, scrollMaxMs 21, liveLines 101, sockets 1, map A6
- PRF-ARAYUZ: part map, mapItems 2000, mapFirstDrawMs 73, mapRows 500, mapScrollP95Ms 4, mapScrollMaxMs 5
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Denetçiler: `guvenlik-denetcisi` (G, dosya ve fark uçları), `test-denetcisi` (T), `plan-uyum-denetcisi` (P). Üç denetçi 27 bulgu verdi; ikisi yüksek, biri test yüksek. Güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyenlerin hepsi bu kapıda düzeltildi. Kararların ayrıntısı karar 0024'te. Düzeltirken üç yeni güvenlik açığı daha bulundu; onlar da kapatıldı.

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| G1 (yüksek) | JS'deki `export * from` zinciri önbelleksiz ve adım sayacısız yürünüyordu; kendini gösteren 12 yıldız taramayı 11,8 saniye durduruyordu (motorun ana iş parçacığında) | Zincir (dosya, ad, derinlik) başına bir kez yürünür, yıldızlar teke iner; çözme, dışa aktarma ve önek yürüyüşü 200.000 adımlık tek bütçeyi paylaşır, biten yürüyüş `unsure` verir. 2.000 yıldız ve iki dosyalık döngü 1 saniyenin altında (`c782d0c`) |
| G2 (yüksek) | Tembel getirme yalnız `GIT_NO_LAZY_FETCH` ile kapanıyordu; git 2.44'ten eskisi bunu yok sayar, promisor deposunun `core.sshCommand`'ı `cat-file` ile çalışıyordu (denetçi git 2.55'te değişkensiz gösterdi) | Her git çağrısı `--no-lazy-fetch` ile başlar; eski git düşer, sonuç `base: none`. Eksik nesne `unknown`. Test: işaret dosyası hiç oluşmuyor; korumalar kaldırılınca test düşüyor (`9882c74`) |
| G3 | `@ai-sdk/<x>` adından gelen sağlayıcı ve SDK adı temizlenmeden başlığa ve "Ajana sor" metnine giriyordu (TH-09) | Mapper adı boşluk, satır sonu ve biçim karakterlerinden arındırıp kırpar; arayüz "Ajana sor" metninde ad ve yolu yeniden temizler (ad 200, yol 300) (`c782d0c`, `b695d74`) |
| G4 | Haritada da diskte de olmayan dosyanın son hâli gösteriliyordu (`vendor/`) | Yol, mapper'ın tarama kurallarına sorulur: tarama tutardıysa son hâli süzülerek gösterilir (silinen `README.md` "silindi" der), tutmazdıysa ya da harita yarım kaldıysa `unknown`. Adıyla ikili dosya reddedilir (`9882c74`) |
| G5 | `.git` işaret dosyası, `commondir` ve `alternates` bir UNC ya da WebDAV yolunu gösterebiliyordu; Windows'ta NTLM bilgisi o sunucuya gider (TH-18) | Git başlamadan önce üçü sınırlı okunur; ağ ya da NT yolu `base: none` (`9882c74`) |
| G6 | Karar 0023 `@xyflow/react`'in getirdiği d3 paketlerini saymıyordu | Dokuz d3 ve altı tür paketi lisanslarıyla yazıldı (`0d26a4b`) |
| T1 (yüksek) | Okuma ve yazma kenarlarının eşiği (%20 eksik, %50 fazla) çıktı görülerek seçilmişti | Eşik eksik 0, fazla %5; bilinen tek eksik (NextAuth `signIn`) `knownMissing` olarak gerekçesiyle yazıldı. Yedi örnekte her eşikte 0 eksik ve 0 fazla (`ea04b22`) |
| T2 | Vite portu ve D-16'nın bileşen listesi örneklerde karşılaştırılmıyordu | Elle yazılmış portlar ve bileşen listeleri karşılaştırılıyor; bu sırada §6'daki Vite önizleme hatası bulundu (`ea04b22`) |
| T3 | Isı iletisinin 500 öğe sınırı, `truncated` işareti ve iz sınırları sınanmıyordu | 501 öğe, tam 500, 2.001 iz öğesi ve 5.001 yol testleri (`9882c74`) |
| T4 | `relativeTo`'nun Windows ve macOS dalları sınanmıyordu | 32 satırlık tablo testi; macOS'ta `Src/App.ts`'i `src/app.ts` yapan hata bulundu ve düzeltildi (`9882c74`) |
| T5 | NestJS `RouterModule` → `unsure` kuralının ve Django `include()` döngüsünün testi yoktu | Olumlu ve olumsuz test; döngü ve iki kafes 1 saniyenin altında (`c782d0c`) |
| T6 | Alembic'te birleştirme, döngü, tür yazılı şablon ve uzun zincir sınanmıyordu | Yeni `alembic.test.ts`; eski sıralama 20.000 sürümde 4,6 sn sürüyordu, artık öbekle sıralanıyor (`c782d0c`) |
| T7 | Son test koşusunun penceresi üretim sabitinden alınıyordu | 20 elle yazıldı; 20. oturum içeride, 21. dışarıda (`9882c74`) |
| T9 | Küme karşılaştırması yinelenen kenarı gizliyordu | Her kenar listesinde yineleme aranıyor; yok (`ea04b22`). Politika ve yabancı anahtar karşılaştırması ertelendi (§8) |
| T10 | Özetin yalnız stderr'de geldiği durum sınanmıyordu | Jest testi eklendi; kod zaten doğruydu (`9882c74`) |
| P1 | Dedektörü olmayan çatıda boş mercek "bulunamadı" diyordu (docs/10 §10, İ-05) | Mimari dışındaki her mercek `notRead` taşır: okunmayan yığınlar ve yalnız sayılan diller. Boş mercek ya "aradım, bulamadım" ya da "Şunları okuyan bir dedektörüm yok: go (5 dosya) ve github.com/go-chi/chi/v5" der (`5e078cd`, `ea04b22`, `b695d74`) |
| P2 | Nuxt, SvelteKit ve Astro sayfaları hiçbir dedektörde yoktu | D-05 bunları yoldan okur, yalnız çatı pakette bulunduysa (`c782d0c`) |
| P3 | Etki yalnız dosya öğesinde çıkıyordu; `NodeDetail` bulgularının A7'ye kaldığı yazılmamıştı | Uç noktada işleyen dosyanın etkisi "Bunu işleyen dosya değişirse: <yol>" ile; 0024'e not (`b695d74`, `0d26a4b`) |
| P4, P6 | docs/10'da D-20 satırı, dedektör yolu, istem dosyası kuralları ve 0024'ün "Etkisi" listesi geride kalmıştı | Belgeler güncellendi (`0d26a4b`) |
| P5 | docs/10 §9 yalnız etkilenen `finalize` adımlarının koştuğunu söylüyordu; kod hepsini koşuyor | Karar 0024 "Yeniden derleme": bütün `finalize` adımları koşar (eski kalan harita riski yerine), PRF-TARAMA ölçümü §5'te; docs/10 §9 düzeltildi |
| P7 | Örnek eşiklerinin kaynağı yazılmamıştı | 0024'te tablo: her eşik, değeri ve kaynağı (docs/19 §5, A6.11, A6 kapısı) |
| P8 | Isı tam 90. saniyede belgeden farklıydı | Kod belgeye uydu: 90 sn'de 0.01, sonra 0; beş beklenen değer docs/10 §11'e göre düzeltildi (`9882c74`) |
| P9 | Mercek tablolarının süzgeci ve sıralaması, "ajanı izle" ve "bu oturumun izi" adreste değildi (docs/17 §8) | Hepsi adreste (`suz-`, `sira-`, `izle`, `iz`); geçersiz değer atılır; yenileme ve geri tuşu durumu korur (`b695d74`) |
| P10 | Veri silme hatırlatmasında `session_trail` yoktu | ILERLEME §7'ye eklendi (`0d26a4b`) |
| P11 | A6'nın 11 commit'inden 9'unda iş numarası yok; A7 hazırlığı A6 kapısından önce yapıldı | Geçmiş yeniden yazılmadı; kapı commit'leri `A6 gate:` ile başlıyor ve bundan sonra her commit iş numarası taşıyor. A7 hazırlığı A6 davranışını değiştirmiyor (bulgular ve profil boşken haritaya girmez) |

Düzeltirken bulunanlar:

| Konu | Nasıl düzeltildi |
| --- | --- |
| `.git/config` içindeki `include.path`, `includeIf.*.path` ve `core.worktree` denetlenmeden açılıyordu (TH-18) | Yapılandırma ve ekleme zinciri git'in ayrıştırıcısı gibi sınırlı okunur; ağ yolu, `~/`, bağlantı ya da bozuk dosya `base: none`. git'in `cat-file` için de çalışma ağacına baktığı görüldü; `--work-tree=<kök>` eklendi (`9882c74`) |
| Proje dışındaki git dizinine giden yoldaki ve git dizininin içindeki bağlantılar denetlenmiyordu | Yol klasör klasör `lstat` ile yürünür; içerisi (`HEAD`, `refs/`, `packed-refs`, nesne depoları, `pack/`, `commit-graph`) istek başına bir kez listelenir, en çok 65.536 girdi; bağlantı `base: none` (`9882c74`) |
| `isRemotePath` `\\?\UNC\` ve `\??\` biçimlerini tanımıyordu | Saf dizgi denetimi bu biçimleri de tanır; proje kökü, plan araması ve içe aktarma isteği diske dokunmadan reddeder. `//attacker.example/share/proj` beklentisi gerekçesiyle düzeltildi: tek eğik çizgiye inen biçim ağ yolu gibi görünmüyordu |
| `vite preview` ve `vite build` betikleri `server.port` alıyordu | Port yalnız geliştirme sunucusunu açan Vite betiğine verilir (`c782d0c`) |
| Motorun ilk fark düzeltmesi silinen `README.md`'yi de "bilinmiyor" yapıyordu | U2U-HARITA yakaladı; yerine tarama kuralları kullanıldı (G4) |
| Üç testte düşmanca girdiler ham yön ve satır ayırıcı karakterleriyle yazılıydı | Aynı dizgilerde `\u` kaçışına çevrildi (`c491af5`) |
| İlk iki kapı koşusu: bir motor testinde ve dört e2e geçici klasör önekinde ürün adı yazıyla geçiyordu (BRM-MIMARI), sonra biçim | `brand.homeDir` ve yansız önekler (`5e64248`, `55c8ee0`, `7a3e0ba`) |

## 7. Doğrulananlar

- **Komutlar (commit öncesi, aynı kod):**
  - mapper: 28 dosya, 762 test geçti; motor ve bağdaştırıcılar: 50 dosya, 783 test geçti; web birim testleri: 4 dosya, 45 test geçti.
  - `tsc --noEmit`: core, adapters, mapper, engine, apps/web ve apps/web/e2e için 0.
  - Uçtan uca: `harita.spec` 9 test, `dil.spec` 7, `erisim.spec` 6, `xss.spec` 3, hepsi geçti.
  - Kaynakta ham görünmez karakter taraması: yalnız `redact.test.ts`'teki emoji birleştiricisi kaldı (bilerek).
- **Kapı:** `node tools/gate.ts A6` temiz ağaçta (`b908613`) koştu: biome, tür denetimleri, bağımlılık denetimi, 116 vitest dosyası (69,1 sn) ve 7 Playwright dosyası (134,3 sn) geçti.
  - İlk koşu (`5e64248`'den önce) BRM-MIMARI'de kaldı: bir motor testinde ve dört e2e geçici klasör önekinde ürün adı yazıyla geçiyordu. İkinci koşu biome biçiminde kaldı.
  - Düzeltmelerden sonraki ilk koşu (`c491af5`) BRM-DEDEKTOR'da kaldı: 50.000 kütüphaneli `notRead` testi her merceği iki kez kuruyordu ve kapının paralel yükünde vitest'in 5 saniyelik süresini aştı (tek başına 3,6 sn). Mercekler artık bir kez kuruluyor; mercek başına 1,5 sn ölçütü aynı, testin açık süresi 30 sn (`b908613`).
- **ALT-HARITA (156 test):** yedi örnekte her eşikte (öğeler, içe aktarmalar, `handles`, `tests`, `calls`, `references`, `reads`/`writes`) 0 eksik ve 0 fazla. Tek sapma next-notes'taki bilinen NextAuth eksiği; `knownMissing` olarak yazılı. Vite portları, D-16 bileşen listeleri ve her merceğin `notRead` listesi de elle yazılmış beklenenlerle eşleşiyor. Eşiklerin tablosu karar 0024'te.
- **PRF-TARAMA:** 10.002 dosya; ilk tarama 1.485 ms (sınır 30 sn), tek dosyalık değişikliğin en yavaşı 169 ms (sınır 500 ms). Bu değer, her derlemede bütün `finalize` adımları koşarken ölçüldü (karar 0024 "Yeniden derleme").
- **PRF-ARAYUZ (harita):** 2.000 öğe; ilk çizim 73 ms (sınır 1.500 ms), kaydırma p95 4 ms (sınır 50 ms).
- **G1:** kendini gösteren 2.000 yıldız ve iki dosyalık döngü 1 saniyenin altında; bütçeyi tüketen 300 dosyalık kafeste yollar `certain`'dan `unsure`'a iniyor.
- **G2 ve git denetimi:** promisor deposunun `core.sshCommand`'ı hiçbir yolla çalışmıyor; korumalar kaldırılınca ilgili testler düşüyor (son turda 104 testten 16'sı). git dizininin içinde ve yolda bağlantı, ağ yolu gösteren işaret, `commondir`, `alternates` ve yapılandırma eklemesi `base: none` veriyor; 4.000 gevşek nesneli gerçek depo 949 ms'de denetlenip okunuyor.
- **G4:** silinen `README.md` "silindi" görünüyor, içindeki anahtar `«gizli»`; yok sayılan `notes/` dosyasına ve `vendor/` dosyasına git hiç sorulmuyor; adıyla ikili dosya reddediliyor.

## 8. Sapmalar ve açık sorular

- Bu kapının kararları karar 0024'e yazıldı (tür "belgeden farklı davranış"; Enes'in onayı gerekmiyor). docs/10 §6.1, §7.1, §9 ve §10 ile karar 0023 güncellendi.
- Belgeden farklı davranışlar:
  - her derlemede bütün `finalize` adımları koşar (docs/10 §9 düzeltildi);
  - haritada olmayan dosya, ancak tarama onu tutacak olsaydı git'ten okunur;
  - git dizininde bir istekte en çok 65.536 girdi listelenir; daha büyük depoda fark ucu "önce" tarafını göstermez.
- Hüküm koşullu: harita gerçek bir projede denenmedi (§9).
- Ertelenen iki madde ILERLEME §7'de:
  - T8: PRF-ARAYUZ'un haritası kutular arası akışları, API ve veri tablolarını, varlık-ilişki çizimini ölçmüyor (A13);
  - T9: örneklerde politika, yabancı anahtar, `provider` ve güven alanı karşılaştırılmıyor (A7'de ALT-GUVENLIK kısmen, kalanı A13).
- P11: A6'nın dokuz commit'inde iş numarası yok. Geçmiş yeniden yazılmadı; kapı commit'leri ve bundan sonrakiler numara taşıyor.
- Açık soru yok.

## 9. Enes'in deneyeceği şey

1. **Kendi projende harita:** `pnpm seyir start` ile Atölye'yi aç, projeni seç ve **Harita** sayfasına geç. **API** ve **Veritabanı** merceklerine bak:
   - Uçlar ve tablolar doğru mu?
   - Her ucun okuduğu ve yazdığı tablolar doğru mu?
   - Bakamadığı bir dil ya da çatı varsa mercek bunu "Şunları okuyan bir dedektörüm yok: …" diye söylüyor mu?
2. **Canlı ısı ve iz:** projende bir ajan oturumu açıp küçük bir iş ver. Harita sayfasında **Ajanı izle**'yi aç: dokunulan dosyalar parlamalı, yazılan dosya okunandan baskın görünmeli. Oturum bitince oturumun izini ve oturum kartından fark görüntüleyiciyi aç. Silinen ve değişen dosyalar son işlemeye göre gösterilmeli; sırlar `«gizli»` olmalı.
3. **Adres ve süzgeç:** bir mercek tablosunda süzgeç ve sıralama seç, sayfayı yenile: ikisi de kalmalı. Bir uç noktayı seçince yan panel "Bunu işleyen dosya değişirse: …" satırıyla etkiyi göstermeli.
