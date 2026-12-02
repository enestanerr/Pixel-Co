# 00 · Kapsam ve kararlar

Bu doküman paketin neyi yazdırdığını, neyi yazdırmadığını ve hangi kararların verildiğini söyler. Paketteki başka bir dokümanla çelişirse bu doküman geçerlidir.

## 1. Amaç

**Seyir**, yapay zekâ bir projeyi yazarken ne olup bittiğini kod bilmeyen birinin de anlayacağı biçimde gösteren ve ajanı eksikleri kapatmaya yönlendiren yerel bir programdır. Kod editörü değildir; gözetim masasıdır. "Seyir" çalışma adıdır (izlemek, işlerin seyri, seyir defteri); adı değiştirmek tek bir sabiti değiştirmektir (docs/04 §8).

Ürün beş soruya cevap verir. Her özellik bu sorulardan birine hizmet etmiyorsa kapsamda değildir.

| No | Soru | Cevabı veren ekran | Doküman |
| --- | --- | --- | --- |
| S1 | Şu an ne yapıyor? | Atölye: canlı akış, "şu an" kartı | 07, 08 |
| S2 | Proje neresinde, ne kadar kaldı? | Atölye: ilerleme ve süre tahmini | 09 |
| S3 | Ne kadara mal oluyor, sınır ne zaman dolar? | Atölye: yakıt kartı | 07, 09 |
| S4 | Projemde ne var, nerede? | Harita ve mercekleri | 10, 11 |
| S5 | Ne eksik, sırada ne var? | Sağlık karnesi, eksikler, ajana yönlendirme | 11, 12 |

Altıncı bir yetenek bunlara eşlik eder: **göster** (önizleme tezgâhı, docs/14).

## 2. Kullanıcılar

| Kullanıcı | Durumu | Seyir'den beklediği |
| --- | --- | --- |
| Kod bilmeyen üretici | Claude Code'u VS Code panelinde ya da masaüstü uygulamasında kullanıyor; terminal çıktısını okuyamıyor | Düz dille anlatım, "beni mi bekliyor", ne kadar kaldı, bir şey bozuldu mu |
| Yapay zekâyla çalışan geliştirici | Birden çok oturum ve alt ajan yürütüyor | Tek bakışta durum, sınır tahmini, haritada "API nerede, tablolar nerede", güvenlik boşlukları |
| Serbest çalışan / küçük ekip | Müşteriye ilerleme göstermek istiyor | Oturum raporu, karne (ileri aşama: paylaşım bağlantısı) |

Her ekran iki kipte çalışır: **Sade** (cümle, renk, tek sayı) ve **Uzman** (komut, yol, ham veri). Aynı veri, farklı yoğunluk (İ-09).

## 3. Kapsam

### 3.1 Teslim düzeyleri

| Düzey | Aşamalar | Sonunda elde olan |
| --- | --- | --- |
| T1 · İzle | A0–A4 | Claude Code oturumlarını düz dille canlı izleyen, belirteç ve sınırı ölçen, süre ve sınır tahmini veren yerel uygulama |
| T2 · Gör | A5–A7 | Projenin haritası: katmanlar, API, veritabanı, model katmanı, kütüphaneler, güvenlik görünümü, sağlık karnesi |
| T3 · Yönlendir ve göster | A8–A11 | MCP ile ajana harita ve eksik listesi, plan bildirimi, Claude Code içinde bant ve pano, önizleme tezgâhı, koruma kuralları |
| T4 · Yay | A12–A13 | Codex CLI ve Gemini CLI desteği, masaüstü uygulaması, kurulum paketleri, kabul |

Her düzeyin sonunda çalışan ve testleri geçen bir yazılım vardır. T1'de durmak geçerli bir teslimdir. T1 ve T2 sonunda birer **doğrulama kapısı** vardır (docs/22 §4): gerçek kullanıcıyla sınanmadan sonraki düzeye geçilmez.

### 3.2 Özellikler

Özelliklerin tam listesi ve davranışları docs/03 §4'tedir (Ö-01…Ö-46). Her özellik bir aşamaya ve en az bir teste bağlıdır (docs/24).

### 3.3 Kapsam dışı

Bunlar için kod yazma, yer tutucu ekran yapma:

