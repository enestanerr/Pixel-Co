# 0021 · A5 harita I: tarayıcı, dizin, uçlar ve harita sayfası

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A5.1–A5.12
- **Durum:** kabul edildi
- **Tür:** yeni bağımlılık · belgeden farklı davranış · plandan sapma

## Bağlam

A5'te docs/10'daki haritanın ilk yarısı kuruldu: envanter, içe aktarma çizgesi, katmanlar, kütüphaneler, ortam değişkenleri, artımlı dizin, uçlar ve `scan` komutu. Kurarken docs/10, docs/18 ve docs/17'de yazmayan ya da yetmeyen yerler çıktı. Bu kayıt bunları toplar.

## Karar

### Bağımlılıklar

1. **`ignore` 7.0.14 (mapper), yeni bağımlılık.** `.gitignore` kurallarını git'in eşleme anlamıyla uygular: olumsuzlama, `**`, klasör eki ve iç içe dosyalar. Yerel eklentisi ve başka bağımlılığı yok, ağa çıkmaz.
2. **`chokidar` 6.0.0 (engine).** K-14'te seçilmişti, sürüm sabitlendi. `web-tree-sitter` 0.27.2 ve `@vscode/tree-sitter-wasm` 0.3.1 K-06'daki seçimdir.

### Tarayıcı

3. **Bağlantılar izlenmez.** Sembolik bağlantı ve junction sayılır (`stats.links`), içine girilmez. Dosya ucu, açmadan önce çözülmüş yolun hâlâ kökte olduğunu yeniden denetler. Tarandıktan sonra bağlantıya çevrilen klasör `403 outside-project` ve `detail: link` döner.
4. **Boy sınırları.** Kaynak dosyası 1 MiB'e, kilit dosyası 16 MiB'e kadar okunur. Büyük depolarda kilit dosyası 1 MiB'i kolayca geçer; kesin sürümler oradan gelir.
5. **Değerler okunmaz.**
   - `.env` ailesinden yalnız satır başındaki adlar dedektöre ulaşır.
   - Ortam değişkeninin kanıt alıntısı kaynak satırından alınmaz, addan yeniden kurulur (`process.env.NAME`). Böylece kodda yazılı bir varsayılan değer de haritaya girmez.
   - Bildirim dosyalarının kanıt satırları süzgeçten geçer: git adresindeki belirteç ve kayıt defteri satırı gizlenir, satır kırpılır.
6. **Okumayı atlama.** Boyu ve değişme zamanı aynı kalan dosya hiç okunmaz (`file_index.mtime`, göç 005).
   - Saklanan çıkarımlar bir sürüm taşır: çıkarıcı sürümü, dedektör listesi ve bağlam anahtarı (`ctxKey`: paket yöneticileri ve proje klasörleri).
   - Sürüm değişince dosya yeniden çözümlenir.
7. **README'deki komutlar.** Çalıştırma komutu yalnız kabuk dilli ya da dili yazılmamış çitli bloklardan alınır. `cd`, `export` ve `cp` gibi kabuk adımları komut sayılmaz.
8. **Python ad alanı paketleri.** `__init__.py` olmayan klasör yalnız ad alanı parçasıdır. Aynı adlı modül, düzenli paket, standart kütüphane modülü ya da bildirilmiş dağıtım ondan önce gelir (PEP 420). Örnek: `alembic/env.py` içindeki `from alembic import context` projenin `alembic/` klasörüne değil Alembic kütüphanesine bağlanır.

### Dizin, depo ve akış

9. **Depo yalnız son haritayı tutar** (docs/05 §5). Dosya dizini ayrı tabloda durur (`file_index`).
10. **Yazma aralığı.** Harita depoya en çok 5 saniyede bir yazılır (`SAVE_EVERY_MS`). Tam tarama hemen yazılır, kapanışta yazılmamış son sürüm yazılır. Kapanış bir kez çalışır.
11. **İlerleme.** Yalnız tam tarama `scan.progress` yayar; artımlı güncelleme yaymaz. Özetin `scanning` alanı tam tarama başlarken açılır, `map.changed` ya da `scan.failed` gönderilmeden hemen önce kapanır. Böylece yeni haritaya cevap olarak okunan özet, izleyici daha kurulurken "taranıyor" demez.
12. **Fark sınırı.** `map.changed` en çok 2.000 kimlik taşır (`MAP_DIFF_IDS_MAX`). Aşarsa boş listeler ve `truncated: true` gider, arayüz haritayı yeniden ister.
13. **Düşen tarama.** Yeni akış iletisi `scan.failed`: klasör silindiyse ya da okunamadıysa eski harita yerinde kalır, arayüz bunu söyler.
14. **Ne zaman taranır.** Motor bir projeyi, ondan son 10 dakikada canlı bir kanal duyulduysa tarar ve izler: kanca, telemetri, durum satırı, mod ya da MCP. İçe aktarılan geçmiş ve demo oturumları taramayı başlatmaz; elle tarama `POST …/scan` ile yapılır.

