# 18 · Yerel API

Motorun sunduğu HTTP ve WebSocket yüzü. Kullananlar: Atölye, mod, CLI ve (alıcı uçları) ajanlar. Hepsi aynı porttadır (varsayılan 47318) ve yalnız `127.0.0.1` üzerinde dinlenir.

## 1. Genel kurallar

- **Kimlik:** her istek `Authorization: Bearer <belirteç>` taşır. Tarayıcıdaki Atölye belirteci, motorun açtığı ilk adresle alır: `seyir start` tarayıcıyı `http://127.0.0.1:47318/#/auth?t=<tek kullanımlık kod>` ile açar; kod bir kez belirtece çevrilir ve belirteç `sessionStorage` içinde tutulur. Elle açılan sekme, `seyir status` çıktısındaki bağlantıyı kullanır. Kodu CLI belirteçle `POST /api/v1/auth/code` ucundan alır (`{ code, expiresAt }`); Atölye onu belirteçsiz `POST /api/v1/auth/exchange` ucuna `{ "code": "…" }` olarak gönderir ve `{ token }` alır. Kod 5 dakika geçerlidir ve bir kez kullanılır; yanlış, kullanılmış ya da süresi geçmiş kod `401` alır.
- **Köken:** `Host` yalnız `127.0.0.1:<port>` ya da `localhost:<port>`; `Origin` varsa aynı olmalı. Değilse `403` (docs/20 §3).
- **Biçim:** JSON; zamanlar epoch ms; kimlikler dizgi. Hatalar `application/problem+json` (`code`, `title`, `detail`; kodlar docs/04 §9).
- **Sürüm:** yol öneki `/api/v1`. Alıcı uçları (`/ingest`, `/guard`) ve `/mcp` sürümsüzdür; biçimlerini ajan belirler.
- **Dil:** `Accept-Language` ya da `?lang=`; motorun ürettiği cümleler bu dilde döner. `?voice=simple|expert`.
- **Sayfalama:** `?limit=` (en çok 500) ve `?before=<kimlik>` (ULID sıralı).
- Şemalar `zod` ile tanımlanır; arayüz tipleri aynı şemalardan türetilir (elle yazılmış ikinci tip kümesi yok).

## 2. Alıcı uçları

Ajanların yazdığı uçlar. Hepsi hemen cevap verir ve gövdeyi olay hattına bırakır (docs/05 §6).

| Uç | Kim çağırır | Cevap |
| --- | --- | --- |
| `POST /ingest/claude-code/hooks` | Claude Code HTTP kancası | `204`, her koşulda (belirteç yanlışsa `401`) |
| `POST /ingest/otlp/v1/logs` | OpenTelemetry dışa aktarıcı | `200` ve `{}` (OTLP başarı cevabı) |
| `POST /ingest/otlp/v1/metrics` | aynı | `200` ve `{}`; gövde işlenmez |
| `POST /ingest/<ajan>/hooks` | `seyir hook <ajan>` iletici | `204` |
| `POST /ingest/gemini-cli/otlp/v1/logs` | Gemini CLI telemetrisi (karar 0032 madde 3) | `200` ve `{}` |
| `POST /ingest/gemini-cli/otlp/v1/metrics`, `/v1/traces` | aynı | `200` ve `{}`; gövde işlenmez |
| `POST /ingest/claude-code/statusline` | `seyir statusline` sarmalayıcı | `204` |
| `POST /guard/claude-code/pre-tool-use` | Koruma kancası (yalnız açıksa) | Eşleşme yoksa `204`; varsa `200` ve karar gövdesi (docs/15 §2). Motor 1,5 saniyede karar veremezse, gövde bozuksa ya da iç hata olursa yine `204`; `allow` hiç dönmez (karar 0031 madde 4) |
| `POST /guard/claude-code/user-prompt-submit` | Bütçe freni (yalnız açıksa) | aynı; karar gövdesi `{ decision: "block", reason }` (`GuardPromptReply`) |
| `POST /mcp` | MCP istemcileri | docs/12 |

