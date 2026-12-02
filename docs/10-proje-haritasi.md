# 10 · Proje haritası

"Projemde ne var, nerede?" sorusunun cevabı (S4). Harita statik çözümlemeyle kurulur: model çağırmaz (İ-02), her öğe kanıt taşır (İ-12), dosya değiştikçe artımlı güncellenir. Kod `packages/mapper` içindedir ve yalnız `core` paketine bağlıdır.

## 1. Model

```ts
interface ProjectMap {
  root: string
  generatedAt: number
  stacks: Stack[]                 // dil, çatı, paket yöneticisi, çalışma zamanı
  layers: Layer[]                 // LayerId, başlık, dosya sayısı, giriş noktaları
  nodes: MapNode[]
  edges: MapEdge[]
  runCommands: RunCommand[]       // nasıl çalıştırılır, test edilir, derlenir
  stats: { files: number; lines: number; byLanguage: Record<string, number>; skipped: number }
  coverage: Coverage              // neyi çözümleyebildik, neyi çözümleyemedik (§10)
}
interface MapNode {
  id: string                      // kararlı: tür + yol (+ ad)
  kind: NodeKind
  layer: LayerId
  title: string
  path?: string; line?: number
  facts: Record<string, unknown>  // türe özgü (§5–8)
  evidence: Evidence[]            // { path, line, excerpt } — en az bir tane
  confidence: Confidence
}
interface MapEdge { from: string; to: string; kind: EdgeKind; evidence?: Evidence }
```

Katmanlar: `frontend` (kullanıcının gördüğü), `api` (dışarıya açılan sunucu yüzü), `service` (iş mantığı), `data` (veritabanı tanımı ve erişimi), `ai` (model çağrıları ve istemler), `external` (dış servisler), `test`, `config`, `docs`, `tooling` (betikler, derleme).

Bir dosyanın içe aktardığı kütüphaneler birden çok katman söylüyorsa öncelik şu sıradadır: `ai`, `api`, `data`, `frontend`, `test`. Python dağıtımının katmanı, içe aktarıldığı adla aranır: `google-genai` için `from google import genai`. Adı belge gibi duran kod dosyası (`history.ts`) kod kalır; `LICENSE` ve `CHANGELOG` belgedir (karar 0022).

## 2. Tarama

1. **Kök:** git deposunun kökü; yoksa oturumun klasörü. Tek depoda birden çok uygulama varsa (`apps/*`, `packages/*`, `services/*`) her biri alt proje olur; harita hem bütünü hem alt projeyi gösterir.
   - **Taranmayan kökler:** kök yalnız yol olarak karşılaştırılır, diske sorulmaz (karar 0022).
     - Ağ ya da aygıt yolu (`\\sunucu\paylaşım`, `//sunucu/...`) ve göreli yol hiç okunmaz (`remote`).
     - Proje olamayacak kadar geniş klasör taranmaz (`broad`): sürücü kökü, ev klasörü ya da onu içeren klasör, sistem klasörleri, ajanın klasörü ve motorun klasörü.
     - Reddedilen kökte tarama, izleyici ve saklanan harita olmaz. Özet nedeni `refused` alanında söyler.
   - **Özel yollar:** ajanın klasörü, ayar dosyası ve motorun klasörü bir kökün altındaysa yürünmez, izlenmez, sunulmaz.
