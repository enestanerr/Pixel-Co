---
name: Pixel-Co
description: Ajan çalışırken açık duran pano; beyaz ya da siyah zeminde düz yüzeyler, dört piksel simgenin seyrek renkleri ve Atölye'de konuşan çizgi film piksel binası.
colors:
  bg: "#ffffff"
  panel: "#f3f3f3"
  panel-2: "#e6e6e6"
  ink: "#0b0b0b"
  muted: "#5c5c5c"
  line: "#e2e2e2"
  line-strong: "#0b0b0b"
  focus: "#1a6db3"
  plate: "#0b0b0b"
  plate-ink: "#ffffff"
  bg-dark: "#0b0b0b"
  panel-dark: "#161616"
  panel-2-dark: "#242424"
  ink-dark: "#f5f5f5"
  muted-dark: "#a3a3a3"
  line-dark: "#2a2a2a"
  line-strong-dark: "#f5f5f5"
  focus-dark: "#4aa6ec"
  plate-dark: "#f5f5f5"
  plate-ink-dark: "#0b0b0b"
  green: "#3dbe4a"
  blue: "#2c8fd6"
  red: "#e8382f"
  yellow: "#f7b71d"
  on-accent: "#0b0b0b"
  sign-line: "#0b0b0b"
  sign-info: "#d0d0d0"
  work: "#13568f"
  work-bg: "#e6f1fa"
  wait: "#734b00"
  wait-bg: "#fdf3d9"
  good: "#176325"
  good-bg: "#e6f5e8"
  bad: "#a8201a"
  bad-bg: "#fce8e6"
  info: "#5c5c5c"
  info-bg: "#f3f3f3"
  write: "#734b00"
  write-bg: "#fdf3d9"
  work-dark: "#4aa6ec"
  work-bg-dark: "#0f2233"
  wait-dark: "#f7b71d"
  wait-bg-dark: "#2b2108"
  good-dark: "#3dbe4a"
  good-bg-dark: "#10261a"
  bad-dark: "#ff8077"
  bad-bg-dark: "#2e1311"
  info-dark: "#a3a3a3"
  info-bg-dark: "#1c1c1c"
  write-dark: "#f7b71d"
  write-bg-dark: "#2b2108"
  scene-sky: "#39a8fc"
  scene-earth: "#b54e3c"
  scene-wall: "#5b6290"
  sign-ink: "#1b2147"
  sign-paper: "#fffaf0"
  scaffold-plate: "#ffd877"
  lift-glass: "#8dd7fd"
  bubble-ink: "#0b0b0b"
  bubble-paper: "#ffffff"
typography:
  logo:
    fontFamily: "Pixelify Sans, ui-monospace, monospace"
    fontSize: "24px"
    fontWeight: 400
    lineHeight: "20px"
  page-title:
    fontFamily: "Pixelify Sans, ui-monospace, monospace"
    fontSize: "28px"
    fontWeight: 400
    lineHeight: "32px"
  now-line:
    fontFamily: "Pixelify Sans, ui-monospace, monospace"
    fontSize: "22px"
    fontWeight: 400
    lineHeight: "28px"
  floor-title:
    fontFamily: "Pixelify Sans, ui-monospace, monospace"
    fontSize: "22px"
    fontWeight: 400
    lineHeight: "30px"
  card-title:
    fontFamily: "Pixelify Sans, ui-monospace, monospace"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: "24px"
  tab:
    fontFamily: "Pixelify Sans, ui-monospace, monospace"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: "28px"
  floor-sign:
    fontFamily: "Pixelify Sans, ui-monospace, monospace"
    fontSize: "8px"
    fontWeight: 400
    lineHeight: "9px"
  body:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  nav:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: "20px"
  control:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 600
  speech:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: "16px"
  meta:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 400
  number:
    fontFamily: "ui-monospace, SFMono-Regular, Cascadia Mono, Consolas, Liberation Mono, monospace"
    fontFeature: "tnum"
  code:
    fontFamily: "ui-monospace, SFMono-Regular, Cascadia Mono, Consolas, Liberation Mono, monospace"
    fontSize: "12.5px"
    lineHeight: 1.5
