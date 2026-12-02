# 0024 · A6 harita kuralları: kimlikler, uç noktalar, tablolar, kenarlar, ısı ve fark

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A6.1–A6.11
- **Durum:** kabul edildi
- **Tür:** doküman boşluğunu doldurma · belgeden farklı davranış

## Bağlam

docs/10 §6–8 ve §11, docs/17 §3 ve docs/18 §4–5 A6'nın öğelerini tanımlar. Bazı noktaları ise açık bırakır:

- kimlik biçimi;
- kenarların kapsamı;
- ısının sönme sabiti;
- fark ucunun "önce" tarafı;
- birkaç sınır durumu.

Örnek projelerin beklenen dosyaları (A6.11) kod yazılmadan, kaynak okunarak elle yazıldı. Kurallar bu dosyalarla birlikte netleşti. Beklenti ile kod ayrıştığında karar gerekçeyle verildi; çıktı beklentiye kopyalanmadı.

## Karar

### Kimlikler

Bütün dedektörler aynı biçimi kullanır:

| Öğe | Kimlik |
| --- | --- |
| `endpoint` | `endpoint:<dosya>#<YÖNTEM> <tam yol>`. Her yönteme cevap veren uç için yöntem `ANY` olur. Supabase işlevi: `endpoint:<dosya>#ANY /functions/v1/<ad>` |
| `page` | `page:<dosya>#<rota>` |
| `table` | `table:<veritabanındaki ad, küçük harfle>`. PostgreSQL'in varsayılan `public.` öneki düşer (`table:auth.users` kalır) |
| `model-call` | `model-call:<dosya>:<satır>` |
| `prompt-file` | `prompt-file:<dosya>` |
| `test-suite` | `test-suite:<proje klasörü>#<çatı>`; kökte klasör boştur |
| `external-service` | `external-service:<services.json kimliği>` |

### Uç noktalar (D-01…D-06)

1. Önekler `finalize` adımında birleşir: yönlendirici bir dosyada tanımlanır, başka dosyada öneğiyle bağlanır. Bağlama zinciri bir uygulamaya varamazsa yol olduğu gibi yazılır ve uç `unsure` olur. Her yürüyüş sınırlıdır: bağlama döngüsü, uzun dışa aktarma zinciri ve geniş dallanma sabit iş tutar.
   - JS'deki `export * from` zinciri (dosya, ad, derinlik) başına bir kez yürünür; aynı yıldız teke indirilir. Ad çözme, dışa aktarma ve önek yürüyüşü 200.000 adımlık tek bir bütçeyi paylaşır. Bütçe biterse yarım kalan sonuç saklanmaz ve uç `unsure` olur. Güvenlik denetiminden önce kendini gösteren 12 yıldız taramayı 11,8 saniye durduruyordu; şimdi 2.000 yıldız 1 saniyenin altında biter.
2. **Sondaki eğik çizgi:**
   - FastAPI ve Flask, yönlendiricinin `/` yolunu öneğe ekler (`/products/`), çünkü bu iki çatı `/products` ile `/products/` adreslerini ayrı cevaplar.
   - Express, Hono, Fastify ve NestJS eklemez (`/api/notes`). Express katı yönlendirme kapalıyken iki adres arasında fark gözetmez; asıl biçim çizgisiz olandır.
   - `samples/express-vite/expected.json` çizgili yolları bekliyordu. Bu bir insan hatasıydı ve gerekçesi beklenti notuna yazılarak düzeltildi.
3. **Django:**
   - `include()` dahil edilen dosyaya izlenir;
   - Django REST framework yönlendiricileri okunur;
   - hiçbir yerden dahil edilmeyen URLconf yollarını korur ve `unsure` olur.
4. **NestJS:** `setGlobalPrefix` ve URI sürümleme okunur. `RouterModule` önekleri izlenmez; o projenin uçları `unsure` olur.
5. **Next.js:** rota grupları `(x)` ve paralel yuvalar `@x` yoldan düşer. Özel klasörler `_x` ve araya giren rotalar `(.)x` atlanır. `basePath` her rotanın başına gelir. Sayfa öğelerini de bu dedektör üretir.

### Tablolar (D-07…D-12, D-20)

