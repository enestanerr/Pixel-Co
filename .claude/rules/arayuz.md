---
paths:
  - "apps/web/**"
---

# Arayüz kuralları

- Arayüz iş kuralı içermez: cümle, tahmin, puan ve durum motordan gelir. Arayüzde sınıflandırma, hesap ya da metin üretimi yazma.
- Ajandan ve projeden gelen her metni düz metin olarak bas. `dangerouslySetInnerHTML` ve Markdown gösterimi yok.
- Sabit metin yok; her etiket ileti kataloğundan, iki dilde. Yeni anahtar eklerken ikisini birlikte ekle.
- Her sayının yanında kaynağı vardır: ölçüm, tahmin (aralıkla) ya da bilinmiyor (nedeniyle). Boş durum bir sonraki adımı gösterir (docs/03 §7).
- Anlam yalnız renkle verilmez: simge ve sözcük birlikte. Kırmızı yalnız gerçek hata ve geri alınamayan iş içindir.
- Sade kipte kart başına en çok bir cümle ve iki sayı; yol, komut ve kimlik yalnız Uzman kipte.
- Her etkileşimli öğe klavyeyle kullanılır ve `data-testid` taşır.
- Belirteç `sessionStorage` dışında bir yere yazılmaz; adrese, günlüğe ya da önizleme çerçevesine geçmez.
- Arayüz kitaplığı ve grafik kitaplığı ekleme; bileşenler yereldir, grafikler elde SVG (docs/17 §7).
- Uzun listeler sanallaştırılır; WebSocket koparsa veri yaşıyla birlikte gösterilir.
