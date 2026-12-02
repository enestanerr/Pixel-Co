# Kapı raporu · A1

## 1. Özet

**Koşullu geçti.** `node tools/gate.ts A1` geçti: 11 adım, 9 test grubu, kapı paragrafındaki 7 grupta 317 test, 0 kalan, 0 atlanan. İki denetçi (güvenlik, test) 27 bulgu verdi; 25 bulgu düzeltildi ve testlendi (G9 kısmen: ham kayda Bash ile okuma yolu açık kaldı), 2 bilgi notu sonraki aşamalara ertelendi (§6). Kapı iki nedenle koşullu: Enes'in kendi geçmişini içe aktarıp `/usage` ile karşılaştırması ve A1.10'daki gerçek kayıt oturumu Enes'in elinde (karar 0003, ILERLEME §5 satır 4–7 "Bekliyor"). Örnek veri belgeden elle yazıldı; gerçek alan adları kayıtla doğrulanacak.

<!-- gate:auto:start -->
Komutun hükmü: **geçti** · aşama A1 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 119 ms |
| tsc tsconfig.json | geçti | 190 ms |
| tsc packages/adapters/tsconfig.json | geçti | 146 ms |
| tsc packages/core/tsconfig.json | geçti | 201 ms |
| tsc packages/engine/tsconfig.json | geçti | 168 ms |
| tsc packages/mapper/tsconfig.json | geçti | 108 ms |
| tsc apps/cli/tsconfig.json | geçti | 160 ms |
| tsc apps/web/tsconfig.json | geçti | 101 ms |
| dependency-cruiser | geçti | 480 ms |
| unit tests (core, adapters, architecture) | geçti | 603 ms |
| vitest (17 files) | geçti | 2127 ms |

## 3. Test grupları

| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |
| --- | --- | --- | --- | --- | --- | --- |
| BRM-MIMARI | 2 | 16 | 16 | 0 | 0 |  |
| BRM-DIL | 2 | 18 | 18 | 0 | 0 |  |
| **BRM-OLAY** | 3 | 53 | 53 | 0 | 0 |  |
| **BRM-SIR** | 3 | 113 | 113 | 0 | 0 |  |
| **BRM-KANCA** | 3 | 42 | 42 | 0 | 0 |  |
| **BRM-OTEL** | 1 | 10 | 10 | 0 | 0 |  |
| **BRM-KAYIT** | 3 | 26 | 26 | 0 | 0 |  |
| **ENT-DEPO** | 1 | 41 | 41 | 0 | 0 |  |
| **ENT-ALICI** | 1 | 32 | 32 | 0 | 0 |  |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- Bu kapıda canlı test yok.

## 5. Eşikler

- Bu kapıda ölçüm yok.
<!-- gate:auto:end -->

## 6. Denetçi bulguları

İki denetçi koştu: güvenlik denetçisi `23ac915..96d8aa7` aralığını, test denetçisi A1 testlerini inceledi. Düzeltmeler `f5a0d3c` commit'inde.

**Güvenlik denetçisi**

| No | Önem | Bulgu | Durum |
| --- | --- | --- | --- |
| G1 | Orta | Süzgeç `curl -u a:b`, `aws configure set … <değer>`, `sshpass -p`, `docker login -p`, JSON içindeki `"password":"…"` ve `mysql -p…` biçimlerini kaçırıyordu | Düzeltildi: `user-password`, `config-value`, `password-flag`, `json-field`, `mysql-password` kuralları; BRM-SIR'de kural başına gizle/dokunma örneği, GUV-SIR'de kancadan depoya uçtan uca |
| G2 | Orta | Süzgeç ve sınıflandırıcı karesel geri izleme yapıyordu; 300 KB komutta 204 cevabı 15 sn gecikti | Düzeltildi: her kural sınırlı ve doğrusal; ad kuralları gizli sözcükten başlar; önizleme önce süzülüp sonra kırpılır, uzun metin süzülmeden önce kesilir (`MAX_TEXT` 8192); sınıflandırıcı ilk 8 KiB'ye bakar. 1,5 MB'lık üç kötü niyetli komut 30–33 ms'de 204 alıyor |
| G3 | Orta | Kılavuz kancaları kullanıcı ayarına koyduruyordu; o sürede açılan her oturum ham kayda düşerdi | Düzeltildi: kancalar ve telemetri yalnız deneme klasörünün `.claude\settings.local.json` dosyasına girer; ham kaydı silme adımı eklendi |
| G4 | Düşük | Geri alma adımı yedeği körlemesine geri yüklüyordu | Düzeltildi: kullanıcı ayarına hiç yazılmıyor; telemetri yedek yolu gerekirse "yalnız eklenen satırları adlarıyla sil" deniyor |
| G5 | Düşük | `--shape` ve `--compare` veriden gelen anahtarları ve kayıt gövdesini grup adı olarak gösterebiliyordu | Düzeltildi: alan adına benzemeyen anahtar `<anahtar>`, grup adı yalnız `event.name` ve `hook_event_name` alanından |
| G6 | Düşük | OTLP hata ayrıntısı süzülmeden kırpılıyordu; yarım anahtar depoya gidebiliyordu | Düzeltildi: `redactClip` |
| G7 | Düşük | Belirteç dosyası ve ev klasörü yalnız oluşturulurken daraltılıyordu; kaydedici dosyaları varsayılan izinle oluşuyordu | Düzeltildi: her açılışta 0600/0700; kaydedici 0700/0600. Windows'ta izin biti denetlenmedi, POSIX'te test koşmadı (bu makine Windows) |
| G8 | Bilgi | Kimlik alanı muafiyeti her derinlikte geçerliydi | Düzeltildi: yalnız üst düzeyde |
| G9 | Bilgi | `--scrub` kopyası tam istemi, dosya metnini ve araç çıktısını tutuyordu; ham kayda Bash ile okuma kuralı kapalı değil | Düzeltildi: içerik alanlarında yalnız uzunluk. Bash yolu açık kalır (ertelendi): ret kuralı Read aracını kapatır, ajan kuralı (CLAUDE.md) ham kaydı yalnız `tools/record.ts` ile okutur |

