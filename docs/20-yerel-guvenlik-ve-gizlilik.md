# 20 · Yerel güvenlik ve gizlilik

Seyir kullanıcının makinesinde bir sunucu çalıştırır, ajanın gördüğü her şeyin özetini alır ve kullanıcının yapılandırma dosyalarına yazar. Bu doküman ürünün **kendisinin** nasıl güvende tutulacağını söyler. Projenin güvenlik görünümü ayrı konudur (docs/11).

## 1. Korunan şeyler

| Varlık | Neden değerli |
| --- | --- |
| Olay deposu | Komutlar, dosya yolları, istek önizlemeleri: kullanıcının ne üzerinde çalıştığının dökümü |
| Proje dosyaları | Seyir okuyabilir; dosya ucu üzerinden dışarı sızmamalı |
| Yerel belirteç | API'ye, MCP'ye ve alıcı uçlarına erişim |
| Kullanıcının ajan yapılandırması | Seyir yazar; bozulursa ajan çalışmaz ya da başka yere veri gönderir |
| Ajanın bağlamı | MCP cevapları ve mod üzerinden etkilenebilir |
| Kullanıcının kullanım hakkı | Model çağıran özellikler belirteç harcar |

## 2. Tehditler ve karşılıkları

| No | Tehdit | Karşılık | Test |
| --- | --- | --- | --- |
| TH-01 | Kullanıcının gezdiği bir web sayfası `127.0.0.1` üzerindeki API'ye istek atar | Her uçta belirteç; `Origin` ve `Host` denetimi; `application/json` zorunluluğu (basit istek sayılmaz); CORS başlığı verilmez | GUV-YEREL |
| TH-02 | DNS yeniden bağlama: saldırganın alan adı `127.0.0.1` adresine çözülür | `Host` başlığı yalnız `127.0.0.1:<port>` ve `localhost:<port>` | GUV-YEREL |
| TH-03 | Ağdaki başka makine sunucuya erişir | Yalnız geri döngü arayüzü dinlenir; `0.0.0.0` hiçbir ayarla açılmaz | GUV-YEREL |
| TH-04 | Makinedeki başka kullanıcı depoyu ya da belirteci okur | Dosyalar kullanıcıya özel izinle; ev klasörü altında. POSIX'te klasör 0700, dosyalar 0600. Windows'ta Seyir ayrıca ACL yazmaz; ev klasörünün ACL'si kalıtımla gelir (ölçüldü: yalnız SYSTEM, Administrators ve kullanıcının kendisi; karar 0033 madde 33) | ENT-DEPO (POSIX izinleri) |
| TH-05 | Dosya ucu üzerinden proje dışı dosya okunur | Yol çözümlenir (`realpath`), kökün altında olduğu denetlenir; simgesel bağ kök dışına çıkıyorsa ret; hassas dosyalar hiç verilmez | GUV-YOL |
| TH-06 | Sır depoya, günlüğe, API'ye ya da rapora girer | Sır süzgeci olay hattının zorunlu adımıdır; hassas dosya içeriği hiçbir kanaldan alınmaz; içerik günlükleri açılmaz (docs/06 §3.1) | GUV-SIR |
| TH-07 | Ajanın ya da projenin ürettiği metin arayüzde betik çalıştırır | Bütün dış metin düz metin olarak basılır; `dangerouslySetInnerHTML` yok; Markdown gösterimi yok (yalnız kendi şablonlarımız); sıkı içerik güvenlik politikası | GUV-XSS |
| TH-08 | Önizlenen uygulama Seyir'e erişir | Ayrı köken; `sandbox` öznitelikli çerçeve; belirteç `sessionStorage` içinde ve yalnız Seyir kökeninde; önizleme kökeninden gelen istek `Origin` denetiminde ret | GUV-ONIZLEME |
| TH-09 | Proje içeriği MCP cevabı üzerinden ajana talimat verir | Veri işaretleme; kırpma; araçlar yan etkisiz (docs/12 §7) | GUV-ENJ |
| TH-10 | Kurulum kullanıcının ayar dosyasını bozar | Ayrıştır, değiştir, atomik yaz; yedek; fark ve onay; bozuk JSON'a dokunmama; adla geri alma (docs/06 §7) | ENT-KURULUM |
| TH-11 | Kötü niyetli bir depo Seyir'i tarama sırasında sömürür | Tarama yalnız okur; hiçbir proje dosyası çalıştırılmaz; betikler koşturulmaz; sınırlar (dosya sayısı, boyut, süre); ayrıştırıcı hataları yakalanır | BRM-TARAYICI |
| TH-12 | Seyir'in başlattığı geliştirme sunucusu istenmeyen komut çalıştırır | Komut kullanıcıya gösterilir ve onaylanır; yalnız projenin kendi betikleri; kabuk birleştirme yok (argüman listesi) | ENT-ONIZLEME |
| TH-13 | Sahte olay gönderilerek kullanıcı yanıltılır (örneğin sahte "izin bekliyor") | Alıcı uçları belirteç ister; olaylar yalnız gösterilir. Tek istisna önizleme yolculuğudur (karar 0045): tur sonu olayı, uygulama tezgâhta çalışırken kökünün tek bir karesini çektirir. Bu en çok dakikada bir olur, yalnız önizleme kökenine gider, dışarıya istek çıkmaz, kişinin dosyasına yazılmaz | GUV-YEREL |
| TH-14 | API deneme alanı iç ağa istek atmak için kullanılır | Hedef yalnız `127.0.0.1` ve algılanan port; yönlendirme izlenmez | GUV-ONIZLEME |
| TH-15 | Mod üzerinden oturuma istenmeyen mesaj gider | Görev iletimi varsayılan kapalı; mesaj Seyir adıyla gider; kuyruğa yalnız kullanıcı yazar | CNL-MOD |
| TH-16 | Bağımlılık zinciri | Az bağımlılık; kilit dosyası; kurulum betiği çalıştıran paketlere izin listesi; yayından önce denetim | A13 |
| TH-17 | Çalışma klasörüne ya da PATH'teki göreli bir klasöre konmuş sahte program (`powershell.exe`, `git.exe`) Seyir'in yerine çalışır | Programlar mutlak yolla bulunur; göreli PATH girdileri yok sayılır; Windows'ta `NoDefaultCurrentDirectoryInExePath`; çocuk sürecin klasörü ev klasörü (karar 0015) | GUV-YEREL |
| TH-18 | Olaydaki ağ yolu (`\\sunucu\paylaşım`) yoklanınca Windows kimlik bilgisini o sunucuya gönderir | Ağ yolları için dosya sistemi yoklanmaz; içe aktarma ağ yolunu reddeder (karar 0015) | GUV-YEREL |
| TH-19 | Kullanıcının başka bir OTLP toplayıcısı varken belirteç taşıyan başlık o toplayıcıya gider | Bizim olmayan `OTEL_EXPORTER_OTLP_*` değişkeni çakışma sayılır, kurulum yazmaz; geri alma bizim başlığımızı siler (karar 0015) | ENT-KURULUM |
| TH-20 | Kurulum farkı, ayar dosyasındaki sırları ekrana ya da günlüğe döker | Farkta `env` değerleri gizlenir; günlükte yalnız dosya adı, değişiklik türü ve SHA-256 özeti (karar 0015) | GUV-SIR |
| TH-21 | Ayar dosyası bir bağdır; yazma başka bir dosyayı değiştirir | Simgesel ya da sabit bağda kurulum durur; plandan sonra bağa dönüşen dosyaya yazılmaz (karar 0015) | ENT-KURULUM |
| TH-22 | Proje içeriğiyle yönlendirilen ajan, ortamındaki yerel belirteçle güvenlik açığı sorgusunu açar ya da bulguları kapatır | Ajan kullanıcıyla aynı haklarla çalışır ve belirteç dosyasını okuyabilir; ayrı bir belirteç gerçek bir sınır olmaz (aşağıdaki kapsam dışı notu). Bunun yerine her değişiklik görünür ve geri alınır: her ayar değişikliği, kapatma ve geri açma motor günlüğüne tek satır düşer; sorgunun açık olduğu Bağlantı sayfasında yazar; kapatılan bulgu gerekçesi ve tarihiyle ayrı listede durur ve geri açılır; karne geçmişi sıçramayı gösterir (karar 0026) | ENT-API |
| TH-23 | Motor kapalıyken aynı makinedeki başka bir süreç (başka bir kullanıcınınki de olabilir) Seyir'in portunu dinlemeye başlar; ajanın kancaları, telemetrisi ve MCP isteği, belirteci taşıyan başlıkla birlikte ona gider | **Tam karşılığı yok** (kalan risk). Kanca ve kayıtlar sabit portu bilir; ajan karşıdakinin Seyir olduğunu doğrulayamaz. Seyir'in yaptığı: motor başlarken port doluysa başlamaz ve bunu söyler (§3, son madde); kilit dosyası canlı ama portu dinlemeyen bir sahibi motor saymaz, dinleyen yabancıyı motor diye kullanmaz (A13 kilit düzeltmesi); `seyir doctor` portun durumunu yazar. Kullanıcıya önerilen: paylaşılan çok kullanıcılı makinede motoru açık tutmak ya da `SEYIR_PORT` ile başka port seçmek; port başkasınca tutulduysa `~/.seyir/token` dosyasını silip motoru başlatmak ve `seyir setup` ile yeni belirteci yazmak | GUV-YEREL (port doluyken başlamama, yabancı dinleyiciyi motor saymama) |
| TH-25 | Windows uygulamasının kurulum klasöründeki motor dosyaları değiştirilir; imzalı uygulama değiştirilmiş motoru çalıştırır | Uygulamanın kendi kodu bütünlüğü denetlenen asar dosyasındadır; motor asar dışındadır ve denetlenmez (karar 0033 madde 28). Kurulum kişi başınadır; klasöre yalnız aynı kullanıcı ve yönetici yazabilir, bu da yukarıdaki kapsam dışı sınıfa girer. Motor dosyalarının özet listesiyle karşılaştırılması sonraki iştir (ILERLEME §7) | çalıştırılmadı (kalan risk) |
| TH-24 | Emniyet kemeri ajanı durduran bir sınır sanılır | Kurallar kalıptır ve atlatılabilir (docs/15 §2.2): ajan kullanıcıyla aynı haklarla çalışır, komutu bir betiğe yazıp çalıştırabilir ya da ayarları değiştirebilir. Kemer dikkat çeker, karar kaydı tutar; korunma ajanın kendi izin ayarlarından ve kullanıcının onayından gelir. Arayüz, README ve SECURITY.md kemeri güvenlik sınırı olarak sunmaz | BRM-DIL (ileti kataloğunda "güvenli" iddiası yok) |

