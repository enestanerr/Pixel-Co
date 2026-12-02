# Kapı raporu · A5

## 1. Özet

**Koşullu geçti.**

- Kapı komutu temiz ağaçta geçti: `331c5f2`, işlenmemiş dosya 0. Bu kapının bütün grupları yeşil: BRM-TARAYICI, BRM-CIZGE, BRM-DEDEKTOR (D-15, D-18), ENT-DIZIN, GUV-YOL, GUV-SIR (ortam değişkeni değerleri), PRF-TARAMA, ALT-HARITA (envanter, çizge, kütüphane dilimi). Önceki aşamaların grupları da yeşil.
- İki denetçi çalıştı: güvenlik ve test. Güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyen bulguların hepsi bu kapıda düzeltildi (karar 0022). Yalnız kapsam genişletme ve bakım işi olan üç madde ertelendi (§8).
- Hüküm koşullu, çünkü harita yalnız yedi örnek projede ve sentetik depoda sınandı. Gerçek bir projede yığınların, çalıştırma komutlarının ve katmanların doğru çıkıp çıkmadığına Enes bakacak (§9).

<!-- gate:auto:start -->
Komutun hükmü: **geçti** · aşama A5 · HEAD 331c5f2 · işlenmemiş dosya 0 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 204 ms |
| tsc tsconfig.json | geçti | 360 ms |
| tsc packages/adapters/tsconfig.json | geçti | 248 ms |
| tsc packages/core/tsconfig.json | geçti | 271 ms |
| tsc packages/engine/tsconfig.json | geçti | 399 ms |
| tsc packages/mapper/tsconfig.json | geçti | 271 ms |
| tsc apps/cli/tsconfig.json | geçti | 365 ms |
| tsc apps/web/e2e/tsconfig.json | geçti | 265 ms |
| tsc apps/web/tsconfig.json | geçti | 293 ms |
| dependency-cruiser | geçti | 737 ms |
| unit tests (core, adapters, architecture) | geçti | 1036 ms |
| vitest (91 files) | geçti | 65295 ms |
| playwright (6 files) | geçti | 105450 ms |

## 3. Test grupları

| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |
| --- | --- | --- | --- | --- | --- | --- |
| BRM-MIMARI | 3 | 18 | 18 | 0 | 0 |  |
| BRM-DIL | 3 | 23 | 23 | 0 | 0 |  |
| BRM-OLAY | 3 | 53 | 53 | 0 | 0 |  |
| BRM-SIR | 3 | 144 | 144 | 0 | 0 |  |
| BRM-KANCA | 4 | 54 | 54 | 0 | 0 |  |
| BRM-OTEL | 2 | 14 | 14 | 0 | 0 |  |
| BRM-KAYIT | 4 | 28 | 28 | 0 | 0 |  |
| ENT-DEPO | 2 | 55 | 55 | 0 | 0 |  |
| ENT-ALICI | 2 | 38 | 38 | 0 | 0 |  |
| BRM-OTURUM | 3 | 149 | 149 | 0 | 0 |  |
| BRM-KULLANIM | 3 | 24 | 24 | 0 | 0 |  |
| ENT-API | 11 | 57 | 57 | 0 | 0 |  |
| ENT-AKIS | 7 | 57 | 57 | 0 | 0 |  |
| ENT-KURULUM | 4 | 48 | 48 | 0 | 0 |  |
| GUV-YEREL | 12 | 89 | 89 | 0 | 0 |  |
| **GUV-SIR** | 9 | 64 | 64 | 0 | 0 |  |
| TKR-OYNAT | 4 | 17 | 17 | 0 | 0 |  |
| PRF-ALIM | 1 | 1 | 1 | 0 | 0 |  |
| CNL-CC | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |
| BRM-KOMUT | 4 | 114 | 114 | 0 | 0 |  |
| BRM-ANLATICI | 3 | 118 | 118 | 0 | 0 |  |
| ALT-ANLATICI | 1 | 6 | 6 | 0 | 0 |  |
| U2U-IZLE | 1 | 14 | 14 | 0 | 0 |  |
| U2U-KURULUM | 1 | 7 | 7 | 0 | 0 |  |
| U2U-DIL | 1 | 7 | 7 | 0 | 0 |  |
| ERS-ARAYUZ | 1 | 6 | 6 | 0 | 0 |  |
| GUV-XSS | 1 | 3 | 3 | 0 | 0 |  |
| PRF-ARAYUZ | 1 | 1 | 1 | 0 | 0 |  |
| BRM-PLAN | 4 | 89 | 89 | 0 | 0 |  |
| BRM-TAHMIN | 8 | 82 | 82 | 0 | 0 |  |
| BRM-TAKILMA | 1 | 16 | 16 | 0 | 0 |  |
| ALT-TAHMIN | 1 | 2 | 2 | 0 | 0 |  |
| **BRM-TARAYICI** | 7 | 267 | 267 | 0 | 0 |  |
| **BRM-CIZGE** | 1 | 22 | 22 | 0 | 0 |  |
| **BRM-DEDEKTOR** | 4 | 145 | 145 | 0 | 0 |  |
| **ENT-DIZIN** | 5 | 21 | 21 | 0 | 0 |  |
| **GUV-YOL** | 4 | 52 | 52 | 0 | 0 |  |
| **PRF-TARAMA** | 1 | 1 | 1 | 0 | 0 |  |
| **ALT-HARITA** | 1 | 51 | 51 | 0 | 0 |  |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- Bu kapıda canlı test yok.

