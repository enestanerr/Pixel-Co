# 04 · Mimari

## 1. Bir bakışta

Tek bir yerel süreç (motor) her şeyi toplar ve sunar. Ajana özgü kod bağdaştırıcıda kalır; çekirdek yalnız olay şemasını bilir.

```mermaid
flowchart LR
  subgraph Ajan[Kullanıcının ajanı]
    CC[Claude Code<br/>CLI · VS Code · masaüstü]
    OA[Codex CLI · Gemini CLI]
  end
  subgraph Baglanti[Bağdaştırıcılar]
    K1[Kanca alıcısı]
    K2[OTLP alıcısı]
    K3[Durum satırı · mod ölçümü]
    K4[Kayıt dosyası içe aktarımı]
  end
  subgraph Motor[Motor · 127.0.0.1:47318]
    OLAY[Olay hattı<br/>süzgeç · tekilleştirme]
    DEPO[(SQLite)]
    OTR[Oturum ve kullanım]
    ANL[Anlatıcı]
    THM[Tahmin ve uyarı]
    HRT[Harita · karne]
    MCP[MCP sunucusu]
    API[API · WebSocket]
  end
  PRJ[Proje klasörü<br/>dosyalar · git]
  UI[Atölye<br/>tarayıcı · masaüstü]
  MOD[Bant ve pano<br/>Claude Code içinde]

  CC -- HTTP kanca --> K1
  CC -- telemetri --> K2
  CC -- oturum verisi --> K3
  CC -. kayıt dosyaları .-> K4
  OA -.-> K1
  K1 & K2 & K3 & K4 --> OLAY --> DEPO
  PRJ -- izleme · tarama --> HRT
  DEPO --> OTR --> ANL --> API
  OTR --> THM --> API
  HRT --> API
  HRT --> MCP
  CC <-- araçlar --> MCP
  API --> UI
  API <--> MOD
  MOD --- CC
```

## 2. Veri kanalları

Aynı gerçek birden çok kanaldan gelebilir. Kanal hem güven sırasını hem tekilleştirmeyi belirler (docs/05 §4).

| Kanal | Kaynak | Ne taşır | Belgelenmiş mi | Seviye |
| --- | --- | --- | --- | --- |
| `hook` | Ajanın yaşam döngüsü kancaları | Oturum, istek, araç başlangıç ve bitişi, izin, bildirim, alt ajan, özetleme, durma | Evet | 1 |
| `otel` | OpenTelemetry günlük kayıtları | İstek başına belirteç, maliyet, süre, hata | Evet | 1 |
| `statusline` | Durum satırı betiğine gelen JSON | Bağlam yüzdesi, maliyet, sınır pencereleri | Evet (terminal) | 1 |
| `mod` | Eklentinin modu | Bağlam ve sınır ölçümü, bant etkileşimleri | Evet | 3 |
| `transcript` | Oturum kayıt dosyaları | Geçmiş oturumlar, mesaj başına kullanım | Hayır; içtir | 0 |
| `mcp` | Ajanın Seyir araçlarını çağırması | Plan, adım durumu, not, soru | Evet | 2 |
| `fs`, `git` | Proje klasörü | Dosya değişiklikleri, commit'ler | — | 0 |
| `engine` | Motorun kendisi | Türetilmiş olaylar: uyarı, kontrol noktası | — | 0 |

## 3. Depo yapısı ve paket sınırları

