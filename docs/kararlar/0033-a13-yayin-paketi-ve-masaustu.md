# 0033 · A13'ün kuralları: yayın paketi ve masaüstü kabuğu

- **Tarih:** 2026-11-24
- **Aşama ve iş:** A13.1–A13.4
- **Durum:** kabul edildi
- **Tür:** belgeden farklı davranış · yeni bağımlılık · doküman boşluğunu doldurma

## Bağlam

docs/21 §2–3 tek bir npm paketi ister. Paketin içinde CLI, motor ve derlenmiş Atölye olmalı; kurulum betiği olmamalı, kurulurken ağdan bir şey inmemeli, boyutu 15 MB'ın altında kalmalı. Derleme için `tsc -b` ile `dist/` öngörülmüştü. Depodaki çalışma alanı paketleri ise derlenmeden, Node'un tip ayıklamasıyla TypeScript kaynağından çalışıyor. Node `node_modules` altındaki dosyalarda tip ayıklamaz, bu yüzden yayın paketi düz JavaScript olmalıdır.

## Karar

### npm paketi (A13.1)

1. **Paket rolldown demetiyle toplanır, `tsc -b` ile değil.** Seçenekler:
   - (a) `tsc -b` ile her çalışma alanı paketini ayrı `dist/` klasörüne derlemek, sonra paketleri birbirine `bundleDependencies` ile bağlamak. Her paketin `exports` alanı iki kez yazılır (kaynak ve yayın) ve dört özel paket yayımlanmış gibi davranır.
   - (b) rolldown demeti. A9'dan beri depoda (mod derlemesi, karar 0029); yeni bağımlılık gerekmez.
   - (c) esbuild. Yeni bağımlılık olur.

   (b) seçildi. `tools/pack.ts` CLI'yi (`apps/cli/src/bin.ts`) ve ayrıştırma işçisini (`packages/mapper/src/grammar/worker.ts`) iki giriş olarak `dist/` altına demetler. Kod küçültülmez. Demetin başına bir şey eklenmez; rolldown ESM çıktısında `require` için kendi `createRequire` sarmalayıcısını koyar.
2. **Kaynağın kendi yerine göre bulduğu yollar demette yeniden yazılır.** Beş yol var:
   - `bin.ts` içindeki `self`, yani paketin genel girişi `bin/cli.js` (madde 5);
   - Atölye: `web/`;
   - gösteri akışı: `demo/`;
   - işçi dosyası: `worker.js`;
   - hizmet tablosu: `data/services.json`.

   Her yeniden yazım kaynakta tam bir kez eşleşmelidir. Eşleşmezse toplama durur, yolunu bulamayan bir paket yayımlanmaz.
3. **Dosyalarını yanlarında arayan dört paket demete girmez, paketin içinde taşınır (`bundleDependencies`).** Bunlar:
   - `web-tree-sitter`: WASM;
   - `@vscode/tree-sitter-wasm`: yalnız dört dil dosyası (JavaScript, TypeScript, TSX, Python);
   - `node-sql-parser`: yalnız PostgreSQL, MySQL ve SQLite yapıları;
   - `playwright-core`: tarayıcı sürücüsü, çalışırken kendi dosyalarını okur.

   Her paketin bağımlılık kapanışı pnpm'in kardeş klasörlerinden kopyalanır. Paket `npm install --offline` ile boş bir klasöre kurulabilir. Kurulum betiği yoktur ve test bunu denetler.