Gövde sınırı 2 MiB; `Content-Type: application/json` zorunlu.

## 3. Oturumlar ve projeler

| Uç | Döner |
| --- | --- |
| `GET /api/v1/health` | Sürüm, çalışma süresi, kanal başına son olay zamanı, kuyruk uzunluğu ve atılan olaylar, depo boyutu, biçim bekçisi (kanal başına oran, tanınmayan adlar, eksik alanlar), ajan sürümü (karar 0011) |
| `GET /api/v1/projects` | Projeler: ad, kök, son etkinlik, açık oturum sayısı, karne özeti |
| `GET /api/v1/projects/:id` | Proje ayrıntısı: yığın, bağlantı seviyesi (`connection`: projede görülen her ajan ve seviyesi; seviye ajanın ayar dosyasınındır, karar 0017), etkin plan özeti |
| `GET /api/v1/projects/:id/sessions` | Oturum özetleri (docs/07 §1) |
| `GET /api/v1/sessions/:id` | Tek oturum özeti |
| `GET /api/v1/sessions/:id/feed` | Anlatım satırları, tura göre gruplanmış (docs/08 §5); sayfalı |
| `GET /api/v1/sessions/:id/events` | Ham olaylar (Uzman kip); sayfalı; `?kind=` süzgeci |
| `GET /api/v1/sessions/:id/summary` | Oturum özeti metni (docs/07 §6) |
| `GET /api/v1/sessions/:id/pace` | Oturumun hızı (son 10 dakikanın etkin dakikası başına belirteç, fiyat biliniyorsa saatte dolar) ve bağlam tahmini (docs/09 §6, karar 0019) |
| `GET /api/v1/projects/:id/usage?from=&to=&by=day\|model\|session\|agent` | Kullanım toplamları; `agent` her ajanı ayrı satırda verir, toplam hepsinin (docs/16 §6) |
| `GET /api/v1/limits` | Sınır pencereleri: son ölçüm, tahmin (docs/09 §5), kaynak kanal |
| `GET /api/v1/projects/:id/plan` | Etkin plan, ilerleme, proje tahmini |
| `GET /api/v1/projects/:id/accuracy` | Tahminler ne kadar tuttu: adım tahminleri (proje) ve sınır tahminleri (hesap) için sonuçlanan sayısı, tipik sapma, aralıkta kalan pay, aralık çok dar mı (docs/09 §9, karar 0019). Önce biten adımların tahminlerini sonuçlandırır |
| `GET /api/v1/projects/:id/alerts` | Açık uyarılar |
| `POST /api/v1/alerts/:id/dismiss` | Uyarıyı kapatır |
| `POST /api/v1/demo` | Kayıtlı akışı yeni bir oturum kimliğiyle motorun alım yolundan oynatır; `201` ve `{ sessionId, projectId }` (docs/17 §6) |

Akış sayfası turlardan oluşur: sayfa başına 20 tur (`?limit=` 1–200), turlar eskiden yeniye. "Şu an" kartı (`now`) yalnız en yeni sayfayla gelir. Uyarı kimliği `<oturum>:<kural>:<sıra>` biçimindedir (karar 0016). Plan, proje ve sınır uçları tahmini hesaplarken saklanacak tahmini de yazar (karar 0019, madde 43).

## 4. Harita ve sağlık

