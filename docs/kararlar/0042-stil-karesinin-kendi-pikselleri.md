---
tags: [karar, arayuz]
updated: 2026-11-25
---

# 0042 · Stil karesinin kendi pikselleri: canlılık, keskinlik, doygunluk

- **Tarih:** 2026-11-25
- **Aşama ve iş:** A13 sonrası, Atölye ([[0041-katlar-stil-karesinin-kendisi]])
- **Durum:** kabul edildi
- **Tür:** plandan sapma (0041'in çizim adımının düzeltmesi)

## Bağlam

- Enes, 0041'den sonra ekranı A karesiyle yan yana koydu: "İki görsel arasında çok ciddi canlılık, keskinlik ve doygunluk farkları var."
- Haklıydı. Ölçüm, A'nın aynı yerine göre, uygulamanın 1920 genişlikte çizdiği boyda yapıldı. Kişisiz tavan şeridinde:
  - Doygunluk %90–104.
  - Parlaklık %94–108.
  - Kenar keskinliği %78–94.
  - Ortalama renk farkı 26–44 (0–255 ölçeğinde).
- Kayıp iki yerden geliyordu:
  - **Modelin düzenleme geçişi.** Resmi açıyordu (+%12 parlaklık), kontrastı düşürüyordu, kenarları yaklaşık %31 yumuşatıyordu ve rengi yer yer kaydırıyordu.
  - **İşleme.** Resim 372 piksele ve 96 renge indiriliyor, sonra ekranda 1,9 kat büyütülüyordu. Doygunluk %8 düşüyor, resim bloklaşıyordu.
- Çatı, gök ve sokak da üretilmiş bir sayfadan aynı işlemle geliyordu. Bunlarda başka sorunlar da vardı:
  - Çatının son 8 satırı saydamdı, bu yüzden çatıyla üst kat arasında gök şeridi kalıyordu.
  - Asansör CSS'le çizilmiş düz bir tüptü.
  - Toprak düz bir renkti.

## Seçenekler

- (a) İşlemi gevşetmek: daha çok renk, daha ince ızgara. Ancak düzenleme geçişinin kaybı yine kalır.
- (b) Karenin piksellerini korumak, düzenlemeden yalnız değişen yeri almak ve resimleri iki kat çözünürlükte saklamak. Çatı, sokak, toprak ve asansörü de karenin kendisinden kesmek.

## Karar

(b). Komutlar ve kutular `apps/web/src/workshop/art/SOURCES.md` içinde.

- **Katlar (`pixel-art.ts patch`):**
  - Özgün kesit ile düzenlenmiş kesit 8 × 8 bloklarda karşılaştırılır.
  - Düzenlemenin renk kayması iki adımda giderilir: blok ortalamalarına en küçük kareler doğrusu, sonra 8 blok yarıçapında yerel ortanca kayma.
  - Kaymadan sonra 40'tan fazla ayrılan bloklar silinen kişilerdir. Bunlar ve bir blok çevreleri düzenlemeden, renkleri düzeltilerek alınır. Kalan her piksel karenin kendisidir.
  - Düzenlemeden alınan pay %6–36.
  - A'da olmayan üç oda düzenlemeden bütünüyle alınır (`--whole`).
  - Kesitin üst ve alt 3 satırı her zaman karedendir (`--edge 3`). Düzenleme sayfasının macenta ayraçları son satıra karışıyordu.
- **Çözünürlük:**
  - Katlar 744 piksel genişlikte, yani sanat pikselinin iki katında saklanır. Bunlara çatı, sokak, toprak ve asansör de girer.
  - `manifest --floor-scale 2 --scaled …` boyları sanat pikseline böler.
  - Yarım kat (iskele) artık aynalı saklanır, çünkü sağ kanattaki kesitten gelir.
- **Çatı (`pixel-art.ts frame --sky`):**
  - A'nın sol çatısı kesilir.
  - Arkasındaki gök, bulutlar, uzak şehir ve ağaçlar `cutSky` ile saydam olur. Bu işe yarar, çünkü A'da her nesnenin koyu dış çizgisi var, arka planın yok. Vinç kolunun altındaki kapalı cep bir tohum noktasından temizlenir.
  - Boyu 81 kaldı. Artık son satırına kadar dolu ve üst kata oturuyor.
- **Sokak ve toprak:**
  - A'nın sokağı ve toprağı, iki ızgara arası 639 piksellik dikişsiz döşemedir (`seamless`, 24 sütunluk geçiş).
  - Altındaki derin toprak A'nın kendi rengidir: `#b54e3c`.
- **Sokağın yeri:**
  - Kaldırım lobinin zemin çizgisinden değil, lobi katının altından başlar, çünkü A'da kaldırım alt katın döşemesinin altındadır.
  - Önceki yerinde kaldırım, sol kanadın en alt katının arkasında kalıyordu.
- **Asansör:**
  - A'nın cam tüpünden bantsız bir parça (66 birim) aşağı doğru yinelenir.
  - Her kat sınırında A'nın bandı (8 birim) durur.
- **Gök:** Düz gök rengi, gök resminin üst satırının rengine eşitlendi (`#39a8fc`). Aralarındaki çizgi kalktı.

## Gerekçe

- Onaylanan şey A'nın kendisiydi. Renk ve keskinlik kaybı, A'yı yeniden çizen ya da işleyen adımlardan geliyordu.
- A'nın piksellerini korumak bu kaybı ortadan kaldırır. Model yalnız kişilerin silindiği yerde devreye girer.

## Doğrulama

- Ölçüm, uygulamanın 1920 genişlikte çizdiği boyda, A'nın aynı yeriyle yapıldı. Kapsam dokuz kat, çatı ve sokak:
  - Bütün resimde ortalama renk farkı 47,6'dan 18,0'a indi.
  - Kişisiz tavan şeridinde fark 35,6'dan 11,1'e indi.
  - Doygunluk %97–103, parlaklık %99–103 oldu (lobide %107).
  - Kenar keskinliği %85–99 oldu; önce %78–94'tü.
  - Sokağın farkı 49,5'ten 5,3'e indi.
- Kalan fark kişilerden geliyor: A'nın kişilerinin yerinde bizim karakterlerimiz duruyor.
- Ekran 1920, 1280, 1024 ve telefon boyunda alındı. A ile aynı yükseklikte yan yana kondu; çatı, asansör ve sokak ayrıca yakından kıyaslandı.

## Etkisi

- `art/*.png`: on iki kat, `roof`, `street`, yeni `earth`, `lift` ve `lift-band`. Ayrıca `art-sizes.ts` ve `art/SOURCES.md`.
- `tools/pixel-art-lib.ts`: `shrink`, `patch`, `mirror`, `cutSky`, `hardAlpha` ve `seamless`; `groundLine` iki kat çözünürlüğü de alıyor. Hepsinin testi var.
- `tools/pixel-art.ts`: `patch` ve `frame` komutları, `manifest --floor-scale/--scaled`.
- `building.tsx` (toprak, asansör resmi, gök rengi), `styles.css` (asansör) ve `layout.ts` (sokağın yeri).
- `layout.test.ts`: sokak beklenenleri ve bir yükseklik elle yeniden hesaplandı. Gerekçe ILERLEME'de.