4. **Sürüm 0.1.0.** `apps/cli/package.json` ve eklentinin `plugin.json` dosyası aynı sürümü taşımalıdır, yoksa toplama durur. `seyir --version` yayın paketinde commit kimliğini de yazar (`__BUILD_COMMIT__`); depoda yalnız sürümü yazar.
5. **Kurulumun ajan ayarlarına yazdığı her komut paketin genel girişini gösterir.** Durum satırı, Codex ve Gemini kancalarının iletici komutu ve motorun yeniden başlatılması bu girişi kullanır. Giriş `bin/cli.js`, önce Node sürümünü denetler; ardındaki demet `dist/cli.js` hiçbir ayara yazılmaz.

   Durum satırımızı tanıyan kalıp bu yolu da tanır: `<paket>/bin/cli.js statusline`. Paketten koşan e2e'de kurulum kendi satırını "başka bir araca ayarlı" saydı ve geri alma onu silemezdi. Bu hata böyle bulundu ve düzeltildi. Ret örneği: başka bir aracın kendi `bin/cli.js` dosyası bizim sayılmaz.
6. **Lisans Apache-2.0.** Bu, açık soru 2'nin varsayılanıdır. Enes başka karar verirse `LICENSE` ve paketteki `license` alanı birlikte değişir.
7. **Paket boyutu ölçüldü:** sıkıştırılmış 5,1 MB, sınır 15 MB.
8. **Paketlenmiş uygulamada Playwright.** Tarayıcı takımı paketten de koşar: `node tools/e2e.ts --packed`, ayrıca A13 kapısında ayrı bir adım olarak. Paket toplanır, boş bir klasöre ağsız kurulur, her testin motoru oradan başlar ve Atölye paketin kendi kopyasıdır. Zaman ölçen PRF testleri yalnız kaynak koşusunda koşar, çünkü ölçtükleri sayfa aynı derlemedir. GUV-YEREL, `tools/pack.test.ts` ile paketten başlayan motorda denetlenir:
   - yalnız `127.0.0.1` dinler;
   - belirteç ister;
   - yabancı `Origin` alırsa 403 döner ve CORS başlığı göndermez.

## Ek: masaüstü kabuğu (A13.2–A13.4)

Düşünülen seçenekler:

- Tauri ya da motoru ayrı bir Node süreci olarak başlatan kabuk. İkisi de kişinin makinesinde Node ister.
- Electron'un `utilityProcess`'i. Motoru ayrı süreçte tutar, ama kilit, durdurma ve günlük için ikinci bir yol gerekir.

Seçilen: Electron, motor ana süreçte. Electron 45'in Node 24.22'si `node:sqlite` (WAL) ve `worker_threads` taşıyor; bu `ELECTRON_RUN_AS_NODE` ile ölçüldü. Kişinin makinesinde Node gerekmez.

9. **Yeni bağımlılıklar yalnız `apps/desktop` içinde.** Hepsinin yayımı iki haftadan eskidir.
   - `electron` 45.2.3, geliştirme;
   - `electron-builder` 26.18.1, geliştirme;
   - `@electron/fuses` 1.8.0, geliştirme;
   - `electron-updater` 6.8.12, çalışma;
   - `zod`, çalışma.

   Electron ikilisi ve zip'i yalnız geliştirmede iner. pnpm yapı betiklerini engellediği için ikili `node apps/desktop/node_modules/electron/install.js` ile indirilir. Kurulum dosyası kişinin makinesinde ağdan bir şey indirmez.
10. **Uygulama yayın paketini taşır.** Paket `resources/seyir` altındadır. Ana süreç `dist/desktop.js` girişini alır ve motoru kendi içinde başlatır; `npx seyir` aynı motoru çalıştırır. Çalışan bir motor varsa uygulama kilit dosyasından onu bulur ve yeniden başlatmaz, gösterir.

    electron-builder ek kaynak klasöründeki `node_modules`u atlıyordu. Uygulama açılışta `web-tree-sitter` bulamadı ve düştü; bunu e2e buldu. Paketin `node_modules`u artık ayrı bir girdiyle kopyalanır, derleme de dört paketin uygulamada olduğunu denetler.
