# 0026 · A7'yi yazarken verilen kararlar

- **Tarih:** 2026-11-21
- **Aşama ve iş:** A7.1–A7.8
- **Durum:** kabul edildi
- **Tür:** doküman boşluğunu doldurma · belgeden farklı davranış

## Bağlam

Karar 0025 A7'nin kurallarını koydu. Kod yazılırken ve örnek projeler (`bad-app`, `clean-app`) elle yazılan beklenenleriyle karşılaştırılırken o kararın açık bıraktığı ya da yanlış sonuç veren noktalar çıktı. Bu kayıt onları toplar. Her madde bir testle sabitlenmiştir.

## Karar

### Akış ve uçlar

1. **`findings.changed` iletisi.** Bulgu denetimi taramadan yaklaşık 1 saniye sonra koşar. Arayüz `map.changed` gelince bulguları okursa eski hâli görür. Motor, denetim bulguları ve karneyi yazınca akışa `{ type: 'findings.changed', projectId }` gönderir. Arayüz bunu alınca bulguları, karneyi, mercekleri ve öğe ayrıntısını yeniden okur. docs/18 §5'e eklendi.
2. **Proje genelindeki kimliğin belirsizliği.** `KR-T3:project` gibi bir kimlik iki projede birden bulunabilir. `dismiss` ve `reopen` uçları bu durumda `?project=` ister. Verilmezse `422 invalid-request` döner, `detail: project` olur. docs/18 §4'e eklendi.

### Kimlik izi (D-19)

3. **Sitenin tamamının altında durduğu önek.** Bazı çatılarda bütün site bir önekin altında durur (Next.js `basePath`). "Açık olması beklenen" sözcükleri bu önekte aranmaz, yalnız rotanın kendisinde aranır. Yoksa `basePath: '/docs'` olan bir projede her uç açık sayılır ve G-04 hiçbir şeyi göstermez. `openEndpoints` desenleri yine tam yola uyar.
4. **Listeler.**
   - Açık uç listesi karar 0025'teki gibidir; buna `favicon.ico` eklendi.
   - Kimlik izi taşımadığı bilinen ara katmanlar listesi karar 0025'tekinden geniştir. Eklenenler:
     - sıkıştırma: `compress`, `gzip`;
     - durağan dosya: `serveStatic`, `favicon`;
     - gövde okuma: `raw`, `text`;
     - oturum ve günlük: `session`, `logger`, `passport.initialize`, `passport.session`;
     - başlıklar: `secureHeaders`, `poweredBy`, `etag`, `timing`, `requestId`, `prettyJSON`;
     - yönlendirme: `trustedHost`, `httpsRedirect`.
     
     Bunlar isteği okur ya da süsler, kimseyi reddetmez.
   - Hız sınırlayıcı ve yükleme ara katmanları listede yoktur. Önlerinde duran uç `unsure` alır.
5. **Supabase işlevleri.** `supabase/functions/<ad>` uçlarının kimlik ayarı (JWT doğrulaması, koddaki denetim) okunmaz. Bu uçlar `auth: unsure` alır.
6. **Açık uç metoda ve yere bakar (denetimden sonra).** Karar 0025 yolun herhangi bir parçasına bakıyordu. Bu yüzden `DELETE /api/docs/{id}`, `POST /users/{id}/token` ve `/static/upload` hiç G-04 riski olmuyordu. Kural şöyle oldu:
   - `docs`, `redoc`, `openapi.json`, `health`, `healthz`, `static`, `favicon.ico` yalnız okuyan metotta (GET, HEAD, OPTIONS) açıktır. `ANY` okuyan metot sayılmaz.
   - `login`, `signin`, `register`, `signup`, `token`, ilk yol değişkeninden önceki son parça ise her metotta açıktır. `GET /auth/login/{provider}` açık sayılır. `/auth/login/callback` ve `/t/{tenant}/login` açık sayılmaz.
   - `webhook` ile başlayan parça her yerde ve her metotta açıktır.
   - `openEndpoints` desenleri tam yola, her metotta uyar.
7. **Çözülemeyen yönlendirici.** Bir `use()` çağrısının çocuğu çözülemiyorsa ve adında hem kimlik hem yönlendirici sözcüğü varsa (`authRouter`) kimlik izi sayılmaz. Bilinmeyen sayılır; altındaki uçlar `unsure` alır. Yönlendirici sözcükleri şunlardır: `router`, `route`, `routing`, `app`, `api`, `controller`, `endpoints`, `urls`, `views`, `blueprint`. `requireAuth` ve `authMiddleware` kimlik izi kalır.

### Güvenlik denetimleri

