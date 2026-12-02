---
paths:
  - "packages/mapper/**"
  - "samples/**"
---

# Harita kuralları

Haritanın yanlışı ürüne güveni bitirir. Eksik harita kabul edilir ve söylenir; uydurulmuş harita kabul edilmez.

- Dedektör yalnız gördüğünü yazar. Her öğe ve bulgu en az bir kanıt taşır: yol, satır, kısa alıntı. Kanıtsız öğe şemadan geçmez.
- Emin değilsen `confidence: 'unsure'` ya da `'likely'` yaz; çözemediğini kapsam beyanına ekle (docs/10 §10). Boş mercek "yok" demez, "bakamadım" ya da "aradım, bulamadım" der.
- Tarama yalnız okur. Proje dosyası çalıştırılmaz, betik koşturulmaz, bağımlılık kurulmaz, ağ isteği yapılmaz.
- Hassas dosyaların içeriği okunmaz; `.env` ailesinde yalnız değişken adları alınır.
- Model çağrılmaz. Kütüphane açıklaması gömülü sözlükten gelir.
- Her dedektörün olumlu ve olumsuz parça testi ve bir örnek projede beklenen sonucu olur.
- `samples/*/expected.json` elle, kaynak kod okunarak yazılır. Haritayı çalıştırıp çıktısını bu dosyaya kopyalama; test denetçisi bunu arar.
- Örnek projelerdeki sırlar sahtedir ve sahte olduğu adından anlaşılır.
- Ayrıştırıcı ağaçlarını ve ayrıştırıcıları `delete()` ile bırak; çözümleme iş parçacığında yapılır.
- Güvenlik bulgusunun metni hüküm vermez: "açık" değil "kimlik denetimi izi görmedim". İleti kataloğunda güvenlik bağlamında "güvenli" sözcüğü geçmez.
