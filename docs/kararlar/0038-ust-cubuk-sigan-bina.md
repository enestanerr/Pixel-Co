---
tags: [karar, arayuz]
updated: 2026-11-24
---

# 0038 · Bina bütün görünür, üst çubuk ve tek geniş yan panel

- **Tarih:** 2026-11-24
- **Aşama ve iş:** A13 sonrası, Atölye yeniden tasarımı ([[0035-atolye-piksel-bina]], [[0037-uygulama-kabugu-bina-dili]])
- **Durum:** kabul edildi
- **Tür:** plandan sapma; 0037'nin kabuk ve ölçek maddelerinin yerine geçer

## Bağlam

- 0037'den sonra bina sahneyi enine dolduruyordu ama katlar boyunca kayıyordu. Solda bir şerit, sağda dar bir sütun vardı.
- Enes (2026-11-24): "Hala bina kaydırmalı, [başvuru uygulaması] gibi açık değil ve yan barları da hiç beğenmedim!"
- Enes'in başvuru gösterdiği kendi izleme uygulamasında:
  - 4×3 odalı bina, sahneye sığacak kadar küçültülür ve hiç kaymaz;
  - üstte altın plaka düğmeli bir çubuk vardır;
  - sağda tek geniş bir panel vardır: başlık, sayı kutucukları, avatarlı ekip listesi, sekmeler.
- Tek kule uzun ve dardır: 7 katlı bir proje 412 × 606 sanat pikselidir. Geniş bir sahneye bütün olarak sığdırılırsa küçük kalır ve iki yanı boş kalır.

## Seçenekler

- (a) **Tek kule, sahneye sığdır; iki yanı şehir manzarasıyla doldur.** Bina 1,4 kata iner; karakterler küçülür, ekranın üçte ikisi manzara olur.
- (b) **Katları ortadaki asansörün iki yanına, iki kanat olarak diz.** Bina genişler: 786 sanat pikseli. 7 katlı proje 1480 × 854'lük sahneye 1,88 katla sığar.
- (c) **Yeni, geniş kat çizimleri üret.** En iyi görünüm, ama bütün çizimler yeniden üretilir ve kat sayısı değiştikçe yine sığmaz.

## Karar

(b), ölçüye göre seçilerek:

- **Bina:**
  - Bina hiçbir zaman kaymaz; sahneye bütün olarak sığar (`fitBuilding`, `apps/web/src/workshop/layout.ts`).
  - Tek kule ve iki kanat ayrı ayrı ölçülür; hangisi daha büyük çiziliyorsa o seçilir. Eşitlikte tek kule seçilir.
    - Az katlı proje geniş ekranda da tek kule kalır.
    - Telefonda hep tek kuledir.
  - İki kanatta her kat düzeyinde iki kat durur. Soldan sağa ve yukarıdan aşağı okununca katların sırası bozulmaz.
  - Lobi zemin katta, sağ kanattadır; bodrum onun altındadır. Tek kalan kat sağ kanadın tepesinde durur; sol kanadın çatısı bir kat aşağıdadır.
  - Sağ kanat aynalanır: masalar ve kapı asansöre bakar, çatı da aynalanır.
- **Ölçek:**
  - Sahnenin iki kenarı birlikte belirler; en çok 4 kat.
  - Tam cihaz pikseli, ölçeğin onda birinden azını kaybettiriyorsa tam piksel alınır; yoksa kesirli ölçek kullanılır. Başvuru uygulaması da kesirli ölçekle sığdırır. Bütün binanın görünmesi, piksellerin eşit olmasından önce gelir.
  - 0035'in bitiş incelemesinde kesirli ölçek reddedilmişti; bu karar onu bilerek değiştirir.
- **Kabuk:**
  - Sol şerit kalkar; üstte tek bir çubuk vardır:
    - piksel "Seyir";
    - plaka düğmeli sayfalar, geçerli sayfa krem plaka;
    - sağda proje seçici, bağlantı, Sade/Uzman, TR/EN ve zil.
  - 1280–1535 px'te ve telefonda sayfa düğmeleri yalnız simgedir; adları ekran okuyucuya ve üzerine gelince görünen ipucuna kalır.
  - Bağlantı durumu çubukta tek sözcüktür ("Bağlı"). Hangi kanalların bağlı olduğu ipucunda ve ekran okuyucuda yazar.
- **Atölye:**
  - Solda bina sahnesi, sağda tek panel: 1280 px'te 360 px, 1536 px'ten sonra 440 px.
  - Panelin başında:
    - ajanın yüzü;
    - "Şu an" cümlesi, piksel yazıyla;
    - süre, işi yapan ve evre;
    - iki sayı kutucuğu: Sınır [ölçüm] ve Kalan iş [tahmin ya da bilinmiyor].
  - Altında: uyarılar, sorular, Bina rehberi (yüzleriyle ekip satırları), sekmeler (Akış, İlerleme, Yakıt).
  - 1280 px'in altında baş, sahne ve panel alt alta gelir.

## Gerekçe

- Enes'in iki şikâyeti doğrudan karşılanır: bina kaymaz, yan bölmeler başvuru uygulamasındaki gibi tek ve dolu bir panel olur.
- İki kanat, mevcut çizimleri yeniden üretmeden geniş ekranı doldurur. Kat sayısı ne olursa olsun bina sığar.
- Hangi şeklin seçileceği bir ölçüme bağlıdır ve elle hesaplanmış testlerle sınanır.

## Etkisi

- `apps/web/src/workshop/layout.ts`, `building.tsx`, `guide.tsx`; `apps/web/src/shell.tsx`, `pages/workshop.tsx`, `styles.css`, `alerts.tsx`.
- `layout.test.ts` yeniden yazıldı; tek kule, iki kanat, tek kalan kat ve sığdırma için elle hesaplanmış değerler var.
- docs/17 §1 ve §2 ile `apps/web/DESIGN.md` güncellenir.
- Tarayıcı testlerinin test kimlikleri değişmedi.
