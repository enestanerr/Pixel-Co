# 0032 · A12'nin kuralları: Codex CLI ve Gemini CLI bağdaştırıcıları

- **Tarih:** 2026-11-24
- **Aşama ve iş:** A12.1–A12.7
- **Durum:** kabul edildi
- **Tür:** ilkeye istisna (İ-04) · belgeden farklı davranış · doküman boşluğunu doldurma

## Bağlam

docs/16 iki yeni bağdaştırıcı ister: Codex CLI ve Gemini CLI. A12.1'de, 22 Kasım 2026'da, iki üreticinin kendi belgeleri ve resmî depoları okundu (Codex CLI 0.171.0, Gemini CLI v0.70.0; kaynaklar R-38…R-44). docs/16 §1, §3 ve §4 bu okumaya göre yeniden yazıldı. Okuma üç şey gösterdi:

- Codex istek başına kullanımı ve sınır yüzdesini belgelenmiş bir canlı kanalla vermiyor; ikisi de yalnız oturum dosyasında var.
- İki ajanın kancası da komut kancası: ajan bir kabuk komutu çalıştırır, gövdeyi standart girdiye verir, çıktıyı okur. Komutun yazdığı her şey ajanın davranışını değiştirebilir.
- Gemini'nin telemetrisi belgelenmiş OTLP alanları taşır ama `service.name` değeri belgede yok.

Bu karar bu üç durumun nasıl ele alındığını ve docs/16'nın açık bıraktıklarını yazar.

## Karar

### Canlı kanallar

1. **Codex'in kullanımı ve sınırı oturum dosyasının kuyruğundan okunur (İ-04'e istisna).** Seçenekler:
   - (a) Codex'in OpenTelemetry dışa aktarımı. Log dışa aktarımı varsayılan olarak kapalıdır, ölçümlerin varsayılan hedefi Codex'in kendi analitik hizmetidir; yönünü değiştirmek kişinin ayarını değiştirmek olur. Öznitelik anahtarları da doğrulanamadı (`codex.tool_result`).
   - (b) Oturum dosyasının kuyruğu. Biçim belgelenmemiştir ve sürümle değişebilir, ama sınır yüzdesi yalnız oradadır.
   - (c) Codex'te kullanım göstermemek.

   (b) seçildi, biçim bekçisiyle (docs/06 §8). Okunan dosya, kancanın gövdesindeki `transcript_path`tir. Bu yol güvenilmez girdidir; yalnız `CODEX_HOME/sessions` ya da `CODEX_HOME/archived_sessions` altında, `.jsonl` uzantılı, bağlantı ve junction olmayan bir dosyaysa okunur. Kuyruk okuyucu yalnız `session_meta`, `turn_context` ve `event_msg` içindeki `token_count` satırlarının sayılarını tutar; istem, cevap ve araç çıktısı taşıyan satırlar ayrıştırılıp hemen bırakılır, hiçbir yere yazılmaz. Tanınmayan satır oranı %20'yi geçerse kullanım "bilinmiyor" olur ve Bağlantı sayfası nedenini söyler.
2. **Codex'in istek başına kullanımı farktır.** `total_token_usage` birikimlidir. İstek başına kullanım iki ardışık kaydın farkıdır; dosyanın ilk kaydında `last_token_usage` alınır. Fark eksiye düşerse (oturum yeniden başladı) o kayıt yeni başlangıç sayılır. `model_context_window` bağlam penceresi olarak ölçüm etiketiyle gösterilir. `rate_limits.primary` ve `secondary` sınır görüntüsüdür: `used_percent` olduğu gibi saklanır (100'ü aşabilir), `resets_at` Unix saniyesidir. Codex'in sınır yüzdesi Claude Code'unkiyle aynı kurala uyar: belirteç sayısından türetilmez, yalnız ajanın verdiği okunur.
3. **Gemini'nin kullanımı OTLP http ile kendi yolundan gelir (docs/16 §2'den farklı).** docs/16 §2 ortak bir `/ingest/otlp` ucu ve `service.name` ile ajan ayrımı öngörüyordu. Gemini'nin `service.name` değeri belgede yok; bu yüzden Gemini'nin `otlpEndpoint` değeri `http://127.0.0.1:<port>/ingest/gemini-cli/otlp` olur. Dışa aktarıcı bu adrese `v1/logs`, `v1/metrics` ve `v1/traces` ekler. Üç yol da belirteç ister ve her koşulda `200` ile `{}` döner (ilk yazımda `204`; düzeltme ek 13). Kullanım yalnız `gemini_cli.api_response` log olayından okunur; ölçüm ve iz gövdeleri okunmadan bırakılır. Claude Code'un mevcut `/ingest/otlp/v1/…` uçları değişmez.
4. **Gemini telemetrisi istem taşımaz.** Seyir'in yazdığı `telemetry` bloğu: `enabled: true`, `target: "local"`, `otlpProtocol: "http"`, `otlpEndpoint` (madde 3), `otlpHeaders` içinde belirteç, `logPrompts: false`. `logPrompts`in varsayılanı açıktır; Seyir onu her zaman açıkça kapatır. Gövdede yine istem metni gelirse sır süzgecinden önce atılır. Kişinin kendi `telemetry` bloğu varsa üzerine yazılmaz: çakışma gösterilir ve kullanım kanalı kurulmaz (docs/06 §7). Gemini'de sınır yüzdesi yoktur.

### Kancalar ve iletici

