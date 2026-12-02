# 0018 · A3 denetim düzeltmeleri

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A3 kapısı
- **Durum:** kabul edildi
- **Tür:** denetim bulgusu · belgeden farklı davranış · doküman boşluğunu doldurma

## Bağlam

A3 kapısında dört denetçi çalıştı: güvenlik (G), test (T), plan uyumu (P) ve sade dil (D). Bulguların hepsi bu kapıda düzeltildi. Aşağıda, belgelerin açık bıraktığı ya da kodun belgeden ayrıldığı yerlerde verilen kararlar var. Kapının ayrıntılı bulgu tablosu `raporlar/kapi-A3.md` §6'dadır.

## Kararlar

### Anlatım (docs/08)

1. **Birleşen satır dosyayı sayar (D8).**
   - Art arda gelen, aynı anahtarlı ve aynı tonlu satırlar birleşir.
   - Her çağrı başka bir dosyaya dokunduysa dosya sayılır: "Kodu okuyor (3 dosya)".
   - Bir dosyaya yeniden dokunulduysa çağrı sayısı da yazılır: "Kodu okuyor (2 dosya, 3 kez)".
   - Dosyası olmayan çağrılarda (komutlar) yalnız çağrı sayısı yazılır: "(3 kez)".
   - Önceki "(3 dosya)" yazısı aynı dosyanın üç kez okunmasını da üç dosya gibi gösteriyordu.
2. **Başarısızlık kendi satırıdır.** Çağrının bittiği yerde akışa eklenir ve birleştirilmez. Test başarısızlığı sayılarıyla söylenir: "1 test başarısız oldu (9 geçti)", "3 test başarısız oldu (5 geçti, 2 atlandı)". Sayı 1 ise tekil biçim kullanılır.
3. **Turun durma nedeni, yeni başlayanın bildiği sözcüklerle söylenir.**
   - Yeni nedenler: giriş sorunu, ödeme sorunu, cevabın çok uzaması, hizmetin yoğun ya da arızalı olması.
   - Tanınmayan neden için "Bir hata yüzünden durdu" denir. Eski "Bağlantı hatası yüzünden durdu" cümlesi çoğu zaman yanlış bir neden söylüyordu.
4. **Bitmiş oturum hata ile durduysa bunu söyler (P2).** Son turu hata ile biten oturum kapansa da özeti "Dikkat: oturum hata ile durdu." der.
5. **Özet satırları sadeleşti.**
   - Değişen dosyalar rolüyle verilir: "2 dosya değişti (test: 1, sunucu tarafı: 1)". Rolü `code` olan dosya "diğer kod" diye sayılır.
   - Sıralama: `code` her zaman en sonda. Ötekiler sayıca büyükten küçüğe dizilir; sayı eşitse docs/08 §2 rol sırası geçer.
   - Belirteç satırından "(önbellek okuma hariç)" kalktı. Test satırı artık "sonuç: başarılı" der.
   - ALT-ANLATICI beklenenleri bu metinlerle elle yeniden yazıldı (`fixtures/replays/expected/NOTLAR.md`).
6. **Aynı sinyal iki kez gelirse tek satır olur.** Art arda gelen izin isteği ve izin bildirimi tek satırdır. docs/08 §5 bunu artık açıkça söylüyor.
7. **Komut tablosu belgeyle eşitlendi.**
   - docs/08 §3, koddaki 37 anahtarı tek tek veriyor.
   - Eski toplu anahtarlar ayrıldı: `cmd.files` → taşıma, oluşturma, yazma ve izin; `cmd.lint` → denetleme ve biçimlendirme.
   - Yeni anahtarlar: `cmd.install-app`, `cmd.db-prepare`, `cmd.git-merge`, `cmd.git-stash`, `cmd.delete`.
   - `git checkout -- yol` ve `git restore yol` kaydedilmemiş değişikliği siler. Bu yüzden riskli sayılır.
8. **"Yalnız değişiklikler" süzgecinin tek bir tanımı var (T2).**
   - Süzgeç çekirdekteki `isChangeLine` işlevidir; arayüz de onu kullanır.
   - Her anlatıcı anahtarı iki listeden birine yazılıdır. Listeye girmeyen yeni bir anahtar testi düşürür.
   - Arayüzdeki eski kalıp önekleri topluca alıyordu. Bu yüzden `git status` ve veritabanı sorgusu değişiklik sayılıyor, dosya silme ve taşıma sayılmıyordu.
9. **Benzer adlı dosyalar o role düşmez (T8).**
   - `.env.example`, `.env.sample` ve `.env.template` ayar dosyasıdır; gizli ayar dosyası değildir. Sır süzgecinin `isSensitivePath` kuralı da aynısını söyler.
   - `.sql` dosyası yalnız göç klasöründe ya da göç adıyla (`0004_x.sql`, `V4__x.sql`) göçtür. Öbür `.sql` dosyaları koddur.
   - Her rol için, o role benzeyip ona düşmemesi gereken bir yol teste girer.
10. **Sade kipte sözlükçe işaretleri.**
    - Akış satırlarında ve "şu an" kartında, sözlükçede açıklaması olan terimler işaretlenir.
    - Bir terim, turda ilk geçtiği yerde bir kez işaretlenir.
    - Açıklama fareyle üzerine gelince ya da klavyeyle odaklanınca açılır; Escape kapatır.
    - Uzman kipte işaret yoktur.
11. **"Şu an" kartı yalnız ajan çalışırken görünür.** Çalışma durumları: çalışıyor, arka planda, özetliyor. İzin beklerken ya da sıra kullanıcıdayken kart yoktur, çünkü "Sınıyor" gibi bir evre sözcüğü o anda yanıltır.

### Güvenlik

