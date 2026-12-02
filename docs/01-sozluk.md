# 01 · Sözlük ve adlandırma

Belgeler Türkçe, kod İngilizcedir. Bu tablo ikisini birbirine bağlar: belgede geçen bir terimin koddaki adı burada yazandır. Burada olmayan bir alan terimi gerekiyorsa önce bu tabloya ekle, sonra kullan.

## 1. Adlandırma kuralları

- **Kod**: tanımlayıcılar, dosya ve klasör adları, API yolları, olay adları, MCP araç adları, commit iletileri ve kod içi yorumlar İngilizce. Commit iletisi emir kipinde ve iş numarasıyla: `A3.4: add narrated feed`.
- **Arayüz metni**: koda gömülmez; `packages/core/src/i18n/` altındaki `tr` ve `en` ileti kataloglarından gelir. Bir anahtar iki dilde de yoksa derleme düşer (BRM-DIL).
- **Bu paketteki çalışma dosyaları** Türkçe kalır: `PLAN.md`, `ILERLEME.md`, `BASLANGIC.md`, `docs/`, `raporlar/`, `kabul/`, `docs/kararlar/`.
- TypeScript: değişken ve işlev `camelCase`, tip ve bileşen `PascalCase`, dosya `kebab-case.ts`, sabit küme değerleri `kebab-case` ya da `dot.case` dizgi.
- Olay türleri `nesne.eylem` biçimindedir: `tool.started`, `usage.snapshot`.
- Test adı davranışı söyler: `it('a rate-limit stop is a failed turn with its error type')`.
- Kimlik numaraları belgede ve kodda aynıdır. Önekler: İ- ilke, K- teknik karar, Ö- özellik, D- dedektör, G- güvenlik denetimi, KR- karne ölçütü, U- uyarı, E- emniyet kemeri kuralı, TH- tehdit, R- kaynak, B aşamaları (B1…) sonraki işler; A0…A13 aşama, A3.2 iş, T1…T4 teslim düzeyi, DK1…DK3 doğrulama kapısı, S1…S5 beş soru; test grupları `BRM-`, `ENT-`, `GUV-`, `ALT-`, `U2U-`, `TKR-`, `PRF-`, `ERS-`, `CNL-` ile başlar.

## 2. Terimler