| Uç | Döner |
| --- | --- |
| `GET /api/v1/projects/:id/map` | Harita özeti: yığın, katmanlar, sayılar, kapsam beyanı, sürüm |
| `GET /api/v1/projects/:id/map/nodes?layer=&kind=&q=` | Öğeler; sayfalı |
| `GET /api/v1/projects/:id/map/nodes/:nodeId` | Öğe ayrıntısı, kenarları, bulguları, ısısı |
| `GET /api/v1/projects/:id/map/lens/:lens` | Merceğe özgü görünüm (docs/10 §12) |
| `GET /api/v1/projects/:id/map/impact?path=` | Etki |
| `GET /api/v1/projects/:id/map/heat?session=` | Öğe ve katman ısıları (docs/10 §11). `session` verilirse o oturumun iz haritası: dokunduğu öğeler, okuma ve yazma sayılarıyla; oturum bitince de saklanır. Bilinmeyen ya da başka projenin oturumu `404`, `detail: session` |
| `POST /api/v1/projects/:id/scan` | Yeniden tarama başlatır; ilerleme WebSocket'ten. Kök koruması klasörü reddediyorsa `409 conflict`, `detail: root-refused` |
| `GET /api/v1/projects/:id/file?path=&from=&to=` | Salt okunur dosya içeriği (satır aralığı). Yol kök dışındaysa ya da bağlantı köke dışarı çıkıyorsa `403 outside-project` (`detail`: `path`, `link`); hassas, ikili ya da çok büyük dosyada `403 file-hidden` (`detail`: `sensitive`, `binary`, `large`); haritada olmayan dosyada `404`. Örnek `.env` dosyası (`.env.example` ailesi) yalnız adlarıyla gelir: her değer `«gizli»` olur (karar 0022) |
| `GET /api/v1/projects/:id/diff?session=&path=` | Oturumun yazdığı dosyaların farkı: dosyanın son işlemedeki (`HEAD`) hâli ile diskteki hâli, satır satır. "Önce" tarafı git'in nesne deposundan yalnız `git cat-file` ile okunur; iki taraf da dosya ucunun korumalarından ve sır süzgecinden geçer. Git, depo ya da işleme yoksa `base: none` döner ve fark gösterilmez. `path` tek dosyayı ister. Bu uç kontrol noktası almaz: `from=&to=` parametreleri `422 invalid-request`, `detail: from` alır (karar 0024). İki noktanın farkı A11'den beri kendi ucundadır: `…/checkpoints/:from/diff/:to` (§6) |
| `GET /api/v1/projects/:id/db` | Veritabanı merceği (karar 0044): proje kökü altındaki SQLite dosyaları (`DbFiles`), yol sırasıyla, en çok 50. Dosya adıyla ve ilk baytlarıyla tanınır. Bağlantıdan geçilmez. Hassas yollara ve `node_modules`, `.git`, derleme klasörlerine girilmez. Sır deposu gibi okunan dosyalar (tarayıcı çerezleri ve anahtarları, `credentials.db`, adında `secret` ya da `token` geçenler) listelenmez. Arama 6 klasör derinliğinde ve 20.000 girdide durur; sınıra varılırsa `truncated` |
| `GET /api/v1/projects/:id/db/sqlite/tables?path=` | Bir dosyanın tabloları ve görünümleri (`DbTables`), en çok 200. Her birinin sütunlarını verir, tabloların satır sayısını da. Görünümler çalıştırılmaz ve sayılmaz. Sanal tablolar, gölge tabloları ve üretilen sütunlar listelenmez. Sır tutabilecek sütun `hidden` işaretlidir: adı sır gibi okunan sütun (`password`, `token`, `secret`, `hash`, `api_key`, `session_id` …), ya da adı sır deposu gibi okunan bir tabloda (`sessions`, `*_token`, `cookies` …) sayı tutmayan sütun |
| `GET /api/v1/projects/:id/db/sqlite/rows?path=&table=&offset=&limit=` | Bir tablonun bir sayfa satırı (`DbRows`). `limit` 1–100, varsayılan 50. Her hücre türüyle gelir: `null`, `num`, `blob` (yalnız boyu), `hidden` (sır tutabilecek sütun ya da sır deposu tablosundaki metin; değeri hiç okunmaz) ya da `text`. `text` önce sır süzgecinden geçer, denetim karakterleri atılır, sonra 400 karakterde kesilir; `redacted` ve `cut` işaretleriyle döner. Tablo adı dosyanın kendi listesinden seçilir; listede yoksa `404`, `detail: table`. Görünümün satırları okunmaz: `403 file-hidden`, `detail: view`. Yol ve dosya hataları üç uçta da aynıdır: yol kök dışındaysa, bağlantıdan geçiyorsa ya da dosyanın ikinci adı varsa (sabit bağ) `403 outside-project` (`detail`: `path`, `link`); hassas ya da sır deposu adlı yolda, ya da 512 MB'tan büyük dosyada `403 file-hidden` (`detail`: `sensitive`, `large`); SQLite dosyası değilse ya da açılamıyorsa `404`, `detail: database`. Dosya salt okunur ve değişmez (`immutable`) kipte açılır: kilit alınmaz, yanına `-wal` ya da `-shm` yazılmaz, her yazma reddedilir. Bir yetkilendirici yalnız merceğin kendi sorgularını çalıştırır; `ATTACH`, özyineleme, başka işlev ve pragma reddedilir. Node 24.10 öncesinde dosya açılmaz |
| `GET /api/v1/projects/:id/scorecard` | Karne (docs/11 §4): sekiz kategori puanı, 36 ölçütün durumu ve son 100 noktalık geçmiş |
| `GET /api/v1/projects/:id/findings?state=&rule=&kind=` | Bulgular; en ciddi önce. Proje başına en çok 2.000; fazlasında `truncated` |
| `POST /api/v1/findings/:id/dismiss` | `{ reason }` (1–500 karakter) → gerekçeyle kapatır. Önlem bulgusu `409` alır |
| `POST /api/v1/findings/:id/reopen` | Kapatmayı geri alır (karar 0025) |
| `POST /api/v1/projects/:id/findings/sent` | `{ ids }` (1–5) → bulgulara "gönderildi" yazar (karar 0025) |
| `POST /api/v1/projects/:id/tasks/draft` | `{ ids, lang? }` (1–5 bulgu) → görev metni ve ajanın istem kutusu bağlantısının öneki; bir şey göndermez |

