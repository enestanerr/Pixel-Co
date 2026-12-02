---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "apps/web/e2e/**"
  - "fixtures/**"
  - "tools/gate.ts"
---

# Test kuralları

- Beklenen değer sistemden bağımsız gelir: elle hesaplanmış sayı, elle yazılmış cümle, elle yazılmış öğe listesi. Sistemin çıktısını beklenen değer olarak yapıştırma.
- Her kural için ret örneği yaz: sınıflandırıcı, dedektör, güvenlik denetimi, koruma kuralı, süzgeç, şema.
- Dosyanın başında grup kimliğini belirt (`// group: BRM-TAHMIN`) ve `describe` adına yaz. Kimlikler docs/19 §4'teki gibidir.
- Saat ve kimlik sabit verilir (`FixedClock`, `SeqSource`). Zamana, rastgeleliğe ya da test sırasına bağlı test yazma.
- Entegrasyon testleri geçici ev klasörü ve rastgele port kullanır; gerçek `~/.claude` ve `~/.seyir` klasörlerine dokunmaz.
- Sahte port yalnız o testin beklediği çağrıları tanımlar; tanımsız çağrı testi düşürür.
- Gerçek ajan isteyen testi `live` olarak işaretle; koşmadıysa rapor "çalıştırılmadı" der.
- Örnek veri elle kurulur ya da `tools/record.ts --scrub` ile temizlenir. Gerçek kayıt dosyası, kullanıcı adı ve proje adı depoya girmez.
- Geçmeyen testi silme, gevşetme ya da atlanmış işaretleme. Test gerçekten yanlışsa gerekçeyi `ILERLEME.md`ye yaz ve düzelt.
- Test adı davranışı söyler: `it('a rate-limit stop is a failed turn with its error type')`.