6. **G-01.**
   - Değişkenin adına bakan genel kurallar yalnız tırnak içindeki değişmez bir değer için sayılır. Yer tutucu, sayı ve okuma (`process.env.X`) sayılmaz. Böylece `max_tokens=1024` ve `apiKey: process.env.X` bulgu vermez; süzgeç onları yine maskeler. Ortam değişkeninin varsayılan değeri sayı değilse ve tırnak içindeyse sayılır (`os.getenv("KEY", "dev")`).
   - **Yer tutucu (denetimden sonra):** `secret`, `password`, `token` ve `here` yalnız değerin tamamıysa yer tutucudur. `your`, `example`, `placeholder`, `changeme`, `dummy`, `sample`, `replace`, `todo`, `fixme`, `insert`, `redacted`, `fake`, `test`, `gizli` değerin başındaysa ve ardından değerin sonu, boşluk ya da `- _ . : /` geliyorsa yer tutucudur. `***`, `...` ve `…` her yerde, `xxx` başta sayılır. Böylece `"supersecret123"` ve `"Password123!"` artık gizlenmez.
   - **Önekli anahtarlar her metin dosyasında (denetimden sonra):** Markdown, HTML, CSS, CSV, düz metin ve öteki dosyalarda (`.tf` dahil) yalnız öneki belli kurallar (`AKIA…`, `sk-ant-…`, `ghp_…`) çalışır. `docs/`, `doc/`, `documentation/`, örnek, test ve fikstür yollarında güven `unsure` olur. Kökteki README `certain` kalır.
7. **G-09 ve G-13 önlemleri.** Değer ortamdan okunuyorsa önlem sayılır. Ortamı okuyan ayarlardan geliyorsa ya da ortamı adlandıran bir değişkene bağlıysa da önlemdir: `get_settings().jwt_key`, `debug=APP_ENV == "development"`. Bu genişleme yalnız önlemi etkiler. Risk kuralı aynı kalır: değişmez sır ya da `debug=True`.
8. **G-12.** `md5` ya da `sha1` çağrısı ya parolayı adıyla anar ya da adı parola geçen bir fonksiyonun içindedir (`def hash_password`, `const hashPassword = …`). Her iki durumda da risktir ve kanıtı çağrı satırıdır.
9. **G-19.** Risk, sayfada yapılan model çağrısıdır (karar 0025). Kanıt, dosya bir model çağrısı yapıyorsa o çağrının satırıdır. Yapmıyorsa tarayıcıda çalıştığını söyleyen satırdır: `dangerouslyAllowBrowser` ya da istemci dosyasındaki SDK.
10. **G-15 önlemi.** Hız sınırının kanıtı, önce oturum açma uçlarından birinin kendi dosyasındaki sınırdır, yoksa çatının herhangi bir dosyasındaki.
11. **G-17.** Boyut denetimi için kendi adlı sınırlar da sayılır: `max_upload`, `max_file`, `max_bytes`, `maxbytes`. Bir dosyanın hangi ucunun yükleme aldığı bilinmez. Bu yüzden G-17 riski işleyici dosyası başına tektir ve uç sayısı taşımaz.
12. **Proje başına tek bulgu.** G-03 riski ve önlemi, G-12 (parola alanı var, özetleme kitaplığı yok) riski ve önlemi, ve G-15, G-16, G-17 önlemleri proje başına tektir.
13. **G-06.** PostgreSQL, manifest bağımlılığından ya da yalnız PostgreSQL'in kullandığı SQL sözcüklerinden tanınır. Satır güvenliği bilinmeyen her tablo (SQLite üzerindeki ORM tabloları dahil) mercekte "bakamadıklarım" altında sayılır.
14. **G-20.** `docker-compose` içinde bir değere yalnız yazılmış bir değer mi yoksa `${…}` mi olduğunu ayırmak için bakılır; değer saklanmaz.
14a. **Alıntıda sır kalmaz (denetimden sonra).** G-13'ün kanıtı koda yazılmış imza sırrının kendisidir; çekirdeğin süzgeci konumsal değişmezi ve PyJWT `key="…"` biçimini tanımıyordu. Sırrın sütun aralığı, alıntı kırpılmadan önce `«gizli»` ile örtülür. Sır tek değişmezli bir çağrıysa (`new TextEncoder().encode('…')`) değişmez örtülür. `issue()` her `params` değerini süzer ve denetim karakterlerinden arındırır. G-13'teki `options={"verify_signature": …}` artık o anahtarın kendi değerine bakar.

### Dış istek ve görev metni (denetimden sonra)