rounded:
  none: "0px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
components:
  button-plain:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "5px 12px"
  button-primary:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.plate-ink}"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "5px 12px"
  button-quiet:
    textColor: "{colors.muted}"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "5px 12px"
  button-quiet-hover:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
  button-danger:
    textColor: "{colors.bad}"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "5px 12px"
  button-danger-hover:
    backgroundColor: "{colors.bad-bg}"
  card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "8px 20px 20px"
  segmented:
    backgroundColor: "{colors.panel}"
    padding: "2px"
  segmented-on:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.plate-ink}"
    typography: "{typography.meta}"
    padding: "3px 8px"
  nav-item:
    textColor: "{colors.muted}"
    typography: "{typography.nav}"
    padding: "8px 10px"
  nav-item-hover:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
  nav-item-current:
    textColor: "{colors.ink}"
  tab:
    textColor: "{colors.muted}"
    typography: "{typography.tab}"
    padding: "4px 8px"
  tab-selected:
    textColor: "{colors.ink}"
  pixel-bar:
    backgroundColor: "{colors.panel-2}"
    height: "12px"
  speech-bubble:
    backgroundColor: "{colors.bubble-paper}"
    textColor: "{colors.bubble-ink}"
    typography: "{typography.speech}"
    rounded: "{rounded.none}"
    padding: "4px 8px"
  floor-dialog:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  floor-sign:
    backgroundColor: "{colors.sign-paper}"
    textColor: "{colors.sign-ink}"
    typography: "{typography.floor-sign}"
  floor-mark:
    backgroundColor: "{colors.sign-ink}"
    textColor: "{colors.sign-paper}"
    padding: "0 2px"
  picker:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "5px 8px"
---

# Design System: Pixel-Co

## Overview

**Creative North Star: "Siyah Beyaz Kâğıtta Renkli Bina"**

Pixel-Co (karar 0043) beyaz ya da siyah bir zemindir. Arayüz binayla yarışmaz: kabuk, kartlar, düğmeler ve sekmeler renksiz, düz ve köşesizdir; renk yalnız Enes'in dört piksel simgesinden gelir ve her rengin tek bir anlamı vardır. Seçili olan ve ana iş mürekkep dolgudur: açık temada siyah, koyu temada beyaz. Kutu içinde kutu kurulmaz; kart zeminden bir ton ayrılan düz bir alandır ve içindekiler çerçevesizdir.

Renkli olan tek şey sahnedir. Atölye'de proje, kesiti açılmış çizgi film üslubunda bir piksel binadır (kararlar 0035–0042): gök mavisi, sıcak lambalı katlar, iri kafalı kişiler. Kişilerin başının üstünde motorun cümlesiyle konuşma balonları çıkar; sağ panelde canlı şerit son adımları yüzleriyle gösterir; bir kata basınca o katın penceresi açılır. Bina ve kişiler resimdir ve iki temada aynıdır.

Ad, logo ve başlıklar binanın sesi olan Pixelify Sans'la, geri kalan her şey sistem yazısıyla yazılır. Hareket binanın hareketidir: adımlı, saniyede yaklaşık 8 kare; az hareket isteyene kapanır.

**Key Characteristics:**
- Açık ve koyu tema; kişi seçmediyse sistemin tercihi.
- Siyah-beyaz zemin; dört vurgu (yeşil, mavi, kırmızı, sarı) seyrek ve tek anlamlı.
- Her ton bir piksel simge ve bir sözcükle gelir; renk tek başına konuşmaz.
- Kırmızı yalnız gerçek hata ve geri alınamayan iş içindir.
- Köşeler kare (0px); kartta kenarlık ve gölge yok; kutu içinde kutu yok.
- Seçili olan ve ana iş mürekkep dolgu.
- Piksel yazı logo, sayfa başlığı, kart başlığı, sekme, şu an cümlesi ve kat tabelası için; sayılar asla.
- Sahnede çizgi film piksel bina, konuşma balonları; yanında canlı şerit ve kat penceresi.
- Hareket adımlı (`steps()`), az hareket isteyene kapalı.

## Colors

