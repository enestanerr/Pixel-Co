# ALT-ANLATICI beklenenleri: notlar

Elle yazıldı: docs/05–09, docs/17 §2, `i18n/narrator.ts`, `i18n/units.ts`, sınıflandırıcı. Anlatıcı çalıştırılmadı; anlatıcı kodu yalnız belgenin açık bıraktığı yerde okundu.

## A3 kapısında değişenler (karar 0018)

Katalog metinleri sade dil denetiminden sonra değişti. Beklenenler elle, yeni metinlerle yeniden yazıldı; anlatıcının çıktısından kopyalanmadı.

- Belirteç satırından "(önbellek okuma hariç)" kalktı: "8.510 belirteç; liste fiyatıyla yaklaşık 0,07 $".
- Değişen dosyalar satırı rolü ve sayıyı ayraç içinde verir: "2 dosya değişti (test: 1, sunucu tarafı: 1)". Rolü `code` olan dosya "diğer kod" diye sayılır: "1 dosya değişti (diğer kod: 1)".
- Sıra: `code` en sonda; ötekiler sayıca büyükten küçüğe, eşitse docs/08 §2 rol sırasıyla. Eski notta açık kalan "1 test, 1 sunucu" sırası bu kuralla kapandı.
- Test satırı: "Testler bir kez çalıştırıldı; sonuç: başarılı" (İngilizcesi "Tests ran once; result: passed").
- İngilizce `edit.api`: "Changing code on the server side".

## Üç akışta ortak
- `session.started` ve `session.ended` docs/08 §4 tablosunda yoktu; A3'te tabloya girdi (karar 0016). `reference/src/narrator.ts:187-188` ve katalog "Oturum başladı" ile "Oturum kapandı" veriyor; ilk istemden önceki grup `prompt: null`.
- **Belirsiz:** `prompt.submitted` için docs/08 §4 "Yeni bir istek gönderdin" diyor. docs/08 §5 ve docs/17:39-40 ise istemi grubun başlığı yapıyor; çizimde bu satır yok. Satır yazmadım. Kodda da yok: `narrate.ts` boş döner, katalogda anahtarı yok.
- Başarısız adım ayrı satırdır. docs/08 §5 bunu A3 kapısında açıkça söylüyor (karar 0018); kod da öyle yapıyor (`feed.ts`, `failureLine`).
- Sayılar `units.ts` ile biçimlendi: tr "8.510", en "8,510". Türkçede 4 basamaklı sayının gruplandığını CLDR bilgisinden varsaydım, çalıştırarak denetlemedim. Maliyet iki ondalıklı.
- Tekil biçimler A3'te geldi (karar 0016): "1 turn", "1 file changed".
- docs/07:91 abonelikte "Aboneliğin dışında olsaydı" başlığından söz ediyor. Özet şablonu (docs/07 §6) değişmediği için "liste fiyatıyla" yazdım.

## ozellik-ekleme
- Etkin süre 0–26 sn; 26–40 sn arası "sıra sende" olduğu için sayılmadı → 26 sn.
- Test sayıları A3'te çıktıdan okunuyor (karar 0016 madde 5). Satırlar değişmiyor, çünkü başarılı bitiş cümle üretmez (docs/08 §4); sayılar yalnız akış satırının yanında görünür.

## hata-duzeltme
- Etkin süre 28 sn. Stop'tan sonra gelen durum satırı "sıra sende" içinde kaldı.
- Düşen `npm run build` aynı komutla yeniden denendi, bu yüzden "Dikkat" yok (karar 0014 madde 6).

## alt-ajan-izin
- Alt ajanı başlatan araç akışta eski adıyla, `Task` olarak geliyor; docs/06:92'de adı `Agent`. A3'te eşleyici eski `Task` aracını da alt ajan sayıyor (karar 0016 madde 4). Beklenen satır "Yardımcı ajana iş veriyor".
- İzin isteği ile hemen ardından gelen `permission_prompt` bildirimi tek satırdır, çünkü ikisi aynı sinyal. docs/08 §5 bunu A3 kapısında açıkça söylüyor (karar 0018).
- Etkin süre: docs/09:27'de "araç koşarken geçen sürenin tamamı sayılır" ile "izin beklenirken geçen süre hiç sayılmaz" çakışıyor. İzin beklemesini düştüm: 15,6 + 3,3 = 18,9 sn → "19 sn". İzin beklemesi 15,6–23,7 sn arası, 8,1 sn → "8 sn".
- `npm uninstall` tanınan bir komut sınıfına girmiyor → "Bir komut çalıştırıyor". Kurulum sayılmadı.

