// The security checks' sentences (docs/11 §3, decision 0025): each rule's risk and safeguard
// titles, why they matter in the Simple voice, the task a finding turns into, and what the security
// lens says when a check could not look. Keys: `finding.<rule>.<kind>.title` and `.why`,
// `finding.<rule>.task.goal` and `.expected`, `finding.<rule>.notChecked`. The product name is never
// written here (use {app}); neither is any agent's name. A placeholder is one of the finding's own
// params: G-02 {path}; G-03 {count}, {names}; G-04 {endpoint}, {count}; G-06 {table}; G-12, G-15,
// G-16 {count}; G-14 {name}, {version}, {ids}, {count}, {date}.

export const findingsTr = {
  'finding.G-01.risk.title': 'Kaynak dosyada bir sır yazıyor',
  'finding.G-01.risk.why':
    'Bu satırda bir anahtar ya da parola açıkça yazılı. Kodu gören herkes onu da görür; depoya girdiyse geçmişte de kalır.',
  'finding.G-01.safeguard.title': 'Kaynak dosyalarda sır görmedim',
  'finding.G-01.safeguard.why': 'Baktığım kaynak dosyalarda açıkça yazılmış bir anahtar ya da parola yok.',
  'finding.G-01.task.goal':
    'Kanıttaki satırda yazan sırrı koddan çıkar; değeri ortam değişkeninden oku. Sır bir yere gittiyse onu iptal edip yenisini al.',
  'finding.G-01.task.expected':
    'Kaynakta sırrın kendisi yok; kod değeri ortamdan okuyor ve örnek ortam dosyasında yalnızca adı duruyor.',
  'finding.G-01.notChecked': 'Koda gömülü sırlar',

  'finding.G-02.risk.title': 'Sır dosyası depoda izleniyor: {path}',
  'finding.G-02.risk.why':
    'Bu dosya git tarafından izleniyor. İçindeki anahtarlar depoyu alan herkese gider ve dosyayı silsen bile geçmişte kalır.',
  'finding.G-02.safeguard.title': 'Sır dosyaları depo dışında',
  'finding.G-02.safeguard.why':
    '.gitignore ortam ve anahtar dosyalarını kapsıyor; depoda izlenen bir sır dosyası görmedim.',
  'finding.G-02.task.goal':
    '{path} dosyasını git izlemesinden çıkar, .gitignore dosyasına ekle ve içindeki anahtarları iptal edip yenile.',
  'finding.G-02.task.expected': 'Dosya artık git ile izlenmiyor, .gitignore onu kapsıyor ve eski anahtarlar geçersiz.',
  'finding.G-02.notChecked': 'Depodaki sır dosyaları',

  'finding.G-03.risk.title': 'Örnek ortam dosyası eksik',
  'finding.G-03.risk.why':
    'Kod {count} değişken okuyor ama örnek ortam dosyası onları anlatmıyor: {names}. Projeyi kuran kişi neyi tanımlaması gerektiğini bilemez.',
  'finding.G-03.safeguard.title': 'Örnek ortam dosyası tam',
  'finding.G-03.safeguard.why': 'Kodun okuduğu {count} değişkenin hepsi örnek ortam dosyasında adıyla yazıyor.',
  'finding.G-03.task.goal':
    'Örnek ortam dosyasına (.env.example) kodun okuduğu şu değişkenleri ekle: {names}. Değer yazma, yalnızca adı ve kısa bir açıklama.',
  'finding.G-03.task.expected': 'Kodun okuduğu her değişken örnek ortam dosyasında adıyla var; gerçek bir değer yok.',
  'finding.G-03.notChecked': 'Örnek ortam dosyası',

  'finding.G-04.risk.title': 'Kimlik sormayan uç nokta: {endpoint}',
  'finding.G-04.risk.why':
    'Bu uçta ya da üstündeki yönlendiricide oturum ya da yetki soran bir iz görmedim. Adresi bilen herkes çağırabilir; yazan bir uçsa veriyi değiştirebilir.',
  'finding.G-04.safeguard.title': 'Kimlik denetimi görülen uçlar',
  'finding.G-04.safeguard.why':
    '{count} uç nokta çağıranın kim olduğunu soruyor; izini işleyicide ya da yönlendiricide gördüm.',
  'finding.G-04.task.goal':
    '{endpoint} ucuna kimlik denetimi ekle: projede kullanılan oturum ya da yetki katmanını bu uca da bağla.',
  'finding.G-04.task.expected':
    'Oturum açmamış biri bu ucu çağırınca 401 ya da 403 alıyor; oturum açmış kullanıcı eskisi gibi kullanabiliyor.',
  'finding.G-04.notChecked': 'Uç noktaların kimlik denetimi',

  'finding.G-05.risk.title': 'SQL sorgusu değerlerle birleştiriliyor',
  'finding.G-05.risk.why':
    'Sorgu metni değişkenler eklenerek kuruluyor. Dışarıdan gelen bir değer sorgunun kendisini değiştirebilir ve veriyi okutabilir ya da sildirebilir.',
  'finding.G-05.safeguard.title': 'Parametreli sorgu kullanılıyor',
  'finding.G-05.safeguard.why': 'Sorgular değerleri ayrı parametre olarak veriyor; değer sorgu metnine karışmıyor.',
  'finding.G-05.task.goal':
    'Kanıttaki sorguyu parametreli yaz: değerleri metne ekleme, sürücünün yer tutucularıyla ayrı ver.',
  'finding.G-05.task.expected':
    'Sorgu metni sabit; değerler parametre olarak gidiyor ve tırnak içeren bir değer sorguyu bozmuyor.',
  'finding.G-05.notChecked': 'SQL birleştirme',

  'finding.G-06.risk.title': 'Satır güvenliği eksik: {table}',
  'finding.G-06.risk.why':
    'Bu tabloda satır güvenliği kapalı ya da hiç politika yok. Veritabanına doğrudan ulaşan biri kendisine ait olmayan satırları da okuyabilir.',
  'finding.G-06.safeguard.title': 'Satır güvenliği açık',
  'finding.G-06.safeguard.why': 'Bu tabloda satır güvenliği açık ve en az bir politika var.',
  'finding.G-06.task.goal':
    '{table} tablosunda satır güvenliğini aç ve kimin hangi satırları okuyup yazabileceğini söyleyen politikaları ekle.',
  'finding.G-06.task.expected':
    'Tabloda satır güvenliği açık; politikalar var ve başka bir kullanıcının satırları okunamıyor.',
  'finding.G-06.notChecked': 'Satır güvenliği',

  'finding.G-07.risk.title': 'Tarayıcıya giden bir sır',
  'finding.G-07.risk.why':
    'Adı sır gibi duran bir değişken tarayıcıya giden önekle okunuyor. Değeri sayfanın koduna gömülür ve siteyi açan herkes görebilir.',
  'finding.G-07.safeguard.title': 'Tarayıcıya giden bir sır görmedim',
  'finding.G-07.safeguard.why': 'Sır gibi duran değişkenler tarayıcıya giden önekle okunmuyor.',
  'finding.G-07.task.goal':
    'Bu sırrı tarayıcı kodundan çıkar: değeri yalnızca sunucuda oku, tarayıcı gereken işi sunucudaki bir uç üzerinden yapsın.',
  'finding.G-07.task.expected':
    'Değişkenin adında tarayıcı öneki yok, sayfanın kodunda değeri görünmüyor ve özellik sunucu üzerinden çalışıyor.',
  'finding.G-07.notChecked': 'Tarayıcıya giden sırlar',

  'finding.G-08.risk.title': 'CORS her siteye açık',
  'finding.G-08.risk.why':
    'Sunucu her adresten gelen tarayıcı isteğine izin veriyor. Kimlik bilgisiyle birlikteyse başka bir site, kullanıcının adına istek atabilir.',
  'finding.G-08.safeguard.title': 'CORS kısıtlı bir listeyle',
  'finding.G-08.safeguard.why': 'İzin verilen adresler tek tek yazılmış; her site istek atamıyor.',
  'finding.G-08.task.goal':
    'CORS ayarında yıldız yerine uygulamanın gerçekten kullandığı adresleri yaz; listeyi ortamdan okumak da olur.',
  'finding.G-08.task.expected':
    'Listede olmayan bir adresten gelen tarayıcı isteği reddediliyor; uygulamanın kendi adresleri çalışıyor.',
  'finding.G-08.notChecked': 'CORS ayarı',

  'finding.G-09.risk.title': 'Hata ayıklama kipi açık',
  'finding.G-09.risk.why':
    'Hata ayıklama ya da kaynak haritası sabit olarak açık. Yayında hata sayfası kodu, ayarları ve bazen sırları gösterir.',
  'finding.G-09.safeguard.title': 'Hata ayıklama ortama bağlı',
  'finding.G-09.safeguard.why': 'Hata ayıklama kipi ortamdan okunuyor; yayında kapalı tutulabilir.',
  'finding.G-09.task.goal':
    'Hata ayıklama kipini sabit açık bırakma: değeri ortamdan oku ve yayında kapalı olsun. Kaynak haritasını da yayında kapat.',
  'finding.G-09.task.expected':
    'Yayında hata ayıklama ve kaynak haritası kapalı; yerelde ortam değişkeniyle açılabiliyor.',
  'finding.G-09.notChecked': 'Hata ayıklama kipi',

  'finding.G-10.risk.title': 'Değerden kod ya da komut çalıştırılıyor',
  'finding.G-10.risk.why':
    'Bir değer kod ya da kabuk komutu olarak çalıştırılıyor, ya da güvenilmeyen veri açılıyor. Dışarıdan gelen bir değer sunucuda istediğini çalıştırabilir.',
  'finding.G-10.safeguard.title': 'Değerden çalıştırılan kod görmedim',
  'finding.G-10.safeguard.why': 'Değerlerden kod ya da kabuk komutu çalıştıran bir satır görmedim.',
  'finding.G-10.task.goal':
    'Kanıttaki satır bir değeri çalıştırmasın: eval ve exec yerine açık bir işlem kullan, komutu kabuksuz ve argüman listesiyle çalıştır, veriyi yalnız veri olarak açan yükleyiciyi seç (ör. yaml.safe_load).',
  'finding.G-10.task.expected':
    'Satır artık bir değeri kod ya da kabuk komutu olarak çalıştırmıyor; özellik eskisi gibi çalışıyor.',
  'finding.G-10.notChecked': 'Tehlikeli çalıştırma',

  'finding.G-11.risk.title': 'HTML değerden kaçışsız yazılıyor',
  'finding.G-11.risk.why':
    'Bir değer sayfaya HTML olarak, kaçış yapılmadan yazılıyor. Değer dışarıdan geliyorsa sayfaya başkasının betiği girebilir.',
  'finding.G-11.safeguard.title': 'Kaçışsız HTML görmedim',
  'finding.G-11.safeguard.why': 'Değerleri kaçışsız HTML olarak yazan bir yer görmedim.',
  'finding.G-11.task.goal':
    'Değeri düz metin olarak yaz; HTML gerçekten gerekiyorsa önce güvenilir bir temizleyiciden geçir.',
  'finding.G-11.task.expected':
    'Değer içindeki bir betik etiketi sayfada çalışmıyor, metin olarak görünüyor; sayfa eskisi gibi çiziliyor.',
  'finding.G-11.notChecked': 'Kaçışsız HTML',

  'finding.G-12.risk.title': 'Parolalar özetlenmeden saklanıyor olabilir',
  'finding.G-12.risk.why':
    'Saklanan bir parola alanı var ama parola özetleyen bir kitaplık görmedim, ya da parola hızlı bir özetle (md5, sha1) işleniyor. Veri sızarsa parolalar çözülebilir.',
  'finding.G-12.safeguard.title': 'Parola özetleyen bir kitaplık kullanılıyor',
  'finding.G-12.safeguard.why': 'Parolayı özetlemek için yapılmış bir kitaplık kullanılıyor ({count} yerde gördüm).',
  'finding.G-12.task.goal':
    'Parolaları bcrypt ya da argon2 gibi parola için yapılmış bir kitaplıkla özetleyip sakla; md5 ya da sha1 kullanma.',
  'finding.G-12.task.expected': 'Veritabanında parolanın kendisi yok, yalnızca özeti var; giriş eskisi gibi çalışıyor.',
  'finding.G-12.notChecked': 'Parola saklama',

  'finding.G-13.risk.title': 'Oturum belirteci imza sırrı kodda',
  'finding.G-13.risk.why':
    'Oturum belirteçlerini imzalayan sır kodda yazıyor ya da imza denetimi kapalı. Bu sırrı bilen ya da denetimi atlayan biri istediği kullanıcı gibi görünebilir.',
  'finding.G-13.safeguard.title': 'İmza sırrı ortamdan okunuyor',
  'finding.G-13.safeguard.why': 'Oturum belirteci imza sırrı kodda değil, ortamdan okunuyor.',
  'finding.G-13.task.goal':
    'İmza sırrını ortamdan oku ve yenisiyle değiştir; doğrulamada imza denetimini aç ve algoritmayı açıkça belirt.',
  'finding.G-13.task.expected':
    'Kodda sır yok; imzası tutmayan ya da algoritması none olan bir oturum belirteci reddediliyor.',
  'finding.G-13.notChecked': 'Oturum belirteci imza sırrı',

  'finding.G-14.risk.title': 'Bilinen açığı olan paket: {name} {version}',
  'finding.G-14.risk.why':
    'Bu sürüm için {count} bilinen açık kayıtlı ({ids}). Bu açıklar saldırıya kapı aralayabilir; düzeltilmiş bir sürüm çoğu zaman vardır.',
  'finding.G-14.safeguard.title': 'Sorulan paketlerde kayıtlı açık yok',
  'finding.G-14.safeguard.why': '{date} tarihinde sorulan {count} paket için kayıtlı bir açık yoktu.',
  'finding.G-14.task.goal':
    '{name} paketini {version} sürümünden açığı kapatan bir sürüme yükselt ({ids}) ve kilit dosyasını güncelle.',
  'finding.G-14.task.expected': 'Paket açığı kapatan sürümde, kilit dosyası güncel ve testler geçiyor.',
  'finding.G-14.notChecked': 'Bağımlılık açıkları',

  'finding.G-15.risk.title': 'Giriş uçlarında hız sınırı yok',
  'finding.G-15.risk.why':
    'Giriş, kayıt ya da parola sıfırlama yapan {count} uçta istek sayısını sınırlayan bir iz görmedim. Biri parolaları durmadan deneyebilir.',
  'finding.G-15.safeguard.title': 'Hız sınırlayan bir kitaplık ya da ara katman var',
  'finding.G-15.safeguard.why':
    'İstek sayısını sınırlayan bir kitaplık ya da ara katman görüyorum; {count} giriş ucu var.',
  'finding.G-15.task.goal':
    'Giriş, kayıt ve parola sıfırlama uçlarına hız sınırı ekle: aynı yerden kısa sürede gelen çok sayıda isteği geri çevir.',
  'finding.G-15.task.expected': 'Bu uçlara kısa sürede çok istek gelince 429 dönüyor; normal kullanım etkilenmiyor.',
  'finding.G-15.notChecked': 'Hız sınırı',

  'finding.G-16.risk.title': 'Gelen veri doğrulanmıyor',
  'finding.G-16.risk.why':
    'Veri yazan {count} uçta gelen veriyi bir şemayla denetleyen bir iz görmedim. Beklenmeyen alanlar ya da türler doğrudan koda ve veritabanına gidebilir.',
  'finding.G-16.safeguard.title': 'Gelen veri şemayla doğrulanıyor',
  'finding.G-16.safeguard.why': 'Veri yazan {count} uç, gelen veriyi bir şemayla denetliyor.',
  'finding.G-16.task.goal':
    'Bu dosyadaki veri yazan uçlara gelen veri için bir şema ekle (projede ne kullanılıyorsa: pydantic, zod, joi ya da benzeri).',
  'finding.G-16.task.expected':
    'Şemaya uymayan bir istek 400 ya da 422 ile geri dönüyor; doğru istek eskisi gibi çalışıyor.',
  'finding.G-16.notChecked': 'Girdi doğrulama',

  'finding.G-17.risk.title': 'Yüklenen dosya denetlenmiyor',
  'finding.G-17.risk.why':
    'Bu dosyadaki uçlar dosya kabul ediyor ama boyut ya da dosya türü denetimi izi görmedim. Çok büyük ya da beklenmeyen türde bir dosya sunucuyu yorabilir ya da zarar verebilir.',
  'finding.G-17.safeguard.title': 'Yüklemeler denetleniyor',
  'finding.G-17.safeguard.why': 'Dosya yüklemelerinde hem boyut hem dosya türü denetimi görüyorum.',
  'finding.G-17.task.goal':
    'Bu dosyadaki yükleme uçlarına en büyük dosya boyutu ve izin verilen türlerin listesini ekle.',
  'finding.G-17.task.expected':
    'Sınırı aşan ya da listede olmayan türdeki bir dosya reddediliyor; izin verilen dosya yükleniyor.',
  'finding.G-17.notChecked': 'Dosya yükleme',

  'finding.G-18.risk.title': 'Sertifika denetlenmiyor ya da çerez korumasız',
  'finding.G-18.risk.why':
    'Bağlantı sertifikası denetlenmiyor ya da oturum çerezi korumasız. Araya giren biri trafiği okuyabilir ya da oturumu çalabilir.',
  'finding.G-18.safeguard.title': 'Sertifika denetimi ve çerez bayrakları yerinde',
  'finding.G-18.safeguard.why': 'Sertifika denetimi açık ve çerezler httpOnly ve secure bayraklarıyla yazılıyor.',
  'finding.G-18.task.goal':
    'Sertifika denetimini aç; oturum çerezlerine httpOnly, secure ve sameSite bayraklarını ekle.',
  'finding.G-18.task.expected':
    'İstekler sertifikayı denetliyor ve oturum çerezi yalnızca HTTPS bağlantısında, betiklere görünmeden gidiyor.',
  'finding.G-18.notChecked': 'Sertifika denetimi ve çerez bayrakları',

  'finding.G-19.risk.title': 'Model katmanında açık',
  'finding.G-19.risk.why':
    'Kullanıcı girdisi sistem istemine karışıyor, model çıktısı SQL, kod ya da kabuğa gidiyor ya da model anahtarı tarayıcıda. Biri modeli kendi istediğini yaptırmaya zorlayabilir.',
  'finding.G-19.safeguard.title': 'Model anahtarı sunucuda',
  'finding.G-19.safeguard.why': 'Model çağrıları sunucudan yapılıyor; anahtar tarayıcıya gitmiyor.',
  'finding.G-19.task.goal':
    'Model katmanını ayır: kullanıcı girdisini sistem isteminden ayrı ver, model çıktısını çalıştırmadan önce denetle, model çağrısını sunucuya taşı.',
  'finding.G-19.task.expected':
    'Sistem istemi sabit, model çıktısı doğrudan çalıştırılmıyor ve anahtar tarayıcıda görünmüyor.',
  'finding.G-19.notChecked': 'Model katmanı',

  'finding.G-20.risk.title': 'Konteyner ayarında risk',
  'finding.G-20.risk.why':
    'Konteyner kök kullanıcıyla çalışıyor, ya da bir sır ENV, ARG veya compose dosyasında açıkça yazılı. Sır imajda kalır; kökte çalışan bir açık daha çok zarar verir.',
  'finding.G-20.safeguard.title': 'Konteyner kök olmayan kullanıcıyla',
  'finding.G-20.safeguard.why': 'Dockerfile son aşamada kök olmayan kullanıcıya geçiyor.',
  'finding.G-20.task.goal':
    'Dockerfile son aşamasına kök olmayan bir USER ekle; sırları ENV, ARG ve compose dosyasından çıkarıp çalışırken ortamdan ver.',
  'finding.G-20.task.expected':
    'Konteyner kök olmayan kullanıcıyla çalışıyor; imajda ve compose dosyasında sır değeri yok.',
  'finding.G-20.notChecked': 'Konteyner ve dağıtım',
} as const;