11. **Node yoksa ne olur.** Claude Code'un 1–3. seviyeleri Node istemez. Durum satırı ile Codex ve Gemini'nin iletici kancaları CLI'yi çalıştırır, bu yüzden PATH'te Node 24 ya da üstü gerekir. Node bulunamazsa motor `noCli` ile başlar ve bu planlar `setup.blocked.noNode` notuyla engellenir; hiçbir şey yazılmaz. Node aranırken `.cmd` ve `.bat` sarmalayıcıları alınmaz; sürüm argüman listesiyle sorulur.
12. **Pencere güvenliği.**
    - Bağlam yalıtımı ve sandbox açık (`app.enableSandbox()`); sayfada Node yok, webview yok, menü yok.
    - Ana pencere yalnız Atölye'nin kökenini gösterir; başka bir adrese gidiş durdurulur ve bağlantı kurallarına gider.
    - Köprü güncelleme kartının dört çağrısını taşır. Yalnız Atölye penceresinden ve Atölye adresinden gelen çağrıyı yanıtlar.
    - Atölye yalnız bildirim ve panoya yazma iznini alır; başka sayfalar hiçbir izin almaz.
13. **Bağlantılar üç yoldan birine gider.**
    - Loopback'te başka bir port (127.0.0.1 ya da [::1]): önizleme penceresi açılır. Bu pencerenin oturumu ayrıdır ve bellekte durur; izin ve indirme yoktur; yalnız kendi kökeninde gezinir. Çerçeveyi reddeden sayfa da burada görünür.
    - Dışarıdaki http(s): kişinin kendi tarayıcısında açılır.
    - Geri kalan her şey reddedilir: kullanıcı adlı adres, `localhost`, `file:`, `javascript:` ve benzerleri.

    docs/14'teki çerçeve değişmez. Masaüstü yalnız çerçevenin "yeni sekmede aç" bağlantısını kendi penceresine yönlendirir.
14. **Ekran görüntüsünü uygulamanın kendi tarayıcısı alır** (`ElectronBrowser`, `Browser` portu).
    - Ekran dışında çizen gizli bir penceredir; oturumu bellektedir.
    - `allowRequest` dışındaki istek iptal edilir; izin ve indirme yoktur; WebRTC UDP kapalıdır.

    Sistem tarayıcısı gerekmez. `playwright-core` uygulamanın demetine girmez.
15. **Sigortalar.** Gönderilen uygulamada:
    - Node olarak çalışma, `NODE_OPTIONS` ve `--inspect` kapalı;
    - uygulamanın kendi kodu (ana süreç, köprü, sayfa) yalnız bütünlüğü denetlenen asar dosyasından yüklenir; motor bunun dışındadır (madde 28);
    - `file:` sayfalarına ek hak verilmez;
    - çerezler şifrelenir.

    Playwright Electron'u `--inspect` ile sürer. Bu yüzden test kopyasında yalnız o sigorta açılır. Test hem gönderilen uygulamanın sigortalarını hem de kopyanın yalnız o sigortada farklı olduğunu denetler.
16. **Testte ekran alınmaz.** Kullanıcı birinci ekranda çalışırken test penceresi açılmamalı.
    - `SEYIR_DESKTOP_HIDDEN=1`: pencere yapılır ama gösterilmez; önizleme penceresi de gösterilmez. Başlatma hatası kutu yerine stderr'e yazılır.
    - `SEYIR_DESKTOP_PACKAGE`: yalnız geliştirmede, paketlenmemiş uygulamanın paket klasörü.
    - Electron'un `userData` klasörü `APPDATA`yı izliyor; testte geçici klasöre düştüğü ölçüldü.
    - Açılışta başlatma sorusu, test başlamadan `desktop.json` içinde yanıtlanmış olur. Test sistemin oturum açma öğelerine dokunmaz.