```text
.
├── CLAUDE.md  PLAN.md  BASLANGIC.md  ILERLEME.md
├── docs/                      # bu paket; docs/kararlar/ karar kayıtları
├── .claude/                   # ajan kuralları, denetçiler, /asama ve /kapi komutları
├── package.json  pnpm-workspace.yaml  biome.json  tsconfig.base.json
├── packages/
│   ├── core/                  # saf: G/Ç yok, saat yok, ajan bilgisi yok
│   │   └── src/{events,redact,classify,session,usage,narrator,i18n,plan,forecast,alerts,map-model,health}/
│   ├── adapters/              # ajana özgü çeviri
│   │   └── src/{claude-code,codex,gemini-cli}/   # hook-map, otlp, statusline, transcript, setup
│   ├── mapper/                # proje tarama ve dedektörler
│   │   └── src/{scan,grammar,graph,detectors,security,index}/
│   └── engine/                # süreç: depo, olay hattı, sunucu, MCP, kurulum, izleme
│       └── src/{store,pipeline,server,mcp,setup,watch,preview,guard,report}/
├── apps/
│   ├── cli/                   # `seyir` komutu
│   ├── web/                   # Atölye (React)
│   └── desktop/               # Electron kabuğu (A13)
├── plugin/                    # Claude Code eklentisi: kancalar, MCP kaydı, beceriler, mod (A9)
├── samples/                   # örnek projeler ve beklenen sonuçları (docs/19 §5)
├── fixtures/                  # kanca yükleri, OTLP gövdeleri, kayıtlı olay akışları; private/ depoya girmez
├── tools/                     # geliştirme betikleri: gate.ts, check.ts, record.ts
├── raporlar/                  # kapı ve kabul raporları (üretilir, depoya girer)
└── kabul/                     # Enes'in kullanıcı testi notları ve şablonlar
```

Bağımlılık yönü tektir. Kurallar `dependency-cruiser` ile yazılır ve `pnpm check` içinde koşar (BRM-MIMARI).

| Kural | Neden |
| --- | --- |
| `core` hiçbir çalışma alanı paketini almaz; `node:fs`, `node:net`, `node:child_process`, `node:http` almaz; `Date.now()` ve `Math.random()` çağırmaz | İ-11: belirlenimci ve her yerde koşar (motor, mod, test) |
| `adapters` yalnız `core` alır | İ-10 |
| `mapper` yalnız `core` alır | Harita motordan bağımsız sınanır |
| `engine` üçünü de alır; `apps/*` yalnız `engine` ve `core` alır | Tek bileşim noktası |
| `apps/web` motoru almaz; yalnız `core` tiplerini ve API'yi kullanır | Arayüz her kabukta aynı |
| `plugin` modu yalnız `core` alır ve paketlenirken tek dosyaya derlenir | Mod içinde Node arayüzü yoktur (docs/13 §2) |
| Ajan adı (`claude`, `codex`, `gemini`) geçen dizgi `core` içinde bulunmaz; `AgentKind` kümesi hariç | İ-10 |

## 4. Portlar

Her port bir TypeScript arayüzüdür; uygulaması `engine` içindeki tek bileşim işlevinde (`createEngine`) seçilir.

| Port | Görevi | Uygulamalar |
| --- | --- | --- |
| `Clock` | Şimdiki zaman | `SystemClock`, `FixedClock` |
| `IdSource` | ULID üretir | `UlidSource`, `SeqSource` (test) |
| `Store` | Olay, oturum, harita ve ayar saklar | `SqliteStore` (`node:sqlite`), `MemoryStore` |
| `AgentAdapter` | Bir ajanın kanallarını olay taslağına çevirir; kurulumunu yapar (docs/16 §2) | `ClaudeCodeAdapter`, `CodexAdapter`, `GeminiCliAdapter` |
| `FileSystem` | Proje dosyalarını okur, izler | `NodeFileSystem`, `MemoryFileSystem` |
| `Git` | Durum, günlük, fark, başvuru | `GitCli`, `NoGit` |
| `Notifier` | Kullanıcıya bildirim | Ayrı bir port olarak yazılmadı. Uyarılar WebSocket ile Atölye'ye gelir, Atölye onları tarayıcının bildirimiyle gösterir. Masaüstünde Electron bu bildirimi Windows bildirimine çevirir; pencere tepsideyken gizlenir ama sayfa çalışmayı sürdürür (karar 0033 madde 21). |
| `Registry` | Kütüphane açıklaması ve açık bilgisi (dış istek; kapalı başlar) | `NpmPypiOsvRegistry`, `OfflineRegistry` |
| `Browser` | Ekran görüntüsü | `SystemBrowser` (`playwright-core` 1.65.1, sistem tarayıcısı, dışarıya giden istekler kesilir), `NoBrowser` (karar 0030), masaüstünde `ElectronBrowser` (uygulamanın gizli penceresi; karar 0033 madde 14) |
| `ProcessRunner` | Geliştirme sunucusu gibi süreçleri başlatır | `NodeRunner` (`node:child_process`, kabuksuz; `execa` eklenmedi), `FakeRunner` (karar 0030) |