Bulgu kimliği proje içinde tekildir. Proje genelindeki bir bulgunun kimliği (`KR-T3:project`) iki projede birden bulunabilir; o zaman `dismiss` ve `reopen` `?project=` ister, verilmezse `422 invalid-request`, `detail: project` döner.

Harita yoksa öğe listesi, öğe ayrıntısı, mercek, etki, ısı, dosya ve fark uçları `409 conflict` döner, `detail: map-not-ready`. Özet ucu haritasız da cevap verir: tarama sürüyor mu, düştü mü (karar 0021). Veritabanı uçlarına yalnız proje kökü gerekir; bunlar tarama bitmeden de cevap verir.

Kök koruması bir projenin klasörünü reddediyorsa (docs/10 §2) özet `refused` alanını taşır: `remote` (ağ ya da aygıt yolu) ya da `broad` (proje olamayacak kadar geniş klasör). Böyle bir projede harita hiç kurulmaz: öbür harita uçları `409 map-not-ready`, tarama ucu `409 root-refused` döner (karar 0022).

## 5. Canlı akış

`GET /api/v1/stream` (WebSocket). İlk ileti kimlik doğrulamadır: `{ "type": "auth", "token": "…" }`; 2 saniyede gelmezse bağlantı kapanır. Sonra istemci abone olur: `{ "type": "subscribe", "projects": ["…"], "lang": "tr", "voice": "simple" }`. `projects` verilmezse bütün projeler izlenir; yeni `subscribe` öncekinin yerine geçer. `lang` ve `voice`, `feed.appended` satırlarının dilini ve sesini seçer; verilmezse motorun varsayılanı geçer.

Kapanış kodları: `4401` belirteç yok, geç ya da yanlış; `4400` JSON olmayan, bilinmeyen ya da ikili ileti; `1009` 16 KiB'tan uzun ileti; `1013` istemci iletileri okuyamayacak kadar yavaş; `1001` motor duruyor. Yükseltme isteği `Host` ya da `Origin` yerel değilse `403`, istemci sınırı (32) doluysa `503` alır.

