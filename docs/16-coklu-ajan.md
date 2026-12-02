# 16 · Çoklu ajan

Seyir'in çekirdeği ajan bilmez (İ-10). Bir ajanı desteklemek, o ajan için bir bağdaştırıcı yazmaktır. Claude Code bağdaştırıcısı A1–A2'de, Codex CLI ve Gemini CLI bağdaştırıcıları A12'de yazılır. Bu doküman arayüzü ve A12 için bilinenleri verir.

Codex ve Gemini bilgileri 20 Kasım 2026'da kısa bir taramayla toplandı (R-34…R-37). A12.1'de, 22 Kasım 2026'da, üreticilerin kendi belgeleri ve resmî depoları okunarak §1, §3 ve §4 güncellendi. Okunan sürümler: Codex CLI 0.171.0, Gemini CLI v0.70.0. Kaynak listesi `docs/kaynak/kaynaklar.md` içindedir (R-38…R-44). Yalnız depo kodunda görülen bilgi "kodda" diye işaretlidir; belge bunu söylemez ve sürümle değişebilir.

## 1. Yetenek matrisi

| Yetenek | Claude Code | Codex CLI | Gemini CLI | Yalnız MCP konuşan araç (Cursor ve benzeri) |
| --- | --- | --- | --- | --- |
| Canlı olaylar (kanca) | Evet, HTTP | Evet, komut kancası; kişi `/hooks` ile onaylar | Evet, komut kancası | Hayır |
| İstek başına kullanım | Telemetri | Oturum dosyasındaki `token_count` | Telemetri (`gemini_cli.api_response`) | Hayır |
| Sınır yüzdesi | Mod, durum satırı | Oturum dosyasındaki `rate_limits` | Yok | Hayır |
| Geçmiş oturumlar | Kayıt dosyası | Oturum dosyaları (`.jsonl`, `.jsonl.zst`) | Sohbet dosyaları (`.jsonl`, 30 günde silinir) | Hayır |
| MCP araçları | Evet | Evet | Evet | Evet |
| Oturum içi arayüz | Mod (bant, pano) | Hayır | Hayır | Hayır |
| Emniyet kemeri | Evet | Hayır | Hayır | Hayır |
| Talimat dosyası | `CLAUDE.md`, `AGENTS.md` | `AGENTS.md` | `GEMINI.md` | Araca göre |

Arayüz bu matrisi kullanıcıya dürüstçe yansıtır: Codex oturumunda bant yoktur, Cursor oturumunda canlı akış yoktur; eksik olan özellik gizlenmez, "bu ajan bunu vermiyor" denir.

Emniyet kemeri (docs/15) bu sürümde yalnız Claude Code içindir. Codex `PreToolUse` kancasında `deny` destekler ama `ask` desteklemez. Gemini'de ileticinin düşmesi aracı durdurabilir (§4). İkisinde de koruma kurulmaz.

## 2. Bağdaştırıcı arayüzü

```ts
// packages/adapters/src/adapter.ts (A12.2; A12 kapısında privateFiles, ownPaths ve historyDays eklendi)
interface AgentAdapter {
  kind: AdapterKind                 // 'claude-code' | 'codex' | 'gemini-cli'
  displayName: string               // üreticinin yazdığı ad; çekirdekte ajan adı yok (İ-10)
  capabilities: { hooks: boolean; usage: 'per-request' | 'snapshot' | 'none'; limits: boolean;
                  history: boolean; historyDays?: number; mcp: boolean; inSessionUi: boolean; guard: boolean }

  /** Kurulu mu, ayar klasörü nerede. Dosya okumaz, yazmaz. */
  detect(env: AdapterEnv): Detection

  /** Ajanın kendi gizli dosyaları: kod görüntüleyici, önizleme ve MCP bunları hiç vermez. */
  privateFiles: readonly RegExp[]
  /** Ajanın ayar ve oturum klasörleri: proje kökü olarak kabul edilmez. */
  ownPaths(env: AdapterEnv): string[]

  hooks?: HookChannel               // yol, kurulan olaylar, biçim denetimi, gövde → taslak
  otlp?: OtlpChannel                // ajanın kendi OTLP yolu (Gemini)
  history?: HistorySource           // geçmiş dosyaları bulur, satır satır okur
  live?: LiveFile                   // canlı okunan oturum dosyası (Codex), izinli yol denetimiyle
  setup?: SetupSource               // dosyalar, durum, seviye 1–2 planı, geri alma, farkı maskeleme

  pricing: Pricing                  // model → fiyat; bilinmiyorsa yok (İ-05)
  describeTool(tool: string, input: Json): ToolView   // ajana özgü araç → ortak araç sınıfı
}
```

