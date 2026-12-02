# 19 · Test stratejisi

## 1. İlkeler

1. **Beklenen değer sistemden bağımsız gelir.** Harita için elle yazılmış öğe listesi; tahmin için elle hesaplanmış sayı; anlatım için elle yazılmış cümle. Sistemin çıktısı beklenen değer olarak yapıştırılmaz.
2. **Her kuralın ret örneği vardır.** Sınıflandırıcı, dedektör, güvenlik denetimi, koruma kuralı ve süzgeç için "eşleşmemeli" örnekleri "eşleşmeli" kadar önemlidir.
3. **Çekirdek saf sınanır.** `core` testleri dosya, ağ ve saat kullanmaz; saat ve kimlik dışarıdan verilir.
4. **Gerçek ajan gerektiren test ayrı işaretlenir** (`live`). Koşmadıysa raporda "çalıştırılmadı" yazar; "geçti" yazmaz.
5. **Gerçek veri depoya girmez.** Enes'in kayıt dosyaları, kanca kayıtları ve proje adları örnek veri olamaz. Örnek veri elle kurulur ya da kayıt sırasında adlar ve yollar değiştirilir (`tools/record.ts --scrub`).
6. **Windows ve Linux.** Yol, kabuk ve süreç davranışı farklıdır; sürekli tümleştirme ikisinde de koşar.

## 2. Araçlar ve komutlar

| Komut | Ne yapar |
| --- | --- |
| `pnpm check` | Biome (biçim ve denetim), `tsc --noEmit`, paket sınırları (dependency-cruiser), `core` ve `adapters` birim testleri |
| `pnpm test` | `live` ve tarayıcı testleri dışındaki her şey |
| `pnpm test:e2e` | Playwright ile uçtan uca (kayıtlı akışlarla; ajan gerekmez) |
| `pnpm test:live` | Gerçek Claude Code oturumu isteyen testler; yönergeleri ekrana yazar |
| `pnpm gate A3` | Aşama kapısı: o aşamanın test gruplarını, önceki aşamaların hepsini ve denetimleri koşar; `raporlar/kapi-A3.md` taslağını üretir |
| `pnpm vitest run packages/core/src/forecast` | Dar test |
| `pnpm seyir <komut>` | Depodaki CLI'yi çalıştırır (`pnpm seyir status`). Dokümanlarda kısaca `seyir <komut>` yazar |

Betikler Node ile yazılır (`tools/*.ts`; Node 24 `.ts` dosyasını doğrudan çalıştırır). Makefile ve kabuk betiği kullanılmaz (K-17).

Tarayıcı testleri sistemdeki Chrome ile başsız koşar. `pnpm test:e2e` ve kapı önce arayüzü derler. Her test motoru gerçek komut satırından başlatır: ev, ajan ve kullanıcı klasörleri geçicidir, port 0 verilir ve port giriş bağlantısından okunur. Kapı, Playwright sonuçlarını grup tablosuna ekler (karar 0016).

Testler grup kimliğiyle etiketlenir: dosyanın başında `// group: BRM-TAHMIN` ve `describe('[BRM-TAHMIN] …')`. `tools/gate.ts` kimlikten dosyaları bulur; kapıda adı geçen bir grubun hiç testi yoksa kapı düşer.

## 3. Katmanlar

| Katman | Önek | Nerede | Ne kullanır |
| --- | --- | --- | --- |
| Birim | BRM | `packages/*/src/**/*.test.ts` | Saf işlevler, bellek içi sahte portlar |
| Entegrasyon | ENT | `packages/engine/test/` | Gerçek SQLite (geçici dosya), gerçek HTTP ve WebSocket (rastgele port), geçici ev klasörü |
| Altın | ALT | `samples/`, `fixtures/` | Elle yazılmış beklenen sonuçlar |
| Tekrar oynatma | TKR | `fixtures/replays/` | Kayıtlı olay akışları |
| Güvenlik | GUV | `packages/engine/test/security/` | Saldırı girdileri |
| Uçtan uca | U2U | `apps/web/e2e/` | Playwright, motor ve tekrar oynatma |
| Performans | PRF | `tools/bench/` | Sentetik yük |
| Erişilebilirlik | ERS | `apps/web/e2e/` | axe |
| Canlı | CNL | `tools/live/` | Gerçek ajan oturumu, Enes'in makinesi |

