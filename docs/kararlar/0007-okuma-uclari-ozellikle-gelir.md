# 0007 · Okuma uçları, verisini üreten özellikle birlikte gelir

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A2.4
- **Durum:** kabul edildi
- **Tür:** plandan sapma (iş sırası)

## Bağlam

PLAN A2.4, docs/18 §3'teki uçları ister. Bu uçların bir kısmının verisi A2'de yok:

- `GET /api/v1/sessions/:id/feed` anlatıcıdan gelir (A3.2).
- `GET /api/v1/sessions/:id/summary` oturum özeti metnidir (A3.3).
- `GET /api/v1/projects/:id/plan` plan izleyiciden gelir (A4).
- `GET /api/v1/projects/:id/alerts` ve `POST /api/v1/alerts/:id/dismiss` uyarılardan gelir (A3.7).
- `GET /api/v1/health` zaten A2.10'un işi.

Sınır penceresi ucunun "kaynak kanal" alanı için ölçümün hangi kanaldan geldiği depoda tutulmuyordu.

## Seçenekler

1. Bütün uçları şimdi açıp eksik olanlardan boş liste döndürmek.
2. Verisi olan uçları şimdi açmak; diğerlerini, verisini üreten işle aynı committe açmak.

## Karar

Seçenek 2. A2.4'te açılan uçlar: projeler, proje, proje oturumları (sayfalı), oturum, ham olaylar (sayfalı, `?kind=` süzgeçli), proje kullanımı (`by=day|model|session`, `from`, `to`), sınır pencereleri. Kalan uçlar yukarıdaki işlerde, kendi testleriyle gelir.

Proje ayrıntısı şimdilik oturum sayısını ve görülen ajanları verir; yığın (A5), bağlantı seviyesi (A2.7) ve plan özeti (A4) alanları o işlerde eklenir. Sınır penceresi tahmini (docs/09 §5) A4'te gelir.

Ölçen kanal için depoya göç 2 eklendi: `limit_sample.channel` (eski satırlarda boş; API alanı isteğe bağlı).

## Gerekçe

Boş liste döndüren uç, arayüzde "veri yok" ile "henüz yapılmadı" arasındaki farkı siler ve sahte bir sözleşme gibi testlenir. Uç, verisini üreten işle birlikte gelince testi gerçek veriyle yazılır. Şemalar çekirdekte tanımlandığı için sonradan eklenen alan arayüzün tiplerine kendiliğinden geçer.

## Ek (A2 denetimi, P8)

- **Bağlantı seviyesi proje ayrıntısında henüz yok.** A2.7 kurulumu getirdi, ama seviye proje başına değil, ajanın ayar dosyası başına bir değerdir. Bu alan, onu gösteren ilk açılış akışıyla (A3.6) birlikte eklenir.
- **Akış ve özet uçları A3.4'e kaydı.** Anlatıcı (A3.2) ve oturum özeti (A3.3) çekirdekte işlevler olarak geldi. `feed` ve `summary` uçları, onları ilk kullanan arayüz kabuğuyla (A3.4) birlikte açılır.