5. **Kurulan olaylar.** Codex: `SessionStart`, `PreToolUse`, `PostToolUse`, `SubagentStart`, `SubagentStop`, `Stop`, `SessionEnd`. Gemini: `SessionStart`, `BeforeTool`, `AfterTool`, `AfterAgent`, `Notification`, `PreCompress`, `SessionEnd`. İstem metnini taşıyan olaylar (`UserPromptSubmit`, `BeforeAgent`) ve model isteği olayları kurulmaz.
6. **İletici: `seyir hook <ajan>`.** `<ajan>` `AgentKind` değeridir (`codex`, `gemini-cli`). İletici:
   - standart girdiden en çok 1 MiB okur;
   - motorun portunu ve belirtecini Seyir'in kendi klasöründen okur, kanca komutuna ya da ortam değişkenine belirteç yazılmaz;
   - gövdeyi `POST /ingest/<ajan>/hooks` ile gönderir;
   - en çok 300 ms içinde çıkar;
   - standart çıktıya ve standart hataya hiçbir şey yazmaz;
   - her koşulda 0 ile çıkar: motor yoksa, gövde bozuksa, süre dolarsa;
   - gövdeyi okumadan iletir; kurulmamış bir olayın gövdesini alıcı eşlemeden atar (ek 2, 3).
7. **Sarmalayıcı.** Kanca komutu, iletici bulunamasa ya da düşse bile sessiz kalıp 0 ile biten bir sarmalayıcıyla yazılır. Codex Windows'ta komutu `cmd.exe /C` ile, Unix'te `$SHELL -lc` ile çalıştırır; Gemini Windows'ta PowerShell ile, Unix'te `bash -c` ile. Sarmalayıcı her kabuk için ayrı yazılır, Node'un ve CLI giriş dosyasının mutlak yolunu tırnaklar, iki çıktıyı da boşa yönlendirir ve `0` ile çıkar. Kesin biçimler A12.3'te gerçek kabuklarla (ajan değil) sınanır ve bu karara ek olarak yazılır.
8. **Emniyet kemeri Codex ve Gemini için kurulmaz.** Codex `PreToolUse`'ta `deny` destekler ama `ask` desteklemez. Gemini'de sıfır olmayan çıkış aracı durdurabilir; koruma ileticisinin düşmesi kişinin işini durdurur. İkisinde de "Sor" düzeyi kurulamadığı ve yarım koruma yanlış güven vereceği için bu sürümde koruma yoktur. Yetenek matrisi bunu "Hayır" diye gösterir.

### Kurulum

9. **Seyir yalnız kullanıcı düzeyindeki dosyalara yazar.** Projedeki `.codex/` ve `.gemini/` dosyalarına dokunulmaz.
   - **Codex, kancalar:** `CODEX_HOME/hooks.json` (yoksa `~/.codex/hooks.json`). Seyir'in girdileri komuttaki `hook codex` parçasından tanınır; başka girdilere dokunulmaz. `config.toml` içinde `[hooks]` varsa Codex iki kaynağı birden okur ve uyarır; Seyir bu durumda yazmaz, çakışma gösterir.
   - **Codex, MCP:** `config.toml` içinde tek bir `[mcp_servers.seyir]` tablosu: `url`, `http_headers = { Authorization = "Bearer <belirteç>" }`. Claude Code'un MCP girdisi de belirteci aynı biçimde taşır. Dosyanın geri kalanına dokunulmaz.
   - **Gemini:** kullanıcı `settings.json` (`GEMINI_CLI_HOME` ya da `~/.gemini`) içinde üç parça: `hooks.<Olay>` altında `name` alanı Seyir'in adıyla başlayan girdiler, `telemetry` bloğu (madde 4) ve `mcpServers.seyir` (`httpUrl`, `headers`). `trust` açılmaz.
10. **TOML kitaplığı eklenmez.** `config.toml` satır düzeyinde işlenir: yalnız `[mcp_servers.seyir]` başlığı ve sonraki başlığa kadar olan satırlar bulunur, değiştirilir ya da eklenir. Dosya bu tabloyu başka bir biçimde tanımlıyorsa (satır içi tablo, `mcp_servers.seyir.url = …` gibi noktalı anahtar, aynı başlık iki kez) yazılmaz; çakışma gösterilir ve kişiye elle ekleyeceği parça verilir. Tablo varsa ve adresi Seyir'in değilse çakışmadır.
11. **Katı JSON olmayan dosyaya yazılmaz.** `hooks.json` ya da `settings.json` yorum ya da sondaki virgül taşıyorsa yeniden yazmak kişinin yorumlarını siler. Seyir bu durumda yazmaz; çakışma gösterir ve elle eklenecek parçayı verir.
12. **Ortak kurulum kodu.** Bağdaştırıcı yalnız planı hesaplar (`planSetup`, `planUndo`); fark gösterme, onay, yedek ve geri alma motorun ortak kurulum kodundadır (docs/06 §7, İ-03). Geri alma yalnız Seyir'in parçalarını kaldırır. Codex kurulum planının son adımı "Codex'te `/hooks` ile kancayı onayla" der. Onay verilmeden canlı akış gelmez; Bağlantı sayfası bunu "kanca onay bekliyor olabilir" diye gösterir.

### Geçmiş, fiyat ve araçlar

