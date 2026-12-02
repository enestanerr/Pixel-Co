# 07 · Oturum ve kullanım

Olaylardan oturumun durumunu, alt ajan ağacını ve kullanım toplamlarını üreten saf işlevler. Hepsi `packages/core` içindedir: girdi olay listesi, çıktı özet; saat ve G/Ç yoktur (İ-11).

## 1. İndirgeyici

`reduceSession(events, now) → SessionSummary`. Olaylar `ts` sırasıyla işlenir. `now` yalnız "sessiz" durumunu ve süreleri hesaplamak için verilir.

```ts
interface SessionSummary {
  id: string; agent: AgentKind; projectId: string; cwd: string
  title?: string; model?: string
  state: SessionState
  startedAt: number; lastEventAt: number; endedAt?: number
  activeMs: number                 // boşta bekleme çıkarılmış süre (docs/09 §2)
  turns: number
  current?: { toolUseId: string; tool: string; category: ToolCategory; target?: string; startedAt: number; agentId?: string }
  phase: Phase
  waitingSince?: number            // izin ya da kullanıcı beklenmeye başladığı an
  subagents: SubagentNode[]
  usage: UsageTotals
  context?: { tokens?: number; window?: number; pct?: number; provenance: Provenance }
  lastFailure?: { ts: number; error: string }
  connection: { hook: boolean; otel: boolean; statusline: boolean; mod: boolean; mcp: boolean }
}
```

`connection` son 10 dakikada hangi kanaldan olay geldiğini söyler; arayüz eksik kanalı ve nasıl açılacağını buradan gösterir.

## 2. Durum makinesi

| Durum | Anlamı | Arayüzde (Sade) |
| --- | --- | --- |
| `working` | Ajan çalışıyor | Çalışıyor |
| `waiting-permission` | Bir araç için izin bekliyor | **İznini bekliyor** |
| `waiting-user` | Turu bitirdi | Sıra sende |
| `background` | Turu bitirdi ama arka planda işi var | Arka planda çalışıyor |
| `compacting` | Konuşmayı özetliyor | Yer açıyor |
| `failed` | Tur bir hatayla bitti | Durdu (neden) |
| `silent` | Çalışıyor görünüyor ama uzun süredir olay yok | Sessiz (X dakikadır) |
| `ended` | Oturum kapandı | Bitti |

Geçişler:

| Olay | Yeni durum |
| --- | --- |
| `session.started`, `prompt.submitted`, `tool.started`, `tool.finished`, `subagent.started` | `working` |
| `permission.requested`; `notification` türü `permission_prompt` ya da `agent_needs_input` | `waiting-permission` |
| `turn.completed` ve `backgroundTasks = 0` | `waiting-user` |
| `turn.completed` ve `backgroundTasks > 0` | `background` |
| `turn.failed` | `failed` (`lastFailure` dolar) |
| `compact.started` | `compacting`; `compact.finished` önceki duruma döner |
| `session.ended` | `ended` |
| `working` iken `now - lastEventAt` eşiği aşar (varsayılan 5 dk; araç koşuyorsa 15 dk) | `silent` |
| `notification` türü `idle_prompt` | `waiting-user` |

Kurallar:

- `waiting-permission` durumundan yalnız bir sonraki `tool.started`, `tool.finished`, `permission.denied`, `prompt.submitted`, `turn.*` ya da `session.*` çıkarır.
- `ended` son durumdur; aynı kimlikle `session.started` (`resume`) gelirse oturum yeniden açılır.
- `session.ended` gelmeden kapanan oturumlar (pencere kapatıldı) 30 dakika olaysız kalınca `ended` sayılır ve `endedAt = lastEventAt` olur.
- Bir oturum yalnız kayıt dosyasından biliniyorsa durumu `ended`, kanalı `transcript` olur.

`silent` bir hata değildir; uzun bir test koşusu da böyle görünür. Arayüz "takıldı" demez, "X dakikadır yeni bir şey olmadı" der (İ-05).

## 3. Alt ajan ağacı

