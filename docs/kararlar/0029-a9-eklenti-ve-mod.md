# 0029 · A9'un kuralları: eklenti, mod, bant özeti, seviye 3

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A9.1–A9.11
- **Durum:** kabul edildi
- **Tür:** belgeden farklı davranış · yeni bağımlılık · doküman boşluğunu doldurma

## Bağlam

docs/13 §9, A9'a başlarken dört adım ister: sürümü denetlemek, Claude Code'un yazdığı mod bildirimlerini okumak, mod belgelerini okumak, ilk hedefi yalnız yedek cümleyi çizen bant yapmak. Bu kayıt o adımların bulgularını ve A9 kodu yazılırken verilen kararları toplar.

Bu oturumda gerçek bir Claude Code oturumu başlatılmaz (CLAUDE.md yasağı; canlı testler Enes'e bırakılır, docs/19 §2). Bu yüzden adım 1'in "örnek bir modla gör" kısmı ve adım 2'nin `--plugin-dir` ile yükleme kısmı yapılmadı. Bildirimler, Claude Code'un plugin-authoring becerisi yüklenince yazdığı aynı dosyadan okundu: `types/claude-code.d.ts`, "Written by Claude Code 2.1.329". Bu, eklenti klasörüne `.claude-plugin/types/claude-code/index.d.ts` olarak yazılan dosyanın kendisidir.

## Bulgular (A9.1)

1. **Sürüm.** PATH'teki Claude Code 2.1.319; bildirimler 2.1.329'un. Modlar terminalde 2.1.287'den beri var (docs/13); ikisi de yeterli. VS Code uzantısının sürümü bu oturumda denetlenmedi (canlı).
2. **Bant satırı.** 2.1.329'da istem üstündeki bant her eklentiye ayrı bir satır verir: `AbovePrompt` kancası yalnız kendi eklentisinin satırını döner, `next(e)` "satır yok" demektir; başka bir modun cevabı ya da bozuk ağacı bizimkini silmez. docs/13 §3'teki "`await next(e)` sonucunu ağacına ekler" kuralı bu yüzden düşer: Seyir yalnız kendi satırını döner.
3. **Genişlik.** Bant ve pano ağacı `e.props.bodyColumns` sütuna göre kurulur (docs/13 §3 ile aynı).
4. **`session.measure`.** Her ana tur bitince ve bir sınır penceresi tam bir puan oynayınca tetiklenir. Alanlar: `context { tokens?, window, percent? }`, `rateLimits [{ kind, percentUsed, resetsAt? }]`, `cost? { usd, hasUnknownPrice? }`, `changed` (`context`, `rateLimits`, `cost`). `$.session.usage()` aynı değerleri ve `startedAt` döner.
5. **`rateLimits[].kind`.** `five_hour`, `seven_day` ve bir ağ geçidinin `spend_limit` değeri. `percentUsed` 0–100 (aşılmış harcama sınırında 100'ün üstü), en çok bir ondalık. `resetsAt` ISO 8601 metnidir; motor bunu milisaniyeye çevirir.
6. **`$.session.id()`** oturumun kimliğini (kayıt dosyasının adını), yani kancaların `session_id` değerini döner. **`$.session.cwd()`** mutlak çalışma klasörünü döner. Ayrıca `$.session.root()` projenin kökünü verir; motor projeyi her zamanki gibi `cwd`'den çözer.
7. **`$.process.spawn` ile başlatılan süreç** döngüsü ya da modül yaşadıkça yaşar: döngüden çıkmak, akışı kapatmak ya da modülün kapanması çocuğu öldürür. Modül oturum bitince kapanır. `$.process.run` süreç bitene dek bekler; arkada kalan bir sunucu çağrıyı zaman aşımına dek tutar. docs/13 §6'nın kuralı gereği **otomatik başlatma kaldırıldı**: mod motoru başlatmaz, bantta tek satır kalır ("Seyir çalışmıyor: `seyir start`"). `autoStart` ve `engineCommand` ayarları yok; mod `$.process`'e hiç dokunmaz.
8. **`$.prompt.submit`** oturum boşalınca gönderir; ajan çalışırken koşan bir işleyicide `await` edilmez (docs/13 §5 ile aynı). `asUser` kullanılmaz.
9. **`${user_config.*}`.** Bildirimler ve mod başvurusu bu yer tutucunun HTTP kancanın `url` ve `headers` alanlarında ve `.mcp.json` içinde açıldığını söylemez; bu yalnız gerçek oturumda görülür. Eklenti docs/13 §1'deki gibi yazıldı; doğrulama CNL-MOD'da bekliyor (ILERLEME §5).
10. **Komut satırı (2.1.319, `claude plugin --help`).** `install <eklenti> [--config k=v] [--scope user] [--json]`, `configure <eklenti> --values-stdin` (tek satırlık metinlerden bir JSON nesnesi; verilmeyen ayarlar korunur), `marketplace add <kaynak> [--scope] [--json]`, `marketplace remove <ad>`, `uninstall <eklenti> [--scope] [--json]`, `validate <yol> [--strict] [--profile directory] [--json]`, `test [klasör]`. docs/06 §7.3'ün sorduğu kaldırma komutu: `claude plugin uninstall seyir@seyir`.
11. **`claude plugin test`** eklenti klasöründeki her `*.test.ts` ve `*.test.tsx` dosyasını Claude Code'un kendi test takımıyla (`claude-code/testing`) çalıştırır.

## Karar

### Eklenti ve derleme

12. **Mod kaynağı `plugin/src/`, çıktısı tek dosya `plugin/hooks/register.js`.** Claude Code TypeScript'i doğrudan yükleyebilir; ama kurulan eklenti klasörü kopyalanır ve depo çalışma alanını taşımaz, bu yüzden `@seyir/core` içinden gömülen yardımcılar (bant düzeni, bant kataloğu, `format`) derlemede tek modüle girer (docs/13 §2). Çıktı küçültülmez, depoya girer (pazar yerinden kurulumda derleme adımı yoktur) ve bir test onu bellekte yeniden derleyip depodakiyle karşılaştırır.
13. **Yeni bağımlılık: `rolldown` 1.2.19** (kök geliştirme bağımlılığı). Seçenekler: (a) TypeScript'i doğrudan yüklemek — `@seyir/core` gömülemez; (b) esbuild — kurulu değil, yeni bir indirme olur; (c) `tsc` — paketlemez. rolldown zaten vite 8 ile kilit dosyasında ve makinede; yalnız doğrudan bağımlılık olarak yazılır. Çalışma anında eklentiye girmez.
14. **JSX yok.** Ağaçlar modun genel `h` işleviyle doğrudan kurulur. Depodaki tür denetimi, kullandığımız arayüzün 2.1.329 bildirimlerinden adıyla ve biçimiyle alınmış dar bir yerel bildirimine (`plugin/src/host.ts`) göre yapılır. Claude Code'un kendi bildirimine karşı tür denetimi ve `claude plugin validate --strict` canlı testtedir (CNL-MOD).
15. **`$.state` yok.** Özet ve sekme modül değişkenlerinde durur, değişince `$.ui.invalidate('ui.render')` çağrılır (docs/13 §4). Sıcak yeniden yüklemede değişkenler sıfırlanır; ilk tikte özet yeniden gelir. Bu yüzden `types/index.d.ts` yok (docs/13 §1 ağacından düşer).
16. **`$.store`** yalnız son bilinen dili tutar (motor yokken çizilen satırlar için). Önceden hiç özet gelmediyse dil Türkçedir.
17. **Testlerin yeri.** `plugin/` altındaki her test dosyası `claude plugin test` dosyasıdır (CNL-MOD, canlı). Vitest testleri eklenti klasörünün dışında durur (`tools/mod/`); vitest'in `plugin/**` kalıbı kalkar ve kapı aracı `plugin/` testlerini canlı sayar.

### Bant, pano ve uç

18. **Uç.** `POST /api/v1/mod/tick`, gövde `ModTickBody` (`packages/core/src/api/mod.ts`), en çok 16 KiB. Cevap `ModTickReply { band, pane? }`. Ölçüm varsa motor onu `mod` kanalında bir `usage.snapshot` olayı olarak yazar. Motor 2 saniye içinde cevap verir; mod 2 saniyeden uzun beklemez. Belirteç, `Host` ve `Origin` denetimleri öteki uçlardaki gibidir.
19. **Bütün metinler motordan hazır gelir** (cümle, evre, kalan süre, sınır, pano satırları), motorun dilinde ve kipinde. Mod yalnız kendi çizdiği satırlar için `band.*` kataloğunu taşır (`packages/core/src/i18n/band.ts`).
20. **Bant düzeni saf bir işlevdir** (`packages/core/src/band/`): genişlik daralınca önce kalan süre, sonra ilerleme çubuğu, en son sınır düşer; cümle kalır. Durum yalnız renkle değil simgeyle de ayrışır (● ◐ ✓ ✕).
21. **Tik ne zaman gider.** `session.start`, `session.measure` (ölçümle), `turn.complete`, `classic.Notification` ve `tool.call` (en çok 2 saniyede bir) üzerine. Aynı anda tek tik uçar; arada gelen istekler birleşir. 30 saniyede bir zamanlayıcı kalan süreyi tazeler ve motor yoksa yeniden dener.
22. **Motor yoksa ya da belirteç yanlışsa** mod sessizce yedek satıra düşer: uyarı penceresi açmaz, bildirim göstermez. Yedek satır modun kendi araç çağrısı sayacından kısa bir cümle ile nedenini söyleyen kısa bir satırdır.
23. **Pano.** `/seyir` komutu panoyu açar; pano açıkken tik `pane: true` sorar. Dört sekme (Şimdi, Plan, Yakıt, Dikkat). Dikkat sekmesinde her bekleyen görev için "Şimdi gönder" ve "İptal".
24. **Görev iletimi (A9.7).** "Şimdi gönder" görevi önce `POST /api/v1/tasks/:id/sent { via: 'mod' }` ile kapatır, ardından `prompt` metnini `$.prompt.submit({ text })` ile gönderir (beklemeden; sıra madde 35'te). "Kendiliğinden ilet" ayarı (`autoDeliver`) varsayılan olarak kapalıdır; açıksa tur bitince en eski görev aynı yoldan gider.
25. **Sürüm.** Mod kendi sürümünü tikte gönderir; motorun sürümü farklıysa bantta "sürümler farklı" parçası çıkar (docs/13 §8).

### Kurulum, seviye 3

26. **Seviye 3 planı** iki şey gösterir: çalıştırılacak `claude plugin` komutları ve ayar dosyalarındaki fark. Komutlar: `claude plugin marketplace add <Seyir'in kurulu klasörü>`, `claude plugin install seyir@seyir --scope user`, `claude plugin configure seyir@seyir --values-stdin` (port ve belirteç girdiden gider, komut satırında görünmez). Fark: seviye 1 kancaları ve seviye 2'nin `.claude.json` içindeki `mcpServers.seyir` girdisi kaldırılır (eklenti ikisini de getirir; ancak eklentinin trafiği görülünce, madde 31); telemetri ve durum satırı kalır.
27. **Komutlar kabuksuz** çalıştırılır (`execFile`, zaman aşımıyla). `claude` bir `.cmd` sarmalayıcısıysa (npm kurulumu) komutlar otomatik çalıştırılmaz; plan bunları kişinin kendisinin çalıştırması için gösterir.
28. **Geri alma** `claude plugin uninstall seyir@seyir --scope user` ve `claude plugin marketplace remove seyir` çalıştırır, ayar dosyalarındaki Seyir girdilerini her zamanki gibi adlarıyla kaldırır.
29. **Seviye 3'ün durumu** modun tiklerinden okunur: son 10 dakikada tik geldiyse kanal açıktır. Seviye 1'in kancaları ve `.claude.json` girdisi ise ancak eklentinin kendi trafiği görülünce kalkar (madde 31).

### A9 kapısının getirdikleri

30. **Yeniden çalıştırma.** Plan, kurulumun kaydına bakmadan her seferinde üç komutu da gösterir; kayıt yalnız geri almayı ve anlatımı yönlendirir. Bu motorun daha önce başarıyla yaptığı bir adım (`marketplace add`, `install`) yeniden çalışınca çıkış koduyla başarısız olabilir ("zaten var"); o adım `ok: false` olarak yazılır ve koşu sürer. Zaman aşımı, başlatılamayan komut ve daha önce yapılmamış bir adımın hatası koşuyu her zamanki gibi durdurur. Böylece yarıda kalmış bir kurulum aynı planla tamamlanır.
31. **Seviye 3 iki aşamada.** Eklentinin kancaları ve MCP girdisi adrese `?via=plugin` ekler. Seviye 3 planı seviye 1'in kancalarını ancak motor eklentinin kancalarından son 10 dakikada olay duyduysa, `.claude.json` girdisini ancak eklentinin MCP girdisinden bir kez istek gelmişse ve eklenti şimdi canlıysa (son 10 dakikada tik ya da kanca) kaldırır; o zamana dek ikisini yerinde bırakır ve bunu planda söyler. Duyulanlar motorun kendi klasöründe saklanır, komut satırının çevrimdışı kipi de onları okur. Kişinin ilk planında dosya bölümü yoktur, yalnız komutlar vardır. Eklenti kurulup da çalışmazsa olay akışı kesilmez. İki kanca kümesi bir süre birlikte çalışabilir; motor aynı olayı iki kez saymaz (docs/13 §1, canlı doğrulaması CNL-MOD'da).
32. **Yedek komutlardan önce.** Komutlar ajanın ayar dosyasına ve `.claude.json`'a kendileri yazabileceği için ikisinin yedeği komutlar çalışmadan alınır (`SetupApplied.backups`). Komutlardan en az biri çalıştıysa, sonraki biri başarısız olsa da kurulum günlüğüne yedeğin yolunu taşıyan bir `setup_change` satırı (`plugin` ya da `plugin-undo`) yazılır; ilk komut başarısız olursa satır yazılmaz, yedekler diskte kalır. `503` cevabının ayrıntısı yedeğin alındığını söyler (`command:<i>:backup`). Yalnız komut çalıştıran bir `apply` `files: []` döner; hiçbir dosya "yazıldı" diye gösterilmez.
33. **Hangi `claude`, hangi klasör.** PATH'te yalnız mutlak ve UNC olmayan klasörlere bakılır; çocuk sürecin çalışma klasörü ev klasörüdür ve Windows'ta `NoDefaultCurrentDirectoryInExePath=1` verilir, böylece projedeki bir `claude.exe` çalışmaz. Plan programın mutlak yolunu gösterir. Git de aynı PATH kuralıyla bulunur. Pazar yeri olarak eklenen klasör motorun kendi yerinden bulunur: ilk `package.json`'da durulur; yalnız bu `@seyir/` altında özel bir paketse ve iki üst klasörde `pnpm-workspace.yaml` varsa (depodan çalışırken) bir kez yukarı çıkılır. Orada `marketplace.json` ile `plugin.json` adlarının `seyir` olduğu doğrulanır; değilse plan engellenir.
34. **Metin temizliği iki uçta.** Tike giden her metin motorda denetim, yön ve görünmez karakterlerden arındırılır; mod da gelen her metni çizmeden önce aynı biçimde temizler. Proje adı, görev metni ya da uyarı terminale kaçış dizisi taşıyamaz. Temizlendikten sonra boş kalan bir görev panoda gösterilmez; bantın görev sayısı onu yine sayar.
35. **"Şimdi gönder" ne gönderdiğini gösterir.** Dikkat sekmesi görevin gönderilecek metnini olduğu gibi gösterir; çizilemeyecek kadar uzun bir görev düğme almaz, kişi onu Atölye'den gönderir. Mod görevi önce `sent` ile kapatır ve yalnız `2xx` cevabında `$.prompt.submit` çağırır; tik, `sent` ve `cancel` en çok 2 saniye bekler, geç gelen cevap yok sayılır. Kalan risk: motorun portuna önce oturan bir süreç eklentinin belirtecini de alır (eklentinin HTTP kancaları aynı porta aynı belirteçle gider), dolayısıyla bir doğrulama sınaması bunu kapatmaz; `autoDeliver` varsayılan olarak kapalıdır ve gönderilen her metin önce ekranda okunur.
36. **Kişinin çalıştıracağı komutlar.** Kurulu klasörün yolu `$`, ters tırnak, `%`, `"`, `'` ya da satır sonu içeriyorsa komutlar kişiye kopyalanmak üzere gösterilmez; plan engellenir ve nedenini söyler (kabukta yanlış açılacak bir satır verilmez).
37. **Zaman testleri.** `packages/mapper/test/lenses.test.ts` içindeki hız bölümü değişmeden `perf-lenses.test.ts` dosyasına taşındı (`perf` projesi, tek başına koşar); kapının paralel yükünde 1,5 saniyelik sınır anlamsız biçimde aşılıyordu. Ortak kurucular `lens-fixtures.ts`'e alındı.

## Gerekçe

Mod incedir (docs/13 §2): anlatım, tahmin ve harita motorda kalır; mod veri alır ve çizer. Otomatik başlatmanın kalkması, modun dokunduğu şeyleri ikiye indirir: motorun yerel adresi ve `$.store`. Belirtecin komut satırına yazılmaması onu süreç listesinden uzak tutar.

## Sonuçlar

- docs/13 §1 (ağaç), §3 (bant satırı), §6 (başlatma), §9 (bulgular); docs/06 §7.3 (kaldırma komutu); docs/18 §6 (seviye 3 artık `422` değil) güncellenir.
- Canlı doğrulamalar (`${user_config.*}`, iki kanca kümesinin tekilleşmesi, VS Code panelinde bant, `claude plugin validate --strict`, `claude plugin test`) CNL-MOD'da Enes'e kalır.
