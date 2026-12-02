---
tags: [karar, onizleme, guvenlik]
updated: 2026-11-25
---

# 0045 · Önizleme yolculuğu: tur sonu kareleri ve test ekranları

- **Tarih:** 2026-11-25
- **Aşama ve iş:** Pixel-Co yeniden tasarımı, R5 (karar 0043)
- **Durum:** kabul edildi
- **Tür:** plana ekleme (docs/14 §5.1); yeni bağımlılık yok

## Bağlam

- Enes Önizleme'de uygulamanın ilk adımdan bugüne nasıl büyüdüğünü görmek istedi ("aa buraya kadar gelmişiz"). Bu, web sitesi, masaüstü ve mobil uygulama için geçerli.
- Seçimi "web canlı, öbürleri çizelge" oldu (2026-11-25).
- Elle alınan kontrol noktaları (karar 0030) bunu karşılamıyor. Kullanıcı nokta almayı unutur, oluşan çizelge seyrek kalır.
- Masaüstü ve mobil uygulama tezgâhta çalışmaz. Onların görüntüsü, testlerin ve ajanın projede bıraktığı ekran görüntülerinde durur.
- Değişmez ilkeler:
  - Seyir izlediği projenin çalışma ağacını değiştirmez;
  - dosya veren her uç `realpath` ile kökün altında kalır, bağ izlemez;
  - hassas dosya verilmez;
  - başsız tarayıcı yalnız önizleme kökenine gider.

## Seçenekler

1. **Yalnız kontrol noktaları:** Kendiliğinden nokta alınır (A11.5). Her nokta git kaydı, karne ve harita da tutar. Her tur için bu kadarı ağırdır.
2. **Tur sonu karesi:** Her turun sonunda tek bir kare çekilir: kökün ilk ekranı, 1280 genişlikte. Zaman ve yer sınırı vardır, aynı kare tutulmaz.
3. **Ekran kaydı (video):** Bunun için yeni bir kodlayıcı bağımlılığı gerekir. Yer çok tutar; kullanıcının istediği "nereden nereye" görünümü için de gereksizdir.

Test ekranları için:

1. **Projeye kopyalamak ya da önbelleğe almak:** Proje verisi ikinci bir yerde saklanır.
2. **Yerinde okumak:** Dosyalar korumanın arkasından okunur. Seyir hiçbir şey yazmaz.

## Karar

Kare için 2, test ekranları için yerinde okuma seçildi.

- **Ne zaman:** Canlı bir oturumun (kanca, telemetri, durum satırı, mod ya da MCP kanalı açık) turu bittiğinde çekilir. Uygulamanın tezgâhta çalışması ve tarayıcının bulunması gerekir. İçe aktarılan geçmiş ve tanıtım oturumları kare bırakmaz.
- **Sıklık:** Bir projenin kareleri arasında en az `JOURNEY_GAP_MS` = 60 sn olur. Erken biten tur bekler, bekleyenlerden yalnız sonuncusu çekilir. Çekilecek bir şey yoksa (uygulama çalışmıyor ya da tarayıcı yok) tur düşer ve bekleme süresi başlamaz.
- **Aynı kare:** SHA-256'sı son kareninkiyle aynı olan kare tutulmaz. Daha eski bir kareyle aynı olan tutulur (uygulama eski hâline döndüyse bu da bir adımdır).
- **Sınır:** Proje başına `JOURNEY_FRAMES_MAX` = 160 kare ve `JOURNEY_BYTES_MAX` = 80 MB. Aşılınca ilk ve son kare kalır, aradakilerin her ikincisi gider. Bu, gerekirse ikisi kalana dek tekrarlanır. Yolculuk geriye gittikçe seyrekleşir ama ilk adımı hep tutar.
- **Yer:** `SEYIR_HOME/journey/<proje>/<kimlik>.png` ve `index.json`. Kimlik `JOURNEY_FRAME_ID` kalıbında (13 haneli zaman, özetin ilk 8 hanesi). Dizin geçici dosya ve yeniden adlandırmayla yazılır; başka projenin adını taşıyan dizin okunmaz.
- **Çekim:** Mevcut `Browser` portuyla yapılır, kontrol noktası görüntüleriyle aynı kurallar geçerlidir: yalnız önizleme kökeni, dış istekler kesik, 60 sn son süre. Her çekim kendi tarayıcısını açtığı için nokta çekimleriyle çakışmaz.
- **Test ekranları:**
  - Görüntü ya bu tür araçların yazdığı bir klasörde durur (`screenshots`, `__screenshots__`, `__image_snapshots__`, `test-results`, `playwright-report`, `snapshots`, `goldens`, `failures`, `artifacts`) ya da adı ekran görüntüsü gibidir (`screenshot`, `screencap`, `snapshot`).
  - Dosya PNG, JPEG ya da WebP gibi başlamalıdır.
  - Arama veritabanı merceğiyle (karar 0044) aynı yürüyüşü kullanır: bağ izlenmez; `node_modules`, derleme ve sürüm klasörlerine girilmez; derinlik 8, en çok 20.000 girdi.
  - İkinci adı olan dosya (sabit bağ), 10 MB'tan büyük dosya, boş dosya, adında denetim ya da yön karakteri olan ve sır süzgecine takılan yollar listelenmez.
  - En yeni 200 görüntü gösterilir.
