# 0010 · Tekrar oynatma: biçim, zaman ve kapsam

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A2.9
- **Durum:** kabul edildi
- **Tür:** doküman boşluğunu doldurma ve plandan sapma

## Bağlam

docs/19 §6 tekrar oynatmayı üç cümleyle tanımlar: `seyir replay <dosya> [--speed 10]` gövdeleri aynı uçlara yeniden gönderir, sabit saatle sonuç belirlenimcidir, `--print-feed tr|en` motor başlatmadan anlatım satırlarını yazdırır. Yazarken dört nokta açık kaldı:

1. Dosya kaydedicinin yazdığı satırları içerir (`ts`, `endpoint`, `body`). Bir satır API yoluna da işaret edebilir mi?
2. Kancalar zaman taşımaz, motor onları varışta damgalar. OTLP kayıtları ve durum satırındaki sıfırlanma anları ise kendi zamanlarını taşır. Bugün oynatılan bir akışta bu iki grup nasıl aynı zamana oturacak? `--speed 10` ile kancalar on kat sık gelirken OTLP zamanları kayıttaki aralıklarla kalırsa kullanım kayıtları oturum bittikten sonraya düşer. Bu sorun ilk komut satırı testinde görüldü.
3. `--print-feed` anlatıcıya dayanır, anlatıcı ise A3.2'de yazılır.
4. Aynı akışı aynı depoya ikinci kez oynatmak ne yapar?

## Karar

1. **Yalnız alım yolları.** Satır şeması (`packages/core/src/replay`) yolun `/ingest/` ile başlamasını ister. Motor yalnız bildiği dört alım yoluna gönderir (`INGEST_PATHS`); diğer satırlar atlanır ve sayılır. Bir oynatma dosyası API'ye, kuruluma ya da durdurma ucuna ulaşamaz. Gönderim her zaman `127.0.0.1` üzerindeki motora, onun belirteciyle yapılır.
2. **Zaman eşlemesi.** Komut satırı akışı "şimdi" başlatır. Kayıttaki `t` anı `şimdi + (t − ilk satır) / hız` olur. Bu eşleme OTLP kayıt ve veri noktası zamanlarına (`timeUnixNano`, `observedTimeUnixNano`, `startTimeUnixNano`; nanosaniye artığı korunur) ve satırın kendi zamanına uygulanır. Böylece kullanım kayıtları, varışta damgalanan kancalarla aynı hızda ilerler. Durum satırındaki `resets_at` hesabın penceresine aittir: yalnız kaydırılır, hızla kısalmaz. Testte motorun saati her satırdan önce satırın kayıtlı zamanına kurulur (`before` geri çağrısı); böylece aynı akış her koşuda aynı olayları üretir.
3. **`--print-feed` anlatıcıyla gelir (A3.2).** A2.9'da komut yalnız `<dosya>` ve `--speed` (0'dan büyük, en çok 1000) alır.
4. **İkinci oynatma tekilleşir, ama yalnız kimliği olanlar.** Araç çağrıları (`tool_use_id`) ve API istekleri (`request_id`) tekilleştirilir. Kimliği olmayan kancalar (oturum başlangıcı, istem, tur sonu, bildirim) yeniden eklenir. Gerçek ajan aynı kancayı iki kez göndermediği için bu, ürünün değil gösterinin sorunudur. Gösteri kipi ve ilk açılıştaki örnek oturum (A3) her oynatmaya yeni bir oturum kimliği vermelidir; bu iş A3'e not edildi.

Akışlar elle yazıldı: her değer (belirteç sayıları, maliyetler, süreler, yollar) tek tek seçildi. TKR-OYNAT testi beklenen toplamları bu değerlerden elle toplar; sistemin çıktısından kopyalanan bir `expected` dosyası yoktur. Akış dosyaları ajanın kayıt dosyasını (transcript) içermez. Oturumun tamamı belgelenmiş üç kanaldan kurulur (İ-04).

## Seçilmeyen seçenekler

- **Kayıttaki zamanları olduğu gibi göndermek:** OTLP kullanımı kayıt gününe yazılır, kancalar bugüne. Bu durumda gösteride kullanım "geçmişte" görünür.
- **Sabit kaydırma (hızı hesaba katmadan):** `--speed 1000` ile 40 saniyelik bir akış 40 milisaniyede biter, ama kullanım kayıtları 24 saniye sonraya düşer.
- **Her satırı motorun saatine göre yeniden damgalatmak (OTLP zamanını silmek):** bağdaştırıcının kendi zamanını kullanma davranışı sınanmamış olur.
- **API yollarına da izin vermek:** oynatma dosyası yazan uçlara erişebilirdi. Dosya dışarıdan gelebilir (paylaşılan bir gösteri).

## Etkisi

- `fixtures/replays/`: `ozellik-ekleme.jsonl` (16 satır), `hata-duzeltme.jsonl` (15), `alt-ajan-izin.jsonl` (21); içerik özeti klasördeki README'de.
- docs/19 §6 güncellendi.
- Testler: `packages/core/src/replay/replay.test.ts` (5), `packages/engine/test/replay.test.ts` (5), `apps/cli/test/engine.test.ts` içinde 2 (TKR-OYNAT). Uyarılar A4'te yazılınca TKR-OYNAT karşılaştırmasına eklenir (docs/05 §7).
