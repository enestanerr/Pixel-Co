# 0008 · Kurulum seviye 1: belirteç, sürüm, sarmalama ve geri alma kaydı

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A2.7
- **Durum:** kabul edildi
- **Tür:** dokümandan sapma ve doküman boşluğunu doldurma

## Bağlam

docs/06 §7 kurulumu ve geri almayı tanımlar. Yazarken dokümanın açık bıraktığı ya da olduğu gibi uygulanamayan altı nokta çıktı:

1. §7.2'ye göre "env içinde aynı adlı değişken farklı değerle varsa üzerine yazılmaz". `SEYIR_TOKEN` farklıysa bu kural kancayı bozar: motor yeni belirteç üretmişse (ev klasörü silinmiş, yeni makine) kanca `401` alır ve kanal ölür.
2. §7.1 adım 1 "`claude` komutu PATH'te mi ve sürümü ne" der. Sürümü öğrenmek için ajanın komutunu çalıştırmak gerekir.
3. §4 sarmalamayı `seyir statusline --wrap "<eski komut>"` olarak yazar. Çift tırnak, eski komuttaki `$`, ters tırnak ve `"` karakterlerini kabukta yeniden yorumlatır.
4. §7.3 geri almanın "eklediği `env` girdilerini adlarıyla" kaldıracağını söyler ama hangi adların eklendiğinin nerede tutulacağını söylemez. Kullanıcıda kurulumdan önce zaten `CLAUDE_CODE_ENABLE_TELEMETRY=1` olabilir; geri alma onu silmemelidir.
5. Kurum yönetimli ayarlar (§7.2) dosya, MDM ve sunucudan yönetilen kaynaklardan gelebilir.
6. Gösterilen fark, kullanıcının dosyasındaki başka sırları (bağlam satırlarında bir API anahtarı) ve bizim belirtecimizi ekrana taşır.

## Seçenekler ve karar

1. **Belirteç bizimdir.** Adı ürün önekini taşıdığı için farklı değer çakışma sayılmaz, yenisiyle değiştirilir ve özet bunu söyler (`setup.plan.token.update`). Telemetri değişkenlerinde §7.2 aynen uygulanır. Telemetri, uç adresi `http://127.0.0.1:<port>/ingest/otlp` biçimindeyse bizimdir ve port ya da belirteç değişince güncellenir.
2. **Sürüm, komut çalıştırılarak alınmaz.** Kurulum yalnız PATH klasörlerine bakar (Windows'ta `PATHEXT` uzantılarıyla). Sürüm, ajan veri gönderdikten sonra kendi verisinden okunur (OTLP kaynağındaki `service.version`); o güne kadar bilinmiyor görünür. Gerekçe: motorun ajan ikilisini başlatması yasak listesindeki "ajan oturumu başlatan kod" sınırına yakındır, yavaştır ve kurulum ekranının açılışını ajanın davranışına bağlar.
3. **Sarmalamada POSIX tek tırnak.** Komut `<cli> statusline --wrap '<eski komut>'` olarak yazılır, içteki `'` ise `'\''` olur. Durum satırı Windows'ta da Git Bash ile koşar (§4). Geri alma bu biçimi çözüp eski komutu harfi harfine geri koyar; çözemezse dokunmaz.
4. **Eklenen adlar depoda.** `setting` tablosunda `setup.claude-code` anahtarı (`{ env: [...] }`) her kurulumda birleşerek büyür ve geri alınınca boşalır. Kayıt yoksa geri alma belirteci ve (uç adresi bizimse) yedi telemetri değişkenini kaldırır. Kullanıcı telemetriyi sonradan kendi toplayıcısına yöneltmişse o değişkenlere dokunulmaz. Kanca grubu, olay listesi ya da `hooks` nesnesi yalnız onları biz boşalttıysak silinir.
5. **Yönetimli ayarlar yalnız dosyadan okunur:** Windows'ta `C:\Program Files\ClaudeCode\` ve `C:\ProgramData\ClaudeCode\`, macOS'ta `/Library/Application Support/ClaudeCode/`, Linux'ta `/etc/claude-code/` altındaki `managed-settings.json`. MDM, kayıt defteri ve sunucudan yönetilen politikalar okunmaz. Bağlantı 60 saniyede gelmezse sıralanan nedenler arasında "kurum politikası" zaten vardır (§7.1 adım 6).
6. **Farktaki sırlar gizlenir.** Fark önce belirteçten, sonra çekirdeğin sır süzgecinden geçer; `setup_change` özeti yalnız ileti anahtarlarını ve değişken adlarını tutar.

Diğer ayrıntılar:

- Değişecek bir şey yoksa plan kimliği verilmez (`setup.plan.nothing`), uygulanacak plan da olmaz.
- Yedek yalnız dosya varken alınır: `~/.seyir/backups/<zaman>/settings.json`, klasör 0700, dosya 0600. Aynı milisaniyede ikinci yedek `-1` ekiyle ayrı klasöre gider.
- Yeni dosya 0600 açılır; var olan dosyanın izin bitleri korunur.
- Dosyanın girintisi, satır sonu (CRLF/LF) ve son satır sonu korunur. Bayt sırası işareti okunurken atlanır ve yazarken eklenmez.
- `matcher: "*"` her dinlenen olaya yazılır (docs/06 §2.1'deki örnek gibi). Eşleştirici kullanmayan olaylarda bunun yok sayıldığı CNL-CC canlı testinde doğrulanır.
- Seviye: 18 olayın hepsinde işleyici ve belirteç varsa 1. Kanca başka porta gidiyor ya da belirteç motorunkinden farklıysa seviye 0 görünür ve uyarı çıkar (`setup.warn.otherPort`, `setup.warn.otherToken`).

## Gerekçe

Kurulumun asıl sözü İ-03'tür: gösterilmeden yazılmaz, tek adımda geri alınır, kullanıcının elle yaptığı değişiklik kaybolmaz. Belirteç istisnası ve ad kaydı bu sözü korur. İlki olmazsa yeniden kurulum bağlantıyı onaramaz. İkincisi olmazsa geri alma, kullanıcının kurulumdan önce kendi koyduğu değişkeni siler.
