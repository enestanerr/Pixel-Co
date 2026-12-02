# 0006 · Kayıt bağlantısı deneme klasörüne kurulur; süzgeç doğrusal kalır

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A1 kapısı (güvenlik denetimi G2, G3)
- **Durum:** kabul edildi
- **Tür:** plandan sapma ve güvenlik düzeltmesi

## Bağlam

PLAN A1.10, kayıt için docs/06 §2.1 ve §3.1 bloklarının Enes'in kullanıcı ayar dosyasına eklenmesini söyler. Güvenlik denetimi (G3) bunun sakıncasını gösterdi: kayıt süresince açılan her Claude Code oturumu (başka projeler, paralel oturumlar, `claude -p` betikleri) ham olarak `fixtures/private/` altına düşer. Tam istem, yazılan dosya metni ve araç çıktısı bu kayda girer. Geri alma adımı da yedeği körlemesine geri yüklüyordu (G4); kayıt sırasında başka bir oturumun yazdığı ayar silinirdi.

Aynı denetim (G2) sır süzgecinin ve komut sınıflandırıcının karesel geri izleme yaptığını ölçtü: 300 KB'lık bir Bash komutunda 204 cevabı 15 saniye gecikti. Süzgeç alım isteğinin içinde koşar; bu süre boyunca bütün oturumların kancaları bekler.

## Seçenekler

1. Kılavuzu olduğu gibi bırakıp kayıt süresince başka oturum açılmamasını istemek.
2. Kancaları ve telemetri ayarını yalnız bir deneme klasörünün `.claude\settings.local.json` dosyasına koymak.
3. Süzgeci cevaptan sonraya almak.
4. Süzgeci ve sınıflandırıcıyı doğrusal yapmak, uzun metni süzmeden önce kesmek.

## Karar

1. Seçenek 2: kayıt bağlantısı deneme klasörüne kurulur; kullanıcı ayar dosyasına yazılmaz, geri alma o dosyayı silmektir. Telemetri proje ayarından açılmazsa kılavuz yedek yolu anlatır: kullanıcı ayarına yalnız `env` eklenir ve sonra yalnız eklenen satırlar adlarıyla silinir. Kayıt bittikten sonra ham kaydı silme adımı eklendi.
2. Seçenek 4: her kural sınırlı tekrar kullanır; ad kuralları gizli sözcükten başlar. Önizlemeler önce süzülür, sonra kırpılır (`redactClip`); kırpma sınırının 4096 karakter ötesine kadar süzülür. `redactDeep` 8192 karakterden uzun metni keser (`MAX_TEXT`), sınıflandırıcı komutun ilk 8192 karakterine bakar. Seçenek 3 tek başına yetmez: olay döngüsü yine kilitlenir.

## Gerekçe

Planın amacı, bağlantının Enes'in elinde, geçici ve geri alınabilir olmasıdır; deneme klasörü bu amacı korur ve kaydın kapsamını tek klasöre indirir. Ürünün kendi kurulumu (A2.7) docs/06 §3.1'e uymaya devam eder. Doğrusal süzgeç "hemen cevap" kuralını (İ-06) her girdide korur: 1,5 MB'lık kötü niyetli üç komut 30–33 ms'de 204 aldı (GUV-SIR).
