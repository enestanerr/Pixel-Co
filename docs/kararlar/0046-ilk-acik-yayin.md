---
tags: [karar, yayin, github]
updated: 2026-12-02
---

# 0046 · İlk açık yayın: GitHub'da Pixel-Co, temiz geçmiş, önizleme sürümü

- **Tarih:** 2026-12-02
- **Aşama ve iş:** Pixel-Co yeniden tasarımından sonra (karar 0043), ilk açık yayın
- **Durum:** kabul edildi
- **Tür:** yayın kararı; açık soru 9'u cevaplar, açık soru 8'e depo adresini verir; yeni bağımlılık yok

## Bağlam

Enes projeyi `github.com/enestanerr/Pixel-Co` deposuna, etkileyici bir README ile ve pazarlamaya açık biçimde koymak istedi. Depo herkese açık ve boştu. Yerelde 188 commit vardı. Eski günlük ve rapor metinlerinde Enes'in başka projelerinin adları geçiyor; bu adlar depoya girmez kuralı geçmişin tamamını yayımlamayı riskli yapıyordu.

## Seçenekler ve karar

Enes üç soruyu önerilen seçeneklerle cevapladı.

1. **Geçmiş.** Seçenekler: tam geçmiş ya da temiz başlangıç. **Karar: temiz başlangıç.**
   - `main` dalı tek bir "Initial public release" commit'iyle başlar (orphan dal).
   - Eski 188 commit yerelde `master` dalında arşiv olarak kalır ve uzağa gitmez.
   - Çalışma bundan sonra `main` üzerinde sürer.
2. **İç belgeler.** Seçenekler: hepsi açık ya da iş modeli çıksın. **Karar: iş modeli çıksın.**
   - `docs/22-is-modeli-ve-dogrulama.md` ve `docs/23-kabul-ve-el-testi.md` depoda yok. Yerelde dururlar ve `.gitignore` içindedirler.
   - PLAN, ILERLEME, günlükler ve karar kayıtları "açıkta yapıldı" vitrini olarak kalır.
   - Bu iki belgeye metin içi atıflar (PLAN, ILERLEME, kapı raporları) kalır. `CLAUDE.md` tablosu onları "yalnız yerelde" diye işaretler. Hiçbir araç bu dosyaları okumaz; klon bozulmaz.
3. **Sürüm.** **Karar: v0.1.0 önizleme sürümü (pre-release)**, Windows kurulum dosyasıyla. README "erken önizleme" der.

## Ek kararlar

- **README.**
  - Ana README İngilizce, ayrıca Türkçesi var.
  - Görseller `docs/media/` altında ve mutlak `raw.githubusercontent.com` adresleriyle. Gerekçe: README npm paketine de kopyalanır, göreli yol orada kırılır.