Kapsam dışı: aynı kullanıcı adına çalışan kötü niyetli yerel yazılım. O yazılım zaten kullanıcının dosyalarını ve ajan yapılandırmasını okuyabilir; Seyir bunu engelleyemez ve engellediğini söylemez.

## 3. Sunucu sertleştirme

- `listen(port, '127.0.0.1')`. IPv6 geri döngü (`::1`) ayrıca dinlenmez.
- Belirteç: 32 bayt rastgele, ilk çalıştırmada üretilir, `~/.seyir/token` içinde. Karşılaştırma sabit zamanlıdır (`timingSafeEqual`; `packages/engine/src/server/token.ts`).
- `Host` ve `Origin` denetimi her isteğin başındadır; MCP ucu için kitaplığın kendi denetimleri kullanılır (`localhostHostValidation`, `localhostOriginValidation`).
- CORS: `Access-Control-Allow-Origin` hiçbir uçta gönderilmez. Atölye aynı kökendendir.
- WebSocket: yükseltme isteğinde `Origin` denetlenir; ilk ileti belirteçtir.
- Gövde boyutu, başlık boyutu ve istek süresi sınırlıdır.
- Hata cevapları iç ayrıntı (yığın izi, dosya yolu) taşımaz.
- Port doluysa motor bir sonraki boş portu **seçmez**: kanca ve MCP kayıtları sabit portu bilir. Kullanıcıya portun dolu olduğu söylenir ve `SEYIR_PORT` ile değiştirme yolu gösterilir (değişince kurulum yeniden uygulanır). Portu tutan sürecin adı bu sürümde söylenmez (karar 0033 madde 33); README'deki `netstat` ve `lsof` komutları onu gösterir.

