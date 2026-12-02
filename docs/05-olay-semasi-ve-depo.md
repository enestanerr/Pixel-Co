# 05 · Olay şeması ve depo

Her şey olaydır. Bağdaştırıcılar ne görürse olay taslağına çevirir; motorun geri kalanı yalnız olayları okur. Şemanın çalışan hali `packages/core/src/events/` altındadır ve bu dokümanla aynıdır.

## 1. Ortak alanlar

| Alan | Tip | Anlamı |
| --- | --- | --- |
| `id` | ULID | Motorun verdiği sıralanabilir kimlik |
| `ts` | epoch ms | Kaynağın zaman damgası varsa o, yoksa motorun saati |
| `sessionId` | dizgi | Ajanın oturum kimliği |
| `agent` | `AgentKind` | Hangi ajan |
| `channel` | `Channel` | Hangi yoldan geldi |
| `agentId` | dizgi, isteğe bağlı | Alt ajan içinde olduysa onun kimliği |
| `parentAgentId` | dizgi, isteğe bağlı | İç içe alt ajanda `agentId`'yi başlatan alt ajan (telemetride `parent_agent_id`; kancalar vermez, karar 0017) |
| `promptId` | dizgi, isteğe bağlı | Tek bir kullanıcı isteğinden doğan her şeyi bağlar (Claude Code `prompt_id`, telemetride `prompt.id`) |
| `kind` | dizgi | Olay türü |

Depoda ayrıca `projectId` tutulur; oturumun `cwd` değerinden çözülür (docs/04 §6.2) ve olayın parçası değil, oturumun özelliğidir.

## 2. Olay türleri

| Tür | Alanlar | Kaynak |
| --- | --- | --- |
| `session.started` | `source` (`startup`, `resume`, `clear`, `compact`, `fork`, `import`), `cwd`, `model?`, `title?`, `transcriptPath?` | kanca, kayıt |
| `session.ended` | `reason` | kanca |
| `prompt.submitted` | `length`, `preview` (en çok 200) | kanca |
| `turn.completed` | `lastMessagePreview?` (400), `backgroundTasks` | kanca |
| `turn.failed` | `error`, `details?` | kanca, telemetri |
| `tool.started` | `toolUseId`, `tool`, `category`, `target?` (300), `paths[]`, `shell?` (kabuk komutu; karar 0014) | kanca, kayıt |
| `tool.finished` | `toolUseId`, `tool`, `ok`, `durationMs?`, `exitCode?`, `interrupted`, `errorPreview?` (400), `testSummary?` (`passed`, `failed`, `total`; docs/10 §8.4) | kanca, kayıt |
| `permission.requested` | `tool`, `target?` | kanca |
| `permission.denied` | `tool`, `reason?` | kanca |
| `notification` | `type`, `message` (400) | kanca |
| `subagent.started` | `subagentId`, `subagentType?` | kanca |
| `subagent.stopped` | `subagentId`, `subagentType?`, `lastMessagePreview?` | kanca |
| `task.created`, `task.completed` | `taskId`, `subject` | kanca |
| `compact.started`, `compact.finished` | `trigger` (`manual`, `auto`) | kanca |
| `model.switched` | `from?`, `to` | kanca |
| `usage.request` | `requestId?`, `model`, `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `cacheWrite1hTokens?` (önbellek yazımlarından bir saat tutulanlar; kanal söylemezse yok), `costUsd?`, `durationMs?`, `querySource?` | telemetri, kayıt |
| `usage.snapshot` | `contextTokens?`, `contextWindow?`, `contextPct?`, `costUsd?`, `rateLimits[]` (`kind`, `usedPct`, `resetsAt?`) | durum satırı, mod |
| `plan.reported` | `source`, `steps[]` (`id`, `title`, `status`, `weight`, `parentId?`) | mcp, plan dosyası, plan kipi |
| `plan.step` | `stepId`, `status`, `note?` | mcp, plan dosyası |
| `file.changed` | `path`, `change`, `added?`, `removed?` | dosya izleme |
| `git.commit` | `sha`, `subject`, `files` | git |
| `note.logged` | `level` (`note`, `decision`, `risk`), `text` (2.000) | mcp |
| `guard.blocked` | `rule`, `tool`, `target?`, A11'den `decision?` (`ask`, `deny`, bütçe freninde `block`; karar 0031 madde 7) | koruma |

Kurallar:

- **Olay küçük ve güvenlidir.** Dosya içeriği, düzenlemenin eski ve yeni metni, araç çıktısı ve istem metninin tamamı olaya girmez. Girenler: yol, komutun süzülmüş hali, kısa önizleme.
- **Bilinmeyen alan düşmez, bilinmeyen tür atlanır.** Bağdaştırıcı yeni bir kanca olayı görürse olay üretmez; biçim bekçisi sayar (docs/04 §11).
- **Yeni tür eklemek sürüm değişikliğidir.** Şemaya tür eklenince `SCHEMA_VERSION` artar; depodaki eski olaylar dokunulmadan kalır, okurken eksik alanlar varsayılan alır.

## 3. Sır süzgeci

Olay taslağı depoya ve arayüze gitmeden önce `redact` işlevinden geçer (`packages/core/src/redact/`).

| Kural | Örnek girdi | Çıktı |
| --- | --- | --- |
| Bilinen anahtar biçimleri (Anthropic, OpenAI, GitHub, AWS, Google, Slack, Stripe) | `sk-ant-api03-…` | `«gizli»` |
| JWT, özel anahtar bloğu (PEM, PGP), PuTTY anahtar dosyası | `eyJ….eyJ….sig` | `«gizli»` |
| `Bearer` ve `Basic` başlıkları | `Authorization: Bearer abc…` | `Bearer «gizli»` |
| Adres içindeki kimlik | `postgres://u:parola@host/db` | `postgres://u:«gizli»@host/db` |
| Adresin kullanıcı yerindeki belirteç (20 karakter ve üstü; `git@` kalır) | `https://ghp_…@github.com/o/r` | `https://«gizli»@github.com/o/r` |
| Adı sır gibi duran atama | `DB_PASSWORD="…"`, `--api-key=…` | `DB_PASSWORD=«gizli»` |
| Adı sır gibi duran değişkenin koddaki varsayılanı: çağrının ilk argümanından sonra ya da `??`, `\|\|`, `or` ardından | `os.getenv("API_TOKEN", "…")`, `process.env.API_TOKEN ?? "…"` | `os.getenv("API_TOKEN", «gizli»)` |

