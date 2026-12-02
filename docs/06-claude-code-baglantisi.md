# 06 · Claude Code bağlantısı

Claude Code'dan veri almanın ve ona veri vermenin her yolu. Buradaki alan adları ve davranışlar 20 Kasım 2026'da resmî belgelerden okundu; her bölüm kaynağını söyler (R- numaraları docs/kaynak/kaynaklar.md içinde). Bu paket yazılırken Claude Code çalıştırılamadı: **her bölümdeki "Doğrula" maddesi, o işe başlamadan önce yapılır** ve fark varsa `docs/kararlar/` altına yazılır.

Doğrulanan sürüm: Claude Code 2.1.329 (npm), Agent SDK 0.3.329.

## 1. Kanallar ve yedeklilik

| İhtiyaç | Birincil | Yedek | Hiçbiri yoksa |
| --- | --- | --- | --- |
| Canlı araç akışı, oturum durumu | HTTP kanca (§2) | Mod içinden `classic.*` olayları (docs/13 §4) | Kayıt dosyası gecikmeli okunur; "canlı değil" etiketi |
| İstek başına belirteç ve maliyet | Telemetri `api_request` (§3) | Kayıt dosyasındaki `usage` alanları (§5) | Yalnız anlık değer (durum satırı ya da mod) |
| Bağlam doluluğu | Mod `$.session.usage()` | Durum satırı `context_window` (§4) | Son isteğin girdi belirteçlerinden hesap; "tahmin" etiketi |
| Sınır pencereleri (5 saat, hafta) | Mod `session.measure` | Durum satırı `rate_limits` (§4) | "Bilinmiyor"; nasıl açılacağı gösterilir |
| Geçmiş oturumlar | Kayıt dosyası (§5) | — | Geçmiş boş başlar |
| Ajana araç sunma | MCP (§6) | — | Yönlendirme özellikleri kapalı |
| Oturuma mesaj | Mod `$.prompt.submit` | VS Code bağlantısı ile istem kutusunu doldurma; pano | Kullanıcı elle yapıştırır |

## 2. Kancalar

Kaynak: R-01.

### 2.1 Yapılandırma

Kancalar ayar dosyalarında üç düzeyde tanımlanır: olay → eşleştirici grubu → işleyiciler. Seyir kullanıcı düzeyindeki dosyaya yazar: `~/.claude/settings.json`. Bu dosya CLI ile VS Code uzantısı arasında ortaktır (R-08), yani tek kayıt ikisinde de çalışır.

İşleyici türleri: `command`, `http`, `mcp_tool`, `prompt`, `agent`. Seyir `http` kullanır:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "*",
        "hooks": [
          {
            "type": "http",
            "url": "http://127.0.0.1:47318/ingest/claude-code/hooks",
            "timeout": 2,
            "headers": { "Authorization": "Bearer $SEYIR_TOKEN" },
            "allowedEnvVars": ["SEYIR_TOKEN"]
          }
        ]
      }
    ]
  }
}
```

HTTP kancanın belgelenmiş davranışı:

- Gövde, kancanın JSON girdisidir; yöntem `POST`, `Content-Type: application/json`.
- 2xx ve boş gövde: başarı. 2xx ve JSON gövde: komut kancalarıyla aynı çıktı şemasıyla yorumlanır.
- 2xx dışı durum, bağlantı hatası ve düz metin gövde: **engellemeyen hata**; eylem devam eder (`onFailure: "block"` verilmedikçe).
- Zaman aşımında kanca iptal edilir. Varsayılan zaman aşımı 600 sn; Seyir 2 sn yazar.
- Başlık değerlerinde yalnız `allowedEnvVars` içinde sayılan ortam değişkenleri açılır.
- Farklı ayar düzeylerindeki kancalar birleşir; aynı işleyici iki dosyada varsa bir kez çalışır.

Seyir'in kuralı (İ-06): izleme kancaları her zaman `204` ve boş gövde döner; `onFailure` yazılmaz. Karar döndüren tek kanca, kullanıcının açtığı emniyet kemeridir ve ayrı bir adrese gider (docs/15 §2).

`SEYIR_TOKEN` aynı dosyanın `env` bölümüne yazılır. Windows'ta komut kancası kabuk gerektirir (Git Bash ya da PowerShell); HTTP kanca kabuk kullanmadığı için bu sorun yoktur.

**Güven:** etkileşimli oturumda Claude Code, klasör için güven onayı verilene kadar hiçbir ayar dosyasındaki kancayı çalıştırmaz; kullanıcının kendi `~/.claude/settings.json` dosyası dahil. `-p` ve SDK oturumlarında onay sorulmaz.

### 2.2 Ortak girdi alanları

Her kanca şunları alır: `session_id`, `transcript_path`, `cwd`, `hook_event_name`; çoğunda `permission_mode` (`default`, `plan`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`), `prompt_id` (ilk kullanıcı girdisinden sonra), `effort.level`, `scratchpad_dir`. Alt ajan içinde `agent_id` ve `agent_type` eklenir. Dosya araçlarının yolları mutlaktır; Windows'ta ters eğik çizgilidir.

