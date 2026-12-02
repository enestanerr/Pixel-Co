---
tags: [karar, arayuz]
updated: 2026-11-25
---

# 0043 · Pixel-Co: arayüzün yeniden tasarımı

- **Tarih:** 2026-11-25
- **Aşama ve iş:** A13 sonrası, bütün web arayüzü
- **Durum:** kabul edildi
- **Tür:** plandan sapma (docs/17'nin görsel dili ve B7'nin öne alınması)

## Bağlam

- Enes 0042'den sonra uygulamanın bütün arayüzünü beğenmediğini söyledi:
  - yazı çok, okunurluk düşük;
  - kutular iç içe, yapı kafa karıştırıcı;
  - renkler ve bileşenler kötü.
- Piksel biçimi (bina) kalıyor.
- Ayrıca şunları istedi:
  - **Atölye:** kim ne yapıyor, binada sohbet balonlarıyla ve sağ panelde anlık bildirimlerle görünsün. Kata tıklamak Harita'ya götürmesin; temaya uygun bir pencere o katın anlık işini ya da geçmişini göstersin.
  - **Harita:** oyun alanı gibi, bol hareketli olsun. Projenin tamamı buradan görülsün ve yönetilsin. Mimari (API'nin, modelin altında ne var) daha az yazıyla gösterilsin. API ve veritabanı kolay yönetilsin; veritabanı modern bir veritabanı programı gibi incelensin.
  - **Önizleme:** uygulamanın ilk adımdan beri gelişimi canlı izlensin ("buraya kadar gelmişiz").
  - **Tema:** açık ve koyu kip olsun. Zemin siyah ve beyaz olsun; Enes'in verdiği dört piksel simgenin renkleri (yeşil onay, mavi soru, kırmızı çarpı, sarı ünlem) az ve seyrek kullanılsın.
  - **Ad ve logo:** ad **Pixel-Co** olsun. Logo beyaz zeminde siyah, siyah zeminde beyaz olsun ve içinde bu dört renk bulunsun.
- Enes'in seçimleri (2026-11-25):
  - Yalnız görünen ad değişir.
  - Veritabanında satırlar da gösterilir, salt okunur.
  - Önizlemede web uygulaması canlı gösterilir; öbür uygulama türleri zaman çizelgesiyle gösterilir.

## Kararlar

1. **Ad.** `brand.name` `Pixel-Co` olur. Şunlar değişmez:
   - komut `seyir`;
   - `~/.seyir` klasörü ve `SEYIR_` değişken öneki;
   - MCP sunucusunun, eklentinin ve pazar yerinin adları;
   - `appId`.

   Bunlar Enes'in kurulumlarında ve kanca kayıtlarında yazılı. Değişirlerse bağlantı kopar ve `setup --undo` eski girdileri tanımaz. Ad yine yalnız `brand.ts` içindedir.
2. **Renk.** Zemin siyah-beyazdır. Dört vurgu Enes'in simgelerinden gelir ve her birinin tek bir anlamı vardır:

   | Renk | Anlamı | Ton |
   | --- | --- | --- |
   | Yeşil | iyi, bitti | `good` |
   | Mavi | ajan çalışıyor, bilgi ya da soru | `work`, `info` |
   | Kırmızı | yalnız gerçek hata ve geri alınamayan iş | `bad` |
   | Sarı | dikkat, seni bekliyor ya da risk | `wait`, `risk` |

   - Vurgu geniş alana yayılmaz; simgede, çubuk dolgusunda, seçimde ve odak halkasında görünür.
   - Yazı rengi açık temada vurgunun koyu tonudur ve AA kontrastını sağlar.
   - Vurgu dolgusunun üstündeki yazı her iki temada siyahtır.
   - Anlam yine yalnız renkle verilmez. Her tonun kendi piksel simgesi vardır: onay, çarpı, ünlem, duraklama, nokta, "i".
3. **Tema.** Açık ve koyu temalar vardır. Kişi seçmediyse sistemin tercihi geçerlidir. Seçim `localStorage`'da durur ve kişinin kendi kolaylığıdır; veri değildir.
   - Bina, kişiler ve gökyüzü iki temada aynıdır, çünkü onlar resimdir.
4. **Biçim.** Kutu içinde kutu kurulmaz:
   - Kart, zeminden biraz ayrılan düz bir alandır; kenarlığı ve sert gölgesi yoktur. İçindeki parçalar çerçevesizdir.
   - Seçili şey ve ana düğme mürekkep dolgudur (açıkta siyah, koyuda beyaz).
   - Başlıklar Pixelify Sans'la, gövde metni sistem yazı tipiyle yazılır.
   - 0037'deki krem plaka, sert gölge ve mürekkep mavisi tema kalkar.
5. **Logo.** Piksel bir kule çizilir. Çerçevesi metnin rengindedir (açık temada siyah, koyu temada beyaz). Dört penceresi dört vurgunun rengindedir; pencereler zikzak dizilir, asansörün katlar arasında gidişi gibi.
   - Dört renkli 2×2 kare ve dört noktalı balon bilinen markalara fazla benzediği için seçilmedi.
   - Logo elle yazılmış bir SVG'dir, resim üretilmedi.
6. **İş grupları.** İş beş gruba bölünür. Her grup kendi commit'iyle biter. Her grubun kapısı:
   - dar testler, `node tools/check.ts` ve tarayıcı testleri (`node tools/e2e.ts`);
   - ekran görüntüleri: 1920, 1280, 1024 ve telefon genişliğinde, açık ve koyu temada.

   | Grup | İçerik |
   | --- | --- |
   | R1 | Tasarım sistemi: ad, logo, renk, açık ve koyu tema, ortak parçalar, kabuk ve sayfaların yeni dili, `DESIGN.md` |
   | R2 | Canlı Atölye: binada konuşma balonları (cümle motordan), sağ panelde anlık bildirimler ve "kim ne yapıyor" listesi; kata tıklayınca katın penceresi (anlık iş ya da geçmiş, içinde Harita'ya bağlantı) |
   | R3 | Harita oyun alanı: hareketli mimari, bölgeler ve akış (API → hizmet → veritabanı), içine girme; yönetim mevcut görev kuyruğundan ajana iş vermektir |
   | R4 | Veritabanı merceği (B7 öne alınır): SQLite salt okunur; sunucu veritabanı bağlantısı kişinin her seferinde yapıştırdığı adresle. Ayrı karar kaydı ve güvenlik denetimi ister (aşağıda 7) |
   | R5 | Önizleme yolculuğu: web uygulaması için canlı çerçeve ve her turun ekran görüntüsünden zaman çizelgesi; masaüstü ve mobil için ajanın ve testlerin bıraktığı ekran görüntülerinden çizelge |

7. **B7'nin öne alınması.** Veritabanı merceği docs/25'te B aşamasıydı; Enes'in isteğiyle R4'te yazılır. Şunlar değişmez:
   - bağlantı adresi saklanmaz, günlüğe ve olaya yazılmaz, `.env`'den okunmaz;
   - bağlantı salt okunur işlemle açılır;
   - satırlar sır süzgecinden geçer;
   - satır düzenleme yoktur;
   - dış istek yalnız kişinin verdiği adrese, yalnız kişinin düğmesiyle gider.

   Sürücü paketleri yeni bağımlılıktır. Her biri kendi karar kaydıyla ve belge doğrulamasıyla R4'te eklenir.

## Gerekçe

- Enes'in itirazı yazı yoğunluğuna ve iç içe kutulara. Düz alanlar ve seyrek renk, okumayı azaltır, binayı ve hareketi öne çıkarır.
- Vurgulara tek anlam vermek, rengin bir şey söylediğini öğretir. Kırmızının yalnız hatada görünmesi docs/17 §7'nin kuralıdır.
- Siyah-beyaz zeminde binanın gök mavisi ve canlı renkleri sahnenin kendisi olur. Arayüz onunla yarışmaz.

## Etkisi

- `apps/web/src/styles.css`, `ui.tsx`, `shell.tsx` ve bütün sayfalar değişir.
- `apps/web/DESIGN.md` ve `.impeccable/design.json` yeniden yazılır.
- Tarayıcı testlerinin kimlikleri korunur. Ad değişikliğini bekleyen testler elle düzeltilir; gerekçe `ILERLEME.md`'dedir.
- 0037'nin tek tema kararı ve 0038'in plakalı üst çubuğu bu kararla değişir. Binanın kendisi (0035–0042) değişmez.