Ek kurallar:

- `isSensitivePath` doğru dönen dosyalar için yalnız "dokunuldu" bilgisi saklanır. Bu dosyalar taranırken yalnız **değişken adları** okunur. Liste:
  - `.env`, `.env.*` (ama `.env.example` değil), adı `.env` ile biten dosyalar (`prod.env`) ve `.envrc`;
  - `*.pem`, `*.key`, `*.asc`, `*.gpg`, `*.ppk` ve öbür anahtar ve kasa dosyaları;
  - `~/.ssh` ve `~/.aws` altı, `kubeconfig*`, `.pgpass`, `secrets.yaml`, `credentials.json`, `.credentials.json`;
  - motorun klasörü her derinlikte ve GitHub CLI'nin `hosts.yml` dosyası.
- Ajanın kendi dosyalarını (ayar dosyaları, oturum kayıtları) çekirdek bilmez (İ-10). Ajanın bağdaştırıcısı bunları ayrı bir liste olarak verir; motor iki listeyi `sensitivePaths` ile birleştirir (karar 0022).
- Süzgeç her olayda `hits` sayısını döndürür; sayı günlüğe yazılır, gizlenen değer yazılmaz.
- Süzgeç yanlış pozitife razıdır: zararsız bir dizgiyi gizlemek, bir anahtarı saklamaktan iyidir. Yanlış negatif örnekleri GUV-SIR test kümesine eklenir.

## 4. Tekilleştirme ve kanal önceliği

Aynı araç çağrısı hem kancadan hem moddan, aynı istek hem telemetriden hem kayıt dosyasından gelebilir.