### 2.3 Dinlenen olaylar ve eşleme

Çalışan eşleyici: `packages/adapters/src/claude-code/hook-map.ts`; örnek yükler: `fixtures/claude-code/2.1.329/hooks/`.

| Kanca olayı | Olaya özgü alanlar | Seyir olayı |
| --- | --- | --- |
| `SessionStart` | `source` (`startup`, `resume`, `clear`, `compact`, `fork`), `model?`, `session_title?`, `agent_type?` | `session.started` |
| `SessionEnd` | `reason` (`clear`, `resume`, `logout`, `prompt_input_exit`, `other`) | `session.ended` |
| `UserPromptSubmit` | `prompt` | `prompt.submitted` (yalnız uzunluk ve önizleme) |
| `PreToolUse` | `tool_name`, `tool_input`, `tool_use_id`, MCP araçlarında `mcp_server` | `tool.started` |
| `PostToolUse` | `tool_response`, `duration_ms?` | `tool.finished` (`ok: true`) |
| `PostToolUseFailure` | `error`, `is_interrupt?`, `duration_ms?` | `tool.finished` (`ok: false`; `Exit code N` ilk satırdan) |
| `PermissionRequest` | `tool_name`, `tool_input`, `permission_suggestions?` | `permission.requested` |
| `PermissionDenied` | `reason` (yalnız otomatik kipte) | `permission.denied` |
| `Notification` | `message`, `title?`, `notification_type` | `notification` |
| `SubagentStart` | `agent_id`, `agent_type` | `subagent.started` |
| `SubagentStop` | `agent_id`, `agent_type`, `agent_transcript_path`, `last_assistant_message` | `subagent.stopped` |
| `TaskCreated`, `TaskCompleted` | `task_id`, `task_subject`, `task_description?` | `task.created`, `task.completed` |
| `Stop` | `stop_hook_active`, `last_assistant_message`, `background_tasks[]`, `session_crons[]` | `turn.completed` |
| `StopFailure` | `error` (`rate_limit`, `overloaded`, `authentication_failed`, `billing_error`, `server_error`, `max_output_tokens`, …), `error_details?` | `turn.failed` |
| `PreCompact`, `PostCompact` | `trigger` (`manual`, `auto`); sonrasında `compact_summary` | `compact.started`, `compact.finished` |
| `PostModelSwitch` | `from_model`, `to_model` | `model.switched` |

`tool_input` alanları araca göre: `Bash` ve `PowerShell` (`command`, `description`, `timeout`, `run_in_background`), `Write` (`file_path`, `content`), `Edit` (`file_path`, `old_string`, `new_string`, `replace_all`), `Read` (`file_path`, `offset`, `limit`), `Glob` (`pattern`, `path`), `Grep` (`pattern`, `path`, `glob`, …), `WebFetch` (`url`, `prompt`), `WebSearch` (`query`), `Agent` (`prompt`, `description`, `subagent_type`, `model`), `ExitPlanMode` (`plan`, `planFilePath`). `content`, `old_string` ve `new_string` olaya **alınmaz**.