## 5. Eşikler

- ALT-TAHMIN: forecasts 8, inRange 6, share 0.75, open 1, deviations 0 / 0.2857 / 0.1 / 0.1667 / 0.3125 / 0.2 / 0.0667 / 0.1667
- ALT-ANLATICI: flows 6, lines 86, matched 86
- PRF-TARAMA: files 10002, firstScanMs 1345, updateMs 128,175,133,123,129, slowestUpdateMs 175
- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 3.1, processingMaxMs 54.3, streamSamples 572, streamP95Ms 155, streamMaxMs 174
- PRF-ARAYUZ: lines 5051, coldOpenMs 135, burstMessages 12, burstBytes 50622, burstLargestBytes 23063, firstPageLines 2020, firstDrawMs 128, scrollP95Ms 17, scrollMaxMs 21, liveLines 101, sockets 1, map A6
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Denetçiler: `guvenlik-denetcisi` (G) ve `test-denetcisi` (T). Ayrıntılar karar 0022'de; madde numaraları "m." ile verildi. Bulgular konularına göre toplandı. Numara yalnız testlerde ya da karar 0022'de geçiyorsa yazıldı; numarasız notlar "G" ve "T" satırlarında.

| Bulgu | Konu | Nasıl düzeltildi |
| --- | --- | --- |
| G | Ağ yolu, sürücü kökü, ev klasörü ya da ajanın klasörü proje kökü olarak taranabiliyordu | `rootGuard` bu kökleri `remote` ya da `broad` diye reddeder; yalnız yolları karşılaştırır, diske sormaz. Reddedilen kökte tarama, izleyici ve saklanan harita olmaz. `POST …/scan` `409 root-refused` döner; `scan` komutu klasöre bakmadan çıkar (m.1–2) |
| G | Bir kökün altındaki ajan klasörü, ajanın ayar dosyası ve motorun klasörü yürünüyordu | `privateUnder`: bu yollar yürünmez, izlenmez, sunulmaz (m.3) |
| G | `prod.env`, `.envrc`, `.asc`, `.gpg`, `.ppk`, `kubeconfig`, `.pgpass`, `.credentials.json`, motorun klasörü ve GitHub CLI'nin `hosts.yml` dosyası hassas sayılmıyordu | Hassas listeye eklendi. Ajanın kendi dosyalarını Claude Code bağdaştırıcısı verir (İ-10). Dosya ucu sunarken yolu yeniden denetler; eski bir harita da yeni kurala uyar (m.4–6) |
| G | PGP özel anahtar bloğu, PuTTY anahtarı ve adresin kullanıcı yerindeki belirteç süzülmüyordu | Üç yeni süzgeç kuralı; `git@` gibi kısa bir kullanıcı adı kalır (m.7) |
| G2 | Kötü niyetli bir depo glob, YAML, bildirim ve kilit dosyalarıyla taramayı dakikalarca durdurabiliyordu | Glob parça parça eşlenir; YAML 64 düzeyde durur; bildirimler tek geçişte okunur; kilit dosyası bir kez ve en çok 4 MiB okunur (m.11–14). Her kötü biçim için süre testi var (`hostile-inputs`) |
| G5 | README satırları, betik adları ve kanıt alıntıları uçbirime denetim karakteri taşıyabiliyordu | `withoutControls` kaynaktan alırken ayıklar, `scan` her satırı yeniden ayıklar; `--json` `\uXXXX` kaçışıyla yazar (m.10) |
| G7 | Bağlantının içindeki `.gitignore` okunuyordu; izleyici bağlantının altındaki dosyayı okutuyordu | Kural dosyası `lstat` zinciriyle denetlenir; izleyici yolunda bağlantı olan değişikliği atlar ve dizinden siler (m.16–17) |
| T2 | Python'da `os.getenv("AD", "…")` ile yazılmış varsayılan, dosya ucundan değeriyle sunuluyordu | Ortak süzgece `env-default` kuralı: adı sır gibi duran değişkenin koddaki varsayılanı gizlenir (m.8). Motor testi (`map-python-default`) iki uydurma varsayılanın hiçbir harita ucunda, saklanan baytta ve dosya ucunun satırlarında olmadığını gösteriyor |
| T6 | Hangi oturumun projenin taramasını başlattığı sınanmıyordu | `map-scan-start`: beş test, docs/10 §9'daki koşul |
| T12 | İzleyicinin toplama penceresi tanımsızdı | İlk değişiklikle açılan sabit 300 ms; her yol pakete son hâliyle bir kez girer (m.23). `map-watch-batch`: üç test |
| T13 | Haritanın 5 saniyede bir yazılması sınanmıyordu | `map-save-interval`: iki test |
| T14 | Hassas dosyanın açılmadığını gösteren test, işaretin haritaya hiç girebildiğini göstermiyordu | Ayırt edici işaretler; aynı dosya hassas sayılmayınca işaretlerin haritaya girdiği karşı testte gösteriliyor |
| T16 | Örnek `.env` dosyası dosya ucundan değerleriyle sunuluyordu | Her değer `«gizli»` olur; adlar, yorumlar ve boş değerler kalır (m.9) |
| T | Çalıştırma türleri, Python veri araçları, kullanılmayan bağımlılık, ortam merceğinin `hasDefault` alanı ve katman önceliği tanımsızdı ya da sınanmıyordu | docs/10'a yazıldı (m.18–22). `run-kinds`, `stacks`, `libraries`, `env-lens` ve `layers` testleri; beklenenler kaynaktan ve belgeden elle |
| T | PRF-TARAMA'daki değişiklik süresinin neyi ölçtüğü belli değildi | Toplanan değişikliğin işlenmeye başlamasından yeni haritaya kadar; 300 ms toplama süresi girmez (m.24; docs/10 §13) |
| T | Kesilen taramanın listesinde kök klasör boş görünüyordu | "kök" diye yazılır, CLI'de ve arayüzde (m.25) |

