# 0035 · Atölye: piksel bina sahnesi

- **Tarih:** 2026-11-24
- **Aşama ve iş:** A13 sonrası, arayüz yeniden tasarımı
- **Durum:** kabul edildi
- **Tür:** belgeden farklı davranış (docs/17 §2 ve §7)

## Bağlam

Enes, A13'ten sonra Atölye'yi inceledi ve şunları söyledi:

- İşlevler tam, ama arayüz sıkıcı, boğuk ve tek düze.
- Kullanıcıyı kitap okur gibi her şeyi okumaya zorluyor.
- İzleme ekranı karakterler ve hareketle göz ucuyla izlenebilir olmalı.

docs/17 §7 ise "sakin bir alet panosu", "ısı parlaması ve yeni satır girişi dışında hareket yok" diyor.

Yön, impeccable'ın yön turunda seçildi:

1. Zarın atadığı Gar Panosu ve öbür kartlar boyalı görsellerle gösterildi. Enes bunları "çok AI" bulup reddetti.
2. Enes kodlamayı yansıtan, birden çok insan tipinin çalıştığı bir piksel stüdyo istedi.
3. Yan kesit bina önizlemelerinden ortadaki yoğunluktaki D2 onaylandı.
   - Önizleme: `apps/web/.impeccable/mocks/decision/pixel-tower-d2.png`.
   - Yön kaydı: `apps/web/.impeccable/surfaces/src-pages-workshop-tsx.md`.

## Seçenekler

- (a) **Docs/17'deki alet panosu kalır,** yalnız renk ve yazı tazelenir. Şikâyetin kendisi olan "okutan" ekran kalır.
- (b) **Boyalı karakterli sahneler** (gar, han, fener başlı rehber). Enes reddetti.
- (c) **Piksel bina.**
  - Projenin katmanları binanın katlarıdır.
  - Ajan dokunduğu katta çalışan bir kişidir; kat değiştirince asansöre biner, onay beklerken lobideki kapıya iner.
  - Eksik parça iskeleli kattır.
  - Ayrıntı (akış, ilerleme, ham olaylar) sahnenin altında, bir tık ötededir.

## Karar

(c). Kurallar:

1. **Sahne yalnız motorun verdiğini çizer.**
   - **Katlar:** haritanın katmanlarıdır. Öğesi olmayan katman kat olmaz. Lobi (Güvenlik) ve çatı her zaman vardır.
   - **İskeleli kat:** yalnız motorun bulgusuyla çıkar.
     - Test katmanı yoksa ve KR-T2 açıksa Testler katı iskelelidir.
     - Belge katmanı yoksa ve KR-B1 açıksa Belgeler katı iskelelidir.
   - **Ajanın katı:** canlı ısının en sıcak katmanıdır, yani son dokunuş.
   - **Yardımcı ajanlar:** ana ajanın yanında ekip olarak durur. Her birine ayrı kat iddia edilmez, çünkü ısı alt ajanı ayırt etmez.
   - **Duruş ve balon:** oturumun durumundan ve evresinden gelir.
2. **Hareket docs/17 §7'nin istisnasıdır.**
   - Hareketler: piksel kare dizileri, asansör ve yürüyüş.
   - Kare hızı düşüktür (4–8 kare/sn). Sekme görünmezken durur.
   - `prefers-reduced-motion` açıkken hareket yoktur: ajan doğrudan katında görünür.
3. **Görseller pakete girer, dışarıdan bir şey yüklenmez.**
   - Kaynak: GPT image modeliyle üretilir, sonra gerçek piksel ızgarasına indirilip renk sayısı azaltılır.
   - Dosyalar küçük PNG'lerdir; ekrana `image-rendering: pixelated` ile tam katlarla büyütülerek çizilir.
   - Her görselin üretim istemi yanında saklanır.
   - Başka ürünlerin varlıkları kopyalanmaz, Anthropic adı ve logosu kullanılmaz.
4. **Görsel işleme betiği Node ile yazılır** (`tools/`). Yeni bağımlılık eklenmez; PNG okuma ve yazma `node:zlib` ile yapılır.
5. **Erişilebilirlik ve kipler.**
   - Sahne bir resimdir; aynı bilgi sağdaki Bina rehberinde ve "şu an" satırında metin olarak durur.
   - Katlar klavyeyle seçilir ve Harita'yı açar.
   - Sade ile Uzman aynı sahneyi görür; Uzman'da yan sütun ve alt bölüm daha çok sayı taşır.
6. **Kabuk.**
   - Tema: koyu mürekkep mavisi kabuk, açık tema sürümüyle.
   - Yazı: başlık ve büyük sayılar için piksel yazı tipi, metin için sistem yazı tipi. Yazı tipi dosyası pakete girer ve lisansı OFL olmalıdır.
   - Renk anlamı (kehribar dikkat, kırmızı gerçek hata) değişmez.

## Gerekçe

- Enes'in iki gerçek kullanıcısı (kod bilmeyen ve geliştirici) ekrana göz ucuyla bakıyor.
- Bina, S1'i ("ne yapıyor") ve "beni bekliyor mu"yu okumadan cevaplıyor; iskeleli kat S5'i ("ne eksik") gösteriyor.
- Veri zaten var: ısı, harita katmanları, karne ve oturum durumu. Arayüz iş kuralı eklemiyor, yalnız çiziyor.

## Etkisi

- **docs/17:** §2'deki Atölye çizimi ve kart tablosu bu karara göre güncellenir; §7'nin hareket maddesine bu karar istisna olarak yazılır.
- **Mini harita kartı:** kalkar. Bina, katmanları ve ısıyı gösteren mini haritanın yerini alır.
- **DESIGN.md:** yapı bitince yapılmış haliyle yazılır.
