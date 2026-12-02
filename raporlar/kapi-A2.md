# Kapı raporu · A2

## 1. Özet

**Koşullu geçti.** Kapı komutu yeşil: 19 grup, 36 test dosyası, kalan ve atlanan test yok. PRF-ALIM kapıda tam 60 saniye koştu: 12 000 olayın 12 000'i saklandı, işleme p95 3 ms (eşik 50 ms), akış p95 154 ms (eşik 200 ms). Node 24'te de eşiklerin altında kaldı (§7). Canlı test CNL-CC yazıldı. Geçici bir motora kayıtlı akışla sürülerek denendi: 10 adım geçti, 3 adım "henüz yok" (A3, A4). Gerçek Claude Code oturumuyla çalıştırılmadı; bu adım Enes'te. Üç denetçi çalıştı (güvenlik, plan uyumu, test). Doğruluğa ve güvenliğe dokunan bulgular iki commit'te düzeltildi: `3b086bb` ve `04254e4`. Kalanlar hedef aşamalarıyla ILERLEME §7'de.

<!-- gate:auto:start -->
Komutun hükmü: **koşullu (canlı testler çalıştırılmadı)** · aşama A2 · Node v26.13.0 · win32

## 2. Komutlar

| Adım | Sonuç | Süre |
| --- | --- | --- |
| biome | geçti | 147 ms |
| tsc tsconfig.json | geçti | 274 ms |
| tsc packages/adapters/tsconfig.json | geçti | 229 ms |
| tsc packages/core/tsconfig.json | geçti | 229 ms |
| tsc packages/engine/tsconfig.json | geçti | 304 ms |
| tsc packages/mapper/tsconfig.json | geçti | 94 ms |
| tsc apps/cli/tsconfig.json | geçti | 262 ms |
| tsc apps/web/tsconfig.json | geçti | 94 ms |
| dependency-cruiser | geçti | 506 ms |
| unit tests (core, adapters, architecture) | geçti | 721 ms |
| vitest (36 files) | geçti | 63918 ms |

## 3. Test grupları

| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |
| --- | --- | --- | --- | --- | --- | --- |
| BRM-MIMARI | 3 | 18 | 18 | 0 | 0 |  |
| BRM-DIL | 2 | 18 | 18 | 0 | 0 |  |
| BRM-OLAY | 3 | 53 | 53 | 0 | 0 |  |
| BRM-SIR | 3 | 113 | 113 | 0 | 0 |  |
| BRM-KANCA | 4 | 46 | 46 | 0 | 0 |  |
| BRM-OTEL | 2 | 13 | 13 | 0 | 0 |  |
| BRM-KAYIT | 4 | 27 | 27 | 0 | 0 |  |
| ENT-DEPO | 2 | 51 | 51 | 0 | 0 |  |
| ENT-ALICI | 2 | 37 | 37 | 0 | 0 |  |
| **BRM-OTURUM** | 2 | 27 | 27 | 0 | 0 |  |
| **BRM-KULLANIM** | 2 | 15 | 15 | 0 | 0 |  |
| **ENT-API** | 3 | 20 | 20 | 0 | 0 |  |
| **ENT-AKIS** | 1 | 16 | 16 | 0 | 0 |  |
| **ENT-KURULUM** | 4 | 47 | 47 | 0 | 0 |  |
| **GUV-YEREL** | 8 | 66 | 66 | 0 | 0 |  |
| **GUV-SIR** | 2 | 13 | 13 | 0 | 0 |  |
| **TKR-OYNAT** | 3 | 13 | 13 | 0 | 0 |  |
| **PRF-ALIM** | 1 | 1 | 1 | 0 | 0 |  |
| **CNL-CC** | 1 | 0 | 0 | 0 | 0 | canlı: çalıştırılmadı |

Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.

## 4. Canlı testler

- CNL-CC: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)

## 5. Eşikler

- PRF-ALIM: rate 200, seconds 60, sent 12000, achievedRate 200, stored 12000, dropped 0, compacted 0, processingP95Ms 3, processingMaxMs 24.6, streamSamples 572, streamP95Ms 154, streamMaxMs 174
<!-- gate:auto:end -->

## 6. Denetçi bulguları

Denetçiler: `guvenlik-denetcisi` (G), `plan-uyum-denetcisi` (P), `test-denetcisi` (T). Ayrıntılar karar 0015'te.