`notification_type` değerleri: `permission_prompt`, `idle_prompt`, `agent_needs_input`, `agent_completed`, `auth_success`, `elicitation_*`, `quota_auto_resume_*`, `plugin_notification`.

`Stop` üzerine notlar: kullanıcı keserse çalışmaz; API hatasında yerine `StopFailure` gelir. `background_tasks` doluysa oturum bitmemiş, arka plan işini bekliyordur; Seyir bunu `background` durumu yapar (docs/07 §2). Durma kancaları arka arkaya en çok sekiz kez turu sürdürebilir.

Dinlenmeyenler ve nedeni: `MessageDisplay` (çok sık), `PostToolBatch` (araç olaylarıyla aynı bilgi), `InstructionsLoaded`, `ConfigChange`, `CwdChanged`, `FileChanged`, `Worktree*`, `Elicitation*`, `Setup`, `UserPromptExpansion`, `TeammateIdle`, `PreModelSwitch`. Gerekirse sonradan eklenir; eşleyici bilinmeyen olayı sessizce atlar.

**Doğrula (A1):** gerçek bir oturumda her dinlenen olayın yükünü `tools/record.ts` ile kaydet; alan adlarını bu tabloyla ve `fixtures/claude-code/<sürüm>/hooks/` ile karşılaştır; farkları örnek veriye işle.

## 3. Telemetri (OpenTelemetry)

Kaynak: R-02.

### 3.1 Açma

Ortam değişkenleri, kullanıcı ayar dosyasının `env` bölümüne yazılır:

```json
{
  "env": {
    "SEYIR_TOKEN": "<belirteç>",
    "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
    "OTEL_LOGS_EXPORTER": "otlp",
    "OTEL_METRICS_EXPORTER": "none",
    "OTEL_EXPORTER_OTLP_PROTOCOL": "http/json",
    "OTEL_EXPORTER_OTLP_ENDPOINT": "http://127.0.0.1:47318/ingest/otlp",
    "OTEL_EXPORTER_OTLP_HEADERS": "Authorization=Bearer <belirteç>",
    "OTEL_LOGS_EXPORT_INTERVAL": "2000"
  }
}
```

- Claude Code'un varsayılan protokolü yoktur; `http/json` açıkça yazılır. Alıcı `POST /ingest/otlp/v1/logs` yolunu dinler.
- Günlük dışa aktarma aralığı varsayılan 5.000 ms; Seyir 2.000 yazar.
- Ölçümler (`claude_code.token.usage` ve benzeri) kapalı bırakılır: aynı bilgi olaylarda istek başına ve `prompt.id` ile gelir.
- İçerik günlükleri (`OTEL_LOG_USER_PROMPTS`, `OTEL_LOG_TOOL_DETAILS`, `OTEL_LOG_RAW_API_BODIES`) **açılmaz** (İ-07).
- Depo düzeyindeki ayar dosyalarında (`.claude/settings.json`, `.claude/settings.local.json`) dışa aktarıcı değişkenleri yok sayılır; bu yüzden kullanıcı düzeyine yazılır.
- Kullanıcının kendi OTLP hedefi varsa Seyir üzerine yazmaz; durumu gösterir ve yalnız kanca ile kayıt dosyasıyla çalışır (§7.3).

### 3.2 Kullanılan olaylar

Olay adları `claude_code.<ad>` biçimindedir ve günlük kaydı olarak gelir. Her kayıtta `event.name`, `event.timestamp`, `event.sequence`, `session.id`; olaylarda ayrıca `prompt.id`, `agent_id`, `parent_agent_id`.