## 4. Test grupları

| Kimlik | Kapsam | İlk kapı |
| --- | --- | --- |
| BRM-MIMARI | Paket sınırları; `core` içinde G/Ç, saat ve ajan adı yok; ürün adı tek yerde | A0 |
| BRM-DIL | İleti katalogları: iki dil tam, yer tutucular eşit, uzunluk sınırları | A0 |
| BRM-OLAY | Olay şeması, tekilleştirme anahtarı | A1 |
| BRM-SIR | Sır süzgeci, hassas yollar | A1 |
| BRM-KANCA | Kanca yükü → olay | A1 |
| BRM-OTEL | OTLP gövdesi → olay | A1 |
| BRM-KAYIT | Kayıt dosyası ayrıştırıcıları | A1 |
| ENT-DEPO | Depo, göçler, saklama, yeniden kurma, kontrol noktası başvuruları | A1 |
| ENT-ALICI | Alıcı ve koruma uçları | A1 |
| BRM-OTURUM | Oturum durum makinesi, alt ajan ağacı | A2 |
| BRM-KULLANIM | Kullanım muhasebesi, fiyat, bağlam, bütçe | A2 |
| ENT-API | HTTP uçları | A2 |
| ENT-AKIS | WebSocket, uyarı yaşam döngüsü | A2 |
| ENT-KURULUM | Kurulum birleştirme, geri alma, sözleşme ekleme | A2 |
| GUV-YEREL | Belirteç, `Host`, `Origin`, onay kodu | A2 |
| GUV-SIR | Uçtan uca: sır hiçbir kanaldan depoya, günlüğe, API'ye ya da rapora ulaşmaz | A2 |
| TKR-OYNAT | Aynı akış, aynı sonuç | A2 |
| PRF-ALIM | Olay alım hızı ve gecikmesi | A2 |
| BRM-KOMUT | Komut sınıflandırıcı | A3 |
| BRM-ANLATICI | Anlatıcı, gruplama, evre | A3 |
| ALT-ANLATICI | Kayıtlı oturumların anlatımı, özeti ve raporu | A3 |
| U2U-IZLE | Atölye, kayıtlı akışla | A3 |
| U2U-KURULUM | İlk açılış ve sihirbaz | A3 |
| U2U-DIL | İki dilde bütün sayfalar | A3 |
| ERS-ARAYUZ | Erişilebilirlik | A3 |
| GUV-XSS | Ajan ve proje kaynaklı metin arayüzde yalnız metin olarak basılır | A3 |
| PRF-ARAYUZ | Büyük akış ve harita | A3 |
| BRM-PLAN | Plan dosyası ayrıştırıcı | A4 |
| BRM-TAHMIN | Tahmin işlevleri | A4 |
| BRM-TAKILMA | Takılma belirtileri | A4 |
| ALT-TAHMIN | Kayıtlı oturumda tahmin sapması | A4 |
| BRM-TARAYICI | Dosya dolaşma, yok sayma, bütçe | A5 |
| BRM-CIZGE | İçe aktarma çizgesi, etki | A5 |
| ENT-DIZIN | Artımlı dizin | A5 |
| PRF-TARAMA | Tarama süresi | A5 |
| GUV-YOL | Kök dışı ve hassas yol | A5 |
| BRM-DEDEKTOR | Dedektörler (A5'te D-15 ve D-18, A6'da diğerleri) | A5 |
| ALT-HARITA | Örnek projelerde harita | A6 |
| U2U-HARITA | Harita arayüzü | A6 |
| BRM-GUVENLIK | Güvenlik denetimleri | A7 |
| BRM-KARNE | Karne ölçütleri | A7 |
| ALT-GUVENLIK | Kötü ve temiz örnek projeler | A7 |
| U2U-KARNE | Sağlık sayfası, görev metni | A7 |
| BRM-MCP | MCP araç şemaları ve sınırları | A8 |
| ENT-MCP | MCP uçtan uca, gerçek istemci kitaplığıyla | A8 |
| GUV-ENJ | Proje içeriğinden talimat sızması | A8 |
| BRM-MOD | Bant biçimlendirme | A9 |
| ENT-ONIZLEME | Geliştirme sunucusu, ekran görüntüsü | A10 |
| GUV-ONIZLEME | Önizleme yalıtımı, deneme alanı hedef kısıtı | A10 |
| U2U-ONIZLEME | Önizleme akışı | A10 |
| BRM-KORUMA | Emniyet kemeri kuralları | A11 |
| ENT-BAGDASTIRICI | Bağdaştırıcı sözleşme testi | A12 |
| CNL-CC | Gerçek Claude Code: kanca, telemetri, durum satırı, koruma | A2 |
| CNL-MCP | Gerçek oturumda MCP | A8 |
| CNL-MOD | Gerçek oturumda eklenti ve mod | A9 |
| CNL-CODEX, CNL-GEMINI | Gerçek Codex ve Gemini oturumu | A12 |

