# 21 · Paketleme ve yayın

## 1. Dağıtım biçimleri

| Biçim | Kime | İçinde | Aşama |
| --- | --- | --- | --- |
| npm paketi `seyir` | Node kurulu olan herkes | CLI, motor, derlenmiş Atölye | A3'ten itibaren yerelde; yayın A13 |
| Claude Code eklentisi | Claude Code kullanıcıları | Kancalar, MCP kaydı, beceriler, mod | A9 |
| Masaüstü uygulaması | Kod bilmeyen kullanıcı | Aynı motor ve arayüz, Electron kabuğunda; Node gerekmez | A13 |

Üçü aynı depodan, aynı sürüm numarasıyla çıkar.

## 2. npm paketi

- Tek yayınlanan paket: `seyir`. Çalışma alanı paketleri (`core`, `adapters`, `mapper`, `engine`) yayın sırasında içine derlenir; `bin`: `seyir`.
- Çalışma zamanı: Node 24 ve üzeri (`engines`). Daha eski Node'da CLI açık bir iletiyle çıkar.
- Yerel eklenti yok: depolama `node:sqlite`, çözümleme WASM. Kurulum betiği (`postinstall`) yok.
- Atölye'nin derlenmiş dosyaları ve tree-sitter dil dosyaları paketin içindedir; çalışırken ağdan bir şey indirilmez.
- Deneme: `npx seyir` (kurmadan). Kalıcı: `npm i -g seyir`.
  - npx paketi kendi önbelleğinde (`_npx` klasörü) çalıştırır ve o klasörü sonra silebilir. Bu yüzden npx'ten çalışan kurulum, programın yolunu yazan iki şeyi yazmaz: durum satırını ve Codex ile Gemini'nin kanca komutunu. Plan nedenini söyler ve kalıcı kurulumu önerir. Yol yazmayan HTTP kancaları, telemetri ve MCP girdisi kurulur (karar 0033 madde 31).
- Paket boyutu hedefi: sıkıştırılmış 15 MB altı (dil dosyaları en büyük kalem; yalnız desteklenen dört dil paketlenir). 0.1.0'da ölçülen: 5,1 MB.

Ad: `seyir` 20 Kasım 2026'da npm'de boştu. A0'ın ilk işi adı ayırmaktır (boş bir 0.0.1 yayını); ad doluysa ya da Enes başka ad seçerse docs/04 §8 uygulanır.

## 3. Derleme

- Yayın paketi `tools/pack.ts` ile toplanır (karar 0033). CLI, motor ve bütün çalışma alanı paketleri rolldown ile `dist/` altına düz JavaScript olarak demetlenir; ayrıştırma işçisi ayrı bir giriştir. Atölye `vite build` ile derlenip `web/` altına konur. Dosyalarını yanlarında arayan dört paket (`web-tree-sitter`, `@vscode/tree-sitter-wasm`, `node-sql-parser`, `playwright-core`) demete girmez, `bundleDependencies` ile paketin içinde taşınır. Paketin genel girişi `bin/cli.js`tir: önce Node sürümünü denetler, kurulumun ajan ayarlarına yazdığı her komut onu gösterir.
- Paketin düzeni: `bin/`, `dist/` (demet ve depo göçleri), `web/`, `data/` (hizmet ve kitaplık tabloları), `demo/` (kayıtlı gösteri), `.claude-plugin/` ve `plugin/` (eklenti), `LICENSE`.
- Mod ayrı derlenir: tek ES modülü, **küçültülmeden**, `$` çağrıları olduğu gibi (docs/13 §2). Derleme sonrası `claude plugin validate --strict` koşar (Claude Code kuruluysa).
- Derleme belirlenimcidir: aynı commit aynı dosyaları verir; sürüm ve commit kimliği `seyir --version` çıktısındadır.

## 4. Masaüstü uygulaması (Electron)

Karar gerekçesi docs/00 K-18.

