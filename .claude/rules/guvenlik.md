---
paths:
  - "packages/engine/src/server/**"
  - "packages/engine/src/mcp/**"
  - "packages/engine/src/preview/**"
  - "packages/engine/src/guard/**"
  - "packages/engine/src/store/**"
  - "packages/engine/src/pipeline/**"
  - "apps/desktop/**"
---

# Yerel güvenlik kuralları

Seyir kullanıcının makinesinde sunucu çalıştırır ve ajanın gördüklerinin özetini saklar. Buradaki bir kısayol, kullanıcının komutlarını ve dosya yollarını bir web sayfasına ya da başka bir sürece açar.

- Yalnız `127.0.0.1` dinlenir. `0.0.0.0`, `::` ya da ayarla değişen bağlama adresi yazma.
- Her uç belirteç ister; karşılaştırma sabit zamanlıdır. `Host` ve `Origin` denetimi isteğin ilk adımıdır. CORS başlığı gönderilmez.
- Durum değiştiren uç yalnız kullanıcı eylemiyle çağrılır; kuruluma, veri silmeye ve süreç başlatmaya ek onay kodu gerekir (docs/18 §6).
- Dosya veren her uç yolu `realpath` ile çözer ve proje kökünün altında olduğunu denetler; simgesel bağ, `..`, mutlak yol, sürücü harfi ve UNC yolu için ret testi yazılır. Hassas dosyalar hiç verilmez.
- Olay hattında sır süzgeci atlanamaz; süzgeçten geçmemiş metni depoya, günlüğe ya da API cevabına yazan yol olmaz.
- Önizleme ayrı kökendedir; çerçeve `sandbox` özniteliği taşır; deneme alanı yalnız `127.0.0.1` üzerindeki algılanan porta istek atar ve yönlendirme izlemez.
- MCP cevabında projeden gelen metin veri işaretinin içindedir ve kırpılır; araçlar komut çalıştırmaz, proje dosyası yazmaz, ağ isteği yapmaz (docs/12 §7).
- Koruma uçları `permissionDecision: "allow"` döndürmez.
- Dış istek yalnız `Registry` portundan, ilgili anahtar açıksa yapılır ve günlüğe yazılır.
- Süreç başlatırken argüman listesi kullan; kullanıcıdan ya da projeden gelen metni kabuk dizgisine ekleme.
- Bir güvenlik kuralını gevşetmen gerekiyorsa dur; gerekçeyi `ILERLEME.md`deki "Açık sorular"a yaz ve Enes'e sor.