- `subagent.started` bir düğüm açar; `agentId` taşıyan sonraki olaylar o düğümün altına yazılır.
- Düğüm: `id`, `type`, `state` (`working`, `done`), `startedAt`, `endedAt?`, `toolCalls`, `current?`, `usage` (telemetride `agent_id` varsa), `parentId?` (iç içe alt ajan: `parent_agent_id` telemetriden).
- `subagent.stopped` düğümü kapatır ve `lastMessagePreview` değerini saklar.
- "Şu an" kartı, en son olayı üreten düğümü gösterir: "Yardımcı ajan (Explore): Kodu okuyor".
- Ağaç en çok 3 düzey çizilir; daha derini "ve N tane daha" diye özetlenir. Üstü bitmiş bir alt ajan, hâlâ çalışan en yakın atasının altına geçer (karar 0017).

## 4. Kullanım muhasebesi

```ts
interface UsageTotals {
  input: number; output: number; cacheRead: number; cacheWrite: number
  costUsd?: number
  byModel: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number; costUsd?: number }>
  bySource: { main: number; subagent: number; auxiliary: number }   // toplam belirteç
  provenance: Provenance          // measured: telemetri · estimated: kayıt dosyası · unknown
  channel: 'otel' | 'transcript' | 'none'
}
```

Kurallar:

1. **Tek kaynak.** Oturumun toplamı tek kanaldan hesaplanır: telemetri varsa o (`measured`), yoksa kayıt dosyası (`estimated`). İkisi asla toplanmaz (docs/05 §4).
2. **"Toplam belirteç" tanımı:** `input + output + cacheWrite`. `cacheRead` ayrı gösterilir; ucuz olduğu ve çok büyük göründüğü için toplamı şişirir ve kod bilmeyeni yanıltır. Uzman kipte dördü de görünür.
3. **Maliyet:** telemetrinin `costUsd` değeri varsa o kullanılır. Yoksa fiyat tablosundan hesaplanır (§5) ve `estimated` etiketi alır. Her iki durumda arayüz "liste fiyatıyla" der; abonelik kullanıcısında başlık "Aboneliğin dışında olsaydı" olur, çünkü bu tutar faturaya yansımaz.
4. **Günlük ve proje toplamları** `usage_rollup` tablosundan gelir; saklama süresi dolan olaylar toplamı değiştirmez.
5. **Bağlam:** `usage.snapshot` varsa oradan (`measured`). Yoksa ana konuşmanın son `usage.request` olayının `input + cacheRead + cacheWrite` toplamı, modelin bilinen pencere boyutuna bölünür (`estimated`). Pencere boyutu bilinmiyorsa yüzde gösterilmez.
6. **Yardımcı istekler** (`querySource = auxiliary`: başlık üretme ve benzeri) toplama girer ama ayrı satırda gösterilir.

## 5. Fiyat tablosu

`packages/core/src/usage/prices.ts`. Değerler 20 Kasım 2026'da resmî fiyat sayfasından alındı (R-18); milyon belirteç başına ABD doları.

| Model | Girdi | Önbellek yazma (5 dk) | Önbellek yazma (1 sa) | Önbellek okuma | Çıktı |
| --- | --- | --- | --- | --- | --- |
| Claude Fable 5.2, Mythos 5.2 | 8 | 10 | 16 | 0,20 | 40 |
| Claude Fable 5.1, Mythos 5.1 | 10 | 12,50 | 20 | 0,25 | 50 |
| Claude Fable 5, Mythos 5 | 10 | 12,50 | 20 | 1 | 50 |
| Claude Opus 5.5 | 4 | 5 | 8 | 0,20 | 20 |
| Claude Opus 5, 4.8, 4.7, 4.6, 4.5 | 5 | 6,25 | 10 | 0,50 | 25 |
| Claude Opus 4.1, 4 | 15 | 18,75 | 30 | 1,50 | 75 |
| Claude Sonnet 5.5 | 2 | 2,50 | 4 | 0,10 | 10 |
| Claude Sonnet 5 | 2 | 2,50 | 4 | 0,20 | 10 |
| Claude Sonnet 4.6, 4.5, 4 | 3 | 3,75 | 6 | 0,30 | 15 |
| Claude Haiku 5.5 (100 bin belirtece kadar istem) | 0,10 | 0,125 | 0,20 | 0,01 | 0,50 |
| Claude Haiku 5.5 (100 bin üstü istem) | 0,50 | 0,625 | 1 | 0,05 | 2,50 |
| Claude Haiku 4.5 | 1 | 1,25 | 2 | 0,10 | 5 |

