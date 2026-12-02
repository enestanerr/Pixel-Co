# 0004 · Kayıt dosyası içe aktarımının ayrıntıları

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A1.9
- **Durum:** kabul edildi
- **Tür:** belgeden küçük sapma ve belgede yazmayan ayrıntılar

## Bağlam

docs/06 §5 madde 3, ayrıştırıcının kayıt satırlarından "yalnız" şunları aradığını söyler: oturum kimliği ve zaman, yardımcı mesajların `usage` ve `model` alanları, `tool_use` ve `tool_result` blokları, kullanıcı mesajlarının uzunluğu. Ama `session.started` olayının `cwd` alanı zorunludur ve A2.3'te oturum projeye `cwd` ile bağlanır. Belge ayrıca içe aktarmanın yinelendiğinde ne yapacağını, CLI ile çalışan motorun aynı veritabanına nasıl yazacağını ve alt ajan dosyalarındaki "kullanıcı" satırlarını anlatmaz.

## Seçenekler

1. `cwd` okunmaz; içe aktarılan oturumlar projesiz kalır.
2. `cwd` okunur; içerik değil, yalnız klasör yoludur.
3. Her içe aktarma dosyaları baştan okur; tekilleştirme anahtarı olmayan olaylar (oturum başlangıcı, istem) ikinci kez yazılır.
4. Dosya başına okunan bayt sayısı saklanır; sonraki içe aktarma kaldığı yerden sürer.

## Karar

- Seçenek 2: satırdaki `cwd` okunur ve yalnız `session.started` içine yazılır. Başka alan okunmaz; özet (`summary`) satırındaki başlık bile alınmaz.
- Seçenek 4: `setting` tablosunda `import.transcripts` anahtarı altında dosya başına bayt konumu tutulur. Yalnız satır sonuyla biten satırlar okunur; satır sonu olmayan son satır, tam JSON değilse bir sonraki içe aktarmaya kalır. Dosya kısalmışsa baştan okunur. Kaldığı yerden okunan dosyada oturum yeniden başlatılmaz.
- Kullanıcı mesajından yalnız uzunluk alınır; `prompt.submitted.preview` boş yazılır.
- Alt ajan dosyalarındaki ve `isMeta` işaretli "kullanıcı" satırları istem sayılmaz (onları kullanıcı yazmadı).
- İçe aktarım olayları kuyruğa 2.000'lik dilimlerle bırakır ve her dilimden sonra hattın boşalmasını bekler; kuyruğun 10.000 sınırındaki birleştirme içe aktarmada hiç devreye girmez.
- A1'de motor henüz ayrı bir süreç olarak çalışmadığı için `seyir import` veritabanını kendisi açar. A2.8'de motor çalışıyorsa içe aktarma motora yaptırılır (tek yazar kuralı, docs/05 §5).

## Gerekçe

`cwd` olmadan geçmiş oturumlar haritaya ve proje görünümüne bağlanamaz; klasör yolu kişisel içerik değildir ve olay şemasının zorunlu alanıdır. Bayt konumu, eklenerek büyüyen dosyalar için hem hızlı hem de yinelenmeyi önleyen en basit yoldur. Bölünmüş bir cevabın parçaları iki içe aktarmaya düşerse istek kimliği olan kullanım olayı tekilleştirmede birleşir; kimliği olmayan nadir durumda küçük bir eksik sayım olabilir.