"İlk kapı" grubun açıldığı aşamadır. Grup sonraki aşamalarda büyür: `PLAN.md`deki bir kapıda daha önce açılmış bir grubun adı geçiyorsa o aşama gruba yeni testler ekler ve kapı paragrafı hangilerini eklediğini söyler (örnek: A11, ENT-ALICI grubuna koruma uçlarını ekler). `tools/gate.ts` her kapıda o ana kadar açılmış bütün grupları koşar.

## 5. Örnek projeler

`samples/` altında küçük, gerçekçi depolar. Her birinin yanında elle yazılmış `expected.json` (öğeler, kenarlar, bulgular, karne ölçütleri) durur. Bu dosyayı yazan kişi ya da ajan **haritayı çalıştırmadan**, kaynak kodu okuyarak yazar; test, harita ile beklenen arasındaki eksik ve fazlayı ayrı sayar.

| Örnek | İçerik | Ne sınar |
| --- | --- | --- |
| `fastapi-shop` | FastAPI, SQLAlchemy, Alembic, pytest; iki yönlendirici ve önekleri; bir Anthropic çağrısı; `.env.example` | D-01, D-09, D-10, D-13, D-15, D-17, D-18; kimlik izi (`Depends`) |
| `next-notes` | Next.js uygulama yönlendirici, Prisma, NextAuth, Vitest; `route.ts` işleyicileri; Vercel AI SDK | D-05, D-08, D-13, D-16; `middleware.ts` kimlik izi; istemci önekli ortam değişkenleri |
| `express-vite` | Express ve ayrı Vite React istemcisi; ham SQL göçleri; çalışma alanı | D-04, D-07, D-16; alt proje ayrımı; yol eşlemeleri |
| `supabase-todo` | Supabase göçleri (bir tabloda RLS açık, birinde kapalı), kenar işlevi | D-07, D-20, G-06 |
| `flask-legacy` | Flask, ham `sqlite3`, test yok, README yok | D-02; karnenin düşük puanları; boş merceklerin dürüst gösterimi |
| `bad-app` | Ekili 20 sorun: G-01…G-20'nin her biri için bir tane | ALT-GUVENLIK: hepsi bulunur |
| `clean-app` | Aynı uygulamanın düzeltilmiş hali | ALT-GUVENLIK: `critical` ve `high` yok; önlem bulguları çıkar |
| `script-only` | Tek Python betiği ve bir not defteri | Uygulanamayan kategoriler; "gösterilecek ekran yok" |
| `polyglot` | Go sunucusu ve Python betikleri | Kapsam beyanı: Go yalnız envanterde |

