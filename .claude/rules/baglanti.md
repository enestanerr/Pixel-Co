---
paths:
  - "packages/adapters/**"
  - "plugin/**"
  - "packages/engine/src/setup/**"
---

# Bağlantı kuralları

Bu dosyalar başkasının arayüzüne dayanır: Claude Code kancaları, telemetri, mod arayüzü, başka ajanların dosyaları. Arayüz bizim değil ve değişir.

- Alan adını, olay adını ya da yöntem imzasını ezberden yazma. Önce güncel belgeyi ya da tip bildirimini oku; okuduğun sayfayı ve tarihi kodun başındaki yoruma yaz (`packages/adapters/src/claude-code/hook-map.ts` örneği).
- Eşleyiciler hoşgörülüdür: bilinmeyen olayı atlar, eksik alanda daha yoksul bir olay üretir, hiçbir girdide fırlatmaz.
- Her eşleyicinin örnek verisi vardır (`fixtures/<ajan>/<sürüm>/`). Örnek veri belgeden ya da temizlenmiş gerçek kayıttan gelir; elle kurulduysa dosyada öyle yazar.
- Dosya içeriği, düzenleme metni ve araç çıktısı olaya girmez. Olaya giren her dizgi sır süzgecinden geçer.
- İzleme uçları karar döndürmez. Kanca yapılandırmasına `onFailure: "block"` yazma; zaman aşımını 2 saniye tut.
- Kullanıcının ayar dosyasına yazan kod: ayrıştır, değiştir, atomik yaz; yedek al; başka anahtara dokunma; kendi girdini tanı ve iki kez ekleme; geri almayı adla yap (docs/06 §7).
- Kurulum kodu yalnız geçici klasörde sınanır: `CLAUDE_CONFIG_DIR` ve `SEYIR_HOME` geçici yola ayarlanır. Gerçek `~/.claude` klasörüne test ya da geliştirme sırasında yazılmaz.
- Mod: Node arayüzü yok, her şey `$` üzerinden; `$` çağrılarını dolaylı yazma; derleme küçültülmez; motor yokken mod sessizce yedek satıra düşer (docs/13 §2).
- Mod `$.prompt.submit` çağrısında `asUser: true` kullanmaz.
- Ajan sürümü değişip yük değiştiğinde düzeltme yalnız bu klasörlerde yapılır; `core` değişmez.
