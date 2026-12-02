# 02 · Araştırma ve konum

20 Kasım 2026'da yapılan araştırmanın sonucu. Amaç ürünü var olanı yeniden yazmaktan korumak ve nerede ayrışacağını söylemek. Kaynak adresleri docs/kaynak/kaynaklar.md içinde; aşağıdaki "R-" numaraları oraya gider. Rakiplerin özellikleri kendi sayfalarından alındı ve denenmedi.

## 1. Kısa sonuç

1. **"Oturumu izleyen pano" tek başına ürün değil.** Claude Code oturumlarını kancalarla izleyip belirteç ve maliyet gösteren en az bir düzine açık kaynak araç var ve Claude Code'un kendisi de alt ajan ağacını, kullanım çubuklarını ve bağlam göstergesini çiziyor.
2. **Parçalar ayrı ayrı var, bir arada yok.** Düz dille anlatım, proje haritası, sınır tahmini ve önizleme farklı araçlarda duruyor. Hiçbiri "ajan şu an haritanın neresinde, plan neresinde, ne kadar kaldı, ne eksik" sorularını tek ekranda ve kod bilmeyene göre cevaplamıyor.
3. **Proje düzeyinde tahmin boş.** Var olan tahminler yalnız "5 saatlik pencere ne zaman dolar" sorusuna bakıyor. "Bu proje ne zaman biter ve toplam kaç belirteç yer" sorusuna bakan araç bulunamadı.
4. **Zamanlama fırsatı: modlar.** Claude Code'a eklentilerin arayüze çizebilmesi (bant, pano) çok yeni geldi (v2.1.287; VS Code panelinde 2.1.299). Oturumun içinde yaşayan bir gösterge için platform şimdi hazır.
5. **En büyük risk platformun kendisi.** Anthropic, Cursor ve Google kendi ajan panellerini hızla geliştiriyor. Savunulabilir alan: ajanlar arası çalışmak, yerelde kalmak ve kod bilmeyene anlatmak.

## 2. Var olanlar

### 2.1 Oturum izleme panoları

| Araç | Ne yapıyor | Seyir açısından |
| --- | --- | --- |
| claude-view (R-20) | Makinedeki bütün Claude Code oturumlarını canlı gösterir: konuşma, araç zaman çizelgesi, alt ajanlar, maliyet | Geliştiriciye göre; ham araç çağrıları |
| Claude-Code-Agent-Monitor (R-21) | Claude Code, Cursor ve Codex için pano; SQLite, React, masaüstü uygulaması, kanban | Çok ajanlı izleme zaten var |
| claudemon, claude-monitor türevleri, Sessionly (R-22…R-25) | Kancalarla durum, bildirim, geçmiş | Aynı alan; birbirinin benzeri |
| vibe_cockpit (R-26) | Claude, Codex ve Gemini filoları için sağlık panosu | Çok oturum yürüten geliştiriciye göre |
| Claude Code ajan görünümü, VS Code panelindeki ajan haritası ve `/usage` (R-05, R-08) | Arka plan oturumları, alt ajan ağacı (durum, süre, belirteç), plan sınırı çubukları ve sıfırlanma zamanı, kullanımın beceri ve alt ajana dağılımı | Platformun kendi içinde; yalnız Claude Code |

Sonuç: canlı araç akışı, oturum listesi ve maliyet sayacı **eşik özelliğidir**, ayırt edici değildir. T1'in bunları yapması gerekir ama ürün bunlarla anlatılmaz.

### 2.2 Ajan yöneticileri

Conductor, Orca, Emdash, Nimbalyst, amux, Vibe Kanban, CloudCLI, Agent of Empires (R-27). Bunlar oturum **başlatır ve yönetir**: çalışma ağaçları, fark inceleme, görev panosu. Seyir bu alana girmiyor (docs/00 §3.3, §6). Bir not: karşılaştırma sayfasına göre Vibe Kanban'ın arkasındaki şirket Nisan 2026'da kapandı ve Conductor Kasım 2026'da satın alınma haberiyle kayıt almayı durdurup sonra geri adım attı. Yerel geliştirici aracından para kazanmak zor; docs/22 bunu varsayım olarak değil, sınanacak soru olarak ele alır.

### 2.3 Düz dille anlatım

**claude-translator** (R-28) fikre en yakın proje: kod bilmeyenler için canlı düz İngilizce anlatım, güvenlik onayı, özellik düzeyinde ilerleme, gömülü önizleme. Sayfasına göre yıldızı yok, yalnız macOS'ta çalışıyor, anlatım için dış model anahtarı istiyor ve araç çağrısı içeriklerini (yollar, kod, komutlar) o sağlayıcıya gönderiyor.

