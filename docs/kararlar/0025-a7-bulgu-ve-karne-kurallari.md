# 0025 · A7 bulgu, güvenlik denetimi ve karne kuralları

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A7.1–A7.8
- **Durum:** kabul edildi
- **Tür:** doküman boşluğunu doldurma · belgeden farklı davranış

## Bağlam

docs/11, docs/17 §4, docs/18 §4 ve docs/20 §6 A7'yi tanımlar. Şu noktaları açık bırakır:

- bulgu kimliğinin biçimi ve önem değerleri;
- bulguların hangi pakette üretildiği;
- git'e nasıl bakıldığı (karar 0015: `git status` ve `git diff` çalışmaz);
- karne ölçütlerinin kesin tanımları;
- görev metninin ve VS Code bağlantısının biçimi;
- açık sorgusunun ayrıntıları.

Örnek projelerin beklenenleri bu kurallardan, kod çalıştırılmadan elle yazılır (docs/19 §5).

## Karar

### Bulgu modeli (A7.1)

Şemalar `@seyir/core` içinde, `api/findings.ts` dosyasındadır.

- **Önem:** `critical`, `high`, `medium`, `low`, `info`. Önlem bulguları `info` taşır.
- **Kimlik:** `<kural>:<özet>`. Özet 16 onaltılık hanedir (FNV-1a 64 bit). Şunlardan hesaplanır: ilk kanıtın yolu, boşlukları sadeleşmiş alıntısı ve aynı dosyada aynı alıntının kaçıncı olduğu. Satır numarası özete girmez; üste satır eklenince bulgu değişmez, kapatma kaybolmaz. Proje genelindeki bulgular (karne eksikleri, toplu önlemler) kanıt yerine sabit bir anahtar kullanır: `KR-T3:project`.
- **Metin:** `title` ve `why` ileti anahtarıdır; değerleri `params` taşır (en çok 8; her biri süzgeçten geçmiş, en çok 120 karakter).
- **Sınırlar:** bulgu başına en çok 10 kanıt ve 50 öğe; proje başına en çok 2.000 bulgu. Fazlasında önce düşük önemliler düşer, yanıt `truncated` taşır.
- **Yaşam döngüsü:**
  - Yeni kanıt bulgu açar (`open`).
  - Kanıt kaybolursa bulgu `resolved` olur; zamanı ve kapatan oturum yazılır.
  - Kullanıcı gerekçeyle kapatır (`dismissed`; gerekçe 1–500 karakter). Kanıt durdukça kapalı kalır. Kanıt kaybolunca `resolved` olur.
  - Kapanmış bulgunun kanıtı dönerse yeniden açılır; `firstSeen` korunur.
  - Önlem bulgusu kapatılamaz (`409`).
- **Kapatan oturum:** kanıt dosyalarından birine en son yazan oturumdur (canlı iz ya da saklanan iz). Bulunamazsa boş kalır.
- **Gönderildi:** görev metni kopyalanınca ya da VS Code'a yazılınca `sent.at` yazılır. Sonraki taramada kapanmayan eksik "gönderildi, hâlâ açık" görünür (docs/11 §5).

### Nerede üretilir

| Yer | Ne |
| --- | --- |
| Harita (`@seyir/mapper`, taramada, dosya başına; artımlı taramada yalnız değişen dosyalar) | D-19; G-01, G-03…G-13, G-15…G-20; dosyadan okunan karne girdileri (`ProjectMap.profile`) |
| Motor | G-02 (git dizini); G-14 (`Registry`); karnenin hesabı; kalan ölçütlerin eksik bulguları; yaşam döngüsü ve depo |

Harita bulguları `ProjectMap.findings` alanında gelir. İki alan da isteğe bağlıdır; eski anlık görüntüler okunmaya devam eder. Denetimler ve karne girdisi dedektör arayüzünden geçer: kimlikleri `G-01`…`G-20` ve `KR`, kapsam beyanına (`detectorsRun`) bu adlarla girer.

### Git (karar 0015'in devamı)

Git yalnız nesne deposunu ve dizini okuyan komutlarla çağrılır. `map/git.ts` kuralları burada da geçer: mutlak yoldaki git, kabuk yok, süre ve çıktı sınırı, GIT_ ayarları temizlenmiş, `core.fsmonitor=false`.

| Komut | Ne için |
| --- | --- |
| `git ls-files -z` | G-02 (izlenen hassas dosyalar) |
| `git ls-tree -r -z HEAD` | KR-S3 (son işlemedeki blob kimlikleri) |
| `git -c log.showSignature=false log -20 --no-show-signature --format=%ct%x09%s%x00` | KR-S4 ve son işleme zamanı |

