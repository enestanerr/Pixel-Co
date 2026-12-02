<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/logo-dark.png">
  <img alt="Pixel-Co" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/logo-light.png" width="440">
</picture>

### Yapay zekâ ajanlarının projeni inşa edişini canlı bir piksel stüdyosunda izle.

Pixel-Co, bir Claude Code, Codex CLI ya da Gemini CLI oturumunu izleyebileceğin bir binaya çevirir.<br>
Kimin çalıştığını, projenin hangi parçasında olduğunu, neyin değiştiğini ve neyin eksik kaldığını<br>
tek satır kod okumadan görürsün. Her şey kendi bilgisayarında çalışır.

[![Önizleme sürümü](https://img.shields.io/github/v/release/enestanerr/Pixel-Co?include_prereleases&label=%C3%B6nizleme&color=f7b71d&style=flat-square)](https://github.com/enestanerr/Pixel-Co/releases/tag/v0.1.0)
[![CI](https://img.shields.io/github/actions/workflow/status/enestanerr/Pixel-Co/ci.yml?branch=main&label=CI&style=flat-square)](https://github.com/enestanerr/Pixel-Co/actions/workflows/ci.yml)
[![Lisans: Apache-2.0](https://img.shields.io/badge/lisans-Apache--2.0-2c8fd6?style=flat-square)](LICENSE)
[![Windows x64](https://img.shields.io/badge/Windows-x64-0b0b0b?style=flat-square)](https://github.com/enestanerr/Pixel-Co/releases/tag/v0.1.0)
[![Node 24+](https://img.shields.io/badge/node-24%2B-3dbe4a?style=flat-square)](#kaynaktan-çalıştırma)
[![Telemetri yok](https://img.shields.io/badge/telemetri-yok-e8382f?style=flat-square)](#gizlilik-baştan-tasarımda)

**[Windows için indir](https://github.com/enestanerr/Pixel-Co/releases/tag/v0.1.0)** ·
[Neler var](#neler-var) ·
[Nasıl çalışır](#nasıl-çalışır) ·
[Gizlilik](#gizlilik-baştan-tasarımda) ·
[Yol haritası](#yol-haritası) ·
[English](README.md)

<br>

<img alt="Pixel-Co atölyesi: proje piksel bir bina, ana ajan ve yardımcıları katlar arasında geziyor, sağda canlı akış" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/workshop.gif" width="100%">

<sub>Gelen <code>next-notes</code> örneğinde uydurma bir oturum. Her kat projenin bir katmanı; ajan çalıştığı yere gider.</sub>

</div>

---

## Neden Pixel-Co?

Kodlama ajanları artık sen terminalin akışını izlerken bütün bir özelliği yazıyor. Bir şey dosya okuyor, düzenliyor, test koşuyor, yardımcı ajanlar açıyor… Ama ne, nerede ve iyi gidiyor mu?

- **Kod okumuyorsan** oturum bir kara kutu. Gerçek ilerlemeyi oyalanmadan ayıramazsın.
- **Okuyorsan bile** beş yardımcı ajana ve birkaç yüz araç çağrısına yetişemezsin.

Pixel-Co bu işe açılan penceredir. Projen **piksel bir binaya** dönüşür: her kat bir katmandır (arayüz, API, veritabanı, testler, güvenlik…). Ana ajan ve yardımcıları çalıştıkları kata yürür, konuşma balonları ne yaptıklarını söyler, canlı akış hikâyeyi sade sözcüklerle anlatır. **Kendi ajan fabrikanı camın arkasından izlemek** gibi düşün.

## Neler var

<table>
<tr>
<td width="50%" valign="top">

### 🏢 Atölye
Proje bir bina, canlı.

- **Katlar projenin katmanları;** kod okunarak bulunur.
- **Ekip:** ana ajan ve her yardımcı ajan, çalıştığı katta ve o an ne yaptığıyla.
- **Canlı akış:** "Kodu okuyor", "Arayüzü değiştiriyor", "48 test geçti"; sade sözcüklerle.
- **Bir kata bas:** orada şu an kim çalışıyor, daha önce ne yapıldı, gör.
- **Dikkat şeridi:** ajan iznini ya da cevabını beklerken seni çağırır.
- **Yakıt:** belirteçler, tahmini maliyet ve kullanım sınırın. Her sayı ölçüm mü tahmin mi, söyler.

</td>
<td width="50%" valign="top">
<img alt="Penceresinde açılmış bir kat: orada kim çalışıyor, ne yapıldı" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/floor.png">
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/map-light.png">
  <img alt="Proje haritası: katmanlar, birbirine nasıl bağlandıkları ve ajanın nerede olduğu" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/map-dark.png">
</picture>
</td>
<td width="50%" valign="top">

### 🗺️ Harita
Tek dosya açmadan bütün proje, bir bakışta.

- Sayfalar, API uçları, veritabanı tabloları, yapay zekâ model çağrıları, ortam değişkenleri ve kitaplıklar **statik çözümlemeyle** bulunur. Projende hiçbir şey çalıştırılmaz.
- Hareketli yollar katmanların birbiriyle nasıl konuştuğunu gösterir.
- **Ajanı izle** ve bu oturumun izini gör.
- API, Veritabanı, Model, Kitaplıklar, Ortam, Arayüz, Testler ve Güvenlik mercekleri.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🗄️ Veritabanı merceği
Projendeki SQLite veritabanlarını bir veritabanı programı gibi incele: tablolar, satır sayıları, türüyle sütunlar, sayfa sayfa satırlar.

- **Her zaman salt okunur.** Dosyalar değişmez kipte açılır, hiç değiştirilmez.
- Sır tutabilecek sütunlar (`password_hash`, `token`…) hiç okunmaz.

</td>
<td width="50%" valign="top">
<img alt="Veritabanı merceği: solda tablolar, sağda satırlar, salt okunur rozeti" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/database.png">
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img alt="Önizleme yolculuğu: uygulama ilk adımdan bugüne, kaydırıcı ve anlar şeridiyle" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/journey.png">
</td>
<td width="50%" valign="top">

### 🎬 Önizleme: yolculuk
*"Aa, buraya kadar gelmişiz."*

- **Web uygulamaları** Pixel-Co'nun içinde, yalıtılmış bir çerçevede çalışır. Ajanın her turunun sonunda (en çok dakikada bir) uygulamanın bir karesi tutulur. Uygulamanın ilk ekranından bugüne büyüyüşünü kaydırarak gezer ya da oynatırsın.
- **Masaüstü ve mobil uygulamalar:** testlerinin bıraktığı ekran görüntüleri aynı zaman çizelgesine dönüşür.
- API deneme alanı ve karşılaştırılabilen kontrol noktaları.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### ❤️ Sağlık
Alan alan bir karne: sürüm denetimi, çalıştırma, güvenlik, yapı, testler, belgeler, yayın. Tek bir genel puan yok, çünkü tek sayı yanıltır.

- Eksikler sade bir açıklamayla ve bulundukları dosya ve satırla gelir.
- **Her eksiği ajana görev olarak ver:** görev, ajanın MCP ile aldığı kuyrukta bekler.

</td>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/health-light.png">
  <img alt="Her alan için bir çubuklu sağlık karnesi ve görev kuyruğu" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/health-dark.png">
</picture>
</td>
</tr>
</table>

### Dahası

- 🛡️ **Emniyet kemeri.** Riskli bir komuttan önce sorar, koyduğun bütçede durdurur, karşılaştırılabilen kontrol noktaları tutar; oturum, gün ve proje raporu yazar.
- 🗣️ **İki ses.** Kod okumayanlar için *Sade*; yollar, komutlar ve kimliklerle *Uzman*.
- 🌍 **Türkçe ve İngilizce**, 🌗 **açık ve koyu tema**, ⌨️ klavye ve ekran okuyucu dostu.
- 🤝 **Ajanla MCP üzerinden konuşur.** Ajan haritayı sorabilir, planını bildirebilir, kuyruğundan görev alabilir ve sana soru sorabilir.
- 🧩 **Claude Code'un içinde de.** Bir eklenti Claude Code'a, terminalde ve VS Code'da, bir bant ve bir pano ekler.

<div align="center">
<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/workshop-light.png">
  <img alt="Atölyeden durağan bir kare" src="https://raw.githubusercontent.com/enestanerr/Pixel-Co/main/docs/media/workshop-dark.png" width="100%">
</picture>
</div>

## Başlarken

> [!NOTE]
> **Erken önizleme (v0.1.0).** Pixel-Co Windows 11'de geliştirildi ve sınandı. Ajan bağlantıları kaydedilmiş örneklerle sınanıyor; canlı ajanla yapılan testler yazıldı ama bu sürüm için koşulmadı. Görüşlerin ve hata bildirimlerin çok değerli.

### Windows uygulaması

1. [Sürüm sayfasından](https://github.com/enestanerr/Pixel-Co/releases/tag/v0.1.0) **`Pixel-Co-0.1.0-setup.exe`** dosyasını indir.
2. Çalıştır ve yalnız kendin için kurmayı seç (yönetici izni gerekmez). Kurulum dosyası henüz imzalı değil, bu yüzden SmartScreen uyarır: **Ek bilgi → Yine de çalıştır** de.
3. Pixel-Co projelerinle açılır. Kısa bir rehber ajanlarının bu bilgisayardaki oturum geçmişini okur ve oturumları canlı izlemeyi önerir.

Uygulama Claude Code için Node.js istemez. Codex CLI ya da Gemini CLI'ı bağlamak ve Claude Code durum satırı için Node.js 24 gerekir.

### Kaynaktan çalıştırma

Node.js 24 ya da üstü ve pnpm 10.5 gerekir (`corepack enable` kurar).

```bash
git clone https://github.com/enestanerr/Pixel-Co.git
cd Pixel-Co
pnpm install
pnpm --dir apps/web exec vite build
pnpm seyir start
```

Komut satırının adı `seyir`, projenin çalışma adı. `pnpm seyir help` bütün komutları listeler. Ayrıntı [CONTRIBUTING.md](CONTRIBUTING.md) içinde.

### Ne kadar göreceğini sen seç

Ne kadar izin verirsen Pixel-Co o kadar görür. Bir seviye çıkmadan önce ajanın ayarlarına yazacağı değişikliği tam olarak gösterir ve sorar. Seviye inince değişiklik geri alınır.

| Seviye | Ad | Bilgisayarında ne değişir | Ne kazanırsın |
| :---: | --- | --- | --- |
| 0 | Salt okuma | Hiçbir şey | Geçmiş, toplam kullanım, harita, karne |
| 1 | Canlı izle | Ajanın ayarlarına kanca ve kullanım bildirimi girdileri; yalnız bu bilgisayardaki Pixel-Co'ya bildirir | Canlı bina ve akış, anlatım, ölçülen belirteçler, bildirimler, tahminler |
| 2 | Ajanla konuş | Ajan Pixel-Co'nun MCP sunucusunu tanır | Ajan için harita sorguları, planı, görev kuyruğu, sana soruları |
| 3 | Oturumun içinde | Pixel-Co'nun Claude Code eklentisi | Claude Code'un içinde bir bant ve bir pano |

| Ajan | Seviyeler | Sınandığı sürüm |
| --- | :---: | --- |
| Claude Code | 0–3 | 2.1.329 |
| Codex CLI | 0–2 | 0.171.0 |
| Gemini CLI | 0–2 | 0.70.0 |

## Nasıl çalışır

```mermaid
flowchart LR
    A["Claude Code · Codex CLI · Gemini CLI"] -- "kancalar, telemetri, durum satırı" --> E(("Pixel-Co motoru<br/>yalnız 127.0.0.1"))
    P[("Projen")] -- "statik çözümleme, salt okuma" --> E
    E -- "canlı güncelleme" --> W["Atölye<br/>tarayıcı ya da Windows uygulaması"]
    A <-->|"MCP: harita, plan, görev, soru"| E
```

- **Ajan bildirir, Pixel-Co dinler.** Belgelenmiş kancalar, OpenTelemetry ve durum satırı yerel bir olay deposunu besler. Kancalar Pixel-Co'yu hiç beklemez, ajanı hiç durdurmaz. Pixel-Co kapalıysa ajan bir şey fark etmez.
- **Harita kodu okumaktan gelir** (tree-sitter). Projende hiçbir şey çalıştırılmaz; Pixel-Co commit atmaz, dal değiştirmez, dosyalarını düzeltmez.
- **Çekirdek özellikler hiçbir yapay zekâ modelini çağırmaz.** Anlatım, tahminler, harita ve karne kural ve ölçümdür; senin belirteçlerini harcamaz.

## Gizlilik, baştan tasarımda

> **Projen bilgisayarından hiç çıkmaz.**

- Motor yalnız `127.0.0.1` dinler. Her istek bir anahtar ister, `Host` ve `Origin` denetlenir, başka hiçbir web sayfası cevapları okuyamaz.
- Saklananlar: ajanın yaptıklarının özetleri, kullanım sayıları, harita ve ekran görüntüleri. Dosya içerikleri, düzenlemeler, komut çıktıları, tam istemler ve `.env` değerleri saklanmaz. Her metin önce sır süzgecinden geçer.
- **Telemetri yok, çökme raporu yok, kullanım istatistiği yok.** Dış istekler kapalı. Tek dış istek, isteğe bağlı güvenlik açığı sorgusu; OSV'ye yalnız paket adlarını ve sürümlerini gönderir.
- Her sayı **ölçüm**, **tahmin** ya da **bilinmiyor** diye etiketlidir. Veri yetmiyorsa sayı uydurulmaz.

Bunların hepsini kendin denetleyebilirsin; adımlar ve tam tehdit listesi [SECURITY.md](SECURITY.md) içinde.

## Yol haritası

- [x] Canlı atölye, harita, sağlık, önizleme yolculuğu, emniyet kemeri (v0.1.0)
- [x] Salt okunur SQLite veritabanı merceği
- [ ] npm paketi (`npx`), imzalı kurulum dosyası ve kendiliğinden güncelleme
- [ ] macOS ve Linux, sınanmış olarak
- [ ] Salt okunur Postgres merceği
- [ ] Ajanın izin isteklerini atölyeden onaylamak
- [ ] Harita için daha çok dil: Go, Java, C#, PHP, Ruby
- [ ] Kendi karne kuralların
- [ ] Uzak makinedeki ajanları izlemek (SSH, konteyner)

Bir fikrin mi var? [Özellik isteği aç](https://github.com/enestanerr/Pixel-Co/issues/new/choose).

## Bir ajan fabrikasında, açıkta yapıldı

Pixel-Co'nun kendisi de yapay zekâ kodlama ajanlarıyla yapıldı: tek bir geliştiricinin yönetiminde, her aşamanın sonunda bir kalite kapısı olan aşamalı bir planla. Her karar kayıtlı: plan ([PLAN.md](PLAN.md)), projenin nerede olduğu ([ILERLEME.md](ILERLEME.md)), tasarım belgeleri ([docs/](docs/)), karar kayıtları ([docs/kararlar/](docs/kararlar/)) ve günlükler ([docs/Gunluk/](docs/Gunluk/)).

## Sık sorulanlar

<details>
<summary><b>Kodum ya da verim bir yere gidiyor mu?</b></summary>

Hayır. Her şey bilgisayarında kalır; senin ya da kullanımın hakkında hiçbir şey gönderilmez. Tek isteğe bağlı dış istek olan güvenlik açığı sorgusu sen açana dek kapalıdır ve yalnız paket adlarını ve sürümlerini gönderir.
</details>

<details>
<summary><b>Ajanımı yavaşlatır mı, belirteçlerimi harcar mı?</b></summary>

Hayır. Kancalar bildirip geçer; cevap beklemez, 2 saniyede zaman aşımına uğrar. Çekirdek özellikler hiç model çağırmaz; Pixel-Co senin belirteçlerinden hiçbirini kullanmaz.
</details>

<details>
<summary><b>Kod bilmem gerekiyor mu?</b></summary>

Hayır, asıl amaç bu. *Sade* ses yol, komut ya da kimlik kullanmaz; her kart tek bir şey söyler. Ayrıntı istediğinde *Uzman*'a geç.
</details>

<details>
<summary><b>Projemi değiştirir mi?</b></summary>

Pixel-Co dosyalarına commit atmaz, dal değiştirmez, düzeltme yapmaz, geri almaz. Ajanın ayarlarına yalnız Bağlantı sayfasında, değişikliği sana tam olarak gösterdikten sonra, yedek alarak ve geri alınabilir biçimde yazar.
</details>

<details>
<summary><b>Adı neden Pixel-Co da komutu <code>seyir</code>?</b></summary>

*Seyir* projenin çalışma adı. Var olan kurulumlar bozulmasın diye komut, klasör ve kanca adları bu adı korur. Gördüğün ad Pixel-Co.
</details>

## Katkı

Hata bildirimleri, fikirler ve çekme istekleri hoş karşılanır. [CONTRIBUTING.md](CONTRIBUTING.md) ile başla. Güvenlik sorunlarını herkese açık bir konu yerine [SECURITY.md](SECURITY.md) üzerinden, gizlice bildir.

Pixel-Co işine yararsa **depoya bir ⭐ vermen başkalarının da onu bulmasını sağlar.**

## Lisans

[Apache-2.0](LICENSE). Üçüncü taraf lisansları uygulamayla birlikte gelir.

<sub>Pixel-Co bağımsız bir projedir. Anthropic, OpenAI ya da Google tarafından yapılmadı, onaylanmadı, desteklenmiyor. Claude Code, Codex ve Gemini sahiplerinin ticari markalarıdır.</sub>