Sunucudan gelen iletiler:

| `type` | Yük | Ne zaman |
| --- | --- | --- |
| `subscribed` | İzlenen proje kimlikleri (yoksa hepsi) | `subscribe` iletisinin cevabı; iletiler bundan sonra akar |
| `session.updated` | Oturum özeti (tamamı) | Durum, şu anki adım, kullanım ya da alt ajan değişince; oturum başına saniyede en çok 10 |
| `feed.appended` | Değişen turların tamamı ve "şu an" kartı, istemcinin dilinde | Her araç başlangıcı ve bitişi |
| `plan.updated` | Plan, ilerleme, tahmin | Adım durumu değişince; tahmin en çok 30 saniyede bir |
| `limits.updated` | Sınır pencereleri ve tahmin | Yeni ölçümde; saniyede en çok 1 (fazlası birleştirilir); hesaba ait olduğu için her aboneye |
| `alert.raised`, `alert.cleared` | Uyarı; `alert.raised` ayrıca `notify` taşır: `loud` (ilk açılış, yeni riskli komut), `silent` (yineleme), `none` (yalnız sayaç) | docs/09 §8 |
| `map.changed` | Eklenen, değişen, silinen öğe kimlikleri; yeni sürüm. 2.000 kimliği aşarsa boş listeler ve `truncated: true`: istemci haritayı yeniden ister | Artımlı tarama sonrası |
| `heat` | Öğe ve katman ısıları, en sıcağı önce (en çok 500 öğe; fazlası `truncated: true`) | Proje başına saniyede en çok 2; son ısı sönünce bir kez boş ileti |
| `scan.progress` | Taranan ve toplam dosya | Tam tarama sırasında; özetin `scanning` alanı harita ya da `scan.failed` gönderilmeden kapanır |
| `scan.failed` | Proje kimliği | Tarama düşünce; eski harita yerinde kalır (karar 0021) |
| `findings.changed` | Proje kimliği | Bulgu denetimi bulguları ve karneyi yazınca (taramadan yaklaşık 1 sn sonra); arayüz bulguları, karneyi, mercekleri ve öğe ayrıntısını yeniden okur (karar 0026) |
| `task.updated` | Görev kuyruğu öğesi | Durum değişince |
| `question` | Ajanın sorusu (docs/12 §3) | `ask_user` çağrısında |

Kurallar: ileti sırası oturum içinde korunur; istemci koparsa yeniden bağlanınca ilgili `GET` uçlarından tam durumu çeker (ileti kaçırma telafisi yoktur, durum her zaman yeniden okunabilir).

## 6. Yazan uçlar