## 5. Süreçler ve komutlar

| Komut | Görevi |
| --- | --- |
| `seyir` / `seyir start [--foreground] [--no-open]` | Motoru arka planda başlatır, tarayıcıda Atölye'yi açar. Zaten çalışıyorsa yalnız açar. `--foreground` motoru bu süreçte çalıştırır |
| `seyir stop`, `seyir status` | Durdurur (yalnız motorun durdurma ucuyla, pid'e sinyal göndermez); durum, port, açık oturumlar, bağlantı seviyeleri |
| `seyir setup [--agent <ajan>] [--level N] [--undo] [--status-line] [--contract <klasör>] [--yes]` | Kurulum sihirbazının komut satırı yüzü (docs/06 §7). Motor kapalıyken de çalışır; terminal yoksa `--yes` ister (karar 0009). `--agent codex` ya da `gemini-cli` o ajanın seviye 1–2'sini kurar; yoksa Claude Code (karar 0032 ek 11). `--contract` izlenebilirlik sözleşmesini o klasörün talimat dosyasına ekler, `--undo` ile kaldırır (karar 0028 madde 26) |
| `seyir import [--dir <klasör>]` | Kayıt dosyalarını yeniden içe aktarır; motor açıksa motorun içinde |
| `seyir scan <dir> [--json]` | Bir projeyi bu süreçte, motor olmadan tarar ve harita özetini yazdırır; `--json` haritanın kendisini yazdırır. Hiçbir şey saklanmaz. Karne özeti karneyle A7'de eklenir (karar 0021) |
| `seyir mcp` | stdio MCP köprüsü: çalışan motorun `/mcp` ucuna aktarır |
| `seyir statusline [--wrap '<komut>']` | Durum satırı sarmalayıcısı: girdiyi motora iletir (150 ms sınır), varsa kullanıcının asıl betiğini çalıştırır; her durumda `0` ile çıkar |
| `seyir hook <ajan>` | Komut kancası ileticisi (Codex, Gemini): standart girdideki kanca gövdesini `/ingest/<ajan>/hooks` ucuna akıtır (300 ms sınır); hiçbir şey yazmaz, her durumda `0` ile çıkar (karar 0032) |
| `seyir init [klasör] [--lang tr\|en] [--yes]` | Boş bir klasöre izlenebilir proje iskeleti kurar: plan, ilerleme, sözleşme bölümlü talimat dosyası (docs/12 §6) |
| `seyir hook <ajan>` | Komut kancası kullanan ajanlar için iletici: standart girdiden okur, motora iletir, hemen çıkar (docs/16 §2) |
| `seyir doctor [--rebuild]` | Sürümler, portlar, belirteç, kanca kaydı, kanal başına son olay zamanı; sorun bildirirken yapıştırılacak çıktı. `--rebuild` motor dururken oturum özetlerini ve kullanım toplamlarını olaylardan yeniden yazar (docs/05 §5) |
| `seyir data export [--project <klasör\|kimlik>] --out <dosya>` · `seyir data delete [--project <klasör\|kimlik>] [--yes]` | Kaydedilen veriyi JSON dosyasına aktarır (var olan dosyanın üzerine yazmaz) ya da siler. Silme motor dururken, motorun kilidiyle ve onayla çalışır; tümü silinince ayarlar ve kurulum kayıtları kalır (docs/20 §5, karar 0034) |
| `seyir report session <id> \| day <YYYY-AA-GG> \| project [--dir <klasör>] [--format md\|html] [--expert] --out <dosya>` | Çalışan motordan oturum, gün ya da proje raporu ister ve yalnız adı verilen dosyaya yazar; var olan dosyanın üzerine yazmaz. Uzman ayrıntısı (komut, yol) `--expert` olmadan girmez (docs/15 §5, karar 0031) |
| `seyir replay <file> [--speed N]` | Kayıtlı olay akışını çalışan motora oynatır; yalnız alım uçlarına gönderir (geliştirme ve gösteri, karar 0010) |

Motor tek süreçtir. İkinci bir `seyir start` kilit dosyasını (`~/.seyir/engine.lock`: pid, port) görür ve var olan sürece bağlanır.

## 6. Ana akışlar

### 6.1 Bir araç çağrısı

1. Claude Code `PreToolUse` kancasını `POST /ingest/claude-code/hooks` adresine gönderir.
2. Alıcı belirteci ve gövde boyutunu denetler, hemen `204` döner (İ-06) ve gövdeyi olay hattına bırakır.
3. Bağdaştırıcı gövdeyi olay taslağına çevirir; sır süzgeci uygulanır (`packages/adapters/src/claude-code/hook-map.ts`).
4. Hat kimlik ve zaman damgası verir, tekilleştirir, depoya yazar, abonelere yayar.
5. Oturum indirgeyicisi durumu günceller; anlatıcı cümleyi üretir; harita ilgili öğenin ısısını artırır.
6. WebSocket üzerinden Atölye'ye ve moda tek bir `session.updated` iletisi gider.

Hedef: kancanın gelişinden ekrandaki cümleye 200 ms altı (PRF-ALIM).

### 6.2 Proje açılışı

1. Oturumun `cwd` değeri bir proje köküne çözülür (git kökü, yoksa klasörün kendisi).
2. Tarayıcı dosya ağacını `.gitignore` kurallarıyla dolaşır; özetleri değişmemiş dosyaları atlar.
3. Dedektörler öğeleri ve bağları üretir; güvenlik denetimleri bulguları üretir; karne hesaplanır.
4. Sonuç depoya yazılır; izleyici bundan sonra yalnız değişen dosyaları yeniden çözümler (docs/10 §9).

### 6.3 Eksikten göreve

1. Kullanıcı karnede bir eksiği seçer; Seyir kanıtlarıyla bir görev metni üretir (docs/11 §5).
2. Kullanıcı gönderim yolunu seçer: panoya kopyala, VS Code'da istem kutusuna yaz, görev kuyruğuna koy.
3. Kuyruktaki görevi ya ajan `next_task` aracıyla çeker ya da mod, oturum boşaldığında `$.prompt.submit` ile iletir.
4. Ajan işi bitirince `step_update` ile bildirir; tarayıcı yeniden çözümler; eksik kapanmışsa karne güncellenir.

## 7. Ayarlar ve dosyalar

Kullanıcı verisi `~/.seyir/` altındadır (Windows'ta `C:\Users\<ad>\.seyir\`). `SEYIR_HOME` ile değişir.

| Dosya | İçerik |
| --- | --- |
| `config.json` | Port, dil, kip, açılan dış istekler, saklama süresi, uyarı eşikleri, koruma kuralları |
| `token` | Yerel belirteç; yalnız kullanıcı okur |
| `seyir.db` | SQLite: olaylar, oturumlar, projeler, haritalar, bulgular |
| `engine.lock` | Çalışan motorun pid ve portu |
| `backups/` | Değiştirilen her yapılandırma dosyasının zaman damgalı yedeği ve değişiklik kaydı |
| `logs/engine.log` | Motor günlüğü (JSON satırları; sır süzgecinden geçer) |
| `shots/` | Ekran görüntüleri |

Ortam değişkenleri: `SEYIR_HOME`, `SEYIR_PORT` (`0` boş bir port demektir; gerçek port kilit dosyasına yazılır), `SEYIR_LANG`, `SEYIR_LOG_LEVEL` (`debug`, `info`, `warn`, `error`; varsayılan `info`), `SEYIR_NO_OPEN` (tarayıcıyı açma). Port sırası: `SEYIR_PORT` > `config.json` > 47318 (karar 0009).

## 8. Ürün adı

Ad tek yerde durur: `packages/core/src/brand.ts` (`name`, `cli`, `homeDir`, `mcpServerName`, `pluginName`, `defaultPort`). Kod başka yerde "seyir" dizgisini yazmaz; paket adları ve bu sabit dışında geçiyorsa BRM-MIMARI düşer. Ad değişirse bu dosya, paket adları ve `plugin/.claude-plugin/plugin.json` değişir.

## 9. Hata modeli

- Çekirdek işlevleri fırlatmaz; bilinmeyeni ya boş sonuçla ya da `{ ok: false, reason }` ile döndürür (`packages/core/src/forecast/forecast.ts` örneği).
- Motor içi hatalar `SeyirError(code, message, detail)` sınıfındandır. API'de `application/problem+json` döner; `code` sabittir, ileti kullanıcının dilindedir.
- Alıcı uçları (kanca, OTLP) bozuk gövdede bile `204` döner ve hatayı günlüğe yazar; ajan hiçbir zaman Seyir yüzünden hata görmez (İ-06).

| Kod | HTTP | Ne zaman |
| --- | --- | --- |
| `unauthorized` | 401 | Belirteç yok ya da yanlış |
| `forbidden-origin` | 403 | `Host` ya da `Origin` yerel değil |
| `not-found` | 404 | Kayıt yok |
| `invalid-request` | 422 | Şema hatası |
| `conflict` | 409 | İzin verilmeyen durum (ör. geri alınacak yedek yok) |
| `outside-project` | 403 | İstenen yol proje kökünün dışında |
| `file-hidden` | 403 | Dosya hassas, ikili ya da çok büyük; `detail` nedenini söyler (`sensitive`, `binary`, `large`) |
| `too-large` | 413 | Gövde sınırı aşıldı |
| `unavailable` | 503 | Gereken bileşen yok (git yok, tarayıcı yok) |

## 10. Sınırlar

Varsayılanlar `config.json` ile değişir. Her birinin testi vardır.

| Sınır | Varsayılan |
| --- | --- |
| Kanca gövdesi | 2 MiB; aşan gövde kırpılıp özet olarak işlenir |
| Olay başına saklanan metin | Hedef 300, hata önizlemesi 400, not 2.000 karakter |
| Olay saklama | 90 gün; oturum özetleri süresiz |
| Taranan dosya boyutu | 1 MiB; büyük dosya yalnız envantere girer |
| Taranan dosya sayısı | 50.000; aşılırsa kullanıcıya söylenir ve en derin klasörler atlanır |
| WebSocket iletisi | Oturum başına saniyede en çok 10; fazlası birleştirilir |
| MCP cevabı | 8.000 belirteç hedefi; aşarsa özet ve "daralt" önerisi |
| Geliştirme sunucusu | Proje başına 1; Seyir kapanınca durdurulur |
| Ekran görüntüsü | Kontrol noktası başına 3 genişlik; 500 MB toplam, eskiler silinir |

## 11. Motorun kendi izlenebilirliği

- **Günlük:** JSON satırları; sabit ileti adları ve hata kodları (iletinin kendisi değil). Olay başına satır yalnız `SEYIR_LOG_LEVEL=debug` iken yazılır ve olay türü, kanal ve oturum kimliğini taşır (karar 0009). Komut metni, dosya içeriği ve belirteç günlüğe girmez.
- **`/api/v1/health`:** sürüm, çalışma süresi, kanal başına son olay zamanı, kuyruk uzunluğu, depo boyutu.
- **Biçim bekçisi:** her kanal için "tanınan olay oranı". Oran düşerse (ajan güncellenmiş ve yük değişmiş olabilir) Atölye'de uyarı çıkar ve `seyir doctor` bunu yazar (docs/06 §8).
