---
tags: [seyir, home]
updated: 2026-11-25
---

# Seyir

Yapay zekâ bir projeyi yazarken ne olup bittiğini kod bilmeyenin de anlayacağı biçimde gösteren ve ajanı eksikleri kapatmaya yönlendiren yerel program. Claude Code oturumlarını kancalar ve telemetriyle izler, projenin haritasını statik çözümlemeyle kurar, ajana MCP ile konuşur.

## Durum

- **2026-11-21:** A0 geçti. Aşağıdaki aşamalar **koşullu geçti**:
  - A1 (olay omurgası);
  - A2 (oturum, kullanım, canlı sunucu);
  - A3 (Atölye);
  - A4 (tahmin ve uyarılar);
  - A5 (Harita I: envanter ve çizge);
  - A6 (Harita II: mercekler ve canlı ısı);
  - A7 (güvenlik görünümü ve sağlık karnesi);
  - A8 (MCP ve izlenebilirlik sözleşmesi);
  - A9 (Claude Code eklentisi ve mod).
- **2026-11-22:** A10 (önizleme tezgâhı) **geçti**; bu aşamada canlı test yok.
- **2026-11-24:** A11 (koruma ve kontrol: emniyet kemeri, bütçe freni, kontrol noktaları, raporlar) ve A12 (çoklu ajan: Codex CLI ve Gemini CLI) **koşullu geçti** ([[Gunluk/2026-11-24|günlük]]).
- **2026-11-24:** A13 (masaüstü, yayın hazırlığı, kabul) **koşullu geçti**. Bu, planın son aşamasıydı; A0–A13'ün hepsi bitti.
  - Çıkanlar: npm paketi (5,1 MB, ağsız kurulum), Windows masaüstü uygulaması (Electron, 120,0 MB kurulum dosyası), README, SECURITY, CHANGELOG, veri dışa aktarma ve silme.
  - Kapı temiz ağaçta yeşil koştu. Kapsama hedeflerinin hepsi tuttu.
  - Kabul raporu: özelliklerde tamam 38, kısmi 8 (hepsi canlı test ister), yok 0.
