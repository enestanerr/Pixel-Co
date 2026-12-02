# 0003 · Plan, kapılarda onay beklenmeden sonuna kadar yürütülür

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A0 (bütün aşamalar)
- **Durum:** kabul edildi
- **Tür:** plandan sapma

## Bağlam

PLAN.md §2.3 her kapıdan sonra durmayı ve Enes "devam" deyince sonraki aşamaya geçmeyi; §1 ise DK1, DK2, DK3 doğrulama kapıları geçilmeden A5, A8 ve A12'ye başlanmamasını söylüyor. Enes 2026-11-20'de şu talimatı verdi: "Dosyamın içerisinde bulunan planı proje bitene kadar benden onay beklemeden tamamla."

## Karar

1. Aşamalar sırayla yürütülür; her aşamanın kapı komutu (`pnpm gate`) yeşile getirilir, denetçiler çalıştırılır, kapı raporu yazılır ve onay beklenmeden sonraki aşamaya geçilir.
2. DK1, DK2 ve DK3 gerçek kullanıcıyla yapılan ürün doğrulamasıdır; ajan bunları geçemez. `ILERLEME.md`de "Bekliyor" kalırlar. Her teslim düzeyinin sonunda doğrulama hazırlığı (sorular, şablon) rapora eklenir.
3. Canlı testler (CNL-) Enes'in gerçek oturumunu ister. Koşturulmazlar; kapılar "Koşullu geçti" yazılır, raporda "çalıştırılmadı" yazar.
4. Enes'e sorulacak kararlar (ad, lisans, dil, hedef kitle) docs/00 §8'deki varsayılanla ilerler ve "Açık sorular"da kalır.
5. Kullanıcının gerçek dosyalarına yazma (`~/.claude`, `~/.seyir`), gerçek kayıt dosyalarını okuma ve dışarıya istek konusundaki yasaklar aynen geçerlidir; bu talimat onları gevşetmez.

## Seçilmeyen seçenekler

- Her kapıda durmak: Enes açıkça istemedi.
- DK kapılarını "geçti" yazmak: kanıtsız olur; docs/22 §4 ve docs/19 §9 yasaklar.

## Etkisi

- `ILERLEME.md` durum tablosu: aşamalar kapı sonrası "Koşullu geçti" ya da "Geçti"; DK satırları "Bekliyor".
- DK sonuçları sonradan olumsuz çıkarsa ilgili teslim düzeyinin üstündeki işler yeniden değerlendirilir (docs/22 §4'teki vazgeçme ölçütleri).
- Değişmez ilkelere dokunmuyor.

## Enes'in onayı

Talimatın kendisi onaydır (2026-11-20).

## Ek (2026-11-20, A1 kapısı)

Enes ikinci bir talimat verdi: "Bana ihtiyaç duyduğun adımları atla, projeyi tamamlamaya uğraş." Buna göre Enes'e bağlı her adım atlanır ve kendi satırında "Bekliyor" kalır: DK1–DK3, canlı testler (CNL-*), A1.10'daki gerçek kayıt oturumu, geçmişin içe aktarılıp `/usage` ile karşılaştırılması, masaüstü uygulamasında doğrulama, ad, lisans ve iş modeli kararları. Bu adımları bekleyen işler varsayılanla ya da örnek veriyle ilerler; raporda hangi sonucun doğrulanmadığı yazar. Madde 5'teki yasaklar aynen geçerlidir.