| Uç | Ne yapar |
| --- | --- |
| `GET /api/v1/agents` | Bağdaştırıcısı olan her ajanın adı ve yetenekleri, sonda yalnız MCP konuşan araç (`unknown`, adsız, yalnız `mcp`) (`AgentList`, karar 0032 ek 12). Arayüz rozetleri, yetenek tablosunu ve "bu ajan bunu vermiyor" satırlarını buradan çizer |
| `GET /api/v1/setup` | Algılanan ajanlar, her birinin bağlantı seviyesi ve kanal durumu |
| `POST /api/v1/setup/plan` | `{ agent, level, statusLine? }` → yazılacak değişiklikler (fark, özet ve elle yapılacaklar `after`); **yazmaz**. Codex ve Gemini için yalnız seviye 1–2, durum satırı yok (karar 0032 ek 11) |
| `POST /api/v1/setup/apply` | `{ planId }` → uygular; plan 5 dakika geçerlidir ve hedef dosya o arada değiştiyse `409` |
| `POST /api/v1/setup/undo` | `{ agent }` → geri alma planı; uygulama yine `apply` ile |
| `POST /api/v1/engine/stop` | Önce `202 { stopping: true }`, sonra motor kapanır; `seyir stop` bunu kullanır (karar 0009) |
| `POST /api/v1/import` | `{ dir? }` (mutlak yol) → ajan kayıtlarını motorun içinde içe aktarır, özeti döner; aynı anda ikincisi `409` (`detail: import`) |
| `GET /api/v1/projects/:id/tasks` · `POST …/tasks` · `POST /api/v1/tasks/:id/cancel` · `POST /api/v1/tasks/:id/sent` | Görev kuyruğu. `POST …/tasks` ya kişinin metnini (`{ text }`) ya da bulguları (`{ findingIds, lang? }`) alır, `201` döner; `sent` kişinin görevi kendisinin gönderdiğini yazar (`{ via: vscode | clipboard }`); artık `queued` olmayan görev `409` (karar 0028) |
| `GET /api/v1/projects/:id/questions` · `POST /api/v1/questions/:id/answer` | Ajanın bekleyen soruları ve cevap; bilinmeyen ya da cevabı okunmuş soru `404` |
| `POST /api/v1/projects/:id/contract/plan` · `POST …/contract/undo` | İzlenebilirlik sözleşmesini ekleme ya da kaldırma planı; uygulama `setup/apply` ile (docs/12 §6, karar 0028) |
| `GET /api/v1/projects/:id/checkpoints` · `POST …/checkpoints` | Kontrol noktaları; A8'de yalnız okuma, elle alma A10'da (`CheckpointBody`, `by: person`) |
| `GET /api/v1/projects/:id/checkpoints/:cid/shots` · `GET …/shots/:name` | Noktanın ekran görüntüleri (`CheckpointShots`: `pending`, `done`, `none` ve gerekçesi) ve tek görüntü (`image/png`, ad `SHOT_NAME` kalıbında) (karar 0030) |
| `GET /api/v1/projects/:id/preview/timeline` | Görsel zaman tüneli: her nokta, o ana kadar biten adım, önceki noktadan beri yazılan dosyalar (`Timeline`) |
| `GET /api/v1/projects/:id/journey` · `GET …/journey/frames/:frame` · `GET …/journey/shot?path=` | Yolculuk (karar 0045): tur sonlarında çekilen kareler ve projenin testlerinin bıraktığı ekran görüntüleri, eskiden yeniye; kare çekiliyor mu, çekilmiyorsa neden (`Journey`: `taking` `on`, `no-app`, `no-browser`). Görüntüler 200 ile sınırlıdır, fazlası `shotsTruncated` ile bildirilir. Kare yalnız dizinin listelediği kimlikle (`image/png`) verilir. Ekran görüntüsü yalnız korumadan geçerse verilir ve ilk baytlarının söylediği türle döner (`image/png`, `image/jpeg`, `image/webp`; `nosniff`). Kök dışı yol ya da bağ `403 outside-project` (`detail: path`, `link`) alır. Hassas yol `403 file-hidden` (`sensitive`), 10 MB üstü dosya `403 file-hidden` (`large`), ekran görüntüsü olmayan dosya `404` (`image`) döner. Görüntü listesi proje başına 30 sn tutulur. Uçlar taramadan önce de cevap verir. |
| `POST /mcp` | MCP sunucusu (docs/12 §1); öteki yöntemler `405`, gövde en çok 512 KiB |
| `GET /api/v1/projects/:id/preview` · `POST …/preview/start` · `POST …/preview/stop` · `PUT …/preview/pages` | Önizleme durumu, adaylar ve tek kullanımlık başlatma kodu (`PreviewStatus`); başlatma ya da çalışan bir porta katılma (`PreviewStartBody`; dolu port `409 port-busy`); durdurma; çekilecek sayfalar (docs/14, karar 0030) |
| `POST /api/v1/projects/:id/preview/request` | API deneme alanı isteği: yalnız yol, yalnız çalışan sunucunun `127.0.0.1` portuna; `GET` dışı her istekte `confirm: true` (yoksa `422 confirm`); cevap 100 KB, süzülmüş, saklanmaz (`TryRequest`, `TryResponse`) |
| `GET /api/v1/projects/:id/checkpoints/:cid` | Noktanın ayrıntısı: git başvurusu, karne, harita özeti, kullanım (`CheckpointDetail`, karar 0031 madde 11–12). Kimlik biçimine uymayan nokta `422 invalid-request` (`detail: checkpoint`), bilinmeyen proje ya da nokta `404` |
| `GET /api/v1/projects/:id/checkpoints/:from/diff/:to` | İki nokta arasındaki dosyalar (`CheckpointDiff`, en çok 500) ve geri dönüş isteği; `?path=` tek dosyanın farkı (`DiffFile`); Seyir geri almaz (karar 0031 madde 15). Kimlik biçimine uymayan nokta `422` (`detail: checkpoint`), bilinmeyen proje ya da nokta `404`. `?path=` ile: yol kök dışındaysa `403 outside-project` (`detail: path`), iki noktada da yoksa `404` (`detail: path`), noktaların git kaydı okunamıyorsa `409 conflict` (`detail`: `no-git`, `refused`, `failed`) |
| `POST /api/v1/projects/:id/reports` · `POST /api/v1/reports` | `{ kind, format, expert?, sessionId?, day?, lang? }` (`ReportRequest`) → rapor dosyasının kendisi (`Content-Disposition: attachment`); oturum ve proje raporu projenin ucundan, gün raporu ikinciden; proje raporu yalnız HTML (`422 format`); motor dosyayı hiçbir yere yazmaz (karar 0031 madde 16). `422 invalid-request` ayrıntıları: `kind` (gün raporu proje ucundan ya da öteki raporlar gün ucundan istendi), `format`, `session` (oturum raporu oturumsuz ya da projede olmayan bir oturumla), `day` (takvimde olmayan gün). Bilinmeyen proje `404` |
| `GET /api/v1/guard` · `POST /api/v1/guard/allow` | Koruma düzeyleri, kancaların durumu ve bu çalışmadaki izinler (`GuardState`); "bu komuta bu oturumda izin ver" (`GuardAllowBody`, bellekte) (karar 0031 madde 8) |
| `POST /api/v1/setup/guard/plan` | `{ agent, on }` (`GuardSetupRequest`) → koruma kancalarını kurma ya da kaldırma planı; uygulama `setup/apply` ile (karar 0031 madde 3) |
| `GET /api/v1/budget?session=&project=` · `POST /api/v1/budget/continue` | Bütçe eşiklerinin durumu (`BudgetStatus`); "bu kez devam": oturumun sınırları ilk sınırın %20'si kadar artar (`BudgetContinueBody`); bilinmeyen oturum `404` (`detail: session`) (karar 0031 madde 10) |
| `GET /api/v1/settings` · `PATCH /api/v1/settings` | Ayarlar (dil, kip, eşikler, koruma düzeyleri, dış istekler, saklama). Dış isteklerden yazılabilen tek anahtar `outbound.advisories` (güvenlik açığı sorgusu, varsayılan `false`); öteki dış istek anahtarları `false` okunur, yazılmaya çalışılırsa `422` (karar 0025). A11'den beri `guard` (kural başına düzey, E-08 dalları), `budget` (eşik listesi, bütün olarak) ve `checkpoints.auto` da yazılır; boş yama `422` (karar 0031 madde 1) |
| `POST /api/v1/data/export` | `{ project? }` (`DataExportRequest`, en çok 1 KiB) → kaydedilen veri dosya olarak (`Content-Disposition: attachment`, `Cache-Control: no-store`); motor dosyayı hiçbir yere yazmaz; bilinmeyen proje `404`. Silen HTTP ucu yoktur: silme `seyir data delete` ile, motor dururken ve onayla yapılır (docs/20 §5, karar 0034) |
| `POST /api/v1/mod/tick` | Mod: ölçüm gönderir, bant özetini alır (docs/13 §4) |
| `POST /api/v1/mod/guard` | Mod (seviye 3): bir çağrı için koruma sorusu (`ModGuardRequest` → `ModGuardReply`); eşleşme yoksa boş cevap (karar 0031 madde 9) |