Beyaz (açık) ya da siyah (koyu) zemin, iki gri yüzey, mürekkep ve Enes'in simgelerinden dört vurgu. Tema değişince zemin, yüzeyler, mürekkep ve ton yazı renkleri değişir; dört vurgu ve sahne renkleri değişmez.

### Primary
- **Mürekkep Plaka** (plate / plate-dark, yazısı plate-ink): ana düğme ve seçili anahtar dilimi. Açık temada siyah üstüne beyaz, koyu temada beyaz üstüne siyah. Geçerli sayfa ve seçili sekme mürekkep renginde 3px alt çizgi alır.

### Secondary: dört simge vurgusu
Vurgular iki temada aynıdır ve geniş alana yayılmaz: simgede, çubuk dolgusunda, logo pencerelerinde görünür. Vurgu dolgusunun üstündeki yazı her iki temada siyahtır (on-accent).

| Vurgu | Anlamı | Ton | Simge |
| --- | --- | --- | --- |
| **Onay Yeşili** (green) | iyi, bitti, geçti, canlı bağlantı | `good` | onay (check) |
| **Soru Mavisi** (blue) | ajan çalışıyor | `work` | nokta (dot) |
| **Çarpı Kırmızısı** (red) | yalnız gerçek hata ve geri alınamayan iş | `bad` | çarpı (cross) |
| **Ünlem Sarısı** (yellow) | dikkat: risk | `risk` | ünlem (bang) |
| **Ünlem Sarısı** (yellow) | seni bekliyor | `wait` | duraklama (pause) |
| **Bilgi Grisi** (sign-info) | yalnız öyle: ne iyi ne bir şey istiyor | `info` | "i" plakası |

Soru işareti simgesi (mavi) çizilidir ama bir tona bağlı değildir; bilgi tonu gri "i" plakasını kullanır.

### Tertiary: ton yazı renkleri
Açık temada vurgular beyaz üstünde okunmayacak kadar açıktır; sözcük vurgunun koyu tonunu alır. Bu tonlar panel-2 ve renkli satır zeminleri üstünde 4.5:1 kontrastı sağlayacak biçimde koyulaştırıldı.

- **Derin Mavi** (work): ajanın okumaları, tahmin etiketi, çalışma satırları. Koyu temada açık mavi (work-dark).
- **Derin Hardal** (wait, write): bekleyen ajan, ajanın haritadaki yazmaları, eksik katman çipi. Koyu temada vurgu sarısının kendisi.
- **Derin Yeşil** (good): ölçüm etiketi, canlı bağlantı. Koyu temada vurgu yeşili.
- **Derin Kırmızı** (bad): hata yazısı, tehlikeli düğme. Koyu temada açık mercan (bad-dark), çünkü vurgu kırmızısı siyah üstünde yetersiz kalır.
- **Ton zeminleri** (work-bg, wait-bg, good-bg, bad-bg, info-bg, write-bg): bekleyen ekip satırı, okunan ya da yazılan tablo satırı, tehlikeli düğmenin üstüne gelinmiş hali. Tablo satırları ton renginin %14 karışımıyla boyanır.

### Neutral
- **Zemin** (bg / bg-dark): sayfa, üst çubuk, sağ panel, kat penceresi, alanlar.
- **Yüzey** (panel / panel-dark): kart, anahtar grubu, tablo başlığı, üstüne gelinen menü öğesi.
- **İkincil yüzey** (panel-2 / panel-2-dark): düz düğme, çubuk yuvası, kaydırma çubuğu.
- **Mürekkep** (ink) ve **Soluk** (muted): metin ve ikincil metin.
- **Çizgi** (line): üst çubuğun altı, sağ panelin solu, sekme şeridi, alanların ince çerçevesi.
- **Odak Mavisi** (focus / focus-dark): bütün odak halkaları.

### Sahne paleti (yalnız binada ve ona açılan pencerelerde)
- **Gökyüzü** (scene-sky): boş sahne, kat penceresinin başı, proje kartının çatısı, portre karosunun alt tonu.
- **Toprak** (scene-earth), **Kanat Duvarı** (scene-wall), **Asansör Camı** (lift-glass).
- **Tabela Mürekkebi ve Kâğıdı** (sign-ink, sign-paper), **İskele Tahtası** (scaffold-plate): kat tabelası.
- **Balon Mürekkebi ve Kâğıdı** (bubble-ink, bubble-paper): konuşma balonu, iki temada siyah çerçeve ve beyaz içi.

