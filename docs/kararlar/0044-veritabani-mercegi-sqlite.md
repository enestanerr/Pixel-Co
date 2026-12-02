---
tags: [karar, harita, guvenlik]
updated: 2026-11-25
---

# 0044 · Veritabanı merceği: SQLite dosyaları salt okunur

- **Tarih:** 2026-11-25
- **Aşama ve iş:** Pixel-Co yeniden tasarımı, R4 (karar 0043 §7; B7 öne alındı)
- **Durum:** kabul edildi
- **Tür:** plandan sapma (B7'nin SQLite bölümü öne alındı); yeni bağımlılık yok

## Bağlam

- Enes, Harita'da veritabanını "modern bir veritabanı programı gibi" incelemek istedi. Satırlar da gösterilecek, salt okunur olarak (2026-11-25 seçimi).
- Karar 0043 §7 sınırları koydu:
  - bağlantı dizgisi saklanmaz ve `.env` dosyasından okunmaz;
  - salt okunur işlem;
  - satırlar sır süzgecinden geçer;
  - satır düzenlenmez;
  - her sürücü bağımlılığı kendi kararını alır.
- Değişmez ilkeler:
  - Seyir izlediği projenin çalışma ağacını değiştirmez;
  - dosya veren her uç `realpath` ile kökün altında kalır;
  - hassas dosya verilmez;
  - sır süzgeci atlanmaz;
  - proje dosyası çalıştırılmaz (TH-11).

## Seçenekler

1. **`node:sqlite` ile proje içindeki SQLite dosyaları (seçilen).** Node 24'te yerleşiktir; yeni bağımlılık yoktur. Yerel geliştirmede en sık görülen veritabanları (Prisma `dev.db`, Django `db.sqlite3`, Rails, Electron uygulamaları) dosyadır.
2. **Sunucu veritabanı (Postgres, MySQL).** Bir sürücü bağımlılığı (`pg` vb.) ve kullanıcının yapıştırdığı bir bağlantı adresi gerekir. Ağ isteği de kullanıcının kendi adresine gider. Ayrı bir iş ve ayrı bir karar olarak bekliyor (R4b).
3. **Yalnız şema (satırsız).** Haritanın veri merceği zaten şemayı koddan okuyor. Enes satırları istedi.

## Karar

### Dosya

- **Arama.** Kök altında dosya adına (`.sqlite`, `.sqlite3`, `.db`, `.db3`, `.s3db`, `.sl3`) ve ilk 16 bayta (`SQLite format 3\0`) bakılır.
  - Bağlantıdan geçilmez; hassas ve dışlanan yollara girilmez.
  - `node_modules`, `.git`, derleme ve önbellek klasörlerine girilmez.
  - En çok 6 klasör derinliğe ve 20.000 girdiye bakılır. En çok 50 dosya listelenir; sınıra varılınca `truncated` döner.
- **Sır deposu gibi okunan dosyalar.** Bu dosyalar listelenmez ve açılmaz:
  - tarayıcı profilinin çerez, anahtar, sertifika ve kayıtlı giriş dosyaları (`cookies.sqlite`, `key4.db`, `cert9.db`, `formhistory.sqlite`, `logins.*`, `signons`);
  - bulut araçlarının kimlik dosyaları (`credentials.db`, `access_tokens.db`);
  - adında `secret`, `token`, `passw`, `keychain` ya da `wallet` geçen dosyalar.
  - Denetim çizgisi ya da yön karakteri taşıyan, ya da sır süzgecine takılan yollar da listelenmez.
- **Koruma.** İstenen yol sırayla şu denetimlerden geçer:
  1. temiz göreli yol (`..`, mutlak yol, sürücü harfi ve UNC yolu reddedilir);
  2. uzantı;
  3. dışlanan, hassas ya da sır deposu adlı yol;
  4. `lstat` ile simgesel bağ olmadığı;
  5. `realpath` sonucunun hem kökün altında hem istenen yolun kendisi olduğu;
  6. düz dosya olduğu;
  7. ikinci adı olmadığı (`nlink` 1): sabit bağ kök dışındaki bir dosyanın ikinci adı olabilir;
  8. 512 MB sınırı;
  9. ilk baytlar.

### Bağlantı

- **Açış.** Dosya `file:` adresiyle `?immutable=1`, `readOnly: true` ve `allowExtension: false` seçenekleriyle açılır; üstüne `PRAGMA query_only = ON` çalıştırılır.
  - Böylece kilit alınmaz ve yanına `-wal`, `-shm` ya da `-journal` yazılmaz. Bu deneyle görüldü: düz `readOnly` açış WAL kipindeki dosyanın yanına `-shm` ve `-wal` yazıyordu.
  - `immutable` kipinde ajan dosyayı o sırada yazıyorsa okunan sayfa eski kalabilir. Her istekte dosya yeniden açıldığı için bir sonraki sayfa günceldir.
- **Yetkilendirici (`setAuthorizer`).** Bağlantı yalnız merceğin kendi sorgularını çalıştırır. İzin verilenler:
  - `SELECT` ve okuma;
  - dört işlev: `count`, `typeof`, `length`, `substr`;
  - iki pragma: `table_list`, `table_info`.
  - Gerisi reddedilir: özyinelemeli sorgu, başka her işlev (`zeroblob`, `printf`, `upper` …), `ATTACH` (var olan dosya için de), başka her pragma, her yazma.
  - Adı sır gibi okunan sütun nerede istenirse istensin `NULL` okunur.
  - `setAuthorizer` Node 24.10'da geldi. Daha eski bir Node'da mercek dosyayı hiç açmaz. `engines` alanı değişmedi; CI'daki Node 24 ve 26 ile Electron 45 bu sürümün üstünde.
  - Bu, güvenlik incelemesinden sonra eklendi. İlk sürümdeki "ATTACH ile başka dosya açılamaz" cümlesi yanlıştı: `query_only` var olan dosyanın eklenmesini engellemiyordu.
- **Projenin kendi SQL'i çalışmaz.**
  - **Görünümler (view).** Sütunlarıyla listelenir ama satırları okunmaz, sayılmaz. Satır isteği `403 file-hidden`, `detail: view` alır. Görünüm projenin kendi sorgusudur: sonsuz özyinelemeyle ya da tabloyu kendisiyle beş kez birleştirerek motoru durdurabilir. `DatabaseSync` eşzamanlıdır; böyle bir sorgu kanca alıcılarını ve koruma uçlarını da durdururdu.
  - **Sanal tablolar ve gölge tabloları** (fts5 vb.) listelenmez. Tür `sqlite_master`'dan değil, SQLite'ın ayrıştırdığı şemadan (`PRAGMA table_list`) alınır: `sqlite_master` sanal tabloyu `table` diye gösteriyordu.
  - **Üretilen sütunlar** (`AS (...)`) okunmaz; `table_info` onları listelemez.
- **Tablo adı.** Kullanıcının gönderdiği ad yalnız dosyanın kendi listesiyle karşılaştırılır. Sorguda ad tırnaklanır; dizgi birleştirmeyle kullanıcı girdisi sorguya girmez. Sayfa boyu ve başlangıç parametreyle bağlanır.

### Hücreler

- **Sır tutabilecek sütunlar** `NULL AS` ile seçilir; değerleri motor belleğine hiç girmez. Arayüzde `••••` ve "gizli" olarak görünürler. Hangi sütunların gizlendiği:
  - **Ada göre.** Adı sır gibi okunan sütunlar: `password`, `pwd`, `secret`, `token`, `api_key`, `auth_key`, `access_key`, `private_key`, `credential`, `salt`, `hash`, `otp`, `signing`, `session_key`, `session_id`, `session_data`, `cookie`, `jwt`, `bearer`. Adı sır süzgecine takılan ya da denetim karakteri taşıyan sütun da gizlenir.
  - **Tabloya göre.** Adı sır deposu gibi okunan bir tabloda (`session`, `token`, `api_key`, `auth_key`, `credential`, `secret`, `passw`, `cookie`, `oauth`, `keychain`, `vault`) yalnız tamsayı ve ondalık türlü sütunlar gösterilir. Bu sütunlarda da metin ya da ikili veri çıkarsa hücre gizlenir. Lucia'nın `session.id`'si, Django REST framework'ün `authtoken_token.key`'i ve tarayıcı çerezlerinin `value` sütunu böyle tablolardadır; sırlarını sıradan adlarla tutarlar.
- **Metin.** SQLite içinde ilk 16.385 karakteri alınır (`substr`). Sonra sır süzgecinden geçer, denetim ve yön karakterleri atılır, 400 karakterde kesilir. Süzgeç bir şey gizlediyse ya da metin kesildiyse hücre bunu söyler.
- **Sayılar.** `BigInt` olarak okunur, dizgi olarak döner; 2^53 üstü sayı bozulmaz.
- **İkili veri.** SQLite'ın `length()` işleviyle yalnız boyu okunur; içeriği JS'e gelmez.
- **Adlar.** Tablo adı denetim karakteri taşıyorsa ya da sır süzgecine takılıyorsa tablo listelenmez ve istenemez. Sütun adları ve türler süzgeçten ve denetim karakteri temizliğinden geçerek gösterilir.

### Sınırlar ve arayüz

- **Sınırlar.** Sayfada en çok 100 satır, dosyada en çok 200 tablo listelenir.
- **Arayüz.** Harita'nın veri merceğinde "Canlı veri" kartında gösterilir:
  - solda tablolar ve satır sayıları;
  - sağda başlığı sabit kalan satır ızgarası;
  - önceki ve sonraki sayfa düğmeleri;
  - "Salt okunur" kilit rozeti.
  - Görünüm seçilince yalnız sütunları ve "çalıştırılmaz" notu gösterilir.
  - Sade kipte dosya yalnız adıyla, Uzman kipte yoluyla gösterilir. Düzenleme düğmesi yoktur.
- Uçlar ve hata kodları docs/18 §4'tedir.

## Gerekçe

- Yeni bağımlılık ve dış istek olmadan, istenen "veritabanı programı" deneyiminin en sık görülen durumunu karşılar.
- `immutable` kipi "Seyir izlediği projede hiçbir şeyi değiştirmez" ilkesini dosya düzeyinde garanti eder. Bu ilke testle korunur: okumadan sonra baytlar aynıdır ve yanında yan dosya yoktur.
- Yetkilendirici ve görünümlerin çalıştırılmaması "proje dosyası çalıştırılmaz" ilkesini SQL'e taşır. Motor eşzamanlı okusa da bir dosyanın maliyeti, dosyanın kendi boyuyla sınırlı kalır.
- Sır sütununun değerini hiç okumamak, süzgecin tanımadığı biçimdeki parola özetlerini (bcrypt, argon2) ve rastgele oturum belirteçlerini de kapatır.

## Doğrulama

- `packages/engine/test/db-lens.test.ts` şunları sınar:
  - arama;
  - yan dosya bırakmama ve baytların aynı kalması;
  - yazma, `DROP`, var olan dosyayla `ATTACH`, `upper`, `zeroblob`, özyineleme ve başka pragma retleri;
  - yetkilendiricinin her kararı;
  - sonsuz ve dev görünüm, üretilen sütun ve fts5 tablosu;
  - sır sütunu, sır deposu tabloları (Lucia ve DRF biçimi) ve sır deposu dosya adları;
  - denetim karakterli ve anahtar taşıyan adlar;
  - sır süzgeci, kesme, ikili veri ve büyük sayı;
  - tırnaklı tablo adı ve enjeksiyon reddi;
  - `..`, mutlak yol, sürücü harfi, UNC yolu, simgesel bağ ve sabit bağ retleri;
  - belirteçsiz istek reddi;
  - taramadan önce cevap.
- `apps/web/e2e/harita.spec.ts`: tarayıcıda şunlar sınanır:
  - iki dosya;
  - sayfalama;
  - gizli sütun ve maskelenmiş sır;
  - görünüm notu;
  - boş tablo;
  - Uzman kipteki yol.
  - Sonda dosyaların değişmediği de denetlenir.
- `apps/web/e2e/erisim.spec.ts`: satır ızgarası açıkken axe taraması açık ve koyu kipte yapılır.
- Güvenlik denetçisi incelemesi (2026-11-25):
  - Bulunan sorunlar: sonsuz görünüm, görünümle sır sütunu atlatma, eksik sır sütunu adları, sır deposu dosyaları, denetim karakterli adlar, sabit bağ, `ATTACH`.
  - Hepsi bu kararda kapatıldı ve teste bağlandı.

## Açık kalanlar

- **R4b, sunucu veritabanı.** `pg` bağımlılığı için ayrı karar ve belge doğrulaması gerekir. Bağlantı adresi yapıştırılır ve saklanmaz; istek yalnız kullanıcının düğmesiyle gider; okuma salt okunur işlemde yapılır (`BEGIN READ ONLY`).
- Sütun ve tablo adına bakan gizleme bir sezgidir. Sıradan adlı bir tabloda sıradan adlı sütunda tutulan rastgele bir sırrı yalnız sır süzgeci yakalar; süzgeç onu tanımazsa gösterilir.
- Denetim ile açış arasındaki yarış (bir üst klasörün o anda bağa çevrilmesi) kullanıcının haklarıyla çalışan yerel bir süreç ister (docs/20 §2 kapsam dışı). Dosya ucunun düzeyindedir.
- Büyük bir tabloda (512 MB'a kadar) sayım ve uzak bir sayfa (`OFFSET`) motoru saniyeler mertebesinde tutabilir. Maliyet dosya boyuyla sınırlıdır. Gerekirse okuma ayrı bir sürece taşınır.