Ayrıntı ve gerekçe: karar 0033, masaüstü eki.

- Uygulama yayın paketini `resources/seyir` altında taşır. Ana süreç motoru paketin `dist/desktop.js` girişinden kendi içinde başlatır; pencere `http://127.0.0.1:<port>` adresini yükler. Arayüz kodu tarayıcı sürümüyle aynıdır ve kişinin makinesinde Node gerekmez.
  - Durum satırı ile Codex ve Gemini kancaları CLI'yi çalıştırır, bu yüzden PATH'te Node 24 ya da üstü ister.
  - Node bulunamazsa bu bağlantılar "Node gerekir" notuyla engellenir.
- Pencere güvenliği:
  - `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` (bütün sayfalar için); webview ve menü yok.
  - Ana pencere yalnız Atölye'nin kökenini gösterir.
  - Ön yükleme betiği yalnız güncelleme kartının köprüsünü açar. Köprü yalnız Atölye penceresinden gelen çağrıyı yanıtlar.
  - Uzak içerik yüklenmez.
- Bağlantılar:
  - Projenin loopback'te çalışan uygulaması önizleme penceresinde açılır (`WebContentsView`). Bu pencerenin oturumu ayrıdır, izni ve indirmesi yoktur, yalnız kendi kökeninde gezinir.
  - Dışarıdaki adres kişinin tarayıcısında açılır.
  - Geri kalan her şey reddedilir.

  Atölye'deki önizleme çerçevesi tarayıcıdakiyle aynıdır. Çerçeveyi reddeden (`X-Frame-Options`) sayfanın "yeni sekmede aç" bağlantısı önizleme penceresini açar.
- Ekran görüntüsü uygulamanın kendi gizli penceresinde `capturePage` ile alınır (`ElectronBrowser`); sistem tarayıcısı ve `playwright-core` gerekmez.
- Sistem tepsisi:
  - Durum işareti şekille ayrılır: çalışıyor dolu nokta, bekliyor halka, durdu çarpılı halka.
  - Menüde açık ve bekleyen oturumlar, "Atölye'yi aç", açılışta başlatma, güncelleme denetimi ve "Çık" bulunur.
  - Pencere kapanınca motor tepside çalışmayı sürdürür, çünkü kancalar onu bekler. "Çık" önce motoru durdurur.
- Bildirimler: Atölye'nin tarayıcı bildirimleri. Electron bunları Windows bildirimine çevirir; pencere tepsideyken de sayfa yaşar.
- Açılışta başlama isteğe bağlıdır. İlk açılışta sorulur ve varsayılan cevap Hayır'dır.
- Güncelleme `electron-updater` ile yapılır. Denetim dış istektir ve docs/20 §6 kuralına uyar.
  - Varsayılan olarak kapalıdır. Bağlantı sayfasındaki kartta elle denetleme düğmesi ve açılış denetimi seçimi vardır.
  - Yeni sürüm yalnız istenince iner ve uygulama kapanınca kurulur.
  - Yayın adresi derlemede verilir (`SEYIR_UPDATE_FEED`). Adres yoksa kart bunu söyler ve hiçbir şey göndermez.
- Sigortalar: Node olarak çalışma, `NODE_OPTIONS` ve `--inspect` kapalı; uygulama yalnız bütünlüğü denetlenen asar dosyasından yüklenir.
- Paketler: Windows için NSIS kurulum dosyası (önce); macOS `dmg` ve Linux `AppImage` aynı yapılandırmadan. Kod imzalama sertifikası Enes'in kararı ve maliyetidir; imzasız Windows kurulumunda SmartScreen uyarısı çıkar ve kurulum sayfası bunu söyler.
- Masaüstü uygulaması ile `npx seyir` aynı anda çalışırsa ikinci başlayan, kilit dosyasından ilkini bulur ve onun penceresini açar (docs/04 §5).