17. **Tepsi.** Pencere kapanınca motor tepside çalışmayı sürdürür, çünkü kancalar onu bekler. "Çık" önce motoru durdurur ve kilit dosyası silinir; e2e bunu ölçer. Üç durumun simgeleri şekille ayrılır (dolu nokta, halka, çarpılı halka), yalnız renkle değil.
18. **Kişiye bırakılan iki seçim.** Açılışta başlatma ilk açılışta sorulur; varsayılan cevap Hayır'dır. Güncelleme denetimi varsayılan olarak kapalıdır.
    - Denetim bir dış istektir. Yalnız düğmeyle ya da kişinin açtığı açılış denetimiyle yapılır ve motor günlüğüne yazılır.
    - Yeni sürüm yalnız istenince iner ve uygulama kapanınca kurulur.
    - Yayın adresi derlemede verilir (`SEYIR_UPDATE_FEED`, yalnız https). Şimdilik yok; kart "güncelleme adresi yok" der ve hiçbir şey göndermez. Adresi Enes seçecek (açık soru 8).
19. **DNS ön getirme kapalı.** Chromium'un önceden bağlanma davranışı tümüyle kapatılamaz; bu kalan risktir. Ana pencere yalnız 127.0.0.1 gösterdiği için etkisi sınırlıdır.
20. **Kurulum dosyası.**
    - Biçim NSIS; kurulum kullanıcı başınadır ve klasör seçilebilir. 0.1.0'da ölçülen boyut: 120,0 MB. Çoğu Electron'un kendisidir; yayın paketi 5,1 MB.
    - Kaldırma `~/.seyir`i silmez, çünkü orası kişinin verisidir. Kaldırırken ne silindiği madde 25'te.
    - `appId` (`seyir.desktop`) yer tutucudur.
    - Kod imzası yok, bu yüzden SmartScreen uyarır. İmza Enes'in kararı ve maliyetidir (docs/21 §4).
21. **Bildirimler için ayrı bir port yazılmadı** (docs/04 `DesktopNotifier`).
    - Uyarılar WebSocket ile Atölye'ye gelir. Atölye onları tarayıcının `Notification` arayüzüyle gösterir; izni yalnız Atölye'nin kökeni alır.
    - Electron bu bildirimi Windows bildirimine çevirir.
    - Pencere kapatılınca yok edilmez, gizlenir. Bu yüzden uygulama tepsideyken de bildirimler gelir.
    - Ana süreç yalnız açılış denetiminde bulunan yeni sürümü kendisi bildirir.

    Böylece tarayıcı ile masaüstü aynı yolu kullanır, ikinci bir bildirim yolu yazılmaz.
22. **Kapı ve e2e koşucusu uygulamayı alt süreçte derler.** electron-builder, aynı süreçte koşunca çıkarken sürecin çıkış kodunu eziyor. Ölçüldü: derlemeden sonra konan 3, çıkışta 0 oldu. Kapı ya da e2e kalan testlere rağmen "geçti" diyebilirdi. `buildDesktopApart` derlemeyi `node tools/desktop.ts` ile ayrı süreçte yapar.
23. **Üçüncü taraf lisans bildirimleri** (docs/20 §8).
    - Yayın paketi ve uygulama `THIRD_PARTY_LICENSES.md` taşır. İçinde demete giren ya da taşınan her paketin adı, sürümü, lisansı ve lisans metni vardır.
    - İzin verilen lisanslar: MIT, ISC, Apache-2.0, BSD-2/3, 0BSD, BlueOak, CC0, Unlicense; ya da bunlardan birini içeren bir OR.
    - Listede olmayan ya da hiç adı geçmeyen bir lisans, ayrıca kurulum betiği olan bir paket toplamayı durdurur.
    - 0.1.0'daki yayın paketinde 15 paket var: 10 MIT, 4 Apache-2.0, 1 Unlicense. Electron'un ve Chromium'un bildirimleri Electron'la birlikte gelir.
24. **Ağ yoklaması ayrı süreçte.** Masaüstü testi motorun yalnız 127.0.0.1'de dinlediğini ve yabancı `Host` başlığını reddettiğini ayrı bir süreçle yoklar (`tools/stand-ins/probe.ts`). Ürün klasörlerinde soket yalnız motorda açılır; bağımlılık kuralı gevşetilmedi.

## Ek: yayın öncesi denetim ve depo (A13.5–A13.6)

