# 17 · Arayüz (Atölye)

`apps/web`: React 19, Vite 8, Tailwind 4. Motorun sunduğu tek sayfalık uygulama; aynı paket masaüstü kabuğunda da çalışır. Arayüz iş kuralı içermez: gösterdiği her cümle, tahmin ve puan motordan gelir.

## 1. Bilgi mimarisi

```text
Seyir
├── Projeler (ana sayfa)            kartlar: son etkinlik, durum, karne özeti
└── Proje
    ├── Atölye      canlı: şu an, proje binası ve rehberi, ilerleme, yakıt, akış, dikkat
    ├── Harita      mimari çizim + mercekler: API · Veritabanı · Model · Kütüphaneler · Ortam · Arayüz · Testler · Güvenlik
    ├── Sağlık      karne, eksikler, "ajana gönder"
    ├── Önizleme    tezgâh, görsel zaman tüneli, API deneme alanı
    ├── Geçmiş      oturumlar, günler, raporlar, tahmin doğruluğu
    └── Bağlantı    seviye, kanallar, kurulum ve geri alma, veri ve gizlilik
```

Kabuk her sayfada aynıdır ve binanın dilindedir (kararlar 0037 ve 0038):

- **Üst çubuk:**
  - solda piksel yazıyla "Seyir";
  - plaka düğmeli sayfa bağlantıları: Projeler; proje seçiliyse Atölye, Harita, Sağlık, Önizleme, Geçmiş, Bağlantı. Her biri piksel simgeli; geçerli sayfa krem plakadır;
  - sağda proje seçici, bağlantı durumu ("Bağlı"; kanallar ipucunda ve ekran okuyucuda), kip (Sade | Uzman), dil (TR | EN) ve bildirim zili.
- **Dar çubuk:** 1280–1535 px'te ve telefonda sayfa bağlantıları yalnız simgedir; adları ekran okuyucuya ve ipucuna kalır. 1280 px'in altında çubuk satıra sığmazsa alt satıra geçer.
- **Pencere kaymaz (1280 px ve üstü):** her sayfanın üstünde bir başlık çubuğu durur (piksel yazıyla sayfa adı ve proje), gövde kendi alanında kayar. Atölye'nin kendi düzeni vardır (§2). Dar pencerede sayfa bir bütün olarak kayar.

Adresler kalıcıdır (`#/p/<proje>/harita?mercek=api&oge=<kimlik>`); bant ve bildirimler doğrudan ilgili yere bağlanır.

## 2. Atölye

Ürünün yüzü. Tek ekranda S1, S2, S3 ve "dikkat". Proje binası sahnede bütün olarak görünür ve hiç kaymaz (kararlar 0035 ve 0038): okumadan bakılan sahne, yanında aynı bilgiyi sözle veren panel.

```text
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ Seyir  [▣ Projeler] [▣ Atölye] ▣ Harita ▣ Sağlık …     [magaza ▾] ✓ Bağlı Sade|Uzman TR 🔔2 │
├──────────────────────────────────────────────────────────────┬────────────────────────────┤
│  ☁   çatı: vinç, sera  ☁       ☁   çatı (aynalı)   ☁         │ (yüz) Şu an    Claude Code │
│ ┌──────────────────────────┐┌──┐┌──────────────────────────┐ │ ● Testleri çalıştırıyor    │
│ │ 7 Arayüz   (çalışan)     ││▒▒││ 6 API                    │ │ 2 dk 14 sn · ana ajan      │
│ │ 5 Servis                 ││  ││ 4 Model                  │ │ ┌ Sınır ──┐ ┌ Kalan iş ─┐  │
│ │ 3 Testler (yardımcı)(ajan)│ ││ 2 Belgeler ▧ iskele      │ │ │ %62     │ │ ~1–2 sa    │  │
│ │ 1 Ayar                   ││[]││ 0 Güvenlik  kapı         │ │ └─────────┘ └────────────┘  │
│ └──────────────────────────┘└──┘│ -1 Veritabanı            │ ├────────────────────────────┤
│ ════════════════ sokak ═════════└──────────────────────────┘ │ ⚠ İznini bekliyor (2 dk)   │
│                                                              │ Bina rehberi  (yüz) Ana ajan│
│ Her kat projenin bir katmanı…                  Haritayı aç   │ [Akış] İlerleme  Yakıt      │
└──────────────────────────────────────────────────────────────┴────────────────────────────┘
```

