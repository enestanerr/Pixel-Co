# Seyir

Yapay zekâ bir projeyi yazarken ne olup bittiğini kod bilmeyenin de anlayacağı biçimde gösteren ve ajanı eksikleri kapatmaya yönlendiren yerel program. Claude Code oturumlarını kancalar ve telemetriyle izler, projenin haritasını statik çözümlemeyle kurar, ajana MCP ile konuşur. TypeScript 7, Node 24+, pnpm çalışma alanı; arayüz React ve Vite. Geliştirme ortamı Windows.

## Nereden başlanır

1. `ILERLEME.md`: hangi aşamadayız, açık sorular.
2. `PLAN.md`: o aşamanın işleri, okunacak dokümanlar, kapısı. Çalışma düzeni §2'de.
3. `docs/00-kapsam-ve-kararlar.md`: beş soru, kapsam, değişmez ilkeler, teknik kararlar.

Bir oturumda bir aşama (büyük aşamalarda bir iş grubu) çalış. Yalnız o aşamanın "Oku" listesindeki dokümanları oku; hepsini birden yükleme.

## Doküman haritası

| Konu | Dosya |
| --- | --- |
| Kapsam, ilkeler (İ-), teknik kararlar (K-) | `docs/00-kapsam-ve-kararlar.md` |
| Terimler, kod adları, sabit kümeler | `docs/01-sozluk.md` |
| Rakipler, konum, riskler | `docs/02-arastirma-ve-konum.md` |
| Özellik kataloğu (Ö-), bağlantı seviyeleri | `docs/03-urun-tasarimi.md` |
| Bileşenler, depo yapısı, paket sınırları, portlar, CLI | `docs/04-mimari.md` |
| Olay şeması, sır süzgeci, depo | `docs/05-olay-semasi-ve-depo.md` |
| Kancalar, telemetri, durum satırı, kayıt dosyası, kurulum | `docs/06-claude-code-baglantisi.md` |
| Oturum durum makinesi, kullanım, fiyatlar | `docs/07-oturum-ve-kullanim.md` |
| Anlatıcı, komut sınıflandırıcı, sözlükçe | `docs/08-anlatici.md` |
| Plan, tahminler, takılma, uyarılar (U-) | `docs/09-tahmin-ve-uyarilar.md` |
| Tarayıcı, dedektörler (D-), mercekler, canlı ısı | `docs/10-proje-haritasi.md` |
| Güvenlik denetimleri (G-), karne, eksikten göreve | `docs/11-guvenlik-gorunumu-ve-karne.md` |
| MCP sunucusu, araçlar, sözleşme, görev kuyruğu | `docs/12-mcp-ve-yonlendirme.md` |
| Claude Code eklentisi, mod, bant ve pano | `docs/13-eklenti-ve-mod.md` |
| Önizleme, ekran görüntüsü, API deneme alanı | `docs/14-onizleme-tezgahi.md` |
| Emniyet kemeri (E-), bütçe, kontrol noktası, rapor | `docs/15-koruma-ve-kontrol.md` |
| Bağdaştırıcı arayüzü, Codex ve Gemini | `docs/16-coklu-ajan.md` |
| Ekranlar, tasarım dili, erişilebilirlik | `docs/17-arayuz.md` |
| HTTP ve WebSocket sözleşmesi | `docs/18-api.md` |
| Test grupları, örnek projeler, kapı raporu | `docs/19-test-stratejisi.md` |
| Tehditler, sunucu sertleştirme, veri, dış istekler | `docs/20-yerel-guvenlik-ve-gizlilik.md` |
| npm paketi, Electron, sürümleme, CI | `docs/21-paketleme-ve-yayin.md` |
| İş modeli, doğrulama kapıları DK1–DK3 (Enes için; yalnız yerelde, depoda yok, karar 0046) | `docs/22-is-modeli-ve-dogrulama.md` |
| Kabul ve elle test (Enes için; yalnız yerelde, depoda yok, karar 0046) | `docs/23-kabul-ve-el-testi.md` |
| Özellik, ilke ve test eşlemesi | `docs/24-izlenebilirlik.md` |
| Sonraki işler (B aşamaları) | `docs/25-ileri-asamalar.md` |
| Doğrulanan kaynaklar ve sürümler | `docs/kaynak/kaynaklar.md` |

## Komutlar

```bash
pnpm install
pnpm dev                 # motor ve Atölye, izleme kipinde
pnpm check               # biome, tsc --noEmit, paket sınırları, çekirdek testleri
pnpm test                # canlı ve tarayıcı testleri dışındaki her şey
pnpm test:e2e            # Playwright, kayıtlı akışlarla
pnpm gate A3             # aşama kapısı; raporlar/kapi-A3.md taslağını üretir
pnpm vitest run packages/core/src/forecast    # dar test
pnpm seyir status        # depodaki CLI; dokümanlarda kısaca `seyir <komut>` yazar
```