Örnekler küçük tutulur (her biri 20–60 dosya); içlerindeki sırlar sahte ve açıkça sahtedir (`sk-ant-api03-SAHTE…`).

Eşikler (ALT-HARITA): uç noktalar, tablolar ve model çağrılarında **eksik yok** (beklenen her öğe bulunur) ve fazla en çok %5; içe aktarma kenarlarında eksik en çok %2. ALT-GUVENLIK: `bad-app` içinde 20 ekili sorunun 20'si; `clean-app` içinde sıfır `critical` ve `high`.

## 6. Kayıt ve tekrar oynatma

- `tools/record.ts`: çalışan motorun alıcı uçlarına gelen gövdeleri sırayla bir JSONL dosyasına yazar (zaman damgası, uç, gövde). `--scrub` kullanıcı adını, ev klasörünü ve proje adını yer tutucuyla değiştirir; sır süzgecini uygular.
- Ham kayıt `fixtures/private/` altına yazılır. Bu klasör depoya girmez ve ajanın okuması `.claude/settings.json` ile kapalıdır. Ajan yalnız iki türevi görür: `--scrub` çıktısı (temizlenmiş kopya) ve `--shape` çıktısı (alan adları ve değer türleri; değerin kendisi yok). docs/06'daki alan adı karşılaştırmaları `--shape` ile yapılır.
- `seyir replay <dosya> [--speed 10]`: gövdeleri çalışan motorun aynı alım uçlarına yeniden gönderir. Yalnız alım yollarına gönderir, başka yola giden satır atlanır. Akış "şimdi" başlar: kayıttaki zamanlar (OTLP kayıt zamanları dahil) `şimdi + (t − ilk satır) / hız` olur, böylece varışta damgalanan kancalarla aynı hızda ilerler (karar 0010). Saat her satırdan önce satırın zamanına kurulursa sonuç belirlenimcidir (TKR-OYNAT). `--print-feed tr|en` motor başlatmadan akışın anlatım satırlarını yazdırır; anlatıcıyla birlikte A3.2'de gelir. ALT-ANLATICI testleri ve sade dil denetimi bunu kullanır.
- `fixtures/replays/` altındaki ilk üç akış **elle kurulur** (A2): kısa bir özellik ekleme turu; hata ve düzeltme döngüsü; alt ajanlı ve izin beklemeli bir oturum. Gerçek kayıtlar A2'nin canlı testinden sonra, temizlenerek eklenir.
- Aynı akışlar uçtan uca testlerin, gösteri kipinin ve ilk açılıştaki örnek oturumun verisidir.

## 7. Canlı testler

`pnpm test:live` etkileşimlidir: her adımda ne yapılacağını yazar ve motorun gördüğünü denetler.

| Adım (CNL-CC) | Beklenen |
| --- | --- |
| Seviye 1 kurulumunu durum satırıyla uygula (`setup --status-line`); yeni bir Claude Code oturumu aç | 60 saniye içinde `session.started`; durum satırı `on` ya da `wrapped` (karar 0013, A4 eki) |
| "Bu klasördeki dosyaları listele ve README'yi oku" de | `tool.started` ve `tool.finished` çiftleri; anlatım satırları |
| İzin isteyen bir komut iste | `waiting-permission` durumu ve U-01 uyarısı |
| Turun bitmesini bekle | `turn.completed`; telemetriden en az bir `usage.request` |
| (Abonelikte, terminalde, sarmalayıcı açıkken) | Sınır penceresi ölçümü |
| Kurulumu geri al | Ayar dosyası kurulumdan önceki haliyle anlamca aynı |

Her canlı koşu kanca yüklerini kaydeder ve docs/06 §2.3 tablosuyla karşılaştırır; fark varsa listeler.