`SetupPlan` bir değişiklik listesidir (dosya, önce, sonra, düz dille özet); yazmayı, yedeği ve geri almayı motorun ortak kurulum kodu yapar (docs/06 §7). Bağdaştırıcı dosya yazmaz.

Motorun alıcı uçları ajana göre adlanır: `/ingest/<ajan>/hooks`, `/ingest/<ajan>/otlp/v1/…`, `/guard/<ajan>/pre-tool-use`. `<ajan>` `AgentKind` değeridir (`claude-code`, `codex`, `gemini-cli`). Claude Code'un telemetrisi bugünkü `/ingest/otlp/v1/…` uçlarından gelmeye devam eder. Gemini'nin `service.name` değeri belgede olmadığı için ajan telemetrinin geldiği yoldan anlaşılır (karar 0032 madde 3). Koruma uçları bu sürümde yalnız Claude Code içindir (§1).

Komut kancası kullanan ajanlar için küçük bir iletici gerekir: `seyir hook <ajan>` standart girdiden JSON'u okur, motora `POST` eder ve 300 ms içinde çıkar; motor yoksa sessizce 0 ile çıkar (İ-06). İletici standart çıktıya ve standart hataya hiçbir şey yazmaz: Codex bazı olaylarda çıktıyı modelin bağlamına ekler, Gemini sıfır olmayan çıkışta aracı durdurabilir (§3, §4). Kanca komutu, iletici bulunamasa ya da düşse bile sessiz kalıp 0 ile biten bir sarmalayıcıyla yazılır; sarmalayıcı ajanın kabuğuna göre kurulur (Codex Windows'ta `cmd.exe`, Gemini Windows'ta PowerShell). İstem metni (`UserPromptSubmit`, `BeforeAgent`) iletilmez; o olaylar kurulmaz.

## 3. Codex CLI

**Kancalar** (belge):