| Olay | Öznitelikler | Seyir olayı |
| --- | --- | --- |
| `api_request` | `model`, `cost_usd`, `cost_usd_micros`, `duration_ms`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_creation_tokens`, `request_id`, `query_source` (`main`, `subagent`, `auxiliary`), `effort`, `speed` | `usage.request` |
| `api_error` | `model`, `error`, `status_code`, `duration_ms`, `attempt` | `turn.failed` ile birleştirilir; tek başına oturumu hataya düşürmez (yeniden deneme olabilir) |
| `tool_result`, `tool_decision`, `user_prompt` | — | Kanca bağlıyken kullanılmaz; kanca yoksa araç akışının yedeğidir |

`event.sequence` oturuma değil sürece özgüdür; sıralama önce zaman damgasıyla yapılır. `cost_usd` liste fiyatıyla istemci tarafında hesaplanmış **tahmindir**; arayüz bunu "liste fiyatıyla" diye yazar ve abonelikte faturayı göstermediğini söyler.

Çalışan eşleyici: `packages/adapters/src/claude-code/otlp.ts`. Örnek gövde OTLP JSON kuralına göre **elle kuruldu** (`fixtures/claude-code/2.1.329/otlp/logs.json`); sayıların dizgi mi tam sayı mı geldiği belgede yazmadığı için eşleyici ikisini de okur.

**Doğrula (A1):** gerçek bir dışa aktarımı kaydet; öznitelik adlarını ve kodlamasını örnekle karşılaştır. Kullanıcı ayar dosyasının `env` bölümündeki değişkenlerin hem terminalde hem VS Code panelinde etkili olduğunu dene.

## 4. Durum satırı

Kaynak: R-04.

Durum satırı betiği her güncellemede oturum verisini JSON olarak alır. Seyir için değerli alanlar: `context_window.used_percentage`, `context_window.context_window_size`, `context_window.current_usage.*`, `cost.total_cost_usd`, `rate_limits.five_hour` ve `rate_limits.seven_day` (`used_percentage`, `resets_at` epoch saniye), `session_id`, `prompt_id`, `model.id`. Çalışan eşleyici `mapClaudeCodeStatusLine`, örnek `fixtures/claude-code/2.1.329/statusline/statusline.json`.

Bilinmesi gerekenler:

- `rate_limits` yalnız claude.ai Pro ve Max abonelerinde ve oturumun ilk API cevabından sonra vardır; her pencere ayrı ayrı eksik olabilir.
- `used_percentage` yalnız girdi tarafını sayar (girdi + önbellek yazma + önbellek okuma).
- Betik yeni yardımcı mesajda, özetleme bitince, kip değişince ve `refreshInterval` verildiyse zamanlayıcıyla çalışır; güncellemeler 300 ms geciktirilir.
- Tek bir durum satırı vardır. Kullanıcının kendi betiği varsa Seyir onu **sarmalar**: `statusLine.command` → `seyir statusline --wrap '<eski komut>'` (POSIX tek tırnak; içteki `'` → `'\''`, karar 0008). Paket A13'te gelene dek komut, Node ile CLI dosyasının mutlak yoludur (`'<node>' '<…>/apps/cli/src/bin.ts' statusline`; karar 0015). Sarmalayıcı girdiyi motora iletir (en çok 150 ms bekler), sonra eski komutu aynı girdiyle çalıştırıp çıktısını aynen basar. Kullanıcının betiği yoksa kısa bir Seyir satırı basılır.
- Windows'ta komut Git Bash üzerinden çalışır; yol ileri eğik çizgiyle yazılır.
- Durum satırı terminal arayüzüne aittir. VS Code panelinde sınır yüzdesi için mod gerekir (docs/13 §4); panelin kendi `/usage` penceresi bu bilgiyi kullanıcıya gösterir ama dışarı vermez.

Sarmalayıcı sihirbazda ayrı bir onay kutusudur ve varsayılan olarak kapalıdır (kullanıcının görünen arayüzünü değiştirir).

## 5. Kayıt dosyaları

Kaynak: R-03.

- Konum: `~/.claude/projects/<proje>/<oturum-kimliği>.jsonl`. `<proje>`, çalışma klasörü yolunun harf ve rakam dışındaki her karakteri `-` yapılmış halidir; 200 karakteri aşarsa kırpılır ve yolun özeti eklenir. `CLAUDE_CONFIG_DIR` kökü değiştirir.
- Alt ajan kayıtları: `<oturum-kimliği>/subagents/agent-<kimlik>.jsonl` (kanca belgesindeki `agent_transcript_path` örneği).
- Saklama: varsayılan 30 gün (`cleanupPeriodDays`).
- CLI ile VS Code uzantısı aynı geçmişi paylaşır.
- **Biçim içtir ve sürümler arasında değişir.** Belge, bu dosyaları doğrudan ayrıştıran betiklerin her sürümde bozulabileceğini söyler.

Bu yüzden:

1. Kayıt dosyası yalnız **seviye 0** (geçmiş) ve yedek için okunur. Canlı akış kancadan gelir.
2. Ayrıştırıcı satır satır ve hoşgörülüdür: JSON olmayan satırı atlar; tanımadığı `type` değerini atlar; aradığı alan yoksa o satırdan olay üretmez.
3. Aradığı şeyler yalnız şunlardır (alan adları Kasım 2026 sürümlerinde gözlenen biçimdir; garanti değildir): satırın oturum kimliği ve zaman damgası; yardımcı mesajlardaki `message.usage` (`input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`; varsa önbellek yazımının süresi için `cache_creation.ephemeral_1h_input_tokens`) ve `message.model`; içerikteki `tool_use` blokları (`id`, `name`, `input`) ve karşılık gelen `tool_result` blokları (`tool_use_id`, `is_error`); kullanıcı mesajlarının uzunluğu.
4. Aynı API cevabı birden çok satıra bölünebilir; kullanım, ileti kimliği başına **bir kez** sayılır.
5. Her içe aktarımda "tanınan satır oranı" hesaplanır ve gösterilir (biçim bekçisi, §8).
6. İçe aktarılan olayların kanalı `transcript`, oturum başlangıcının `source` değeri `import` olur.

**Doğrula (A1):** Enes'in makinesindeki gerçek dosyalardan üç oturumu içe aktar; toplam belirteci Claude Code'un `/usage` çıktısı ve varsa `ccusage` ile karşılaştır; farkı kapı raporuna yaz. Bu dosyalar depoya **girmez**; örnek veri olarak yalnız elle kurulmuş, kişisel veri içermeyen satırlar kullanılır.

## 6. MCP kaydı

Kaynak: R-15.

```bash
claude mcp add --transport http --scope user seyir http://127.0.0.1:47318/mcp \
  --header "Authorization: Bearer <belirteç>"