13. **Codex'in geçmiş dosyaları.** `.jsonl` ve `.jsonl.zst` okunur. zstd için Node'un yerleşik `zlib.zstdDecompress` işlevi kullanılır (Node 24 ve sonrasında var; 26.13.0'da sınandı); yeni bağımlılık yoktur. `state_*.sqlite` dosyaları okunmaz. Geçmiş yalnız `seyir import` ile okunur.
14. **Gemini'nin sohbet dosyaları.** `.jsonl` satırları sırayla uygulanır: `$set` alanları değiştirir, `$patch` bir mesajı günceller, `$rewindTo` o kimlikten sonraki mesajları siler. Eski tek belge `.json` dosyaları da okunur. Kısa ad ile proje yolu `projects.json` kayıt defterinden eşlenir; eşleşmeyen dosya projesiz içe aktarılır. Gemini 30 günden eski oturumları kendisi siler; Atölye bunu söyler.
15. **Fiyat tablosu boştur.** Codex ve Gemini modellerinin liste fiyatı bu aşamada üreticinin fiyat sayfasından doğrulanmadı. Belirteçler kanala göre etiketlenir: Codex'inki tahmin, Gemini'ninki ölçüm (ek 13). Maliyet "fiyat bilinmiyor" olarak gösterilir (İ-05). Fiyat ekleme ILERLEME §2'de açık iş olarak durur.
16. **Araç sınıfları.** `toolCategory` iki ajanın araç adlarını ortak sınıflara çevirir (docs/16 §3–4). Codex'in `apply_patch` girdisinin ham yama metni olduğu doğrulanamadı. Dosya yolları yalnız yamanın `*** Add File:`, `*** Update File:`, `*** Delete File:` satırlarından alınır; bulunamazsa dosya "bilinmiyor" olur, uydurulmaz. Gemini kancasında model adı yoktur; oturumun modeli ilk `gemini_cli.api_response` olayıyla öğrenilir.

### Testler

17. ENT-BAGDASTIRICI aynı sözleşme takımını üç bağdaştırıcıda koşar: algılama, eşlemenin şemaya uygunluğu, bilinmeyeni atlama, kurulum planının yinelenebilirliği, geri alma. Testler geçici `CODEX_HOME` ve `GEMINI_CLI_HOME` kullanır; gerçek `~/.codex` ve `~/.gemini` klasörlerine dokunulmaz. BRM-KAYIT örnek satırları elle kurulur. CNL-CODEX ve CNL-GEMINI yazılır; gerçek ajan istediği için Enes'te koşar, koşmadıysa rapor "çalıştırılmadı" der.

## Gerekçe

Codex'te kullanımı göstermemek (c) Seyir'in temel sorusunu ("ne kadar harcadı, sınıra ne kadar var") o ajan için cevapsız bırakır. Telemetrinin yönünü değiştirmek (a) kişinin ayarını değiştirir ve doğrulanamayan alanlara dayanır. Kuyruk okuma (b) biçim değişikliğine açıktır; ama biçim bekçisi değişikliği "bilinmiyor" olarak gösterir, sayı uydurmaz (İ-05). Okuyucu yalnız sayıları tuttuğu için proje içeriği belleğe ya da depoya girmez.

Kanca komutunun çıktısı Codex'te modelin bağlamına girebilir, Gemini'de aracı durdurabilir. Bu yüzden sessizlik ve 0 çıkışı ileticinin değil sarmalayıcının garantisidir. İletici bulunamasa bile ajan fark görmez (İ-06).

Gemini telemetrisini ayrı yola almak, doğrulanamayan bir özniteliğe dayanmadan ajanı ayırır. Claude Code'un yolları değişmez.

## Belirsizlikler

Şu bilgiler belgede ya da kodda doğrulanamadı; ayrıştırıcılar bunlar için hoşgörülüdür, alan yoksa atlar:

- **Codex:**
  - `apply_patch` girdisinin biçimi;
  - oturum dosyasındaki kabuk aracı adı;
  - `token_usage_record` ve `turn_context.permission_profile` şekli;
  - yeni oturumların varsayılan geçmiş kipi;
  - `archived_sessions` dizin yapısı.
- **Gemini:**
  - meta satırının tam şekli;
  - `run_shell_command` girdisinin alanları;
  - `service.name` değeri (madde 3 bunu gereksiz kılar);
  - eski `tools.enableHooks` bayrağının hâlâ okunup okunmadığı.

CNL-CODEX ve CNL-GEMINI bu belirsizliklerin gerçek oturumdaki karşılığını gösterecek.

## Ekler

1. **Arayüz ve kayıt defteri (A12.2).** Arayüz `packages/adapters/src/adapter.ts`, kayıt defteri `registry.ts` içindedir. Motor bir ajana yalnız kayıt defterinden ulaşır: alım uçları her bağdaştırıcı için bir kez kurulur. Claude Code'un kurulumu (seviye 2 ve 3, durum satırı, eklenti, koruma) motorun kendi kodunda kalır; arayüzden yalnız seviye 1 planlanır. Sözleşme testi bu yüzden Claude Code'da seviye 1'i, Codex ve Gemini'de seviye 1 ve 2'yi sınar.
2. **Kurulan olay süzgeci.** Claude Code dışındaki ajanlarda alıcı yalnız kurulumun kurduğu olayları eşler; başka bir olayın gövdesi (ör. elle eklenmiş bir `UserPromptSubmit`) eşlenmeden atılır ve "eşlenmedi" sayılır. Claude Code'un davranışı değişmez.
3. **İleticinin hızı ve sarmalayıcıların sınanması (A12.3).** CLI'nin tamamı bu makinede ~550 ms'de yüklenir; ileticinin bütçesi 300 ms. Bu yüzden `hook` komutu girişte (`bin.ts`) ayrılır ve yalnız motorun `@seyir/engine/forward` alt yolunu yükler (kilit, belirteç, `node:http`). Bunun için çekirdeğe `@seyir/core/brand` alt yolu açıldı; motorun `home.ts` ve `files.ts` dosyaları çekirdeğin tamamı yerine onu alır. Motor yokken ölçülen süre ~95 ms.
   - Gövde ayrıştırılmadan akıtılır, en çok 16 MiB; fazlası kesilir, alıcı kesik gövdenin alanlarını okur (docs/04 §10).
   - Motor yoksa girdi yine sonuna dek okunur: ajanın standart girdiye yazması kapalı boruya düşmesin.
   - Motora en az 100 ms tanınır; ajanın kendi sınırı 2 saniyedir.
   - Üç sarmalayıcı bu makinede gerçek kabuklarla sınandı: `cmd.exe /C "<komut>"` (Codex'in Windows biçimi), `powershell.exe -NoProfile -NonInteractive -Command` (Gemini'nin Windows biçimi) ve Git Bash. Node bulunduğunda gövde motora ulaşır; Node yokken standart çıktı ve hata boş, çıkış 0.
4. **Biçim bekçisi ajan başına.** Bekçi her kaydı ajanıyla sayar. Claude Code'un kanalları eski adlarıyla kalır (`hook`, `otel`); başka bir ajanınkiler raporda `agent` alanıyla, son olay zamanlarında `<ajan>:<kanal>` anahtarıyla ayrı durur. Böylece bir Codex kancası Bağlantı sayfasında Claude Code'un "ilk kanca duyuldu" işaretini oynatmaz. `FormatChannel` şemasına isteğe bağlı `agent` alanı eklendi.
5. **Canlı dosyanın motor denetimi.** Bağdaştırıcının yol denetiminden (`allowed`) sonra motor yolu kendisi çözer: yol mutlak olmalı, gerçek yolu (`realpath`) yolun kendisi olmalı (yolda bağlantı ya da junction yok), düz bir dosya olmalı ve gerçek yol da bağdaştırıcının denetiminden geçmeli. Okuma yalnız tam satırlarla ve geçiş başına en çok 4 MiB yapılır; kalan sonraki geçişte okunur. 1 MiB'ı aşan satır atlanır. Dosya kısalırsa baştan okunur. Ajan turun son kullanımını son kancasından sonra yazdığı için son kancadan 2 saniye sonra bir geçiş daha yapılır. Aynı anda en çok 32 dosya izlenir.
6. **Yalnız MCP kipi (A12.6, docs/16 §5).** Kancası olmayan bir araç MCP'den Seyir'e bağlanınca motor proje başına bir "bağlı araç oturumu" tutar (`packages/engine/src/mcp/connected.ts`).
   - **Ne zaman açılır:** `project` adlandıran ilk araç çağrısı, o projede izlenen başka bir oturum yoksa oturumu açar. Klasör bilinen bir projenin içindeyse oturum o projenin kökünde açılır.
   - **Kimlik ve olaylar:** Oturum kimliği `seyir-tool-<kimlik>` biçimindedir, ajan türü `unknown`'dur. Motor şu olayları kendisi üretir:
     - açılışta `session.started` (kanal `mcp`, `cwd` klasörün gerçek yolu);
     - kapanışta `session.ended` (`idle`).
   - **Açık kalma ve kapanış:** Her çağrı oturumu açık tutar. 30 dakika çağrı gelmezse oturum kapanır. Motor dururken açık oturumlar `other` nedeniyle kapanır; yeniden açılan motor onları kendi oturumu saymaz.
   - **Takip edicinin bitirdiği oturum:** Okuma araçları olay bırakmaz. Takip edici olaysız 30 dakikanın sonunda oturumu bitirir; çağrılar sürüyorsa sonraki çağrı aynı kimlikle `session.started` (`resume`) gönderir. Böylece proje başına tek oturum kalır.
   - **Dosya etkinliği:** Projenin izleyicisi değişiklikleri toplu verir; bu değişiklikler oturumda `file.changed` (kanal `fs`) olarak anlatılır.
     - Klasör değişiklikleri sayılmaz.
     - Bir toplu değişiklikten en çok 50 dosya anlatılır.
     - İzleyici gizli dosyaları zaten izlemez.
     - Anlatıcı art arda gelenleri tek satırda toplar: "Proje dosyaları değişiyor (3 dosya)". Bu satır "yalnız değişiklikler" süzgecinde kalır.
   - **Reddedilen klasörler:** Haritanın kök koruması (karar 0022) bir klasörü ya da üstündeki projeyi reddediyorsa oturum açılmaz. Reddedilenler:
     - sürücü kökü;
     - kişinin ev klasörü ve onun üstündekiler;
     - sistem klasörleri;
     - ajanın ve motorun kendi klasörleri;
     - göreli yol, ağ ya da aygıt yolu;
     - dosya ya da var olmayan klasör;
     - gerçek yolu (bağlantı ya da junction çözülmüş) bunlardan biri olan yol.
   - **Sınama:** ENT-MCP ve GUV-YOL, `packages/engine/test/mcp-connected.test.ts`.
7. **Tek fiyat tablosu.** Takip edici tek bir fiyat kaynağı kullanır (`claudeCodePricingWith`, kişinin `config.json` satırlarıyla).
   - Arama yalnız adında `claude-` geçen modellere bakar. Kişinin `config.json` satırları da aynı tabloya girer ve aynı kurala bağlıdır. Codex ve Gemini modellerinin maliyeti bu yüzden "fiyat bilinmiyor" kalır (madde 15, İ-05).
   - Ajan başına tablo seçimi, bir bağdaştırıcı doğrulanmış bir tablo getirdiğinde eklenecek.
8. **Codex bağdaştırıcısı (A12.4).** Kod `packages/adapters/src/codex/`, örnek veri `fixtures/codex/0.171.0/` (elle kuruldu). Belgeden ayrılan ya da doğrulanamayan yerler:
   - **Belirteçler:** `input_tokens`, `cached_input_tokens` ve `cache_write_input_tokens` sayılarını içeriyor sayıldı. Seyir'in giriş sayısı `max(0, input − cached − cacheWrite)` ile bulunur. Akıl yürütme belirteçleri çıkışın içindedir.
   - **İstek kimliği:** `total-<birikimli toplam>-<satır zamanı>` biçimindedir. Zaman, yeniden başlayan bir oturumda aynı toplam tekrar gelirse çakışmayı önlemek için eklendi. Kimlik canlı okuyucuda da geçmiş okuyucusunda da aynı çıkar.
   - **Kullanım farkı:** Her okumanın ilk kaydı `last_token_usage` değerini alır, sonraki kayıtlar farkı alır. Bir alan eksiye düşerse oturum yeniden başlamış sayılır. Farkı sıfır olan yinelenmiş kayıt istek sayılmaz.
   - **Model:** `turn_context` satırı görülene dek model `unknown`'dur. Canlı okuyucu bu yüzden dosyayı baştan okur (ek 5).
   - **Sınır pencereleri:** Pencere türü `window_minutes` değerinden seçilir: 300 beş saatlik, 10080 haftalık pencere olur. `limit_id` kullanılmaz. `resets_at` saniyeden milisaniyeye çevrilir.
   - **Aracın sonucu:** `PostToolUse` ve oturum dosyası başarısızlık bildirmediği için araç sonucu her zaman başarılı yazılır; çıktı okunmaz.
   - **Yardımcı ajan olayları:** `SubagentStart` ve `SubagentStop` gövdesindeki `agent_id` ile `agent_type` alanları belgede bu olaylar için yazmıyor; varsayımdır.
   - **Arşiv:** Arşiv düzeni doğrulanamadı. İki kökte de en çok 4 klasör inilir. Bağlantılar izlenmez.
   - **Kancası olan `config.toml`:** `config.toml` kendi kancalarını tutuyorsa (`[hooks]`, `[[hooks.X]]`, `hooks.` ya da `hooks =`) seviye 1 kurulmaz; ileti `setup.blocked.inlineHooks`'tur.
   - **Kancaların onayı:** Kurulumun son notu, kancaların `/hooks` penceresinde onaylanması gerektiğini söyler (`setup.plan.approveHooks`).
   - **Elle eklenecek parça (madde 10–11):** Kurulum durduğunda plan bir not daha taşır: `setup.manual.part`. Not, dosyanın adını ve kişinin elle ekleyeceği parçayı verir. Not şu durumlarda verilir:
     - `hooks.json` katı JSON değil ya da beklenen biçimde değil;
     - `config.toml` tablosu satır satır düzenlenemiyor;
     - aynı adlı tablo başka bir adrese gidiyor.
     Parçada anahtarın yerinde `<token>` yazar; anahtarın durduğu dosyanın yolunu motor ekler. Başka bir nedenle durdurulan planda bu not yoktur. Testler gerçek anahtarın hiçbir notta geçmediğini de denetler.
   - **`[features] hooks = false`:** Bu ayar bulunursa seviye 1 kurulur ve `setup.warn.hooksOff` uyarısı verilir. Okunmayan biçimler (yanlış uyarı vermemek için):
     - profile özgü tablolar;
     - satır içi tablo (`features = { hooks = false }`): bu biçim kancaları gerçekten kapatır, okunmaması bilinen bir boşluktur.
   - **Kurulum durumu:** `inspect` uyarı taşıyamaz. Uyarılar ayrıca `codexSetupWarnings` ile okunur.
9. **Gemini bağdaştırıcısı (A12.5).** Kod `packages/adapters/src/gemini-cli/`, örnek veri `fixtures/gemini-cli/0.70.0/` (elle kuruldu). Belgeden ayrılan ya da doğrulanamayan yerler:
   - **Ev klasörü:** `GEMINI_CLI_HOME` ev klasörünün yerine geçer; `.gemini` onun içinde aranır. Yalnız mutlak yol kabul edilir.
   - **Araç kimliği:** Kanca gövdesinde araç çağrısının kimliği yoktur. Bağdaştırıcı kimliği kendisi üretir: araç adı ile girdinin özetini (sha256) eşler, aynı özetli çağrılardan en eskisini önce kapatır. Bellekte dosya içeriği tutulmaz. Motor yeniden başlarsa açık çağrılar unutulur; eşi bulunmayan `AfterTool` yalnız `tool.finished` üretir.
   - **Telemetri:** Ajan sürümü telemetriden okunmaz, çünkü `service.version` değerinin ajanın sürümü olduğu belgede yazmıyor. `prompt_id` her istekte tek olmadığı için istek kimliği olarak kullanılmaz.
   - **Sohbet dosyası işlemleri:** `$patch` biçimi varsayımdır. `$rewindTo` hedef iletiyi tutar; Gemini'nin hedefi de silip silmediği CNL-GEMINI'de görülecek.
   - **Gelmeyenler:** Yardımcı ajanların sohbet dosyaları bulunmaz. Sohbet dosyasından araç süresi ve test özeti alınmaz.
   - **Tekilleştirme:** Canlı izlenen bir oturumun sohbet dosyası sonradan içe aktarılırsa kanca kimlikleri ile dosyadaki araç kimlikleri farklıdır. Motorun içe aktarma kuralı bu yüzden Gemini'nin canlı izlenmiş oturumlarını yeniden içe aktarmaz.
   - **Kurulum seviyeleri:** Seviye 1 kancaları ve telemetri bloğunu kurar; seviye 2 yalnız MCP girdisini ekler.
   - **Telemetri çakışması:** Ortamda `GEMINI_TELEMETRY_*` değişkenleri varsa telemetri çakışması sayılır ve uyarı verilir.
   - **Geri alma:** Geri almadan sonra dosyada `{}` kalabilir.
   - **Komut değişikliği:** Kanca komutu yeni program yolunu gösterecekse not `setup.plan.hooks.command`'dır; port komutta yer almaz.
   - **Elle eklenecek parça (madde 11):** `settings.json` katı JSON değilse ya da düzenlenen bir anahtar başka biçimdeyse plan `setup.manual.part` notunu taşır.
     - Seviye 1'in parçası: kancalar ve telemetri bloğu.
     - Seviye 2'nin parçası: MCP girdisi.
     - Anahtarın yerinde `<token>` yazar.
     - Ortamda `GEMINI_TELEMETRY_*` değişkeni varsa telemetri bloğu parçaya girmez: elle eklenen blok anahtarı başka bir toplayıcıya gönderebilir.
     - Program yolu güvenle yazılamıyorsa ya da anahtar metne bir yoldan düşmüşse parça verilmez.
10. **Geçmiş içe aktarma bütün bağdaştırıcılarda (A12.4–A12.5).** `import` klasör verilmezse her bağdaştırıcının geçmişini okur. `--dir` Claude Code'un klasörünü adlandırır; bu durumda öbür ajanlar okunmaz. Rapor ajan başına dosya ve satır sayısı verir; biçim bekçisi her ajanın içe aktarımını kendi kanalına yazar (ek 4).
    - **Sıkıştırılmış dosya (Codex):** Bütünüyle ve bir kez okunur. Açıldığındaki boyutu en çok 512 MiB'tır. Sıkıştırılmamış kopyası daha önce okunduysa ya da yanında duruyorsa okunmaz. Açılamayan dosya "okunamadı" sayılır.
    - **Bütün okunan dosya (Gemini'nin sohbetleri):** Son değişikliğinden 30 dakika geçince içe aktarılır. Sonra değişirse yalnız önceki içe aktarmanın gönderdiğinden sonraki olaylar gider. Oturum başlangıcı ve tur olayı kimlik taşımadığı için yeniden gönderilseler tekilleşmezdi.
    - **Kancaların izlediği oturum:** Bağdaştırıcı isterse (`skipWatched`, Gemini) dosyası içe aktarılmaz; o oturumun kanca olayları depodadır.
    - **Ajan adı:** Her bağdaştırıcı kendi adını taşır (`displayName`). CLI ve motor adı kayıt defterinden alır (`agentDisplayName`); kataloglarda ajan adı yoktur.
    - **Sınama:** BRM-KAYIT, `packages/engine/test/import-history.test.ts`.
11. **Codex ve Gemini kurulumu motorda (A12.2).** Bu iki ajanın seviye 1 ve 2'si motorun kurulum hizmetinden geçer (`packages/engine/src/setup/agents.ts`, `service.ts` içindeki `planAgent`, `undoAgent`, `agentStatuses`). Metni bağdaştırıcı hazırlar; dosyayı okuma, fark, tek kullanımlık plan kimliği, yedek, atomik yazma, geri alma kaydı ve değişti-mi denetimi Claude Code'unkiyle aynı yoldandır (İ-03).
    - **Seviye 2 seviye 1'i içerir:** Claude Code'daki gibi. Seviye 2'nin planı, seviye 1'in bıraktığı metinler üzerinde yapılır; ikisinin dokunduğu tek dosya (Gemini'nin `settings.json`) tek yazmada iki değişikliği alır. Seviye 2 durursa bütün plan durur.
    - **Yalnız okunan dosyalar yazılır:** Bağdaştırıcının planı, `files(env)` listesinde olmayan bir dosyayı adlandırırsa o değişiklik atılır.
    - **Kanca komutu:** CLI motora Node'un ve kendi giriş dosyasının mutlak yolunu verir (`hookCommand`). Yol yoksa ya da mutlak değilse seviye 1 planı `setup.blocked.hookCommand` ile durur; boş yollu bir komut yazılmaz.
    - **Elle yapılacaklar:** Bağdaştırıcının `after` notları plana `after` alanıyla geçer: yazmadan sonra yapılacak (Codex'te kancaları `/hooks` penceresinde onaylamak) ya da plan durduğunda yazmanın yerine geçen parça. `setup.manual.part` notuna motor anahtar dosyasının yolunu (`tokenFile`) ekler; anahtarın kendisi hiçbir notta yoktur. Plan bir bağlantı yüzünden motorda durursa notlar düşer.
    - **Durum:** `GET /setup` önce Claude Code'u, sonra kayıt defterindeki sırayla Codex ve Gemini'yi verir. Bu ajanlarda `statusLine` yoktur; Codex'te `telemetry` de yoktur (şemada iki alan isteğe bağlı oldu). Seviye: kancaların hepsi bizimse 1, MCP girdisi de güncelse 2. Bağdaştırıcının "başka portta bizim" dediği MCP girdisi `stale`, telemetri `off` gösterilir. Uyarılar seviye 1 planının uyarılarıdır (kancalar kapalı, ortamın ezdiği telemetri) ve plan duracaksa durma nedeni de uyarılara girer. `installed` bu ajanlarda klasörün varlığıdır.
    - **İstekler:** `SetupPlanRequest.agent` ve `SetupUndoRequest.agent` artık `unknown` dışındaki her `AgentKind`'dir. Seviye 3 ve durum satırı yalnız Claude Code içindir; başka ajan için istenirse şema reddeder (422, `level`).
    - **CLI:** `setup --agent codex|gemini-cli` (yoksa Claude Code). Seviye 3 ya da `--status-line` başka ajanla istenirse çıkış 2. `status` ve kurulum sonrası durum satırları Claude Code'u her zaman, öbürlerini klasörleri varsa ya da bağlılarsa gösterir.
    - **Notlarda ajan adı:** `{agent}` notun ait olduğu ajanın adıyla doldurulur (`agentDisplayName`).
    - **Sınama:** ENT-KURULUM, ENT-BAGDASTIRICI ve GUV-SIR, `packages/engine/test/setup-agents.test.ts`; CLI'de `apps/cli/test/engine.test.ts`.
12. **Arayüzde ajanlar (A12.7).** Motor `GET /api/v1/agents` ile her ajanın adını ve yeteneklerini verir (`AgentList`; `packages/engine/src/server/agents.ts`). Liste kayıt defterindeki sırayla Claude Code, Codex ve Gemini'dir; sonda yalnız MCP konuşan araç (`unknown`) gelir. Bu aracın yeteneklerinden yalnız `mcp` açıktır ve adı yoktur; arayüz ona katalogdan "Bağlı araç" der. Uç her uç gibi belirteç, `Host` ve `Origin` ister; `cache-control: no-store` döner.
    - **Yetenekler:** Bağdaştırıcının `capabilities` alanıdır (docs/16 §1): canlı olaylar, istek başına kullanım (`per-request`, `snapshot`, `none`), sınır yüzdesi, geçmiş, MCP, oturum içi bant ve pano, emniyet kemeri.
    - **Rozet:** Atölyede "şimdi" kartı oturumun ajanını adıyla gösterir. Oturum sekmeleri, açık oturumlar birden çok ajandansa her sekmede ajanın adını gösterir.
    - **Vermediği bilgi:** Ajanın vermediği her yetenek oturumun üstünde tek cümleyle sayılır ("Gemini CLI bunları vermiyor: …"). Yakıt kartında kullanım ya da sınır yüzdesi vermeyen ajan için "bağla" bağlantısı yerine "{agent} … vermiyor" yazar. Sınır yüzdesini veren ama henüz göndermemiş başka ajan için "Sınır bilgisi henüz gelmedi" yazar; durum satırı yalnız Claude Code'undur, önerilmez.
    - **Yetenek tablosu:** Bağlantı sayfasında her satır bir yetenek, her sütun bir ajandır; her hücre simge ve sözcük taşır ("Veriyor", "Vermiyor", "Ara sıra").
    - **Codex ve Gemini kartı:** Klasörü bulunan ya da bağlı olan ajan, CLI'deki gibi, Bağlantı sayfasında kendi kartını alır: seviye, kanallar ve son olayları, uyarılar ve seviye 1–2 için aynı sihirbaz (göster, onayla, yaz, sına, geri al). Durum satırı kutusu ve seviye 3 bu kartta yoktur. Planın `after` notları yazmadan önce ve yazmadan sonra gösterilir. Sınama adımı ajanın kendi kanca anahtarını bekler (`<ajan>:hook`).
    - **Tarayıcı testlerinin ortamı:** Motor `CODEX_HOME` ve `GEMINI_CLI_HOME` olmadan başlar; Codex ve Gemini klasörleri geçici kullanıcı evindedir.
    - **Sınama:** ENT-BAGDASTIRICI ve GUV-YEREL `packages/engine/test/agents-route.test.ts`; şemalar `packages/core/src/api/agents.test.ts`; arayüz U2U-KURULUM ve U2U-IZLE `apps/web/e2e/ajanlar.spec.ts`.
13. **A12 kapısının düzeltmeleri.** Dört denetçinin bulguları kapatıldı ya da ertelendi (`raporlar/kapi-A12.md` §6). Yukarıdaki maddelerden ayrılan yerler:
    - **Madde 3, cevap:** Gemini'nin üç OTLP yolu `204` değil, Claude Code'un OTLP uçları gibi `200` ve `{}` döner (OTLP başarı cevabı, docs/18).
    - **Madde 15, kullanım etiketi:** Codex'in belirteçleri oturum dosyasından okunur ve tahmin (`estimated`) etiketi taşır, Claude Code'un kayıt dosyasından okunan kullanımı gibi. Gemini'nin OTLP'den gelen belirteçleri ölçümdür (`measured`). Kural kanala göredir (İ-05).
    - **Madde 5, istem metni:** `AfterAgent` gövdesi istemi ve cevabı (`prompt`, `prompt_response`) taşır. İletici gövdeyi okumadan yalnız `127.0.0.1` üzerinden motora akıtır. Eşleyici bu iki alanı okumaz; ikisi olaya da depoya da girmez. Tur bitişi yalnız bu olaydan geldiği için olay kurulu kalır.
    - **Ajanların kendi dosyaları (güvenlik 1):** Her bağdaştırıcı kendi gizli dosya kalıplarını (`privateFiles`) ve klasörlerini (`ownPaths`) verir; kayıt defteri hepsini birleştirir (`AGENT_PRIVATE_FILES`, `agentOwnPaths`).
      - Harita bunların hiçbirini okumaz ve sunmaz.
      - Kök koruması her ajanın klasörünü reddeder, ev klasörünün altında da değişkenin gösterdiği yerde de.
      - Emniyet kemeri bir ajanın başka bir ajanın oturum açma dosyasını okumasını da hassas sayar.
    - **Gemini telemetrisi ve ortam (güvenlik 2):** Ortamda genel OTLP değişkenleri (`OTEL_EXPORTER_OTLP_*`, `OTEL_LOGS_EXPORTER`, `OTEL_METRICS_EXPORTER`, `OTEL_TRACES_EXPORTER`) varsa da telemetri bloğu yazılmaz ve elle eklenecek parçaya girmez. Hangisinin kazandığı doğrulanmadı; genel bir adres anahtarı ve araç girdilerini başka yere gönderebilir.
    - **Gösterilen farkta gizleme (güvenlik 3):** Gemini'nin `settings.json` farkında, Codex'teki gibi, anahtar adları ve Seyir'in kendi yazdığı değerler dışındaki her dizgi gizlenir. Anahtarın adı değerin sır olup olmadığını söylemez.
    - **PowerShell tırnağı (güvenlik 4):** PowerShell tipografik tek tırnakları da tırnak sayar; bunlardan birini taşıyan program yolu kanca komutuna yazılmaz.
    - **`CODEX_HOME` (güvenlik 5):** Bu bilgisayarın yol kurallarıyla mutlak olmayan bir `CODEX_HOME` (göreli yol, ağ yolu, Windows'ta sürücü harfi olmayan yol) kurulumu durdurur (`setup.blocked.agentHome`).
    - **Codex'in kabuğu (güvenlik 6):** Codex kancayı Windows dışında `$SHELL -lc` ile koşar. Kabuk `sh`, `bash`, `zsh`, `dash` ya da `ksh` değilse plan uyarı taşır (`setup.warn.shell`). Kalan risk: oturum açma kabuğunun profili standart çıktıya bir şey basarsa Codex bunu kancanın cevabı sayabilir. Windows'ta `cmd.exe /C` da kişinin AutoRun komutunu koşar (`/D` verilmez). İletici kendisi hiçbir şey basmaz; profilin bastığını Seyir engelleyemez. CNL-CODEX'te elle denenir.
    - **Bağlantı olan ayar dosyası:** Codex'in `hooks.json` ya da `config.toml` dosyası, Gemini'nin `settings.json` dosyası bir bağlantıysa (sembolik bağlantı, junction) yerine yazılmaz; plan durur.
    - **Codex'in MCP tablosu:** Seviye 2 durduğunda dosya sunucunun adını herhangi bir biçimde zaten taşıyorsa elle eklenecek parça verilmez. Parça bütün bir `[mcp_servers.<ad>]` tablosudur; eklenirse sunucu iki kez tanımlanır ve Codex dosyayı okumaz.
    - **Ajan başına biçim bekçisi:** Başka bir ajanın içe aktarılan kayıtları yalnız o ajanın kanalında sayılır. Canlı okunan oturum dosyasının satırlarının beşte birinden fazlası tanınmazsa o dosyadan olay gönderilmez ve kullanım "bilinmiyor" kalır (madde 1). `doctor` başka bir ajanın kanalını ajanın adıyla yazar ("Codex CLI · hooks") ve ajanların sürümlerini verir.
    - **Gemini'nin geri sarılan sohbeti:** İçe aktarıldıktan sonra değişen sohbet dosyasında daha önce gönderilen olaylar yerleriyle değil türleri ve kimlikleriyle tanınır (istek ya da araç çağrısı kimliği; oturum başlangıcı bir kez; kimliği olmayan için zaman). Yerle saymak geri sarmadan sonraki iletileri kaybediyordu (ek 10).
    - **Seviye ve emniyet kemeri istekleri:** Çekirdeğin şeması ajan adı bilmez (İ-10). Seviye 3'ü, durum satırını ve emniyet kemerini motor bağdaştırıcının yeteneklerine bakarak reddeder (`422 invalid-request`).
    - **İki ajan bir arada (docs/16 §6):**
      - Bir projede birden çok ajan çalışıyorsa haritada ısınan her öğe ona dokunan ajanların işaretini taşır (`NodeHeat.agents`). İşaret şekil ve addır, yalnız renk değildir; haritanın açıklama satırı çalışan ajanları sayar.
      - Günlük rapor, o gün birden çok ajan çalıştıysa "Ajanlara göre kullanım" bölümünü taşır. `GET /api/v1/usage` `by=agent` alır.
    - **Arayüzün yeni durumları:**
      - Bağlı ama henüz olay göndermemiş ajan için "henüz olay göndermedi".
      - Kayıtları tanınmamaya başlayan ajan için "güncellenmiş olabilir".
      - Kullanım kanalı kurulu ama kullanımı gelmemiş ajan için "henüz kullanım bilgisi göndermedi".
      - Gemini'nin geçmişi "Son 30 gün" diye yazar (`historyDays`), çünkü Gemini 30 günden eski oturumlarını kendisi siler.
    - **Kalan sınırlar (ILERLEME §7):**
      - Gemini kancayı temizlenmiş bir ortamda koşar (docs/16 §4). `SEYIR_HOME` ileticiye geçmez; iletici varsayılan klasördeki motoru arar. Seyir başka bir klasörle çalışıyorsa Gemini'nin kancaları ona ulaşmaz.
      - Sözleşme yalnız `CLAUDE.md` ya da `AGENTS.md`'ye yazılır (karar 0028 madde 23). `GEMINI.md`'ye yazılmaz, araç adlarının öneki istemciye göre değişmez (docs/12 §8'den sapma).
      - Arayüzde Claude Code'un kurulumuna özgü iki kural kalır: sınama adımının nedenleri ve sihirbazın ilk adımı.
    - **Sınama:** GUV-YOL `packages/adapters/src/codex/private.test.ts`, `packages/adapters/src/gemini-cli/private.test.ts`, `packages/engine/test/map-roots.test.ts`; ENT-KURULUM ve ENT-BAGDASTIRICI `packages/adapters/src/*/setup.test.ts`, `packages/engine/test/setup-agents.test.ts`; ENT-ALICI `packages/engine/test/ingest-agents.test.ts`, `apps/cli/test/hook.test.ts`; BRM-KAYIT `packages/engine/test/import-history.test.ts`; ENT-AKIS `packages/engine/test/heat.test.ts`; arayüz `apps/web/e2e/ajanlar.spec.ts`, `apps/web/e2e/harita.spec.ts`.