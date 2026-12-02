# Kaynaklar

Bu paketteki teknik bilgilerin dayandığı sayfalar ve paketler. Hepsi **20 Kasım 2026**'da okundu. Dokümanlar buradaki numaralarla atıf yapar (R-01…).

Bu dosya bir anlık görüntüdür. Bir arayüze kod yazmadan önce ilgili sayfayı yeniden oku (CLAUDE.md "Çalışma kuralları"); okuduğun tarihi ve gördüğün farkı `ILERLEME.md`deki "Doğrulananlar" tablosuna yaz.

## 1. Claude Code

Belgelerin tamamı `https://code.claude.com/docs/en/` altında. Her sayfanın sonuna `.md` eklenince düz metin gelir. Sayfa listesi: R-19.

| No | Sayfa | Adres | Bu pakette nereye dayanak |
| --- | --- | --- | --- |
| R-01 | Hooks reference; Hooks guide | `hooks.md`, `hooks-guide.md` | Olay adları, girdi alanları, HTTP kanca, karar gövdeleri, zaman aşımı, güven onayı: docs/06 §2, docs/15 §2 |
| R-02 | Monitoring usage | `monitoring-usage.md` | OpenTelemetry değişkenleri, olay ve ölçüm adları, `api_request` alanları: docs/06 §3 |
| R-03 | Sessions | `sessions.md` | Kayıt dosyalarının yeri; biçimin iç olduğu ve sürümle değişebileceği uyarısı: docs/06 §5 |
| R-04 | Status line | `statusline.md` | Durum satırı girdisi, `context_window`, `cost`, `rate_limits`: docs/06 §4 |
| R-05 | Agent view | `agent-view.md` | Claude Code'un kendi oturum ve alt ajan görünümü: docs/02 §2.1 |
| R-06 | Security guidance; Claude Security | `security-guidance.md`, `claude-security.md` | Claude Code'un kendi güvenlik incelemesi: docs/02 §2.7, docs/11 §6 |
| R-07 | Desktop | `desktop.md` | Masaüstü uygulamasındaki önizleme bölmesi; yüzey farkları: docs/02 §2.6, docs/06 §9 |
| R-08 | VS Code | `vs-code.md` | Ayar dosyasının CLI ile ortak olması; `vscode://` bağlantısı; uzantının PATH'e komut eklememesi: docs/06 §2 ve §9, docs/11 §5 |
| R-09 | Tools reference | `tools-reference.md` | Araç adları; `TaskCreate` ailesinin hangi modellerde varsayılan olduğu: docs/09 §3.1 |
| R-10 | Mods: overview, gallery | `plugins/mods/overview.md`, `plugins/mods/gallery.md` | Modların ne olduğu, hangi yüzeyde hangi sürümden beri çalıştığı, örnek modlar: docs/13 |
| R-11 | Mods: reference, events | `plugins/mods/reference.md`, `plugins/mods/events.md` | Mod dosya düzeni, olaylar (`classic.*`, `session.measure`), kısıtlar: docs/13 §2 |
| R-12 | Mods: API | `plugins/mods/api.md` | `$` arayüzü: `$.http`, `$.process`, `$.clock`, `$.prompt`, `$.session`, `$.ui`: docs/13 §3–6 |
| R-13 | Mods: interface, test, create | `plugins/mods/interface.md`, `plugins/mods/test.md`, `plugins/mods/create.md` | Arayüz öğeleri ve yüzey farkları; `claude plugin validate` ve `claude plugin test`: docs/13 §2, §8 ve §10 |
| R-14 | Legal and compliance | `legal-and-compliance.md` | Üçüncü taraf uygulamaların Claude hesabıyla giriş sunamaması: docs/00 §6, docs/21 §7 |
| R-15 | MCP | `mcp.md` | `claude mcp add`, kapsamlar, HTTP taşıma, çıktı sınırları: docs/06 §6, docs/12 |
| R-16 | Plugins: components, manifest reference, marketplace reference | `plugins/components.md`, `plugins/manifest-reference.md`, `plugins/marketplace-reference.md` | Eklenti düzeni, `userConfig`, kancalar, `.mcp.json`, pazar yeri dosyası: docs/13 §1 |
| R-45 | Channels reference (önce R-38 numarasıyla yazılmıştı; A12 kapısında yeniden numaralandı) | `channels-reference.md` (kullanım sayfası: `channels.md`) | Oturuma olay iten MCP sunucuları ve izin aktarımı; araştırma önizlemesi, onay listesi ve başlatma bayrağı. Bu planda kullanılmaz: docs/12 §5, docs/25 B14 |
| R-19 | Docs map | `claude_code_docs_map.md` (ve kökteki `llms.txt`) | Sayfa listesi. Yeni bir konuya başlarken önce buraya bak |

