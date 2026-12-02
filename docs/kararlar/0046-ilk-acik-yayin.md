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

## Sonuçlar

- Açık soru 8'deki yayın adresi için depo artık belli. `appId`, imza ve güncelleme adresi açık kalır; uygulamanın güncelleme denetimi hâlâ hiçbir istek göndermez.
- CI ilk kez koşar; A0'dan beri uzak depo olmadığı için hiç koşmamıştı.
- Sosyal önizleme görseli (`docs/media/social-preview.png`) GitHub API'siyle konamaz. Enes bunu depo ayarlarından (Settings → Social preview) yükler.