### Uçlar

15. **Harita yoksa** öğe listesi, öğe ayrıntısı, mercek, etki ve dosya uçları `409 conflict` döner, `detail: map-not-ready`. Özet ucu (`…/map`) haritasız da cevap verir: tarama sürüyor mu, düştü mü.
16. **Dosya ucunun retleri:**
    - kök dışı yol `403 outside-project`, `detail: path`;
    - köke dışarı çıkan bağlantı `403 outside-project`, `detail: link`;
    - hassas, ikili ya da çok büyük dosya yeni kod `403 file-hidden`, `detail: sensitive | binary | large`;
    - haritada olmayan ya da yok sayılan dosya `404`, `detail: path`.

### Komut satırı ve kütüphaneler

17. **`scan <klasör>` motor olmadan çalışır.** Klasörü bu süreçte tarar, özeti yazdırır. Hiçbir şey saklanmaz, hiçbir yere gönderilmez. docs/04 §5'teki "karne özeti" karneyle birlikte A7'de eklenir.
18. **`Registry` portu.** Port ve kapalı uygulaması `OfflineRegistry` `core`'dadır (`Clock` gibi). Motor bağlantısı ve açık uygulama açık sorgusuyla A7.8'de gelir.

### Harita sayfası

19. **A5'te `@xyflow/react` yok.** Katman kutuları CSS ızgarasında, sabit yerlerde çizilir; katmanlar arası akış liste olarak gösterilir. Kutular arasındaki çizim A6.8'de mimari mercekle gelir.
20. **Kapsam satırı pencerenin altında durur** ("her zaman görünür", docs/17 §3). Sayfa kaydırılırken altında kendi yüksekliği kadar pay bırakılır (`scroll-padding-bottom`), klavye odağı satırın arkasına düşmez (WCAG 2.2, 2.4.11).

## Seçilmeyen seçenekler

- **`.gitignore` için kendi eşleyicimiz:** git'in kenar durumları çok. Yanlış yok sayılan bir dosya haritayı bozar.
- **`.env` değerlerini okuyup süzmek:** değer hiç okunmazsa sızacak bir şey de olmaz.
- **Her güncellemede haritayı yazmak:** büyük haritada saniyede birkaç kez yazmak gereksiz yük getirir. Kaybolan bir şey de yok, çünkü harita dosyalardan yeniden kurulur.
- **Python'da yerel klasörü her zaman önce saymak:** Alembic gibi yaygın düzenlerde kütüphaneye giden içe aktarma yerel klasöre bağlanır ve kullanım sayısı sıfır çıkar.
- **Her oturumda taramak:** içe aktarılan eski oturumlar, artık var olmayan klasörleri taratırdı.
- **A5'te React Flow:** katman kutuları için gerekmiyor. Çizimin asıl işi (akış okları, kümeleme) A6.8'de.

## Etkisi

- **Dokümanlar:**
  - docs/04 §5: `scan` satırı. docs/04 §7: `file-hidden` kodu.
  - docs/10 §2, §5 ve §9: bağlantılar, boy sınırları, okumayı atlama, Python ad alanı, yazma aralığı, tarama koşulu, fark sınırı ve `scan.failed`.
  - docs/17 §3: A5 çizimi.
  - docs/18 §4 ve §5: `map-not-ready`, dosya ucunun retleri, `scan.failed`, `truncated`.
- **Testler:** BRM-TARAYICI, BRM-CIZGE, BRM-DEDEKTOR, ENT-DIZIN, ENT-API, GUV-YOL, GUV-SIR, GUV-YEREL, ALT-HARITA, PRF-TARAMA.
- **Değişmez ilkeler:** dokunmuyor. Dış istek kapalı (`OfflineRegistry`), ortam değişkeni değerleri okunmuyor, sunucu ve uçların koruması aynı.

## Enes'in onayı

Gerekmiyor.
