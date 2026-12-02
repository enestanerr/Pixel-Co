---
name: asama
description: PLAN.md'deki bir aşamayı başlatır ya da kaldığı yerden sürdürür. Kullanım /asama A3
disable-model-invocation: true
---
PLAN.md'deki $ARGUMENTS aşamasını çalış.

1. `ILERLEME.md`yi oku. Aşama daha önce başladıysa kaldığın işi bul; başlamadıysa durumunu "Sürüyor" yap. Bir doğrulama kapısı (DK1, DK2, DK3) bu aşamadan önce geliyorsa ve `ILERLEME.md`de "Geçti" yazmıyorsa başlama; Enes'e söyle ve dur.
2. `PLAN.md` içinde bu aşamanın bölümünü ve §2'deki çalışma düzenini oku.
3. Aşamanın "Oku" listesindeki dokümanları oku. Başka dokümanı yalnız gerektiğinde, ilgili bölümüyle oku.
4. O dokümanlardaki "Doğrula" maddelerini yap: resmî belgeyi ya da paketin tip bildirimlerini oku; canlı deneme gerekiyorsa Enes'ten iste. Sonucu `ILERLEME.md`deki "Doğrulananlar" tablosuna yaz; belgeden sapma varsa `docs/kararlar/` altına karar kaydı aç.
5. Aşamaya yeni başlıyorsan çalışma planını `ILERLEME.md`ye yaz: işlerin sırası, dokunulacak dosyalar, riskli gördüğün noktalar. O anki commit'i (`git rev-parse --short HEAD`) "başlangıç commit'i" olarak aynı yere yaz.
6. İşleri sırayla yap. Her işte: önce test, sonra uygulama, dar testler, `pnpm check`, iş numaralı commit, `ILERLEME.md` güncellemesi.
7. Bir belirsizlikte en temkinli seçeneği uygula ve "Açık sorular"a yaz. Kullanıcının dosyasına yazma, veri saklama ya da dış istek konusundaki belirsizlikte dur ve sor.
8. Tüm işler bitince `pnpm gate $ARGUMENTS` çalıştır. Başarısız test varsa düzelt; testi gevşetme.
9. Kapı komutu geçince `ILERLEME.md`de durumu "Kapıda" yap ve dur. Şunları özetle: yazılanlar, kapının kanıtı (komut ve çıktı özeti), plandan sapmalar, açık sorular, Enes'ten beklenenler. Denetçileri ve kapı raporunu `/kapi $ARGUMENTS` yürütür; Enes'e bunu yeni bir oturumda çalıştırmasını söyle. Sonraki aşamaya geçme.