### Named Rules
**The Renk Tek Başına Konuşmaz Rule.** Her ton kendi piksel simgesiyle ve bir sözcükle gelir (iyi→onay, hata→çarpı, risk→ünlem, bekliyor→duraklama, çalışıyor→nokta, bilgi→"i"). Renkli tablo satırının yanında da sözcük yazar.

**The Kırmızı Pahalıdır Rule.** Kırmızı yalnız gerçek hata ve geri alınamayan iş içindir. Dikkat ve bekleme sarıdır.

**The Bir Renk Bir Anlam Rule.** Vurgu süs değildir ve geniş alana yayılmaz; simge, çubuk dolgusu, ton yazısı ve logo pencereleri dışında görünmez.

**The Bina Kendi Gökyüzündedir Rule.** Sahnenin, balonların ve kat tabelalarının renkleri resmin renkleridir ve temayla değişmez.

## Typography

**Display Font:** Pixelify Sans (yedek: sistem tek aralıklı yığını), pakete gömülü, tek ağırlık 400.
**Body Font:** sistem sans yığını (ui-sans-serif, system-ui, Segoe UI, Roboto...).
**Label/Mono Font:** sistem tek aralıklı yığını, tablo rakamlı; sayılar ve kod.

**Character:** Arayüz sade bir sistem yazısıyla konuşur; piksel yazı binanın tabelasıdır ve yalnız ad ve başlıklarda görünür.

### Hierarchy
- **Sayfa başlığı** (Pixelify 400, 28px, 32px): sayfa çubuğunda, yanında soluk proje adı.
- **Logo adı** (Pixelify 400, 24px, 20px): kule işaretinin yanında, tabanına hizalı.
- **Şu an cümlesi** (Pixelify 400, 22px, 28px): Atölye'nin sağ panelinin başında motorun cümlesi.
- **Kat penceresi başlığı** (Pixelify 400, 22px, 30px): solunda mürekkep zeminli kat numarası (sans 700, 18px).
- **Kart başlığı** (Pixelify 400, 18px, 24px): her kart; cümle düzeninde.
- **Sekme** (Pixelify 400, 18px, 28px): Atölye'nin sağ panel sekmeleri.
- **Kat tabelası** (Pixelify 400, 8 sanat pikseli): sahneyle birlikte büyür; kat numarası sans 700.
- **Gövde** (sans 400, 14px, 1.45).
- **Menü** (sans 600, 14px): üst çubuktaki sayfalar.
- **Düğme** (sans 600, 13px).
- **Balon** (sans 600, 12px, 16px): konuşma balonu, en çok 15rem.
- **Üst bilgi** (sans 400–600, 12px, soluk): süre, anahtar dilimleri, sayı etiketleri.
- **Sayı** (tek aralıklı, tablo rakamları): bütün sayılar.
- **Kod** (tek aralıklı, 12.5px, 1.5): kod ve fark görüntüleyici; uzun satır kırılır.

### Named Rules
**The Sayı Pikselle Yazılmaz Rule.** Piksel yazıda 5 S'ye, Z 2'ye benzer; kat numarası sans 700, öteki sayılar tek aralıklı yazıyla yazılır.

**The 18 Piksel Tabanı Rule.** Piksel yazı ekranda 18px'ten küçük kullanılmaz; kat tabelası resmin parçasıdır ve sahneyle ölçeklenir, katın adı yine de pencerede ve ekran okuyucu adında yazılıdır.

**The Tek Ağırlık Rule.** Pixelify Sans kalın yapılmaz; uydurma kalınlık piksellerini bulaştırır.

## Layout