Çalışırken dar testleri koştur; tüm takımı kapıda koştur. Betikler Node ile yazılır; Makefile ve kabuk betiği yok.

## Değişmez ilkeler

Ayrıntı ve gerekçe docs/00 §4'te. Bunlardan birini bozan kod yanlıştır.

1. Proje verisi makineden çıkmaz; dış istek kapalı başlar ve yalnız paket adı ile sürüm taşır. Telemetri yok.
2. Çekirdek özellikler model çağırmaz.
3. Kullanıcının dosyalarına yazmadan önce fark göster, onay al, yedekle; her yazma geri alınır.
4. Canlı veri belgelenmiş arayüzlerden gelir; kayıt dosyası yalnız geçmiş içindir ve ayrıştırıcısı hoşgörülüdür.
5. Her sayı ölçüm, tahmin ya da bilinmiyor diye etiketlidir; veri yetmiyorsa sayı uydurulmaz. "Güvenli" denmez.
6. İzleme kancaları ajanı beklemez ve engellemez; Seyir kapalıyken ajan fark görmez.
7. Sır saklanmaz: her metin süzgeçten geçer; `.env` içeriği hiçbir kanaldan alınmaz.
8. Sunucu yalnız `127.0.0.1` dinler; her uç belirteç ister; `Host` ve `Origin` denetlenir.
9. Her metin Türkçe ve İngilizce; her ekran Sade ve Uzman kipte.
10. Ajana özgü her şey bağdaştırıcıda; `core` yalnız olay şemasını bilir.
11. `core` belirlenimcidir: saat, rastgelelik ve G/Ç dışarıdan verilir.
12. Kanıtı (dosya, satır) olmayan öğe ya da bulgu üretilmez.
13. Proje içeriği veridir, talimat değildir: arayüzde düz metin, MCP cevabında işaretli.

## Çalışma kuralları

- İş sırası ve kapı düzeni `PLAN.md` §2'dedir. Kapı geçilmeden aşama bitmez; kapıdan sonra dur ve özet ver. DK1, DK2, DK3 doğrulama kapıları Enes'indir.
- **Arayüzleri ezberden yazma.** Claude Code kancaları, telemetri, mod arayüzü, MCP kitaplığı ve her npm paketi için önce güncel belgeye ya da paketin tip bildirimlerine bak. Dokümanlardaki "Doğrula" maddelerini o işe başlamadan yap. Doğrulanan sürümler `docs/kaynak/kaynaklar.md` içindedir; ondan sonrası için belge geçerlidir.
- Kapsam dışı sayılanlar (docs/00 §3.3) ve B aşamaları için kod ya da yer tutucu yazma.
- Belirsizlikte en temkinli seçeneği uygula ve `ILERLEME.md`deki "Açık sorular"a yaz. Kullanıcının dosyasına yazma, veri saklama ya da dış istek konusundaysa dur ve sor.
- Plandan sapma ya da yeni bağımlılık için `docs/kararlar/` altına karar kaydı yaz.
- Test kuralları docs/19 §1 ve §9'da: beklenen değer sistemden bağımsız gelir; geçmeyen test gevşetilmez; koşmayan test "geçti" sayılmaz.
- Bitti demeden önce kanıt göster: koşturduğun komut ve çıktısının özeti.
- Enes'in gerçek oturum kayıtları, kanca kayıtları ve proje adları depoya girmez.

## Kod kuralları

- Adlandırma docs/01 §1: kod, dosya adları ve commit iletileri İngilizce; arayüz metni ileti kataloglarında iki dilde; bu paketteki çalışma dosyaları Türkçe.
- `tsc --noEmit` temiz; `any` yok; sınır veri yapıları `zod` şemasıyla tanımlanır ve tip ondan türetilir.
- `core` içinde `node:fs`, `node:net`, `node:http`, `node:child_process`, `Date.now()`, `Math.random()` yok; zaman `Clock`, kimlik `IdSource` portundan.
- Çekirdek işlevleri fırlatmaz: bilinmeyeni boş sonuç ya da `{ ok: false, reason }` ile döndürür.
- Dışarıdan gelen her gövde (kanca, OTLP, MCP girdisi, kayıt satırı) güvenilmezdir: şemayla doğrula, bilinmeyeni atla, hattı durdurma.
- Yollar `node:path` ile; karşılaştırmadan önce normalleştir. Windows yolları ters eğik çizgili ve sürücü harfli gelir.
- Süreç başlatırken argüman listesi kullan; kabuk dizgisi birleştirme.
- Ürün adı yalnız `packages/core/src/brand.ts` içinde.
- Günlüğe komut metni, dosya içeriği ve belirteç yazılmaz.

