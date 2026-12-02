# 0015 · A2 denetim düzeltmeleri

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A2 kapısı
- **Durum:** kabul edildi
- **Tür:** denetim bulgusu (plana ek kural)

## Bağlam

A2 kapısında üç denetçi çalıştı: `guvenlik-denetcisi` (G), `plan-uyum-denetcisi` (P), `test-denetcisi` (T). Doğruluğa, güvenliğe ya da plana dokunan bulgular bu kapıda düzeltildi. Kalanlar ILERLEME §7'ye, hedef aşamalarıyla yazıldı. Aşağıdaki maddeler, belgelerde yazmayan ya da belgeden farklı uygulanan kararlardır.

## Karar

1. **Programlar mutlak yolla bulunur (G1).** CLI'nin çalıştırdığı programlar mutlak yolla aranır: tarayıcıyı açan komut, durum satırı kabuğu, PowerShell ve Git Bash. PATH'teki göreli girdiler yok sayılır. Windows'ta `NoDefaultCurrentDirectoryInExePath=1` ayarlanır. Çocuk süreçlerin çalışma klasörü ev klasörüdür. Böylece çalışma klasörüne konmuş sahte bir `powershell.exe` çalışmaz.
2. **Ağ yolları yoklanmaz (G2).** `\\sunucu\paylaşım` ya da `//sunucu/...` biçimindeki bir çalışma klasörü için proje kökü aranmaz. Windows'ta bu yoklama, kullanıcının kimlik bilgisini o sunucuya gönderir. İçe aktarma isteği ağ yolunu reddeder.
3. **Başka bir OTLP hedefi çakışmadır (G3, T12).** Ayar dosyasında, devralınan ortamda ya da yönetilen ayarlarda bizim olmayan bir `OTEL_EXPORTER_OTLP_*` değişkeni varsa kurulum çakışma bildirir ve yazmaz. Aksi halde belirteci taşıyan başlık başka bir toplayıcıya gidebilirdi. Geri alma, dosyadaki belirteçle kurulan `OTEL_EXPORTER_OTLP_HEADERS` değerini uç başkasının olsa da siler. Kullanıcının kendi başlığına dokunmaz.
4. **Farkta kullanıcının değerleri gizlenir (G4, T1).** Kurulum farkında `env` altındaki her değer `***` olarak gösterilir. Yalnız Seyir'in kendi değişkenleri görünür kalır. Bunların da `_HEADERS` ile bitenleri gizlenir.
5. **Bağlı ayar dosyasına yazılmaz (G6).** Ayar dosyası simgesel ya da sabit bağ ise kurulum durur (`setup.blocked.link`). Dosya, plan ile yazma arasında bağa dönüşürse yazma `changed` ile reddedilir.
6. **Yedekler budanır (G8).** Ajan başına son 20 yedek tutulur. Budama günlüğe yazılır.
7. **Başka servislerin OTLP kayıtları atlanır (G7).** `service.name` değeri `claude-code` olmayan kaynaklardan gelen kayıtlar eşlenmez ve bekçiye bilinmeyen olarak sayılmaz.
8. **Tekrar oynatmada ajan sürümü atılır (G7).** Kayıtlı akış oynatılırken durum satırının `version` alanı ve OTLP `service.version` niteliği çıkarılır. Eski bir kayıt, "görülen sürüm" ayarını ezmemelidir.
9. **Durum satırı komutu, A13'e dek mutlak yolla yazılır (P1).** Paketleme A13'te gelir. O zamana dek `seyir` komutu PATH'te olmayabilir. Kurulum `'<node>' '<cli>' statusline` biçiminde, ileri eğik çizgili mutlak yol yazar. Geri alma ve yeniden kurulum bu biçimi de Seyir'in komutu olarak tanır.
10. **Bekçinin zorunlu alanları genişledi (P2).** Durumu değiştiren alanlar da zorunlu sayılır: SessionStart için `source`, Notification için `notification_type`, Stop için `background_tasks`, StopFailure için `error`. Alan dizi olabilir. Bu alanlardan biri kaybolursa kanal "eksik alan" sayar ve sağlık uyarısı çıkar.
11. **Kurulum yazmaları özetle günlüğe düşer (P3).** `setup.applied` ve `setup.undone` satırları dosya adını, değişiklik türünü ve dosyanın önceki ve sonraki SHA-256 özetini taşır. Dosya içeriği yazılmaz.
12. **Maliyetin kaynağı tutulur (P5).** Kullanım toplamı `costProvenance` taşır: `measured` (ajanın bildirdiği), `estimated` (fiyat tablosundan) ya da `unknown`. Depo sürümü 3 oldu: `usage_rollup.cost_provenance` sütunu eklendi. API toplamı, bütün satırlar ölçülmüşse `measured`, maliyeti hiç yoksa `unknown`, diğer durumlarda `estimated` der.
13. **Kapı, ölçümü tam süreyle koşar ve rapora yazar (T4, T7).** Kapı aracı testleri koşarken ortamdan `PRF_` ve `ALT_` ile başlayan değişkenleri siler. Ölçen testler sonucu `GATE_METRICS_FILE` dosyasına bir satır olarak ekler. Kapı bu satırları raporun 5. bölümüne basar. PRF-ALIM artık motordaki gibi biçim bekçisiyle koşar ve her 21. kancayı akıştan izler. 21 sayısı 6 oturumla aralarında asal olduğundan her oturum örneklenir.
14. **Mesajlar (P9, P10).** Desteklenmeyen seviye mesajı neyin kurulmadığını ve ne yapılacağını söyler. Dolu port mesajı, kancaların yeniden kurulana dek eski portta kalacağını söyler.

CNL-CC değişiklikleri (T6, G10) karar 0013'ün ekindedir.

## Gerekçe

1–8 ve 11 numaralı maddeler docs/20'deki tehditlere karşılık gelir. Bunların tehdit satırları TH-17…TH-21 olarak eklendi. 9 numaralı madde paketleme öncesindeki bir boşluğu kapatır: göreli `seyir` komutu, kurulumdan sonra durum satırının boş kalmasına yol açardı. 10, 12 ve 13 numaralı maddeler testlerin sistemi gerçekten sınamasını sağlar. Kısaltılmış ölçüm ya da eksik alan artık sessizce geçmez.

## Seçilmeyen seçenekler

- **Başka bir OTLP hedefi varken birleştirmek:** belirteç üçüncü bir tarafa gidebilir.
- **Farkı göstermemek:** onay vermeden önce kullanıcı neyin değiştiğini görmelidir. Değerleri gizlemek yeter.
- **Durum satırına göreli `seyir` yazmak:** paketleme gelene dek çalışmaz.