Kabuk pencereyi doldurur. Üstte en az 60px'lik tek bir çubuk zeminin kendi renginde durur, altında ince bir çizgi: solda logo, yanında piksel simgeli sayfalar, sağda proje seçici, bağlantı durumu, Sade/Uzman, TR/EN, Açık/Koyu anahtarları ve zil. Geniş pencerede (1280px ve üstü) pencere kaymaz; sayfa kendi kutusunda kayar ve kendi ekran okuyucu metnini içinde tutar. 1280px'in altında çubuk yapışkandır, sığmayanlar alt satıra geçer ve sayfa bütün olarak kayar. 640px'in altında ve 1280–1599px arasında sayfalar yalnız simgeyle görünür; ad ekran okuyucuya ve ipucuna kalır.

Atölye dışındaki sayfalarda başta sayfa çubuğu (piksel başlık ve soluk proje adı) durur; içerik en çok 1680px genişlikte ortalanır, 16px kenar boşluğuyla.

Atölye'de geniş pencerede iki sütun vardır: solda üst çubuğun altını kaplayan sahne (bina bütün görünür), sağda zemin renginde tek panel (1280px'te 360px, 1536px'ten 440px), ince bir çizgiyle ayrılır. Panelin başında şu an cümlesi ve iki sayı (çerçevesiz, sayı ve sözcüğü), altında kendi içinde kayan gövde: canlı şerit, ekip, uyarılar ve sekmeler 16px aralıkla. Dar pencerede baş, sahne ve panel alt alta gelir.

Aralık dizisi 4, 8, 12, 16, 20px'tir: kart içinde yatay 20px, başlık 16px üstten; sağ panel 16 × 20px; satır aralıkları 8px; üst çubukta öğeler arası 8–24px.

### Named Rules
**The Pencere Kaymaz Rule.** Geniş pencerede pencere kaymaz; kayan her alan kendi kutusunda kayar.

**The Bina Bütün Görünür Rule.** Sahne sanat pikselleriyle çizilir ve kutuya bütün sığan ölçekte, `image-rendering: pixelated` ile büyütülür; kutu kaymaz.

## Elevation & Depth

Düzdür. Derinlik ton katmanından gelir: zemin, üstünde bir ton koyu (açıkta) ya da açık (koyuda) yüzey, onun üstünde ikincil yüzey. Kartta ve düğmede gölge yoktur. Yumuşak gölge yalnız sayfanın üstünde yüzen şeylerdedir.

### Shadow Vocabulary
- **Yüzen küçük** (`box-shadow: 0 4px 14px var(--drop)`): sözlük ipucu.
- **Yüzen büyük** (`box-shadow: 0 14px 36px var(--drop)`): kod ve fark penceresi.
- **Arka perde** (`rgb(0 0 0 / 0.45)`): açık pencerelerin arkası.
- **Isı parlaması** (iki halka; okumada work, yazmada write; gücü ısı): yalnız Harita'da, anlam taşır; kabuk komutu kesikli çerçeveyle.
- **Seçim çizgisi** (`box-shadow: inset 0 -3px 0 0 var(--ink)`): geçerli sayfa ve seçili sekme.

### Named Rules
**The Düz Kart Rule.** Kart zeminden yalnız tonla ayrılır; kenarlığı ve sert gölgesi yoktur.

## Shapes

Köşeler bir pikselinki gibi karedir: bütün yarıçap ölçüsü 0px'tir, tam yuvarlak yoktur. Kartta çerçeve yoktur; kart içinde bir öğe yeniden çerçevelenmez (içerideki ince çizgili kutuların çizgisi saydamlaşır), gruplar boşlukla ayrılır. Alanlar ve denetimler ince çerçevelerini korur.

Piksel simgeler 8 × 8 ızgarada çizilir; dolgu rengi simgenin renginde, çevresindeki siyah çizgi dolgudan hesaplanır, böylece her simgenin ağırlığı aynıdır. 16px'te bir ızgara hücresi iki ekran pikselidir; `shape-rendering: crispEdges`.

Logo 10 × 14 ızgarada bir kuledir: çerçevesi yazı renginde (açıkta siyah, koyuda beyaz), dört penceresi yukarıdan aşağı yeşil, mavi, sarı, kırmızı ve asansörün gidişi gibi zikzak dizilir. Favicon aynı kuledir ve çerçevesi sistem temasına göre siyah ya da beyaz olur.