`git status` ve `git diff` yine çalışmaz.

KR-S3'ün "değişiklik" tanımı şudur: haritadaki bir dosyanın git blob kimliği HEAD'dekinden farklıdır ya da dosya HEAD'de yoktur. Blob kimliği SHA-1'dir: `blob <boy>\0` ve içerik. CRLF satır sonları LF'ye çevrilerek ikinci kez denenir. Yalnız değiştirilme zamanı son işlemeden sonra ve 24 saatten eski olan dosyalar hesaplanır (en çok 2.000). Fazlası varsa ölçüt uygulanamaz sayılır.

### Kimlik izi (D-19, A7.2)

docs/11 §3.2'deki izler tanınır. Ek kurallar:

- **`yes`:** FastAPI'de `dependencies=[…]` değeri uçta, `APIRouter(…)`, `include_router(…)` ya da `FastAPI(…)` içinde olabilir. NestJS'de denetleyicideki `@UseGuards` ve genel koruyucu (`useGlobalGuards`, `APP_GUARD`) da sayılır. `middleware.ts` eşleştiricisi yoksa her yolu kapsar.
- **`no`:** Uç `unsure` değildir (önek zinciri bir uygulamaya vardı). Uçta, yönlendiricisinde ve uygulamasında tanınan iz yoktur. Uçtan önce tanınmayan ara katman da yoktur.
- **`unsure`:** Zincir çözülemedi ya da uçtan önce adı tanınmayan bir ara katman var. Kimlik izi olmadığı bilinen ara katmanlar bu kuralı tetiklemez: `cors`, `json`, `urlencoded`, `helmet`, `morgan`, `compression`, `cookieParser`, `static`, `bodyParser`. Django REST'in genel `DEFAULT_PERMISSION_CLASSES` ayarı `unsure` verir.
- **Açık olması beklenen uçlar:** yolun bir parçası `health`, `healthz`, `login`, `signin`, `register`, `signup`, `token`, `docs`, `redoc` ya da `openapi.json` ise, ya da parça `webhook` ile başlıyorsa (büyük/küçük harf fark etmez); statik dosya uçları da. Liste motorun `config.json` dosyasındaki `openEndpoints` ile genişler (`*` joker).

### Güvenlik denetimleri (A7.3)

docs/11 §3.1'deki tablo geçerlidir. Ayrıntılar:

- **Bulgu birimi:** her kanıt yeri bir bulgudur. Kanıtı bir uç noktalar kümesi olan kurallar (G-15, G-16, G-17) işleyici dosyası başına tek bulgu verir. Toplu önlemler proje başına tektir (G-04 önlemi: "N uçta kimlik denetimi görülüyor").
- **G-01:** çekirdeğin sır süzgecinin (`redact`) kaynak satırlarında vurduğu her kural bulgudur. Güven, belirli öneki olan kurallarda (`sk-ant-…`, `ghp_…`) `certain`, genel atama kurallarında `likely` olur. Test, örnek ve fikstür yollarında güven `unsure` olur. Alıntı süzülmüş hâldir.
- **G-04:**
  - Önem ve güven: `auth: no` ve açık olması beklenmeyen uçlar risktir. Yazan uç (`POST`, `PUT`, `PATCH`, `DELETE`, `ANY`) `high`, okuyan uç `medium` alır. Güven `likely` olur.
  - Belirsiz uçlar: `auth: unsure` risk vermez. Mercekte "bakamadıklarım" altında sayılır.
- **G-06:**
  - Supabase projesi (Supabase göç klasörü ya da istemcisi var): RLS'i kapalı ya da politikası olmayan her tablo `high` risktir.
  - Supabase'siz PostgreSQL: aynı durum `low` ve `unsure` olur. Uygulama tek erişim yoluysa RLS bir ek savunmadır; her sunucu uygulamasını "ciddi" diye işaretlemek yanıltır. docs/11'den bu noktada ayrılınır.
  - `rls: unknown` olan tablo risk vermez, "bakamadıklarım" altında sayılır.
- **G-07 ve G-19 ayrımı:**
  - G-07 istemci önekli sır adlarını yakalar.
  - G-19 model çağrısının istemci katmanında yapılmasını yakalar.
  - Aynı satır iki kez sayılmaz: G-07 vurduysa G-19 aynı kanıtı almaz.
- **G-14:** ayrıntılar "Açık sorgusu" başlığında.
- **Bakılamayan denetimler:** Dile bağlı denetimler yalnız Python ve JS/TS için çalışır. Başka dildeki dosyalar mercekte "bu dil için bakamadım" diye, dil ve dosya sayısıyla listelenir.

