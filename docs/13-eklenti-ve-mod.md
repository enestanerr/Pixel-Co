# 13 · Claude Code eklentisi ve mod

Seyir'in Claude Code'un **içindeki** yüzü. Eklenti dört şeyi tek kurulumda getirir: izleme kancaları, MCP kaydı, beceriler ve mod. Mod, Claude Code'un kendi sürecinde çalışan ve arayüze çizebilen koddur; kullanıcı pencere değiştirmeden durumu görür.

Kaynak: R-10…R-13, R-16. Modlar yenidir: terminalde v2.1.287, masaüstü uygulamasında 2.1.286, VS Code panelinde çizim için uzantı 2.1.299 gerekir. Belgenin kendi uyarısı: tam başvuru, o sürümün yazdığı TypeScript bildirimleridir ve olaylar ile yöntemler sürümler arasında değişebilir. **A9'a başlarken ilk iş bu bildirimleri üretip okumaktır** (§9).

## 1. Eklentinin yapısı

```text
plugin/
├── .claude-plugin/
│   └── plugin.json            # ad, sürüm, açıklama, userConfig
├── hooks/
│   ├── hooks.json             # "modules": ["./register.js"] ve HTTP kancalar ("hooks")
│   └── register.js            # mod: derlenmiş tek ES modülü (kaynağı plugin/src/, node tools/build-plugin.ts)
├── .mcp.json                  # seyir MCP sunucusu (http)
├── skills/
│   ├── seyir-plan/SKILL.md        # planı adımlara böl ve bildir
│   ├── seyir-eksikler/SKILL.md    # en önemli eksikleri kapat
│   └── seyir-izlenebilir/SKILL.md # projeye plan dosyası ve sözleşme ekle
├── src/                       # modun TypeScript kaynağı
├── test/                      # claude plugin test dosyaları (*.test.tsx, CNL-MOD)
└── README.md
```

`hooks/hooks.json`, hem modun giriş noktasını hem ayar kancalarını taşır:

```json
{
  "description": "Seyir: sends lifecycle events to the local Seyir engine and draws the status band.",
  "modules": ["./register.js"],
  "hooks": {
    "PreToolUse": [
      { "matcher": "*", "hooks": [ { "type": "http", "url": "http://127.0.0.1:${user_config.port}/ingest/claude-code/hooks", "timeout": 2, "headers": { "Authorization": "Bearer ${user_config.token}" } } ] }
    ]
  }
}
```

Aynı işleyici docs/06 §2.3'teki her olay için yinelenir. `userConfig` dört değer ister: `port` (varsayılan 47318), `token` (`sensitive: true`; güvenli depoda saklanır), `autoDeliver` (görevleri kendiliğinden ilet, varsayılan kapalı) ve `openOnUrgent` (acil uyarıda panoyu aç, varsayılan açık). `claude plugin install` değer sormaz; değerler `--config ANAHTAR=DEĞER` ile verilir ya da ilk açılıştaki pencerede girilir. `seyir setup --level 3` kurulumu bu değerlerle yapar.

**Doğrula (A9):** `${user_config.*}` yer tutucusunun HTTP kancanın `url` ve `headers` alanlarında açıldığını; `.mcp.json` içinde açıldığını; eklenti kancalarıyla kullanıcı ayar dosyasındaki aynı kancaların iki kez çalışmadığını (çalışıyorsa tekilleştirme zaten korur, docs/05 §4). Eklentinin kancaları ve MCP girdisi adrese `?via=plugin` ekler; sihirbaz seviye 1 kancalarını ve `.claude.json` girdisini ancak motor bu trafiği son 10 dakikada gördükten sonra kaldırır, o zamana dek ikisi birlikte çalışır (karar 0029 madde 31). Bu üçü yalnız gerçek oturumda görülür; CNL-MOD'da bekliyor (karar 0029 madde 9).

## 2. Modun kısıtları

Belgelenmiş kurallar; tasarımı bunlar belirler.