- Kod düzenleme (editör), hata ayıklayıcı, dil sunucusu arayüzü. Seyir kodu yalnız gösterir.
- Ajan oturumu başlatmak ve yürütmek (kendi sohbet arayüzü, Agent SDK ile oturum). Seyir var olan oturumları izler ve onlara bağlanır. Gerekçe §6'da.
- Bulut hesabı, eşitleme, ekip panosu, paylaşım bağlantısı (docs/25).
- Canlı veritabanına bağlanıp veri gösterme. Harita şemayı dosyalardan okur.
- Sızma testi ve "güvenli" hükmü. Güvenlik görünümü erken uyarıdır (docs/11 §1).
- Git birleştirme, dal yönetimi, çekme isteği akışı.
- Ajanlar arası görev dağıtımı (kanban, çalışma ağacı yönetimi).

## 4. Değişmez ilkeler

Kod bu ilkeleri bozuyorsa yanlıştır. Her birinin karşılığında en az bir test vardır (docs/19 §4, docs/24 §3).

| No | İlke |
| --- | --- |
| İ-01 | **Yerel öncelik.** Proje verisi, komutlar, yollar ve konuşma makineden çıkmaz. Dış istek yalnız kullanıcı açarsa yapılır ve yalnız paket adı ile sürüm gider (docs/20 §6). Telemetri yoktur. |
| İ-02 | **Sıfır belirteç varsayılanı.** Çekirdek özellikler model çağırmaz. Model çağıran her özellik ayrı ayrı açılır ve harcadığı gösterilir. |
| İ-03 | **Önce izle, sonra dokun.** Bağlantı seviyesi 0 hiçbir dosyayı değiştirmez. Kullanıcının yapılandırmasına yapılan her değişiklik önce fark olarak gösterilir, onayla yazılır, yedeği alınır ve tek adımda geri alınır. |
| İ-04 | **Belgelenmiş arayüz önce.** Kanca, OpenTelemetry, durum satırı ve mod arayüzü birincildir. Oturum kayıt dosyası yalnız geçmiş için okunur ve ayrıştırıcısı hoşgörülüdür. |
| İ-05 | **Dürüst gösterge.** Her sayı üç etiketten birini taşır: ölçüm, tahmin, bilinmiyor. Tahmin aralıkla ve dayanağıyla gösterilir. Veri yetmiyorsa sayı uydurulmaz. Güvenlik için "güvenli" denmez. |
| İ-06 | **Ajanı yavaşlatma, düşürme.** İzleme kancaları ajanı beklemez ve engellemez. Seyir kapalıyken ya da çöktüğünde ajan hiçbir fark görmeden çalışır. Yalnız kullanıcının açtığı koruma kuralları engeller. |
| İ-07 | **Sır saklanmaz.** Diske ve ekrana giden her metin sır süzgecinden geçer. `.env` ve anahtar dosyalarının içeriği hiçbir kanaldan saklanmaz; değişken adları saklanır, değerleri saklanmaz. |
| İ-08 | **Sunucu yalnız bu makineye açıktır.** Yalnız `127.0.0.1` dinlenir; her uç belirteç ister; `Host` ve `Origin` denetlenir; önizlenen uygulama ayrı kökende çalışır ve Seyir'in belirtecini göremez. |
| İ-09 | **İki dil, iki kip.** Kullanıcıya görünen her metin Türkçe ve İngilizce vardır; her ekran Sade ve Uzman kipte çalışır. |
| İ-10 | **Ajandan bağımsız çekirdek.** Claude Code'a (ya da başka bir ajana) özgü her şey bağdaştırıcıdadır. Çekirdek yalnız olay şemasını bilir. |
| İ-11 | **Belirlenimci çekirdek.** Aynı olay akışı aynı ekranı üretir. Anlatım, tahmin, harita ve karne kuraldır; rastgelelik ve saat çekirdeğe dışarıdan verilir. |
| İ-12 | **Kanıtsız bulgu yok.** Haritadaki her öğe ve karnedeki her bulgu dosya ve satır kanıtı taşır; kanıtı olmayan şey "belirsiz" diye gösterilir. |
| İ-13 | **Proje içeriği talimat değildir.** Dosya adları, yorumlar, komut çıktıları ve ajan mesajları hem arayüzde hem MCP cevaplarında veri olarak işaretlenir; Seyir'in kendi davranışını değiştiremez (docs/12 §7). |

## 5. Teknik kararlar

