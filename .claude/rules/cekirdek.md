---
paths:
  - "packages/core/**"
---

# Çekirdek kuralları

Bu paket her yerde koşar: motorda, modun içinde, testte. Saf kalması ürünün belirlenimci olmasının ve hızlı sınanmasının koşuludur.

- `node:fs`, `node:net`, `node:http`, `node:child_process`, `node:worker_threads` alma. Başka çalışma alanı paketini alma.
- `Date.now()`, `new Date()` (argümansız), `Math.random()`, `crypto.randomUUID()` çağırma. Zaman ve kimlik parametre olarak gelir.
- İşlevler fırlatmaz. Bilinmeyen girdi boş sonuç, hesaplanamayan değer `{ ok: false, reason }` döner.
- Ajan adı (`claude`, `codex`, `gemini`) geçen dizgi yazma; `AgentKind` kümesi dışında ajan bilgisi yok.
- Kullanıcıya görünen her metin ileti kataloğundadır ve iki dilde vardır. Cümle 60 karakteri geçmez, yargı içermez, yol ve komut taşımaz (docs/08 §8).
- Tahmin işlevleri ortalama değil ortanca ve çeyrek kullanır; her tahmin aralık ve dayanak taşır; veri yetmiyorsa ret nedeni döner (docs/09 §1).
- Yeni olay türü eklemek şema sürümünü artırır; eski olayların okunması bozulmaz (docs/05 §2).
- Sır süzgecine kural eklerken hem gizlemesi hem dokunmaması gereken örnek yaz.
- Her dışa aktarılan işlevin beklenen değeri elle hesaplanmış bir testi olur.