Kurulum uçlarının şemaları `packages/core/src/api/setup.ts` içindedir. `plan` ve `undo` cevabı: `planId` ve `expiresAt` (yalnız yazılacak bir şey varsa), `changes[]` (`file`, sırları gizlenmiş birleşik `diff`, `created`), `summary[]` ve `warnings[]` (`key`, `params`, istenen dilde `text`), dosya yazılamayacak durumdaysa `blocked`. `apply` cevabı `{ agent, kind, file, backup?, changeId }`; bilinmeyen, kullanılmış ya da süresi geçmiş plan `409` (`detail: plan`), plandan sonra değişmiş dosya `409` (`detail: changed`), yazılamayan dosya `503` alır. Seviye 2 A8'de açıldı (karar 0028). Seviye 3 A9'da açıldı (karar 0029 madde 26–36): plan `commands[]` (kabuksuz çalışacak `argv`, okunacak `text`, `note`, girdiden okunan değerlerin adları `stdin`) ve `commandsBy` (`engine` ya da `person`) taşır; `apply` cevabı çalışan komutları `commands[]` (`argv`, `ok`) ve komutlardan önce alınan yedekleri `backups[]` ile döner. Başarısız bir komut `503` alır, `detail: command:<sıra>` (yedek alındıysa sonuna `:backup` eklenir); bu motorun daha önce yaptığı bir adım yeniden çalışıp başarısız olursa `ok: false` yazılır ve koşu sürer. Mod uç `POST /api/v1/mod/tick` (gövde `ModTickBody` en çok 16 KiB, cevap `ModTickReply`, `packages/core/src/api/mod.ts`).