25. **Kaldırınca ne kalır** (docs/20 §8, docs/23 A13).
    - Kaldırıcı açılışta başlatma girdisini siler: kişinin `Run` anahtarındaki değer ve Windows'un aç/kapa işareti (`StartupApproved\Run`). Ana süreç bu değeri uygulama kimliğiyle adlandırır (`name: brand.appId`), kaldırıcı aynı adı siler. Güncellemede eski kaldırıcı da koşar; o zaman girdi kalır, çünkü yeni uygulama onu yeniden yazmaz.
    - Uygulamanın tarayıcı profili (`%APPDATA%\Seyir`) silinir (`deleteAppDataOnUninstall`); güncellemede silinmez.
    - `~/.seyir` kalır. Kişinin verisi, kurulumun neyi nereye yazdığını tutan kayıtlar (`seyir.db` içinde `setup_change`) ve ayar yedekleri oradadır. Geri alma girdilerimizi ajanın ayar dosyasında adlarıyla bulur; hangi dosyalara yazıldığını ise bu kayıtlardan okur. Kaldırıcı klasörü silseydi geri alma yazılan dosyaları bulamazdı. README sırayı yazar: önce Bağlantı sayfasında her ajanın kurulumu geri alınır, sonra uygulama kaldırılır, en son `~/.seyir` silinir (docs/20 §5).
    - Ölçülen: e2e, uygulama çalışıp kapandıktan sonra geçici kişi klasöründe yalnız `AppData\Roaming\Seyir` ile motor evinin kaldığını, ajan klasörüne hiçbir şey yazılmadığını doğrular. Kaldırıcı komut dosyasının satırları birim testinde elle yazılmış beklenenle karşılaştırılır.
    - Kurulum dosyasını ve kaldırıcıyı gerçek bir Windows kullanıcısında çalıştırmak Enes'in el testidir (docs/23 A13); bu makinede çalıştırılmadı.
26. **Kurulum betikleri izin listesiyle** (docs/20 TH-16).
    - `.npmrc` içinde `strict-dep-builds=true`. `package.json`da `onlyBuiltDependencies` boş; gözden geçirilip çalıştırılmayan iki paket `ignoredBuiltDependencies` içinde:
      - `@swc/core` (postinstall; yerel ikili isteğe bağlı paketle geliyor, betik yalnız denetim yapıyor);
      - `electron-winstaller` (install; 7z mimarisi seçiyor, kullanılmayan Squirrel hedefinin parçası).
    - Ölçüldü: geçici kopyada taze ve ağsız kurulum, liste yokken `ERR_PNPM_IGNORED_BUILDS` ile durdu ve iki paketi adlandırdı; listeyle geçti. Yeni bir bağımlılık kurulum betiği getirirse kurulum durur, gözden geçirilmeden geçmez.
    - pnpm 10.5 `package.json`daki `strictDepBuilds` alanını okumuyor (ölçüldü); ayar bu yüzden `.npmrc` içinde.
    - Yayın paketinde ve uygulamada kurulum betiği olan paket yok; olsaydı toplama dururdu (madde 23).
27. **`reference/` kaldırıldı** (PLAN A13.6). Her dosyası taşınmıştı:
    - kaynaklar `packages/core`, `packages/adapters`, `packages/engine/src/mcp` ve `packages/mapper/src/grammar` altında;
    - 17 kanca yükü, durum satırı ve OTLP örneği `fixtures/claude-code/2.1.329/` altında;
    - testleri ilgili paketlerin testlerinde.

    Kapıdaki örnek kod adımı, araçların dışlama listeleri ve canlı dokümanlardaki yollar güncellendi. Taşınan dosyaların başındaki "Moved from reference/…" yorumları ve eski günlükler tarih olarak kaldı. Bağımlılık kuralındaki `nothing-imports-reference` yerinde duruyor; kural gevşetilmedi.

## Ek: A13 kapı denetimi