- **Uçlar:** `GET …/journey`, `GET …/journey/frames/:frame` ve `GET …/journey/shot?path=`; ayrıntı docs/18 §6'da.
  - Kare yalnız dizinin listelediği kimlikle verilir.
  - Ekran görüntüsü `readProjectShot` korumasından geçer: temiz yol, kökün altında gerçek yol, bağ yok, yolun hiçbir parçası özel ya da dışlanmış değil, yürüyüşün girmediği bir klasörden geçmiyor ve yürüyüşün derinliğini aşmıyor; boyut sınırı. Dosya bir kez açılır; denetlenen tanıtıcıdan okunur. Görüntü ilk baytlarının söylediği türle ve `nosniff` ile verilir.
  - Projenin görüntü listesi proje başına en çok 30 sn'de bir yürünür; aynı anda gelen iki istek tek yürüyüşü paylaşır.
  - Kod paylaşımı: `walkProject`, `realFileUnder` ve `headOf` artık `map/project-files.ts` içinde. Veritabanı merceği de bunları kullanır.
- **Arayüz:** Önizleme'de bir yolculuk kartı bulunur.
  - Kartta büyük bir sahne, zamanda gezdiren kaydırıcı, ilk adımdan bugüne oynatma ve en çok 12 küçük resimlik bir şerit vardır.
  - Web uygulamasında kart canlı çerçevenin altında durur. Masaüstü ve mobil uygulamada (tür `none`) sayfanın başındadır ve test ekranlarıyla açılır.
  - Yol ve sayaç yalnız Uzman kipte görünür.

## Gerekçe

- Tek kare, kullanıcının sorusuna ("nereden nereye geldik") en az yerle cevap verir. 160 karelik sınır, her dakika tur biten uzun bir günü bile birkaç megabayta sığdırır.
- Seyrekleştirme ilk kareyi tuttuğu için yolculuğun başı kaybolmaz.
- Test ekranlarını yerinde okumak projeye yazmamayı ve proje verisini ikinci kez saklamamayı korur.

## Sınırlar ve notlar

