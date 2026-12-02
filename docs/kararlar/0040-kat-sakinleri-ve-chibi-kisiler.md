---
tags: [karar, arayuz]
updated: 2026-11-25
---

# 0040 · Kat sakinleri ve stil karesine uyan kişiler

- **Tarih:** 2026-11-25
- **Aşama ve iş:** A13 sonrası, Atölye ([[0039-cizgi-film-hareketi]])
- **Durum:** kabul edildi
- **Tür:** plandan sapma (docs/17 §7, karar 0039'un çizim adımının düzeltmesi)

## Bağlam

- Enes, ekranın görüntüsünü stil karesi A'nın yanına koyup sordu: "Sence bana gösterdiğinle yaptığın aynı mı?"
- Değildi. Yan yana bakınca dört fark çıktı:
  - **Kişiler A üslubunda değildi.** Kişi sayfası eski küçük figürleri içerik referansı olarak almış, sıradan küçük figürler çıkmıştı. Karedeki iri kafa, iri göz ve kalın kontur yoktu. 0039 raporundaki "iri kafalı" sözü yanlıştı.
  - **Katlar boştu.** Karede her katta iki kişi bir şey yapıyor; bizde yalnız ajan, yardımcıları ve son çalışılan katta bir kişi vardı.
  - **Duvarlar mordu.** Çizimin rengi doğruydu. Son zamanda çalışılmamış her katın üstüne konan %38'lik lacivert örtü şeftali duvarı mora çeviriyordu.
  - **Gökyüzü boştu.** Binanın üstündeki açık şeritte bulut yoktu.

## Seçenekler

- (a) Yalnız kişileri yeniden çizmek. Katlar yine boş ve koyu kalır.
- (b) Kişileri yeniden çizmek, katlara süs olarak rastgele kişiler koymak. Kişiler bir şey söylüyormuş gibi görünür ama söylemez.
- (c) Kişileri yeniden çizmek, her kata sakin koymak ve sakinlerin duruşunu katın durumuna bağlamak; koyu örtüyü kaldırmak.

## Karar

(c).

- **Kişiler:**
  - İki kişi sayfası yeniden üretildi. Referans olarak yalnızca A karesinden kesilip iki kat büyütülmüş kişiler verildi; eski sayfa verilmedi.
  - Her kişiye iki duruş eklendi: elinde kahve kupası ve masasında uyuklarken. Toplam 8 kişi × 7 duruş.
- **Sakinler** (`residents.ts`):
  - Masada oturan kişi: son zamanda çalışılan katta yazar, sessiz katta uyuklar; uyuyanın başından beyaz Z'ler yükselir.
  - Ajanın gittiği ya da bulunduğu kat dışında bir kişi daha, elinde kahveyle durur.
  - Lobide kimse uyumaz, mola da yoktur; oradaki tek kişi kahvesini içer.
  - Kişiler katmanların sırasına göre ikişer ikişer dağıtılır. Böylece komşu katlarda farklı kişiler olur, bir kat hep aynı kişileri gösterir ve aynı kişi bir katta iki kez görünmez.
- **Koyu örtü kalktı.** Katın son zamanlarda çalışılıp çalışılmadığını artık yazan ya da uyuklayan kişi gösterir. Ekran okuyucuya bunu katın bağlantı adı söyler, eskisi gibi.
- **Gökyüzü:** Binanın üstünde yer kaldığında açık şeritte iki bulut daha kayar.
- **Araç düzeltmesi:** `tools/pixel-art.ts sprites`, iki figür arasında kalan birkaç piksellik beneği kişi saymaz (`--speck`, varsayılan 10). Beneği kişi saymak sonraki adları kaydırıyordu.

## Gerekçe

- Enes'in onayladığı kare dolu bir binaydı. Boş katlar ve yanlış üsluptaki kişiler onaylanan şey değildi.
- Sakinler yeni bir bilgi söylemez. Yazan ya da uyuyan kişi katın ısısını gösterir; aynı bilgi katın bağlantı adında da vardır. Çalışan kişi yine yalnız ajan ve yardımcılarıdır: ajan mor kapüşonlu ve kulaklıklıdır, balon yalnız onda çıkar.
- Koyu örtü renkle anlam veriyordu ve stil karesiyle çelişiyordu. Duruş hem sözcüksüz okunur hem resmin rengini bozmaz.

## Etkisi

- `apps/web/src/workshop/residents.ts` ve testi; `building.tsx` (sakinler, bulutlar, örtü kalktı); `pixel.tsx` (`Snore`); `styles.css` (`toon-doze`, `.floor-dim` kalktı); `layout.ts` (`BREAK_AT`).
- `art/people/`: 56 resim; `art-sizes.ts`; `art/SOURCES.md`.
- `apps/web/DESIGN.md`, docs/17 §7.