14b. **Yalnız sürüm biçimindeki sürüm sorulur.** Kilit dosyasından gelen "tam" sürüm bir git adresi, `file:` yolu ya da paket arşivi adresi olabilir. OSV'ye yalnız `^[0-9A-Za-z][0-9A-Za-z.+_~-]{0,63}$` biçimindeki sürüm gider. Ötekiler aralıklı sürümlerle birlikte sayılır ve sorulmaz. Python dönem sürümleri (`1!2.0`) de sorulmaz.
14c. **Başarısız sorgu da günde bir sayılır.** Sorgu zamanı istek gönderilmeden yazılır. Zaman aşımı, 5xx, boyut sınırı ya da biçim hatasında G-14 bu sefer "bakılmadı" sayılır: saklı G-14 bulguları olduğu gibi kalır ve önlem bulgusu çıkmaz.
14d. **Görev metnindeki değerler alıntıdır.** Projeden gelen her metin değeri ters tırnak içinde yazılır. Değerin kendi ters tırnakları ve satır sonları atılır. `endpoint` metot sözcüğüne ve yol karakterlerine indirilir. Sayılar motorun kendi hesabıdır, tırnaklanmaz. `app` adlı bir değer ürün adının yerine geçemez. Alıntı notu (`task.quoted`) ters tırnaklı değerleri de kapsar. Değeri olan ama kanıtı olmayan bulguda da görünür. U+2028, U+2029 ve U+0085 boşluğa çevrilir. Çekirdeğin `withoutControls` süzgeci U+2028 ve U+2029'u da boşluğa çevirir.
14e. **Yerel belirteci tutan ajan (TH-22).** Ayarı açmak ve bulgu kapatmak için ayrı bir belirteç yazılmadı. Ajan kullanıcıyla aynı haklarla çalışır ve belirteç dosyasını okuyabilir; docs/20 aynı kullanıcı adına çalışan yazılımı kapsam dışı sayar. Bunun yerine her değer değişikliği (`setting-changed`), kapatma (`finding-dismissed`) ve geri açma (`finding-reopened`) motor günlüğüne tek satır düşer. Satır gerekçe metnini taşımaz. Değişikliğin görünür ve geri alınır olması TH-22'nin önlemidir.
14f. **Kapatılmış bulgunun kanıtı kalkınca.** Bulgu `resolved` olur ve `dismissed` kaydını geçmiş olarak taşır. Kanıt dönerse bulgu açılır; `dismissed`, `resolved` ve `sent` taşımaz.

### Karne

15. **KR-Y3.** Karar 0025 "içe aktarma kenarı yok" ise ölçütün uygulanamayacağını söyler. Bu, haritada hiç `imports` kenarı olmaması demektir. Yalnız kütüphanelere içe aktaran bir dosya da "döngü yok" ile geçer.
16. **Kategori cümlesi.** Cümleyi arayüz, `score.*` iletilerinden kurar. Motor ayrı bir cümle alanı göndermez.

### Harita ve örnekler

17. **Çıkarım sürümü.** Uç dedektörlerinin çıkardığı bilgiler değişti (D-19 izleri, girdi şeması). `EXTRACT_VERSION` 2'ye çıktı. Saklanan eski çıkarımlar yeniden yapılır.
18. **İzlenen sahte `.env`.** `bad-app` G-02'yi göstermek için `.env` dosyasını git'te izler. Kök `.gitignore` bunun için tek bir `!samples/bad-app/.env` satırı taşır. Örneklerdeki bütün sırlar `SAHTE` sözcüğünü taşır ve gerçek anahtarın biçimine ve boyuna uymaz.

## Seçilmeyen seçenekler

- **Açık uç sözcüklerini her parçada, metoda bakmadan aramak (karar 0025'in ilk hâli):** yolunda `docs` ya da `token` geçen yazan uçlar hiç risk olmuyordu. Yerine madde 6 geldi. `/webhooks/stripe` açık kalır. `/auth/login/callback` artık risk görünebilir; bu, bir riski gizlemekten iyidir.
- **Ajana ayrı, yetkisi dar bir belirteç:** Ajan asıl belirteci dosyadan okuyabildiği için sınır kurmaz (madde 14e).
- **G-19'un kanıtını `dangerouslyAllowBrowser` satırında bırakmak:** Karar 0025 kuralı model çağrısı olarak tanımlar. Görev metni de çağrıyı sunucuya taşımayı ister.
- **`readsEnv` sözcüklerini genişletmek:** Aynı yardımcı, risk kararında da kullanılıyor (`literalSecret`). Genişletme ayrı bir yardımcıyla yalnız önlemlere uygulandı.

## Etkisi

- docs/18 §4 ve §5: `?project=` ve `findings.changed`.
- docs/11 §3.2: ek kuralların yeri olarak karar 0025 ve 0026.
- docs/20 §2: TH-22.
- docs/18 ve docs/20: arayüzdeki ad "Güvenlik açığı sorgusu" oldu.

## Enes'in onayı

Gerekmiyor. Maddeler karar 0025'in boşluklarını doldurur ya da bir güvenlik açığını gizleyen davranışı düzeltir (madde 3 ve 6). Hiçbiri bir riski gevşetmez.

Madde 14e kalan bir riski kabul eder: Yönlendirilmiş ajan güvenlik açığı sorgusunu açabilir ya da bulgu kapatabilir. Bu riskin kabulü DK2'de Enes'e sorulur.