Konuşma balonu kare gövdeli, 2px siyah çerçevelidir; kuyruğu 2px hücrelerle basamaklı çizilir ve konuşanın başına oturur.

## Components

### Buttons
- **Shape:** kare (0px), 5 × 12px iç boşluk, 13px 600, saydam 1px çerçeve.
- **Plain:** ikincil yüzey; üstüne gelince mürekkebin %16 karışımı.
- **Primary:** mürekkep plaka, zemin renginde yazı; üstüne gelince plakanın %80'i. Ana iş ve ilerleme bağlantısı (kat penceresinin son satırı).
- **Quiet:** saydam, soluk yazı; üstüne gelince ikincil yüzey ve mürekkep.
- **Danger:** saydam, ton kırmızısı çerçeve ve yazı; üstüne gelince bad-bg. Yalnız geri alınamayan iş.
- **Pressed:** 1px aşağı iner. **Disabled:** %45 opaklık, yasak imleç.
- **Focus:** her yerde 2px odak mavisi halka, 2px dışarıda, köşesiz.

### Chips
- **Anahtar** (Sade | Uzman, TR | EN, Açık | Koyu): yüzey renginde 2px dolgulu grup; seçili dilim mürekkep plaka, ötekiler soluk 12px 600.
- **Kaynak etiketi:** 11px, ince çerçeve; ölçüm yeşil, tahmin mavi, bilinmiyor soluk; üçünde de sözcük yazar.
- **Eksik katman çipi:** wait-bg zemin, mürekkep yazı.

### Cards / Containers
- **Corner Style:** kare (0px).
- **Background:** yüzey (panel).
- **Shadow Strategy:** yok (Düz Kart).
- **Border:** yok; içerideki öğeler çerçevesiz.
- **Internal Padding:** başlık 16px üst, 20px yan; gövde 8px üst, 20px yan ve alt.
- **Başlık:** 18px piksel yazı; sağında isteğe bağlı bir yan öğe.
- Izgaradaki kartlar içerikleri kadar uzundur, gerilmez.

### Inputs / Fields
- **Style:** zemin renginde, ince çizgi çerçeve, kare. Proje seçici en çok 14rem.
- **Focus:** çerçeve mürekkebe döner; üstüne odak halkası.
- Onay kutuları ve seçenekler mürekkep rengindedir. Yer tutucu soluk.

### Navigation
- **Üst çubuk:** zemin renginde, alt ince çizgi.
- **Menü öğesi:** piksel simge ve ad, soluk; üstüne gelince yüzey zemin ve mürekkep; geçerli sayfa mürekkep yazı ve 3px mürekkep alt çizgi.
- **Sekmeler:** eşit paylı, 18px piksel yazı, soluk; seçili olan mürekkep ve 3px alt çizgi. Ok tuşları, Home ve End sekmeler arasında gezer.

### Bar
- 12px yükseklik, ikincil yüzey yuvası. Dolgu tonun vurgusudur (hata kırmızı, bekleme ve risk sarı, iyi yeşil, diğerleri mavi) ve her 6px'te zemin renginde 2px dikişle hücrelere bölünür. Ekran okuyucuya `meter`, göze sayı yanında yazar.

### Konuşma balonu (Signature Component)
- Kişinin başının üstünde, ekran pikselinde çizilir; yazı binanın ölçeğinden bağımsız keskin kalır.
- Beyaz gövde, 2px siyah çerçeve, 4 × 8px iç boşluk, 12px 600, en çok 15rem; basamaklı piksel kuyruk.
- Kutunun sağ kenarına yakınsa sola açılır ve kuyruğu döner.
- Bekleyen ajanın balonu simgeyle başlar: izin→duraklama, sıra sende→onay, hata→çarpı, sessiz→"i"; çalışırken cümle tek başınadır.
- Açılırken 0.3s'de 3 adımda fırlar. Ekran okuyucuya gizlidir; aynı şey ekip listesinde yazılıdır.

### Canlı şerit
- Bir kart: son dört adım, en yenisi üstte, her biri konuşanın portresi, ton simgesi, motorun cümlesi ve soluk 12px "az önce / … önce". Yeni satır sağdan 12px, 0.32s'de 4 adımda kayarak girer. `aria-live="polite"`.

