---
tags: [karar, arayuz]
updated: 2026-11-24
---

# 0037 · Bütün uygulama binanın dilinde: sol şerit, tam ekran sahne, tek tema

- **Tarih:** 2026-11-24
- **Aşama ve iş:** A13 sonrası, Atölye yeniden tasarımı ([[0035-atolye-piksel-bina]], [[0036-piksel-yazi-tipi]])
- **Durum:** kabul edildi; kabuk ve ölçek maddelerinin yerine [[0038-ust-cubuk-sigan-bina]] geçti (üst çubuk, bütün görünen bina, tek yan panel)
- **Tür:** plandan sapma (docs/17 §1, §2, §7)

## Bağlam

- Onaylanan D2 karesi bütün bir uygulama kabuğuydu:
  - solda "Seyir" yazılı menü şeridi;
  - üstte "Şu an" çubuğu;
  - ortada pencerenin bütün yüksekliğini kaplayan bina;
  - sağda rehber, sınır, kalan iş ve izin kartı.
- İlk uygulamada yalnız bina alındı; eski üst menü, açık tema ve kart dizilimi kaldı.
- Enes (2026-11-24): "Binamız ekranın tamamını kaplamalı ve diğer seçenekler, arayüzler, header vs de bu tasarımın diliyle bütüncül olmalı."

## Seçenekler

- (a) **Atölye'yi değiştirip öbür sayfaları bırakmak.** Az iş; ama uygulama iki dil konuşur, istenen bu değil.
- (b) **Her sayfaya ayrı bir sahne çizmek.** Bütüncül; ama her sayfa için yeni görsel ve yeni etkileşim demek. Bilgi sayfalarında (tablo, fark, kod) okunurluğu düşürür.
- (c) **Ortak kabuk ve ortak parçalar binanın dilinde; sahne yalnız Atölye'de.** Sol şerit, başlık çubuğu, kart, düğme, anahtar ve sekmeler bina dilinde çizilir. Her sayfa bunları kullandığı için kendiliğinden aynı dile geçer.

## Karar

(c).

- **Kabuk:**
  - Geniş ekranda sol şerit:
    - "Seyir" piksel yazıyla;
    - proje seçici;
    - piksel simgeli sayfa bağlantıları;
    - Sade/Uzman, TR/EN, bağlantı durumu ve zil.
  - Şerit 1280 px'te 12 rem, 1536 px'ten sonra 14 rem genişliktedir. 1280 px'te sağ sütun 18 rem olunca bina yine 2 kat ölçekle sığar; şeridi simgelere indirmek gerekmedi.
  - 1280 px'in altında şerit üstte yatay bir çubuk olur; telefonda sayfa bağlantıları yalnız simgedir.
  - 1280 px ve üstünde pencere kaymaz; sayfanın gövdesi kendi alanında kayar. Daha dar pencerede üst çubuk yapışık kalır, sayfa pencereyle kayar.
- **Atölye:**
  - üstte "Şu an" çubuğu;
  - ortada pencerenin kalan yüksekliğini kaplayan bina sahnesi;
  - sağda izin ve uyarı kartları, rehber, sınır, kalan iş; altında akış, ilerleme ve yakıt.
  - 1280 px'in altında sağ sütun sahnenin altına iner.
  - Akış, İlerleme ve Yakıt sağ sütunda tek çerçevede üç sekmedir; açılışta Akış seçilidir.
  - Ölçek yine tam cihaz pikseli: en az 2, en çok 3. Ölçeği artık yükseklik değil genişlik belirler: bina sahneyi enine doldurur, kutu katlar boyunca kayar ve ajanı izler.
- **Tek tema:**
  - Mürekkep mavisi. Açık tema kalkar; `color-scheme: dark`.
  - Binanın renkleri resmin kendi renkleridir.
- **Parçalar:**
  - Kart başlıkları piksel yazıyla (18 px, cümle düzeni).
  - Kartların çerçevesi 2 px ve köşesi küçüktür.
  - Birincil düğme krem plakadır (binanın tabelaları gibi).
  - Seçili anahtar dilimi krem renktedir.
  - Uzun metin, sayı ve tablo sistem yazı tipinde kalır (0036).

## Gerekçe

- D2 onaylı karedir; kabuğu ondan almak onu tamamlar.
- Ortak parçalar üzerinden geçiş, her sayfayı yeniden yazmadan bütünlüğü sağlar. Sayfaların iş kuralları ve test kimlikleri değişmez.
- Tek tema, binanın ve kabuğun aynı gecede durmasını sağlar. İki tema, iki kez renk denetimi ve iki kez görsel tur demekti.

## Etkisi

- `apps/web/src/shell.tsx`, `apps/web/src/ui.tsx`, `apps/web/src/styles.css`, `apps/web/src/pages/workshop.tsx`, `apps/web/src/workshop/*`.
- docs/17 §1, §2, §7 ve `apps/web/DESIGN.md` güncellenir.
- Erişilebilirlik testlerindeki açık ve koyu tarama aynı paleti iki kez tarar; kaldırılmaz.
- İlerleme ve Yakıt'a bakan tarayıcı testleri önce o sekmeyi açar.