- Mod bir ES modülüdür ve `register(on, options)` dışa aktarır; `options` `userConfig` değerleridir.
- **Node arayüzü yoktur:** `fs`, `http`, `setTimeout` yok. Dosya, süreç, ağ ve zamanlayıcı yalnız `$` üzerinden: `$.fs`, `$.process`, `$.http.fetch`, `$.clock`. Standart web arayüzleri (`URL`, `TextEncoder`, `crypto.subtle`) vardır.
- Bir kancanın kendi çalışma süresi olay başına en çok 10 saniyedir (`next` ve `$` çağrılarında beklenen süre sayılmaz).
- `$.ui.invalidate('ui.render')` görünen pano ve bant için saniyede en çok 30 kez yeniden çizer.
- `$.store` plugin başına 4 MiB JSON'dur ve makinedeki bütün oturumlarca paylaşılır.
- `claude plugin validate` modun kaynağını **okur**: hangi olayları dinlediğini ve hangi `$` çağrılarını yaptığını çıkarır. Bu yüzden derleme çıktısı küçültülmez ve `$.ad.yöntem(` çağrıları dolaylı yazılmaz (bir değişkene atanıp çağrılmaz).
- Mod kullanıcının yetkileriyle çalışır ve korumalı alanda değildir. Seyir'in modu yalnız şunlara dokunur: kendi motorunun yerel adresi ve `$.store`; kişi düğmeye basınca ya da `autoDeliver` açıksa `$.prompt.submit`; "Sor" düzeyindeki bir emniyet kemeri kuralı bir çağrıya uyunca `$.ui.ask` (§4). Motoru başlatmaz (karar 0029 madde 7). Bu liste README'de yazar ve `claude plugin validate` çıktısıyla karşılaştırılır.

Sonuç: mod **incedir**. Anlatım, tahmin ve harita motordadır; mod motordan hazır özeti alır ve çizer. Motor yoksa mod tek satırlık bir bilgi gösterir ve hiçbir şeyi engellemez (İ-06). Mod içindeki saf yardımcılar (`packages/core` içinden biçimlendirme) derlemede tek dosyaya gömülür.

## 3. Bant

Bant, istem kutusunun hemen üstündeki şerittir; her zaman vardır ve bütün modlar paylaşır. Claude Code bantta her eklentiye ayrı bir satır verir; Seyir yalnız kendi satırını döner (karar 0029 madde 2).

```text
● Testleri çalıştırıyor · Sınıyor   ▮▮▮▮▮▯▯▯▯ 5/14 · kalan ~1 sa 50 dk   sınır %62 → 40 dk   ⚠ 1   [ Atölye ]
```

| Parça | Kaynak | Yoksa |
| --- | --- | --- |
| Durum noktası ve cümle | Motorun oturum özeti (`current`, `state`, `phase`) | Modun kendi `tool.call` sayacından kısa yedek cümle |
| İlerleme ve kalan süre | Plan ve proje tahmini (docs/09 §4) | Gösterilmez |
| Sınır ve tahmin | `$.session.usage()` ve motorun sınır tahmini | "sınır: bilinmiyor" yerine hiç gösterilmez |
| Dikkat sayısı | Açık uyarılar (U-01…) | Gösterilmez |
| Atölye düğmesi | `Link`: `http://127.0.0.1:<port>/#/p/<proje>/atolye` (proje bilinmiyorsa ön sayfa); adreste kod ya da belirteç yoktur | Motor yoksa "Seyir çalışmıyor" ve nasıl başlatılacağı |

Kurallar:

- Yalnız her yüzeyde çizilebilen öğeler kullanılır: `Box`, `Text`, `Button`, `Link`. `Svg` yalnız masaüstünde, `Raster` ve `Image` yalnız terminalde vardır; bant bunlara dayanmaz.
- Genişlik `e.props.bodyColumns` değerine göre kısalır: dar alanda önce kalan süre, sonra ilerleme çubuğu, en son sınır düşer; cümle kalır. Hiçbir metin kesilmez, sığmayan parça alt satıra iner.
- İlerleme çubuğunun (9 hücre) bir hücresi ancak kendi payı tamamen bitince dolar; çubuk yalnız plan bitince tam görünür.
- Motordan gelen her metin çizilmeden önce denetim, yön ve görünmez karakterlerden temizlenir (karar 0029 madde 34).
- Renk temanın anahtarlarıyla verilir; durum yalnız renkle değil simgeyle de ayrışır (● çalışıyor, ◐ bekliyor, ✓ bitti, ✕ hata).
- Bant dili ve kipi motorun ayarından alır.
- Yeniden çizim yalnız özet değişince istenir; zamanlayıcıyla saniyede bir çizilmez. Kalan süre gibi zamana bağlı değerler 30 saniyede bir yenilenir.

## 4. Veri akışı

```text
olay (tool.call, turn.complete, session.measure, classic.Notification)
   └─ mod: $.http.fetch(POST /api/v1/mod/tick { sessionId, usage?, cwd })   ← en çok 2 sn bekler
          └─ motor: usage.snapshot olayını yazar, o oturumun bant özetini döndürür
                 └─ mod: özeti değişkene yazar, $.ui.invalidate('ui.render')
```