| Terim (belge) | Kod adı | Anlamı |
| --- | --- | --- |
| Motor | `engine` | Olayları toplayan, depolayan, haritayı kuran ve arayüzü, API'yi, MCP'yi sunan yerel süreç |
| Atölye | `workshop` | Bir projenin canlı izlendiği ana ekran |
| Proje | `project` | Bir kök klasör (git deposunun kökü, yoksa çalışma klasörü) |
| Oturum | `session` | Bir ajanla yapılan tek konuşma; Claude Code'da `session_id` |
| Tur | `turn` | Kullanıcının bir isteğinden ajanın durmasına kadar geçen bölüm |
| Ajan | `agent` | Kod yazan yapay zekâ aracı: Claude Code, Codex CLI, Gemini CLI |
| Alt ajan | `subagent` | Ana ajanın başlattığı yardımcı ajan |
| Bağdaştırıcı | `adapter` | Bir ajana özgü veriyi olay şemasına çeviren kod |
| Kanal | `channel` | Olayın geldiği yol: `hook`, `otel`, `statusline`, `mod`, `transcript`, `mcp`, `fs`, `git`, `engine` |
| Olay | `event` (`SeyirEvent`) | Normalleştirilmiş tek gözlem (docs/05) |
| Kanca | `hook` | Ajanın yaşam döngüsü olayında çağırdığı komut ya da HTTP isteği |
| Kayıt dosyası | `transcript` | Ajanın oturumu diske yazdığı JSONL dosyası |
| Durum satırı | `statusline` | Claude Code'un terminalde alt satırı; betiğine oturum verisi JSON olarak gelir |
| Mod | `mod` | Claude Code eklentisinin, Claude Code'un içinde çalışan ve arayüze çizebilen kodu |
| Bant | `band` | Modun istem kutusunun üstüne çizdiği şerit |
| Pano | `pane` | Modun konuşmanın yanına açtığı bölme |
| Eklenti | `plugin` | Claude Code eklentisi: kancalar, MCP kaydı, beceriler ve mod bir arada |
| Bağlantı seviyesi | `connectionLevel` | 0 yalnız oku, 1 kancalar ve telemetri, 2 MCP, 3 eklenti ve mod (docs/03 §6) |
| Anlatıcı | `narrator` | Olayı düz cümleye çeviren kural kümesi |
| Sade kip, Uzman kip | `voice`: `simple`, `expert` | Aynı verinin iki yoğunluğu |
| Etkinlik evresi | `phase` | Son araç çağrılarından çıkarılan iş türü: `exploring`, `building`, `testing`, `fixing`, `shipping`, `idle` |
| Araç sınıfı | `ToolCategory` | Bir araç çağrısının yaptığı iş (§3) |
| Komut sınıfı | `CommandClass` | Bir kabuk komutunun türü ve anlatıcı anahtarı |
| Dosya rolü | `FileRole` | Bir dosyanın projedeki işi: test, göç, şema, ayar… (§3) |
| Sır süzgeci | `redact` | Metindeki anahtar, parola ve belirteçleri gizleyen işlev |
| Kullanım | `usage` | Belirteç ve maliyet ölçümü |
| Bağlam penceresi | `contextWindow` | Modelin bir istekte görebildiği belirteç sınırı |
| Sınır penceresi | `rateLimit` | Abonelik kullanım sınırı: 5 saatlik ve haftalık |
| Yakıt | `fuel` | Arayüzde belirteç, maliyet, bağlam ve sınırın birlikte gösterildiği kart |
| Plan | `plan` | Adım listesi; kaynağı MCP bildirimi, plan dosyası, plan kipi ya da görev araçları |
| Adım | `step` (`PlanStep`) | Planın bir satırı: kimlik, başlık, durum, ağırlık |
| Etkin süre | `activeMs` | Boşta bekleme çıkarılmış çalışma süresi |
| Tahmin | `forecast` | Süre, belirteç, sınır ve bağlam için ileriye dönük hesap |
| Uyarı | `alert` | Kullanıcının bakması gereken durum (U-01…) |
| Takılma belirtisi | `StuckSignal` | Döngü ya da sessizlik işareti |
| Harita | `map` (`ProjectMap`) | Projenin katmanları, öğeleri ve aralarındaki bağlar |
| Katman | `layer` | Haritanın bölümü (§3) |
| Öğe | `node` | Haritadaki tek şey: dosya, uç nokta, tablo, kütüphane… |
| Bağ | `edge` | İki öğe arasındaki ilişki: içe aktarır, çağırır, okur, yazar |
| Dedektör | `detector` | Bir çatıyı ya da kalıbı tanıyıp haritaya öğe ekleyen eklenti (D-01…) |
| Mercek | `lens` | Haritanın bir konuya süzülmüş görünümü: API, veritabanı, model… |
| Canlı ısı | `heat` | Ajanın o an dokunduğu öğelerin haritada parlaması |
| Uç nokta | `endpoint` | Bir HTTP yolu ve yöntemi |
| Model katmanı | `ai` katmanı | Projede yapay zekâ modellerinin çağrıldığı yerler |
| Ortam değişkeni | `envVar` | Koddan okunan ayar adı |
| Bulgu | `finding` | Güvenlik görünümünde ya da karnede kanıtıyla duran tek tespit |
| Kanıt | `evidence` | Dosya yolu, satır ve kısa alıntı |
| Karne | `scorecard` | Sağlık ölçütlerinin kategori puanları |
| Eksik | `gap` | Karnedeki karşılanmamış ölçüt; ajana görev olarak verilebilir |
| Görev kuyruğu | `taskQueue` | Kullanıcının ajana iletilmek üzere sıraya koyduğu işler |
| İzlenebilirlik sözleşmesi | `tracking contract` | Ajanın plan ve ilerleme bildirmesini isteyen kısa talimat metni (docs/12 §6) |
| Emniyet kemeri | `guard` | Riskli komutu açıklayan ya da durduran kural kümesi (E-01…); kodda `guard` (karar 0031) |
| Bu oturumda izin | `allowance` | Kullanıcının bir kemer kuralını bir oturum için susturması; oturum bitince düşer |
| Bütçe freni | `budget brake` | Belirteç ya da sınır eşiği aşılınca uyaran ya da durduran kural |
| Kontrol noktası | `checkpoint` | Projenin bir andaki hali: git başvurusu, ekran görüntüsü, karne |
| Rapor | `report` | Bir oturumun, günün ya da projenin tek dosyalık özeti (HTML ya da Markdown, docs/15 §5) |
| Önizleme tezgâhı | `preview` | Çalışan uygulamanın Seyir içinde görüntülendiği ekran |
| Kurulum sihirbazı | `setup` | Bağlantı seviyesini yükselten, farkı gösteren ve geri alan akış |
| Tekrar oynatma | `replay` | Kayıtlı bir olay akışını motora yeniden verme |
| Örnek proje | `sample project` | Testlerde taranan küçük depo (`samples/`) |
| Kapı | `gate` | Bir aşamanın bitiş denetimi |

## 3. Sabit değer kümeleri

Değerler kodda aynen bu dizgilerdir.

| Küme | Değerler |
| --- | --- |
| Ajan türü (`AgentKind`) | `claude-code`, `codex`, `gemini-cli`, `unknown` |
| Araç sınıfı (`ToolCategory`) | `read`, `search`, `edit`, `create`, `run`, `test`, `install`, `build`, `serve`, `vcs`, `database`, `web`, `delegate`, `plan`, `ask`, `mcp`, `other` |
| Dosya rolü (`FileRole`) | `test`, `migration`, `schema`, `deps`, `env`, `config`, `doc`, `style`, `page`, `component`, `api`, `prompt`, `plan`, `code` |
| Oturum durumu (`SessionState`) | `working`, `waiting-permission`, `waiting-user`, `background`, `compacting`, `failed`, `silent`, `ended` |
| Adım durumu | `pending`, `active`, `done`, `skipped`, `blocked` |
| Plan kaynağı | `mcp`, `plan-file`, `plan-mode`, `tasks` |
| Katman (`LayerId`) | `frontend`, `api`, `service`, `data`, `ai`, `external`, `test`, `config`, `docs`, `tooling` |
| Öğe türü (`NodeKind`) | `file`, `endpoint`, `table`, `model-call`, `library`, `env-var`, `page`, `test-suite`, `external-service`, `prompt-file` |
| Bağ türü (`EdgeKind`) | `imports`, `handles`, `reads`, `writes`, `calls`, `renders`, `tests`, `uses-env`, `references` |
| Bulgu güveni (`Confidence`) | `certain`, `likely`, `unsure` |
| Bulgu önemi (`Severity`) | `critical`, `high`, `medium`, `low`, `info` |
| Sayı etiketi (`Provenance`) | `measured`, `estimated`, `unknown` |
| Uyarı düzeyi | `info`, `attention`, `urgent` |
| Ton (`Line.tone`) | `info`, `work`, `wait`, `good`, `bad`, `risk` |
| Kip | `simple`, `expert` |
| Dil | `tr`, `en` |

Arayüzdeki karşılıkları ileti kataloglarındadır; örnek: `waiting-permission` → "İznini bekliyor" / "Waiting for your permission".