```

- Kapsamlar: `local` (varsayılan; `~/.claude.json` içinde proje altında), `project` (`.mcp.json`, depoyla paylaşılır), `user` (`~/.claude.json`, bütün projeler). Seyir `user` yazar; proje dosyasına belirteç yazmaz.
- Seviye 2 komutu çalıştırmaz; `user` kapsamındaki girdiyi (`mcpServers.seyir`) §7.2'nin kurallarıyla, farkı gösterip yedek alarak kendisi yazar. Dosya `CLAUDE_CONFIG_DIR` verilmişse onun içindeki `.claude.json`, değilse `~/.claude.json` olur. Yukarıdaki komut elle ekleme yolu olarak gösterilir. Kaydın durumu `channels.mcp` alanındadır: `on`, `stale`, `off`, `foreign` (karar 0028 madde 18–21). Proje kapsamında (`.mcp.json`) ya da `local` kapsamda aynı adla başka bir sunucu tanımlıysa kullanıcı kapsamının önüne geçer; durum `foreign` olur ve sihirbaz bunu söyler. Bu dosyalar yalnız okunur.
- `.mcp.json` biçimi: `{"mcpServers": {"seyir": {"type": "http", "url": "…", "headers": {"Authorization": "Bearer ${SEYIR_TOKEN}"}}}}`. `type` verilmezse girdi stdio sayılır ve atlanır.
- VS Code uzantısı kendi CLI kopyasını taşır ve `claude` komutunu PATH'e eklemez. Komut yoksa sihirbaz kullanıcıya panelde `/mcp` ile ekleme adımlarını gösterir.
- Araç adları ajan tarafında `mcp__seyir__<araç>` biçimindedir.
- Claude Code MCP araçlarını varsayılan olarak aramayla, gerektiğinde yükler; çok araç bağlamı şişirmez. Araç çıktısı 10.000 belirteci aşınca uyarı verir, varsayılan üst sınır 25.000 belirteçtir.
- İstemcinin v2 çalışma zamanı protokolün 2026-07-28 sürümünü konuşur; SSE taşıması kullanımdan kalkmıştır.
- Proje kapsamındaki sunucular etkileşimli oturumda onay ister.

Sunucunun kendisi docs/12'de.

## 7. Kurulum ve geri alma

Sihirbaz (`seyir setup` ve Atölye'deki karşılığı) İ-03'ü uygular.

### 7.1 Adımlar

1. **Keşif:** Claude Code ayar klasörünü bul (`CLAUDE_CONFIG_DIR` ya da `~/.claude`); `settings.json` var mı, geçerli JSON mı; içinde kanca, `env`, `statusLine` var mı; `claude` komutu PATH'te mi ve sürümü ne.
2. **Plan:** seçilen seviyeye göre yazılacak değişiklikleri hesapla; hiçbir şey yazma.
3. **Göster:** her dosya için birleşik fark ve düz dille özet ("Claude Code her araç kullandığında bu bilgisayardaki Seyir'e haber verecek. İnternete bir şey gitmez.").
4. **Onay:** kullanıcı onaylamadan yazılmaz.
5. **Yaz:** önce yedek (`~/.seyir/backups/<zaman>/settings.json`), sonra geçici dosyaya yazıp yeniden adlandırarak atomik değiştirme; `setup_change` kaydı.
6. **Sına:** kullanıcıdan Claude Code'da bir istek yazmasını iste ya da açık oturumda bir sonraki olayı bekle; ilk olay gelince "bağlandı" de. 60 saniyede gelmezse nedenleri sırala (güven onayı verilmemiş, oturum yeniden başlatılmamış, `disableAllHooks` açık, kurum politikası). Atölye, yazmadan hemen önceki kanca olayı zamanını sağlık ucundan okur ve ondan yeni bir kanca olayı bekler (karar 0017).

### 7.2 Birleştirme kuralları

- JSON ayrıştırılır, değiştirilir, yeniden yazılır; dosyadaki başka anahtarlara dokunulmaz ve anahtar sırası korunur.
- Var olan `hooks` girdileri silinmez; Seyir kendi işleyicisini her olayın listesine **ekler**. Kendi işleyicisini `url` değerinin `/ingest/claude-code/hooks` ile bitmesinden tanır; ikinci kez eklemez (kurulum yinelenebilir).
- `env` içinde aynı adlı değişken farklı değerle varsa üzerine yazılmaz; çakışma kullanıcıya gösterilir ve o kanal kurulmaz. İstisna `SEYIR_TOKEN`: adı ürünündür, farklıysa yenisiyle değiştirilir. Uç adresi `http://127.0.0.1:<port>/ingest/otlp` olan telemetri de Seyir'indir ve güncellenir (karar 0008).
- Dosya geçerli JSON değilse hiçbir şey yazılmaz; sorun gösterilir.
- Kurum yönetimli ayarlar (`allowManagedHooksOnly`, `disableAllHooks`) görülürse kanca kanalının çalışmayacağı söylenir.

