# 0012 · Alım performansı ölçümü (PRF-ALIM)

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A2.11
- **Durum:** kabul edildi
- **Tür:** plandan sapma (ölçüm noktası) ve doküman boşluğunu doldurma

## Bağlam

docs/05 §7 PRF-ALIM'i şöyle tanımlar: saniyede 200 olay, 60 saniye boyunca, kayıp yok, p95 işleme 50 ms altı. docs/04 §6.1'deki hedef ise "kancanın gelişinden ekrandaki cümleye 200 ms altı". Ölçümü yazarken üç soru çıktı:

1. Ekrandaki cümle anlatıcı ve Atölye ile A3'te gelir. A2'de ölçülebilecek en yakın nokta neresi?
2. "İşleme" hangi aralığı kapsar?
3. 60 saniyelik bir test, her yerel `vitest run` koşusunu bir dakika uzatır.

## Karar

1. **A2'de son nokta canlı akış iletisidir.** Ölçüm, kancanın gönderilişinden o oturumun kancayı içeren ilk `session.updated` WebSocket iletisinin istemciye varışına kadar sürer. Kanca oturumu ancak `lastEventAt` değeri gönderim anına ulaşınca içermiş sayılır. Eşik aynıdır: p95 200 ms altı. Cümle ve ekran A3'te bu ölçüme eklenir (PRF-ARAYUZ ile birlikte).
2. **İşleme, isteğin başlangıcından olayın depoya yazılıp abonelere yayılmasına kadardır.** HTTP, bağdaştırıcı, sır süzgeci, şema, tekilleştirme ve SQLite yazması bu aralıktadır. Gerçek alıcı, hat, SQLite deposu, oturum izleyicisi ve akış dağıtıcısı kullanılır. Saat sistem saatidir. Yük dört oturumda Read çağrısı çiftlerinden (PreToolUse ve PostToolUse) oluşur. Her kanca tek olay üretir, böylece "kayıp yok" birebir sayılır: gönderilen = depolanan, `dropped = compacted = 0`.
3. **Süre `PRF_ALIM_SECONDS` ile kısaltılabilir, varsayılan 60'tır.** Kapı tam dakikayı koşar. Ara iş adımlarındaki tam test koşularında 10 saniye kullanılır ve bu, günlükte belirtilir. Ölçülen değerler test çıktısında tek JSON satırıdır (`--silent=false`).
4. **Ölçüm testleri ayrı bir vitest projesinde, öteki testler bittikten sonra tek başına koşar.** `vitest.config.ts` iki proje tanımlar: `unit` (`perf-*.test.ts` dışındaki her şey) ve `perf` (`packages/*/test/**/perf-*.test.ts`). `sequence.groupOrder` değeri `perf` projesini sona koyar. Gerekçe: tam takım paralel koşarken öteki test dosyaları işlemciyi paylaştı ve işleme p95 değeri iki Node sürümünde de 57,3 ms çıktı (tek başına 3,1 ms). Bu gecikme ürünün değil, aynı anda koşan testlerindir. Eşik gevşetilmedi.

## İlk ölçüm (2026-11-20, Windows 11, tam 60 sn)

| Node | Gönderilen | Depolanan | Atılan | İşleme p95 / en çok | Akış p95 / en çok | Gerçekleşen hız |
| --- | --- | --- | --- | --- | --- | --- |
| 26.13.0 | 12 000 | 12 000 | 0 | 3,1 / 17,9 ms | 155 / 173 ms | 200/sn |
| 24.22.3 | 12 000 | 12 000 | 0 | 3,1 / 20,9 ms | 155 / 172 ms | 200/sn |

Tam takımın sonunda, ayrı projede 10 saniyelik koşu: Node 26'da işleme p95 2,2 ms ve akış p95 141 ms, Node 24'te 8,7 ms ve 158 ms. İkisinde de 2000 kanca gönderildi, 2000 olay depolandı, hiç olay atılmadı.

Akış gecikmesinin büyük kısmı tasarımdan gelir: oturum izleyicisinin 50 ms bekleme süresi ve akışın oturum başına saniyede on ileti sınırı (100 ms). Bu iki değer düşürülürse gecikme kısalır, karşılığında iş yükü artar.

## Seçilmeyen seçenekler

- **Ölçümü A3'e bırakmak:** A2 kapısı PRF-ALIM ister, alım hattı A2'de biter.
- **Testi `pnpm test` dışında tutmak:** kapı yalnız `vitest` içerme kalıplarındaki dosyaları koşar. Koşulmayan test sessizce geçmiş sayılmamalıdır.
- **Eşiği paralel koşuya göre yükseltmek:** ölçülen değer ürünün değil, yanında koşan testlerin gecikmesi olur. Eşik docs/05 §7'dedir ve değişmez.