- **Yer:** kullanıcı düzeyi `$CODEX_HOME/hooks.json`; `CODEX_HOME` yoksa `~/.codex/hooks.json` (Windows'ta `%USERPROFILE%\.codex\hooks.json`). Proje düzeyi `.codex/hooks.json` yalnız güvenilen projede yüklenir. Aynı yapı `config.toml` içinde `[hooks]` altında da yazılabilir; iki kaynak birden varsa Codex uyarır. Seyir yalnız kullanıcı düzeyindeki `hooks.json` dosyasına yazar.
- **Güven:** Yönetilmeyen her kanca çalışmadan önce kişinin onayını ister. Onay kancanın özetine bağlıdır: kanca değişirse yeniden onay gerekir. Onay CLI'da `/hooks` ile verilir. Kurulum planı bunu son adım olarak söyler. Onay verilmeden canlı akış gelmez; Bağlantı sayfası bunu "kanca onay bekliyor olabilir" diye gösterir.
- **Açık mı:** Kancalar varsayılan olarak açıktır (`[features] hooks = false` kapatır).
- **Biçim:** `{"hooks": {"<Olay>": [{"matcher": "...", "hooks": [{"type": "command", "command": "...", "timeout": <sn>}]}]}}`. `matcher` düzenli ifadedir; `*` ya da boş her şeyi eşler. Windows'a özel komut için `commandWindows` alanı vardır.
- **Olaylar:** `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PermissionRequest`, `PostToolUse`, `PreCompact`, `PostCompact`, `SubagentStart`, `SubagentStop`, `Stop`, `Interrupt`, `SessionEnd`, `PreModelRequest`, `PostModelRequest`.
- **Araç adları:** kabuk çağrıları `Bash` olarak eşlenir; `apply_patch` eşleştiricide `Edit` ve `Write` ile de yakalanır ama girdide `apply_patch` adıyla gelir; MCP araçları `mcp__<sunucu>__<araç>`; diğer yerel araçlar kendi adıyla (`update_plan`, `spawn_agent`). Barındırılan araçlar (`WebSearch`) kanca tetiklemez.
- **Girdi:** ortak alanlar `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `model`. Araç olaylarında `turn_id`, `tool_name`, `tool_use_id`, `tool_input`, `permission_mode`; `PostToolUse` ayrıca `tool_response`. `UserPromptSubmit` istem metnini taşır; iletici onu motora göndermez. `SessionEnd` için `reason` şimdilik hep `other`.
- **Süre:** `timeout` saniyedir, varsayılanı 600. `SessionEnd` ve `Interrupt` için en çok 3 saniye.
- **Çıktı:** Çıkış 0 ve boş çıktı "devam" demektir. Nötr kalmanın tek kesin yolu budur. `SessionStart`, `UserPromptSubmit` ve `SubagentStart` olaylarında düz metin çıktı modelin bağlamına eklenir. Bu yüzden iletici hiçbir koşulda bir şey yazmaz. Çıkış 2 ve stderr'de gerekçe aracı durdurur; başka sıfır olmayan kodlar ve bozuk çıktı "başarısız kanca" sayılır, Codex devam eder.
- **Kabuk (kodda):** Windows'ta `%COMSPEC%` (yoksa `cmd.exe`) `/C` ile; diğerlerinde `$SHELL -lc`. Komut oturumun klasöründe koşar. Süre dolunca süreç ağacı öldürülür.

**Oturum dosyaları** (kodda; belge yalnız yerini ve biçimin kararlı olmadığını söyler):

- **Yer:** `$CODEX_HOME/sessions/YYYY/MM/DD/rollout-<YYYY-MM-DDThh-mm-ss>-<kimlik>.jsonl`; arşivlenenler `archived_sessions/`. Yedi günden eski dosyalar `.jsonl.zst` (zstd) olarak sıkıştırılabilir; bu özellik bugün varsayılan olarak kapalıdır ama okuyucu iki biçimi de okur.
- **SQLite:** Oturum üst verisi ayrıca `state_5.sqlite` gibi dosyalarda tutulur. Seyir bunları okumaz.
- **Satır zarfı:** `{"timestamp": "...Z", "ordinal"?: <sayı>, "type": "<tür>", "payload": {...}}`. `ordinal` yeni bir alandır, eski dosyalarda yoktur.
- **Satır türleri:** `session_meta` (`id`, `cwd`, `cli_version`, `source`, `model_provider`, `git`), `turn_context` (`turn_id`, `cwd`, `model`, `effort`, `approval_policy`), `event_msg`, `response_item`, `compacted`, `token_usage_record` ve başkaları. Bilinmeyen tür atlanır.
- **`event_msg` alt türleri:** her kipte `token_count`, `task_started`, `task_complete`, `turn_aborted`; eski (`Legacy`) kipte ayrıca `user_message`, `agent_message`, `patch_apply_end`, `mcp_tool_call_end`. Kabuk çağrılarının sonucu `event_msg` olarak yazılmaz; `response_item` içindeki `function_call` (`name`, `arguments` JSON dizgisi, `call_id`) ve `function_call_output` (`call_id`, `output`) satırlarından okunur. `apply_patch` `custom_tool_call` olarak gelebilir.
- **Kullanım:** `token_count` yükünde `info.total_token_usage` ve `info.last_token_usage`: `input_tokens`, `cached_input_tokens`, `cache_write_input_tokens`, `output_tokens`, `reasoning_output_tokens`, `total_tokens`. Ayrıca `info.model_context_window`. `info` boş olabilir.
- **Sınır:** aynı yükte `rate_limits.primary` ve `rate_limits.secondary`: `used_percent` (100'ü aşabilir), `window_minutes`, `resets_at` (Unix saniyesi). `rate_limits` boş olabilir. Eski taslaklardaki `resets_in_seconds` alanı yoktur.

**Telemetri:** Log dışa aktarımı varsayılan olarak kapalıdır. Ölçümlerin varsayılan hedefi Codex'in kendi analitik hizmetidir. Seyir Codex'in telemetri ayarlarına dokunmaz; kullanım ve sınır oturum dosyasından gelir.

**MCP:** `config.toml` içinde `[mcp_servers.<ad>]` tablosu. Streamable HTTP için `url`, sabit başlıklar için `http_headers`. Ayrıca `startup_timeout_sec`, `tool_timeout_sec`, `enabled`. Proje düzeyi `.codex/config.toml` yalnız güvenilen projede okunur. CLI karşılığı `codex mcp add <ad> --url <adres>`.

**Tasarım:**

- Kancalar canlı araç akışı içindir: `SessionStart`, `PreToolUse`, `PostToolUse`, `SubagentStart`, `SubagentStop`, `Stop`, `SessionEnd`. `UserPromptSubmit` ve model isteği olayları kurulmaz: biri istem metnini taşır, ötekiler her istekte koşar ve canlı akışa bir şey katmaz.
- Kullanım ve sınır, oturum dosyasının kuyruğundan okunur. Claude Code'un tersine burada dosya okuma canlı kanalın parçasıdır, çünkü belgelenmiş başka kaynak yok (İ-04'ün tek istisnası, karar 0032). Biçim bekçisi (docs/06 §8) bu bağdaştırıcıda daha da önemlidir: tanınmayan satır oranı yükselince kullanım "bilinmiyor" olur.
- `total_token_usage` birikimlidir. İstek başına kullanım iki ardışık kaydın farkıdır; ilk kayıtta `last_token_usage` kullanılır.
- Kurulum `hooks.json` dosyasını (JSON) ve `config.toml` içindeki tek `[mcp_servers.seyir]` tablosunu yazar. TOML dosyasının geri kalanına dokunulmaz; tablo zaten varsa ve Seyir'in değilse çakışma gösterilir.

## 4. Gemini CLI

**Kancalar** (belge):

- **Yer ve öncelik:** `settings.json` içindeki `hooks` anahtarı. Öncelik: proje `.gemini/settings.json`, kullanıcı `~/.gemini/settings.json`, sistem, eklentiler. Seyir yalnız kullanıcı dosyasına yazar. Proje kancaları parmak iziyle izlenir; değişen kanca yeniden onay ister.
- **Açık mı:** `hooksConfig.enabled` varsayılan olarak açıktır.
- **Olaylar:** `BeforeTool`, `AfterTool`, `BeforeAgent`, `AfterAgent`, `BeforeModel`, `AfterModel`, `BeforeToolSelection`, `SessionStart`, `SessionEnd`, `Notification`, `PreCompress`. Alt ajan olayı yoktur.
- **Eşleştirici:** araç olaylarında araç adına karşı düzenli ifade, yaşam döngüsü olaylarında tam dizgi. MCP araçları `mcp_<sunucu>_<araç>` adını alır.
- **İşleyici:** `{"type": "command", "command": "...", "name": "...", "timeout": <ms>}`. `timeout` milisaniyedir, varsayılanı 60000.
- **Girdi:** ortak alanlar `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `timestamp`. `BeforeTool`: `tool_name`, `tool_input`. `AfterTool`: ayrıca `tool_response` (`llmContent`, `returnDisplay`, `error`). `SessionStart`: `source` (`startup`, `resume`, `clear`). `SessionEnd`: `reason`. `Notification`: `notification_type` (`ToolPermission`), `message`. Girdide model adı yoktur.
- **Ortam:** Kanca temizlenmiş bir ortamda koşar; `GEMINI_PROJECT_DIR`, `GEMINI_CWD`, `GEMINI_SESSION_ID` eklenir.
- **Kabuk (kodda):** Windows'ta PowerShell (`pwsh.exe` ya da `powershell.exe`, `-NoProfile -NonInteractive -Command`); `cmd.exe` kullanılmaz. Diğerlerinde `bash -c`.
- **Çıktı ve tehlike:** Belgeye göre çıkış 0'da stdout JSON okunur, çıkış 2 aracı durdurur, diğer kodlar uyarıdır. Kodda davranış daha serttir: stdout boşsa stderr okunur; JSON olmayan metin çıkış 0'da kişiye ileti olarak gösterilir, çıkış 1'de uyarı olur, **başka her sıfır olmayan kodda araç durdurulur**. Unix'te iletici bulunamazsa (çıkış 127 ve stderr'de hata) Gemini'nin araçları durabilir. Nötr kalmak için çıkış 0, boş stdout ve boş stderr gerekir.

**Sohbet dosyaları** (kodda; belge yalnız yeri ve kullanımın kaydedildiğini söyler; yalnız geçmiş içindir):

- **Yer:** `~/.gemini/tmp/<kısa ad>/chats/session-<zaman>-<kimliğin ilk 8 karakteri>.jsonl`. Kısa ad `~/.gemini/projects.json` kayıt defterinden gelir (`{"projects": {"<yol>": "<kısa ad>"}}`); belge hâlâ `<project_hash>` der. `GEMINI_CLI_HOME` kökü değiştirir.
- **Biçim:** yalnız eklenen JSON Lines. İlk satır üst veri (`sessionId`, `projectHash`, `startTime`, `kind`). Mesaj satırları `id`, `timestamp`, `type` (`user`, `gemini`, `info`, `error`, `warning`) ve `content` taşır. `gemini` mesajında ayrıca `model`, `toolCalls` (`name`, `args`, `status`, `timestamp`) ve `tokens` (`input`, `output`, `cached`, `thoughts`, `tool`, `total`) vardır. `{"$set": …}`, `{"$patch": …}` ve `{"$rewindTo": "<id>"}` satırları önceki kayıtları değiştirir; okuyucu bunları uygular. Eski `.json` (tek belge) dosyaları da okunur.
- **Saklama:** Gemini 30 günden eski oturumları kendiliğinden siler (`general.sessionRetention`).

**Telemetri** (belge):

- `telemetry` ayarı: `enabled` (varsayılan kapalı), `target` (`local`), `otlpEndpoint`, `otlpProtocol` (`grpc` ya da `http`; varsayılan `grpc`), `otlpHeaders`, `logPrompts` (**varsayılan açık**), `outfile`. Ortam değişkeni karşılıkları `GEMINI_TELEMETRY_*`.
- `http` seçilince OTLP JSON gönderilir ve uç adresinin sonuna `v1/logs`, `v1/metrics` eklenir (kodda).
- Kullanım için log olayı `gemini_cli.api_response`: `model`, `input_token_count`, `output_token_count`, `cached_content_token_count`, `thoughts_token_count`, `tool_token_count`, `total_token_count`, `duration_ms`. Ölçüm `gemini_cli.token.usage` (`model`, `type`). Ortak öznitelik `session.id`.

**MCP:** `settings.json` içinde `mcpServers.<ad>`. `httpUrl` Streamable HTTP'dir (`url` SSE'dir, `command` stdio). `headers`, `timeout` (ms), `trust` (varsayılan kapalı; açılırsa araç onayları atlanır, Seyir açmaz). Sunucu adında alt çizgi kullanılmaz.

**Araç adları** (kodda): `run_shell_command`, `write_file`, `replace`, `read_file`, `read_many_files`, `list_directory`, `glob`, `grep_search` (eski adı `search_file_content`), `web_fetch`, `google_web_search`, `write_todos`, `ask_user`, `invoke_agent`, `enter_plan_mode`, `exit_plan_mode`. `toolCategory` bunları ortak sınıflara çevirir.

**Tasarım:**

- Claude Code bağdaştırıcısına en yakın olanı: canlı araç akışı kancadan (`SessionStart`, `BeforeTool`, `AfterTool`, `AfterAgent`, `Notification`, `PreCompress`, `SessionEnd`), istek başına kullanım OTLP alıcısından gelir. `BeforeAgent` istem metnini, model olayları isteğin tamamını taşır; kurulmaz.
- Telemetri ayarı Gemini'nin kendi dosyasına yazılır: `enabled: true`, `target: "local"`, `otlpProtocol: "http"`, `otlpEndpoint` Seyir'in alıcısı, `otlpHeaders` belirteç, `logPrompts: false`. Kişinin kendi telemetri ayarı varsa üzerine yazılmaz; çakışma gösterilir ve kullanım kanalı kurulmaz (docs/06 §7'deki kural).
- Sınır yüzdesi yoktur; arayüz "Gemini bunu vermiyor" der.
- Kanca komutu, iletici bulunamasa bile sessiz kalıp 0 ile biten bir sarmalayıcıyla yazılır (§2).

## 5. Yalnız MCP kipi

Kanca ve telemetri vermeyen ama MCP konuşan araçlar için: kullanıcı Seyir'in MCP sunucusunu araca ekler ve sözleşme bölümünü aracın talimat dosyasına koyar. Bu kipte:

- Çalışır: harita, karne, eksikler, plan ve ilerleme (ajan bildirirse), görev kuyruğu, dosya değişikliklerinden türetilen etkinlik (`fs` kanalı: "3 dosya değişti"), önizleme.
- Çalışmaz: canlı araç akışı, kullanım ve sınır, takılma belirtileri.

Oturum kimliği yoktur; Seyir proje başına bir "bağlı araç oturumu" tutar ve ilk MCP çağrısıyla açar, 30 dakika çağrı gelmeyince kapatır.

## 6. Ortak davranış

- Aynı projede iki ajan aynı anda çalışabilir; Atölye ikisini ayrı oturum olarak gösterir, harita ısısında ajanlar farklı işaretle görünür.
- Kullanım toplamları ajan başına ayrıdır; para birimi ve fiyat tablosu bağdaştırıcıdan gelir. "Toplam maliyet" ajanları toplar ama satırlarını ayrı gösterir.
- Anlatıcı ve tahmin ajan bilmez; yalnız olay şemasını görür. Bir bağdaştırıcı bir olayı üretemiyorsa ilgili kart eksik veriyle ve nedenini söyleyerek çalışır.

## 7. Testler

| Kimlik | Kapsam |
| --- | --- |
| ENT-BAGDASTIRICI | Her bağdaştırıcı için sözleşme testi: aynı test takımı üç bağdaştırıcıda koşar (algılama, eşleme şemaya uygunluk, bilinmeyeni atlama, kurulum planının yinelenebilirliği, geri alma) |
| BRM-KAYIT | Codex ve Gemini oturum dosyası ayrıştırıcıları; elle kurulmuş örnek satırlar; tanınma oranı |
| BRM-MIMARI | `core` içinde ajan adı geçmez |
| CNL-CODEX, CNL-GEMINI | Gerçek oturumda canlı akış ve kullanım görünür (Enes'te bu araçlar kuruluysa; değilse "çalıştırılmadı") |