Sürümler: npm'deki `@anthropic-ai/claude-code` 2.1.329, Agent SDK 0.3.329.

**Sınır:** bu paket hazırlanırken Claude Code çalıştırılamadı. Yukarıdaki her şey belgeden okundu; hiçbir kanca yükü, telemetri kaydı ya da mod çağrısı canlı görülmedi. docs/06 ve docs/13 içindeki "Doğrula" maddeleri bu açığı kapatmak içindir.

## 2. MCP ve fiyatlar

| No | Kaynak | Adres | Dayanak |
| --- | --- | --- | --- |
| R-17 | MCP belirtimi 2026-07-28, değişiklik günlüğü ve duyuru | `https://modelcontextprotocol.io/specification/2026-07-28/changelog.md` · `https://blog.modelcontextprotocol.io/posts/2026-07-28/` | Durumsuz çekirdek, oturumun ve el sıkışmanın kalkması, çok turlu istek kalıbı: docs/12 §1 ve §3 |
| R-18 | Claude fiyat sayfası | `https://platform.claude.com/docs/en/about-claude/pricing` | Model fiyat tablosu: docs/07 §5. A2.2'de yeniden okunur |

MCP TypeScript kitaplığının v2'si `reference/src/mcp-hello.ts` içinde sunucu ve istemci olarak çalıştırıldı (§4; klasör A13'te kaldırıldı, kod `packages/engine/src/mcp/` altında).

## 3. Benzer ürünler ve diğer ajanlar

Bu bölümdekiler ürünlerin kendi sayfalarından ya da üçüncü taraf yazılardan okundu; hiçbiri kurulup denenmedi. Yıldız sayıları ve özellik listeleri okunduğu günü yansıtır.

