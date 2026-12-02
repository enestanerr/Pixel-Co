# 14 · Önizleme tezgâhı

Proje o an görüntülenebilir bir durumdaysa onu Atölye'nin içinde gösterir ("göster"). Üç parçası var: çalışan uygulamanın gömülü önizlemesi, kontrol noktalarına bağlı görsel zaman tüneli ve arka uç projeleri için API deneme alanı.

## 1. Ne zaman "görüntülenebilir"

| Proje türü | Belirti (docs/10 D-16, D-18) | Önizleme |
| --- | --- | --- |
| Arayüzü olan web projesi | Geliştirme komutu ve çatı bulundu | Uygulama, cihaz çerçeveleri içinde |
| Yalnız sunucu (API) | Uç noktalar var, arayüz yok | API deneme alanı; varsa belge sayfası (`/docs`, `/swagger`) |
| Durağan site | `index.html` var, derleme yok | Seyir'in durağan dosya sunucusu |
| Hiçbiri (kitaplık, betik) | — | "Bu projede gösterilecek bir ekran yok"; yerine son test koşusu ve çalıştırma komutları |

## 2. Geliştirme sunucusu

Seyir sunucuyu iki yoldan bulur:

1. **Zaten çalışıyor.** Ajan `cmd.serve` sınıfında bir komut başlattıysa ya da bilinen portlardan biri dinleniyorsa (algılanan port; yoksa 3000, 5173, 4321, 8000, 8080, 4200) Seyir yalnız **bağlanır**. Port denetimi yalnız `127.0.0.1` üzerinde, yalnız bu listede yapılır.
2. **Seyir başlatır.** Kullanıcı "Başlat"a basar; Seyir çalıştıracağı komutu ve klasörü gösterir, onay alır (İ-03), `ProcessRunner` ile başlatır.

**Karar 0030** bu bölümü ve aşağıdakileri ayrıntılandırır: komutlar kabuksuz çalışır (Windows'ta `.cmd` yalnız güvenli argümanlarla), paket yöneticisi kilit dosyasından seçilir, seçim motorun ayarına yazılır (projeye değil), başlatma tek kullanımlık bir kod ister.

Komut seçimi: `.claude/launch.json` varsa oradaki tanım (Claude masaüstü uygulamasının önizleme yapılandırması: `runtimeExecutable`, `runtimeArgs`, `port`, `cwd`, `url`); yoksa `package.json` içindeki `dev`, sonra `start`; Python'da haritanın çatı bilgisinden motorun kurduğu, yalnız `127.0.0.1`'e bağlanan komut (`uvicorn …`, `flask run`, `manage.py runserver`); README satırları çalıştırılmaz. Onay kutusu betiğin gövdesini ve `pre`/`post` betiklerini de gösterir; kabuk, satır içi kod ve uygulamayı ağa açan argüman adayı engeller (karar 0030 madde 18–19). Birden çok aday varsa kullanıcı seçer ve seçim proje ayarına yazılır.

Kurallar:

- Proje başına bir sunucu. Port doluysa başlatılmaz; "bu portta zaten bir şey çalışıyor, ona bağlanayım mı" diye sorulur.
- Çıktısının son 200 satırı sır süzgecinden geçip Uzman kipte görünür; Sade kipte tek satır: "Uygulama çalışıyor" ya da "Uygulama başlarken hata verdi".
- Seyir'in başlattığı sunucu Seyir kapanınca durdurulur (Windows'ta süreç ağacıyla birlikte). Ajanın başlattığına dokunulmaz.
- Sunucu 60 saniyede portu açmazsa başlatma başarısız sayılır ve çıktı gösterilir.

## 3. Gömülü önizleme

- Uygulama bir `iframe` içinde gösterilir. `sandbox="allow-scripts allow-forms allow-same-origin allow-popups"`; kaynak adresi geliştirme sunucusunun kendi kökenidir (`http://127.0.0.1:<port>`), Seyir'in kökeninden farklıdır. Önizlenen uygulama Seyir'in belirtecini, deposunu ve API'sini göremez (İ-08; docs/20 §4).
- Çerçeveye alınmayı reddeden uygulamalarda (`X-Frame-Options`, `frame-ancestors`) önizleme boş kalır; Seyir bunu başlık denetimiyle anlar ve "yeni sekmede aç" ile ekran görüntüsü kipini önerir. Masaüstü uygulamasında (A13) önizleme ayrı bir web görünümüdür ve bu kısıt kalkar.
- Cihaz çerçeveleri: telefon (390 genişlik), tablet (820), masaüstü (1280), tam genişlik. Yön değiştirme.
- Adres çubuğu yalnız aynı kökende gezinmeye izin verir. Haritadaki sayfalar (docs/10 §8.3) hızlı gezinme listesidir.
- **Yenileme:** çoğu geliştirme sunucusu kendi yeniler. Seyir ek olarak, arayüz katmanında bir dosya değişip 2 saniye içinde çerçeveden etkinlik gelmezse çerçeveyi yeniden yükler; bu davranış kapatılabilir.
- **Durağan site:** motorun kendi dosya sunucusu ayrı bir `127.0.0.1` portunda açılır; çerçeve onu tek kullanımlık bir anahtarla açar (çerez), nokta ile başlayan yollar (`.env`, `.git`) ve kökün dışı verilmez (karar 0030 madde 10).
- Sunucu durumu şeridi: 15 saniyede bir kök adrese istek; yeşil (2xx, 3xx), sarı (4xx), kırmızı (5xx ya da cevap yok).

## 4. Ekran görüntüsü

`Browser` portu: `playwright-core`, sistemde kurulu tarayıcıyla (`channel: 'msedge'`, yoksa `'chrome'`); tarayıcı indirilmez. Hiçbiri yoksa `NoBrowser`: özellik "tarayıcı bulunamadı" der ve geri kalan her şey çalışır.