- **Anahtar** (`dedupeKey`): araç olaylarında `sessionId|kind|toolUseId`; kullanımda `sessionId|usage|requestId`; alt ajan ve görevde kimlikleri; commit'te `sha`. Anahtarı olmayan olay tekilleştirilmez.
- **Öncelik:** `hook` > `mod` > `otel` > `statusline` > `transcript`. Aynı anahtarla ikinci olay gelirse yüksek öncelikli olan kalır; düşük öncelikli olanın getirdiği **eksik alanlar** (örneğin `durationMs`) var olan olaya eklenir, var olan alan ezilmez.
- **Kullanım için çift sayım yasağı:** bir oturumun kullanım toplamı tek kanaldan hesaplanır. Sıra: telemetri (`usage.request`) varsa o; yoksa kayıt dosyası. `usage.snapshot` toplam üretmez, yalnız anlık değer verir (docs/07 §4).
- **Geç gelen olay:** olaylar `ts` sırasıyla işlenir; 5 saniyeden eski bir olay geç gelirse oturum durumu yeniden hesaplanır (indirgeyici saf olduğu için bu ucuzdur).

## 5. Depo

`node:sqlite`, WAL kipi, tek yazar (motor). Göçler numaralı SQL dosyalarıdır (`packages/engine/src/store/migrations/NNN-ad.sql`); motor açılışta eksikleri uygular ve `schema_version` tablosuna yazar.

| Tablo | Ayırt edici kolonlar | Not |
| --- | --- | --- |
| `project` | `id` (kök yolun özeti), `root`, `name`, `first_seen`, `last_seen` | |
| `session` | `id`, `project_id`, `agent`, `cwd`, `title`, `model`, `started_at`, `ended_at`, `state`, `summary` JSON | `summary`: indirgeyicinin son çıktısı; yeniden üretilebilir |
| `event` | `id`, `ts`, `session_id`, `kind`, `channel`, `agent_id`, `prompt_id`, `dedupe_key` (tekil, boş olabilir), `data` JSON | Yalnız eklenir. Dizinler: `(session_id, ts)`, `(kind, ts)` |
| `usage_rollup` | `session_id`, `model`, `day`, girdi/çıktı/önbellek toplamları, `cost_usd`, `source_channel`, `cost_provenance` (maliyet istekle mi geldi, tablodan mı hesaplandı) | Olaylardan türetilir; saklama süresi dolsa da kalır |
| `limit_sample` | `ts`, `kind`, `used_pct`, `resets_at`, `agent`, `channel` | Sınır tahmininin girdisi; hesap başınadır, oturuma bağlı değildir. `channel` ölçen kanaldır (göç 2; eski satırlarda boş) |
| `plan` | `project_id`, `source`, `steps` JSON, `updated_at` | Proje başına etkin plan ve geçmişi |
| `forecast_check` | `id`, `kind` (`step`, `limit`), `subject`, `project_id` (sınırda boş), `made_at`, `low`, `mid`, `high`, `resets_at`, `actual`, `censored`, `settled_at` | Saklanan tahmin ve sonucu (docs/09 §9, göç 4). Yeniden kurulumda silinmez; açık olan 8, sonuçlanan 90 gün tutulur (karar 0019) |
| `map_snapshot` | `project_id`, `created_at`, `nodes` JSON, `edges` JSON, `stats` JSON | Son harita ve kontrol noktalarındaki haritalar |
| `session_trail` | `session_id`, `project_id`, `ended_at`, `trail` JSON | Oturumun iz haritası (docs/10 §11): okuduğu ve yazdığı dosyalar köke göre yoluyla, okuma ve yazma sayılarıyla, çalıştırdığı komut türleri. Oturum bitince yazılır; öğeler okunurken bugünkü haritadan bulunur. Olaylarla aynı sürede, `ended_at`'ten sayılarak silinir (göç 6) |
| `file_index` | `project_id`, `path`, `hash`, `size`, `lang`, `layer`, `facts` JSON | Artımlı tarama için dosya başına çıkarımlar |
| `finding` | `project_id`, `id`, `rule`, `kind`, `severity`, `confidence`, `title`, `why`, `params` JSON, `evidence` JSON, `nodes` JSON, `fix` JSON, `state` (`open`, `resolved`, `dismissed`), `first_seen`, `last_seen`, `resolved_at`, `resolved_session`, `dismissed_at`, `dismissed_reason`, `sent_at` | Güvenlik ve karne bulguları (göç 7, karar 0025). Kimlik proje içinde tekildir; anahtar `(project_id, id)` |
| `scorecard_history` | `project_id`, `at`, `scores` JSON | Karne bir öncekinden farklı çıkınca yazılır; proje başına son 100 satır kalır (göç 7) |
| `task_queue` | `id`, `project_id`, `text`, `agent_text`, `origin` (bulgu ya da elle), `finding_ids` JSON, `state` (`queued`, `sent`, `done`, `cancelled`), `created_at`, `sent_at`, `sent_via`, `sent_session`, `done_at`, `cancelled_at` | `agent_text`: ajana MCP ile giden metin, alıntılar veri işaretli (göç 8, karar 0028) |
| `checkpoint` | `id`, `project_id`, `ts`, `label`, `made_by` (`agent`, `person`, `auto`), `session_id`, `missing` JSON; A11 `git`, `scorecard`, `map_summary` ve `usage` sütunlarını (göç 9, karar 0031 madde 12), A10 `shots` sütununu ekler | Proje başına en yeni 200 kayıt (göç 8, karar 0028) |
| `setup_change` | `id`, `ts`, `file`, `backup_path`, `summary`, `undone_at` | Kurulumun yazdığı her değişiklik |
| `setting` | `key`, `value` JSON | |