Düzeltirken bulunanlar:

| Konu | Nasıl düzeltildi |
| --- | --- |
| Bildirim okumasında yanlışlar: Poetry'de `*`, satır sonu `\`, `pyproject.toml`'daki `keywords` satırı, Cargo'da `path =`, Gemfile'da birden çok kısıt ve iç içe blok, csproj'da `<Version>` alt öğesi | m.15; `manifests` testinde dört yeni test |
| Alt projedeki `prisma/` ve `supabase/` klasörleri, `requirements/` klasörü ve `deno.jsonc` yığın vermiyordu | m.15; `stacks` testinde üç yeni satır |
| GUV-XSS'teki README satırı hiçbir çalıştırma kuralına uymadığı için haritaya girmiyordu; test o satırı sınamadan geçiyordu | Satır artık `npm run dev -- "<iframe …>"`; test satırın çalıştırma listesinde metin olarak durduğunu da denetler |
| T16'nın beklenen değerinde insan hatası: genel süzgecin `=` çevresindeki boşlukları attığı hesaba katılmamıştı | Kaynaktan akıl yürütülerek düzeltildi: `DB_PASSWORD=«gizli»` (m.9) |
| İlk kapı koşusunda ERS-ARAYUZ'un koyu şema testi düştü. axe, biten oturumun akış satırlarını 180 ms'lik belirme animasyonunun ortasında ölçmüştü. Test animasyonlara tek bir anda bakıyordu; satırlar o andan sonra gelince yarım saydam ölçülüyordu (16 koşuda 1 kez yeniden üretildi) | Ölçüm, sayfa 300 ms boyunca animasyonsuz kalınca yapılır; biten oturumun taraması akış satırlarını da bekler. Kural aynı: hiç ihlal yok. 4 işçiyle 32 koşunun hepsi geçti (`331c5f2`) |

## 7. Doğrulananlar

- **Komutlar (commit öncesi, aynı kod):**
  - `node tools/check.ts`: bütün adımlar geçti.
  - Bütün birim testleri: 91 dosya, 1919 test geçti.
  - Uçtan uca: harita, erişim ve XSS testleri, 11 test geçti.
  - Değişen dosyalarda denetim karakteri taraması temiz.