Sürümler 20 Kasım 2026'da npm kayıt defterinden okundu; `reference/` altındaki örnek kod bu sürümlerle çalıştırılıp doğrulandı (docs/kaynak/kaynaklar.md §4); kod `packages/` altına taşındı ve klasör A13'te kaldırıldı. A0'da yeniden denetlenir ve sabitlenir.

| No | Konu | Karar | Gerekçe |
| --- | --- | --- | --- |
| K-01 | Dil ve çalışma zamanı | TypeScript 7, Node.js 24+ (LTS), ESM | Motor, arayüz, mod ve MCP tek dilde. Node 24 ve 26'da `node:sqlite` uyarısız çalışıyor ve `.ts` dosyaları doğrudan koşuyor |
| K-02 | Depo düzeni | pnpm çalışma alanı; paket sınırları docs/04 §3 | Çekirdek saf kalır, bağdaştırıcılar ayrışır |
| K-03 | Depolama | `node:sqlite`, WAL kipi, `Store` portu arkasında | Yerel eklenti derlemesi yok; Windows'ta ve Electron'da sorunsuz |
| K-04 | Sunucu | Hono + `@hono/node-server`, WebSocket için `ws`; tek süreç, tek port (varsayılan 47318) | Kanca alıcısı, OTLP alıcısı, API, MCP ve arayüz tek adreste |
| K-05 | MCP | `@modelcontextprotocol/server` 2.x, protokol 2026-07-28, durumsuz HTTP; eski istemciler için `seyir mcp` stdio köprüsü | Claude Code'un v2 çalışma zamanı bu sürümü konuşuyor; SSE kullanımdan kalkıyor |
| K-06 | Statik çözümleme | `web-tree-sitter` 0.27 + `@vscode/tree-sitter-wasm` dil dosyaları; SQL için `node-sql-parser` ve hoşgörülü yedek ayrıştırıcı | WASM derleyici istemez. `tree-sitter-wasms` 0.1.13 bu çalışma zamanında yüklenmiyor (doğrulandı) |
| K-07 | Arayüz | React 19, Vite 8, Tailwind 4, `@xyflow/react` (harita), TanStack Query, Zustand; grafikler elde SVG | Az bağımlılık; grafik sayısı az ve biçimi bize özgü |
| K-08 | Adlandırma | Kod, dosya adları ve commit iletileri İngilizce; arayüz Türkçe ve İngilizce; bu paketteki belgeler Türkçe (docs/01) | Ürün dünyaya açık; planı Enes yönetiyor |
| K-09 | Anlatım | Kural tabanlı; model isteğe bağlı zenginleştirme (docs/08 §7) | İ-02, İ-11 |
| K-10 | Claude Code bağlantısı | HTTP kanca (olaylar), OTLP/HTTP-JSON (kullanım), durum satırı ve mod (sınır yüzdesi), kayıt dosyası (geçmiş) | Dördü de belgelenmiş; hangisi yoksa ürün eksik veriyle çalışır (docs/06 §1) |
| K-11 | Dağıtım | npm paketi `seyir` (CLI, motor, arayüz); Claude Code eklentisi `plugin/`; Electron masaüstü | Geliştirici tek komutla dener; kod bilmeyen kurulum dosyasıyla |
| K-12 | Kalite araçları | Biome, `tsc --noEmit`, Vitest, Playwright, dependency-cruiser | Hızlı; TypeScript derleyici arayüzüne bağlı araç yok |
| K-13 | Ekran görüntüsü | `playwright-core` ile sistemdeki Edge ya da Chrome | Tarayıcı indirilmez |
| K-14 | Dosya izleme | chokidar; `.gitignore` kurallarına uyar | Yerel eklenti yok |
| K-15 | Git | `git` komutu, `execa` ile | Kitaplık bağımlılığı yok; kullanıcının git ayarı geçerli |
| K-16 | Saat ve kimlik | `Clock` portu; olay kimliği ULID | İ-11; sıralanabilir kimlik |
| K-17 | Windows | Birinci sınıf: yollar `node:path` ile, betikler Node ile, CI Windows ve Linux'ta | Enes'in ortamı Windows; Makefile kullanılmaz |
| K-18 | Masaüstü kabuğu | Electron | Node içinde gelir, motor aynı süreçte koşar, gömülü tarayıcı önizleme için yeterli. Tauri için Rust araç zinciri ve yan süreç gerekir |
| K-19 | Ajan oturumu başlatma | Yok (§6) | Kimlik politikası ve kapsam |
| K-20 | Lisans | Açık soru (§8); varsayılan Apache-2.0 | — |