28. **Motor asar dışında, bütünlük denetimi onu kapsamaz** (güvenlik denetimi G10).
    - Madde 15'teki asar bütünlüğü yalnız uygulamanın kendi kodunu kapsar. Motor, yani CLI paketinin `dist` klasörü ve paketlediği `node_modules`, kurulum klasöründe `resources\<cli>` altında düz dosya olarak durur; ana süreç onu dinamik `import` ile yükler. Bu dosyalar değiştirilirse imzalı uygulama değiştirilmiş motoru çalıştırır.
    - Kurulum kişi başınadır (`perMachine: false`, `%LOCALAPPDATA%\Programs`). Bu klasöre yalnız aynı kullanıcı ve yönetici yazabilir. Aynı kullanıcı adına çalışan yazılım docs/20 §2'de kapsam dışıdır; o yazılım ajanın ayar dosyasını da değiştirebilir.
    - Bu sürümde yapılan: iddia düzeltildi (madde 15), SECURITY.md "Known limits" ve docs/20 TH-25 kalan riski yazar.
    - Sonraki adım (ILERLEME §7): derlemede motor dosyalarının SHA-256 listesini asar içine koymak ve ana sürecin motoru yüklemeden önce karşılaştırması. Paketlenmiş uygulamanın yeniden derlenip e2e ile ölçülmesini gerektirdiği için bu aşamada yapılmadı.
29. **Güncelleme denetimi `Registry` portunun dışında** (plan denetimi P4).
    - Kural: dış istek yalnız motorun `Registry` portundan, anahtarı açıksa yapılır ve günlüğe yazılır (docs/20 §6). Windows uygulamasının güncelleme denetimi `electron-updater` ile ana süreçte koşar; yeni sürümü indirip kapanışta kuran kitaplık oradadır, motorda değil.
    - Kuralın amacı korunuyor: istek yalnız kişinin eylemiyle (düğme ya da kişinin açtığı açılış denetimi) yapılır; giden yalnız uygulama adı ve sürümüdür (`x-user-staging-id` başlığı her kurulumda aynı sıfır kimlikle gider, kitaplığın rastgele kimliğinin yerine; `User-Agent` ürün komutu ve sürümü; test denetimi U8); her istek motor günlüğüne adres ve paketle tek satır düşer; yayın adresi derlemede verilmezse hiçbir istek yapılmaz.
    - Dış istekler kartındaki güncelleme satırı artık bunu yazar: ne zaman, nereye, ne gitmez. Uygulamada durumu "Güncellemeler kartında" der; tarayıcıda "bu sürümde henüz yok".
    - Bu bir güvenlik kuralından sapma olduğu için ILERLEME'deki açık sorulara da yazıldı; yayın adresi seçilene kadar (açık soru 8) istek gitmez.
30. **Anlatıcı+ satırı kaldırıldı** (plan denetimi P15). B1 işinin (docs/25) dış istekler kartında "bu sürümde henüz yok" diye duran satırı ve ayar şemasındaki `narratorPlus` anahtarı yer tutucuydu; ikisi de silindi. Ayar saklanmıyordu, eski kayıt etkilenmez.
31. **npx'ten çalışan kurulum yol yazmaz** (plan denetimi P6).
    - `npx seyir` paketi npm önbelleğindeki `_npx/<özet>/node_modules` altında çalıştırır. Durum satırı ve Codex ile Gemini'nin kanca komutu programın mutlak yolunu yazar; npm o klasörü silince ikisi de sessizce bozulurdu.
    - Karar: CLI'nin yolunda `_npx` adlı bir klasör varsa kurulum durum satırını ve kanca komutunu planlamaz; plan `setup.blocked.temporary` notuyla nedenini söyler ve kalıcı kurulumu önerir. HTTP kancaları, telemetri ve MCP girdisi yol yazmadığı için kurulur.
    - Seçenekler: yolu yine yazıp uyarmak (bozulunca kişi nedenini görmez), npx'te bütün kurulumu durdurmak (deneme kullanıcısı canlı izlemeyi göremez). İkisi de seçilmedi.
    - Sınama: `setup-agents.test.ts` npx yoluyla Codex, Gemini ve Claude Code durum satırının durduğunu, düzey 1'in planlandığını; `temporaryInstall` Windows ve POSIX yollarını ve `my_npx`, `_npx_tools` gibi ret örneklerini sınar.