12. **Gösteri, kişinin verisi değildir (G1).** Gösterinin oynattığı oturumlar yeni kimlikle başlar ve motor bu kimlikleri ayrı tutar. Bu oturumların sınır ölçümleri ve kanal zamanları kişinin hesabına yazılmaz. Böylece gösteri bir kanalı canlı gösteremez.
13. **Uzunluk sınırları ve süre bütçesi (G2).**
    - Dosya rolü için yolun yalnız son 1024 karakterine bakılır.
    - Olaydaki yol 1024 karakterde kırpılır (`MAX_EVENT_PATH`).
    - 4096 karakterden uzun bir Makefile satırı okunmaz.
    - Süre testleri motor paketindedir, çünkü çekirdek testleri saat kullanmaz. Her biri 100 ms bütçeyle koşar: 256 KB'lık tek satır, 64 tane neredeyse eşleşen satır, 200 KB'lık yol.
14. **Hassas dosyanın çok uzun yolu kısaltılır, düşürülmez (G3).** Kırpma yolun sonunu korur. Böylece `.env` gibi bir hedef yine tanınır ve uyarı yine çıkar.
15. **`doctor --rebuild` motorun kilidini tutar (G4).** Yeniden yazma süresince kilit alınır. Bu sırada başlatılan motor reddedilir. Önceden motor bu arada başlayabiliyordu; yeniden yazma da onun yazdığı özetleri daha eski bir görüntüyle eziyordu.

### Canlı akış ve ölçüm

16. **Yeni abone, okuduğu turları akıştan yeniden almaz (T4).**
    - Abone olunca, aynı dil ve seste başka abone yoksa, açık oturumların son üç turu ve "şu an" kartı gönderilmiş sayılır.
    - İstemci zaten `subscribed` iletisinden sonra her ekranı yeniden okur.
    - Önceden ilk değişiklik, oturumun son üç turunu bütün olarak yeniden gönderiyordu: PRF-ARAYUZ'da 55.147 baytlık bir ileti.
17. **Canlı değişiklik, süren bir okumanın altında kaybolmaz.**
    - Bir ekranın okuması sürerken o ekrana ait bir değişiklik gelirse okuma iptal edilir ve yeniden yapılır.
    - Sebebi kullandığımız kütüphane: TanStack Query, önbellekte henüz veri yokken süren ilk okumayı yenileme isteğinde iptal etmez, bitmesini bekler. Değişiklikten önce istenmiş okuma, değişikliği ezerdi.
    - Uçtan uca testlerde bu yüzden yeni açılan uyarı ve bitmiş oturum durumu ekrandan kayboluyordu.
18. **PRF-ARAYUZ eşikleri.**
    - İlk açılış 1,5 saniyenin altında kalır. Burada ölçülen, motorun 5.000 satırı ilk kez anlattığı açılıştır: tıklamadan ilk satıra kadar.
    - Bir canlı ileti 40 KB'ın altında kalır. Bu, 4 MiB'lık yavaş istemci sınırının yüzde birinden azdır.
    - Kaydırma kutusu gerçekten taşmalıdır: kutunun yüksekliğinin en az 20 katı. Taşmayan bir kutu 240 boş kare ölçerdi (T3).
19. **Süre ölçen testler ayrı ve tek işçiyle koşar (T3).** İkinci bir tarayıcı yanında çalışırken ölçülen süre bir şey söylemez. Kapı ve `tools/e2e.ts` önce öbür testleri, sonra `[PRF-` başlıklı testleri tek işçiyle koşturur.
20. **Temiz olmayan ağaçta kapının hükmü "koşullu"dur (T11).** Rapor, kapının koştuğu commit'i ve ondan farklı dosya sayısını yazar.

## Seçilmeyen seçenekler

- **40 KB eşiğini ölçülen değere göre yükseltmek:** eşik bir sınırı korur. 55 KB'lık ileti bir hataydı ve düzeltildi.
- **Canlı değişikliği ilk okuma bitince elle yeniden uygulamak:** sırayı istemcide kurmak gerekirdi. Okumayı yeniden yapmak daha basit ve her zaman doğru.
- **Uzun yolu tümüyle düşürmek:** hassas bir dosyaya yazma uyarısız kalırdı.
- **Süzgeci önek kalıbıyla genişletmek:** yeni bir anahtar sessizce yanlış listeye düşerdi.

## Etkisi

- Değişen belgeler:
  - docs/08: §2 benzer adlar; §3 tablo, süzgeç ve A3'te eklenenler; §4 başarısızlık ve durma nedenleri; §5 birleştirme, aynı sinyal ve "şu an" kartı.
  - Karar 0017 madde 8 düzeltildi.
  - `fixtures/replays/expected/NOTLAR.md`.
- Testler:
  - BRM-ANLATICI: `lines.test.ts`, benzer adlar, süre testi.
  - BRM-KOMUT: Makefile süre testi.
  - BRM-KANCA: uzun hassas yol.
  - ENT-AKIS: geç gelen abone, gerçek motorla uyarı süpürmesi (`alert-sweep.test.ts`).
  - ENT-API: aynı anda iki içe aktarma.
  - GUV-YEREL: gösteri ayrımı.
  - GUV-SIR: «gizli» işaretleri.
  - TKR-OYNAT: `doctor --rebuild` kilidi, `--print-feed`.
  - U2U-IZLE: bitmiş oturum, tablo tarihli maliyet, bildirimler.
  - U2U-KURULUM: durum satırının sonradan eklenmesi.
  - U2U-DIL: sözlükçe işaretleri.
  - PRF-ARAYUZ: ilk açılış ve canlı ileti boyu.
- Değişmez ilkelere dokunmuyor.

## Enes'in onayı

Gerekmiyor.