Kartlar:

| Kart | İçerik | Boşken |
| --- | --- | --- |
| Dikkat | Sağ panelde, başın altında; açık uyarılar, önem sırasıyla; her biri ilgili yere götürür | Görünmez |
| Şu an | Sağ panelin başı: ajanın yüzü, "Şu an", cümle (piksel yazıyla), adımın süresi, işi yapan, etkinlik evresi, ajan rozeti; altında Sınır ve Kalan iş kutucukları | "Sıra sende" ya da "Bu projede açık oturum yok"; son oturumun özeti panelde kart olur |
| Proje binası | Haritanın her dolu katmanı bir kat, lobi (Güvenlik) ve bodrum (Veri); ajan son dokunduğu katta (ısının en sıcağı), izin beklerken lobideki kapıda; ısınan katlarda çalışan kişiler; test ya da belge eksikse (KR-T2, KR-B1) iskeleli kat. Kat düğmedir: Harita'yı o katmanla, lobi Güvenlik merceğini, iskele bulguyu açar | "Harita kurulunca bina burada yükselir." ya da tarama ilerlemesi |
| Bina rehberi | Ana ajan ve yeri sözle; yardımcılar (Uzman'da işleri); eksik katlar bağlantıyla | Oturum bitince "bina boş" |
| Sınır | Ajanın 5 saatlik penceresi, yüzde ve "Ölçüm" etiketi | Pencere yoksa görünmez; ayrıntısı Yakıt'ta |
| Kalan iş | Planın kalan süre tahmini "Tahmin" etiketiyle, ya da neden bilinmediği | Plan yoksa "Plan yok; kalan iş bilinmiyor." ve "Bilinmiyor" etiketi; düğme İlerleme'deki hazır isteğe götürür |
| İlerleme | Sekme. Çubuk, sayı, kalan süre aralığı ve dayanağı, adım listesi (etkin adım açık) | "Plan yok. Ajandan plan çıkarmasını iste" ve hazır istek düğmesi |
| Akış | Sekme (açılışta seçili). Tura göre gruplanmış anlatım satırları; süz: hepsi, yalnız değişiklikler, yalnız hatalar | "Henüz bir şey olmadı" |
| Yakıt | Sekme. Belirteç ve maliyet, hız, bağlam, sınır pencereleri; her sayının kaynağı üzerine gelince | Eksik kanal için "Nasıl açarım" bağlantısı |

Akış, İlerleme ve Yakıt sağ panelde tek çerçevede üç sekmedir; ok tuşları sekmeler arasında gezer. "Kalan iş"teki düğme İlerleme sekmesini açar ve odağı hazır isteğe koyar.

Bina sahnesi bir resimdir; söylediği her şey panelin başında ve rehberde metin olarak da durur. Katların erişilebilir adı kat numarasını, katman adını, dosya sayısını ve ajanın orada olup olmadığını söyler.

Sahnenin ölçüsü (karar 0038):

- **Geniş pencere:** sahne, üst çubuğun altında sağ panele kadar olan alanın tamamıdır. Bina oraya bütün olarak sığar ve kaymaz.
- **Dar pencere:** bina genişliği ve pencere yüksekliğinin en çok %80'ini alır; sayfa onu geçerek kayar.
- **Şekil:** tek kule (asansör sağda) ya da iki kanat (asansör ortada, sağ kanat aynalı). Hangisi daha büyük çiziliyorsa o seçilir. İki kanatta her düzeyde iki kat durur; soldan sağa, yukarıdan aşağı okununca sıra bozulmaz. Lobi zeminde sağ kanattadır, bodrum onun altındadır.
- **Ölçek:** iki kenarın birlikte verdiği en büyük ölçek, en çok 4 kat. Tam cihaz pikseli onda birden az kaybettiriyorsa tam piksel alınır, yoksa kesirli ölçek kullanılır.
- **Kutunun arkası:** binanın iki yanında gökyüzü ve sokak; çizimin altında toprak. Bina kutunun tabanına oturur.

Sağ panel 1280 px'te 360 px, 1536 px'ten sonra 440 px genişliktedir.

Birden çok açık oturum varsa sahnenin üstünde oturum sekmeleri çıkar; her sekme durum noktası taşır. Biten oturumda "Bu oturum bitti." notu da orada durur.

Sade ile Uzman farkı: Uzman kipte akış satırları komut ve yolu, Yakıt kartı dört belirteç türünü ve model dağılımını, İlerleme kartı adım başına süre ve belirteci gösterir; ayrıca "ham olaylar" çekmecesi açılır.

## 3. Harita

```text
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ Mercek: [Mimari] API  Veritabanı  Model  Kütüphaneler  Ortam  Arayüz  Testler  Güvenlik   │
│ ☐ ajanı izle   ☐ bu oturumun izi        ara: [ iade            ]                          │
├─────────────────────────────────────────────────────────────┬────────────────────────────┤
│   ┌─ Arayüz ──────┐      ┌─ API ─────────┐   ┌─ Veri ──────┐ │ POST /orders/{id}/refund   │
│   │ 6 sayfa       │ ───▶ │ 23 uç  ⚠ 4    │──▶│ 9 tablo ⚠ 2 │ │ işleyen: refund()          │
│   │ 31 bileşen    │      │  orders ●     │   │  orders     │ │ routes/orders.py:41        │
│   └───────────────┘      │  payments     │   │  refunds ●  │ │ kimlik denetimi: var       │
│                          └──────┬────────┘   └─────────────┘ │ yazar: refunds, orders     │
│                                 ▼                            │ testi: test_refund.py      │
│                          ┌─ Model ───────┐   ┌─ Dış ───────┐ │ etki: 3 dosya              │
│                          │ 2 çağrı       │──▶│ Stripe      │ │                            │
│                          └───────────────┘   └─────────────┘ │ [Kodu göster] [Ajana sor]  │
│ Python ve TypeScript tam çözümlendi · 6 içe aktarma çözülemedi                            │
└─────────────────────────────────────────────────────────────┴────────────────────────────┘
```

- **Mimari mercek** (`@xyflow/react`): katman kutuları ve aralarındaki akış. A5'te kutular CSS ızgarasında, akış liste olarak çizilir; çizim A6.8'de gelir (karar 0021). Kutuya tıklayınca içi açılır (öğeler). Yerleşim belirlenimcidir: katmanların yeri sabit bir ızgaradadır, öğeler ada göre sıralanır; aynı harita her açılışta aynı görünür. 200'den çok öğesi olan katman kümelenir (klasöre göre).
- **Liste mercekleri** (API, Veritabanı, Model, Kütüphaneler, Ortam, Arayüz, Testler): tablo; sütunlar merceğe özgü (docs/10 §6–8); sıralama ve süzme. Veritabanı merceğinde ek olarak ilişki çizimi.
- **Güvenlik merceği:** alanlara göre önlemler ve riskler (docs/11 §3.3).
- **Yan panel:** seçili öğenin gerçekleri, kanıtı, ilgili öğeler, etki, bulgular; "Kodu göster" salt okunur görüntüleyiciyi açar (ilgili satıra kayar); "Ajana sor" o öğe hakkında hazır istek üretir.
- **Kapsam satırı** her zaman görünür (docs/10 §10).
- Sade kipte öğe adlarının yanında rolü yazılır ("sipariş iadesi — sunucu ucu") ve teknik sütunlar gizlenir.

## 4. Sağlık

Sekiz kategori çubuğu (docs/11 §4), altında eksik listesi: önem, başlık, "neden önemli" cümlesi, kanıt, emek, durum. Satırda: **Ajana gönder**, **Kanıtı göster**, **Kapat** (gerekçe ister). Üstte: "En önemli 3 eksiği gönder". Kapanan eksikler ayrı sekmede, hangi oturumda kapandığıyla.

## 5. Önizleme, Geçmiş, Bağlantı

- **Önizleme:** docs/14. Solda çerçeve ve cihaz seçici; sağda sunucu durumu ve sayfa listesi; altta görsel zaman tüneli.
- **Geçmiş:** oturum listesi (tarih, süre, tur, belirteç, başlık; özetin tamamı oturum seçilince yan kartta, karar 0016); gün görünümü (projelere göre yığılmış çubuk); rapor düğmeleri (docs/15 §5); "tahminlerim ne kadar tuttu" (docs/09 §9).
- **Bağlantı:** dört seviye basamak olarak; her kanalın durumu (son olay zamanı); "Bir üst seviyeye geç" sihirbazı (fark ve onay, docs/06 §7); "Bağlantıyı kaldır"; veri bölümü (depo boyutu, saklama süresi, dışa aktar; silme komutu Uzman kipte, silme motor dururken komut satırından yapılır, karar 0034); dış istek anahtarları (docs/20 §6); `seyir doctor` çıktısını kopyalama.

## 6. İlk açılış

1. Dil ve kip: "Kod yazıyor musun?" — "Hayır, yapay zekâ yazıyor" (Sade) / "Evet" (Uzman). Sonradan değişir.
2. Geçmiş içe aktarılır; ilerleme çubuğu; sonunda "N proje, M oturum bulundu".
3. "Canlı izlemek ister misin?" — seviye 1 sihirbazı. "Şimdi değil" denirse ürün seviye 0'da çalışır ve bunu hatırlatmaz; yalnız Bağlantı sayfasında durur.
4. Hiç Claude Code oturumu bulunmazsa: kısa bir açıklama ve kayıtlı bir gösteri oturumunu oynatma düğmesi (`seyir replay` ile aynı veri).

## 7. Tasarım dili

- **Yön:** bütün uygulama binanın dilindedir (karar 0037): Atölye'de sahneyi dolduran piksel bina (karar 0035), her sayfada aynı kabuk ve aynı parçalar.
- **Tema:** tek tema, mürekkep mavisi; açık tema yok. Binanın renkleri resmin kendi renkleridir.
- **Parçalar:**
  - Kart: 2 px çerçeve, küçük köşe, bulanıksız sert gölge; başlık piksel yazıyla.
  - Birincil düğme: binanın tabelaları gibi krem plaka, mürekkep harfli. Basılınca gölgesine iner.
  - Öbür düğmeler: panel renginde, 2 px çerçeveli.
  - Anahtar (Sade | Uzman, TR | EN, süzgeç): seçili dilim krem plakadır.
  - Çubuk: 6 px'lik hücrelere bölünmüş piksel göstergesi.
  - Sekmeler: piksel yazıyla; seçili olan panelin rengine çıkar ve altı çizilir.
  - Köşeler bütün uygulamada 1–3 px; yumuşak gölge yok.
  - Proje kartının başında binanın çatısı, gökyüzünün önünde.
- **Tipografi:**
  - Arayüz için sistem yazı tipi yığını; sayılar ve kod için tek aralıklı yığın.
  - Pixelify Sans (tek ağırlık, kalın yapılmaz; karar 0036):
    - "Seyir" adı;
    - sayfa başlıkları;
    - kart başlıkları ve sekmeler (cümle düzeninde, 18 px);
    - bina tabelaları;
    - şu an cümlesi.
  - Sayı gösteren alanlar piksel yazı tipine girmez, çünkü o yazı tipinde 5 S'ye, Z 2'ye, 2 8'e benzer. Tabeladaki kat numarası sistem yazı tipiyle kalın; sınır yüzdesi ve kalan süre sayı ve sistem yazı tipiyle yazılır.
  - 18 px'ten küçükte piksel harfler bulanıklaşır (yazı tipinin tam piksel ızgarası yok).
  - Şu an cümlesi 22 px; ayrıntı 13–14 px.
- **Renk anlamı:** çalışıyor (mavi), bekliyor (kehribar), iyi (yeşil), hata (kırmızı), risk (kırmızı çerçeve ve simge), bilgi (gri). Anlam hiçbir zaman yalnız renkle verilmez: simge ve sözcük birlikte.
- **Sayı etiketi:** ölçüm düz; tahmin "~" ile ve italik değil, noktalı altçizgiyle; bilinmiyor "—" ve açıklamasıyla.
- **Hareket:** ısı parlaması, yeni satır girişi ve bina sahnesi dışında hareket yok. Sahnede ajan saniyede 8 karelik adımlarla yürür ve asansöre biner; kat değiştirmeden önce yeni katın 1,5 sn sürmesini bekler (lobi hemen). Çizgi film hareketleri (karar 0039) de aynı adımla oynar:
  - kişiler zıplar, durunca ezilip esner; ayakta nefes alır, yazarken sallanır;
  - balon fırlayarak açılır;
  - ajanın çevresinde balonu tekrar eden bir dokunuş çizilir (kod, sayfa, ter, konfeti, duman, nokta);
  - asansör varınca esner, gökte bulutlar kayar;
  - katların sakinleri (karar 0040) yazarken sallanır, kahve molasında nefes alır, uyuklarken yavaş nefes alır ve başından Z'ler yükselir.

  Sekme görünmezken durur. `prefers-reduced-motion` açıkken hiçbiri yok: ajan doğrudan yerinde görünür.
- **Yoğunluk:** Sade kipte kart başına en çok bir cümle ve iki sayı.
- Bileşenler küçük ve yerel yazılır (düğme, kart, çubuk, rozet, tablo, çekmece, ipucu); arayüz kitaplığı eklenmez. Grafikler elde SVG: çubuk, kıvılcım çizgisi, yığılmış çubuk.

## 8. Durum yönetimi ve veri

- Sunucu durumu TanStack Query ile; canlı güncellemeler WebSocket iletisiyle ilgili sorgu önbelleğini günceller (docs/18 §5).
- Arayüz durumu (kip, dil, açık çekmece, süzgeç) Zustand ile ve adres çubuğuyla eş.
- Uzun listeler (akış, kütüphaneler, olaylar) sanallaştırılır.
- WebSocket koparsa kabukta (sol şeridin dibinde) "bağlantı koptu, yeniden deniyor" ve son verinin yaşı; veri sessizce bayatlamaz.
- Metinler `core` paketindeki ileti kataloglarından gelir; motorun gönderdiği cümleler zaten kullanıcının dilindedir, arayüz yalnız kendi etiketlerini çevirir.

## 9. Erişilebilirlik

- Her etkileşim klavyeyle yapılır; odak sırası görsel sırayı izler; odak halkası görünür.
- Canlı bölgeler: "şu an" kartı `aria-live="polite"`; `urgent` uyarılar `assertive`. Akış canlı bölge değildir (çok sık).
- Karşıtlık WCAG AA; tek tema olduğundan durum renkleri bir kez sınanır. Erişilebilirlik testleri sistemin açık ve koyu tercihinde ayrı ayrı tarar; ikisi de aynı paleti görür.
- Harita çiziminin klavye ve ekran okuyucu karşılığı liste mercekleridir; her şey çizim olmadan da erişilir.
- Her etkileşimli öğe `data-testid` taşır.

## 10. Testler

| Kimlik | Kapsam |
| --- | --- |
| U2U-IZLE | Kayıtlı akış oynatılır: Atölye'de cümleler, durum geçişleri, dikkat şeridi, yakıt değerleri beklenenle aynı; kip ve dil değişimi |
| U2U-HARITA | Örnek projede mercekler, yan panel, arama, kapsam satırı; "ajanı izle" |
| U2U-KARNE | Eksik listesi, görev metni üretimi, kapatma |
| U2U-KURULUM | İlk açılış ve seviye 1 sihirbazı: fark görünür, onaysız yazılmaz, geri alınır (geçici ev klasöründe) |
| U2U-DIL | Bütün sayfalar iki dilde; taşan ve kesilen metin yok (1280 ve 1024 genişlik) |
| ERS-ARAYUZ | Otomatik erişilebilirlik taraması (axe) hatasız; klavyeyle Atölye turu |
| PRF-ARAYUZ | 5.000 satırlık akış ve 2.000 öğeli harita: kaydırma akıcı, ilk çizim 1,5 sn altı |