### Karne (A7.5)

**Hesap:** Kategori puanı, geçen ölçütlerin ağırlıklarının uygulanabilir ölçütlerin ağırlıklarına oranıdır (0–100, tam sayıya yuvarlanır). Bütün ölçütleri uygulanamayan kategori `null` olur ve gri görünür. Genel puan yoktur.

**Kategori cümlesi:** kalan en ağır ölçütün cümlesidir (eşitlikte ilk sıradaki). Hepsi geçerse "hepsi yerinde" yazar.

**Eksik bulgusu:** Kalan her ölçüt bir eksik bulgusudur (`gap`, kimlik `KR-xx:project`). Önemi ağırlıktan gelir: ağırlık 3 ve üstü `medium`, ötekiler `low`. G kategorisinin ölçütleri eksik bulgusu üretmez; eksikleri, ölçütün saydığı güvenlik bulgularının kendisidir.

**Proje türü:** Haritada uç nokta, sayfa ya da web çatısı yoksa proje `script` sayılır. `script` projede D kategorisi ve KR-C3 uygulanamaz.

**Ölçütler:**

| Ölçüt | Geçer | Uygulanamaz |
| --- | --- | --- |
| KR-C1 (3) | Kökte README (`README`, `.md`, `.rst`, `.txt`) var ve ya bir başlığında kurulum ya da çalıştırma sözcüğü (`install`, `setup`, `getting started`, `quick start`, `usage`, `run`, `development`, `kurulum`, `çalıştır`, `başlarken`, `kullanım`) ya da ilk satırı bilinen bir komutla başlayan bir kod bloğu var | — |
| KR-C2 (2) | Manifestli her klasörün kilidi var (npm, pnpm, yarn, bun kilitleri; `poetry.lock`, `uv.lock`, `Pipfile.lock`, `pdm.lock`; ya da her satırı `==` ile sabitlenmiş `requirements*.txt`). Kilit klasörün kendisinde ya da çalışma alanı kökünde olabilir | Hiç manifest yok |
| KR-C3 (2) | `dev` ya da `start` türünde çalıştırma komutu var (D-18) | `script` proje |
| KR-C4 (2) | Örnek ortam dosyası var ve kodda okunan her değişkeni kapsıyor | Kod ortam değişkeni okumuyor |
| KR-C5 (1) | `.python-version`, `.nvmrc`, `.node-version`, `.tool-versions`, `mise.toml`, `runtime.txt`, `package.json` içinde `engines`, `packageManager` ya da `volta`, `pyproject.toml` içinde `requires-python` | — |
| KR-T1 (2) | Bir test çatısı öğesi (`test-suite`) var | — |
| KR-T2 (3) | En az bir test dosyası var | — |
| KR-T3 (3) | Testler lensinin son koşusu projenin en son oturumunda ve başarılı | Projenin oturumu yok |
| KR-T4 (2) | Uç noktaların en az yarısına bir test dokunuyor | Uç nokta yok |
| KR-T5 (1) | Kapsama ölçümü yapılandırılmış: `.coveragerc`, `[tool.coverage`, `pytest-cov`, `coverage`, `c8`, `nyc`, `@vitest/coverage-*` bağımlılığı, test yapılandırmasında `coverage`, betikte `--coverage` ya da `--cov` | — |
| KR-G1 (5) | Açık `critical` risk yok | — |
| KR-G2 (3) | Açık `high` risk yok | — |
| KR-G3 (1) | İzlenen hassas dosya yok ve `.gitignore` `.env` dosyasını kapsıyor | Git deposu değil |
| KR-G4 (1) | G-03 önlemi yerinde | Kod ortam değişkeni okumuyor |
| KR-G5 (1) | G-06 kapsamındaki her tabloda RLS açık ve politika var | Kapsamda tablo yok |
| KR-B1 (2) | README'de amaç var: ilk 30 satırda başlık, rozet, görsel ya da kod olmayan, en az 40 karakterlik bir paragraf; ya da `about`, `overview`, `what`, `purpose`, `introduction`, `amaç`, `hakkında`, `nedir`, `genel bakış` geçen bir başlık | — |
| KR-B2 (1) | Kodda okunan her ortam değişkeninin adı README'de ya da örnek ortam dosyasında geçiyor | Kod ortam değişkeni okumuyor |
| KR-B3 (1) | README'de `architecture`, `structure`, `folder`, `layout`, `mimari`, `yapı`, `klasör`, `dizin` geçen bir başlık, ağaç çizen bir kod bloğu (`├──`, `└──`) ya da `ARCHITECTURE.md` veya `docs/architecture*.md` dosyası | — |
| KR-B4 (2) | Kökte ajan talimat dosyası: `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules`, `.windsurfrules`, `.github/copilot-instructions.md` ya da `.cursor/rules/` altında bir dosya | — |
| KR-Y1 (2) | Hem biçimlendirici hem denetleyici yapılandırılmış. Biome ve Ruff ikisini birden sayar. Prettier, Black ve dprint biçimlendiricidir. ESLint, oxlint, Flake8 ve Pylint denetleyicidir | — |
| KR-Y2 (2) | JS/TS varsa kökte ya da her alt projede `strict: true` olan `tsconfig.json` (içerideki `extends` bir adım izlenir) ya da `checkJs: true`; Python varsa mypy ya da pyright yapılandırması | İkisi de yok |
| KR-Y3 (1) | İçe aktarma döngüsü yok (`cyclesOf`) | İçe aktarma kenarı yok |
| KR-Y4 (1) | 500 satırı aşan kaynak dosya sayısı, kaynak dosyaların yirmide birini (aşağı yuvarlanmış) geçmiyor | Kaynak dosya yok |
| KR-Y5 (1) | Çözülemeyen içe aktarma yok | İçe aktarma yok |
| KR-S1 (3) | Kökte `.git` var (klasör ya da çalışma ağacı işaretçisi, bağlantı değil) | — |
| KR-S2 (2) | Kökte `.gitignore` var. JS varsa `node_modules/`, Python varsa `__pycache__/` ile `.venv/` ya da `venv/` yok sayılıyor | Git deposu değil |
| KR-S3 (1) | 24 saatten eski işlenmemiş değişiklik yok (yukarıdaki tanım) | Git deposu değil, işleme yok ya da hesap sınırı aşıldı |
| KR-S4 (1) | Son en çok 20 işlemenin hiçbirinin başlığı boş ya da tek sözcük değil | İşleme yok |
| KR-I1 (3) | Projenin etkin planı var (plan dosyası ya da bildirilmiş plan, docs/09) | — |
| KR-I2 (2) | Projenin en son oturumunda bir adımın durumu değişti | Plan ya da oturum yok |
| KR-I3 (1) | Kökteki `CLAUDE.md` ya da `AGENTS.md` sözleşme işaretini taşıyor (`<!-- <ürün komutu>:begin -->`, docs/12 §6) | — |
| KR-I4 (1) | Kökte `CHANGELOG*`, `HISTORY*` ya da `CHANGES*` dosyası, ya da `docs/adr`, `docs/decisions`, `docs/kararlar`, `adr`, `decisions` klasörlerinden birinde en az bir `.md` | — |
| KR-D1 (2) | `build` türünde çalıştırma komutu, `pyproject.toml` içinde `[build-system]` ya da bir `Dockerfile` | `script` proje |
| KR-D2 (2) | Konteyner ya da barındırma yığını var (`container`, `hosting`) | `script` proje |
| KR-D3 (2) | Sürekli tümleştirme yığını var (`ci`) | `script` proje |
| KR-D4 (1) | Ortamı adlandıran bir değişken kodda okunuyor (`NODE_ENV`, `APP_ENV`, `ENV`, `ENVIRONMENT`, `PYTHON_ENV`, `FLASK_ENV`, `DJANGO_SETTINGS_MODULE`, `RAILS_ENV`, `VERCEL_ENV`, `MODE`) ya da ortama özel dosya var (`.env.production`, `.env.development`: yalnız adı; `settings/production.py`, `settings/prod.py`, `config/production.*`, `docker-compose.prod.yml`) | `script` proje |