export const findingsEn: Record<keyof typeof findingsTr, string> = {
  'finding.G-01.risk.title': 'A secret is written in a source file',
  'finding.G-01.risk.why':
    'This line holds a key or a password in plain text. Anyone who sees the code sees it too, and once committed it stays in the history.',
  'finding.G-01.safeguard.title': 'No secrets in the source files',
  'finding.G-01.safeguard.why': 'The source files I looked at hold no key or password written out in plain text.',
  'finding.G-01.task.goal':
    'Take the secret on the evidence line out of the code and read it from an environment variable. If it went anywhere, revoke it and get a new one.',
  'finding.G-01.task.expected':
    'The secret itself is gone from the source; the code reads it from the environment and the example env file holds only its name.',
  'finding.G-01.notChecked': 'Secrets written in code',

  'finding.G-02.risk.title': 'A secrets file is tracked in the repository: {path}',
  'finding.G-02.risk.why':
    'Git tracks this file. The keys in it go to everyone who gets the repository, and they stay in the history even if you delete the file.',
  'finding.G-02.safeguard.title': 'Secrets files stay out of the repository',
  'finding.G-02.safeguard.why':
    '.gitignore covers the env and key files; I saw no secrets file tracked in the repository.',
  'finding.G-02.task.goal':
    'Stop tracking {path} in git, add it to .gitignore, and revoke and replace the keys it holds.',
  'finding.G-02.task.expected': 'Git no longer tracks the file, .gitignore covers it and the old keys no longer work.',
  'finding.G-02.notChecked': 'Secrets files in the repository',

  'finding.G-03.risk.title': 'The example env file is incomplete',
  'finding.G-03.risk.why':
    'The code reads {count} variables the example env file does not describe: {names}. Someone setting up the project cannot tell what to define.',
  'finding.G-03.safeguard.title': 'The example env file is complete',
  'finding.G-03.safeguard.why': 'All {count} variables the code reads are named in the example env file.',
  'finding.G-03.task.goal':
    'Add these variables the code reads to the example env file (.env.example): {names}. No values, only the name and a short note.',
  'finding.G-03.task.expected':
    'Every variable the code reads is named in the example env file; it holds no real value.',
  'finding.G-03.notChecked': 'The example env file',

  'finding.G-04.risk.title': 'An endpoint that asks nobody to sign in: {endpoint}',
  'finding.G-04.risk.why':
    'I saw nothing on this endpoint or the routers above it that asks for a session or a permission. Anyone who knows the address can call it; if it writes, they can change data.',
  'finding.G-04.safeguard.title': 'Endpoints that check who calls',
  'finding.G-04.safeguard.why': '{count} endpoints ask who is calling; I saw the check on the handler or the router.',
  'finding.G-04.task.goal':
    'Add a sign-in check to {endpoint}: put the session or permission layer the project already uses in front of it.',
  'finding.G-04.task.expected':
    'Someone who is not signed in gets 401 or 403 from this endpoint; a signed-in user can use it as before.',
  'finding.G-04.notChecked': 'Sign-in checks on endpoints',

  'finding.G-05.risk.title': 'A SQL query is built from values',
  'finding.G-05.risk.why':
    'The query text is put together with variables. A value from outside can change the query itself and read or delete data.',
  'finding.G-05.safeguard.title': 'Parameterised queries are used',
  'finding.G-05.safeguard.why': 'Queries pass values as separate parameters; no value is mixed into the query text.',
  'finding.G-05.task.goal':
    "Rewrite the query on the evidence line with parameters: do not add values to the text, pass them through the driver's placeholders.",
  'finding.G-05.task.expected':
    'The query text is fixed, values go as parameters and a value with a quote in it does not break the query.',
  'finding.G-05.notChecked': 'SQL built from values',

  'finding.G-06.risk.title': 'Row level security is missing: {table}',
  'finding.G-06.risk.why':
    'Row level security is off on this table, or it has no policy. Someone who reaches the database directly can read rows that are not theirs.',
  'finding.G-06.safeguard.title': 'Row level security is on',
  'finding.G-06.safeguard.why': 'Row level security is on for this table and it has at least one policy.',
  'finding.G-06.task.goal':
    'Turn on row level security for {table} and add policies that say who may read and write which rows.',
  'finding.G-06.task.expected':
    "Row level security is on, the table has policies and another user's rows cannot be read.",
  'finding.G-06.notChecked': 'Row level security',

  'finding.G-07.risk.title': 'A secret goes to the browser',
  'finding.G-07.risk.why':
    'A variable whose name reads like a secret is read with a prefix that ships it to the browser. Its value ends up in the page code for anyone who opens the site.',
  'finding.G-07.safeguard.title': 'No secret seen going to the browser',
  'finding.G-07.safeguard.why': 'No variable that reads like a secret is read with a browser prefix.',
  'finding.G-07.task.goal':
    'Take this secret out of the browser code: read it only on the server and let the browser do the work through a server endpoint.',
  'finding.G-07.task.expected':
    "The variable's name has no browser prefix, its value is not in the page code and the feature works through the server.",
  'finding.G-07.notChecked': 'Secrets sent to the browser',

  'finding.G-08.risk.title': 'CORS is open to every site',
  'finding.G-08.risk.why':
    'The server accepts browser requests from any address. With credentials allowed, another site can send requests in your user’s name.',
  'finding.G-08.safeguard.title': 'CORS uses a restricted list',
  'finding.G-08.safeguard.why': 'The allowed addresses are written one by one; not every site can send requests.',
  'finding.G-08.task.goal':
    'In the CORS setting, replace the star with the addresses the app really uses; reading the list from the environment is fine too.',
  'finding.G-08.task.expected':
    "A browser request from an address not on the list is refused; the app's own addresses keep working.",
  'finding.G-08.notChecked': 'The CORS setting',

  'finding.G-09.risk.title': 'Debug mode is on',
  'finding.G-09.risk.why':
    'Debug mode or a source map is switched on in the code. In production the error page shows code, settings and sometimes secrets.',
  'finding.G-09.safeguard.title': 'Debug mode follows the environment',
  'finding.G-09.safeguard.why': 'Debug mode is read from the environment, so it can stay off in production.',
  'finding.G-09.task.goal':
    'Do not leave debug mode on in the code: read it from the environment and keep it off in production. Turn off source maps in production too.',
  'finding.G-09.task.expected':
    'Debug mode and source maps are off in production; an environment variable turns them on locally.',
  'finding.G-09.notChecked': 'Debug mode',

  'finding.G-10.risk.title': 'Code or a command is run from a value',
  'finding.G-10.risk.why':
    'A value is run as code or as a shell command, or untrusted data is unpacked. A value from outside could run whatever it wants on the server.',
  'finding.G-10.safeguard.title': 'No code run from values seen',
  'finding.G-10.safeguard.why': 'I saw no line that runs a value as code or as a shell command.',
  'finding.G-10.task.goal':
    'Make the evidence line stop running a value: use an explicit operation instead of eval or exec, run commands without a shell and with an argument list, pick the loader that reads data only as data (such as yaml.safe_load).',
  'finding.G-10.task.expected':
    'The line no longer runs a value as code or as a shell command; the feature works as before.',
  'finding.G-10.notChecked': 'Running code from values',

  'finding.G-11.risk.title': 'HTML is written from a value without escaping',
  'finding.G-11.risk.why':
    "A value goes into the page as HTML without escaping. If it comes from outside, someone else's script can get into the page.",
  'finding.G-11.safeguard.title': 'No unescaped HTML seen',
  'finding.G-11.safeguard.why': 'I saw no place that writes values into the page as unescaped HTML.',
  'finding.G-11.task.goal':
    'Write the value as plain text; if it really must be HTML, pass it through a trusted sanitiser first.',
  'finding.G-11.task.expected':
    'A script tag inside the value does not run, it shows as text; the page draws as before.',
  'finding.G-11.notChecked': 'Unescaped HTML',

  'finding.G-12.risk.title': 'Passwords may be stored without hashing',
  'finding.G-12.risk.why':
    'There is a stored password field but I saw no library made to hash passwords, or a password goes through a fast digest (md5, sha1). If the data leaks, the passwords can be recovered.',
  'finding.G-12.safeguard.title': 'A password hashing library is in use',
  'finding.G-12.safeguard.why': 'A library made for hashing passwords is in use (I saw it in {count} places).',
  'finding.G-12.task.goal':
    'Hash passwords with a library made for passwords, such as bcrypt or argon2, before storing them; do not use md5 or sha1.',
  'finding.G-12.task.expected':
    'The database holds only the hash, never the password itself; signing in works as before.',
  'finding.G-12.notChecked': 'Storing passwords',

  'finding.G-13.risk.title': 'The session token signing secret is in the code',
  'finding.G-13.risk.why':
    'The secret that signs session tokens is written in the code, or signature checks are off. Whoever knows it, or skips the check, can pose as any user.',
  'finding.G-13.safeguard.title': 'The signing secret comes from the environment',
  'finding.G-13.safeguard.why':
    'The session token signing secret is read from the environment, not written in the code.',
  'finding.G-13.task.goal':
    'Read the signing secret from the environment and replace it with a new one; turn on signature checks and name the algorithm explicitly.',
  'finding.G-13.task.expected':
    'No secret in the code; a session token with a wrong signature or the none algorithm is refused.',
  'finding.G-13.notChecked': 'The session token signing secret',

  'finding.G-14.risk.title': 'A package with a known vulnerability: {name} {version}',
  'finding.G-14.risk.why':
    'This version has {count} known vulnerabilities on record ({ids}). Such a flaw can open the door to an attack; a fixed version usually exists.',
  'finding.G-14.safeguard.title': 'No vulnerability on record for the packages asked about',
  'finding.G-14.safeguard.why': 'On {date}, none of the {count} packages asked about had a vulnerability on record.',
  'finding.G-14.task.goal':
    'Upgrade {name} from {version} to a version that fixes the vulnerability ({ids}) and update the lock file.',
  'finding.G-14.task.expected': 'The package is on a fixed version, the lock file is current and the tests pass.',
  'finding.G-14.notChecked': 'Vulnerable dependencies',

  'finding.G-15.risk.title': 'No rate limit on the sign-in endpoints',
  'finding.G-15.risk.why':
    'I saw nothing that limits how many requests reach the {count} sign-in, sign-up or password reset endpoints. Someone can keep guessing passwords.',
  'finding.G-15.safeguard.title': 'A rate-limiting library or middleware is present',
  'finding.G-15.safeguard.why':
    'I see a library or middleware that limits requests; there are {count} sign-in endpoints.',
  'finding.G-15.task.goal':
    'Add a rate limit to the sign-in, sign-up and password reset endpoints: refuse many requests from one place in a short time.',
  'finding.G-15.task.expected':
    'Too many requests in a short time get 429 from these endpoints; normal use is not affected.',
  'finding.G-15.notChecked': 'Rate limits',

  'finding.G-16.risk.title': 'Incoming data is not validated',
  'finding.G-16.risk.why':
    'I saw no schema checking the data that reaches the {count} endpoints that write. Unexpected fields or types can go straight into the code and the database.',
  'finding.G-16.safeguard.title': 'Incoming data is checked by a schema',
  'finding.G-16.safeguard.why': '{count} endpoints that write check the incoming data with a schema.',
  'finding.G-16.task.goal':
    "Add a schema for the incoming data to this file's endpoints that write (whatever the project uses: pydantic, zod, joi or similar).",
  'finding.G-16.task.expected':
    'A request that does not match the schema gets 400 or 422; a correct request works as before.',
  'finding.G-16.notChecked': 'Input validation',

  'finding.G-17.risk.title': 'Uploaded files are not checked',
  'finding.G-17.risk.why':
    'The endpoints in this file take files, but I saw no check of their size or file type. A huge file or an unexpected type can wear out the server or harm it.',
  'finding.G-17.safeguard.title': 'Uploads are checked',
  'finding.G-17.safeguard.why': 'I see checks of both the size and the file type of uploads.',
  'finding.G-17.task.goal':
    "Add a largest allowed file size and a list of allowed types to this file's upload endpoints.",
  'finding.G-17.task.expected':
    'A file over the limit or of a type not on the list is refused; an allowed file uploads.',
  'finding.G-17.notChecked': 'File uploads',

  'finding.G-18.risk.title': 'The certificate is not checked or a cookie is unprotected',
  'finding.G-18.risk.why':
    "The connection's certificate is not checked, or the session cookie is unprotected. Someone in between can read the traffic or steal the session.",
  'finding.G-18.safeguard.title': 'Certificate checks and cookie flags in place',
  'finding.G-18.safeguard.why': 'Certificate checks are on and cookies are written with the httpOnly and secure flags.',
  'finding.G-18.task.goal':
    'Turn certificate checks on; add the httpOnly, secure and sameSite flags to session cookies.',
  'finding.G-18.task.expected':
    'Requests check the certificate, and the session cookie travels only over HTTPS, hidden from scripts.',
  'finding.G-18.notChecked': 'Certificate checks and cookie flags',

  'finding.G-19.risk.title': 'A weak spot in the model layer',
  'finding.G-19.risk.why':
    "User input is mixed into the system prompt, the model's output goes to SQL, code or a shell, or the model key is in the browser. Someone can push the model to do what they want.",
  'finding.G-19.safeguard.title': 'The model key stays on the server',
  'finding.G-19.safeguard.why': 'Model calls are made from the server; the key does not reach the browser.',
  'finding.G-19.task.goal':
    "Separate the model layer: pass user input apart from the system prompt, check the model's output before running it, move the model call to the server.",
  'finding.G-19.task.expected':
    "The system prompt is fixed, the model's output is not run directly and the key does not show in the browser.",
  'finding.G-19.notChecked': 'The model layer',

  'finding.G-20.risk.title': 'A risk in the container setup',
  'finding.G-20.risk.why':
    'The container runs as the root user, or a secret is written in ENV, ARG or a compose file. The secret stays in the container image, and a flaw does more harm as root.',
  'finding.G-20.safeguard.title': 'The container runs as a non-root user',
  'finding.G-20.safeguard.why': 'The last stage of the Dockerfile switches to a user other than root.',
  'finding.G-20.task.goal':
    'Add a non-root USER to the last stage of the Dockerfile; take secrets out of ENV, ARG and the compose file and pass them in at run time.',
  'finding.G-20.task.expected':
    'The container runs as a non-root user; neither the image nor the compose file holds a secret value.',
  'finding.G-20.notChecked': 'Containers and deployment',
};