**Test denetçisi**

| No | Bulgu | Durum |
| --- | --- | --- |
| T1 | JSON ve mysql biçimindeki sırlar için yanlış negatif | Düzeltildi (G1 ile) |
| T2 | Kurallar birbirinin yerine gizleyebildiği için tek tek sınanmıyordu | Düzeltildi: her kural yalnız kendi örneğiyle, `hits` dahil |
| T3 | 9 kanca olayında yalnız `kind` bakılıyordu | Düzeltildi: 13 örnek yükün her biri elle yazılmış tam taslakla |
| T4 | 18 olaydan 4'ünün örnek yükü yoktu; hassas dosya, yazılan metin ve istem önizlemesi kanca düzeyinde sınanmıyordu | Düzeltildi: dört örnek yük; `.env` okuma ve yazma, ayırt edilebilir `content`/`old_string`, 200'de kırpılan süzülmüş istem, `auto` sıkıştırma |
| T5 | Göç geri alma testi tablonun gerçekten silindiğini göstermiyordu | Düzeltildi: aynı adla geçerli 2. göç kuruluyor |
| T6 | Ekli kullanıcı adı ("Kerem'in", "Kerembe") temizlenmiyordu | Düzeltildi |
| T7 | Rapordaki "3 MiB gövdedeki sır depoda yok" iddiasının testi yoktu | Düzeltildi: GUV-SIR kuyruktaki sırrı ve DB/WAL dosyasını tarıyor; §7 buna göre yazıldı |
| T8 | OTLP: kuruş ve mikro maliyet ayırt edilmiyor, sayı biçimleri ve hata ayrıntısı sınanmıyordu | Düzeltildi |
| T9 | Durum satırı: bağlam belirteci toplamdan mı istekten mi geliyor ayırt edilmiyordu; ret örneği yoktu | Düzeltildi |
| T10 | Köken testinde port 0 kullanılıyordu | Düzeltildi: gerçek port |
| T11 | Bozuk içerikli belirteç dosyası sınanmıyordu | Düzeltildi |
| T12 | İ-06 yük testi zamana bağlıydı | Düzeltildi: işleme tutulurken 300 kanca 204 alıyor ve depo boş kalıyor |
| T13 | Kuyruk sınırı testi kesin sayı vermiyordu | Düzeltildi: 2 çift katlanır, 9 taslak bekler, t3 ve t4 kalır |
| T14 | 0600 denetiminin Windows'taki anlamı raporda yoktu | Düzeltildi: §7 |
| T15 | Kapı aracı çok gruplu dosyanın testlerini her gruba sayıyordu | Düzeltildi: test, dış `describe` etiketindeki gruba sayılır |
| T16 | Zayıf iddialar (saat testi, her örnek yükün en az bir olay vermesi) | Düzeltildi |
| T17 | Bilgi: kapsama ölçülmüyor; çekirdek yalnız kendi testleriyle %94,9 | Ertelendi: kapsama hedefleri (docs/19 §10) son kapının ölçütü (PLAN A13) |
| T18 | Bilgi: 90 günlük saklama süresi yok | Ertelendi: A2.3 süpürmesinde |

## 7. Doğrulananlar

Ajanın bu makinede (Windows 11, Node 26.13.0) gördükleri:

