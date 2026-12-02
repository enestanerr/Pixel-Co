# 0009 · Komut satırı ve motor süreci

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A2.8
- **Durum:** kabul edildi
- **Tür:** doküman boşluğunu doldurma ve belgeden farklı davranış

## Bağlam

docs/04 §5 komutları, §7 dosyaları ve ortam değişkenlerini, §11 motor günlüğünü tanımlar. Komut satırını yazarken dokümanın açık bıraktığı ya da olduğu gibi uygulanamayan noktalar çıktı:

1. `seyir stop` ve `seyir import` çalışan motorla konuşmalı, ama docs/18'de bu işler için uç yok.
2. `stop` süreci nasıl durduracak? Kilit dosyasındaki pid'e sinyal göndermek mi?
3. `seyir start` motoru arka planda başlatır; bunun yolu ve bekleme süresi yazılmamış.
4. PLAN A2.8 listesinde `statusline` yok, ama docs/04 §5'te var ve A2.7'deki durum satırı sarmalaması (karar 0008) bu komuta dayanır.
5. PLAN A2.8 listesinde `replay` var, ama oynatıcının kendisi A2.9'da yazılıyor.
6. Kurulum motor kapalıyken de çalışmalı mı? Etkileşimsiz ortamda onay nasıl alınacak?
7. Testler ve aynı makinedeki paralel denemeler sabit 47318 portuyla çakışır.
8. Windows'ta tarayıcıyı açmanın güvenli yolu (adres kabukta yorumlanmamalı).
9. §11, günlükte "her satırda `sessionId`, `projectId`, olay türü, süre" ister. Olay başına satır, PRF-ALIM hızında (200 olay/sn) depoya yazılanı ikinci kez diske yazar.
10. Komut satırı motora HTTP ile konuşur, ama İ-01'e göre HTTP yalnız motor paketinde olabilir.

## Karar

1. **İki denetim ucu:** `POST /api/v1/engine/stop` önce `202 { stopping: true }` döner, motor cevaptan 100 ms sonra kapanır. `POST /api/v1/import` `{ dir? }` alır, yol mutlak olmalıdır (göreli yol `422`, `detail: dir`). Aynı anda tek içe aktarma çalışır, ikincisi `409` alır (`detail: import`). Gövde 8 KB ile sınırlı. İki uç da belirteç ister ve `Host`/`Origin` denetiminden geçer.
2. **`stop` yalnız bu uçla durdurur, pid'e sinyal göndermez.** Motor 10 saniyede kapanmazsa komut "yanıt vermiyor" der ve pid'i yazar, süreci kullanıcı kapatır. Gerekçe: kilit dosyasındaki pid bu arada başka bir sürece verilmiş olabilir.
3. **Arka plan başlatma:** `start`, kendini `start --foreground --no-open` argümanlarıyla ayrık, pencere açmayan bir alt süreç olarak başlatır. Ardından kilit dosyası ve belirteç okunana kadar 10 saniye bekler. Motor zaten çalışıyorsa yalnız Atölye'yi açar. Port doluysa başka port denemez, söyler ve `SEYIR_PORT`'u önerir (docs/04 §4). Alt süreç hemen çıkarsa nedeni motor günlüğünün son satırındaki koddan okunur.
4. **`statusline` A2.8'de yazıldı.** Komut standart girdiyi (en fazla 1 MiB) 150 ms sınırla motora iletir. `--wrap '<komut>'` ile eski komutu POSIX kabukla çalıştırır (Windows'ta Git Bash `bash`, 5 saniye sınır) ve çıktısını olduğu gibi yazar. Sarmalanacak komut yoksa `<ürün> ●` (motor bağlı) ya da `○` yazar. Ajanın ekranını bozmamak için bilinmeyen seçenek dışında her durumda `0` ile çıkar.
5. **`replay` komutu oynatıcıyla birlikte A2.9'da gelir.**
6. **Kurulum motor kapalıyken de çalışır.** Motor açıksa onun uçları kullanılır. Kapalıysa aynı `SetupService` komut satırı sürecinde çalışır: aynı depo, aynı belirteç dosyası, `SEYIR_PORT` > `config.json` > 47318 sırasıyla çözülen port. Fark gösterilir ve `[e/H]` diye sorulur. Sorulacak bir terminal yoksa yazmaz, `--yes` ister. `--level` yalnız 1 alır, seviye 2 ve 3 kendi aşamalarında açılır.
7. **`SEYIR_PORT=0` boş bir port demektir.** Kilit dosyası gerçek portu yazar, komut satırı motoru oradan bulur.
8. **Tarayıcı:** Windows'ta `powershell -NoProfile -NonInteractive -EncodedCommand` ile `Start-Process '<adres>'` çalışır; adres UTF-16 base64 olarak gider, kabukta yorumlanmaz. macOS'ta `open`, Linux'ta `xdg-open`, her biri argüman listesiyle. `--no-open` ya da `SEYIR_NO_OPEN` (boş ve `0` dışında bir değer) açmayı kapatır.
9. **Günlük:** JSON satırlarıdır ve yalnız sabit ileti adları ile kodlar taşır (`started`, `stopped`, `start-failed`, `internal`). Hata iletisi değil, kodu ya da sınıf adı yazılır. Dosya 5 MB'ı geçince `engine.log.1` olur. `SEYIR_LOG_LEVEL` (`debug`, `info`, `warn`, `error`; varsayılan `info`) altındaki satırları atar. Olay başına satır yalnız `debug` düzeyinde yazılır ve yalnız `kind`, `channel`, `session` (ajanın oturum kimliği) taşır. Proje kimliği olay anında henüz bilinmeyebilir (oturum izleyicisi sonra bağlar), olay süresi de depodaki olayda zaten vardır.
10. **İstemci motor paketinde:** `EngineClient`, `findEngine`, `readToken` ve `signInUrl` motor paketindedir. Komut satırı yalnız motor ve çekirdek paketlerini içe aktarır, kendisi `http` ya da `net` kullanmaz.

## Seçilmeyen seçenekler

- **pid ile durdurma:** pid yeniden kullanılmış olabilir, başka bir süreci öldürme riski var.
- **İçe aktarmayı her zaman komut satırı sürecinde yapmak:** motor açıkken iki süreç aynı SQLite dosyasına yazardı, motorun oturum izleyicisi de içe aktarılanı görmezdi.
- **Kurulumu yalnız motor açıkken yapmak:** ilk kurulumda motor henüz yoktur; motoru salt kurulum için başlatmak gereksiz bir adımdır.
- **Olay başına günlük satırını her düzeyde yazmak:** alım hızında diske ikinci yazma; içerik zaten depoda.
- **Windows'ta `cmd /c start`:** `&`, `^` ve `%` adreste yorumlanır.

## Etkisi

- docs/18 §6'ya iki denetim ucu eklendi.
- docs/04 §5'e komut seçenekleri, §7'ye `SEYIR_PORT=0` ve `SEYIR_LOG_LEVEL` düzeyleri, §11'e olay satırının yalnız `debug` düzeyinde yazıldığı eklendi.
- Testler: `packages/engine/test/runtime.test.ts` (kilit, port, başlatma ve durdurma, günlük, motor içinde içe aktarma) ve `apps/cli/test/engine.test.ts` (komutların uçtan uca davranışı, geçici ev ve ajan klasöründe).