## 5. Sürümleme ve uyumluluk

- Anlamsal sürüm. 1.0 öncesinde küçük sürüm kırıcı değişiklik taşıyabilir; değişiklik günlüğü (`CHANGELOG.md`) her sürümde yazılır.
- Üç şeyin sürümü ayrıca izlenir: depo şeması (`schema_version`; göçler yalnız ileri), olay şeması (`SCHEMA_VERSION`), eklenti ile motor arasındaki uyum (`/api/v1/health` içinde `minPlugin`).
- Desteklenen ajan sürümleri README'de tabloyla: her yayında hangi Claude Code sürümüyle sınandığı yazar. Biçim bekçisi (docs/06 §8) daha yeni sürümde sorunu kullanıcıya gösterir.
- Yükseltmede depo yedeği alınır: `seyir.db.bak-<şema sürümü>`, veritabanının yanında. En yeni ikisi tutulur; her silmede silinir, çünkü bütün projelerin kayıtlarını taşır. Bütün göç adımları tek işlemde koşar; biri başarısızsa dosya yükseltmeden önceki hâlinde kalır. Motor o zaman başlamaz ve kişiye önceki sürümün dosyayı açmayı sürdürdüğünü ve kopyanın yerini söyler. Salt okunur açılış yoktur: yeni kod eski şemayla doğru okuyamaz (karar 0033 madde 32).
- `minPlugin` 0.1.0'da yoktur: eklentinin eski bir sürümü henüz yok. Eklenti ile motor arasındaki sözleşme ilk kez değiştiğinde eklenir (karar 0033 madde 32).

## 6. Sürekli tümleştirme

GitHub Actions; iki işletim sistemi (Windows, Ubuntu), Node 24 ve 26.

| İş | Ne koşar | Ne zaman |
| --- | --- | --- |
| `check` | `pnpm check` | Her itme |
| `test` | `pnpm test` | Her itme |
| `e2e` | `pnpm test:e2e` (Playwright, sistem Chrome'u); masaüstü uygulamasının testleri yalnız Windows'ta | Her itme; Windows ve Ubuntu, Node 24 |
| `pack` | Paketi topla, temiz klasöre kur, `seyir --version` ve `seyir scan samples/fastapi-shop` (`tools/pack.test.ts`); ardından tarayıcı testleri kurulu kopyayla (`pnpm test:e2e --packed`). npm önbelleği ve ayar dosyası geçici klasördedir | Ana dal; Windows ve Ubuntu, Node 24 |
| `release` | Etiketle tetiklenir: npm yayını, eklenti paketi, masaüstü kurulum dosyaları. 0.1.0 için iş dosyası yazılmadı; yayın Enes'in elle onayıyla yapılır (ILERLEME §7) | Elle onay |

Canlı testler sürekli tümleştirmede koşmaz; kapı raporunda Enes'in makinesindeki sonuç yazar.

## 7. Yayın hazırlığı (A13)

- README (İngilizce ve Türkçe): ne olduğu tek cümleyle, 30 saniyelik ekran kaydı, kurulum, bağlantı seviyeleri, gizlilik bölümü ("verin makinende kalır" ve nasıl doğrulanacağı), kaldırma.
- Kayıtlı gösteri: `seyir replay` ile oynayan örnek oturum; tanıtım sayfasındaki canlı gösteri aynı veriyi kullanır.
- Adlandırma ve marka: Anthropic'in adları ve logoları ürün adında, logosunda ya da ortaklık izlenimi verecek biçimde kullanılmaz; "Claude Code ile çalışır" düz metin olarak yazılabilir (R-14).
- Lisans dosyası, katkı rehberi, güvenlik bildirimi adresi (`SECURITY.md`).
- Eklenti dizini başvurusu (karar Enes'in; docs/13 §8).
- Yayın öncesi güvenlik denetimi (docs/20 §8) ve kabul (docs/23).