Yazan her uç kullanıcı eylemiyle tetiklenir; motor kendi başına hiçbirini çağırmaz. `setup/apply` ve `preview/start` uçları ek olarak kısa ömürlü bir onay kodu ister (planın `planId` değeri ya da tek kullanımlık başlatma kodu). Veri silme HTTP'den yapılmaz; komut satırı önce neyin gideceğini söyler ve sorar (karar 0034).

## 7. Durağan dosyalar

`GET /`, `/favicon.svg` ve `/assets/*`: derlenmiş Atölye. Bu yanıtlar belirteç istemez (uygulama kabuğu sır içermez) ama `Host` denetiminden geçer; `Content-Security-Policy` başlığı taşır: `default-src 'self'; frame-src http://127.0.0.1:* http://localhost:*; connect-src 'self' ws://127.0.0.1:*; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`. Son yönerge, başka bir sayfanın Atölye'yi çerçeve içine almasını engeller. Politika `unsafe-eval` içermez. Bu yüzden Atölye ilk iş olarak `@seyir/core/no-eval` girişini yükler; zod ayrıştırıcıları derlemeden çalışır (karar 0016). Her cevap `X-Content-Type-Options: nosniff` ve `Referrer-Policy: no-referrer` taşır. Kök dışına çıkan yol (`..`, kodlanmış eğik çizgi, simgesel bağ) `404` alır.

## 8. Testler

| Kimlik | Kapsam |
| --- | --- |
| ENT-API | Her uç için şema uyumu (istek ve cevap), sayfalama, dil ve kip parametreleri, hata kodları |
| ENT-AKIS | Kimlik doğrulama süresi, abonelik, ileti hızı sınırı ve birleştirme, yeniden bağlanma |
| ENT-ALICI | docs/06 §10 |
| GUV-YEREL | Belirteçsiz ve yanlış belirteçli istek; yabancı `Host` ve `Origin`; tek kullanımlık kodun ikinci kullanımı; onay kodu olmadan yazan uç |
| GUV-YOL | `file` ve `diff` uçlarında kök dışı yol (`..`, mutlak yol, simgesel bağ, Windows sürücü harfi ve UNC yolu) ve hassas dosya |