**Saklama:** Karne her taramadan sonra hesaplanır. Bir öncekinden farklıysa `scorecard_history` tablosuna yazılır (göç 7; proje başına son 100 satır). Çizgi grafik bu satırlardan çizilir. Kontrol noktaları (A11) karneyi ayrıca saklar.

### Eksikten göreve (A7.6)

**Metin:**

- Görev metni `tasks` kataloğundan kurulur. Çerçeve şöyledir: görev cümlesi, kanıt satırları (`- <yol>:<satır>  <alıntı>`), beklenen sonuç ve "Bitince neyi değiştirdiğini ve nasıl sınadığını yaz."
- Her kuralın görev cümlesi ve beklenen sonucu kendi anahtarındadır.
- Bir görevde en çok 5 bulgu olur; metin en çok 8 KiB'tır.
- Dil isteğin dilidir.

**VS Code bağlantısı:**

- Bağlantı öneki ajanın bağdaştırıcısından gelir. Claude Code için `vscode://anthropic.claude-code/open?prompt=` önekidir.
- Ajan adı çekirdeğe ve arayüz koduna yazılmaz.
- Arayüz, kullanıcının düzenlediği metni öneke kodlayarak ekler. Kodlanmış bağlantı 8.000 karakteri geçerse yalnız kopyalama sunulur.