Kurallar:

- `event` tablosuna `UPDATE` yalnız tekilleştirmede eksik alan eklemek için yapılır; `DELETE` yalnız saklama süresi dolunca ve kullanıcı "verimi sil" dediğinde.
- **Yeniden kurulabilirlik:** `session.summary`, `usage_rollup`, plan durumu ve uyarılar olaylardan yeniden üretilir. `seyir doctor --rebuild` bunu yapar; TKR-OYNAT testi aynı olayların aynı özeti verdiğini denetler.
- **Saklama:** olaylar varsayılan 90 gün; `usage_rollup`, oturum özeti ve kontrol noktaları süresiz. Kullanıcı bir projeyi ya da her şeyi silebilir (docs/20 §5).
- Depo dosyası yalnız kullanıcı tarafından okunabilir izinle açılır (POSIX'te `0600`; Windows'ta kullanıcı profili altında).

## 6. Olay hattı

```text
alıcı → taslak (bağdaştırıcı) → sır süzgeci → şema doğrulama → kimlik ve zaman → tekilleştirme → depo → yayın
```

- Alıcı gövdeyi kuyruğa bırakır ve hemen cevap verir; hattın geri kalanı ajanın isteğini bekletmez (İ-06).
- Şema doğrulamasından geçmeyen taslak atılır ve sayılır; hattı durdurmaz.
- Yayın bellek içi bir yayıncıdır: oturum indirgeyicisi, kullanım muhasebesi, harita ısısı, uyarı kuralları ve WebSocket aboneleri dinler.
- Kuyruk 10.000 olayı aşarsa en eski `tool.started` ve `tool.finished` çiftleri özetlenerek birleştirilir; `usage.*`, `turn.*` ve `permission.*` hiçbir zaman atılmaz.

## 7. Testler

| Kimlik | Kapsam |
| --- | --- |
| BRM-OLAY | Şema: her tür için geçerli ve geçersiz örnek; tekilleştirme anahtarı |
| BRM-SIR | Süzgeç: her kural için gizleme ve dokunmama örnekleri; hassas yol kümesi |
| ENT-DEPO | Göçler, yalnız ekleme, eksik alan birleştirme, saklama süresi, yeniden kurma |
| TKR-OYNAT | Kayıtlı akış iki kez oynatılır; oturum özeti, kullanım toplamı ve uyarılar birebir aynı |
| PRF-ALIM | Saniyede 200 olay 60 saniye boyunca; kayıp yok, p95 işleme 50 ms altı |