# ALT-TAHMIN beklenenleri: notlar (`tahmin-gorevler`)

Elle hesaplandı: docs/09 §1.5, §4, §5, §9 ve karar 0019. Akış oynatılmadan, tahmin kodu çalıştırılmadan yazıldı. Zamanlar oturumun başından saniye, süreler ms.

- **Etkin süre.** Olaylar arasındaki en uzun boşluk 58 sn; 2 dakikanın altındaki boşluk bütünüyle etkin sayılır (docs/09 §2). Görevler +20 sn'de açıldı. Her görevin süresi bir öncekinin bittiği andan kendi bittiği ana kadardır: 4, 6, 5, 7, 5, 6, 8 ve 5 dakika.
- **Adım tahmini.** Elde tutulan adım, sıradaki ilk görevdir (görev listesinde "sürüyor" durumu yok). Tahmin, iki görev bitince başlar. Aralık, biten görevlerin birim başına sürelerinin çeyrekleridir (doğrusal ara değer).
  - 2. görev bitince, 620 sn'de, 3. görev için: [4, 6] → 4,5 / 5 / 5,5 dk. 5 dk sürdü: aralıkta.
  - 920 sn'de: [4, 5, 6] → 4,5 / 5 / 5,5. 7 dk sürdü: dışarıda, sapma 2/7.
  - 1340 sn'de: [4, 5, 6, 7] → 4,75 / 5,5 / 6,25. 5 dk sürdü: aralıkta, sapma 0,5/5.
  - 1640 sn'de: [4, 5, 5, 6, 7] → 5 / 5 / 6. 6 dk sürdü: üst uçta, aralıkta, sapma 1/6.
  - 2000 sn'de: [4, 5, 5, 6, 6, 7] → 5 / 5,5 / 6. 8 dk sürdü: dışarıda, sapma 2,5/8.
  - 2480 sn'de: [4, 5, 5, 6, 6, 7, 8] → 5 / 6 / 6,5. 5 dk sürdü: alt uçta, aralıkta, sapma 1/5.
- **Beş saatlik pencere.** Ölçümler beş dakikada bir: %60, 65, 72, 78, 83, 90, 96, 100. Sıfırlanma +3 sa'te.
  - İlk sayılı tahmin 720 sn'de üç ölçümle çıkar. İkili eğimler dakikada 1,0, 1,2 ve 1,4 puan; çeyrekler 1,1 / 1,2 / 1,3.
  - Kalan 28 puan: orta 28/1,2 dk = 1 400 000 ms. Hızlı uç 28/1,3 dk, ms'ye yuvarlanınca 1 292 308. Yavaş uç 28/1,1 dk, yuvarlanınca 1 527 273.
  - 1020, 1320, 1620 ve 1920 sn'de yeniden hesaplanan tahminin dolma anı gösterilenden en çok %6,25 uzaklaşır (1320 sn'de). Gösterilen tahmin değişmez (§1.5).
  - Tahmin çeyrek bakış süresinde, yani 11,25 dakikada en çok bir kez saklanır. Bu yüzden ikinci kayıt 1320 sn'de değil 1620 sn'de tutulur. O kayıt hâlâ ilk tahmindir; yalnız şimdiye göre yazılır: 392 308 / 500 000 / 627 273.
  - %100 ölçümü 2220 sn'de geldi. Gerçekleşen değer ilk kayıtta 1 500 000 ms (sapma 1/15), ikincide 600 000 ms (sapma 1/6). İkisi de aralıkta.
- **Haftalık pencere.** Ölçümler dakikada 0,1 puan, düzgün artar. 720 sn'de tek bir kayıt tutulur: aralığın iki ucu da 69/0,1 dk = 41 400 000 ms. Sıfırlanma 5 gün sonra olduğu için kayıt açık kalır. Açık kayıt sayılmaz.
- **Oranlar.** Adımlarda altıda dört aralıkta. Sapmalar sıralanınca 0, 0,1, 1/6, 0,2, 2/7, 0,3125; ortanca (1/6 + 0,2)/2 = 0,1833. Sınırda iki kayıt var; ölçüm beşte başladığı için oran verilmez. Toplamda sekizde altı aralıkta: %75.