1. **Olgular.** docs/10 §6.3'ün olgularına üç olgu eklendi:
   - `models`: tablonun koddaki adları;
   - `mismatches`: bir kaynakta olup ötekinde olmayan kolon;
   - `provider`: kaynağın adını verdiği veritabanı.
2. **Model ile göç uyuşmazlığı bulgu değil, olgudur.** docs/10 §6.3 bunu "bulgu" der. Bulgular A7'nin kurallarıyla doğar; A7 bu olgudan bulgu üretir.
3. **Güven:**
   - her adım ayrıştırıcıdan geçtiyse `certain`;
   - bir adım hoşgörülü okuyucudan geldiyse `likely`;
   - tablo değiştirilip hiç kurulmadıysa `unsure` (`definedIn` boş).
4. **Satır güvenliği:**
   - Açık `ENABLE` ya da `DISABLE` her zaman kazanır.
   - SQL'in kurduğu ve satır güvenliğine hiç almadığı tablo `disabled` olur. Satır güvenliğini DDL tanımlar: PostgreSQL'de varsayılan kapalıdır, öbür lehçelerde bu özellik yoktur. Beklenen dosyalar da bu kuralı kullanır (flask-legacy notu). Güvenlik kuralı G-06 yalnız Supabase ve PostgreSQL'e bakar.
   - Alembic `op.create_table` ve yalnız modelden gelen tablo `unknown` kalır.
   - Birleşmede DDL'in cevabı modelinkinin önüne geçer.
5. Hoşgörülü okuyucu `CREATE TABLE`'ın yanında `ALTER`, `INDEX` ve `POLICY` ifadelerini de okur.
6. **Sınırlar:** 10 kanıt, 100 yer ve model adı, 2.000 kolon, 500 dizin, 200 politika, 200 bin SQL adımı.
7. **Alembic zinciri:** Sürümler en küçük öbekle (min-heap) sıralanır; sıra kuralları değişmedi. `down_revision` bir demet olabilir (birleştirme sürümü). Güncel şablonun tür yazılı biçimi de okunur (`revision: str = "…"`). Döngü, kendini gösteren sürüm dahil, zinciri durdurmaz. Eski sıralama 20.000 sürümde 4,6 saniye sürüyordu (A6 test denetimi).

### Okuma ve yazma kenarları (A6.6)

Yeni dedektör **D-21** her dosyanın işlevlerinin tablolarla ne yaptığını dosya başına saklar. Böylece yeniden taramada yalnız değişen dosya okunur. `dataEdges` bunu, öğeler birleştikten ve `handles` kenarları çizildikten sonra uçlara bağlar.

1. **Kapsam:** işleyici ve onun adıyla çağırdığı işlevler, yalnız bir adım.
   - İşleyici, `facts.handler` adının son parçasıdır; `handles` dosyasında tanımlı olmalıdır (rota satırına en yakın, ondan sonra gelen). Yoksa o adla içe aktarılan işlev alınır. O da yoksa ucun satırında yazılan ya da çağrıya verilen en dıştaki işlevler alınır.
   - Bir sınıf bütün olarak sayılır.
   - İzlenen çağrılar: `f()`, `self.f()` ve `this.f()`, `mod.f()`, `Depends(f)` ve `Security(f)`. Çağrılan işlev aynı dosyada ya da bağlamanın satırındaki içe aktarmanın çözüldüğü dosyada tanımlı olmalıdır.
2. **Yöntem:** Python'da `request.method` sınamaları izlenir (`==`, `!=`, `in`, `not in`, `not`, `and`; `if`/`elif`/`else`). Dönen bir koruma bloğun kalanını sınırlar. `ANY` ucu her kullanımı alır.
3. **Tür:**
   - SQL deyimine göre karar verilir. CTE adları, küme döndüren işlevler ve çalışırken kurulan adlar tablo sayılmaz.
   - ORM'de kurulan nesne (`M(...)`), yüklenmiş nesnenin alan değişikliği, `v.save()` ve `session.delete(v)` yalnız kalıcılaştıran bir işlevde (`add`, `commit`, `flush`, `merge`, `save`) yazma sayılır.
