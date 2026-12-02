# 25 · İleri aşamalar

A13'ten sonra, doğrulama kapılarının sonucuna göre ele alınacak işler. Bu aşamalar için şimdi kod yazılmaz ve yer tutucu konmaz; mimarinin bunlara engel olmaması yeterlidir.

| Aşama | Ne | Neden bekliyor | Hazır olan |
| --- | --- | --- | --- |
| B1 | **Anlatıcı+**: tur özetleri ve dosya açıklamaları, modelle (docs/08 §7, docs/13 §6) | Belirteç harcar; önce kurallı anlatımın yettiği yer görülmeli | Mod üzerinden model çağrısı yolu; süzülmüş girdi |
| B2 | **Paylaşım**: salt okunur proje durumu bağlantısı (müşteriye, ekibe) | Bulut bileşeni ve hesap gerekir; İ-01 için açık onay akışı tasarlanmalı | Tek dosyalık proje durumu raporu (docs/15 §5) |
| B3 | **Ekip görünümü**: birden çok kişinin oturumları tek panoda | B2'ye bağlı | Olay şeması ve kullanım toplamları |
| B4 | **Cihazlar arası eşitleme** ve telefonda bildirim | Bulut | Uyarı kuralları |
| B5 | **VS Code uzantısı kabuğu**: Atölye'yi editör içinde panel olarak açmak | Mod bandı çoğu ihtiyacı karşılıyor; talep görülmeli | Arayüz tek sayfa ve kabuktan bağımsız |
| B6 | **Daha çok dil ve çatı**: Go, Java, C#, PHP, Ruby için uç nokta ve şema dedektörleri | Kullanıcıların yığınına göre sıralanır | Dedektör arayüzü; dil dosyaları pakette var |
| B7 | **Canlı veritabanı merceği**: salt okunur bağlantıyla gerçek şema ve satır sayıları | Kimlik bilgisi yönetimi ve risk | Veritabanı merceği |
| B8 | **Gömülü terminal**: ajanı Seyir'in içinden çalıştırma (kullanıcının kendi CLI'ı, değiştirilmeden) | Kapsam; kimlik politikası açısından yalnız kullanıcının kendi CLI'ını bir terminalde barındırmak uygundur (docs/00 §6) | Masaüstü kabuğu |
| B9 | **Harita içe aktarma**: Understand-Anything gibi araçların ürettiği bilgi çizgesini açıklama katmanı olarak okuma | Biçim bağımlılığı | Öğe modelinde `facts` |
| B10 | **Kural paketi**: kullanıcının kendi karne ölçütleri ve güvenlik kuralları (YAML) | Önce yerleşik kuralların doğruluğu | Bulgu modeli |
| B11 | **Plan paketi üreticisi**: bir fikirden aşamalı plan, ilerleme dosyası ve sözleşme üreten akış | Ö-46'nın genişletilmişi; modelle üretim gerektirir | `seyir init`, `make-trackable` istemi |
| B12 | **Karşılaştırmalı oturumlar**: aynı işi iki modelle ya da iki ajanla yaptırıp süre, belirteç ve karne farkını gösterme | Niş | Kullanım ve karne kayıtları |
| B13 | **Uzak makine**: SSH ya da konteyner içindeki ajanı izleme | Ağ ve güvenlik modeli değişir (İ-08) | Alıcı uçları |
| B14 | **Kanal**: kuyruktaki görevi oturuma itme ve izin isteğini Atölye'den onaylama (Claude Code kanalları, R-45) | Kanallar araştırma önizlemesinde; özel kanal Anthropic'in onay listesinde olmadıkça `--dangerously-load-development-channels` bayrağı ister ve kuruluş politikasıyla kapatılabilir. Kanal sunucusu Claude Code'un stdio ile başlattığı bir alt süreçtir; izin isteği yalnız o oturum için kanal olarak açılmış sunuculara gider | Görev kuyruğu, `seyir mcp` stdio köprüsü, U-01 uyarısı |

B14 için tetikleyici dışarıdadır: kanallar önizlemeden çıktığında ya da Seyir onay listesine girebildiğinde öne alınır; Atölye'den izin onayı, izleme masasının en doğal eksiğidir.

Sıra önerisi DK2 ve DK3 sonuçlarına göre verilir. Gelir seçeneği 2 (açık çekirdek) seçilirse B2 ve B3 öne gelir; seçenek 3 seçilirse B1 ve B8.