Kurallar:

- Model kimliği tabloya **önek eşlemesiyle** bağlanır (`claude-opus-5-5…` → Opus 5.5); en uzun eşleşen önek kazanır, böylece `claude-opus-4-1` ile `claude-opus-4` karışmaz. Tanınmayan model için maliyet hesaplanmaz ve "fiyatı bilinmiyor" yazar; sıfır yazılmaz.
- Hızlı kip, veri yerleşimi çarpanı ve toplu işlem indirimi hesaba katılmaz; telemetri `costUsd` verdiğinde bunlar zaten içindedir.
- Kayıt dosyası önbellek yazmanın süresini verirse (`cache_creation.ephemeral_1h_input_tokens`), bir saat tutulan yazımlar 1 saatlik fiyatla, kalanı 5 dakikalık fiyatla hesaplanır. Süreyi vermezse hepsi 5 dakikalık fiyatla hesaplanır. Telemetri süreyi vermez ama maliyeti kendisi verir (karar 0020).
- Tablo `config.json` içinden ezilebilir; arayüz tablonun tarihini gösterir. Fiyatlar değişir: A2'de ve her yayından önce sayfadan yeniden denetlenir. `config.json` biçimi (karar 0020):

  ```json
  { "prices": { "asOf": "2026-12-01", "models": {
    "claude-opus-5-5": { "input": 4, "cacheWrite5m": 5, "cacheWrite1h": 8, "cacheRead": 0.2, "output": 20 }
  } } }
  ```

  - Anahtar model kimliğinin önekidir, küçük harfle yazılır. Değerler milyon belirteç başına dolardır. İsteğe bağlı olarak `label` ve kademeli satırlar için `above` (`promptTokens` ve beş fiyat) verilebilir.
  - Satır, aynı önekli satırın yerine kademeleriyle birlikte bütünüyle geçer. Yeni bir önek tabloya satır ekler. En uzun önek kuralı birleşik tabloda da geçerlidir.
  - Bu satırlarla hesaplanan maliyet, bloktaki `asOf` tarihini taşır.
  - Bir satırı bozuk olan blok bütünüyle yok sayılır ve motor günlüğüne "config key ignored" olarak yazılır; tablo olduğu gibi kullanılır.
- Tablodan hesaplanan maliyette kullanım toplamı `pricesAsOf` (tablonun tarihi) taşır; yakıt kartı "liste fiyatı, 20 Kasım 2026 tarihli tablo" der. Sayfanın adresi bağdaştırıcıda `CLAUDE_PRICES_SOURCE` sabitindedir; hiçbir kod oraya istek atmaz (karar 0017).
- Başka ajanların fiyatları kendi bağdaştırıcılarının tablosundadır (docs/16).

## 6. Oturum özeti

Oturum `ended` olduğunda ya da kullanıcı istediğinde üretilir; model çağırmaz.

```text
Bu oturumda (1 sa 12 dk etkin çalışma, 9 tur):
• 14 dosya değişti: 6 sunucu, 3 test, 2 veritabanı değişikliği, 3 diğer
• Testler 4 kez koştu; son koşu başarılı
• 2 kütüphane kuruldu: httpx, pydantic-settings
• 3 commit atıldı
• 1,8 milyon belirteç (önbellek okuma hariç); liste fiyatıyla yaklaşık 4,20 $
• 2 kez iznin beklendi (toplam 6 dk)
Dikkat: `.env` dosyası düzenlendi; 1 komut hata verdi ve yeniden denenmedi.
```

Satırlar olay sayımlarından ve dosya rollerinden çıkar; her satır ileti kataloğunda bir şablondur. "Dikkat" bölümü: hassas dosyaya dokunma, riskli komut, yanıtsız kalan hata, `failed` ile biten tur.

## 7. Testler

| Kimlik | Kapsam |
| --- | --- |
| BRM-OTURUM | Her geçiş için olay dizisi → beklenen durum; geç gelen olay; yeniden açılan oturum; sessizlik eşiği |
| BRM-KULLANIM | Tek kaynak kuralı; toplam tanımı; model öneki eşleme; tanınmayan model; bağlam hesabı; fiyat tablosu satırları |
| ALT-ANLATICI | Kayıtlı akıştan üretilen oturum özeti elle yazılmış beklenen metinle aynı |