4. **Eşleme:** Ad üç yoldan biriyle tabloya bağlanır: `table:<küçük harfle ad>` öğesi, bir tablonun `facts.models` listesindeki ad ya da Prisma'nın küçük harfle başlayan istemci adı. Başka ad kenar vermez.
5. **Kenar:** Her uç için (tür, tablo) başına bir kenar çizilir. Kanıtı ilk kullanımın satırıdır. Kenar şemasında güven alanı yoktur; `reads` ve `writes` kenarlarının hepsi türünden ötürü `likely` sayılır (docs/10 §6.2).
6. **Sınırlar:**
   - dosya başına 2.000 kapsam ve kullanım, 4.000 çağrı;
   - en çok 64 halkalık zincir, 8.192 karakterlik SQL;
   - birleştirmede 5 milyon adım; uç başına 64 kapsam ve 256 kenar; toplam 50.000 kenar.
7. **İçe aktarma satırları:** İçe aktarma kenarları (kaynak, hedef) başına teke indirilir. Bu yüzden aynı dosyanın ikinci içe aktarması satırını kaybederdi. `build.ts` birleştirmeye her içe aktarma satırının hedeflerini ayrıca verir (`importsAt`).
8. **Okunmayanlar:** JS'de yöntem dalları (birden çok yönteme cevap veren JS işleyicisi zaten `ANY`), `select_from`, knex, Python Prisma, NestJS servis zincirleri, birden çok satıra yayılan `require`.

Eşik (A6 kapısı): eksik 0, fazla en çok %5. A6.11'de seçilen %20 eksik ve %50 fazla, çıktı görüldükten sonra seçilmişti; test denetçisi bunu buldu ve eşik sıkılaştırıldı. Bilinen her sapma `expected.json`'da gerekçesiyle `knownMissing` ya da `knownExtra` olarak yazılır; harita onu bulmaya başlarsa test düşer ve satır silinir. Tek bilinen eksik next-notes'tadır: NextAuth'un `signIn` geri çağrısındaki `db.user.upsert` kenarı. `NextAuth()` seçenek nesnesine gömülüdür ve çatıya özel bilgi ister.

**Örnek proje eşikleri (ALT-HARITA):**

