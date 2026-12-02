# 0022 · A5 denetim düzeltmeleri: kök koruması, kötü niyetli girdi, sırlar ve bağlantılar

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A5 kapısı
- **Durum:** kabul edildi
- **Tür:** belgeden farklı davranış

## Bağlam

A5 kapısında güvenlik ve test denetçileri haritayı inceledi. Bulgular üç başlıkta toplandı:

- **Kök:** ağ yolu, ev klasörü ya da ajanın kendi verisi proje kökü olarak taranabiliyordu.
- **Kötü niyetli girdi:**
  - Taranan depo kötü niyetli olabilir. Glob, YAML, bildirim ve kilit dosyaları geri izleyen düzenli ifadelerle ya da çok büyük girdiyle taramayı dakikalarca durdurabiliyordu (G2).
  - Bağlantının içindeki kural dosyası okunuyordu. İzleyici, bağlantının altındaki dosyayı okutuyordu (G7).
- **Metin:**
  - README satırları ve betik adları uçbirime denetim karakteri taşıyabiliyordu (G5).
  - Örnek `.env` dosyası değerleriyle sunuluyordu (T16).
  - Çekirdek ajanın dosya adlarını biliyordu (İ-10).

Kurarken docs/10'da yazmayan birkaç tanım da netleşti.

## Karar

### Kök koruması

1. **Reddedilen kökler (`rootGuard`).** Koruma yalnız yolları karşılaştırır, diskte hiçbir şeyi okumaz.
   - `remote`: ağ ya da aygıt yolu (`\\sunucu\paylaşım`, `//sunucu/...`, `\\?\…`) ve göreli yol. Dosya sistemine hiç sorulmaz, çünkü Windows'ta sormak o sunucuya bağlantı açar (karar 0015).
   - `broad`: proje sayılamayacak kadar geniş klasörler:
     - sürücü kökü;
     - ev klasörü ya da onu içeren bir klasör;
     - Windows sistem klasörü ve altı; `Program Files`, `Program Files (x86)` ve `ProgramData` klasörlerinin kendileri;
     - POSIX sistem klasörlerinin kendileri (`/usr`, `/etc`, `/home`, `/Users` gibi);
     - ajanın klasörü (`CLAUDE_CONFIG_DIR` ya da `~/.claude`) ve motorun klasörü, altlarıyla birlikte.
2. **Reddedilen kökte hiçbir şey çalışmaz.**
   - Tarama ve izleyici yoktur, harita saklanmaz. Korumadan önceki bir koşudan kalan harita okunmaz ve sunulmaz.
   - Özet `refused: remote | broad` taşır. Arayüz nedenini söyler ve tarama düğmesini göstermez.
   - `POST …/scan` şunu döner: `409 conflict`, `detail: root-refused`.
   - `scan` komutu klasöre bakmadan önce sorar, nedeni yazar ve 1 ile çıkar.
3. **Özel yollar her kökte dışarıdadır.** Ajanın klasörü, ayar dosyası (`~/.claude.json`) ve motorun klasörü bir kökün altındaysa yürünmez, izlenmez, sunulmaz (`privateUnder`). Büyük küçük harf ayrımı yapılmaz.

### Sırlar ve özel dosyalar

4. **Hassas listeye eklenenler (`isSensitivePath`):**
   - adı `.env` ile biten dosyalar (`prod.env`, compose `env_file`) ve `.envrc`;
   - `.asc`, `.gpg` ve `.ppk` uzantılı dosyalar, `kubeconfig*`, `.pgpass` ve `.credentials.json`;
   - motorun klasörü her derinlikte;
   - GitHub CLI'nin `hosts.yml` dosyası.
5. **Ajanın kendi dosyalarını bağdaştırıcı söyler (İ-10).** Çekirdekte ajan adı geçmez.
   - Çekirdeğin `sensitivePaths(extra)` işlevi kendi listesine, çağıranın bildiği kalıpları ekler.
   - Claude Code bağdaştırıcısı bu kalıpları `CLAUDE_CODE_PRIVATE_FILES` ile verir: `.claude.json`, `.claude/settings.json`, `.claude/settings.local.json` ve `.claude/` altındaki `.jsonl` kayıtları.
   - Motor birleşik kuralı (`isPrivateFile`) tarayıcıya, dizine ve dosya ucuna geçirir.
