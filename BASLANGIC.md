# Başlangıç

Enes, bu paket Seyir'i Claude Code'a (Opus 5.5) yazdırmak için hazırlandı. İçinde ürün kodu yok: plan, tasarım dokümanları, ajanın çalışma kuralları ve çalıştırılıp sınanmış küçük bir örnek kod var. Bu dosya senin için; ajan `CLAUDE.md` ile başlar.

## 1. Ne yapıyoruz

Seyir, yapay zekâ bir projeyi yazarken beş soruya cevap veren yerel bir program:

1. Şu an ne yapıyor?
2. Proje nerede, ne kadar kaldı?
3. Ne kadar harcadım, sınırım ne zaman dolar?
4. Projemde ne var, nerede?
5. Ne eksik, sırada ne var?

Kod editörü değil, gözetim masası. Kullanıcı Claude Code'u her zamanki gibi kendi başlatır; Seyir o oturuma dışarıdan bağlanır.

```mermaid
flowchart LR
  subgraph CC[Claude Code oturumu · kullanıcı başlatır]
    AJ[Ajan]
    MOD[Seyir modu<br/>bant ve pano]
  end
  subgraph SEYIR[Seyir motoru · 127.0.0.1]
    OLAY[Olay hattı<br/>sır süzgeci · depo]
    ANLAT[Anlatıcı · tahmin]
    HARITA[Proje haritası<br/>güvenlik · karne]
    MCP[MCP sunucusu<br/>görev kuyruğu]
  end
  AJ -- kancalar · telemetri --> OLAY
  MOD -- sınır yüzdesi --> OLAY
  OLAY --> ANLAT
  PROJE[(Proje klasörü)] -- statik tarama --> HARITA
  ANLAT --> ATOLYE[Atölye<br/>tarayıcıda]
  HARITA --> ATOLYE
  ANLAT --> MOD
  AJ <-- harita sorar · plan bildirir · görev alır --> MCP
  HARITA --> MCP
```

Şemadaki en önemli ayrım: **izleyen kanal ile konuşan kanal ayrıdır.** MCP tek başına ajanı izleyemez, çünkü ajan bir MCP aracını yalnız kendisi isterse çağırır. Ajanın ne yaptığını kancalar ve telemetri bildirir (üst oklar). MCP ajanla konuşmak içindir: ajan haritayı sorar, planını bildirir, kuyruktan görev alır (alt ok). "Eksikleri ajana doldurtma" fikrin bu alt okun üzerinde çalışıyor.

## 2. Paketin içindekiler