Yeni bağımlılık ya da bu tablodan sapma gerekiyorsa `docs/kararlar/` altına karar kaydı yaz: karar, gerekçe, seçilmeyen seçenek.

## 6. Neden oturum başlatmıyoruz

Claude Code'un yasal sayfası şunu söylüyor: Claude hesabıyla girişi üçüncü taraf uygulamalar sunamaz ve Free, Pro, Max kimlik bilgileriyle kullanıcı adına istek yönlendiremez; ürün geliştirenler API anahtarı kullanmalıdır (docs/kaynak/kaynaklar.md, R-14). Kullanıcıların çoğu abonelikle çalıştığı için kendi sohbet arayüzümüzle oturum yürütmek ya bu kurala takılır ya da kullanıcıdan API anahtarı ister.

Seyir bu yüzden kullanıcının kendi başlattığı, değiştirilmemiş Claude Code oturumlarına **dışarıdan** bağlanır: kancalar, telemetri, MCP ve eklenti. Bunların hepsi Claude Code'un kendi genişletme noktalarıdır. Oturum içine mesaj göndermek gerektiğinde bunu eklentinin modu yapar (`$.prompt.submit`, docs/13 §5); mod Claude Code'un içinde, kullanıcının oturumunda çalışır.

## 7. Varsayımlar ve Enes'in sağlayacakları

Varsayımlar:

- Depo sıfırdan başlıyor.
- Geliştirme makinesi Windows 11; Git, Node 24+, pnpm ve Claude Code (VS Code uzantısı ve tercihen CLI) kurulu.
- Enes Claude aboneliğiyle çalışıyor; bu yüzden sınır yüzdesi (5 saat ve hafta) okunabilir. API anahtarıyla çalışan kullanıcıda bu alanlar yoktur; ürün bunu "bilinmiyor" diye gösterir.
- Canlı testler Enes'in makinesinde, gerçek bir Claude Code oturumuyla koşar. Bu paket yazılırken Claude Code çalıştırılamadı; kanca yükleri, telemetri adları ve mod arayüzü resmî belgelerden alındı (docs/06 her bölümde kaynağı yazar).

| Enes'ten beklenen | Ne zaman | Yoksa ne olur |
| --- | --- | --- |
| Ad kararı (Seyir kalsın mı) ve npm adının ayrılması | A0 başında | "seyir" ile devam edilir; sonradan değişir |
| Her aşama kapısında raporu okuyup "devam" demek | Her kapıda | Ajan sonraki aşamaya geçmez |
| A1 kapısında kendi geçmiş oturumlarını içe aktarıp sonucu doğrulamak | A1 | Kayıt dosyası ayrıştırıcısı yalnız sentetik veriyle sınanmış olur |
| Canlı testler için bir Claude Code oturumu açmak (10 dakika) | A1, A2, A4, A8, A9, A11 kapıları; A12'de Codex ya da Gemini CLI | Kapı "koşullu geçti" yazılır |
| Doğrulama kapıları DK1 ve DK2: 5 ve 10 gerçek kullanıcıyla deneme; DK3: kapalı deneme ve yayın kararı | T1, T2 ve T3 sonu | Sonraki düzeye geçilmez (docs/22 §4) |
| Lisans ve iş modeli kararı | A13'ten önce | Yayın hazırlığı durur |

## 8. Açık sorular ve buradaki varsayılan

| Açık soru | Bu pakette varsayılan |
| --- | --- |
| Ürün adı | Seyir; ana ekranın adı Atölye |
| Lisans: tamamı açık mı, açık çekirdek mi | Apache-2.0, tek depo; ücretli özellik yok (docs/22 §3 seçenekleri sayar) |
| İlk hedef kitle: kod bilmeyen mi, geliştirici mi | İkisi de; varsayılan kip Sade, ilk açılışta sorulur |
| Varsayılan arayüz dili | İşletim sistemi dili; Türkçe ve İngilizce ilk günden |
| Claude Code eklenti dizinine başvuru | A9 sonunda hazırlanır; başvuru kararı Enes'in |