## 4. Tarayıcı tarafı

- İçerik güvenlik politikası docs/18 §7'de. Satır içi betik ve `eval` yok.
- Belirteç `sessionStorage` içindedir; adres çubuğundaki tek kullanımlık kod okunduktan sonra adresten silinir.
- Önizleme çerçevesi dışında üçüncü taraf içerik yüklenmez: yazı tipi, simge ve betiklerin hepsi pakettedir.
- Dış bağlantılar `rel="noopener noreferrer"` ile yeni sekmede açılır.

## 5. Veri ve saklama

| Veri | Nerede | Ne kadar | Kullanıcı ne yapabilir |
| --- | --- | --- | --- |
| Olaylar | `seyir.db` | 90 gün (ayarlanır; 0 = oturum bitince sil) | Proje ya da tümünü sil; JSON olarak dışa aktar |
| Oturum izleri (`session_trail`: oturumun dokunduğu dosyalar, okuma ve yazma sayıları; içerik yok) | `seyir.db` | Olaylarla aynı süre, oturumun bitişinden sayılır | Proje ya da tümünü sil |
| Oturum özetleri, kullanım toplamları | `seyir.db` | Süresiz | Sil |
| Tahmin kayıtları (`forecast_check`: tahmin ve gerçekleşen değer) | `seyir.db` | Sonuçlanmayan 8 gün, sonuçlanan 90 gün | Proje ya da tümünü sil |
| Sınır ölçümleri (`limit_sample`: pencere, yüzde, sıfırlanma anı) | `seyir.db` | Süresiz; proje bilgisi taşımaz, hesabındır | Tümünü sil |
| Harita ve bulgular | `seyir.db` | Son sürüm ve kontrol noktaları | Sil; yeniden tara |
| Ekran görüntüleri | `shots/` | 500 MB sınırı | Sil |
| Önizleme yolculuğu kareleri | `journey/` | Proje başına 160 kare ve 80 MB; aşılınca ilk kare kalarak seyrekleşir | Sil (proje ya da hepsi) |
| Ayar yedekleri (değiştirilen ayar dosyasının tam kopyası; dosyada anahtar varsa kopyada da vardır) | `backups/` | Son 20 | Sil |
| Depo kopyası (yükseltmeden önce, bütün kayıtlar) | `seyir.db.bak-<şema sürümü>` | Son 2 | Her silmede silinir |
| Günlük | `logs/` | 7 gün, 10 MB | Sil |

