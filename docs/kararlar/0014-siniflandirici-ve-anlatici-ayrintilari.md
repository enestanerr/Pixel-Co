# 0014 · Sınıflandırıcı ve anlatıcı ayrıntıları

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A3.1, A3.2, A3.3
- **Durum:** kabul edildi
- **Tür:** doküman boşluğunu doldurma

## Bağlam

docs/08 sınıflandırıcının ve anlatıcının adımlarını, docs/07 §6 da oturum özetinin satırlarını tanımlıyor. Kodu yazarken belgenin açık bıraktığı altı nokta çıktı.

## Kararlar

1. **Kabuk komutu olaya işaretlenir.** `tool.started` olayına isteğe bağlı bir `shell` alanı eklendi; bağdaştırıcı kabuk araçlarında (Claude Code'da `Bash`, `PowerShell`, `Monitor`) bu alanı `true` yapar.
   - Gerekçe: kabuktan çalışan `curl` ile web aracı aynı `web` sınıfını alıyordu. Anlatıcı ikisini ayıramıyor, `curl localhost:8000/health` için "İnternetten bir sayfa okuyor" diyordu. Özet de başarısız `curl`'u yanıtsız hata saymıyordu.
   - Bu alan olmadan kaydedilmiş olaylar eskisi gibi ayrılır: yolu olmayan okuma ya da yazma ve komut sınıfları kabuk sayılır.
   - docs/05 §2 tablosuna eklendi.
2. **İstem klasörü belgeden önce gelir.** `prompts/` altındaki `.md` ve `.txt` dosyaları `doc` değil `prompt` rolünü alır. docs/08 §2 rolleri yalnız sayıyor; kural sırası belirtilmemiş. Klasör adı uzantıdan daha çok şey söylüyor.
3. **Proje görevlerinin içine bakılır.** Görevin içine bakma (`npm run ci` → `vitest run`) çağıranın verdiği bir arama işleviyle yapılır; çekirdek dosya okumaz. Motor, `package.json` betiklerini ve `Makefile` tariflerini okuyup bu işlevi verir. En çok iki kat iç içe bakılır. Adı zaten bir sınıf olan görevlerin içine bakılmaz: `test`, `lint`, `format`, `typecheck`, `check`, `build`, `dev`, `start`, `serve`, `preview`.
4. **Arama araçları veritabanı silme sayılmaz.** `grep "DROP TABLE"` riskli işaretleniyordu. `git`, `gh`, `grep`, `rg`, `ag`, `ack`, `findstr` ve `Select-String` ile başlayan satırlar `cmd.db-drop` kuralının dışında tutulur.
5. **Kurulan kütüphaneler.** Sınıfın `subject` alanı ilk üç adı gösterir ("fastapi, uvicorn, …"). Özet için ayrıca `packages` alanı bütün adları taşır (en çok 20).
6. **Özetteki "yanıtsız hata".** Daha sonra aynı komutla yeniden denenmeyen başarısız komutlar sayılır. Bulamayan bir arama ya da listeleme (`grep`, `ls`) bu sayıya girmez. Yarıda kesilen adım da girmez.

## Seçilmeyenler

- **Araç adını çekirdekte tanımak** (`Bash`, `PowerShell`): çekirdek ajana özgü ad bilmemeli. Her bağdaştırıcı kendi kabuk araçlarını bilir.
- **Hedefi yeniden sınıflayıp kategoriyle karşılaştırmak:** "curl seçenekleri" diye yapılan bir web araması kabuk komutu sanılırdı.