**Uçlar:**

- `POST /api/v1/projects/:id/tasks/draft`
  - Gövde: `{ ids: 1–5 bulgu, lang? }`.
  - Döner: `{ text, targets: [{ agent, kind: 'vscode-prompt', prefix, maxLength }] }`.
  - Bir şey göndermez.
- `POST /api/v1/projects/:id/findings/sent`
  - Gövde: `{ ids }`.
  - Bulgulara "gönderildi" yazar.
  - Yeni uçtur.
- `POST /api/v1/findings/:id/reopen`
  - Kapatmayı geri alır.
  - Yeni uçtur; yanlış kapatma geri alınabilsin diye eklendi.

### Açık sorgusu (A7.8)

- **Uygulama:** `OsvRegistry` motorda yaşar ve `Registry` portunu uygular.
- **İstekler:**
  - Toplu sorgu `POST https://api.osv.dev/v1/querybatch` adresine gider (parça başına en çok 1.000 paket).
  - Önem için en çok 50 açığın ayrıntısı `GET https://api.osv.dev/v1/vulns/<id>` ile okunur.
  - Giden şey yalnız ekosistem, paket adı ve kilit dosyasındaki tam sürümdür. Sürümü aralık olan paket sorulmaz; sayısı söylenir.
  - Her istek 10 saniyede kesilir. Yanıt en çok 5 MB olabilir. Başka adrese yönlendirme izlenmez. `User-Agent` yalnız ürün komutu ve sürümüdür.
- **Günlük:** Her istek motor günlüğüne tek satır düşer: adres ve giden paketler (`ad@sürüm`).
- **Ne zaman sorulur:** Kapalı başlar. Açıkken tarama sonrasında, proje başına günde en çok bir kez sorar.
- **Önem eşlemesi:** OSV'nin `database_specific.severity` alanı kullanılır. `CRITICAL`, `HIGH`, `MODERATE` ve `LOW` sırayla `critical`, `high`, `medium` ve `low` olur; alan yoksa `medium`.
- **Bulgular:** Paket başına tek bulgu çıkar; kanıtı kilit ya da manifest satırıdır, `params` en çok 5 açık kimliği taşır. Açık yoksa önlem bulgusu çıkar: "Bilinen açık yok (sorgu tarihi)". Sorgu kapalıyken bulgu yoktur; mercek "bakılmadı: dış istekler kapalı" der.
- **Kütüphane açıklaması:** `describe` A7'de kapalı kalır.
- **Ayarlar:**
  - `GET /api/v1/settings` ve `PATCH /api/v1/settings` uçları gelir.
  - A7'de yazılabilen tek anahtar `outbound.advisories` (varsayılan `false`). Ötekiler okunur ve `false` döner; yazılmaya çalışılırsa `422`.
  - Değer `setting` tablosunda saklanır.

## Seçilmeyen seçenekler

- **Satır numarasını bulgu kimliğine katmak:** Üste satır eklenince bulgu değişir ve kullanıcının kapatması kaybolur.
- **`git status` ile KR-S3:** Düşman bir deponun süzgeçlerini ve izleme kancasını başlatabilir (karar 0015).
- **G-06'yı her PostgreSQL tablosunda `high` saymak:** Sunucu taraflı uygulamaların hepsi ciddi görünür; uyarı değerini yitirir.
- **Eksikleri ayrı tabloda tutmak:** Bulgu modeli `gap` türünü zaten taşır (docs/11 §2). Tek liste, tek sıralama, tek görev akışı demektir.

## Etkisi

- docs/05 §5: `finding` kolonları ve `scorecard_history` tablosu.
- docs/11 §3.1 (G-06) ve §3.2 (ek kurallar).
- docs/18 §4 ve §6: `findings/sent`, `reopen`, `settings`.
- docs/20 §6: OSV ayrıntıları.

## Enes'in onayı

Gerekmiyor. Kurallar docs/11'in boşluklarını doldurur. G-06'daki ayrılık uyarıyı daha dürüst yapar; güvenliği gevşetmez: Supabase tabloları yine `high` sayılır.