6. **Dosya sunulurken yeniden denetlenir.** Dosya ucu, haritada saklanan `sensitive` bayrağına ek olarak yolu `isPrivateFile` kuralıyla ve özel yollarla yeniden denetler. Böylece kural eklenmeden önce saklanmış bir harita da yeni kurala uyar.
7. **Yeni süzgeç kuralları:**
   - `pgp-private-key`: PGP özel anahtar bloğu.
   - `putty-key`: PuTTY anahtar dosyası.
   - `url-token`: adresin kullanıcı yerindeki belirteç (`https://<20 karakter ve üstü>@host`). `git@` gibi kısa bir kullanıcı adı kalır.
8. **Koddaki varsayılan gizlenir (T2).** Adı sır gibi duran bir değişken için kodda yazılmış varsayılan değer yeni `env-default` kuralıyla gizlenir. İki biçim tanınır:
   - çağrının ilk argümanından sonraki değer: `os.getenv("API_TOKEN", "…")`, `ENV.fetch(…)`, `config("SECRET_KEY", default="…")`;
   - `??`, `||` ya da `or` ardından gelen değer: `process.env.API_TOKEN ?? "…"`.

   Değişken tanımsızken çalışan değer bu olduğu için çoğu zaman gerçek bir anahtardır. Kural ortak süzgeçte durur, yani dosya ucunda da, ajanın okuduğu dosyanın akıştaki çıktısında da çalışır. Haritadaki kanıt alıntısı zaten addan kuruluyordu (karar 0021); varsayılan yalnız dosya ucundan sızıyordu.
9. **Örnek `.env` dosyası yalnız adlarıyla sunulur (T16).**
   - `.env.example`, `.env.sample`, `.env.template`, `.env.ornek`, `.env.dist` ve `.env.defaults` dosyaları dosya ucundan okunurken her değer `«gizli»` olur. Adlar, yorumlar ve boş değerler kalır.
   - Önce genel süzgeç çalışır. Bu yüzden adı sır gibi duran bir atama `AD=«gizli»` biçiminde yazılır; `=` işaretinin çevresindeki boşluklar düşer.

### Denetim karakterleri

10. **Uçbirimin uyduğu karakterler ayıklanır (G5, TH-11).**
   - `withoutControls` şunları atar: sekme ve satır sonu dışındaki C0 karakterleri, DEL, C1 karakterleri ve yön değiştiriciler.
   - Komutlar, adlar ve kanıt alıntıları kaynaktan alınırken ayıklanır. `scan` çıktısında her satır yeniden ayıklanır.
   - `--json` çıktısında bu karakterler `\uXXXX` kaçışıyla yazılır, bilgi kaybolmaz.

### Kötü niyetli girdi (G2)

11. **Çalışma alanı kalıpları geri izlemez.**
    - `apps/*` ve `packages/**` gibi kalıplar parça parça eşlenir. `*` tek bir klasör adının içinde kalır; tek başına `**` sıfır ya da daha çok klasör demektir.
    - 512 karakterden uzun ya da 32 parçadan çok bir kalıp hiçbir şeyle eşleşmez.
12. **YAML.**
    - İç içe yapı 64 düzeyde durur; daha derini düz metin kalır.
    - Çapa (`&x`) ve etiket (`!t`) değerin önünden atılır. Takma ad (`*x`), birleştirme anahtarı ve çok belgeli dosya düz metin olarak kalır.
    - Satır sonundaki boşluklar `trimEnd` ile atılır, geri izleyen bir ifadeyle değil.