- **Görsellerin kaynağı.** Ürünün kendi motoruyla, geçici klasörlerde, `next-notes` örneği üzerinde uydurma bir oturumla üretildi. Gerçek oturum, gerçek proje adı ya da gerçek yol yok. Eski gösteri kayıtları (`demo-*.webm`, `workshop-*.png`) eski görünümü gösterdiği için kaldırıldı.
- **Kurulum dosyası.** Sürüm sayfasında `Pixel-Co-0.1.0-setup.exe` adıyla durur; SHA-256 değeri sürüm notunda yazar.
- **`npx seyir` duyurulmaz.** npm paketi yayımlanmadı ve ad ayrılmadı (açık soru 1). Duyurulursa başkası adı alabilir.
- **Topluluk dosyaları.** Hata ve özellik formları, PR şablonu, davranış kuralları (Contributor Covenant 2.1'e dayanır), "katkı yolları" bölümü. Güvenlik bildirimi GitHub'ın özel bildirim kanalından alınır; bu kanal depoda açıldı (açık soru 9).
- **Yüzde biçimi.** Görseller çekilirken İngilizce arayüzde yüzdenin Türkçe biçimde ("%41") yazıldığı görüldü. `formatPercent` ile düzeltildi; U2U-DIL grubuna test eklendi.
- **README düzeltmesi.** README kurulumu "yalnız senin kullanıcın için" diye anlatıyordu. Kurulum dosyası ise "kimin için" sayfasını gösteriyor (açık soru 11). README artık "yalnız kendin için kurmayı seç" diyor. Açık soru 11'in kendisi açık kalır.

## Ek: ilk CI koşusu (2026-12-02)

A0'dan beri hiç koşmamış CI ilk push'ta koştu. `check` dört ortamda da geçti; `test`, `e2e` ve `pack` düştü. Hiçbir testin beklentisi ya da eşiği değiştirilmedi.

**Test ortamına bağlı hatalar düzeltildi.** Her biri yerelde CI koşulları kurularak yeniden üretildi ve düzeltmeyle geçtiği görüldü.

1. **Önizleme çerçevesi testi** makinenin diline bağlıydı. Sunucu çizimi deponun ilk durumunu okur, onun dili de `navigator.language`'dan gelir. Test durumu yalnız `tr` anahtarıyla koyuyordu; İngilizce makinede sayfa boş kalıyordu. Artık iki dil anahtarına da konuyor.
2. **Canlı dosya testleri** Windows'un kısa (8.3) geçici klasör adında düşüyordu. Okuyucu, gerçek yolu farklı görünen dosyayı bağlantı sayıp reddediyor; bu güvenlik davranışı doğru ve değişmedi. Testler geçici klasörü gerçek yoluyla açıyor; `git-vet` testi bunu zaten böyle yapıyordu.
3. **Veritabanı merceği testi** 100 satırı ayrı ayrı yazıyordu; yavaş diskte bu 5 sn'yi aşıyordu. Artık tek işlemde yazıyor, tablo aynı.
4. **git-vet testinin kurulumu** 3000 dosya yazıyor. Testteki 2 sn'lik okuma sınırı aynı kaldı; vitest'in genel çalışma sınırı bu test için 60 sn yapıldı.
5. **npm'in yeri ve ayarları.** `tools/pack.ts` npm'i yalnız Windows'taki yerinde arıyordu; artık macOS ve Linux'taki `lib/node_modules` yerine de bakıyor. Ortamdaki büyük harfli `NPM_CONFIG_CACHE` bizim önbellek ayarımızla yarışıyordu; artık ayıklanıyor. Bu davranışa test eklendi (`tools/npm-env.test.ts`).
6. **Bağlantı sihirbazının "bir dakika" testi.** Saat, kontrol kartı yeni yerine oturmadan ileri sarılıyordu. Kart yerleşince kendi dakikasını baştan başlatıyor. Test artık kartın yerleşmesini bekliyor.

**İki ayar değişti.**

- **PRF ölçümleri** CI'da ayrı bir işte koşar ve koşuyu düşürmez; yerel kapıda bloklayıcıdır (açık soru 15).
- **Linux'ta e2e ve pack işleri** koşar ve sonuçları görünür, ama koşuyu düşürmez. Ürün Linux'ta sınanmadı ve README bunu söylüyor. Linux'ta açık kalan üç tarayıcı testi:
  - Atölye'de klavye okuma sırası: bir adım geri gidiyor (`feed-detail → workshop-history`);
  - harita aramasında bir seçenek görünür olmuyor;
  - yolculuk testinde sayfa `ERR_FILE_NOT_FOUND` günlüğe düşürüyor.

  İkinci koşuda yalnız ilki düştü; diğer ikisi geçti, yani Linux'ta kararsızlar. Bunlar "Linux'ta sınanmış" yol haritası maddesinin işidir.
- **pack testinin "iki örneği haritalar" adımı** dört program başlatıyor; her birine zaten 1 dk tanınıyordu. vitest'in genel 5 sn sınırı ikinci koşuda bunları kesti; bu test için 4 dk yapıldı.

**Üçüncü koşu.**

- PowerShell'i gerçekten başlatan kanca testi Windows/Node 26'da 5 sn'yi aştı. Kabuğun her çalışmasına zaten 10 sn tanınıyordu; iki kabuk testi 30 sn aldı.
- Paketten kurulan kopyayla koşan e2e'de bir test, bağlantı sayfasını 15 sn içinde göremedi. Aynı test normal e2e işinde geçiyor. Olası neden: yeni kurulan dosyaların ilk okunuşta virüs taramasına takılması. Bu doğrulanmadı.
- Playwright artık yalnız CI'da (`CI` değişkeni varken) bir kez yeniden deniyor. İkinci denemede geçen test raporda "flaky" diye görünür. Yerelde ve kapıda yeniden deneme yok.

**Dördüncü koşu yeşil** (`328e35a`).

- 14 işin 13'ü geçti. Windows perf işi düştü; bu iş koşuyu düşürmüyor (açık soru 15). README'ye CI rozeti eklendi.
- İkinci denemede geçen, yani kararsız testler:
  - Windows'ta harita kod görüntüleyicisi testi (`harita.spec.ts:811`; Linux'ta da bir kez düşmüştü);
  - Windows'ta masaüstü uygulamasının motor testi (`masaustu.spec.ts:233`);
  - Ubuntu'da sağlık sayfasının açık temadaki erişilebilirlik taraması (`karne.spec.ts:687`).