| Dosya | Ne işe yarar | Kim okur |
| --- | --- | --- |
| `BASLANGIC.md` | Bu dosya | Sen |
| `CLAUDE.md` | Ajanın her oturumda okuduğu kısa kılavuz: nereden başlanır, ilkeler, tuzaklar, yasaklar | Ajan |
| `PLAN.md` | 14 aşama (A0–A13), her aşamanın işleri ve kapısı | İkiniz |
| `ILERLEME.md` | Nerede olduğumuz, açık sorular, doğrulanacaklar. Oturumlar arası hafıza | İkiniz |
| `docs/00`…`docs/25` | Tasarım: kapsam, mimari, olay şeması, anlatıcı, tahmin, harita, güvenlik, MCP, mod, arayüz, test, yayın | Ajan, ilgili aşamada |
| `docs/22`, `docs/23` | İş modeli ve doğrulama kapıları; her aşamadan sonra senin yapacağın deneme | Sen |
| `docs/kaynak/kaynaklar.md` | Okunan belgeler, sürümler, neyin çalıştırılıp neyin çalıştırılmadığı | İkiniz |
| `docs/kararlar/` | Plandan sapmaların kaydı (şablonla) | Ajan yazar, sen onaylarsın |
| `reference/` (A13'te kaldırıldı) | Çalışan örnek kod: olay şeması, kanca eşleyici, sır süzgeci, komut sınıflandırıcı, anlatıcı, tahmin, MCP sunucusu, kod çözümleme. Her dosyası `packages/` ve `fixtures/claude-code/` altına taşındı | Ajan taşıdı |
| `.claude/skills/` | `/asama` ve `/kapi` komutları | Sen çağırırsın |
| `.claude/agents/` | Dört bağımsız denetçi: güvenlik, test, plana uyum, sade dil | Kapıda çalışır |
| `.claude/rules/` | Klasöre göre devreye giren kurallar | Ajan |
| `.claude/settings.json` | Ajanın gerçek oturum kayıtlarını okumasını ve kullanıcı ayar dosyanı değiştirmesini kapatan izinler | Claude Code |
| `kabul/` | Hata bildirimi ve kullanıcı testi şablonları | Sen |

## 3. Kurulum (Windows)

Gerekenler: Git · Node.js 24 ya da üstü · pnpm (`corepack enable` yeterli) · VS Code ve Claude Code uzantısı. Terminaldeki `claude` komutu zorunlu değil ama A9'da (eklenti ve mod) işe yarar.

1. Boş bir klasör aç, örneğin `C:\Projeler\seyir`.
2. Zip'i bu klasöre çıkar. `CLAUDE.md` ve `PLAN.md` doğrudan klasörün kökünde durmalı.
3. Klasörde bir terminal aç:

   ```
   git init
   git add -A
   git commit -m "chore: add plan package"
   ```

4. Klasörü VS Code'da aç, Claude Code panelini aç, klasöre güven onayını ver. Model olarak Opus 5.5 seçili olsun.
5. Panele şunu yaz:

   ```
   /asama A0
   ```

Ajan ilk iş olarak sana ürün adını soracak (bkz. §6).

## 4. Çalışma döngüsü

```mermaid
flowchart LR
  B["/asama A3"] --> C[Ajan çalışır<br/>test · kod · commit]
  C --> D{Kapı komutu<br/>geçti mi}
  D -- hayır --> C
  D -- evet --> E[Ajan durur<br/>özet verir]
  E --> F["/kapi A3"]
  F --> G[Denetçiler<br/>kapı raporu]
  G --> H[Sen: raporu oku<br/>5 dakikalık deneme]
  H -- sorun var --> I[Hata bildirimi] --> C
  H -- tamam --> J["devam → /asama A4"]
```

- **`/asama A3`** aşamayı başlatır ya da kaldığı yerden sürdürür. Ajan önce `ILERLEME.md`yi, sonra o aşamanın dokümanlarını okur; işleri sırayla yapar; kapı testleri geçince durur.
- **`/kapi A3`** bütün testleri yeniden koşturur, bağımsız denetçileri çalıştırır ve `raporlar/kapi-A3.md` raporunu yazar.
- **Sen** raporu okursun (bakılacak yerler: "çalıştırılmadı" yazan testler, ertelenen bulgular, belgeden sapmalar) ve `docs/23` §2'deki o aşamaya ait denemeyi yaparsın. Tamamsa "devam" dersin.
- Her aşamaya **yeni bir oturumda** başla. Uzun aşamalarda (A2, A3, A5, A6) bağlam dolarsa yeni oturum açıp aynı komutu yeniden yaz; ajan `ILERLEME.md`den kaldığı işi bulur.
- Ajan zaman zaman senden **canlı deneme** isteyecek ("şu komutu çalıştır, şunu gör"). Bunlar atlanmamalı: aşağıdaki §7'ye bak.
- Bir sorun gördüğünde `kabul/hata-bildirimi-sablonu.md` şablonunu doldurup ajana ver.

Üç yerde plan seni bilerek durdurur: A4, A7 ve A11'den sonra gelen **doğrulama kapıları** (DK1, DK2, DK3). Bunlar yazılımı değil ürünü sınar: gerçek kullanıcılar kurabiliyor mu, anlıyor mu, değer görüyor mu. Ajan bu kapıları geçemez. Ayrıntı `docs/22` §4'te.

## 5. Senden beklenenler

| Ne | Ne zaman | Ne kadar sürer |
| --- | --- | --- |
| Ad kararı | A0 başında | 5 dakika |
| Kapı raporunu okuyup denemeyi yapmak, "devam" demek | Her kapıda | 15–30 dakika |
| Kendi geçmiş oturumlarını içe aktarıp toplamı `/usage` ile karşılaştırmak | A1 kapısı | 10 dakika |
| Canlı testler için gerçek bir Claude Code oturumu açmak | A1, A2, A4, A8, A9, A11, A12 | 10'ar dakika |
| DK1: 5 kişiyle (en az 3'ü kod bilmeyen) ilk kullanım denemesi | A4'ten sonra | Bir hafta |
| DK2: 10 kişiyle harita ve karne görüşmesi | A7'den sonra | İki hafta |
| Lisans ve iş modeli kararı | A13'ten önce | — |

Kaba hesap: aşama başına 2–4 saat gözetim. Bu işi başka işlerin yanında yürüteceksen hedefi T1 (A0–A4) olarak koy; T1 tek başına kullanılabilir bir üründür ve devam kararını DK1 sonucu verir.

## 6. Aldığım kararlar ve değiştirebileceklerin

| Karar | Neden | Nerede |
| --- | --- | --- |
| Ad **Seyir**, canlı ekranın adı **Atölye** | "Atölye" senin sözcüğün; "seyir" hem izlemek hem yol almak. npm'de `seyir` adı 20 Kasım 2026'da boştu; ayırmadım | docs/00 §8 |
| Seyir ajan oturumu **başlatmaz**; senin başlattığın oturuma bağlanır | Claude Code'un yasal sayfası üçüncü taraf uygulamaların Claude hesabıyla giriş sunmasına izin vermiyor. Kendi sohbet ekranımız ya bu kurala takılırdı ya da kullanıcıdan API anahtarı isterdi | docs/00 §6 |
| Anlatım kural tabanlı, model çağırmaz | Belirteç harcamaz, veri dışarı çıkmaz, aynı olay hep aynı cümleyi verir. Fikre en yakın açık kaynak proje olayları dışarıdaki bir modele gönderiyor | docs/08 |
| Harita statik çözümlemeyle kurulur, model çağırmaz | Aynı gerekçe; ayrıca her öğenin dosya ve satır kanıtı olur | docs/10 |
| Her şey yerel; telemetri yok | Ürün kullanıcının komutlarını ve dosya yollarını görüyor | docs/20 |
| TypeScript 7, Node 24, tek dil | Motor, arayüz, Claude Code modu ve MCP sunucusu aynı dilde. SQLite Node'un içinde geliyor, derleme gerekmiyor | docs/00 §5 |
| Kod ve commit iletileri İngilizce; arayüz Türkçe ve İngilizce; dokümanlar Türkçe | Ürün dünyaya açık, planı sen yönetiyorsun | docs/01 |
| Windows birinci sınıf; Makefile yok | Senin ortamın | docs/00 §5 |
| Önce tarayıcıda çalışan arayüz; masaüstü uygulaması (Electron) en sonda | İlk üç aşamada gösterilebilir ürün | docs/21 |
| Lisans varsayılanı Apache-2.0 | Açık soru; karar senin | docs/22 §3 |

Birini değiştirmek istersen **A0'a başlamadan** Claude Code'a söyle, örneğin: "docs/00 §5'teki K-18 kararını değiştirmek istiyorum, Electron yerine Tauri." Ajan karar kaydı yazar ve etkilenen dokümanları günceller. A0'dan sonra değişiklik pahalılaşır.

## 7. Bilmen gerekenler

**Bu alan boş değil.** Oturum izleme panoları kalabalık: bir düzineden fazla açık kaynak araç var ve Claude Code'un kendisi ajan görünümü, kullanım ekranı ve bağlam göstergesi sunuyor. Seyir'in ayrıştığı yerler: kod bilmeyene düz dille ve belirteç harcamadan anlatım, sınır penceresi değil **proje** için kalan süre ve belirteç tahmini, model çağırmadan kurulan ve ajan çalışırken canlanan harita, karnedeki eksiğin tek tıkla ajana görev olması, oturumun içindeki bant. En büyük risk, platformun bunları kendi içinde yapması. Ayrıntı ve vazgeçme ölçütleri `docs/02` ve `docs/22`de.

**Claude Code bu paket hazırlanırken çalıştırılamadı.** Kanca yükleri, telemetri adları ve mod arayüzü 20 Kasım 2026'da resmî belgelerden okundu; hiçbiri canlı görülmedi. Bu yüzden dokümanlarda "Doğrula" maddeleri var ve `ILERLEME.md` §5 bunları 16 satırda topluyor. Ajan ilgili işe başlamadan senden kısa bir canlı deneme isteyecek. Modlar çok yeni bir özellik; en çok sürpriz A9'da beklenir.

**Bazı sayılar her zaman çıkmayacak, ürün bunu söyleyecek.**

- Kalan süre ve kalan belirteç tahmini bir **plan** ister. Plan dosyası ya da ajanın bildirdiği plan yoksa Seyir sayı uydurmaz; "plan yok" der ve plan çıkartmak için hazır bir istek önerir.
- Sınır yüzdesi (5 saatlik ve haftalık) yalnız abonelikle çalışanlarda vardır; API anahtarıyla çalışan kullanıcıda "bilinmiyor" görünür.
- Güvenlik görünümü bir denetim değildir: "kimlik denetimi izi görmedim" der, "güvenli" demez.

**Seyir kendi yapılışını izleyebilir.** A3'ten itibaren Seyir'i yazan Claude Code oturumlarını Seyir'de izlersin. Hem en gerçek test, hem tanıtım malzemesi.

## 8. Takılırsan

| Durum | Ne yap |
| --- | --- |
| `/asama` komutu görünmüyor | `.claude/skills/asama/SKILL.md` yerinde mi bak; klasöre güven onayını ver; Claude Code'u yeniden başlat |
| Ajan plandan sapmak istiyor | Gerekçesini `docs/kararlar/` altına yazmasını iste; değişmez ilkelere (docs/00 §4) dokunuyorsa onay senin |
| Kapı "koşullu geçti" diyor | Canlı test koşmamış demektir; bir oturum açıp birlikte koşturun |
| Ajan bir testi geçiremeyip gevşetmek istiyor | İzin verme. Test yanlışsa gerekçesi `ILERLEME.md`ye yazılır |
| Bağlam doldu | Yeni oturum aç, aynı `/asama` komutunu yaz |
| Bir doküman gerçekle uyuşmuyor | Normal: belgeler 20 Kasım 2026'nın görüntüsü. Ajan farkı karar kaydına yazar ve dokümanı günceller |