- `node tools/gate.ts A1`: 11 adım ve 9 test grubu geçti. Kapı paragrafındaki 7 grupta 317 test var (her test bir kez, kendi grubunda sayılır); 0 kalan, 0 atlanan. Tüm depo: 21 dosya, 425 test (A2.1–A2.2 ve A2'nin GUV-SIR testleri dahil).
- Tüm depo Node 24.22.3 ile de geçti: 21 dosya, 425 test (taşınabilir Node, geçici klasörde).
- Cevap işlemeyi beklemiyor (İ-06): işleme durdurulmuşken 25 eşzamanlı çağıranın 300 kancası 204 aldı ve depo boş kaldı; işleme bırakılınca 300 olay yazıldı. 300 bağlantı aynı anda açılınca Windows dinleme kuyruğu bağlantı reddettiği için test 25 işçiyle koşar.
- Sır (GUV-SIR, uçtan uca): elle yazılmış altı giriş biçimindeki parolalar; 3 MiB'lık kancanın kuyruğundaki sır; 1,5 MB'lık komutun başındaki sır. Üçünde de veritabanı dosyası, WAL dosyası ve okunan satırlar tarandı, sır bulunmadı.
- Süzgecin maliyeti: 1,5 MB'lık base64url, tireli ve `curl` dolu komutlar 30–33 ms'de 204 aldı. 256 KiB'lık sekiz kötü niyetli metin, süzgeçte en çok 28 ms sürdü.
- Dosya izinleri: belirteç dosyası ve ev klasörü her açılışta yalnız sahibine daraltılır. Bu makinede yalnız Windows'un salt-okunur biti denetlendi; 0600 ve 0700 iddiası POSIX'te koşmadı. Windows'ta kullanıcı profilinin erişim listesi korur.
- Kayıt aracı uydurma bir kayıtla uçtan uca denendi: yeni alan `added`, bilinmeyen olay `groupsOnlyRecorded` altında çıktı. Kılavuzdaki ayar bloğu araçla birebir aynı ve docs/06 §2.1 ile §3.1'e uyuyor (test denetliyor).

Görülmeyenler (ILERLEME §5, satır 4–7 "Bekliyor"):

- Gerçek kanca yükleri ve alan adları, gerçek OTLP öznitelikleri, `env` değişkenlerinin terminalde ve VS Code panelinde etkisi. Örnek veri belgeden elle yazıldı; Enes'in kaydıyla karşılaştırılacak.
- Telemetri ayarının proje düzeyindeki `settings.local.json` dosyasından okunup okunmadığı. Kayıtta `otlp:` grupları gelmezse kılavuzun 7. adımı yedek yolu anlatır.
- Enes'in kendi geçmişinin içe aktarılması ve toplamın `/usage` ile karşılaştırılması.

## 8. Sapmalar ve açık sorular

- Karar 0004: kayıt dosyasından `cwd` okunur; içe aktarma bayt konumuyla kaldığı yerden sürer; A1'de `seyir import` veritabanını kendisi açar, A2.8'de çalışan motora devreder.
- Kök `package.json` geliştirme bağımlılıklarına `@seyir/core`, `@seyir/engine` (çalışma alanı bağı) ve `hono` 4.13.19 eklendi; `tools/record.ts` bunları içe aktarabilsin diye. Yeni bir dış bağımlılık değil: `hono` motorla aynı sürüm.
- Kayıt kılavuzu kancaları ve telemetri ayarını docs/06 §3.1 gibi kullanıcı düzeyine değil, deneme klasörünün `.claude\settings.local.json` dosyasına koyar (G3). Ürünün kurulumu docs/06 §3.1'e uymaya devam eder; bu yalnız kayıt içindir.
- Kapı "koşullu" kalır: kapı paragrafındaki "Enes kendi geçmişini içe aktarır ve toplamı `/usage` ile karşılaştırır" adımı ve A1.10'daki gerçek kayıt Enes'in elinde (karar 0003).

## 9. Enes'in deneyeceği şey

1. Kapıyı kendin koştur: `pnpm install`, sonra `pnpm gate A1`. Son satır `gate A1: geçti` olmalı.
2. Geçmişini deneme klasörüne içe aktar ve `/usage` ile karşılaştır (PowerShell):
   `$env:SEYIR_HOME = "$env:TEMP\seyir-deneme"; pnpm seyir import`
   Tanınan satır oranı ve model başına istek ile token toplamları basılır. Oran %80'in altındaysa uyarı çıkar. Deneme bitince `$env:TEMP\seyir-deneme` klasörünü silebilirsin.
3. [tools/record.md](../tools/record.md) adımlarıyla bir deneme klasöründe kayıt oturumu yap (yaklaşık 15 dakika). Kullanıcı ayar dosyana dokunulmaz; bitince deneme klasöründeki ayar dosyasını sil ve ajana "kayıt hazır: kayit1" de.
