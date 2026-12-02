---
tags: [karar, arayuz]
updated: 2026-11-25
---

# 0039 · Binada çizgi film hareketi

- **Tarih:** 2026-11-24
- **Aşama ve iş:** A13 sonrası, Atölye ([[0035-atolye-piksel-bina]], [[0038-ust-cubuk-sigan-bina]])
- **Durum:** kabul edildi. Hareket katmanı 2026-11-24'te geldi. Enes 2026-11-25'te stil karesi A'yı seçti ("A seçeneği okey"); katlar, çatı, gökyüzü, sokak ve sekiz kişi bu üslupla yeniden üretildi (`apps/web/src/workshop/art/SOURCES.md`). Kişiler A'ya uymadı ve katlar boş kaldı; düzeltmesi [[0040-kat-sakinleri-ve-chibi-kisiler]].
- **Tür:** plandan sapma (docs/17 §7 "Hareket")

## Bağlam

- Enes (2026-11-24): "Şu anki ekran yapısı güzel fakat ana ekrandaki stüdyonun pikselleri ve animasyonları çok basit kalmış. Biraz daha cartoon havası ver."
- Sahnede yalnız yürüme, asansör ve yazarken bir piksellik baş sallama vardı. Kişiler ve balon dururken hiç kıpırdamıyordu.

## Seçenekler

- (a) **Yalnız yeni çizim.** Kişiler ve katlar çizgi film üslubuyla yeniden üretilir; hareket aynı kalır. Sahne yine donuk durur.
- (b) **Yalnız hareket.** Çizim aynı kalır; kişilere ve ajanın çevresine çizgi film hareketleri eklenir. Hemen görünür, yeni görsel gerekmez.
- (c) **İkisi birlikte, iki adımda.** Önce hareket katmanı, sonra Enes'in seçeceği stil karesine göre yeni çizim.

## Karar

(c). Hareket katmanı şimdi:

- **Kişiler:** yürürken her iki adımda bir piksel zıplar; durunca ezilip esner. Ayakta duran nefes alır, oturan yazarken sallanır, kapıda bekleyen kıpırdanır.
- **Balon:** kuyruğundan fırlayarak açılır, sonra hafifçe süzülür.
- **Ajanın çevresinde, balonun söylediğini tekrar eden bir dokunuş:**
  - çalışırken masadan yükselen kod işaretleri;
  - okurken sayfalar;
  - izin beklerken ter damlası;
  - sıra kullanıcıdayken bir kez konfeti ve yanıp sönen yıldızlar;
  - hata olunca başından duman;
  - sessizken üç nokta.
- **Sahne:** asansör kabini varınca esner, giderken tepesindeki lamba yanıp söner; gökte iki bulut kayar.
- **Kurallar:**
  - Hepsi adımlıdır (saniyede ~8 kare) ve sanat pikseli cinsinden hareket eder.
  - Dokunuşlar ekran okuyucudan gizlidir; aynı bilgi rehberde sözcükle vardır.
  - `prefers-reduced-motion` açıkken hiçbiri yoktur.

Çizim adımı:

- İki stil karesi üretildi: A (iri kafalı, sevimli) ve B (üç baş boyunda, abartılı pozlar). Enes A'yı seçti.
- On iki kat, çatı, gökyüzü, sokak ve sekiz kişinin beşer duruşu A üslubuyla yeniden üretildi:
  - her nesnede koyu kontur, canlı renkler, sıcak ışık;
  - kişilerde iri kafa, iri göz ve kızarık yanak.
- Binanın ölçüleri değişmesin diye katlar eski yüksekliklerine getirildi; yalnız yedi katın zemin satırı bir piksel kaydı (resmin kendi zemini).
- Kişiler resimde değil, durumu gösteren ayrı figürler olarak kalır.
- `tools/pixel-art-lib.ts`: zemin satırı artık tabanın en sık renginden bulunuyor. Tek orta piksel, üstünde eşya duran katta (alet atölyesi) tabanı kaçırıyordu; eski çizimler için sonuç aynı.

## Gerekçe

- Hareket katmanı her çizimle çalışır; çizim seçimi beklenirken sahne canlanır.
- Dokunuş yalnız balonu tekrar eder: resim yine hiçbir bilginin tek yeri değildir (İ-9, docs/17).
- Çizgi film üslubu piksel ızgarasında kalır; boyalı ya da "yapay zekâ gibi" görünüm daha önce reddedildi.

## Etkisi

- `apps/web/src/workshop/motion.ts` (`hopOf`, `fxOf`), `pixel.tsx` (`Effect`, `Cloud`), `building.tsx`, `styles.css` (`toon-*`).
- `motion.test.ts`: zıplama ve dokunuş eşlemesi için yeni testler.
- docs/17 §7 ve `apps/web/DESIGN.md` hareket satırları güncellenir.