- **Ölçüm:** `session.measure` olayı her turdan sonra ve bir plan sınırının yüzdesi değişince tetiklenir. İşleyici `$.session.usage()` çağırır; dönen `{ startedAt, context: { tokens, window, percent }, rateLimits: [{ kind, percentUsed, resetsAt }], cost }` değerini motora gönderir. Bu, VS Code panelinde sınır yüzdesinin tek kaynağıdır (docs/06 §4).
- **Olaylar:** araç ve oturum olayları ayar kancalarından (HTTP) gider. Mod bunları yinelemez. Ayar kancaları kapalıysa (kurum politikası) mod `classic.<Olay>` olaylarını dinleyip aynı gövdeyi kendisi gönderir; `e` kancanın JSON girdisidir.
- **Motor yoksa:** `$.http.fetch` hata verir; mod 30 saniye sonra yeniden dener, bu arada yedek cümleyi çizer.
- Mod motordan asla kod ya da çizim ağacı almaz; yalnız veri alır (`BandSummary`: cümle, ton, ilerleme, tahmin metinleri, uyarı sayısı, bekleyen görev var mı).
- **Emniyet kemeri (seviye 3, karar 0031 madde 9):** `tool.call` her çağrıyı sayar. `Bash`, `PowerShell`, `Write` ve `Edit` çağrısını ayrıca bekletir ve `POST /api/v1/mod/guard`'a sorar (`ModGuardRequest`, en çok 1,5 sn bekler).
  - Gönderilen: oturum, araç ve dil; komutun ilk 8192 karakteri ya da dosyanın yolu. Dosyanın içeriği gitmez. Yol 4096 karakterden uzunsa ya da okunacak bir şey yoksa mod sormaz.
  - `stop`: çağrı motorun metniyle geri çevrilir (`{ deny }`).
  - `ask`: mod kişiye `$.ui.ask(metin, [devam, vazgeç])` ile sorar. Yalnız "devam" çağrıyı geçirir; Claude Code'un kendi izin akışı sürer. "Vazgeç" ya da yazılan başka bir cevap çağrıyı geri çevirir.
  - Çağrı olduğu gibi geçer: eşleşme yoksa, soru kapatılırsa, oturum `-p` ile çalışıyorsa (`isInteractive` yanlış; `stop` orada da geri çevirir), cevap 1,5 saniyede gelmezse, geç gelirse, `200` değilse ya da bozuksa, bir hata olursa.
  - Mod `allow` üretmez ve çağrıyı değiştirmez. Metin ve iki etiket sorulmadan önce temizlenir (§3); temizlenince boş kalan metin ya da aynı okunan iki etiket sorulmaz.

**Doğrulandı (A9.1, karar 0029 madde 4–6):** `kind` değerleri `five_hour`, `seven_day` ve ağ geçidinin `spend_limit` değeridir; `resetsAt` ISO 8601 metnidir. `$.session.id()` kancaların `session_id` değerini, `$.session.cwd()` mutlak klasörü döner. `session.measure` her ana turdan sonra ve bir pencere tam bir puan oynayınca gelir; alanları `context`, `rateLimits`, `cost` ve `changed`. Tik gövdesi `ModTickBody`, cevabı `ModTickReply` (`packages/core/src/api/mod.ts`).

## 5. Pano ve komutlar

- `/seyir` komutu (`immediate: true`; ajan çalışırken de açılır) panoyu açar. Pano kullanıcı açınca her genişlikte görünür; mod kendiliğinden yalnız `urgent` uyarıda açmayı dener ve bunu ayardan kapatmak mümkündür (dar terminalde Claude Code zaten bekletir).
- Sekmeler (düğme satırı olarak): **Şimdi** (son 8 anlatım satırı, alt ajanlar), **Plan** (adımlar ve durumları), **Yakıt** (belirteç, bağlam, sınır çubukları metinle), **Dikkat** (uyarılar ve bekleyen görevler).
- Dikkat sekmesinde her bekleyen görev için iki düğme: "Şimdi gönder" ve "İptal". Görevin gönderilecek metni olduğu gibi düğmenin üstünde yazar; çizilemeyecek kadar uzun bir görev düğme almaz, Atölye'den gönderilir.
- "Şimdi gönder" görevi önce motorda gönderildi diye kapatır (`POST /api/v1/tasks/:id/sent`), yalnız `2xx` cevabında metni gönderir; `sent` ve `cancel` en çok 2 saniye bekler (karar 0029 madde 35).
- Acil bir uyarıda pano kendiliğinden yalnız tam ekran görünümde açılır (`openOnUrgent`, varsayılan açık); başka yerde bant uyarı sayısını gösterir.