### Portre
- Kişinin ayakta resminden kesilmiş baş ve omuz, gökyüzü renginde karoda, 2px siyah çerçeve; canlı şeritte, ekipte ve kat penceresinde aynı yüz.

### Kat penceresi
- Bir kata basınca açılan kipli pencere: en çok 46.5rem, 2px mürekkep çerçeve, kare, zemin renginde. Başında katın resmi iki katı boyda gökyüzü önünde, altında 2px mürekkep çizgi. Başlıkta mürekkep zeminli kat numarası ve piksel ad; altında "şimdi burada" (portre ve cümle), "bu oturumda" (okuma ve yazma sayısı; dosyalar yalnız Uzman kipte) ve son satırda ana düğme olarak Harita'ya, eksik kritere ya da güvenliğe giden yol. Kapanınca odak açan kata döner. Açılışı balonun 3 adımlı fırlamasıdır.

### Kesit bina
- Çizgi film piksel binası (kararlar 0035–0042): katlar bağlantıdır ve kat penceresini açar; kat tabelası kâğıt zemin, mürekkep çerçeve, solunda mürekkep zeminli kat numarası; eksik katta iskele sarısı. Odakta 1px kâğıt çizgi ve içte 2px mürekkep.
- Hareket adımlı ve sanat pikseli cinsinden, yaklaşık saniyede 8 kare: yazarken sallanma (0.5s, 2 adım), nefes (1.75s), uyuklama (3s), varınca ezilip esneme (0.375s, 3 adım), dokunuşlar (yükselme, damla, duman, konfeti, nokta), asansör lambası, 120–200s'de geçen bulutlar.

## Do's and Don'ts

### Do:
- **Do** her tonu kendi piksel simgesi ve sözcüğüyle göster: iyi→onay, hata→çarpı, risk→ünlem, bekliyor→duraklama, çalışıyor→nokta, bilgi→"i".
- **Do** ton yazısını açık temada koyu tonla (work #13568f, wait/write #734b00, good #176325, bad #a8201a), koyu temada açık tonla yaz; panel-2 ve renkli satır zemininde 4.5:1'i koru.
- **Do** seçili olanı ve ana işi mürekkep plakayla göster.
- **Do** kartı düz bir yüzey olarak kur; içini boşlukla grupla.
- **Do** temayı `html` öğesindeki `data-theme` ile ver; seçim `localStorage`'da `theme` anahtarında durur, seçilmemişse sistem teması geçerlidir.
- **Do** hareketi `steps()` ile adımlı kur ve `prefers-reduced-motion: reduce` altında kapat.
- **Do** her etkileşimli öğeye `data-testid` ver ve klavyeyle kullanılır yap.
- **Do** her etiketi TR/EN ileti kataloğundan al; logodaki ad yalnız `brand.ts`'ten gelir.
- **Do** Sade kipte kart başına en çok bir cümle ve iki sayı göster; yol, komut ve kimlik yalnız Uzman kipte.
- **Do** sayıları tek aralıklı, tablo rakamlı yaz; tahmini "~" ve noktalı altçizgiyle işaretle, italik yapma.

### Don't:
- **Don't** kırmızıyı dikkat, fark ya da süs için kullan; yalnız gerçek hata ve geri alınamayan iş.
- **Don't** vurguyu geniş alana yay ya da zemine boya.
- **Don't** kutu içinde kutu kur; kart içinde bir öğeyi yeniden çerçeveleme.
- **Don't** köşe yuvarlat; bütün yarıçaplar 0px.
- **Don't** karta, düğmeye ya da pencereye sert ofset gölge ver; 0037'nin sert gölgesi ve krem plakası kalktı.
- **Don't** sayıyı piksel yazıyla yaz, Pixelify Sans'ı kalın yap ya da 18px'ten küçük kullan (kat tabelası hariç).
- **Don't** sahneyi, balonu ve kat tabelasını temaya göre yeniden renklendir.
- **Don't** ürün adını `brand.ts` dışında koda yaz.