- **Kapı:** `node tools/gate.ts A5` temiz ağaçta (`331c5f2`) koştu: biome, tür denetimleri, bağımlılık denetimi, 91 vitest dosyası (65,3 sn) ve 6 Playwright dosyası (105,5 sn) geçti. İlk koşu (`7d7be37`) ERS-ARAYUZ'un bir testinde kaldı; nedeni ve düzeltmesi §6'da.
- **Kapsama (birim takımı, satır, v8):**

  | Paket | Ölçülen | Hedef (docs/19 §10, A13) |
  | --- | --- | --- |
  | `core` | %99,6 (2082/2090) | %95 |
  | `adapters` | %98,5 (585/594) | %90 |
  | `engine` | %97,1 (2731/2813) | %80 |
  | `apps/cli` | %82,8 (453/547) | — |
  | `apps/web` | %3,3 (35/1057) | %60 (bileşen mantığı) |
  | `mapper` | %96,1 (2362/2457) | %85 |

  `apps/web` bileşenleri uçtan uca testlerde sınanıyor; hedef A13'ün ölçütü (ILERLEME §7).
- **ALT-HARITA (51 test):** yedi örnek projede dosyalar, yığınlar, alt projeler, kütüphaneler ve ortam değişkenleri elle yazılmış beklenen dosyalarla birebir eşleşiyor. İçe aktarma kenarlarında eşik docs/19 §5'teki gibi: eksik en çok %2, fazla en çok %5.
- **PRF-TARAMA:** 10.002 dosya; ilk tarama 1.345 ms (sınır 30 sn), en yavaş değişiklik 175 ms (sınır 500 ms).
- **G2:** kötü niyetli her biçim kendi süre sınırının (1–5 sn) altında bitiyor. 40 alt projenin paylaştığı 14 MiB'lık pnpm kilidi bir kez okunuyor ve her alt projenin sürümü doğru çıkıyor. 30.000 betikli bir `package.json` her komutu kendi satırıyla veriyor.
- **T2:** `map-python-default`: iki uydurma varsayılan, biri bilinen bir anahtar biçiminde, biri hiçbir süzgecin tanımadığı biçimde. İkisi de mercek cevabında, bütün harita uçlarında, saklanan haritada, dosya dizininde, veritabanı dosyasında ve dosya ucunun satırlarında yok. Ortam merceği değişkenlerin adını ve `hasDefault` alanını veriyor.
- U2U-HARITA (`harita.spec`) A6'nın kapı grubu. Bu kapıda yalnız elle koşuldu ve geçti.

## 8. Sapmalar ve açık sorular

- Bu kapının kararları karar 0022'de; tür "belgeden farklı davranış", Enes'in onayı gerekmiyor. A5 işlerinin kararları karar 0021'de.
- Hüküm koşullu: harita gerçek bir projede denenmedi. Yöntem örnek projelerle sınandı; gerçek projedeki isabet Enes'in denemesinde görülecek (§9).
- Ertelenen üç madde ILERLEME §7'de (karar 0022):
  - yalnız envanterdeki dillerin ortam okumaları görünmüyor (polyglot örneğinde `PORT`, `unusedInCode` listesine düşüyor);
  - defter (`.ipynb`) içe aktarmaları okunmuyor;
  - compose dosya adını tanıyan ifade iki yerde yazılı.
- `apps/web` birim kapsaması hedefin çok altında (§7). Ölçüt A13'ün.
- Açık soru yok.

## 9. Enes'in deneyeceği şey

1. **Kendi projende tarama:** depoda `pnpm seyir scan <kendi projenin klasörü>` çalıştır. Şunlara bak:
   - Yığınlar ve alt projeler doğru mu?
   - Çalıştırma komutları senin kullandıkların mı?
   - Katmanlar (arayüz, API, veri, yapay zekâ, test) dosyaları doğru yere koyuyor mu?
2. **Harita sayfası:** `pnpm seyir start` ile Atölye'yi aç ve **Harita** sayfasına geç. **Kütüphaneler** ve **Ortam** merceklerine bak. Ortam merceğinde hiçbir değişkenin değeri görünmemeli. Yalnız adı, nerede okunduğu ve varsayılanı olup olmadığı görünmeli.
3. **Koruma:** `pnpm seyir scan $HOME` çalıştır. Komut ev klasörünü taramadan, nedenini söyleyerek çıkmalı. (Örnek `.env` dosyasının `«gizli»` ile gösterilmesi A6'nın kod görüntüleyicisinde denenecek.)