**Görev iletimi:** kuyrukta görev varsa ve kullanıcı "kendiliğinden ilet" ayarını açtıysa mod, oturum boşaldığında `$.prompt.submit({ text })` çağırır. Claude metni, gönderenin Seyir olduğunu söyleyen bir cümlenin ardından okur; `asUser: true` **kullanılmaz** (metnin kullanıcıdan değil Seyir'den geldiği gizlenmez). Çağrı oturum boşalana kadar bekler ve tur başlayınca çözülür; bu yüzden ajan çalışırken koşan bir işleyicide `await` edilmez. Varsayılan ayar kapalıdır: görev bantta "1 görev bekliyor" diye görünür ve kullanıcı düğmeye basar (docs/03 §7).

## 6. Motoru başlatma ve Anlatıcı+

- **Başlatma:** mod motoru başlatmaz. `$.process.spawn` ile başlatılan süreç modülle birlikte yaşar ve oturum kapanınca ölür (karar 0029 madde 7). Motor cevap vermiyorsa bantta tek satır kalır: "Seyir çalışmıyor: `seyir start`"; mod 30 saniyede bir yeniden sorar.
- **Anlatıcı+:** kullanıcı açtıysa tur sonunda `$.model.complete({ model: 'haiku', system, prompt, maxTokens: 200, timeoutMs: 15000 })` ile iki cümlelik tur özeti istenir. Çağrı kullanıcının planını ya da anahtarını harcar; bu, ayarın yanında yazar. Dönen değerde önce `isAnswered` denetlenir. İstem yalnız motorun verdiği süzülmüş cümleleri içerir (docs/08 §7). B aşamasıdır.

**Doğrulandı (A9.1):** bildirimlere göre süreç oturumla ölür; otomatik başlatma bu yüzden kaldırıldı.

## 7. Beceriler

Eklentinin becerileri MCP istemlerinin (docs/12 §4) Claude Code'daki karşılığıdır; eklenti adıyla adlanır (`/seyir:seyir-plan`). Her biri kısa bir `SKILL.md`: ne zaman kullanılır, hangi Seyir araçları çağrılır, bitince ne bildirilir. Beceriler Seyir araçları yoksa (motor kapalı) işi yine yapar ve bunu söyler.

## 8. Yayın

- Eklenti aynı depoda (`plugin/`) durur; depo aynı zamanda bir pazar yeridir (`.claude-plugin/marketplace.json`). Kullanıcı `/plugin marketplace add <depo>` ve `/plugin install seyir@<pazar>` ile kurar; VS Code'da eklenti penceresinden.
- Anthropic'in dizinine başvuru A9 sonunda hazırlanır; karar Enes'in (docs/00 §8). Başvuru paketi: `plugin.json` alanları, gizlilik notu (veri yereldedir), `claude plugin validate --strict` çıktısı, modun dokunduğu şeylerin listesi.
- Eklenti sürümü motorun sürümüyle eş gider; mod, motorun `GET /api/v1/health` cevabındaki sürüm uyumsuzsa "Seyir'i güncelle" der.

## 9. A9'a başlarken

1. `claude --version` ve uzantı sürümünü denetle; modların çalıştığını örnek bir modla gör (R-10'daki örnekler).
2. Boş bir mod klasörünü `claude --plugin-dir ./plugin` ile yükle; Claude Code'un yazdığı `.claude-plugin/types/claude-code/index.d.ts` dosyasını oku. Bu doküman ile fark varsa bildirim dosyası geçerlidir; farkı `docs/kararlar/` altına yaz.
3. Mod belgelerinin ilgili sayfalarını oku: olaylar, arayüz, `$` arayüzü, test (R-11…R-13).
4. İlk hedef: yalnız yedek cümleyi çizen bant. Sonra motor bağlantısı, sonra pano.

**A9.1'in sonucu** karar 0029'dadır. Gerçek oturum başlatılmadığı için adım 1'in örnek mod denemesi ve adım 2'nin `--plugin-dir` ile yüklemesi yapılmadı; bildirimler Claude Code 2.1.329'un plugin-authoring becerisiyle yazdığı aynı dosyadan okundu. Belgeden farklar: bantta her eklentinin kendi satırı var (§3), otomatik başlatma yok (§6), `$.state` ve `types/index.d.ts` yok, mod JSX kullanmaz.

## 10. Testler

| Kimlik | Kapsam |
| --- | --- |
| BRM-MOD | Bant biçimlendirme (saf işlev): her genişlik için hangi parçaların kaldığı; iki dil; motor yokken yedek satır; `BandSummary` şeması. Emniyet kemeri (`tools/mod/hold.test.ts`): ne gönderildiği, `stop` ve `ask`, geçirilen her durum, hiçbir sonucun `allow` olmaması; elle yazılan cevap denetimi `ModGuardReply` ile aynı örneklerde |
| CNL-MOD | `claude plugin validate --strict` temiz; `claude plugin test` ile modun testleri (bant çizimi, `session.measure` → motora gönderim, düğme basışı); gerçek oturumda terminalde ve VS Code panelinde bant görünür |
| ENT-API | `/api/v1/mod/tick`: ölçüm olayı yazılır, özet döner, 2 saniyeyi aşmaz |
| GUV-YEREL | Mod uç noktası da belirteç ister; yanlış belirteçte mod sessizce yedek satıra düşer |