| No | Ad | Adres | Not |
| --- | --- | --- | --- |
| R-20 | claude-view | `https://github.com/tombelieber/claude-view` | Makinedeki Claude Code oturumları için pano |
| R-21 | Claude-Code-Agent-Monitor | `https://github.com/hoangsonww/Claude-Code-Agent-Monitor` | Kancalarla çalışan yerel pano |
| R-22 | claudemon | `https://github.com/anistark/claudemon` | Terminalde abonelik kotası izleyici |
| R-23 | claude-monitor (szaher) | `https://szaher.github.io/claude-monitor/` | Kanca olarak kurulur, SQLite'a yazar, web panosu ve geçmiş içe aktarma |
| R-24 | claude-monitor türevleri (Zxela, sartoriadelcodice) | Adresleri bu dosya yazılırken yeniden doğrulanmadı | Aynı sınıf: oturum durumu ve bildirim |
| R-25 | Sessionly | Adresi bu dosya yazılırken yeniden doğrulanmadı | Oturum geçmişi görüntüleyici |
| R-26 | vibe_cockpit | `https://github.com/Dicklesworthstone/vibe_cockpit` | Claude, Codex ve Gemini ajan filoları için izleme panosu |
| R-27 | amux karşılaştırma yazısı | `https://amux.io/guides/best-ai-coding-agent-dashboards-2026/` | Oturum yöneticilerinin listesi. Rakip bir ürünün kendi yazısıdır; içindeki kapanış ve sayı bilgileri ayrıca doğrulanmadı |
| R-28 | claude-translator | `https://github.com/nocoder26/claude-translator` | Kod bilmeyenler için düz dille anlatım; fikre en yakın proje |
| R-29 | Understand-Anything | `https://github.com/Lum1104/Understand-Anything` | Modelle üretilen bilgi çizgesi ve proje haritası |
| R-30 | ccusage | `https://npmjs.com/package/ccusage` | Kayıt dosyalarından kullanım ve maliyet raporu |
| R-31 | Claude Code Usage Monitor | `https://github.com/Maciek-roboblog/Claude-Code-Usage-Monitor` | Sınır penceresi için canlı izleme ve tahmin; durum satırındaki `rate_limits` alanını kullanır |
| R-32 | ccburn | `https://github.com/JuanjoFuchs/ccburn` | Sınır pencereleri için yanma grafiği; belgesi Claude Code içinde çizim yapan bir moddan da söz ediyor |
| R-33 | cc-guard | `https://github.com/DocJlm/cc-guard` | Canlı maliyet izleme ve bütçe uyarısı |
| R-34 | Codex CLI kancaları | `https://developers.openai.com/codex/hooks` | docs/16 §3 |
| R-35 | Codex oturum dosyaları üzerine üçüncü taraf yazılar | `https://codex.danielvaughan.com/2026/03/30/codex-cli-session-analytics-jsonl-rollout` · `https://dev.to/milkoor/reverse-engineering-codex-cli-rollout-traces-3b9b` | Dosya yeri, zarf biçimi, sıkıştırma. Resmî belge değildir; biri belgelenen ile gerçek biçimin uyuşmadığını yazıyor. A12.1'de resmî kaynakla yeniden kurulur |
| R-36 | Gemini CLI kancaları | `https://geminicli.com/docs/hooks/` | docs/16 §4 |
| R-37 | Gemini CLI telemetrisi | `https://geminicli.com/docs/cli/telemetry/` | docs/16 §4 |
| R-38 | Codex kancaları ve kanca girdi şemaları (A12.1, 22 Kasım 2026) | `https://learn.chatgpt.com/docs/hooks.md` · `https://github.com/openai/codex/tree/main/codex-rs/hooks/schema/generated` · `https://github.com/openai/codex/tree/main/codex-rs/hooks/src` | docs/16 §3 kancalar: yer, güven, biçim, olaylar, girdi, çıktı; kabuk ve süre "kodda" |
| R-39 | Codex yapılandırma başvurusu ve gelişmiş yapılandırma | `https://learn.chatgpt.com/docs/config-file/config-reference.md` · `https://learn.chatgpt.com/docs/config-file/config-advanced.md` | `CODEX_HOME`, `[features]`, `[hooks]`, telemetri varsayılanları |
| R-40 | Codex oturum dosyası kaynak kodu (`rollout`, `protocol`, `history`, `state`) | `https://github.com/openai/codex/tree/main/codex-rs/rollout/src` · `https://github.com/openai/codex/blob/main/codex-rs/protocol/src/protocol.rs` · `https://github.com/openai/codex/blob/main/codex-rs/protocol/src/models.rs` | Dosya yeri ve adı, zarf, satır türleri, `token_count`, `rate_limits`, zstd sıkıştırma. Belge biçimin kararlı olmadığını söyler; "kodda" diye işaretli. R-35'in yerini alır |
| R-41 | Codex MCP belgesi | `https://learn.chatgpt.com/docs/extend/mcp.md?surface=cli` | `[mcp_servers.<ad>]`, `url`, `http_headers` |
| R-42 | Gemini CLI kanca başvurusu ve kanca kaynak kodu | `https://geminicli.com/docs/hooks/reference.md` · `https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/hooks/hookRunner.ts` · `https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/utils/shell-utils.ts` | Olaylar, girdi, zaman aşımı; çıkış kodlarının kodda daha sert davranışı; Windows'ta PowerShell |
| R-43 | Gemini CLI yapılandırma, oturum ve telemetri (belge ve kaynak) | `https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/configuration.md` · `https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/telemetry.md` · `https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/services/chatRecordingService.ts` | `telemetry` ayarları (`logPrompts` varsayılan açık), `gemini_cli.api_response`, sohbet dosyası biçimi ve yeri, 30 günlük saklama. R-36 ve R-37'yi günceller |
| R-44 | Gemini CLI MCP belgesi ve araç adları | `https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md` · `https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/tools/tool-names.ts` | `mcpServers.<ad>.httpUrl`, `headers`, `trust`; araç adları |

## 4. Paketler ve çalıştırılan kod