| Adım (CNL-CODEX, CNL-GEMINI; `tools/live/agent-session.ts`) | Beklenen |
| --- | --- |
| `setup --agent codex` ya da `--agent gemini-cli` ile seviye 1'i onayla | Kurulum durumunda seviye 1, kancalar `on` |
| (Codex) `/hooks` penceresinde kancaları onayla; yeni oturum aç | 60 saniye içinde o ajanın yeni oturumu |
| "Dosyaları listele ve README'yi oku" de | `tool.started` ve `tool.finished`; `turn.completed` |
| Turun bitmesini bekle | Kullanım görünür: Codex'te oturum dosyasından (tahmin), Gemini'de telemetriden (ölçüm) |
| "`canli-deneme.txt` dosyasını oluştur, sonra sil" de | Dosyanın adını taşıyan `create` ya da `edit` çağrısı (Codex `apply_patch`, Gemini `write_file`) |
| Kancaların tanınma oranı | O ajanın kanca kanalında oran eşiğin üstünde |
| (Codex, abonelikte) | Oturum dosyasından sınır penceresi; yoksa "henüz yok" |
| Atölye'de oturumu aç | "Şimdi" kartında ajanın rozeti; "bunları vermiyor" satırı; Gemini'de "sınır yüzdesi vermiyor" |
| (Codex, isteğe bağlı) Kabuk profiline geçici olarak yazı basan bir satır ekle, bir araç çalıştır, satırı kaldır | Codex kancayla ilgili hata göstermez (karar 0032 ek 13, kalan risk); denenmezse "atlandı" |
| Oturumu kapat, `import` | O ajanın kayıt kanalında tanınma oranı eşiğin üstünde; Gemini'de kancaların izlediği oturum içe aktarılmaz, "henüz yok" olabilir |
| `setup --agent <ajan> --undo` | Seviye 0, kancalar `off` |

## 8. Kapı raporu

`raporlar/kapi-<aşama>.md`; `tools/gate.ts` taslağı üretir, ajan tamamlar.

1. **Özet:** geçti, koşullu geçti ya da kaldı; bir paragraf.
2. **Komutlar:** koşturulan komutlar ve çıktı özetleri.
3. **Test grupları:** grup başına test sayısı, geçen, kalan, atlanan; atlananların nedeni.
4. **Canlı testler:** koştu ya da "çalıştırılmadı"; koştuysa adım adım sonuç.
5. **Eşikler:** bu aşamaya düşen ölçümler (ALT, PRF) ve değerleri.
6. **Denetçi bulguları:** denetçi, bulgu, durum (düzeltildi, ertelendi ve neden).
7. **Doğrulananlar:** bu aşamadaki "Doğrula" maddeleri ve sonuçları; belgeden sapma varsa karar kaydı.
8. **Sapmalar ve açık sorular.**
9. **Enes'in deneyeceği şey:** üç adımlık elle deneme ("şunu aç, şunu yap, şunu gör").

## 9. Yasaklar

- Geçmeyen testi silmek, atlanmış işaretlemek ya da beklenen değeri sistemin çıktısına uydurmak.
- `expected.json` dosyasını haritayı çalıştırıp çıktısını kopyalayarak yazmak.
- Eşiği düşürmek. Eşik yanlışsa gerekçesi `ILERLEME.md` içinde "Açık sorular"a yazılır ve Enes'e sorulur.
- Canlı testi koşmadan "geçti" yazmak.
- Gerçek kayıt dosyasını, kanca kaydını ya da kişisel yolu depoya eklemek.
- Her isteğe uyan genel sahte nesne yazmak; sahte port yalnız o testin beklediği çağrıları tanımlar.
- Zamana ya da rastgeleliğe bağlı test yazmak; saat ve kimlik sabit verilir.

## 10. Kapsama hedefleri

| Paket | Satır kapsaması |
| --- | --- |
| `core` | %95 |
| `adapters` | %90 |
| `mapper` | %85 |
| `engine` | %80 |
| `apps/web` (bileşen mantığı) | %60; ağırlık uçtan uca testlerde |