Çıkarım: fikir başkasının da aklına gelmiş ama tutunmamış. Seyir'in farkı tasarım kararlarında: anlatım **kuralla** yapılır (belirteç harcamaz, veri dışarı çıkmaz, anında gelir), Windows birinci sınıftır, Türkçe ilk günden vardır.

### 2.4 Proje haritası

**Understand-Anything** (R-29): depoyu çok ajanlı bir hat ile tarayıp etkileşimli bilgi çizgesine çeviren Claude Code eklentisi; katmanlara göre renkli, her düğümde düz dille açıklama, fark etki analizi. Çok popüler (incelemelere göre on binlerce yıldız). Büyük projede çizgeyi kurmak için yüksek belirteç sınırı gerektiği yazılıyor; çizge istek üzerine üretilen bir anlık görüntü.

Çıkarım: "kod tabanını haritaya çevir" yeni değil. Seyir'in haritası üç noktada ayrışır:

- **Belirteç harcamaz ve hep günceldir.** Statik çözümleme ile kurulur, dosya değiştikçe artımlı güncellenir.
- **Canlıdır.** Ajanın o an okuduğu ve yazdığı öğeler haritada parlar.
- **Soruya göre merceklidir.** Genel bir çizge yerine Enes'in saydığı soruların her birine bir görünüm: API uçları, tablolar, model çağrıları, kütüphaneler, ortam değişkenleri, güvenlik.

Understand-Anything'in güçlü olduğu yer (her düğüm için model yazımı açıklama) Seyir'de isteğe bağlı zenginleştirmedir; onun çıktısını içe aktarmak ileri aşamada düşünülebilir (docs/25).

### 2.5 Kullanım ve sınır tahmini

ccusage, Claude Code Usage Monitor, ccburn, cc-guard (R-30…R-33): 5 saatlik blok için yanma hızı ve "bu hızla ne zaman biter" tahmini. Claude Code Usage Monitor resmî durum satırı `rate_limits` alanını kullanıyor. Anthropic'in örnek modu `token-weather` bağlam penceresi için tahmin çiziyor (R-10). ccburn'ün belgesi, geçmişini Claude Code'un içinde çizen bir moddan söz ediyor (R-32): modları üçüncü taraflar kullanmaya başlamış.

Çıkarım: pencere tahmini eşik özelliği. Boş olan, **plan adımlarına dayanan proje tahmini**: kalan süre ve kalan belirteç (docs/09 §4).

### 2.6 Önizleme

Claude masaüstü uygulamasının Code sekmesi geliştirme sunucusunu başlatıp gömülü tarayıcıda gösteriyor ve değişiklikten sonra ekran görüntüsüyle doğruluyor (R-07). Lovable, Bolt, Replit gibi tarayıcı tabanlı üreticilerde önizleme zaten merkezde.

Çıkarım: önizleme tek başına ayırt edici değil; Seyir'de değeri, **kontrol noktalarıyla eşlenmiş görsel zaman tüneli** ve haritayla bağlantısıdır (docs/14 §5). Bu yüzden T3'te, haritadan sonra gelir.

### 2.7 Güvenlik taraması

Claude Code'un kendi güvenlik eklentileri ve taramaları var (R-06). Yapay zekâyla yazılmış uygulamalar için tarayıcı sunan çok sayıda girişim de var.

Çıkarım: Seyir tarayıcı yarışına girmez. Güvenlik görünümü bir **haritadır**: "kimlik denetimi nerede, hangi uç açık, hangi tabloda satır güvenliği yok, sırlar nerede duruyor". Derin inceleme için kullanıcıyı ajanın güvenlik taramasına yönlendirir (docs/11 §6).

## 3. Platformun verdiği kaldıraçlar

Hepsi resmî belgelerden; ayrıntı docs/06 ve docs/13'te.

| Kaldıraç | Ne veriyor |
| --- | --- |
| HTTP kanca | Otuzdan çok yaşam döngüsü olayı JSON olarak yerel adrese gönderilir; süreç başlatmaz; başarısız olursa ajan devam eder |
| OpenTelemetry | İstek başına belirteç, maliyet ve süre; `prompt.id` ile olaylar birbirine bağlanır |
| Durum satırı verisi | Bağlam yüzdesi, maliyet, 5 saatlik ve haftalık sınır yüzdesi ve sıfırlanma zamanı (terminalde) |
| Mod arayüzü | Bant ve pano çizme; `$.session.usage()` ile bağlam ve sınır; `$.prompt.submit` ile oturuma mesaj; `$.http.fetch` ile yerel sunucuya erişim; CLI, masaüstü ve VS Code panelinde |
| MCP (2026-07-28) | Ajana araç, kaynak ve istem sunma; Claude Code, Codex CLI, Gemini CLI, Cursor ve VS Code destekliyor |
| `vscode://anthropic.claude-code/open?prompt=…` | VS Code panelinde istem kutusunu önceden doldurma |
| Kanallar (araştırma önizlemesi, R-45) | Bir MCP sunucusu oturuma olay itebilir ve izin isteğini başka bir yere aktarıp cevabını alabilir. Özel kanal bugün onay listesinde olmadığı için tehlikeli sayılan bir başlatma bayrağı ister; bu planda kullanılmaz, docs/25 B14'te bekler |