| Bulgu | Konu | Durum |
| --- | --- | --- |
| G1 | Programlar PATH'ten ve çalışma klasöründen bulunuyordu | Düzeltildi `3b086bb`: mutlak yol, `NoDefaultCurrentDirectoryInExePath`, çocuk süreç ev klasöründe |
| G2 | Ağ yolu (`\\sunucu\...`) yoklanınca kimlik bilgisi sızar | Düzeltildi `3b086bb`: yoklanmaz; içe aktarma reddeder |
| G3, T12 | Başka bir OTLP hedefi varken belirteçli başlık oraya gidebilir | Düzeltildi `3b086bb`: çakışma; geri alma başlığı siler |
| G4, T1 | Kurulum farkı kullanıcının değişken değerlerini gösteriyordu | Düzeltildi `3b086bb`: değerler gizli |
| G5 | Eski kilit dosyası ve kilit sahibinin doğrulanması | Ertelendi (A13): aynı kullanıcı adına çalışan yazılım kapsam dışı |
| G6, G8 | Bağlı ayar dosyası; sınırsız yedek | Düzeltildi `3b086bb`: bağda durur; son 20 yedek |
| G7 | Başka servislerin OTLP kayıtları; oynatmada eski sürüm | Düzeltildi `3b086bb` |
| G9 | Yeni karşılıkların tehdit tablosunda olmaması | Düzeltildi `04254e4`: docs/20 TH-17…TH-21 |
| G10 | Canlı test ekranında kullanıcı adı geçen yollar | Düzeltildi `04254e4`: `~` ile |
| P1 | Durum satırındaki `seyir` komutu paketlemeden önce bulunmaz | Düzeltildi `3b086bb`: A13'e dek mutlak yol |
| P2 | Ad düzeyindeki bekçi alan kaybını görmez | Düzeltildi `3b086bb`: zorunlu alanlar genişledi |
| P3 | Kurulum yazmaları günlükte yok | Düzeltildi `3b086bb`: özetli günlük satırı |
| P4 | `parent_agent_id` | Ertelendi (A3.5) |
| P5 | Maliyetin ölçülen mi tahmin mi olduğu kayboluyordu | Düzeltildi `3b086bb`: `costProvenance`, depo v3 |
| P6 | Fiyat tablosu tarihi; fiyat geçersiz kılma | Ertelendi (A3.5, A4) |
| P7 | Kurulumun "Sına" adımı | Ertelendi (A3.6) |
| P8 | Proje ayrıntısında bağlantı seviyesi | Karar 0007'ye ek yazıldı `04254e4`; alan A3.6'da |
| P9 | Seviye mesajı ne yapılacağını söylemiyordu | Düzeltildi `04254e4`; `doctor --rebuild` A3.6'ya |
| P10 | Dolu port mesajı kancaların eski portta kalacağını söylemiyordu | Düzeltildi `04254e4`; portu tutan süreç A13'e |
| P11 | Dış istek olmadığını sınayan test | Ertelendi (A4, ilk dış istekle) |
| P12 | GUV-SIR kapsamı dar | Kısmen `3b086bb`: kurulum farkı ve günlük; arayüz A3 kapısında |
| P13 | docs/06, 07, 18, 24 ile kod arasındaki küçük farklar | Düzeltildi `04254e4` |
| P14 | Fiyat sayfasının adresi ve okunma tarihi | Ertelendi (A3.5) |
| T3 | POSIX izin denetimleri hiç koşmadı | Ertelendi (ilk CI koşusu) |
| T4, T7 | Kapı kısaltılmış ölçümü kabul edebilir; değerler rapora girmiyordu | Düzeltildi `04254e4`: kapı `PRF_`/`ALT_` ayarlarını siler, değerleri §5'e yazar; ölçüm biçim bekçisiyle |
| T5 | Durum makinesi tablo testi | Ertelendi (A3.7) |
| T6 | Canlı testte oturum seçimi ve fark okuma | Düzeltildi `04254e4`: Enter'dan sonra seçim, farkla okuma; sürücü depoda |
| T8 | Yavaş istemci eşiği | Ertelendi (A3.9) |
| T9 | Sınır örneklerinin her durum satırında saklandığı belgelenmemişti | Düzeltildi `04254e4`: test belgeliyor |
| T10 | 409 ve sınır ucu testleri | Ertelendi (A3.4) |
| T11 | `Host` ve `Origin` kenar durumları | Düzeltildi `04254e4`: `localhost`, başka port, `[::1]`, `null` |
| T13 | 1 saatlik önbellek yazma fiyatı | Ertelendi (A4) |
| T14 | Kapsama | Ertelendi (A4 kapısında ara ölçüm) |
| T15 | Elle kurulmuş akışlardaki maliyet ve sürüm tutarsızlığı | Ertelendi (A3.9, gerçek kayıtla) |