npm kayıt defterinden 20 Kasım 2026'da okunan son sürümler. A0.2'de yeniden denetlenir ve kilit dosyasıyla sabitlenir.

| Paket | Sürüm | Paket | Sürüm |
| --- | --- | --- | --- |
| typescript | 7.0.2 | @modelcontextprotocol/server | 2.4.0 |
| pnpm | 12.21.0 | @modelcontextprotocol/client | 2.4.0 |
| zod | 4.6.7 | @modelcontextprotocol/node | 2.1.2 |
| vitest | 5.1.1 | web-tree-sitter | 0.27.2 |
| @biomejs/biome | 2.6.8 | @vscode/tree-sitter-wasm | 0.3.1 |
| dependency-cruiser | 18.8.0 | node-sql-parser | 5.4.0 |
| hono | 4.13.19 | chokidar | 6.0.0 |
| @hono/node-server | 2.1.11 | execa | 10.2.1 |
| ws | 8.23.0 | @playwright/test | 1.65.1 |
| react | 19.3.1 | electron | 45.4.1 |
| vite | 8.3.8 | zustand | 5.1.0 |
| tailwindcss | 4.3.5 | @tanstack/react-query | 5.108.1 |
| @xyflow/react | 13.0.2 | @anthropic-ai/claude-code | 2.1.329 |

`playwright-core` için sürüm ayrıca okunmadı; A10'da denetlenir. `seyir` adı aynı gün npm'de boştu; ayrılmadı.

Sonradan kilit dosyasına giren sürümler (her biri kendi karar kaydında; yayımı iki haftadan eski olan seçildi):

| Paket | Sürüm | Nerede | Karar |
| --- | --- | --- | --- |
| playwright-core | 1.65.1 | `packages/engine`, sistemdeki tarayıcıyla | 0030 |
| rolldown | 1.2.19 | geliştirme; mod ve yayın paketi demeti | 0029, 0033 |
| electron | 45.2.3 (tablodaki 45.4.1 değil: iki haftalık kural) | `apps/desktop`, geliştirme | 0033 madde 9 |
| electron-builder | 26.18.1 | `apps/desktop`, geliştirme | 0033 madde 9 |
| @electron/fuses | 1.8.0 | `apps/desktop`, geliştirme | 0033 madde 9 |
| electron-updater | 6.8.12 | `apps/desktop`, çalışma; yayın adresi yok, istek gitmez | 0033 madde 9, açık soru 8 |

**Çalıştırılıp doğrulananlar** (`reference/`, A13'te kaldırıldı; Linux, Node 22.23.5, TypeScript 7.0.2, Vitest 5.1.1):

- 7 test dosyası, 103 test geçti; `tsc --noEmit` temiz.
- MCP: `@modelcontextprotocol/server` ile iki araçlı sunucu, `/node` ile HTTP'ye bağlama, `/client` ile çağrı; belirteç, `Host` ve `Origin` reddi.
- Dil çözümleme: `web-tree-sitter` 0.27.2 ile `@vscode/tree-sitter-wasm` 0.3.1 dil dosyaları Python, TypeScript ve TSX için yüklendi. `tree-sitter-wasms` 0.1.13 dil dosyaları aynı çalışma zamanında yüklenmedi.
- Kanca, durum satırı ve OTLP eşleyicileri: belgedeki örneklerden kurulmuş yüklerle. Yükler gerçek oturumdan alınmadı.
- Node 22.23.5'te `node:sqlite` çalışıyor ama deneysel uyarı basıyor; `.ts` dosyası doğrudan koşuyor.

**Bir kez denenip burada yeniden koşturulamayanlar:** Node 24 ve 26'da `node:sqlite` modülünün uyarısız açılması ve `.ts` dosyasının doğrudan koşması. A0.6'da Enes'in makinesinde yeniden denenir.

**Hiç çalıştırılmayanlar** (plan paketi hazırlanırken): Claude Code'un kendisi, bir mod, Electron, Playwright, Windows üzerinde herhangi bir şey. Electron, Playwright ve Windows sonradan aşama kapılarında koştu (kapı raporları); Claude Code ve mod canlı testlerdedir, çalıştırılmadı (ILERLEME §5).