13. **Bildirim dosyaları tek geçişte okunur.**
    - Şu dosyalarda bir öğenin satırı ve bölümü, dosya her öğe için yeniden taranmadan bulunur: `package.json`, `composer.json`, `pyproject.toml`, `Pipfile`, `Cargo.toml`, `pom.xml`, `requirements*.txt`, `Gemfile`.
    - Geri izleyen ifadeler kalmadı: `\s+$`, `\s+#.*$`, iç içe niceleyiciler, her öğe için yeniden kurulan ifade.
14. **Kilit dosyası bir kez ayrıştırılır.**
    - Aynı kilidi paylaşan alt projelerde dosya bir kez okunur; her alt projenin sürümleri ayrı saklanır.
    - pnpm kilidinde yalnız `importers:` bölümü okunur, en çok 4 MiB. Bölüm daha büyükse kesin sürüm yazılmaz, bildirilen aralık kalır.
    - `importers:` bölümü olmayan tek projeli v5 ve v6 kilitlerinde üst düzeydeki `dependencies`, `devDependencies` ve `optionalDependencies` bölümleri kök projeye (`.`) aittir.
    - Sürümden eş bağımlılık eki atılır: v5'te `_react@…`, sonraki sürümlerde `(…)`.
15. **Okuma düzeltmeleri:**
    - Poetry'de `*` aralık sayılmaz.
    - `requirements.txt` satırının sonundaki devam işareti (`\`) atılır.
    - `pyproject.toml` ve `Pipfile` dosyalarında bir adın satırı yalnız gereksinim dizilerinde ve bağımlılık tablolarında aranır. Bağımlılıklardan önce gelen `keywords = ["fastapi"]` satırı kanıt olmaz.
    - Cargo'da `path =` ile verilen paket projenin kendi paketidir, kütüphane sayılmaz; npm'deki `workspace:` gibi.
    - Gemfile'da bütün sürüm kısıtları okunur (`">= 7.1", "< 8"`). Bir grubun içindeki `platforms … do` bloğu grubu kapatmaz. `do` satırının sonundaki yorum bloğu bozmaz.
    - csproj'da sürüm `<Version>` alt öğesinden de okunur; niteliklerin sırası fark etmez.
    - Alt projedeki `prisma/` ve `supabase/` klasörleri o alt projenin yığınıdır. `requirements/` klasöründeki dosya, klasörün üstündeki projenin Python ve pip yığınıdır. `deno.jsonc` dosyası da TypeScript dilini verir.

### Bağlantılar (G7)

16. **Kural dosyası bağlantının içinden okunmaz.** `.gitignore` ve `.git/info/exclude` ancak dosyanın kendisi ve yolundaki her klasör düz bir dosya ya da klasörse okunur (`lstat` zinciri). Bağlantı olan bir alt klasördeki `.gitignore` kuralları uygulanmaz.
17. **İzleyici olayı bağlantının altını okutmaz.** `update()`, yolundaki bir klasör bağlantı olan değişikliği atlar ve o yolu dizinden siler. Tarama da aynı kurala uyar.

### Tanımlar

18. **Çalıştırma komutlarının türleri** docs/10 §6.4'teki tabloya yazıldı.
    - Tanınmayan bir araçta tür, aracın ilk üç komut sözcüğünden gelir. Bir kez çalışan iş `other` olur.
    - README satırı yalnız kurma, çalıştırma, test, derleme, denetim ya da veritabanı işiyse alınır.
19. **Python veri araçları.** `sqlalchemy` ve `alembic` artık `framework` değil, `data-tool` yığınıdır.
20. **Kullanılmayan bağımlılık** yalnız npm ve PyPI'de söylenir. Geliştirme bağımlılıkları ve `@types/*` paketleri sayılmaz.
21. **Ortam merceği.**
    - İstemciye açık önekler, sır gibi duran ad ve örnek dosya docs/10 §8.2'de tanımlandı.
    - Kodda bir varsayılan değer varsa `hasDefault` doğrudur:
      - okuma `??` ya da `||` işaretinin solundadır;
      - nesne çözümlemesinde varsayılan verilmiştir;
      - Python'da `os.environ.get` ya da `os.getenv` ikinci bir argüman alır;
      - ayar sınıfının alanı bir değer taşır.
22. **Katmanlar.**
    - `import alembic.env` gibi bir içe aktarmanın ilk adı standart kütüphanede ya da bildirilmiş bir dağıtımda varsa içe aktarma kütüphaneye bağlanır (PEP 420).
    - Bir Python dağıtımının katmanı, içe aktarıldığı adla aranır: `google-genai` için `google.genai`.
    - Adı belge gibi duran kod dosyası (`history.ts`) kod kalır.
    - İçe aktarmaları birden çok katman söyleyen bir dosyada öncelik şu sıradadır: `ai`, `api`, `data`, `frontend`, `test`.
23. **İzleyicinin toplama penceresi** ilk değişiklikle açılan sabit 300 ms'dir; sonraki değişiklikler onu uzatmaz. Her yol pakete son hâliyle bir kez girer (T12).
24. **PRF-TARAMA'daki değişiklik süresi:** toplanan değişikliğin işlenmeye başlamasından yeni haritaya kadar geçen süre. İzleyicinin 300 ms toplama süresi buna girmez.
25. **Kök klasörün adı yazılır.** Kesilen taramanın listesinde kök klasör boş bırakılmaz, "kök" diye yazılır (CLI ve arayüz).

## Seçilmeyen seçenekler

- **Kökü diske sorarak denetlemek** (gerçek yol, `stat`): ağ yolunda bağlantı açar. Yol karşılaştırması yeter.
- **Geniş klasörleri sınırlı taramak:** ev klasörü gibi bir kök başka projeleri ve kişisel dosyaları haritaya alır.
- **Ajan dosyalarını çekirdekte adlandırmak:** İ-10'u bozar. Mimari testi bunu yakaladı.
- **YAML için hazır bir kütüphane:** yeni bağımlılık olurdu. Haritanın gereksindiği alt küme küçük, sınırlar burada denetleniyor.
- **Örnek `.env` dosyasını hiç sunmamak:** adlar ve yorumlar ortam merceğinin kanıtıdır. Değerler gizlenince sızacak bir şey kalmıyor.

## Ertelenenler

ILERLEME §7'ye yazıldı:

- **Yalnız envanterdeki dillerin ortam okumaları görünmüyor.** Go gibi bu dillerde okunan bir değişken örnek dosyada varsa `unusedInCode` listesine düşer. Örnek: polyglot örneğinde `PORT`.
- **Defter içe aktarmaları okunmuyor.** Yalnız bir defterde (`.ipynb`) kullanılan kütüphane "kullanılmıyor olabilir" görünür.
- **Tekrarlanan ifade.** compose dosya adını tanıyan ifade iki yerde yazılı. Davranış aynı, yalnız bakım işi.

## Etkisi

- **Dokümanlar:**
  - docs/05 §3: hassas liste, ajan dosyalarını bağdaştırıcının vermesi.
  - docs/10 §1, §2, §3, §6.4, §8.1, §8.2 ve §13.
  - docs/18 §4: özetin `refused` alanı, `409 root-refused`, örnek `.env` dosyasının sunumu.
- **Testler:** GUV-YOL (`walk-guard`, `map-roots`), GUV-SIR (`private`, `redact`, `map-roots`, `map-python-default`), ENT-DIZIN (`map-scan-start`: tarama koşulu, T6; `map-watch-batch`: toplama penceresi, T12; `map-save-interval`: 5 saniyelik yazma, T13), BRM-TARAYICI ve BRM-DEDEKTOR (`hostile-inputs`, `manifests`, `stacks`, `run-kinds`, `env-lens`, `layers`), GUV-XSS (README satırı), CLI `scan`.
- **Değişmez ilkeler:** sıkılaşıyor. Hiçbir uç belirteçsiz değil, hiçbir dış istek eklenmedi. Ortam değişkeni değerleri yine okunmuyor; örnek dosyada bile sunulmuyor.

## Enes'in onayı

Gerekmiyor.