İki kısıt tasarımı belirliyor:

- **Kayıt dosyası biçimi içtir ve sürümden sürüme değişir** (R-03 açıkça uyarıyor). Bu yüzden canlı veri kancadan ve telemetriden gelir; kayıt dosyası yalnız geçmişi içe aktarmak için okunur (İ-04).
- **Yeni modellerde görev listesi araçları varsayılan olarak kapalı** (R-09: `TaskCreate` ailesi yalnız eski modellerde açık). Opus 5.5 ile çalışan bir oturumda ajanın planı kendiliğinden görünmez. Plan ya dosyadan okunur ya da ajan MCP ile bildirir. İzlenebilirlik sözleşmesi (docs/12 §6) bu yüzden ürünün merkezindedir.

## 4. Konum

**Bir cümle:** Seyir, yapay zekâ projeni yazarken ne yaptığını, nerede olduğunu, ne kadar kaldığını ve neyin eksik olduğunu kod bilmeden anlamanı sağlar.

| Eksen | Var olanlar | Seyir |
| --- | --- | --- |
| Kime göre | Çok oturum yürüten geliştirici | Önce kod bilmeyen; geliştiriciye Uzman kip |
| Anlatım | Ham araç çağrısı ya da dış modelle çeviri | Kuralla, anında, yerelde, iki dilde |
| Harita | Modelle üretilen anlık çizge | Belirteçsiz, canlı, soruya göre mercekli |
| Tahmin | Sınır penceresi | Sınır penceresi ve proje (süre, belirteç) |
| Yönlendirme | Yok ya da elle | Karne → eksik → ajana görev (MCP ve mod) |
| Yer | Ayrı pano | Ayrı pano ve oturumun içinde bant |
| Ajan | Çoğu yalnız Claude Code | Bağdaştırıcılı; Claude Code önce |
| Veri | Bazıları buluta ya da dış modele gider | Makinede kalır |

Ayırt edici beş şey, öncelik sırasıyla:

1. Düz dille canlı anlatım ve "beni mi bekliyor" (S1).
2. Plana dayalı ilerleme, süre ve belirteç tahmini (S2, S3).
3. Canlı ısılı, mercekli proje haritası (S4).
4. Karne ve eksiklerin ajana geri beslenmesi (S5).
5. Oturumun içinde bant (mod).

## 5. Riskler

| Risk | Olasılık | Karşılık |
| --- | --- | --- |
| Anthropic aynı şeyi Claude Code'a ekler (ajan haritası, "bilmen gerekenler" notu ve örnek modlar bu yönde) | Yüksek | Ajanlar arası çalış; kod bilmeyene odaklan; yerelde kal; platformun verdiği arayüzleri kullan, onunla yarışma |
| Kod bilmeyenler terminal ve VS Code yerine tarayıcı tabanlı üreticilerde kalır | Orta | İlk doğrulama kapısında ölç (docs/22 §4); masaüstü uygulaması ve VS Code paneli kullanıcılarına odaklan |
| Kanca yükleri, telemetri adları ya da mod arayüzü değişir | Orta | Hoşgörülü eşleyiciler, sürüm başına örnek veri, biçim bekçisi testi (docs/06 §8) |
| Statik çözümleme yanlış ya da eksik harita üretir | Orta | Kanıt zorunluluğu, güven etiketi, örnek projelerde elle yazılmış beklenen sonuçlar (docs/19 §5) |
| Yerel sunucu saldırı yüzeyi olur | Düşük ama etkisi büyük | docs/20; A1'den itibaren her kapıda güvenlik denetçisi |
| Gelir modeli çıkmaz | Yüksek | Ürünü önce kullanım için değerli kıl; ücretli katmanı ancak doğrulama kapılarından sonra kur (docs/22) |
| Kapsam çok geniş | Yüksek | Teslim düzeyleri; T1 tek başına kullanılabilir |

## 6. Tasarıma yansıyanlar

- T1 hızlı çıkar ve tek başına işe yarar; ürünün iddiası T2 ile T3'te kanıtlanır.
- Anlatıcı ve tahmin motoru saf işlevlerdir ve en sıkı sınanan parçalardır.
- Harita belirteç harcamaz; modelle zenginleştirme her zaman isteğe bağlıdır.
- Her bağlantı belgelenmiş arayüzden yapılır ve her biri eksikken ürün çalışmaya devam eder.
- Çoklu ajan desteği mimaride ilk günden vardır (bağdaştırıcı), uygulaması T4'tedir.
