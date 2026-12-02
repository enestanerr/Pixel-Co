# 0036 · Binanın piksel yazı tipi

- **Tarih:** 2026-11-24
- **Aşama ve iş:** A13 sonrası, Atölye yeniden tasarımı ([[0035-atolye-piksel-bina]])
- **Durum:** kabul edildi
- **Tür:** yeni bağımlılık (npm paketi değil, dosya olarak)

## Bağlam

- Karar 0035 binanın kat tabelaları için piksel yazı tipi istiyor. Dosya pakete girmeli ve lisansı OFL olmalı.
- Sistem yazı tipleri piksel değil. Küçük boyda (sahnede 8 sanat pikseli) okunur bir piksel yazı gerekiyor.
- Paket ve masaüstü dışarıdan hiçbir şey yüklemez (İ-1), yani yazı tipi CDN'den gelemez.
- Üçüncü taraf bildirimleri (`tools/notices.ts`) yalnız npm paketlerini tanır. İzin listesinde OFL yok. Bu liste paketler için kuruldu ve genişletilmemeli.
- Yerel sunucu bilinmeyen uzantıyı 404 ile geri çevirir (`packages/engine/src/server/static.ts`); `.ttf` listede yoktu.

## Seçenekler

- (a) **Yazı tipini npm paketinden almak** (ör. `@fontsource/...`). Paketin lisansı OFL-1.1, izin listesine girmesi gerekirdi. Liste genişler ve her OFL paketine kapı açılır.
- (b) **Tabelaları SVG piksel harflerle elde çizmek.** Bağımlılık yok, ama Türkçe ve İngilizce bütün harfler için bir harf takımı yazmak, kat adları değiştikçe bakım ister.
- (c) **Yazı tipi dosyasını depoya koymak** (`apps/web/src/fonts/PixelifySans.ttf`) ve lisans metnini yanında taşımak.

## Karar

(c).

- **Yazı tipi:** Pixelify Sans, SIL Open Font License 1.1. Telif ve lisans `apps/web/src/fonts/OFL.txt` içinde; dosyanın kendi ad tablosu da OFL'yi taşır.
- **Değiştirilmez.** OFL değiştirilmiş sürümde ayrılmış adı yasaklar; dosya olduğu gibi kullanılır. Tek ağırlık vardır, kalın istenmez (tarayıcının uydurduğu kalın pikselleri bozuyor).
- **Kullanıldığı yer:** kat tabelaları, binanın yanındaki kartların başlıkları ve şu an cümlesi (docs/17 §7). Sayılar bu yazı tipine girmez: 5'i S'ye, Z'si 2'ye, 2'si 8'e benzer. Tabeladaki kat numarası sistem yazı tipinde, sınır yüzdesi sayı yazı tipinde kalır. Yazı tipinin tam piksel ızgarası yok (bir piksel yaklaşık 0,09 em); başlıklar bu yüzden 18 px'ten küçük yazılmaz. Türkçe harflerin hepsi yazı tipinde var (ç ğ ı İ ö ş ü, büyükleriyle).
- **Paketleme:** Vite dosyayı `assets/` altına özetli adla koyar.
- **Lisansın taşınması:** `THIRD_PARTY_LICENSES.md` dosyasına ayrı bir bölüm eklenir: "Files carried whole".
  - Bölümü `tools/notices.ts` içindeki `VENDORED_FILES` listesi kurar. Dosyalar bu listede tek tek adlandırılır.
  - Lisans metni bulunamazsa paket kurulmaz.
  - Paket izin listesi (`ALLOWED_LICENSES`) değişmez; OFL listede değildir ve testle öyle kalır.
  - Masaüstü uygulaması npm paketini taşır, bildirimi onunla birlikte gelir.
- **Sunucu:** `.ttf` için `font/ttf` türü eklenir; başka bir yol ya da uç açılmaz. Sertleştirme testi dosyayı doğru türle sunduğunu sınar.

## Gerekçe

- Dışarıdan istek yok, model çağrısı yok; dosya 79 KB.
- OFL yazı tipinin yazılımla birlikte dağıtılmasına izin verir; tek koşulları telif ve lisans metninin yanında gitmesi ve yazı tipinin tek başına satılmamasıdır.
- İzin listesine dokunmamak, paket bağımlılıklarındaki denetimi gevşetmez.

## Etkisi

- `apps/web/src/fonts/` (yazı tipi ve OFL.txt), `apps/web/src/styles.css` (`@font-face`, `--font-pixel`).
- `packages/engine/src/server/static.ts` (`.ttf`), `packages/engine/test/hardening.test.ts`.
- `tools/notices.ts`, `tools/pack.ts`, `tools/notices.test.ts`.
