# 0034 · Veriyi dışa aktarma ve silme

- **Tarih:** 2026-11-24
- **Aşama ve iş:** A13.5 (yayın öncesi denetim)
- **Durum:** kabul edildi
- **Tür:** belgeden farklı davranış · doküman boşluğunu doldurma

## Bağlam

docs/20 §5 kişinin kaydedilen veriyi JSON olarak dışa aktarabilmesini ve bir projenin ya da tümünün verisini silebilmesini ister. docs/18 bunun için iki uç öngörür: `POST /api/v1/data/export` ve `DELETE /api/v1/data?project=`. Silme ucu ek bir onay kodu ister (arayüzde yazdırılan proje adı). docs/17 Bağlantı ekranında "dışa aktar, sil" düğmelerini sayar. A13.5'teki yayın öncesi denetimde ikisinin de yazılmadığı görüldü. ILERLEME §7'deki A4 hatırlatması (silme `forecast_check`, `limit_sample` ve `session_trail` satırlarını da silmeli) bu işe bekliyordu.

Silme motor çalışırken yapılırsa sorun çıkar. Motor açık oturumları, haritaları, ısı durumunu, önizleme kulvarlarını ve bekleyen soruları bellekte tutar. Satırlar altından silinirse bellek silinmiş projeleri göstermeye ve yeniden yazmaya devam eder. Tutarlı bir silme için bu durumların her birini temizlemek gerekirdi. Bu, motorun her bileşenine yeni bir yol açmak demektir.

## Seçenekler

- (a) docs/18'deki gibi HTTP silme ucu. Motor her bileşenin belleğini temizler. Kapsamı geniş, yanlışı sessiz kalır: unutulan bir önbellek silinmiş veriyi geri yazar.
- (b) Silme yalnız komut satırından ve motor dururken, `doctor --rebuild` gibi. Motorun kilidini alır, motor o sırada açılamaz. Dışa aktarma hem uçtan hem komut satırından.
- (c) Silme ucu motoru durdurur, siler, yeniden başlatır. Arayüz bağlantısı kopar; Atölye'den süreç yönetimi gerekir.

## Karar

(b).

1. **Dışa aktarma.** `POST /api/v1/data/export`, gövde `{ project? }` (`DataExportRequest`, bilinmeyen alan `422`, en çok 1 KiB). Cevap dosyanın kendisidir: `Content-Disposition: attachment`, `Cache-Control: no-store`. Motor dosyayı hiçbir yere yazmaz; tarayıcı kişinin seçtiği yere kaydeder. Bilinmeyen proje `404`. Komut satırı aynı dosyayı yapar: `seyir data export [--project <klasör|kimlik>] --out <dosya>`. Var olan dosyanın üstüne yazmaz.
2. **Dosyanın içeriği.** `format: 1`, uygulama adı ve sürümü, dışa aktarma anı (UTC), projeler, oturumlar ve olaylar, depoda durdukları gibi. Metinler depoya girerken süzgeçten geçtiği için dosyada sır yoktur; dosya yeni bir metin üretmez.
3. **Silme.** `seyir data delete [--project <klasör|kimlik>] [--yes]`. Motor çalışıyorsa reddeder. Önce neyin gideceğini sayar ve sorar; sorulacak kimse yoksa `--yes` ister. Silme süresince motorun kilidini tutar; o sırada başlatılan motor `already-running` alır. HTTP'de silen uç yoktur; `DELETE` istekleri `404` alır (test ENT-API).
4. **Neler silinir.**
   - Proje: olayları, oturumları, kullanım toplamları, `session_trail`, `forecast_check`, harita, dosya dizini, bulgular, karne geçmişi, görev kuyruğu, kontrol noktaları ve `shots/<proje>` klasörü.
   - Tümü: bunlara ek olarak `limit_sample` (hesabındır, projesi yoktur), `shots/`, `backups/` ve `logs/`.
   - Kalanlar: ayarlar (`setting`), kurulum kayıtları (`setup_change`), belirteç, `config.json`, `desktop.json`. Kurulum kayıtları kalır, çünkü `setup --undo` ajanın ayarlarına neyi nereye yazdığını onlardan okur. Tümü silinince komut bunu hatırlatır (docs/20 §5 "ajan yapılandırmasındaki girdileri kaldırmayı ayrıca önerir").
   - Silinen metin dosyada kalmaz: silmeden sonra WAL boşaltılır ve `VACUUM` çalışır (test bunu ham dosyada arar).
   - Klasörün yerinde bir bağlantı (junction, simgesel bağ) varsa bağlantının kendisi silinir, gösterdiği yer silinmez.
5. **Onay.** Komut satırındaki soru ve `--yes`, .claude/rules/guvenlik.md'deki "veri silmeye ek onay" kuralının karşılığıdır; motor kendi başına silmez.
6. **Arayüz.** Bağlantı sayfasındaki veri kartı dışa aktarma düğmesini gösterir. Silme komutu yalnız Uzman kipte yazılır, çünkü Sade kipte komut gösterilmez (docs/17).

## Gerekçe

Silme seyrek yapılan, geri alınamayan bir iştir. Motor durmuşken çalışırsa bellekte eski durum kalamaz; doğruluğu tek bir işlemle sınanır. Kilit sayesinde silme sürerken motor açılamaz. Dışa aktarma salt okumadır, motor açıkken de güvenle çalışır; Atölye'den tek tıkla alınabilmesi kişinin verisine erişimini kolaylaştırır.

## Sonuçları

- docs/18'deki `DELETE /api/v1/data` satırı bu karara bağlandı; docs/04 komut tablosuna `seyir data` eklendi.
- docs/17'deki "sil" düğmesi yerine Uzman kipte komut yazılır. Arayüzden silme gerekirse (c) seçeneği ayrı bir işte ele alınır.
- Testler: `packages/engine/test/data.test.ts` (ENT-DEPO, GUV-YEREL), `packages/engine/test/data-route.test.ts` (ENT-API, GUV-YEREL), `apps/cli/test/data.test.ts` (ENT-DEPO, GUV-YEREL).