- Görüntü başsız kipte, üç genişlikte (390, 820, 1280) alınır; tam sayfa değil, ilk ekran (en çok 2.000 piksel yükseklik).
- Hangi sayfalar: kök ve haritadaki en çok 5 sayfa; kullanıcı listeyi düzenler.
- Dosyalar `~/.seyir/shots/<proje>/<kontrol-noktası>/<sayfa>-<genişlik>.png`; toplam 500 MB sınırı, eskiler silinir.
- Başsız tarayıcı yalnız önizleme kökenine gider; sayfanın dışarıya (yazı tipi ağları, analiz betikleri) giden istekleri kesilir, bu yüzden görüntüde dış kaynaklar eksik olabilir (karar 0030 madde 11).
- Giriş gerektiren sayfalar giriş ekranını gösterir; Seyir kimlik bilgisi istemez ve saklamaz. Kullanıcı kendi oturumuyla bakmak isterse gömülü önizlemeyi kullanır.

## 5. Görsel zaman tüneli

Kontrol noktaları (docs/15 §4) alınırken sunucu çalışıyorsa ekran görüntüsü de alınır. Zaman tüneli:

- Yatay şerit: her kontrol noktası bir küçük resim; altında zaman ve o ana kadar biten adım.
- İki noktayı seçince **karşılaştırma**: yan yana ya da kaydırıcıyla üst üste; değişen bölgeler çerçevelenir (piksel farkı; eşik %2). Fark Atölye'de tuval üzerinde hesaplanır; görüntü kitaplığı yoktur (karar 0030 madde 14).
- A10'da görüntü elle alınan noktada ve ajanın `checkpoint` aracında çekilir; kendiliğinden alınan noktalar A11.5'te gelir.
- Bir noktaya tıklayınca o andaki karne, haritanın iz haritası ve o aralıkta değişen dosyalar da görünür: "bu görüntü ile öncekinin arasında ne oldu".
- Kod bilmeyen kullanıcı için asıl değer: "dün çalışıyordu, bugün bozuk" durumunda hangi oturumdan sonra değiştiğini görmek.

### 5.1 Yolculuk

Uygulamanın ilk adımdan bugüne nasıl göründüğü, elle nokta almadan (karar 0045):

- **Kare:** Canlı bir oturumda her tur bittiğinde, uygulama tezgâhta çalışıyorsa ve tarayıcı varsa kökün ilk ekranı 1280 genişlikte bir kez çekilir. Kareler arasında en az 60 sn olur. Bu sürede biten turlardan yalnız sonuncusu çekilir. Son kareyle aynı kare tutulmaz.
- **Sınır:** Proje başına 160 kare ve 80 MB. Sınır aşılınca ilk ve son kare kalır, aradakilerin her ikincisi silinir; yolculuk her zaman ilk adımdan bugüne uzanır.
- **Yer:** Kareler `~/.seyir/journey/<proje>/` klasörüne yazılır; projeye hiçbir şey yazılmaz.
- **Test ekranları:** Masaüstü ve mobil uygulama tezgâhta çalışmaz. Bu yüzden projenin testlerinin ve ajanın bıraktığı ekran görüntüleri de dizilir: `screenshots`, `__screenshots__`, `test-results`, `playwright-report`, `goldens` gibi klasörlerdeki ya da adı ekran görüntüsü gibi olan PNG, JPEG ve WebP dosyaları. Bu dosyalar yerinde okunur, kopyalanmaz ve her proje dosyası gibi korumadan geçer.
- **Kart:** Kartta büyük bir sahne, zamanda gezdiren kaydırıcı, ilk adımdan bugüne oynatma ve küçük resim şeridi bulunur. İki kaynak da varsa "Uygulama | Test ekranları" seçilir. Kare çekilmiyorsa nedeni tek cümleyle yazılır.

## 6. API deneme alanı

Arayüzü olmayan projeler için. Haritadaki uç noktalar listelenir; biri seçilince yöntem, yol, yol parametreleri ve gövde için alanlar çıkar.

- İstek motor üzerinden gider (tarayıcıdan değil; kökenler arası kısıta takılmaz) ve **yalnız** `127.0.0.1` üzerindeki algılanan porta gönderilebilir. Başka adres kabul edilmez (GUV-ONIZLEME).
- Gövde şeması biliniyorsa (pydantic modeli, zod şeması; dedektör çıkardıysa) örnek gövde üretilir; bilinmiyorsa boş JSON.
- `GET` dışındaki yöntemler her seferinde onay ister: "Bu istek veriyi değiştirebilir."
- Cevap: durum, süre, gövde (biçimlendirilmiş, 100 KB ile sınırlı), başlıklar. Cevap saklanmaz.
- Projenin kendi belge sayfası varsa (`/docs`, `/swagger`, `/redoc`) onu gömmek ilk tercihtir.

## 7. Testler

| Kimlik | Kapsam |
| --- | --- |
| ENT-ONIZLEME | Komut seçimi (launch.json, betikler, Python); var olan sunucuya bağlanma; port çakışması; süre aşımı; durdurma (Windows süreç ağacı dahil) |
| GUV-ONIZLEME | Çerçeve `sandbox` öznitelikleri; önizleme kökeninden Seyir API'sine istek reddedilir; deneme alanı yerel olmayan adrese istek göndermez; `GET` dışı yöntem onaysız gitmez |
| U2U-ONIZLEME | Örnek Vite projesi: başlat, çerçevede görün, dosya değiştir, yenilendiğini gör, ekran görüntüsü al, iki kontrol noktasını karşılaştır |