- Saklanmayanlar: dosya içerikleri, düzenleme metinleri, araç çıktıları, tam istek metinleri, `.env` değerleri, kimlik bilgileri.
- "Her şeyi sil" depoyu, ekran görüntülerini, yolculuk karelerini, günlükleri ve yedekleri siler; bir projeyi silmek o projenin ekran görüntülerini ve yolculuk karelerini de siler; ajan yapılandırmasındaki Seyir girdilerini kaldırmayı ayrıca önerir.
- Kaldırma: `seyir setup --undo` ve ardından `~/.seyir` klasörünün silinmesi geride hiçbir şey bırakmaz. README bunu yazar.

## 6. Dış istekler

Varsayılan: **hiçbiri**. Her biri ayrı anahtardır; açarken ne gittiği yazılır.

| Anahtar | Ne zaman | Giden | Gitmeyen |
| --- | --- | --- | --- |
| Güvenlik açığı sorgusu (`outbound.advisories`) | Tarama sonrası, proje başına günde en çok bir | OSV'ye: ekosistem, paket adı ve kilit dosyasındaki tam sürüm | Proje adı, yollar, kod; sürümü aralık olan paket hiç sorulmaz |
| Kütüphane açıklaması | Sözlükte olmayan paket için | Kayıt defterine: paket adı | Aynı |
| Güncelleme denetimi | Yalnız Windows uygulamasında: düğmeyle ya da kişinin açtığı açılış denetimiyle (karar 0033 madde 18) | Derlemede verilen yayın adresine (yalnız https): uygulamanın sürüm sorgusu; `User-Agent` ürün komutu ve sürümüdür; `x-user-staging-id` başlığı gider ama her kurulumda aynı sıfır kimliktir (`00000000-…`), kitaplığın kuruluşa özgü rastgele kimliği gitmez | Kuruluşu ayırt eden kimlik, kullanım, proje verisi |
| Anlatıcı+ (B1) | Bu sürümde yok; anahtarı da yok | Model sağlayıcısına: süzülmüş cümleler ve dosya adları | Dosya içeriği, komut çıktısı |