| Ne | Eksik | Fazla | Kaynağı |
| --- | --- | --- | --- |
| Uç noktalar, tablolar, model çağrıları | 0 | %5 | docs/19 §5 |
| İçe aktarma kenarları | %2 | %5 | docs/19 §5 |
| Sayfalar, istem dosyaları, dış servisler, test takımları | 0 | %5 | A6.11 |
| `tests` ve `calls` kenarları (test dosyalarının ve servis SDK'larının içe aktarmaları) | %2 | %5 | A6.11 |
| `handles` ve `references` kenarları | 0 | %5 | A6.11 |
| `reads` ve `writes` kenarları | 0 | %5 | A6 kapısı |

A6 kapısında yedi örneğin hepsi her eşikte 0 eksik ve 0 fazla verdi; tek sapma next-notes'taki bilinen eksiktir. Kenar listelerinde yinelenen kenar da aranır; Vite betiklerinin portu ve D-16'nın bileşen listesi de karşılaştırılır.

### Model, servis, arayüz ve test (D-13, D-14, D-16, D-17)

1. **Model çağrıları:**
   - Bir çatı üzerinden yapılan çağrı (LangChain, LlamaIndex) `likely` olur. Yalnız içe aktaran dosya, içe aktarma satırında tek bir `likely` öğe alır.
   - İstemcisi başka dosyadan gelen çağrı, yalnız o dosya ya da proje o yöntemi taşıyan bir SDK'yı içe aktarıyorsa tutulur.
2. **İstem dosyaları:**
   - Klasörüyle (`prompts/`, `istemler/`), adıyla (`*.prompt.*`, `prompts.py`) ya da `system` anahtarıyla bulunur.
   - Çağrıya `references` kenarıyla bağlanır: önce onu adıyla anan çağrıya, yoksa aynı klasördeki çağrılara.
3. **Dış servisler:**
   - Liste `services.json`'dadır (33 servis).
   - Paketi içe aktaran her dosya servise `calls` kenarı alır. Kenar, içe aktarılanın ilk kullanıldığı yerde, yoksa içe aktarma satırında durur.
   - Yalnız tür içe aktarması da sayılır. Bildirim dosyası (`*.d.ts`) sayılmaz.
   - Model çağrısının sağlayıcısı ve SDK'sı paketin adından gelir (`@ai-sdk/<x>`, `scope/*`). Bu ad depodan geldiği için denetim, yön ve sıfır genişlikli karakterleri atılır ve kırpılır; başlık "Ajana sor" metnine girer (A6 güvenlik denetimi, TH-09).
4. **Arayüz:**
   - React Router ve Vue Router sayfaları tam rotalarıyla okunur. Dosya sistemli yönlendiricinin sayfaları D-05'indir.
   - D-05 Next.js'ten başka üç dosya sistemli yönlendiriciyi de yoldan okur. Her biri yalnız o çatı pakette bulunduysa okunur ve yapılandırmadaki temel yol eklenir:
     - Nuxt: `pages/**/*.vue`; `pages/` boşsa `app/pages/`.
     - SvelteKit: `src/routes/**/+page.svelte`; `(grup)` klasörleri yola girmez.
     - Astro: `src/pages/**/*.astro`, `.md`, `.mdx`; `.html` okunmaz.
     - Sayfanın kanıtı dosyanın boş olmayan ilk satırıdır.
   - `devCommand` ve `devPort`, `dev` ya da `start` türündeki çalıştırma komutudur ve onun `port` alanıdır. Port betikten (`--port`, `-p`, `PORT=`) ya da Vite betiği için klasörün `vite.config` dosyasındaki `server.port`'tan gelir. Varsayılan port tahmin edilmez.
   - `server.port` yalnız geliştirme sunucusunu açan Vite betiğine verilir: `vite`, `vite dev`, `vite serve` ya da `vite <klasör>`. `vite preview` önizleme portunu (`preview.port`, varsayılanı 4173) kullanır; `vite build` ve `vite optimize` sunucu açmaz. Bu üçü port almaz.
5. **Testler:**
   - Proje klasörü ve çatı başına bir `test-suite` öğesi vardır.
   - Test tarafı şunlardır: test dosyası, `conftest.py` ve test klasöründeki her dosya. Test tarafından içe aktarılan kaynak dosyaya `tests` kenarı çizilir.
   - Kapsama raporu yalnız dolaşmanın ulaştığı yerde okunur. `coverage/` klasörü her zaman atlanır ve `.gitignore` geçerlidir (docs/10 §2), bu yüzden çoğu Vitest, Jest ya da `coverage.py` raporu okunmaz. Dolaşma kuralı gevşetilmedi.
   - `node --test` ve `gotestsum` de `cmd.test` sayılır.

### Canlı ısı ve iz haritası (A6.7)

1. **Isı ve sönme:**
   - `t` ms önceki dokunuşun ısısı `0.01 ** (t / 90 000)` olur ve iki ondalığa yuvarlanır. Tam 90 saniyede 0.01'dir, sonrasında 0 (docs/10 §11). Kabuk komutunun parıltısı 90 saniyede 0.005'tir ve 0.01'e yuvarlanır.
   - Olaydaki yol kökün altına eşlenirken ajanın yazımı korunur. Windows'ta sürücü harfi ve ters eğik çizgi, macOS'ta harf büyüklüğü yalnız karşılaştırmada katlanır; eski kod macOS'ta `Src/App.ts`'i `src/app.ts` yapıyordu.
   - Okuma ve yazma ayrı sayılır; yazma baskındır.
   - Kabuk komutunun katman parıltısı dokunuşun yarısıdır (0.5).
2. **`heat` iletisi:**
   - Proje başına 500 ms'de en çok bir kez gider.
   - Son ısı sönünce bir kez boş ileti gider.
   - En çok 500 öğe taşır; fazlası `truncated` olarak işaretlenir.
3. **Öğe ayrıntısı:** ısısı sürüyorsa `heat` alanını taşır (docs/18 §4 "ısısı").
4. **İz haritası:**
   - Oturum bitince `session_trail` tablosuna yazılır (göç 6; docs/05 §5).
   - Olaylarla aynı sürede, bitişten sayılarak silinir (docs/20 §5).
   - Öğeler okunurken bugünkü haritadan bulunur. Haritada olmayan dosya `unmapped` sayılır.

### Fark ucu (A6.9)

1. Uç, oturumun yazdığı dosyaları gösterir.
   - **"Önce":** dosyanın son işlemedeki (`HEAD`) hâli.
   - **"Sonra":** diskteki hâli.
2. Git yalnız `git cat-file` ile çalıştırılır.
   - `git` PATH'te mutlak bir klasörde aranır; projenin içindeki bir `git.exe` hiç çalışmaz.
   - Çağıranın `GIT_*` ayarları temizlenir.
   - `core.fsmonitor` kapatılır, depo kökün üstünde aranmaz, çıplak depo açıkça istenir, çalışma ağacı `--work-tree=<kök>` ile verilir.
   - Tembel getirme iki yoldan kapanır: `GIT_NO_LAZY_FETCH` ve her çağrının başındaki `--no-lazy-fetch`. Değişken git 2.44 ile geldi; eski git (Apple Git 2.39, Ubuntu 22.04'ün 2.34'ü) onu sessizce yok sayıyordu. Güvenlik denetçisi, `core.sshCommand` taşıyan bir promisor deposunda komutun çalıştığını gösterdi. Eski git bilinmeyen seçenekte düşer, sonuç `base: none` olur. Eksik nesne "yok" değil `unknown` sayılır.
   - Her çağrının süre ve çıktı sınırı vardır.
3. İki taraf da dosya ucunun korumalarından ve sır süzgecinden geçer. Satır farkı çekirdekteki Myers farkıdır; iş sınırı aşılırsa değişen orta bölüm bütün olarak silinmiş ve eklenmiş gösterilir (`coarse`).
4. **Bilinen sınır:** fark `HEAD`'e göredir, oturumdan önce işlenmemiş değişiklikler de görünür. Kontrol noktaları (`from`, `to`) A11'de gelir; o zamana dek bu parametreler `422` alır.
5. **Depoyu git'ten önce denetlemek (A6 güvenlik denetimi, TH-18):** Windows'ta git bir UNC ya da WebDAV yolunu yoklarsa NTLM bilgisi o sunucuya gider. Bu yüzden git başlamadan önce depo okunur ve bir kuşkuda `base: none` dönülür:
   - **İşaret dosyaları:** `.git` işaret dosyası (`gitdir:`), `commondir` ve `objects/info/alternates`. Sınırlar: 4 KiB ve 64 KiB, 5 düzey, en çok 64 depo. Ağ ya da NT yolu (`\\?\UNC\`, `\??\` biçimleri dahil) reddedilir. Adlandırılmış bir klasörden sonra gelen `..` da reddedilir.
   - **Yapılandırma:** git dizininin ve ortak klasörün `config` ve `config.worktree` dosyaları git'in ayrıştırıcısı gibi tek geçişte okunur.
     - `include.path`, `includeIf.*.path` ya da `core.worktree` ağ yolunu gösteriyorsa reddedilir.
     - `~/` ve `%(prefix)/` ile başlayan eklemeler denetlenemediği için reddedilir.
     - Ekleme zinciri en çok 5 düzey ve 16 yoldur. Bağlantı, okunamayan dosya ya da NUL baytı da reddedilir.
   - **Yoldaki bağlantılar:** git dizini, ortak klasör, her nesne deposu ve ekleme dosyası klasör klasör `lstat` ile yürünür, `realpath` hiç çağrılmaz. Proje dışındaki yol sürücü kökünden yürünür. Yolda bağlantı varsa reddedilir.
   - **Git dizininin içi:** her istekte bir kez `lstat` ile listelenir:
     - `HEAD`, `packed-refs`, `shallow`, `info/grafts`;
     - `refs/` ile `reftable/`;
     - her nesne deposunun iki harfli klasörleri, `pack/`, `info/` ve `commit-graphs/`.
     İçeride bağlantı ya da düz dosya ve klasör dışında bir şey varsa reddedilir. `hooks/` ve `logs/` bakılmaz, çünkü `cat-file` onları açmaz. Sembolik başvuru yalnız `refs/` altına ya da büyük harfli kök başvuruya, en çok 5 adım gider.
   - **Sınır:** bir istekte en çok 65.536 klasör girdisi listelenir. Daha büyük depo denetlenemez ve kullanılmaz (`base: none`).
   - **Bilinen sınır:** listelemeyle git'in başlaması arasında konan bir bağlantı, ancak bir sonraki istekte görülür. Bunu yapabilecek yazılım zaten kullanıcının adına çalışıyordur (docs/20 §2).
6. **Haritada olmayan dosya:** git'e ancak tarama onu tutacak olsaydı sorulur.
   - Oturumun sildiği ve yeniden taramanın düşürdüğü işlenmiş dosya, mapper'ın kurallarıyla (`IgnoreRules`) yoldan karara bağlanır.
   - Tarama dosyayı tutardıysa son hâli süzülerek gösterilir ve "silindi" denir.
   - `vendor/`, yok sayılan bir dosya ya da yarıda kesilmiş bir harita için cevap `unknown`'dır.
   - Hassas ya da özel yol, adıyla ikili dosya ve çok büyük dosya, haritadaki karşılıkları gibi reddedilir.

### Dosya ucu

- Bir klasör bağlantıyla değiştirildiyse altındaki eksik dosya `403 outside-project`, `detail: link` alır.
- `\` ile başlayan Windows yolu kök dışı sayılır.

### Anlatıcının dosya rolü (A6.10)

Rol önce haritadan sorulur. Katman yalnız kodu düzeltir; yolu ne olduğunu zaten söyleyen dosya rolünü korur. Tablo docs/08 §2'dedir.

### Mercekler (A6.8)

Mercekler yalnız haritayı okur (`packages/mapper/src/lenses/`). Ortak kurallar:

- Her olgu türü denetlenerek okunur. Türü yanlış olgu düşer, satır kalır.
- Satırlar kimlik sırasındadır.
- Sözleşme `packages/core/src/api/map.ts` dosyasındadır.

| Mercek | Kural |
| --- | --- |
| API | Her uç bir satırdır. `handlerFile`, `handles` kenarının hedefidir. `reads` ve `writes` kenarlardan gelir. `tests`, işleyen dosyaya `tests` kenarı çizen test dosyalarıdır. `auth` yalnız D-19'un `yes`, `no` ya da `unsure` yazdığı yerde görünür (A7) |
| Veritabanı | Tablonun son şeklidir. `readBy` ve `writtenBy` uçlardan gelir. İlişki çizimi için her yabancı anahtar bir ilişkidir. Hedef tablo haritadaysa kimliği verilir (`known: true`); değilse adı yazıldığı gibi kalır (`auth.users`) |
| Model | Her çağrı bir satırdır. `endpoints`, işleyen dosyası içe aktarma çizgesinde en çok 3 adımda çağrının dosyasına ulaşan uçlardır: ilk 50'si listelenir, `endpointsTotal` hepsini sayar. `keys`, çağrının dosyasında ya da onun doğrudan içe aktardığı dosyada okunan ve adı anahtara benzeyen değişkenlerdir; yalnız adları verilir. İstem dosyaları onları anan çağrı sayısıyla, model adları onları yazan dosyalarla gelir |
| Arayüz | Sayfalar ve bileşen dosyalarıdır (en çok 500, toplam sayıyla). Dosya sistemli yönlendirici (Next.js, Nuxt, SvelteKit, Astro) klasör başına belirlenir. Ayrıca `dev` ve `start` komutları portlarıyla gelir |
| Testler | Takımlar; katman başına testi olan ve olmayan kod dosyaları (test tarafı, fikstür ve sahte dosya sayılmaz); işleyen dosyasına hiçbir testin ulaşmadığı uçlar. Son koşu (`lastRun`) haritadan değil olaylardan gelir: projenin en yeni 20 oturumunda biten son `cmd.test` komutu. `ok`, `summary.ts` ile aynı kuraldır |

Güvenlik merceği A7'ye kadar `unavailable` döner.

**Okunamayanlar (`notRead`, docs/10 §10):** Mimari dışındaki her mercek, haritanın bulduğu ama merceğin hiçbir dedektörünün okumadığı şeyleri sayar. Kural her merceğin dosyasında bir sabittir (`*_READS`, `packages/mapper/src/lenses/`):

- **Diller:** Yalnız sayılan bir dil, o dilde yazılan kod merceğin gösterdiğini taşıyabiliyorsa listeye girer. Uygulama yazılan genel diller (Go, Rust, Java, Kotlin, C#, Ruby, PHP, Swift, C, C++, Scala, Dart, Elixir, Lua) her mercekte sayılır. Bunlara ek olarak:
  - Veritabanı merceğine defter dosyaları eklenir.
  - Model merceğine defter dosyaları ile Vue, Svelte ve Astro bileşenleri eklenir.
  - Testler merceğine kabuk ve PowerShell eklenir (Bats, Pester).
  - Ortam merceğine bunların hepsi ile Prisma eklenir; D-15 `.prisma` dosyasındaki `env("X")` okumasını açmaz.
- **Hiçbir mercekte sayılmayanlar:** SQL, çünkü D-07 okur. Biçimleme, stil ve veri dosyaları.
- **Yığınlar ve kütüphaneler:** Hiçbir dedektörün okumadığı yığın ve kütüphaneler elle seçilmiş listelerden gelir; örneğin API merceğinde Go'nun web çatıları, ortam merceğinde Docker. Bunlarda dosya sayısı yazılmaz. Kütüphaneler merceğinde `what`, okunmayan bildirim dosyasının adıdır.
- **Sınır:** Liste en çok 100 satırdır.

Liste boşsa mercek "aradım, bulamadım" der; dolu ise "bu çatı ya da dil için dedektörüm yok" der. Mercek doluysa bile liste tablonun altında görünür. polyglot'ta API merceği `go (5 dosya)` ile `github.com/go-chi/chi/v5`'i sayar.

### Harita arayüzü (A6.8, A6.9)

1. **Çizim:** Katman kutuları ve aralarındaki akışlar React Flow ile çizilir (karar 0023). Açılan kutu dosyalarını yol sırasıyla, öbür öğelerini türlerine göre gösterir. 200 dosyadan büyük katmanda önce klasörler gelir.
2. **Mercekler:** Her mercek bir tablodur. Uzman kipte ek kolonlar açılır. Süzgeç ve arama tablonun içinde çalışır. Dedektörü olmayan mercek (A6'da güvenlik) "henüz bakılmıyor" der; "yok" demez.
3. **Yan panel:** kanıt, ilgili öğeler, etki ("doğrudan: 1 · dolaylı: 2") ve "Ajana sor" istemi. İstem yalnız panoya kopyalanır; panel hiçbir yazan istek atmaz.
   - Dosya olmayan öğede (uç nokta gibi) etki, ilk `handles` kenarının gösterdiği dosyanındır. Panel bunu yazar: "Bunu işleyen dosya değişirse: <yol>".
   - "Ajana sor" metninde öğenin adı ve yolu depodan geldiği için denetim ve yön karakterlerinden arındırılır. Satır sonları boşluğa döner. Ad 200, yol 300 karakterde kırpılır.
   - Öğenin bulguları A7'de gelir (`NodeDetail.findings`, karar 0025).
   - **Adres çubuğu (docs/17 §8):** tabloların süzgeci (`suz-<tablo>`) ve sıralaması (`sira-<tablo>=[-]kolon`), "ajanı izle" (`izle=1`) ve "bu oturumun izi" (`iz=1`) adrestedir. Bir tablonun süzgeci ve sıralaması mercekler arasında geçerken kalır. Geçersiz değer sessizce atılır. Bilinmeyen, sıralanamayan ya da gizli kolona sıralama yok sayılır.
4. **Ajanı izle:**
   - Görünüm ajanın dokunduğu dosyaya kayar. Yazma parıltısı okumanınkini bastırır.
   - Elle sürükleme izlemeyi durdurur. Azaltılmış hareket tercihinde nabız yoktur.
   - Tabloda ajanın o an dokunduğu satır, dokunuşun rengiyle hafifçe boyanır ve adının yanında sözcükle yazılır; renk tek ipucu değildir. Tek kenarlı renkli çizgi kullanılmaz.
5. **İz haritası:** katman başına sayılar, haritada olmayan dosyaların sayısı ve son test koşusu.
6. **Kod görüntüleyici:** salt okunurdur ve satırları süzülmüş gelir. Sır `«gizli»` görünür. İkili ya da hassas dosya sözle reddedilir.
7. **Fark görüntüleyici:** Oturum kartından açılır. Hassas, değişmemiş, silinmiş, yeni, proje dışında yazılmış dosyayı ayrı ayrı söyler. 2.000 satırda keser ve kestiğini yazar.
8. **Ölçüm (PRF-ARAYUZ, 2.000 öğelik harita):** ilk çizim 1.500 ms'den, kaydırmada p95 50 ms'den kısa olmalıdır. Başsız Chrome'da ilk çizim 63–67 ms, kaydırma p95 4 ms ölçüldü.

### Yeniden derleme

docs/10 §9 "yalnız etkilenen dedektörlerin `finalize` adımı yeniden koşar" der. Kod her derlemede bütün dedektörlerin `finalize` adımını koşar: dosya başına saklanan çıkarımlar yeniden okunmaz, yalnız birleştirme yeniden yapılır.

- **Neden:** Hangi dedektörün etkilendiğini izlemek bir yanlışta haritayı sessizce eski bırakırdı. D-21 ile birleştirme ağırlaştı ama sınırlıdır: 5 milyon adım.
- **Ölçüm:** PRF-TARAMA'da 10.002 dosyalık depoda tek dosyalık değişiklik ölçülür. Sınır 500 ms'dir; değer A6 kapı raporundadır.
- docs/10 §9 buna göre düzeltildi.

## Seçilmeyen seçenekler

- **Okuma ve yazmayı dosya düzeyinde çizmek** (docs/10 §6.2'nin ilk cümlesi): kenar, işleyicinin dosyasında ya da bir adım içe aktardıklarında tablo adı geçince çizilirdi. Böyle olunca bir dosyadaki her uç, o dosyanın andığı her tabloya bağlanırdı; fastapi-shop'ta 16 kenar yerine onlarca kenar çıkardı. Haritanın yanlışı ürüne güveni bitirir (PLAN A6).
- **Rapor dosyaları için `coverage/` ve `.gitignore` kuralını delmek:** dolaşma kuralına istisna açardı. Enes isterse sonraki bir aşamada açılabilir.
- **Satır güvenliğini yalnız PostgreSQL bağlamında `disabled` saymak:** bağlamı bağımlılıktan çıkarmak gerekirdi. DDL zaten cevabı veriyor.
- **Express'te de sondaki çizgiyi korumak:** çatının davranışına aykırı olurdu.
- **Haritada olmayan dosyanın son hâlini hiç göstermemek:** A6 kapısında ilk düzeltme buydu. Oturumun sildiği `README.md` de "bilinmiyor" görünüyordu; docs/17 §3 silinen dosyayı ayrıca söylemeyi ister. U2U-HARITA bunu yakaladı; yerine tarama kuralları kullanıldı.
- **Git sürümünü bir kez sorup 2.44'ten eskiyse farkı kapatmak:** bir komut daha çalıştırmak gerekirdi; `--no-lazy-fetch` aynı sonucu çağrının kendisinde verir.
- **Mercek tablolarının süzgecini yerel durumda tutmak:** docs/17 §8'e aykırıydı; sayfa yenilenince süzgeç kayboluyordu.

## Etkisi

- **Belgeler:** docs/05 §5, docs/08 §2–3, docs/10 §6.1 (D-05, D-20 ve yeni dedektör yolu), §7.1, §8.3, §8.4, §9, §10 ve §11, docs/18 §4–5, docs/20 §5. A6 kapısının düzeltmeleri bu kayda yazıldı (bölümler: uç noktalar, tablolar, okuma ve yazma kenarları, arayüz, ısı, fark ucu, mercekler, harita arayüzü, yeniden derleme).
- **Depo:** göç 6 (`session_trail`).
- **Değişmez ilkeler:**
  - İ-02: harita model çağırmaz;
  - İ-08: veri makineden çıkmaz;
  - İ-12: her öğenin kanıtı vardır. Korundu.

## Enes'in onayı

Gerekmiyor. Kararlar belgelerin boşluğunu doldurur ve davranışı belgelere uydurur; ürünün kapsamı değişmedi. Kapsama raporlarının okunması Enes isterse yeniden açılabilir.