### 7.3 Geri alma

`seyir setup --undo` ve arayüzdeki "Bağlantıyı kaldır": Seyir'in eklediği işleyicileri ve `env` girdilerini **adlarıyla** kaldırır (eklenen adlar depoda `setup.claude-code` ayarında tutulur; karar 0008) (yedeği körlemesine geri yüklemez; kullanıcı arada dosyayı değiştirmiş olabilir). Kaldırma da fark olarak gösterilir. MCP kaydını da aynı geri alma, `.claude.json` içindeki `mcpServers.seyir` girdisini adıyla silerek kaldırır; başka bir adresi gösteren aynı adlı girdiye dokunmaz (karar 0028 madde 18–19, 26). `claude mcp remove seyir` elle kaldırma yolu olarak kalır; eklenti Claude Code'un `/plugin` penceresindeki "Installed" sekmesinden ya da `claude plugin uninstall seyir@seyir` komutuyla kaldırılır; seviye 3'ün geri alması bu komutu ve `claude plugin marketplace remove seyir` komutunu kendisi çalıştırır (karar 0029 madde 10, 28).

## 8. Biçim bekçisi

Claude Code sık güncellenir. Her kanal için motor şunu sayar: gelen kayıt sayısı, olaya dönüşen sayı, tanınmayan olay adları ve eksik çıkan zorunlu alanlar.

