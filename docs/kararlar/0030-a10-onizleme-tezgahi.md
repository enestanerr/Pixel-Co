# 0030 · A10'un kuralları: önizleme tezgâhı

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A10.1–A10.6
- **Durum:** kabul edildi
- **Tür:** yeni bağımlılık · belgeden farklı davranış · doküman boşluğunu doldurma

## Bağlam

docs/14 önizleme tezgâhını anlatır: geliştirme sunucusunu bulmak ya da onayla başlatmak, uygulamayı başka bir kökenden çerçevede göstermek, ekran görüntüsü almak, kontrol noktalarına bağlı görsel zaman tüneli ve API deneme alanı. docs/04 iki port öngörür: `Browser` (`SystemBrowser` `playwright-core` ile, `NoBrowser`) ve `ProcessRunner` (`ExecaRunner`, `FakeRunner`). Yerleşik kurallar (CLAUDE.md) bunun üzerine gelir: dış istek yok, her uç belirteç ister, proje verisi makineden çıkmaz, izlenen projenin çalışma ağacı değiştirilmez. Bu karar bu kuralların tezgâhta nasıl tutulduğunu ve docs/14'ün açık bıraktıklarını yazar. Sözleşme `packages/core/src/api/preview.ts` içindedir.

## Karar

### Bağımlılık ve portlar