- Ubuntu'daki klavye okuma sırası testi bu koşuda ilk denemede geçti.
- Kararsız testlerin nedeni bulunup giderilmeli. CI'daki tek yeniden deneme onları gizlemez; her koşuda raporda görünürler.

**Beşinci koşu: harita kod görüntüleyici testi gerçek bir hata buldu.**

- Pencere (kod ve fark görüntüleyici, kat penceresi) kapanınca tarayıcı odağı açan düğmeye kendisi verir. Bileşenin temizliği ise odağı bir an sonra yeniden o düğmeye taşıyordu.
- Kişi arada arama kutusuna geçmişse odak elinden alınıyor, arama listesi de kapanıyordu.
- Test bunu iki denemede de yakaladı: kapanıştan hemen sonra aramaya yazıyor.
- Artık odak yalnız kaybolmuşsa geri veriliyor: hiçbir öğede değilse, sayfa gövdesindeyse ya da kapanan pencerenin içindeyse (`apps/web/src/focus.ts`, testi `focus.test.ts`).
- Harita, erişilebilirlik ve izleme e2e dosyalarının 39 testi geçti; eski kararsız test 8 tekrarda 8/8 geçti.

**Altıncı koşu yeşil** (`f1ea337`).

- Koşu başarılı. Düşen işler koşuyu düşürmeyenlerdir: iki perf işi (açık soru 15) ve Ubuntu e2e.
- Harita kod görüntüleyici testi iki Windows işinde de ilk denemede geçti.
- Kararsız testler:
  - Ubuntu'da düşen: Atölye klavye okuma sırası (`erisim.spec.ts:433`).
  - İkinci denemede geçen:
    - Ubuntu'da ve Windows pack işinde yolculuk ekran görüntüleri (`onizleme.spec.ts:301`);
    - Windows e2e'de sağlık sayfasının koyu temadaki erişilebilirlik taraması (`karne.spec.ts:687`).

**Eylem sürümleri.** GitHub eylemleri Node 20 uyarısı veriyordu. `actions/checkout@v7`, `actions/setup-node@v7` ve `pnpm/action-setup@v6` sürümlerine geçildi; üçü de node24 ile çalışıyor ve kıran değişiklikleri bu iş akışını etkilemiyor.

## Sonuçlar

- Açık soru 8'deki yayın adresi için depo artık belli. `appId`, imza ve güncelleme adresi açık kalır; uygulamanın güncelleme denetimi hâlâ hiçbir istek göndermez.
- CI ilk kez koşar; A0'dan beri uzak depo olmadığı için hiç koşmamıştı.
- Sosyal önizleme görseli (`docs/media/social-preview.png`) GitHub API'siyle konamaz. Enes bunu depo ayarlarından (Settings → Social preview) yükler.