- Bir kanalda tanınma oranı son 200 kayıtta (en az 20 kayıt varken) %80'in altına düşerse Atölye'de "Claude Code güncellenmiş olabilir; bazı bilgiler eksik gelebilir" uyarısı çıkar ve `seyir doctor` ayrıntıyı yazar. Tanınma: ad biliniyor, zorunlu alanlar var, gövde okunabildi; denetimler bağdaştırıcıda, eşleyiciden ayrıdır (karar 0011).
- Ajanın sürümü kendi verisinden kaydedilir: durum satırında `version`, telemetride kaynağın `service.version` özniteliği (kancalar sürüm taşımaz). Son görülen sürüm depoda saklanır; örnek veri klasörleri sürüm adıyla tutulur (`fixtures/claude-code/2.1.329/`).
- Yeni bir sürümde yük değişirse düzeltme yalnız `packages/adapters/src/claude-code/` altında yapılır (İ-10).

## 9. Yüzey farkları

| Yüzey | Kancalar | Telemetri | Durum satırı | Mod çizimi | MCP |
| --- | --- | --- | --- | --- | --- |
| Terminal (CLI) | Evet | Evet | Evet | Evet (v2.1.287+) | Evet |
| VS Code paneli | Evet (ortak ayar dosyası) | Evet (ortak `env`) | Hayır | Evet (uzantı 2.1.299+) | Evet (`/mcp` penceresi) |
| Masaüstü uygulaması, Code sekmesi | Eklentiyle; ayar dosyası kancaları **doğrulanacak** | **Doğrulanacak** | Hayır | Evet (2.1.286+; WSL oturumunda hayır) | Evet |
| `claude -p`, Agent SDK | Evet (güven sorulmaz) | Evet | Hayır | Kancalar çalışır, çizim yok | Evet |
| Bulut oturumu | Kapsam dışı | — | — | — | — |

**Doğrula (A2 ve A9):** masaüstü uygulamasında kullanıcı düzeyindeki kancaların ve `env` değişkenlerinin çalışıp çalışmadığını dene; sonucu bu tabloya ve `docs/kararlar/` altına yaz.

## 10. Testler

| Kimlik | Kapsam |
| --- | --- |
| BRM-KANCA | Her örnek yük şemaya uygun olaya döner; bilinmeyen olay atlanır; sır olaya girmez |
| BRM-OTEL | OTLP gövdesi; dizgi ve tam sayı kodlaması; bozuk gövde |
| BRM-KAYIT | Kayıt dosyası ayrıştırıcısı: bölünmüş cevap bir kez sayılır; bozuk satır; tanınma oranı |
| ENT-ALICI | Alıcı uçları: belirteç, boyut sınırı, bozuk gövdede `204`, yük altında gecikme |
| ENT-KURULUM | Birleştirme: boş dosya, dolu dosya, çakışan `env`, bozuk JSON; yinelenebilirlik; geri alma; atomik yazma |
| CNL-CC | Gerçek oturumda: kanca, telemetri ve durum satırı verisi gelir; tablo §2.3 ile uyumludur |