1. **Yeni bağımlılık: `playwright-core` 1.65.1** (motor). Seçenekler: (a) `playwright-core` — docs/04'ün seçimi, sistemde kurulu tarayıcıyı (`channel: 'msedge'`, yoksa `'chrome'`) sürer, tarayıcı indirmez; (b) Chrome DevTools protokolünü elle konuşmak — bakım yükü ve hata yüzeyi büyük; (c) ekran görüntüsünü kaldırmak — zaman tüneli değerini yitirir. (a) seçildi. Sürüm depoda uçtan uca testlerin getirdiği sürümle aynıdır. Paket yalnız ekran görüntüsü alınırken dinamik olarak yüklenir; motorun açılışına girmez. Tarayıcı bulunamazsa `NoBrowser` çalışır ve geri kalan her şey çalışır.
2. **`ProcessRunner` `node:child_process` ile** (`execa` eklenmez; docs/04'ten farklı). Komut her zaman kabuksuz, programın mutlak yoluyla çalışır. Windows'ta `.cmd` ya da `.bat` bir program (`npm.cmd`, `pnpm.cmd`) yalnız `cmd.exe /d /s /c` ile çalışabilir; bu yol yalnız her argüman güvenli bir sözcükse (harf, rakam ve `-_.:/=@+,` dışında karakter yok) açılır, yoksa aday `blocked` olur ve kişi komutu kendisi çalıştırıp bağlanır. Programlar PATH'te karar 0029 madde 33'teki kuralla aranır (yalnız mutlak, yerel klasörler).
3. **Süreç ağacı.** Motorun başlattığı sunucu, motor kapanınca ve "Durdur"da süreç ağacıyla durdurulur: Windows'ta `%SystemRoot%\System32\taskkill.exe /pid <pid> /T /F`, öteki sistemlerde süreç grubuna sinyal. Ajanın ya da başka birinin başlattığı sunucuya dokunulmaz; "Durdur" yalnız bağlantıyı keser.

### Sunucuyu bulmak ve başlatmak

4. **Adaylar** şu sırayla: Claude masaüstü uygulamasının başlatma dosyası (`.claude/launch.json`: `runtimeExecutable`, `runtimeArgs`, `port`, `cwd`, `url`; okuyucu `packages/adapters/src/claude-code/` içinde), `package.json` içindeki `dev`, sonra `start` (paket yöneticisi kilit dosyasından: `pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn, `bun.lock`/`bun.lockb` → bun, yoksa npm; komut `<yönetici> run <betik>`), haritanın çalıştırma komutlarından Python (`uvicorn`, `flask run`, `manage.py runserver`), durağan site için motorun dosya sunucusu. Adayın klasörü proje kökünün içinde olmalıdır. Kişinin seçtiği aday motorun proje ayarına yazılır; projeye hiçbir şey yazılmaz.
5. **Port yoklaması** yalnız makinenin kendi adreslerinde, yalnız bilinen listede (3000, 5173, 4321, 8000, 8080, 4200) ve projenin kendi adlandırdığı portta yapılır. docs/14 yalnız `127.0.0.1` der; ama Windows'ta Node 17'den beri Vite gibi sunucular `localhost`'u yalnız `::1` üzerinde açabilir. Bu yüzden iki adres birlikte denenir ve ikisi de cevap verirse `127.0.0.1` seçilir (kapalı bir portta Windows'ta reddedilen bağlantının beklemesi iki kez ödenmesin); başka adres, ad çözümleme ve `localhost` araması yoktur. Sağlık denetimi, deneme alanı ve başsız tarayıcı cevap veren adresi kullanır (`http://127.0.0.1:<port>` ya da `http://[::1]:<port>`). Çerçeve ise `::1` üzerindeki sunucuyu `http://localhost:<port>` olarak açar: CSP kaynak dilbilgisi IPv6 adresini yazmaya izin vermez, Atölye'nin `frame-src` kuralı `http://127.0.0.1:*` ve `http://localhost:*` sayar; tarayıcı `localhost`'u kendi içinde yerel adrese çözer. Motorun kendi dosya sunucusu yalnız `127.0.0.1`'de dinler. Ajanın `cmd.serve` sınıfındaki komutu görülürse sunucu `agent` sayılır.
6. **Onay kodu.** `GET …/preview` başlatılacak ya da katılınacak bir şey varsa tek kullanımlık bir `planId` verir (10 dakika). `POST …/preview/start` bu kodla bir adayı çalıştırır ya da cevap veren bir porta katılır. Adayın portu doluysa başlatılmaz: `409`, `detail: port-busy`; arayüz "bu portta zaten bir şey çalışıyor, ona bağlanayım mı" diye sorar.
7. **Çıktı.** Başlatılan sunucunun son 200 satırı her satırı sır süzgecinden ve denetim karakteri temizliğinden geçerek tutulur; Uzman kipte görünür, Sade kipte tek satır. 60 saniyede port açılmazsa başlatma başarısızdır ve süreç ağacıyla durdurulur.
8. **Sağlık ve çerçeve.** Motor kök adrese en çok 15 saniyede bir istek atar (yalnız `127.0.0.1`, yönlendirme izlenmez): 2xx/3xx yeşil, 4xx sarı, 5xx ya da cevap yok kırmızı. Aynı cevabın `X-Frame-Options` ve `Content-Security-Policy: frame-ancestors` başlıkları çerçeveye alınabilirliği söyler.

### Çerçeve ve dosya sunucusu

9. **Çerçeve** geliştirme sunucusunun kendi kökenindedir (`http://127.0.0.1:<port>`), `sandbox` docs/14 §3'teki dört izinle sınırlıdır. Atölye'nin belirteci `sessionStorage`'dadır ve kökene (port dahil) bağlıdır; Seyir çerez kullanmaz. Motor yabancı `Origin`'i zaten reddeder; önizlenen kökenden API'ye gelen istek `403` alır (GUV-ONIZLEME). Adres çubuğu yalnız aynı kökende gezer.
10. **Durağan site** için motor ayrı bir dinleyici açar: yalnız `127.0.0.1`, boş bir port, yalnız `GET` ve `HEAD`, `Host` denetimi, CORS başlığı yok, klasör listesi yok. Her uç belirteç ister kuralı burada tek kullanımlık bir anahtarla tutulur: çerçeve ilk olarak `/?<anahtar adı>=<anahtar>` açar, sunucu anahtarı `HttpOnly; SameSite=Strict; Path=/` bir çereze yazıp köke yönlendirir; çerezi taşımayan her istek `401` alır. Başka bir siteden gelen istek (site farklı) çerezi taşımaz; ama çerez portu ayırmaz ve `127.0.0.1`'in bütün portları tarayıcı için aynı sitedir, bu yüzden ek başlıklar gerekir (madde 24). Nokta ile başlayan her yol (`.env`, `.git`), haritanın özel yolları ve kökün dışına çıkan her yol (bağlantılar dahil, gerçek yol denetimi) `404` alır.

### Ekran görüntüsü ve zaman tüneli

11. **Başsız tarayıcı yalnız önizleme kökenine gider.** Sayfanın kökenin dışına giden her isteği (yazı tipi ağları, analiz betikleri) tarayıcıda kesilir; proje verisi ve görüntüsü makineden çıkmaz. Görüntüde dış kaynaklar eksik görünebilir; bu bilinen bir sınırdır.
12. **Görüntüler** `SEYIR_HOME/shots/<proje>/<kontrol-noktası>/<sayfa>-<genişlik>.png` altında; adlar `SHOT_NAME` kalıbına uyar. Toplam 500 MB'ı aşınca en eski kontrol noktalarının görüntüleri silinir ve o noktalar "yer açmak için silindi" der. Görüntüler belirteçli uçtan (`GET …/checkpoints/:cid/shots/:name`) verilir.
13. **Ne zaman çekilir.** A10'da elle alınan kontrol noktasında (`POST …/checkpoints`, `by: person`) ve ajanın `checkpoint` aracında, önizleme sunucusu çalışıyorsa ve tarayıcı varsa. Çekim arka planda olur; nokta hemen döner, görüntüler `pending` → `done` ya da gerekçeli `none`. Kendiliğinden alınan noktalar A11.5'te gelir.
14. **Karşılaştırma Atölye'de** tuval üzerinde yapılır; görüntü kitaplığı eklenmez. Bir pikselin bir kanalı aralığının %2'sinden fazla değiştiyse değişmiştir; değişen pikseller ızgara hücrelerinde toplanır ve komşu hücreler çerçeve olarak birleştirilir.
15. **Zaman tüneli** için `GET …/preview/timeline`: her nokta, o ana kadar biten adım ve bir önceki noktadan beri yazılan dosyalar (oturum olaylarından, en çok 50). Karne ve iz haritası A11'de dolar; o zamana dek nokta eksik bölümünü söyler.

### API deneme alanı

16. **İstek motordan gider** ve yalnız çalışan sunucunun `127.0.0.1` üzerindeki portuna. Gövde yalnız yol taşır: `/` ile başlar, `//`, şema, `\` ve denetim karakteri içermez. Yönlendirme izlenmez, 30 saniye zaman aşımı, istek gövdesi 64 KiB, cevap gövdesi 100 KB'ta kesilir. `Host`, bağlantı başlıkları ve `Origin` kişiden alınmaz. `GET` dışındaki her yöntem her istekte `confirm: true` ister; yoksa `422`, `detail: confirm`. Cevabın başlıkları ve gövdesi sır süzgecinden geçer; cevap saklanmaz.

### Yeni uçlar

17. docs/18 §6'nın dört ucuna ek olarak: `PUT …/preview/pages` (çekilecek sayfalar, en çok 5), `GET …/preview/timeline`, `POST …/checkpoints` (elle alma, docs/18'de vardı), `GET …/checkpoints/:cid/shots` ve `GET …/checkpoints/:cid/shots/:name`. Hepsi belirteç, `Host` ve `Origin` ister.

### A10 kapısının getirdikleri

18. **Onay ne çalışacağını gösterir.** Aday `runs` alanını taşır: paket betiğinde betiğin gövdesi ve paket yöneticisinin onunla birlikte çalıştırdığı `pre`/`post` betikleri, başlatma dosyasında çözülmüş program ve argümanları; hepsi süzülmüş ve temizlenmiş. Programı bir kabuk ya da betik yorumlayıcısı olan (`cmd`, `powershell`, `pwsh`, `bash`, `sh`, `wscript`, `cscript`, `mshta`) ya da satır içi kod çalıştıran (`node -e`, `deno eval`, `python -c`, `npx -c` ve benzerleri) aday engellenir; öteki kabuklar (`zsh`, `fish`, `dash`…) ve `env` ile sarılan program da aynı kuralla yargılanır. 2.000 karakteri aşan ya da süzgecin bir şey gizlediği betik gövdesi de engellenir: kişi okuyamadığını onaylamaz. `pre`/`post` betikleri npm ve yarn 1'de, pnpm'de yalnız `enable-pre-post-scripts` açıksa sayılır.
19. **README çalıştırma kaynağı değildir.** Python adayı haritanın çatı bilgisinden motorun kurduğu bir komuttur ve yalnız `127.0.0.1`'e bağlanır (`--host 127.0.0.1`, `runserver 127.0.0.1:<port>`); program projenin `.venv` ya da `venv` klasöründen, yoksa PATH'ten bulunur, portlar çatının varsayılanıdır (uvicorn 8000, flask 5000, django 8000). Uygulamayı ağa açan argüman ya da betik gövdesi (`--host 0.0.0.0`, `::`, yerel olmayan adres, değersiz `--host`, `runserver 0.0.0.0:…`) adayı engeller; kişi isterse kendisi çalıştırır ve katılır.
20. **Atölye sayfası `Cross-Origin-Opener-Policy: same-origin` gönderir.** Çerçevedeki uygulamanın açtığı bir pencere Atölye kökenine gitse de oturum açmış Atölye'yi çalıştıramaz (açılır pencere `sessionStorage`'ın bir kopyasıyla başlar).
21. **Sır süzgeci kesmeden önce çalışır.** Sunucu çıktısı ve deneme alanı cevabı en az 4 KiB örtüşmeyle süzülür, sonra kesilir; sınırda bölünen bir anahtar yakalanır.
22. **Başlatma dosyasının metni temizdir.** Denetim, biçim ve yön karakteri (U+202E gibi) taşıyan bir giriş engellenir; onay satırı ters sırayla gösterilemez.
23. **Başlatılan sunucunun ortamı.** `SEYIR_*` değişkenlerine ek olarak değeri motorun belirtecini içeren her değişken, motora giden OpenTelemetry dışa aktarma değişkenleri ve kurulumun yazdığı telemetri anahtarları çocuk sürece geçmez; Windows'ta `NoDefaultCurrentDirectoryInExePath=1` verilir.
24. **Dosya sunucusu yalnız çerçeveye ve kendine hizmet eder.** `Cross-Origin-Resource-Policy: same-origin`; `Sec-Fetch-Site` başlığı olup `same-origin` olmayan istek, çerçeveye giden bir gezinme değilse reddedilir; `Content-Security-Policy: frame-ancestors` Atölye'nin iki adıyla (`http://127.0.0.1:<port>`, `http://localhost:<port>`). `Sec-Fetch-Site: none` (adres çubuğundan gezinme, başsız tarayıcı) kabul edilir. Başka bir yerel porttaki sayfa sitenin dosyalarını betik ya da görüntü olarak yükleyemez.
25. **`::1` uçtan uca.** Atölye tam olarak `http://127.0.0.1:<port>`, `http://localhost:<port>` ve `http://[::1]:<port>` kökenlerini kabul eder; başsız tarayıcı `[::1]` hedefini de çeker. Başka ad, şema ya da Atölye'nin kendi kökeni reddedilir.
26. **Bilinen sınır.** Başlatılan ilk süreç çıkar da çocukları portu tutmayı sürdürürse motor onları bulamaz ve durduramaz (Node'da Windows iş nesnesi yok); kişi onları kendisi kapatır. Ajanın ve başkasının sunucusuna hiç dokunulmaz.
27. **Uçtan uca testlerde** motor `USERPROFILE`, `APPDATA` ve `LOCALAPPDATA` olarak geçici bir kullanıcı klasörü alır; başsız tarayıcı bu klasörler olmadan açılmıyordu ve gerçek klasörlere hiçbir şey yazılmaz.

## Gerekçe

Tezgâh kişinin kendi uygulamasını çalıştırır ve gösterir; bu, Seyir'in kişinin makinesinde bir şey başlattığı ilk yerdir. Bu yüzden her başlatma gösterilir ve onaylanır, her süreç izlenir ve durdurulabilir, her istek yerel kalır. Ayrı köken, önizlenen uygulamanın Seyir'in belirtecine ve API'sine ulaşmasını engeller. Tarayıcının dışa giden isteklerini kesmek, ekran görüntüsünün bir sızıntı yolu olmasını önler.

## Sonuçlar

- docs/04 (`ProcessRunner`), docs/14 (§2–§6) ve docs/18 §6 bu karara göre güncellenir.
- Gerçek bir Claude masaüstü `launch.json` dosyasıyla deneme ve Enes'in kendi projesinde önizleme Enes'e kalır (kapı raporu §9).