- **Sır süzgeci:** Görüntüler süzgeçten geçmez; süzgeç metin içindir. Ekranda bir sır görünüyorsa o sır karede de görünür. Kontrol noktası görüntülerinde de durum aynıdır (karar 0030). Kareler yalnız motorun evinde durur ve makineden çıkmaz.
- **Giriş ekranı:** Giriş isteyen bir uygulamanın karesi giriş ekranını gösterir (docs/14 §4).
- **Ayar:** Kare çekimini kapatma ayarı henüz yok. Kare yalnız uygulama tezgâhta çalışırken çekilir; uygulamayı durdurmak çekimi de durdurur. Açık soru olarak ILERLEME'ye yazıldı.
- **API projeleri:** Yalnız API olan projede kart gösterilmez; kökün görüntüsü yararlı değildir. Motor yine de kare çeker. Kökün cevabı genelde hep aynı olduğundan aynı kare tutulmaz ve yer harcanmaz.

## Güvenlik denetimi (R5 kapısı)

Güvenlik denetçisi okuyarak inceledi. Yüksek önemde bulgu yok. Bulgular ve yapılanlar:

- **O1 · Silme kareleri bırakıyordu:** "Verileri sil" yolculuk karelerine dokunmuyordu; proje yeniden görülünce silinmiş sanılan kareler geri geliyordu. Artık hepsini silmek ``journey/`` klasörünü, bir projeyi silmek ``journey/<proje>`` klasörünü kaldırıyor. docs/20 §5 tablosuna satır eklendi; silme testi bunu sınıyor.
- **D1 · Koruma yürüyüşün gizlediğini verebiliyordu:** Koruma yalnız son adı denetliyordu. ``.env/…/screenshots/a.png``, ``node_modules/…`` ya da özel adlı bir klasörün altındaki görüntü verilebiliyordu. Artık yürüyüş ve koruma aynı kuralı (``hiddenOnTheWay``, ``deeperThan``) kullanıyor. Aynı açık veritabanı merceğinin korumasında (``guardSqlite``, R4) da vardı; o da kapatıldı ve ret testleri yazıldı.
- **D2 · Denetimle okuma arasında yarış vardı ve okumanın sınırı yoktu:** Dosya artık bir kez açılıyor. Tanıtıcı üzerinde düz dosya, tek ad, aynı aygıt ve dosya numarası ile boyut yeniden denetleniyor; en çok sınır + 1 bayt okunuyor.
- **D3 · Her istek projeyi yeniden yürüyordu:** Görüntü listesi 30 sn tutuluyor ve tek yürüyüş paylaşılıyor. Klasörler akarak okunuyor, girdi sınırına gelince duruluyor. Okumalar eşzamansız yapılıyor.
- **D4 · Kendiliğinden eylem:** TH-13 "olaylar hiçbir eylemi kendiliğinden tetiklemez" diyordu; tur sonu karesi bunun istisnası. Gerekçesi docs/20 TH-13'e yazıldı: kare en çok dakikada bir çekilir, yalnız önizleme kökenine gider, dış istek yoktur, kişinin dosyasına yazılmaz. Kapatma ayarı açık soru 14.
- **N2 · Dizin yazılamazsa kare sahipsiz kalıyordu:** Artık dizin yazılamazsa kare dosyası silinir. Toplam boyut proje sayısıyla büyür (proje başına 80 MB). Silme ile temizlenir.
- **N3 · ``capture`` adı fazla geniş:** Ekran görüntüsü olmayan resimleri de topluyordu; ad kalıbından çıkarıldı.
- **N1 · Bağlantı olan kök (önceden vardı, yolculuğa özgü değil):** Kök reddi yalnız dizgileri karşılaştırıyordu. Ev klasörüne ya da ajanın klasörüne giden bir junction ya da simgesel bağ kök olarak verilirse reddedilmiyordu. Ajanın klasörünün kendisi bir bağlantıysa, gerçek yolu da reddedilmiyordu. Artık yerel bir kök ve korunan klasörler gerçek yollarıyla da karşılaştırılıyor. Bu, harita, kurulum ve motorun kök korumasında geçerli. Ağ yolu hiç sorulmuyor. Ret testi yazıldı: yalnız dizgiyle reddedilmeyen bağlantılar gerçek yolla reddediliyor.