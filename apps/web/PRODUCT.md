# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- İki birinci kullanıcı, eşit ağırlıkta (Enes, 2026-11-24):
  - yapay zekâya proje yazdıran ama kodu okumayan kişi (Sade kip);
  - kodu bilen ve ajanı yöneten geliştirici (Uzman kip).
- Her ekran iki kitleye ayrı ayrı tasarlanır; biri öbürünün kısaltılmışı değildir.
- İşleri, ajan çalışırken beş soruya cevap bulmak (docs/00, docs/23 §3):

  | Soru | Ne sorar |
  | --- | --- |
  | S1 | Şu an ne yapıyor? |
  | S2 | Ne kadar kaldı? |
  | S3 | Sınır ne zaman dolar? |
  | S4 | Projemde ne var? |
  | S5 | Ne eksik? |

## Product Purpose

- **Ne yapar:** bir yapay zekâ kodlama ajanı bir proje yazarken ne olup bittiğini, kod bilmeyenin de anlayacağı biçimde gösterir ve ajanı eksikleri kapatmaya yönlendirir. Ajan Claude Code'dur; Codex CLI ve Gemini CLI de bağlanır.
- **Başarı iki şeydir:**
  - Kullanıcı ekrana göz atınca, okumadan şunları anlar: ajan ne yapıyor, kendisini bekliyor mu, iş ne kadar kaldı.
  - İstediğinde projenin her katmanına (arayüz, API, veritabanı, testler, güvenlik) inip kanıtıyla inceler.

## Positioning

- **Yerel çalışır.** Proje verisi makineden çıkmaz, telemetri yok, çekirdek özellikler model çağırmaz.
- **Dürüsttür.** Canlı veri belgelenmiş arayüzlerden gelir: kancalar, telemetri, durum satırı, MCP. Her sayı ölçüm, tahmin ya da bilinmiyor diye etiketlidir. Kanıtı (dosya, satır) olmayan bulgu üretilmez.
- **Belirli bir alana odaklanmaz.** Kullanıcının oyun üretimine özel kendi izleme aracının genel amaçlı karşılığıdır. Her projede çalışır, projeyi anlaşılır kılar, her katmanı istenince incelenebilir yapar.
- **Yalnız izlemez.** Eksikleri göreve çevirir ve MCP ile ajana gönderir.

## Operating Context

- **Nasıl kullanılır:** Atölye, ajan çalışırken çoğunlukla ikinci ekranda hep açık durur (Enes, 2026-11-24).
  - Kullanıcı birinci ekranda başka işle uğraşır; çoğu zaman ajanın terminali ya da VS Code açıktır.
  - Göz ucuyla bakınca birkaç saniyede "ne yapıyor, beni bekliyor mu" anlaşılmalı.
- **Nerede açılır:** tarayıcıda (`127.0.0.1`, belirteçle) ya da Windows masaüstü uygulamasında (Electron). İkisi de aynı web paketidir.
- **Dikkat nasıl çekilir:** izin beklenirken ve uyarılarda bildirim gönderilir; Claude Code içinde eklentinin bandı ve panosu vardır.
- **Ekranlar:** Projeler, Atölye (canlı), Harita (mercekler), Sağlık (karne), Önizleme, Geçmiş, Bağlantı, ilk açılış (docs/17).

## Capabilities and Constraints

- **Yığın:** React 19, Vite 8, Tailwind 4, TanStack Query, Zustand.
  - Arayüz kitaplığı ve grafik kitaplığı eklenmez; grafikler elde SVG (docs/17 §7, `.claude/rules/arayuz.md`).
  - Yeni bağımlılık bir karar kaydı ister.
- **Arayüz iş kuralı içermez.** Cümle, tahmin, puan ve durum motordan gelir.
- **Metin kuralları:**
  - Her metin ileti kataloglarından, Türkçe ve İngilizce gelir.
  - Ajandan ve projeden gelen metin düz metin olarak basılır.
- **Kipler:** her ekran Sade ve Uzman kipte çalışır.
  - Sade kipte kart başına en çok bir cümle ve iki sayı olur.
  - Yol, komut ve kimlik yalnız Uzman kipte görünür.
- **Renk anlamı:** kırmızı yalnız gerçek hata ve geri alınamayan iş içindir. Anlam hiçbir zaman yalnız renkle verilmez.
- **Güvenlik ve teknik:**
  - Belirteç yalnız `sessionStorage`'da durur.
  - Her etkileşimli öğe klavyeyle kullanılır ve `data-testid` taşır.
  - Uzun listeler sanallaştırılır; WebSocket koparsa veri yaşıyla birlikte gösterilir.
- **Dağıtım:** dış istek yoktur, bütün görseller pakete girer. Bugünkü boylar: npm paketi yaklaşık 5 MB, Windows kurulumu 120 MB.
- **Terimler:** Atölye, Harita, mercek, karne, yakıt, dikkat, kanal, bağlantı seviyesi (docs/01).

## Brand Commitments

- **Bağımsız ürün** (Enes, 2026-11-24): Kullanıcının öbür araçlarının adı, logosu ve maskotu görünmez; karakterler Seyir'e özgüdür.
- **Ad:** Seyir. Adın kalıp kalmayacağı açık soru 1'dir. Ürün adı kodda yalnız `brand.ts` içinde geçer.
- **Anthropic:** adları ve logoları ürün adında ya da ortaklık izlenimi verecek biçimde kullanılmaz.
- **Görseller:**
  - GPT image modeliyle üretilir, istemleri Claude yazar.
  - Başka ürünlerin karakteri ve sanatı kopyalanmaz; kullanıcının gösterdiği piksel ofis örneklerinden yalnız hava alınır.
- **Lisans:** Apache-2.0 (açık soru 2). Üretilen görseller paketle birlikte dağıtılır.

## Evidence on Hand

- **Elde olanlar:**
  - kayıtlı gösteri oturumu (ilk açılışta, oturum bulunmazsa oynar);
  - örnek projeler (`fixtures/`);
  - kapı ve kabul raporları (`raporlar/`).
- **Elde olmayanlar (uydurulmaz):** kullanıcı alıntısı, müşteri, kullanım ölçümü. DK1–DK3 kullanıcı denemeleri henüz yapılmadı.

## Product Principles

1. **Bakınca anlaşılır.** Canlı durum okumadan, sahneyle ve tek cümleyle verilir. Metin isteyen ayrıntı bir tık ötededir.
2. **Dürüst sayı.** Ölçüm, tahmin ve bilinmiyor ayrımı her görünümde korunur. Hiçbir süs bir sayıyı olduğundan kesin göstermez.
3. **Kanıta inilir.** Her öğe dosya ve satıra kadar incelenebilir.
4. **İki kitle, iki tam ekran.** Sade ve Uzman ayrı ayrı tasarlanır.
5. **Dikkat isteyen öne çıkar.** İzin bekleyen, takılan ya da hata veren ajan ötekilerden ayrılır. İkinci ekranda saatlerce açık duran ekran gerisinde göz yormaz.

## Accessibility & Inclusion

- Karşıtlık WCAG AA; açık ve koyu temada sınanır.
- Her iş klavyeyle yapılır; odak halkası görünür.
- Canlı bölgeler:
  - "şu an" bölgesi `polite`;
  - acil uyarılar `assertive`;
  - akış canlı bölge değildir.
- `prefers-reduced-motion` açıkken hareket durur.
- Harita çiziminin liste karşılığı vardır.
- Bütün metin iki dillidir (TR, EN).
