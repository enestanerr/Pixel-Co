---
tags: [karar, arayuz]
updated: 2026-11-25
---

# 0041 · Katlar stil karesinin kendisinden

- **Tarih:** 2026-11-25
- **Aşama ve iş:** A13 sonrası, Atölye ([[0040-kat-sakinleri-ve-chibi-kisiler]])
- **Durum:** kabul edildi
- **Tür:** plandan sapma (docs/17 §7, karar 0039 ve 0040'ın çizim adımının düzeltmesi)

## Bağlam

- Enes, 0040'tan sonra stil karesi A ile ekranı yan yana koyup sordu: "Sence bunlar aynı mı?"
- Değildi. Aynı yükseklikte yan yana bakınca dört fark çıktı:
  - **Odalar başka çizimdi.** Katlar A'nın üslubunda baştan çizilmişti. Eşyalar, renkler ve odanın kalabalığı A'dakinden farklıydı.
  - **Oran farklıydı.** Bizim katlarımız alçak ve hep aynı boydaydı. A'nın katları geniş ve yüksek, üst kat en yükseği. Bu yüzden bina ekrana sığınca üstünde boş bir gökyüzü şeridi kalıyordu.
  - **Kişiler küçüktü.** A'da ayakta duran biri katın üçte ikisi kadar; bizde yarısından azdı.
  - **Asansör düz bir şeritti.** A'da asansör parlak bir cam tüp.
- 0040'ta da aynı hata yapılmıştı: kare "taklit" ettirildi ve sonuç kareye benzer sanıldı.

## Seçenekler

- (a) Odaları A'nın üslubunda bir kez daha çizdirmek. Bu iki kez denendi ve iki kez de A'ya benzemedi.
- (b) Odaları A'nın kendisinden kesmek. Modele yalnız içlerindeki kişileri sildirmek, binayı A'nın oranlarıyla kurmak.

## Karar

(b).

- **Odalar:**
  - A'daki dokuz oda (dört sol, beş sağ kanat) A'dan kesildi.
  - Model iki düzenleme geçişi yaptı: önce kişileri, balonları ve Z'leri sildi, sonra geride kalan sandalyeleri, boş tekerlekli sandalyeyi ve yerdeki eşyaları.
  - A'da olmayan üç oda (dış bağlantılar için yükleme alanı, araçlar için alet atölyesi, bulgulu kat için yarım kat) A'nın kesitlerinin üstüne çizdirildi. Duvar, lamba, sütun ve döşeme olduğu gibi kaldı.
  - Ayrıntılar ve istemler: `apps/web/src/workshop/art/SOURCES.md`.
- **Ayna:** Sağ kanadın odaları depoya aynalanmış kaydedildi; sağ kanat çizilirken yeniden çevrilir. Böylece depodaki "resmin sağ kenarı asansördedir" kuralı bozulmadı ve odalar A'daki yönüyle görünür.
- **Oranlar:**
  - Katların boyu A'dan gelir: 372 piksel genişlikte 82 (en üst kat), 69, 68, 61–67 ve 63 (bodrum).
  - İki kanatlı bina 786 × 438 olur. Bu, sahnenin oranına yakın olduğundan 1920 genişlikte gökyüzü şeridi kalmaz.
- **Kişiler:**
  - 0,5 yerine 0,6 boyda çizilir (`PERSON_SCALE`).
  - Asansör kabini kişiler sığsın diye 38'den 52 piksele çıktı.
- **Sakinlerin yeri:**
  - Her odanın kendi yerleri vardır (`SLOTS`): açık zeminde, A'daki kişilerin bulunduğu yerlere yakın.
  - Masadaki kişi ajanın masasından ve yanındaki üç yardımcıdan her zaman uzak durur. Bunu `layout.test.ts` denetler.
- **Asansör:** Cam tüp oldu. İki koyu duvarın arasında sert geçişli mavi bantlar var: solda parlak bir yansıma, sağda ince ikinci bir yansıma.
- **Araç düzeltmesi:** `groundLine` (tools/pixel-art-lib.ts) iki tonlu döşemelerde en alt satırı veriyordu. Artık taş renkli satırı arar ve satırın en az %70'inde görmesini yeterli sayar, çünkü eşya ayakları döşemenin üstünü örter.

## Gerekçe

- Onaylanan şey A'nın kendisiydi. "A gibi çizilmiş" iki deneme A'ya benzemedi. Kaynağı A yapmak bu farkı ortadan kaldırır.
- Model en iyi "bu resmi olduğu gibi koru, yalnız şunu sil" düzenlemesini yapıyor. Baştan çizimde oranı ve eşyayı kendi bildiği gibi değiştiriyor.

## Doğrulama

- 1920 genişlikte ekran, A ile aynı yükseklikte yan yana kondu. Odalar, kat oranları, asansörün yeri, sokak ve bodrum A ile aynı. Kat kat yakından da kıyaslandı.
- Kalan farklar:
  - Üst katlarda kişiler A'dakinin yaklaşık dörtte üçü boyunda, alt katlarda neredeyse aynı. Daha büyütmek alçak katlarda başı tavana değdirir.
  - A'da katta üç kişi var; bizde iki kişi (ajanın katında bir sakin, ajan ve yardımcıları).
  - Sakin oturan kişi kendi küçük masasıyla gelir; odanın masası boş kalabilir.
  - Sessiz katlarda sakin uyuklar (0040). A'da yalnız bir kişi uyuyor.

## Etkisi

- `art/*.png` (on iki kat), `art-sizes.ts`, `art/SOURCES.md`.
- `layout.ts` (`PERSON_SCALE`, `CAR_H`, `SLOTS`, `slotsOf`; `AMBIENT_AT` ve `BREAK_AT` kalktı) ve testi.
- `building.tsx` (kişi boyu, sakinlerin yeri), `styles.css` (cam asansör), `tools/pixel-art-lib.ts` (`groundLine`).
- `layout.test.ts`: beklenen değerler yeni kat boylarıyla elle yeniden hesaplandı. Gerekçe ILERLEME'de.