## 7. Doğrulananlar

- **PRF-ALIM, iki Node sürümünde** (Windows, saniyede 200 kanca, 60 sn, 6 oturum, her 21. kanca akıştan izlendi):

  | Node | Saklanan | İşleme p95 / en çok | Akış p95 / en çok |
  | --- | --- | --- | --- |
  | 26.13.0 (kapı) | 12 000 / 12 000 | 3 / 24,6 ms | 154 / 174 ms |
  | 24.22.3 | 12 000 / 12 000 | 3,4 / 750,5 ms | 155 / 849 ms |
  | 24.22.3 (ikinci koşu) | 12 000 / 12 000 | 3 / 21,6 ms | 153 / 173 ms |

  Node 24'ün ilk koşusundaki en çok değerler tek bir duraklamadır; ikinci koşuda tekrar etmedi. p95 değerleri her koşuda eşiklerin çok altında.
- **CNL-CC sürücüsü** (`node tools/live/drive.ts`): geçici motor, geçici ev klasörü ve geçici ajan klasörüyle. 13 adımın 10'u geçti, 3'ü "henüz yok", çıkış kodu 0. Gerçek ayar dosyasına dokunulmadı.
- **ILERLEME §5 satır 8** (fiyat tablosu): A2.2'de resmî sayfayla aynı bulundu.
- **Bekleyenler:** §5 satır 9 (masaüstü uygulamasında kancalar ve `env`) ve satır 17 (mutlak yollu durum satırı komutu Claude Code'da çalışıyor). İkisi de gerçek oturum ister.

## 8. Sapmalar ve açık sorular

- Karar 0007: okuma uçları verisini üreten işle gelir; akış ve özet uçları A3.4'e kaydı (ek).
- Karar 0008: kurulum ayrıntıları (belirteç yenilenir, POSIX tırnak, yönetimli ayar yalnız dosyadan).
- Karar 0009: CLI ve motor süreci (`engine/stop` ve `import` uçları, `SEYIR_PORT=0`).
- Karar 0010: tekrar oynatma (yalnız alım yolları, zaman ölçekleme).
- Karar 0011: biçim bekçisi ve sağlık.
- Karar 0012: PRF-ALIM ölçüm noktası akış iletisi; kapı tam dakikayı koşar.
- Karar 0013: CNL-CC hiçbir şey yazmaz; kurulumu Enes yapar (ek: oturum seçimi, sürücü).
- Karar 0015: denetim düzeltmeleri; durum satırı A13'e dek mutlak yolla yazılır.
- Açık soru yok. ILERLEME §3'teki 6 numaralı soru (ham kayda Bash ile okuma) Enes'te bekliyor.

## 9. Enes'in deneyeceği şey

1. **Canlı test (yaklaşık 10 dakika):** depoda `pnpm test:live CNL-CC` çalıştır ve ekrandaki adımları izle. Test, kurulumu (`pnpm seyir setup`) ve geri almayı senin yapmanı ister, kendisi hiçbir şey yazmaz. Sonunda "geçti / henüz yok / kaldı" listesi çıkar.
2. **Kurulumun farkı:** canlı testten sonra `pnpm seyir setup --status-line` çalıştır. Onaylamadan önce gösterilen farkta kendi `env` değerlerinin `***` olduğunu ve durum satırı komutunun `node` ile `bin.ts` yolunu taşıdığını gör. Onaylayınca yeni bir Claude Code oturumunda alt çubukta Seyir'in durum satırı görünmeli (ILERLEME §5 satır 17).
3. **Geri alma:** `pnpm seyir setup --undo` çalıştır. `~/.claude/settings.json` dosyası kurulumdan önceki haline dönmeli; `~/.seyir/backups/` altında yedek durur.