32. **Depo yükseltmesi: kopya, tek işlem, salt okunur açılış yok, `minPlugin` sonra** (plan denetimi P10, docs/21 §5).
    - Yapılan: var olan bir depo yükseltilmeden önce `VACUUM INTO` ile `seyir.db.bak-<şema sürümü>` kopyası alınır (yazma öncesi günlükle birlikte tutarlı tek dosya); en yeni ikisi tutulur. Kopya bütün kayıtları taşıdığı için proje silme de, tümünü silme de kopyaları siler. Kopya yazılamazsa yükseltme yapılmaz.
    - Göç adımları artık tek işlemde koşar. Önceden her adım ayrı işlemdi; başarısızlıkta dosya yarı yükseltilmiş kalabiliyordu. Şimdi dosya yükseltme öncesindeki hâlindedir; önceki sürüm onu açmayı sürdürür. CLI ve masaüstü bunu ve kopyanın yerini söyler.
    - Planla fark 1: "motor salt okunur açılır" yapılmadı. Yeni kodun sorguları yeni şemayı ister; eski şemada salt okunur açılış yanlış ya da eksik sonuç verirdi. Bunun yerine motor başlamaz ve nedenini söyler.
    - Planla fark 2: `/api/v1/health` içinde `minPlugin` yok. 0.1.0 ilk sürümdür; eklentinin uyumsuz eski bir sürümü yoktur. Eklenti ile motor arasındaki sözleşme ilk kez değiştiğinde alan eklenir (ILERLEME §7).
    - Sınama: `store.test.ts` kopyanın eski şemayı ve veriyi taşıdığını, en yeni ikisinin kaldığını, yeni dosyada kopya alınmadığını ve başarısız yükseltmede her adımın geri alındığını; `data.test.ts` iki silme türünün kopyaları sildiğini; CLI `engine.test.ts` iki iletiyi sınar.
33. **Plan denetiminin üç sapması: masaüstünde silme, Windows izinleri, portu tutan süreç** (P5, P7, P9).
    - **Masaüstünde silme (P5).** Silme motor dururken komut satırından yapılır (karar 0034). Windows uygulaması `seyir` komutunu eklemez. Bu sürümde uygulamaya silme düğmesi eklenmedi: silme süreç durdurma ve veri silme işidir; ek onay kodu, kilit ve geri bildirim ister, aşamanın sonunda eklemek riskliydi. Yapılan: Verilerin kartı uygulamada `npx {cli} data delete` yolunu ve önce tepsiden Çık demeyi yazar (`ui.records.delete.desktop`). README ve CHANGELOG `npx` yolunu ve klasörü silmeyi yazar. Uygulama içi silme ILERLEME §7'de.
    - **Windows izinleri (P7).** docs/20 TH-04 "kullanıcıya özel izin" der. POSIX'te 0700 ve 0600 yazılır ve sınanır. Windows'ta Seyir ACL yazmaz; ev klasörünün kullanıcıya özel ACL'si kalıtımla gelir. Bu makinede geçici klasörde ölçüldü (`icacls`): yeni klasör ve dosya yalnız SYSTEM, Administrators ve kullanıcının kendisine açık, hepsi kalıtımla. Otomatik test yazılmadı: sonuç Seyir'in değil makinenin ayarıdır ve ev klasörü değiştirilmiş bir makinede yanıltır. Enes'in el testine (docs/23 A13) eklenmedi; `seyir doctor` bu sürümde ACL denetlemez (ILERLEME §7).
    - **Portu tutan süreç (P9).** docs/20 §3 "hangi sürecin portu tuttuğu söylenir" diyordu. Bu sürümde yalnız portun dolu olduğu ve `SEYIR_PORT` yolu söylenir. Süreci bulmak her işletim sisteminde ayrı bir program çalıştırmayı gerektirir (Windows'ta PowerShell `Get-NetTCPConnection`, POSIX'te `lsof`). Bu, ürün koduna yeni bir süreç başlatma yolu ekler. docs/20 §3 buna göre düzeltildi; README'deki `netstat` ve `lsof` komutları kişiye yolu gösterir. ILERLEME §7'de.