2. **Dolaşma:** `.gitignore` kurallarına uyulur. Her zaman atlananlar: `.git`, `node_modules`, `.venv`, `venv`, `__pycache__`, `dist`, `build`, `.next`, `.turbo`, `coverage`, `target`, `vendor`, ikili dosyalar, 1 MiB üstü dosyalar (yalnız envantere girer; kilit dosyaları 16 MiB'e kadar okunur). Sembolik bağlantı ve junction izlenmez, yalnız sayılır (`stats.links`; karar 0021).
   - Kural dosyası (`.gitignore`, `.git/info/exclude`), ancak kendisi ve yolundaki her klasör düz bir dosya ya da klasörse okunur.
   - İzleyicinin bildirdiği bir değişikliğin yolunda bağlantı varsa dosya okunmaz, dizinden çıkar (karar 0022).
3. **Hassas dosyalar** (`isSensitivePath`, docs/05 §3): içerik okunmaz; `.env` ailesinde yalnız satır başındaki değişken **adları** okunur. Ajanın kendi dosyalarını (ayarlar, kayıtlar) ajanın bağdaştırıcısı ekler. Dosya ucu, sunarken yolu bu listeyle yeniden denetler (karar 0022).
4. **Kötü niyetli girdi:** taranan depo kötü niyetli olabilir. Bu yüzden hiçbir okuma geri izleyen bir düzenli ifadeyle yapılmaz ve büyük dosya taramayı durduramaz (karar 0022):
   - çalışma alanı kalıbı en çok 512 karakter ve 32 parçadır;
   - YAML iç içeliği 64 düzeyde durur;
   - bildirim dosyaları tek geçişte okunur;
   - pnpm kilidinin yalnız `importers:` bölümü okunur, en çok 4 MiB.
5. **Özet:** her dosyanın içerik özeti `file_index` tablosuna yazılır; özeti değişmeyen dosya yeniden çözümlenmez; boyu ve değişme zamanı aynı kalan dosya hiç okunmaz. Saklanan çıkarımlar bir sürüm taşır (çıkarıcı, dedektörler, paket yöneticileri ve proje klasörleri); sürüm değişince dosya yeniden çözümlenir (karar 0021).
6. **Bütçe:** 50.000 dosya ve 60 saniye. Aşılırsa tarama durur, o ana kadarki harita gösterilir ve neyin dışarıda kaldığı söylenir.

## 3. Yığın algılama

Kanıt dosyalarından; tahmin yok.

| Belirti | Sonuç |
| --- | --- |
| `package.json` (`dependencies`, `devDependencies`, `scripts`, `packageManager`), kilit dosyası | Node; paket yöneticisi; çatılar: `next`, `react`, `vue`, `svelte`, `@angular/core`, `astro`, `nuxt`, `@sveltejs/kit` (`sveltekit`), `express`, `hono`, `fastify`, `@nestjs/core`, `vite` |
| `pyproject.toml`, `uv.lock`, `requirements*.txt`, `Pipfile` | Python; çatılar: `fastapi`, `flask`, `django`, `pytest`; veri araçları: `sqlalchemy`, `alembic` |
| `go.mod`, `Cargo.toml`, `Gemfile`, `composer.json`, `*.csproj`, `pom.xml` | Dil ve paketler (yalnız envanter ve kütüphaneler; uç nokta ve şema dedektörleri T2 kapsamında yok) |
| `Dockerfile`, `docker-compose*.yml` | Konteyner; servis adları ve portlar |
| `supabase/`, `prisma/`, `drizzle.config.*`, `alembic.ini` | Veri aracı |
| `.github/workflows/`, `vercel.json`, `netlify.toml`, `fly.toml`, `render.yaml` | Sürekli tümleştirme ve barındırma |

T2'de tam desteklenen diller: **Python, JavaScript, TypeScript** (TSX ve JSX dahil), SQL ve Prisma şeması. Başka diller envanterde, kütüphanelerde ve güvenlik denetimlerinin dilden bağımsız olanlarında görünür; harita bunu açıkça söyler (§10).

## 4. Dil çözümleme

`web-tree-sitter` 0.27 ve `@vscode/tree-sitter-wasm` dil dosyaları (python, javascript, typescript, tsx). Çalışan hali: `packages/mapper/src/grammar/`.

- Çözümleyici ve dil dosyaları süreçte bir kez yüklenir, dosya başına ayrıştırıcı yeniden kullanılır; ağaç işi bitince `delete()` ile bırakılır (WASM belleği çöp toplayıcıya bağlı değildir).
- Çözümleme çalışan iş parçacığında yapılır; arayüz ve alıcılar beklemez.
- Sözdizimi hatası olan dosya atlanmaz: tree-sitter hatalı ağaç verir, bulunabilen çıkarımlar alınır ve dosya "kısmen çözümlendi" işaretlenir.
- Not: `tree-sitter-wasms` 0.1.13 dil dosyaları bu çalışma zamanında yüklenmiyor (20 Kasım 2026'da denendi). Dil dosyası paketini değiştirirken ABI sürümünü sına.

## 5. İçe aktarma çizgesi ve etki

- Her dosyadan içe aktarmalar çıkarılır: Python `import`, `from … import`; JS/TS `import`, `export … from`, `require()`, `import()`.
- **Çözme:** göreli yol dosyaya; Python paket içi mutlak içe aktarma kök paketlere (`src/` düzeni dahil); TS yol eşlemeleri (`tsconfig.json` içindeki `paths` ve `baseUrl`), `package.json` içindeki `exports` ve çalışma alanı paketleri. Çözülemeyen ve kök adı bağımlılıklarda olan içe aktarma bir `library` öğesine bağlanır; hiçbirine uymayan "çözülemedi" sayılır ve sayısı gösterilir. Python'da `__init__.py` olmayan klasör yalnız ad alanı parçasıdır: aynı adlı modül, düzenli paket, standart kütüphane modülü ya da bildirilmiş dağıtım önce gelir (PEP 420; karar 0021).
- Kenar: `imports` (dosya → dosya ya da dosya → kütüphane).
- **Etki** (`impactOf(path)`): ters yönde geçişli kapanış, en çok 3 adım; her adımda dosya sayısı ve katmanları. "Bu dosyayı değiştirirsen 7 dosya doğrudan, 19 dosya dolaylı etkilenir; 3'ü sunucu ucu."
- **Döngüler** ve **yetim dosyalar** (hiçbir yerden içe aktarılmayan, giriş noktası da olmayan kod dosyası) Uzman kipte listelenir.

## 6. Dedektörler

Dedektör, bir çatıyı ya da kalıbı tanıyıp haritaya öğe ve kenar ekleyen eklentidir.

```ts
interface Detector {
  id: string                                        // 'D-03'
  title: string
  applies(ctx: ScanContext): boolean                // yığına bakar
  files(ctx: ScanContext): string[]                 // hangi dosyalara bakacak
  detect(file: ParsedFile, ctx: ScanContext): Finding[]   // öğe, kenar ve dosya gerçekleri
  finalize?(all: Finding[], ctx: ScanContext): Finding[]  // dosyalar arası çözme (önek, ilişki)
}
```

Kural: dedektör yalnız gördüğünü yazar. Emin olamadığını `confidence: 'unsure'` ile işaretler; çıkarım yapmaz.

### 6.1 Liste

| No | Dedektör | Ne bulur | Aşama |
| --- | --- | --- | --- |
| D-01 | FastAPI | `@app.get(...)`, `@router.post(...)`; `APIRouter(prefix=…)` ve `include_router(…, prefix=…)` ile tam yol; `Depends(...)` bağımlılıkları | A6 |
| D-02 | Flask | `@app.route(...)`, `@bp.get(...)`, `Blueprint(url_prefix=…)` | A6 |
| D-03 | Django | `urls.py` içindeki `path()` ve `re_path()`; DRF `router.register` | A6 |
| D-04 | Express, Hono, Fastify | `app.get('/x', …)`; `app.use('/önek', router)` ile önek | A6 |
| D-05 | Next.js; dosya sistemli yönlendiriciler | `app/**/route.ts` (dışa aktarılan `GET`, `POST`… işlevleri), `pages/api/**`; sayfalar `app/**/page.tsx`, `pages/**`. Nuxt (`pages/**/*.vue`; `pages/` boşsa `app/pages/`), SvelteKit (`src/routes/**/+page.svelte`, `(grup)` klasörleri atlanır) ve Astro (`src/pages/**/*.astro`, `.md`, `.mdx`) sayfaları yoldan okunur; her biri yalnız o çatı pakette bulunduysa (karar 0024) | A6 |
| D-06 | NestJS | `@Controller('x')` ve `@Get()`, `@Post()` süsleyicileri | A6 |
| D-07 | SQL DDL | `CREATE TABLE`, `ALTER TABLE … ADD`, `CREATE INDEX`, yabancı anahtarlar; `ENABLE ROW LEVEL SECURITY`, `CREATE POLICY` | A6 |
| D-08 | Prisma | `model`, alanlar, `@relation`, `@id`, `@unique`; `datasource` sağlayıcısı | A6 |
| D-09 | SQLAlchemy | `class X(Base)`, `__tablename__`, `Column`, `mapped_column`, `ForeignKey`, `relationship` | A6 |
| D-10 | Alembic | `op.create_table`, `op.add_column`, `op.drop_table`; sürüm zinciri | A6 |
| D-11 | Django modelleri | `class X(models.Model)`, alanlar, `ForeignKey` | A6 |
| D-12 | Drizzle | `pgTable('x', {…})`, `sqliteTable`, `mysqlTable`; `references()` | A6 |
| D-13 | Model çağrıları | SDK içe aktarmaları ve çağrı noktaları (§7) | A6 |
| D-14 | Dış servisler | Bilinen SDK'lar (§7.3) | A6 |
| D-15 | Ortam değişkenleri | `process.env.X`, `import.meta.env.X`, `os.environ["X"]`, `os.getenv("X")`, pydantic `BaseSettings` alanları, `Deno.env.get` | A5 |
| D-16 | Arayüz | Çatı, sayfalar, bileşenler, yönlendirici tanımları (`react-router`, `vue-router`), geliştirme komutu ve portu | A6 |
| D-17 | Testler | Test dosyaları, test sayısı (`def test_`, `it(`, `test(`), çatı, yapılandırma | A6 |
| D-18 | Çalıştırma komutları | `package.json` betikleri, `Makefile` hedefleri, `pyproject` betikleri, `docker-compose` servisleri, `README` içindeki kod blokları | A5 |
| D-19 | Kimlik denetimi | Uç noktada ya da ara katmanda kimlik denetimi izleri (docs/11 §3.2) | A7 |
| D-20 | Supabase | `supabase/migrations/*.sql`, `supabase/functions/<ad>/` (her işlev `/functions/v1/<ad>` ucudur), tablo başına RLS durumu. İstemci kullanımı (`createClient`) D-14'ündür (karar 0024) | A6 |
| D-21 | Tablo kullanımı | Dosyadaki her işlevin hangi tabloyu okuduğu ve yazdığı (SQL deyimi, ORM çağrısı, model nesnesi); uçların `reads` ve `writes` kenarlarının girdisi (karar 0024). Bir uç dedektörü ya da D-20 uygulanınca Python, JS ve TS kaynaklarında çalışır | A6 |

Yeni dedektör eklemek: konusunun klasöründe bir dosya (`packages/mapper/src/detectors/endpoints/`, `database/`, `app/`; konusu olmayan tek dosyalık dedektör `detectors/<ad>.ts`), kayıt listesine (`detectors/index.ts`) ekleme ve `samples/` altında beklenen sonucu elle yazılmış bir örnek proje.

### 6.2 Uç noktalar (D-01…D-06)

Öğe `endpoint`; `facts`: `method`, `path` (önekler birleştirilmiş), `handler`, `router?`, `auth` (`yes`, `no`, `unsure`; D-19 doldurur), `params[]`. Kenarlar: `handles` (uç → işleyen dosya), `reads`/`writes` (uç → tablo). Kapsam işleyici ve onun adıyla çağırdığı işlevlerdir, bir adım; çağrılan işlev aynı dosyada ya da doğrudan içe aktarılan dosyada tanımlı olmalıdır (`Depends` dahil). Okuma ile yazma işleme göre ayrılır. Kenar şemasında güven alanı yoktur; bu iki kenar türü `likely` sayılır (karar 0024).

Yol birleştirme `finalize` adımında yapılır: yönlendiricinin nerede ve hangi önekle bağlandığı başka dosyadadır. Önek çözülemezse yol olduğu gibi yazılır ve `confidence: 'unsure'` olur.

### 6.3 Veritabanı (D-07…D-12, D-20)

Öğe `table`; `facts`: `columns[]` (`name`, `type`, `nullable`, `primaryKey`, `references?`), `indexes[]`, `rls` (`enabled`, `disabled`, `unknown`), `policies[]`, `source` (`sql`, `prisma`, `sqlalchemy`, `alembic`, `django`, `drizzle`), `definedIn[]`, `models[]` (tablonun koddaki adları), `mismatches[]`, `provider?`. Satır güvenliğini DDL söyler: açık `ENABLE` ya da `DISABLE` kazanır; SQL'in kurup hiç açmadığı tablo `disabled` olur (PostgreSQL'de varsayılan kapalı, öbür lehçelerde yok); Alembic'in ve yalnız modelin tanımladığı tablo `unknown` kalır (karar 0024).

- **Birden çok kaynak** aynı tabloyu tanımlayabilir (model ve göç). Tablolar adla birleştirilir; kolonlar birleşir; kaynaklar çelişirse (modelde var, göçte yok) bu `mismatches` olgusuna yazılır ("model ile göç uyuşmuyor"); bulguyu güvenlik ve karne kuralları üretir (A7, karar 0024).
- **Göç sırası:** SQL ve Alembic göçleri sırayla uygulanarak son şema kurulur (`CREATE`, sonra `ALTER`, `DROP`). Sıra dosya adından ya da Alembic `down_revision` zincirinden gelir.
- **SQL ayrıştırma:** önce `node-sql-parser` (PostgreSQL, MySQL, SQLite lehçeleri). Ayrıştırılamayan ifade için hoşgörülü yedek: `CREATE TABLE <ad> (` başlığını ve virgülle ayrılmış kolon satırlarını okuyan ayrıştırıcı; sonuç `confidence: 'likely'`. İşlev, tetikleyici ve `DO` blokları atlanır.
- **İlişkiler** yabancı anahtarlardan; mercek bunları varlık-ilişki çizimi olarak gösterir.
- Canlı veritabanına bağlanılmaz (docs/00 §3.3).

### 6.4 Çalıştırma komutları (D-18)

Her komutun bir türü vardır. Önce betiğin ya da hedefin adına, ad bir şey söylemiyorsa komutun kendisine bakılır. Aynı komut hangi dosyadan gelirse gelsin aynı türü alır: Makefile'daki `run` hedefi ile README'deki `make run` ikisi de `start`tır.

| Tür | Anlamı | Ad | Komut |
| --- | --- | --- | --- |
| `install` | Bağımlılıkları kurar, ortamı hazırlar | `install`, `setup`, `bootstrap`, `prepare` | `pnpm install`, `pip install …`, `python -m venv …`, `brew install …` |
| `dev` | Uygulamayı geliştirme için açar: değişince yeniden yükleyen sunucu ya da izleyici | `dev`, `develop`, `serve`, `watch` | `vite`, `next dev`, `flask run`, `manage.py runserver`, `--reload` ya da `--watch` ile başlatılan sunucu |
| `start` | Uygulamayı ya da servisi çalıştırır | `start`, `run` | `next start`, `uvicorn app.main:app`, `node server.js`, `go run .`, `python app.py`, `docker compose up` |
| `test` | Testleri koşar | `test`, `e2e`, `coverage` | `pytest`, `vitest`, `go test` |
| `build` | Derler ya da paketler | `build`, `compile`, `bundle` | `vite build`, `tsc`, `docker build` |
| `lint` | Biçim, kural ya da tür denetimi | `lint`, `format`, `check`, `typecheck` | `ruff check`, `eslint`, `prettier` |
| `other` | Geri kalan her şey; bir kez çalışan işler dahil | | Tohum verisi, göç, rapor, yedek: `scripts/` ya da `tools/` altındaki programlar ve adında `seed`, `migrate`, `report`, `backup` geçenler (`python -m scripts.seed_items`, `alembic upgrade head`) |

README'den yalnız kurma, çalıştırma, test, derleme, denetim ve veritabanı komutları alınır. `cd`, `export`, `cp` gibi kabuk adımları alınmaz (karar 0021).

Sınıflandırıcının tanımadığı bir araçta türü aracın kendi komut sözcükleri söyler. Araçtan sonraki ilk üç sözcükten tür söyleyen ilki karar verir: `npx supabase start` → `start`, `npx supabase functions serve notify` → `dev`, `pnpm dlx wrangler dev` → `dev`. Tür söyleyen sözcükler yalnız şunlardır: `dev`, `develop`, `serve`, `watch`, `start`, `test`, `build`, `lint`, `check`, `install`, `setup`. Bayrak, yol ya da dosya adı gelince komut sözcükleri biter. Bir kez çalışan iş yine `other` olur: `npx prisma migrate dev`, `npx supabase gen types` (karar 0022).

Komutlar ve adlar depodan geldiği için uçbirimin uyduğu karakterler (denetim karakterleri, yön değiştiriciler) kaynaktan alınırken ayıklanır (karar 0022).

## 7. Model katmanı ve dış servisler

### 7.1 Model çağrıları (D-13)

Öğe `model-call`; `facts`: `provider`, `sdk`, `call` (yöntem adı), `model?` (dizgi olarak yazılmışsa), `streaming?`, `tools?` (araç kullanımı görülüyorsa).

| Sağlayıcı | İçe aktarma | Çağrı kalıbı |
| --- | --- | --- |
| Anthropic | `anthropic`, `@anthropic-ai/sdk`, `claude_agent_sdk`, `@anthropic-ai/claude-agent-sdk` | `messages.create`, `messages.stream`, `messages.parse`, `query(` |
| OpenAI | `openai` | `responses.create`, `chat.completions.create`, `embeddings.create` |
| Google | `google.genai`, `@google/genai`, `google.generativeai` | `models.generate_content`, `generateContent` |
| Vercel AI SDK | `ai`, `@ai-sdk/*` | `generateText`, `streamText`, `generateObject` |
| Çatılar | `langchain*`, `llama_index`, `litellm`, `ollama`, `mistralai`, `cohere`, `groq` | içe aktarma yeter; çağrı noktası `confidence: 'likely'` |

Ek olarak: **istem dosyaları** (`prompts/`, `istemler/`, `*.prompt.*`, `prompts.py`, içinde `system` anahtarı geçen YAML ve Markdown) `prompt-file` öğesi olur; model çağrısından `references` kenarıyla bağlanır: önce dosyayı adıyla anan çağrıya, yoksa aynı klasördeki çağrılara (karar 0024). Koda gömülü model adları (`claude-…`, `gpt-…`, `gemini-…` kalıbına uyan dizgiler) listelenir; mercek "hangi modeller kullanılıyor" sorusunu cevaplar.

### 7.2 Mercek

"Yapay zekâ nerede çağrılıyor?": çağrı noktaları dosya ve satırıyla; her biri hangi uç noktadan ulaşılabilir (içe aktarma çizgesinde 3 adıma kadar); anahtar hangi ortam değişkeninden okunuyor; anahtarın istemci tarafı koda sızıp sızmadığı (docs/11 G-07).

### 7.3 Dış servisler (D-14)

Bilinen paket → servis eşlemesi bir veri dosyasındadır (`packages/mapper/src/detectors/services.json`): ödeme (stripe, iyzico), kimlik (auth0, clerk, next-auth, firebase-auth, supabase-auth), veritabanı ve arka uç (supabase, firebase, mongodb, redis), e-posta (resend, sendgrid, nodemailer), depolama (aws-sdk s3, cloudinary), izleme (sentry, posthog), mesajlaşma (twilio). Öğe `external-service`; kenar `calls`.

## 8. Kütüphaneler, ortam, arayüz, testler

### 8.1 Kütüphaneler

Öğe `library`; `facts`: `name`, `version` (kilit dosyasından kesin, yoksa bildirilen aralık), `direct`, `dev`, `usedIn` (içe aktaran dosya sayısı), `purpose?`, `latest?`, `vulnerabilities[]`, `license?`.

- **Kesin sürüm:** bağımlılığın bildirildiği klasöre en yakın kilit dosyasından alınır (karar 0022):
  - kilit dosyaları: `pnpm-lock.yaml`, `package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, `uv.lock`, `poetry.lock`, `Pipfile.lock`, `Cargo.lock`, `Gemfile.lock`, `composer.lock`;
  - her kilit bir kez ayrıştırılır, onu paylaşan alt projeler aynı sonucu kullanır;
  - pnpm kilidinin yalnız `importers:` bölümü okunur, en çok 4 MiB; bu bölümü olmayan tek projeli v5 ve v6 kilitlerinde üst düzeydeki bölümler kök projenindir;
  - eş bağımlılık eki sürümden atılır: `(…)`, v5'te `_react@…`.
- **Ne işe yarar:** önce gömülü kısa sözlük (en yaygın 300 paket için iki dilde bir cümle; `packages/mapper/src/data/libraries.json`); yoksa kayıt defterinin açıklaması (dış istek; açıksa); o da yoksa boş.
- **Açıklar:** OSV toplu sorgusu; paket adı, sürüm ve ekosistem gider, başka hiçbir şey gitmez (dış istek; kapalı başlar, docs/20 §6).
- **Kullanılmayan:** bildirilmiş ama hiçbir dosyada içe aktarılmamış doğrudan bağımlılık, "kullanılmıyor olabilir" (`unsure`; betiklerde ve yapılandırmada kullanılıyor olabilir). Yalnız içe aktarmaları okunan ekosistemlerde (npm, PyPI) söylenir. Geliştirme bağımlılıkları ve `@types/*` paketleri sayılmaz: onları içe aktarma değil araçlar ve derleyici kullanır (karar 0022).

### 8.2 Ortam değişkenleri (D-15)

Öğe `env-var`; `facts`: `name`, `usedIn[]` (dosya ve satır), `declaredIn[]` (`.env.example`, `.env` adları, `docker-compose`, CI), `hasDefault`, `clientExposed`. Değerler hiçbir zaman okunmaz ve saklanmaz.

- **İstemciye açık** (`clientExposed`): ad, paketleyicinin sayfanın koduna kopyaladığı bir önekle başlar: `NEXT_PUBLIC_`, `VITE_`, `PUBLIC_`, `REACT_APP_`, `EXPO_PUBLIC_`, `NUXT_PUBLIC_`. Önek adın başında olmalıdır; `MY_VITE_URL` açık değildir.
- **Sır gibi duran ad** (`secretLike`): adda büyük küçük harf ayrımı olmadan şu sözcüklerden biri geçer: `SECRET`, `PRIVATE`, `PASSWORD`, `PASSWD`, `TOKEN`, `APIKEY` ya da `API_KEY`, `ACCESSKEY` ya da `ACCESS_KEY`, `SERVICEROLE` ya da `SERVICE_ROLE`, `CREDENTIAL`, `AUTHKEY` ya da `AUTH_KEY`, `SIGNING`.
- **Örnek dosya:** adı `.env.example`, `.env.sample`, `.env.template`, `.env.ornek`, `.env.dist` ya da `.env.defaults` olan dosya. `docker-compose` ve CI tanımları örnek sayılmaz. Dosya ucu örnek dosyayı yalnız adlarıyla sunar: her değer `«gizli»` olur; yorumlar ve boş değerler kalır (karar 0022).
- **Varsayılanı var** (`hasDefault`): kod, değişken yoksa kullanılacak bir değer yazmıştır (karar 0022):
  - okuma `??` ya da `||` işaretinin solundadır;
  - nesne çözümlemesinde varsayılan verilmiştir: `const { PORT = 3000 } = process.env`;
  - Python'da `os.environ.get` ya da `os.getenv` ikinci bir argüman alır;
  - ayar sınıfının alanı bir değer taşır.

  Okumalardan biri varsayılan taşıyorsa değişken varsayılanlıdır. Değerin kendisi alınmaz.

Mercek üç liste verir: kodda okunan ama hiçbir örnek dosyada olmayan (`missingFromExample`); bir örnek dosyada olan ama kodda hiç okunmayan (`unusedInCode`); istemciye açık olup adı sır gibi duran (`exposedSecrets`, G-07). Yalnız `.env` ya da `docker-compose` dosyasında adı geçen ama kodda okunmayan değişken ikinci listeye girmez.

### 8.3 Arayüz (D-16)

Öğeler `page` ve bileşen dosyaları; `facts`: `route`, `framework`. Ayrıca `devCommand` ve `devPort` (betiklerden ve yapılandırmadan: `vite.config`, `next dev -p`, `PORT`); önizleme tezgâhı bunu kullanır (docs/14 §2). Haritada bunlar `dev` ya da `start` türündeki çalıştırma komutudur (`RunCommand.command`) ve onun `port` alanıdır; varsayılan port tahmin edilmez (karar 0024).

### 8.4 Testler (D-17)

Öğe `test-suite`; `facts`: `framework`, `files`, `tests` (sayım). **Son koşu** haritadan değil olaylardan gelir: `cmd.test` sınıfındaki komutun bitiş olayı. Kanca yükünde çıktı metni varsa (`PostToolUse` içinde `tool_response`, `PostToolUseFailure` içinde `error`) eşleyici yalnız özet satırını ayıklar (`N passed`, `N failed`, `Tests: N passed, N total`) ve olaya `testSummary: { passed, failed, total }` olarak ekler; çıktının kendisi saklanmaz. Özet satırı yoksa yalnız "başarılı / başarısız (çıkış kodu)" bilinir. Kapsama dosyası varsa (`coverage.xml`, `coverage-final.json`, `lcov.info`) toplam yüzde okunur. Yalnız dolaşmanın ulaştığı dosyalar okunur: `coverage/` klasörü her zaman atlanır ve `.gitignore` kuralları geçerlidir (§2), bu yüzden bu klasöre yazılan ya da yok sayılan rapor okunmaz (karar 0024).

Kenar `tests`: test dosyası → içe aktardığı kaynak dosyalar. "Bu dosyanın testi var mı" sorusu buradan cevaplanır.

## 9. Artımlı dizin

- İzleyici (`chokidar`) değişen dosyaları 300 ms toplar; her dosya yeniden çözümlenir, `file_index` güncellenir. Toplama penceresi ilk değişiklikle açılır, sonraki değişiklikler onu uzatmaz. Her yol pakete bir kez, son hâliyle girer: eklenip silinen dosya silinmiş, silinip eklenen dosya eklenmiş sayılır (karar 0022).
- Dosyanın çıkarımları dosya başına saklanır; yalnız değişen dosya yeniden okunur. Harita her derlemede bütün dedektörlerin `finalize` adımını saklanan çıkarımlarla yeniden koşar: hangi dedektörün etkilendiğini izlemek, kaçırılırsa eski kalan bir harita demektir (karar 0024).
- Harita sürümlenir (`generatedAt`); arayüze yalnız fark gider (eklenen, değişen, silinen öğe kimlikleri). Fark 2.000 kimliği aşarsa boş listeler ve `truncated: true` gider; arayüz haritayı yeniden ister.
- `package.json`, kilit dosyası, `pyproject.toml`, `tsconfig.json` değişirse tam yeniden tarama yapılır.
- Ajan çalışırken tarama ajanın işini yavaşlatmamalıdır: çözümleme düşük öncelikli iş parçacığında, saniyede en çok 50 dosya.
- Motor bir projeyi, ondan son 10 dakikada canlı bir kanal duyulduysa tarar ve izler; içe aktarılan geçmiş taramayı başlatmaz. Elle tarama `POST …/scan` ile yapılır.
- Yalnız tam tarama ilerleme (`scan.progress`) yayar. Harita depoya en çok 5 saniyede bir yazılır; tam tarama hemen, kapanışta son sürüm yazılır. Tarama düşerse eski harita kalır ve `scan.failed` gider (karar 0021).

## 10. Kapsam beyanı

Harita neyi **bilmediğini** söyler (İ-05). `coverage`:

```ts
interface Coverage {
  languages: Array<{ lang: string; files: number; support: 'full' | 'inventory-only' }>
  unresolvedImports: number
  partiallyParsed: string[]
  detectorsRun: string[]; detectorsSkipped: Array<{ id: string; why: string }>
  truncated?: { reason: 'file-limit' | 'time-limit'; skippedDirs: string[] }
}
```

Arayüzde haritanın altında tek satır: "Python ve TypeScript tam çözümlendi; 14 Go dosyası yalnız sayıldı; 6 içe aktarma çözülemedi." Boş bir mercek "yok" demez; "bu çatı için dedektörüm yok" ya da "aradım, bulamadım" der. Bunun için mimari dışındaki her mercek `notRead` listesini taşır: haritanın bulduğu ama merceğin hiçbir dedektörünün okumadığı yığınlar ve yalnız sayılan diller, dosya sayılarıyla. Liste boşsa mercek aradı ve bulamadı demektir (karar 0024).

## 11. Canlı ısı

- `tool.started` olayının `paths` alanı öğelere eşlenir (dosya öğesi ve o dosyadaki uç nokta, tablo, model çağrısı). Yol kök dışındaysa yok sayılır.
- Isı 0–1 arası bir değerdir; dokunuşta 1 olur, 90 saniyede üstel olarak söner: `t` ms önceki dokunuşun ısısı `0.01 ** (t / 90 000)`, iki ondalığa yuvarlanır (45 saniyede 0.1, 90 saniyede 0.01, sonra yok). Okuma ve yazma ayrı sayılır ve ayrı renkle çizilir; yazma baskındır. Canlı ısı `heat` iletisiyle proje başına saniyede en çok iki kez gider (docs/18 §5).
- Kabuk komutlarında yol yoktur; komut sınıfı katmana eşlenir (`cmd.test` → `test`, `cmd.db-migrate` → `data`, `cmd.serve` → `frontend` ya da `api`) ve katman hafifçe parlar (dokunuşun yarısı, 0.5, aynı hızla söner).
- Harita görünümünde "ajanı izle" açıkken görünüm etkin öğeye kayar; kullanıcı haritayı elle oynatınca izleme kapanır.
- Oturum bitince ısı, o oturumun **iz haritası** olarak saklanır: "bu oturum projenin nerelerine dokundu".

## 12. Harita API'si

`packages/mapper` şunları dışa verir: `scan(root, opts) → ProjectMap`, `rescan(root, changedPaths) → MapDiff`, `impactOf(map, path)`, `find(map, query)` (ad, yol ve türde arama), `lens(map, id)` (merceğe özgü süzülmüş görünüm). HTTP karşılıkları docs/18 §4'te; MCP karşılıkları docs/12 §3'te.

## 13. Testler

| Kimlik | Kapsam |
| --- | --- |
| BRM-TARAYICI | Dolaşma, yok sayma kuralları, hassas dosya, bütçe, özetle atlama |
| BRM-CIZGE | İçe aktarma çıkarımı ve çözme (göreli, paket, yol eşlemesi, çalışma alanı), etki, döngü, yetim |
| BRM-DEDEKTOR | Her dedektör için en az iki olumlu ve bir olumsuz parça; önek birleştirme; göç sırası; SQL yedek ayrıştırıcı |
| ALT-HARITA | Örnek projelerde (docs/19 §5) üretilen harita, elle yazılmış beklenen öğe ve kenar listesiyle karşılaştırılır; eksik ve fazla ayrı sayılır |
| ENT-DIZIN | Dosya ekleme, değiştirme, silme sonrası artımlı harita tam yeniden taramayla aynı |
| PRF-TARAMA | 10.000 dosyalı sentetik depo: ilk tarama 30 sn altı; tek dosya değişikliği 500 ms altı. Değişiklik süresi, toplanan değişikliğin işlenmeye başlamasından yeni haritaya kadardır: dosyanın yeniden çözümlenmesi ve haritanın yeniden kurulması. İzleyicinin bilerek beklediği 300 ms toplama süresi (§9) buna girmez |
