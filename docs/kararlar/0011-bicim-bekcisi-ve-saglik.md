# 0011 · Biçim bekçisi ve sağlık ucu

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A2.10
- **Durum:** kabul edildi
- **Tür:** doküman boşluğunu doldurma

## Bağlam

docs/06 §8 biçim bekçisini, docs/04 §11 ve docs/18 §3 sağlık ucunu tanımlar. Yazarken şu noktalar açık kaldı:

1. "Tanınma" neyi sayar? OTLP'de `tool_result` gibi bilinen ama olaya dönüştürülmeyen kayıtlar var (hook kanalı bağlıyken yinelenen bilgi). Eşleyiciler hoşgörülü: eksik sayı sıfır olur, eksik araç adı `unknown`. Bu durumda "olaya dönüştü mü" sorusu bozuk bir yükü gözden kaçırır.
2. Son 200 kayıtta %80 kuralı ilk kayıtta da geçerli mi? Tek bir bilinmeyen kayıt oranı %0 yapar.
3. Kayıt dosyalarında (transcript) kayıt başına sonuç yok; içe aktarma yalnız toplamları verir.
4. Sürüm nereden okunacak? Belge "durum satırında `version`, telemetride `app.version`" der. Örnek dışa aktarmada sürüm kayıtta değil, kaynakta `service.version` olarak bulunur.
5. Bilinmeyen olay adları ajanın gönderdiği dizgilerdir; sağlık raporuna olduğu gibi girmemeli.

## Karar

1. **Tanınma = ad biliniyor + zorunlu alanlar var + gövde okunabildi.** Denetimler bağdaştırıcıdadır (`checkClaudeCodeHook`, `checkClaudeCodeStatusLine`, `checkOtlpLogs`) ve eşleyiciden ayrıdır. Eşleyici hoşgörülü kalır, denetim değişikliği fark eder. Zorunlu alanlar:
   - kancalarda her olay için `session_id`, araç olaylarında `tool_use_id` ve `tool_name`, izin olaylarında `tool_name`, alt ajanda `agent_id`, görevde `task_id`, model değişiminde `to_model`;
   - durum satırında `session_id`, `model`, `context_window`;
   - OTLP'de `session.id`, `api_request` için ayrıca `model`, `input_tokens`, `output_tokens`.

   Okunamayan gövde (bozuk JSON, yanlış içerik türü, sınırı aşan OTLP gövdesi) da kanalda tanınmayan kayıt sayılır. Bir test, her örnek kanca için denetimin ve eşleyicinin aynı kararı verdiğini doğrular.
2. **En az 20 kayıt.** Oran son 200 kayıt üzerinden alınır. Kanal ancak pencerede en az 20 kayıt varken oran %80'in altındaysa "düşük" sayılır.
3. **Kayıt dosyası kanalı içe aktarma başınadır.** Son içe aktarmanın satırları pencere, tanınan satırları oran olur. Hiç dosya okumayan bir içe aktarma pencereyi değiştirmez.
4. **Sürüm kaynakları:** durum satırının `version` alanı ve OTLP kaynağının `service.version` özniteliği. Kancalar sürüm taşımaz. Son görülen sürüm `setting` tablosunda `agent.version.<ajan>` anahtarıyla saklanır ve motor yeniden başlayınca geri yüklenir. Sayaçlar bellektedir ve yeniden başlatmada sıfırlanır.
5. **Yalnız adlar.** Bir denetim değer taşımaz, yalnız olay ve alan adı taşır. Tanımlayıcıya benzemeyen ad (`[A-Za-z0-9_.:-]{1,64}` dışı) `<?>` olur. Kanal başına en çok 50 farklı ad tutulur, fazlası `<other>` altında sayılır. Raporda en sık 10 ad görünür.

Sağlık cevabı (`packages/core/src/api/health.ts`) şunları içerir:

- `version`, `startedAt`, `uptimeMs`;
- `lastEventAt`: kanal başına depolanan en yeni olay zamanı;
- `queue`: kuyruk uzunluğu;
- `dropped`: kuyruğun attığı olaylar;
- `storeBytes`: veritabanı, WAL ve paylaşımlı bellek dosyaları;
- `format[]`: kanal başına alınan, tanınan, pencere, oran, düşük mü, tanınmayan adlar, eksik alanlar ve okunamayan gövdeler;
- `agents[]`: ajan sürümleri.

`seyir doctor` motor cevap verirken bu bilgileri yazar. Atölye'deki uyarı, Atölye'yle birlikte A3'te gelir ve `low` bayrağını okur.

## Seçilmeyen seçenekler

- **"Olaya dönüştü mü"yu ölçmek:** bilinen ama yok sayılan OTLP kayıtları oranı haksız düşürür. Sıfıra dönen eksik sayılar ise hiç görünmez.
- **İlk kayıttan itibaren uyarmak:** tek bir bozuk kayıt "Claude Code güncellenmiş olabilir" uyarısı çıkarır.
- **Sayaçları depoya yazmak:** her kayıtta bir yazma demektir. Sorun anlıktır ve motor çalışırken görülür. Kalıcı olması gereken tek bilgi sürümdür.

## Etkisi

- docs/06 §8 ve docs/18 §3 güncellendi.
- Testler: `packages/adapters/src/claude-code/format.test.ts` (5, BRM-KANCA ve BRM-OTEL), `packages/engine/test/health.test.ts` (7, ENT-ALICI ve ENT-API), `apps/cli/test/engine.test.ts` içinde `doctor` (1).