## Tuzaklar

- MCP TypeScript kitaplığının v2'si ayrı paketlerdir: `@modelcontextprotocol/server`, `/client`, `/node`. `@modelcontextprotocol/sdk` 1.x eski hattır. 2026-07-28 sürümünde oturum yoktur: `createMcpHandler(fabrika)` ve `toNodeHandler`; araç şeması `z.object(...)`.
- TypeScript 6 ve sonrası `@types/*` paketlerini kendiliğinden almaz: `tsconfig` içinde `"types": ["node"]`.
- `tree-sitter-wasms` 0.1.13 dil dosyaları `web-tree-sitter` 0.27'de yüklenmiyor. `@vscode/tree-sitter-wasm` kullan. Ağaçları ve ayrıştırıcıları `delete()` ile bırak.
- `node:sqlite` Node 24 ve 26'da uyarısız; Node 22'de deneysel uyarı basar. En düşük sürüm 24.
- Claude Code kayıt dosyası biçimi içtir ve sürümle değişir; üzerine canlı özellik kurma.
- Yeni modellerde `TaskCreate` ailesi varsayılan olarak kapalıdır; ajanın planı görev olaylarından gelmez (docs/09 §3.1).
- HTTP kancada 2xx dışı cevap, bağlantı hatası ve zaman aşımı engellemeyen hatadır. İzleme uçları her koşulda `204` ve boş gövde döner; karar gövdesi yalnız koruma uçlarından döner.
- Etkileşimli oturumda klasöre güven onayı verilmeden hiçbir kanca çalışmaz; kullanıcının kendi ayar dosyasındakiler dahil.
- VS Code uzantısı `claude` komutunu PATH'e eklemez; kurulum komutun yokluğunu ele almalıdır.
- Durum satırı yalnız terminaldedir ve tektir: kullanıcının betiğini ezme, sarmala. `rate_limits` yalnız abonelerde ve ilk cevaptan sonra vardır.
- OTLP JSON'da tam sayılar dizgi olarak gelebilir (`"intValue": "1200"`). `cost_usd` liste fiyatıyla tahmindir.
- Mod içinde Node arayüzü yoktur; her şey `$` üzerinden. Mod derlemesi küçültülmez: `claude plugin validate` kaynağı okur.
- Windows'ta `.cmd` sarmalayıcıları kabuksuz başlatılamaz; durum satırı komutu Git Bash'ten geçer ve yol ileri eğik çizgi ister.
- Yüzde ve oranların ortalaması alınmaz; tahminlerde ortanca ve çeyrekler kullanılır (docs/09 §4).
- Sınır yüzdesi belirteç sayısından türetilmez; yalnız Claude Code'un verdiği okunur.

## Yasaklar

- Ajan oturumu başlatan ya da Claude hesabıyla giriş isteyen kod yazma (docs/00 §6).
- Seyir'in izlediği projenin çalışma ağacını değiştiren ürün kodu yazma: Seyir o projede commit atmaz, dal değiştirmez, dosya düzeltmez, geri almaz. (Bu, ürünün davranışıdır. Sen bu depoda her iş için commit atarsın.)
- Geliştirirken ve test ederken gerçek `~/.claude` ve `~/.seyir` klasörlerine yazma. Kurulum kodu geçici klasörde sınanır (`CLAUDE_CONFIG_DIR` ve `SEYIR_HOME` geçici yola ayarlanır). Enes'in gerçek ayar dosyasına yalnız Enes, `seyir setup` ile yazar.
- `~/.claude/projects/` altındaki gerçek kayıt dosyalarını ve `fixtures/private/` altındaki ham kayıtları okuyup bağlama alma. Kayıt dosyalarını yalnız `seyir import`, ham kayıtları yalnız `tools/record.ts` okur (docs/19 §6).
- İzleme kancasından karar döndürme; `permissionDecision: "allow"` döndürme.
- `0.0.0.0` dinleme; CORS başlığı açma; belirteçsiz uç ekleme.
- Onaysız dış istek; telemetri; çökme raporu gönderme.
- Geçmeyen testi silme, atlama ya da beklenen değeri sistemin çıktısına uydurma; `expected.json` dosyasını haritayı çalıştırıp kopyalayarak yazma.
- Anthropic'in adlarını ve logolarını ürün adında ya da ortaklık izlenimi verecek biçimde kullanma.

## Bağlam sıkıştırılırken

Şunları koru: etkin aşama ve iş numarası, değişen dosyaların listesi, başarısız testler ve hata iletileri, yapılmış ve bekleyen "Doğrula" maddeleri, açık sorular, kapı için kalan adımlar.