- **2026-11-24:** A13 sonrası Atölye yeniden tasarlandı: proje piksel bir bina, ajan çalıştığı katta (karar 0035, 0036). Ardından bütün uygulama binanın diline geçti: sol şerit, pencereyi kaplayan sahne, ortak parçalar, tek tema (karar 0037). Sonra bina kaydırmasız ve bütün görünür oldu (iki kanat), sol şerit yerini plakalı üst çubuğa, sağ sütun tek bir yan panele bıraktı (karar 0038).
- **2026-11-25:** Bina çizgi film üslubuna geçti: kişilerde ve ajanın çevresinde adımlı hareketler, Enes'in seçtiği stil karesi A ile yeniden çizilen katlar, çatı ve iri kafalı kişiler (karar 0039). Ardından kişiler A karesine gerçekten uyacak biçimde yeniden çizildi ve her kata sakinler geldi; katları karartan örtü kalktı (karar 0040). Son olarak odalar A karesinin kendisinden kesildi, katlar A'nın oranına, kişiler daha büyük boya, asansör cam tüpe geçti (karar 0041). Enes renk, keskinlik ve doygunluk farkını gösterince resimler A'nın kendi pikselleriyle iki kat çözünürlükte yeniden kuruldu; çatı, sokak, taşlı toprak ve cam asansör de A'dan kesildi (karar 0042). Sırada Enes'in yeni görünüme bakması var ([[Gunluk/2026-11-25|günlük]]).

  Enes'e kalanlar:
  - kurulum dosyasını deneme kullanıcısında kurup kaldırmak; `npx` ve `npm i -g` ile temiz kurulum; kabul raporunu docs/23 §3 ve §5 ile tamamlamak (kapi-A13 §9);
  - ilk yayın kararları: yayın adresi, `appId`, imza, güvenlik bildirimi adresi, güncelleme denetimi (açık sorular 8–10);
  - gerçek kayıt ve `/usage` karşılaştırması;
  - CNL-CC canlı testi, sınır ölçümü adımı dahil;
  - gerçek bir oturumu ve bir işin ilerlemesini Atölye'den izlemek;
  - kendi projesinde `seyir scan` ve Harita sayfası; mercekler, ajanı izle ve fark görüntüleyici;
  - kendi projesinde karne, güvenlik merceği ve güvenlik açığı sorgusu; TH-22 kararı (DK2'de);
  - seviye 2 ile MCP'yi bağlamak ve gerçek oturumda denemek (CNL-MCP);
  - seviye 3 ile eklentiyi kurmak; terminalde ve VS Code'da bant ve pano (CNL-MOD);
  - kendi web projesinde Önizleme ve zaman tüneli (kapi-A10 §9);
  - emniyet kemeri ve bütçe freni gerçek oturumda (CNL-CC), kontrol noktası farkı ve raporlar (kapi-A11 §9); açık soru 7 (kanca belirteci);
  - Codex CLI ve Gemini CLI gerçek oturumda (CNL-CODEX, CNL-GEMINI); iki ajan aynı projede (kapi-A12 §9);
  - DK1 (T1 teslimi, beş soru testinin S1–S3 bölümü), DK2 (T2 teslimi, 10 kişiyle görüşme) ve DK3 (kapalı deneme, yayın kararı). Üçü de "Bekliyor".

  Etkin aşama yok: plan bitti. Ayrıntı: `ILERLEME.md`, `raporlar/kapi-A13.md`, `raporlar/kabul.md`. Sonraki işler (B aşamaları): [[25-ileri-asamalar]].
- **2026-11-25:** Arayüz baştan tasarlanıyor ([[kararlar/0043-pixel-co-yeniden-tasarim|karar 0043]]). Görünen ad Pixel-Co; siyah-beyaz ve dört simge rengi, açık/koyu tema. R1 (tasarım sistemi), R2 (canlı Atölye: konuşma balonları, canlı şerit, ekip, kat penceresi), R3 (Harita piksel şehir) ve R4 (veritabanı merceği: SQLite dosyaları salt okunur, [[kararlar/0044-veritabani-mercegi-sqlite|karar 0044]]) bitti. R5 (Önizleme yolculuğu: web uygulamasında tur sonu kareleri, masaüstü ve mobilde projenin test ekranları; [[kararlar/0045-onizleme-yolculugu|karar 0045]]) da bitti. Sunucu veritabanı (R4b, açık soru 13) ve kare çekimini kapatma ayarı (açık soru 14) Enes'in cevabını bekliyor.
- **2026-12-02:** İlk açık yayın ([[kararlar/0046-ilk-acik-yayin|karar 0046]], [[Gunluk/2026-12-02|günlük]]).
  - Depo: `github.com/enestanerr/Pixel-Co`. `main` dalı temiz bir commit'le başladı; eski geçmiş yerelde `master` dalında.
  - İki dilli pazarlama README'si ve topluluk dosyaları eklendi.
  - Yayın: v0.1.0 önizleme sürümü, Windows kurulum dosyasıyla.
  - docs/22 ve docs/23 yalnız yerelde. Çalışma artık `main` üzerinde.
  - CI ilk kez koştu. Test ortamına bağlı hatalar düzeltildi ve dördüncü koşu yeşil bitti.
    - Linux'ta e2e ve pack, ayrıca bütün perf ölçümleri koşuyu düşürmüyor (açık soru 15).
    - Kararsız üç e2e testi karar 0046 ekinde.
- Enes onay beklenmeden ilerlenmesini ve kendisine gereken adımların atlanmasını istedi ([[kararlar/0003-onay-beklemeden-tam-plan|karar 0003]]).
- Doğrulama kapıları DK1–DK3 Enes'in; ajan geçemez, "Bekliyor" kalır.

## Ana notlar

- İş sırası ve kapılar: `PLAN.md` (depo kökünde)
- Nerede olduğumuz: `ILERLEME.md` (depo kökünde)
- Kapsam ve ilkeler: [[00-kapsam-ve-kararlar]]
- Mimari: [[04-mimari]] · Test stratejisi: [[19-test-stratejisi]]
- Kararlar: `kararlar/` klasörü
- Günlük: `Gunluk/` klasörü