npm paketinin bu sürümde güncelleme denetimi yoktur. Windows uygulamasının denetimi motorun `Registry` portundan değil, uygulamanın ana sürecindeki güncelleyiciden geçer; motor günlüğüne aynı biçimde tek satır düşer (adres ve giden paket). Bu istisnanın gerekçesi karar 0033 madde 29'dadır. Bu derlemede yayın adresi yoktur; denetim hiçbir şey göndermez.

Güvenlik açığı sorgusunun ayrıntıları (karar 0025): toplu sorgu `POST https://api.osv.dev/v1/querybatch` (parça başına en çok 1.000 paket), önem için en çok 50 açığın ayrıntısı `GET https://api.osv.dev/v1/vulns/<id>`. Her istek 10 saniyede kesilir, yanıt en çok 5 MB olabilir, başka adrese yönlendirme izlenmez. `User-Agent` yalnız ürün komutu ve sürümüdür. Her istek motor günlüğüne tek satır düşer: adres ve giden paketler (`ad@sürüm`). Kütüphane açıklaması A7'de kapalı kalır.

Telemetri, çökme raporu ve kullanım istatistiği **yoktur**. İleride eklenecekse ayrı bir karar kaydı ve açık onay gerekir. `core`, `mapper` ve `adapters` paketleri ağ kitaplığı almaz (BRM-MIMARI); dış istek yalnız `engine` içindeki `Registry` portundan geçer ve tek bir yerde günlüğe yazılır ("şu adrese şu gitti").

## 7. Yapılandırmaya yazma

docs/06 §7'deki kuralların güvenlik özeti:

- Seyir yalnız şu dosyalara yazar: ajanın kullanıcı düzeyi ayar dosyası; kullanıcı onayıyla projenin talimat dosyası (sözleşme bölümü); kendi `~/.seyir` klasörü; kullanıcının seçtiği rapor yolu.
- Proje dosyalarına başka hiçbir yazma yoktur: Seyir kod düzeltmez, commit atmaz, dal değiştirmez. Kontrol noktasının git başvurusu (docs/15 §4) çalışma ağacına ve dizine dokunmaz; git'in kendi deposuna bir nesne ve `refs/seyir/checkpoints/<kimlik>` başvurusu ekler. İzlenen bir `.env` dosyası bu nesnenin içine girer (git'in zaten tuttuğu içerik); Seyir onu okumaz ve göstermez, fark ekranı hassas dosyaları vermez.
- Her yazma `setup_change` tablosuna ve günlüğe düşer.

## 8. Yayın öncesi denetim (A13)

- Dört denetçi alt ajanla bütün kod; bu dokümandaki her tehdit için testin varlığı ve geçtiği.
- Bağımlılık listesi ve lisansları; kurulum betiği çalıştıran paketler.
- Paketlenmiş uygulamada: açık portlar yalnız geri döngüde; dosya izinleri; kaldırma sonrası kalıntı.
- Elle deneme: başka bir tarayıcı sekmesinden `fetch('http://127.0.0.1:47318/api/v1/projects')` → ret; farklı `Host` başlığıyla `curl` → ret.