34. **Sürekli tümleştirmede `e2e` ve `pack` işleri; `release` işi yazılmadı** (plan denetimi P11, test denetimi T7).
    - `e2e`: her itmede Windows ve Ubuntu, Node 24, `pnpm test:e2e`. Masaüstü uygulaması yalnız Windows için derlenir (madde 8); `tools/e2e.ts` onu yalnız Windows'ta derler, Playwright ayarı `masaustu.spec.ts` dosyasını başka sistemlerde dışarıda bırakır.
    - `pack`: ana dalda, aynı iki sistemde: `tools/pack.test.ts` (paketi topla, ağsız kur, `--version`, iki örnekte `scan`, motorun 127.0.0.1 ve belirteç denetimi, başlatıcının Node denetimi), ardından `pnpm test:e2e --packed`.
    - npm bu testlerde kişinin önbelleğine ve `.npmrc` dosyasına dokunmaz: `npmEnv` önbelleği ve ayar dosyasını testin geçici klasörüne koyar (T7). Önceden `--offline` kurulumu kişinin önbelleğini okuyordu.
    - Planla fark: docs/21 §6'daki `release` işi (etiketle npm yayını, eklenti paketi, kurulum dosyaları) yazılmadı. Yayın; ad (açık soru 1), lisans (açık soru 2), `appId`, imza ve güncelleme adresi (açık soru 8) kararlarına ve npm belirtecine bağlıdır; hepsi Enes'tedir. Dışarıya giden ve geri alınamayan bir işi kararlar verilmeden otomatikleştirmek yerine yayın elle yapılır (ILERLEME §7).
    - Uzak depo olmadığı için bu işler hiç koşmadı; yerelde aynı komutlar koştu (kapı raporu).
35. **Kapsama kapıda ölçülür; web hedefi `.ts` dosyalarıyla** (plan denetimi P3, test denetimi T1).
    - `tools/coverage.ts`: A13 kapısında birim projesi v8 kapsamasıyla bir kez daha koşar; satır kapsaması paket başına docs/19 §10 hedefleriyle karşılaştırılır ve kapı raporunun §5'ine yazılır. Ölçülemeyen ya da hedefin altındaki alan kapıyı düşürür. Pay kesilir, yukarı yuvarlanmaz.
    - docs/19 §10 web için "%60, bileşen mantığı; ağırlık uçtan uca testlerde" der. Bileşen mantığı `apps/web/src` altındaki `.ts` dosyalarıdır (modeller, yönlendirici, depo, dil); sayfaları çizen `.tsx` dosyaları Playwright'ta koşar, vitest'te koşmaz. Hedef `.ts` dosyalarına uygulanır; `.tsx` dahil toplam da yazılır ki çizimin payı gizlenmesin.
    - Ölçüm (2026-11-24, kapıdan önce): core %99,0; adapters %98,3; mapper %93,0; engine %95,2; web mantığı %60,2; web tümü %21,4; cli %84,4. Web mantığı hedefin hemen üstündedir; yeni web mantığı testsiz eklenirse kapı düşer.
    - Bir paketin payı bütün birim testlerinin o paketin satırlarından geçtiklerini sayar: `core` satırlarının bir kısmını eşleyicinin ve motorun testleri çalıştırır. Bu, paketin dışarıdan kullanıldığı biçimde sınandığını gösterir; `core`'un yalnız kendi testleriyle ölçülmüş payı bu sayı değildir (test denetimi U6). Kendi testleriyle ölçmek için `pnpm vitest run packages/core --coverage` yeterlidir; kapı bunu ayrıca koşmaz.
