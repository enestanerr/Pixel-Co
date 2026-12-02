// Glossary for the simple voice (docs/08 §6): one sentence per technical word, at most 160
// characters, saying what the thing does rather than what it is like.

export const glossaryTr = {
  'glossary.dependency': 'Bağımlılık: projenin çalışmak için kullandığı, başkasının yazdığı kod paketi.',
  'glossary.library': 'Kütüphane: hazır işlevler sunan, projeye eklenen kod paketi.',
  'glossary.migration': 'Göç: veritabanının yapısını değiştiren, sırayla çalışan adım.',
  'glossary.table': 'Tablo: veritabanında aynı türden kayıtları satır satır tutan yapı.',
  'glossary.endpoint': 'Uç nokta: sunucunun belirli bir adreste karşıladığı tek istek türü.',
  'glossary.api': 'API: programların birbirine istek gönderip cevap aldığı tanımlı yollar.',
  'glossary.server': 'Sunucu: istekleri karşılayıp cevap veren, sürekli çalışan program.',
  'glossary.client': 'İstemci: sunucuya istek gönderen program; örneğin tarayıcıdaki sayfa.',
  'glossary.build': 'Derleme: kaynak kodu çalıştırılabilir ya da yayımlanabilir hâle getirme.',
  'glossary.test': 'Test: kodun beklenen sonucu verip vermediğini kendiliğinden denetleyen kod.',
  'glossary.commit': 'Commit: değişikliklerin bir açıklamayla birlikte geçmişe kaydedilmiş hâli.',
  'glossary.branch': 'Dal: ana çizgiyi bozmadan değişiklik yapılan ayrı geçmiş çizgisi.',
  'glossary.repository': 'Depo: projenin dosyalarını ve bütün değişiklik geçmişini tutan klasör.',
  'glossary.envVar': 'Ortam değişkeni: programa dışarıdan verilen ad ve değer; anahtarlar çoğu zaman böyle verilir.',
  'glossary.token': 'Belirteç: modelin metni işlerken saydığı küçük parça; kullanım ve ücret belirteçle ölçülür.',
  'glossary.contextWindow': 'Bağlam penceresi: modelin bir anda aklında tutabildiği en çok metin.',
  'glossary.cache': 'Önbellek: daha önce işlenmiş metnin yeniden işlenmeden kullanılan kopyası; daha ucuza gelir.',
  'glossary.subagent': 'Alt ajan: ana ajanın bir işi devretmek için başlattığı yardımcı ajan.',
  'glossary.hook': 'Kanca: ajan bir şey yaptığında haber veren ayar; canlı izleme bununla çalışır.',
  'glossary.mcp': 'MCP: ajana ek araçlar bağlamanın ortak yolu.',
  'glossary.container':
    'Konteyner: bir uygulamayı gerekenleriyle birlikte, bilgisayarın geri kalanından yalıtılmış çalıştıran paket.',
  'glossary.rowSecurity':
    'Satır güvenliği: veritabanında her kullanıcının yalnız kendi satırlarını görmesini sağlayan kural.',
  'glossary.authentication': 'Kimlik doğrulama: kullanıcının gerçekten o kişi olduğunu denetleme.',
  'glossary.authorization': 'Yetkilendirme: kimliği bilinen kullanıcının neye erişebileceğini belirleme.',
  'glossary.cors': 'CORS: tarayıcıda hangi sitelerin bu sunucuya istek gönderebileceğini belirleyen kural.',
  'glossary.secret': 'Sır: parola ya da anahtar gibi başkasının görmemesi gereken değer.',
  'glossary.vulnerability': 'Bağımlılık açığı: kullanılan bir pakette bilinen ve kötüye kullanılabilecek hata.',
  'glossary.rollback': 'Göç geri alma: veritabanında yapılmış bir yapı değişikliğini tersine çeviren adım.',
  'glossary.formatter': 'Biçimlendirici: kodu tek bir yazım düzenine sokan araç.',
  'glossary.typecheck': 'Tür denetimi: kodu çalıştırmadan, değerlerin doğru türde kullanılıp kullanılmadığına bakma.',
  'glossary.linter': 'Denetleyici: kodda sık yapılan hataları ve kötü kalıpları arayan araç.',
  'glossary.frontend': 'Ön yüz: kullanıcının tarayıcıda ya da ekranda gördüğü kısım.',
  'glossary.backend': 'Arka yüz: kullanıcının görmediği, verileri işleyip saklayan sunucu kısmı.',
  'glossary.database': 'Veritabanı: uygulamanın verilerini düzenli biçimde saklayan sistem.',
  'glossary.schema': 'Şema: verinin hangi alanlardan oluştuğunu ve bu alanların türünü tanımlayan yapı.',
  'glossary.deploy': 'Yayına alma: uygulamanın yeni hâlini kullanıcıların eriştiği yere koyma.',
  'glossary.ci': 'Sürekli tümleştirme: her değişiklikte testleri ve denetimleri kendiliğinden çalıştıran düzen.',
  'glossary.prompt': 'İstek: ajana yazdığın talimat ya da soru.',
  'glossary.model': 'Model: metni okuyup cevap üreten yapay zekâ.',
  'glossary.compaction': 'Özetleme: bağlam dolunca konuşmanın kısaltılması; bazı ayrıntılar unutulabilir.',
  'glossary.rateLimit': 'Kullanım sınırı: belli bir sürede kullanılabilecek en çok model kullanımı.',
  'glossary.permission':
    'İzin: ajanın bir komutu çalıştırmadan ya da bir dosyayı değiştirmeden önce senden istediği onay.',
  'glossary.port': 'Port: bir programın bilgisayarda istekleri dinlediği numaralı kapı.',
  'glossary.localhost': 'Yerel adres: yalnız bu bilgisayardan ulaşılabilen adres (127.0.0.1).',
  'glossary.git': 'Git: dosyalardaki değişikliklerin geçmişini tutan araç.',
  'glossary.telemetry':
    'Kullanım ölçümü: ajanın harcadığı belirteç ve süre gibi sayıları bildirmesi; bu veri bu bilgisayarda kalır.',
  'glossary.exitCode': 'Çıkış kodu: bir komutun bitince bildirdiği sayı; 0 başarı, başka bir sayı hata demektir.',
  'glossary.script': 'Betik: adımları önceden yazılmış, tek komutla çalışan iş listesi.',
  'glossary.statusLine':
    'Durum satırı: ajan penceresinin altındaki bilgi satırı; bağlam doluluğu ve kullanım sınırları buradan okunur.',
  'glossary.turn': 'Tur: senin bir isteğinle başlayıp ajanın cevabıyla biten iş parçası.',
  'glossary.sessionToken':
    'Oturum belirteci: giriş yapan kullanıcıya verilen, sunucunun imzaladığı ve sonraki isteklerde kim olduğunu gösteren değer.',
  'glossary.systemPrompt':
    'Sistem istemi: uygulamanın her istekte modele verdiği, modelin nasıl davranacağını söyleyen sabit talimat.',
  'glossary.sourceMap':
    'Kaynak haritası: yayındaki sıkıştırılmış kodu okunur kaynak koduna bağlayan dosya; yayında açıksa kaynak kod görünür.',
  'glossary.middleware':
    'Ara katman: her istek işlenmeden önce ya da sonra araya giren kod; sınır ve denetim gibi işler çoğu zaman burada yapılır.',
  'glossary.rootUser': 'Kök kullanıcı: bir sistemde her şeyi yapmaya yetkisi olan yönetici hesabı (root).',
  'glossary.image':
    'İmaj: konteynerin çalıştığı, uygulamayı ve gereken her şeyi tutan paket; içine yazılan her şey onu alan herkese gider.',
} as const satisfies Record<string, string>;

export const glossaryEn: Record<keyof typeof glossaryTr, string> = {
  'glossary.dependency': 'Dependency: a package of code written by others that the project needs to run.',
  'glossary.library': 'Library: a package of ready-made functions added to a project.',
  'glossary.migration': 'Migration: a step, run in order, that changes the structure of the database.',
  'glossary.table': 'Table: the part of a database that holds records of one kind, row by row.',
  'glossary.endpoint': 'Endpoint: one kind of request a server answers at a given address.',
  'glossary.api': 'API: the defined ways programs send requests to each other and get answers.',
  'glossary.server': 'Server: a program that keeps running and answers requests.',
  'glossary.client': 'Client: a program that sends requests to a server, such as a page in the browser.',
  'glossary.build': 'Build: turning source code into something that can run or be published.',
  'glossary.test': 'Test: code that checks automatically whether other code gives the expected result.',
  'glossary.commit': 'Commit: a set of changes saved to history with a description.',
  'glossary.branch': 'Branch: a separate line of history where changes are made without touching the main one.',
  'glossary.repository': 'Repository: the folder that holds the project files and their whole change history.',
  'glossary.envVar':
    'Environment variable: a name and value given to a program from outside; keys are often passed this way.',
  'glossary.token':
    'Token: a small piece of text the model counts while working; usage and cost are measured in tokens.',
  'glossary.contextWindow': 'Context window: the most text the model can keep in mind at once.',
  'glossary.cache':
    'Cache: a stored copy of text already processed, reused without processing it again; it costs less.',
  'glossary.subagent': 'Subagent: a helper agent the main agent starts to hand off a piece of work.',
  'glossary.hook': 'Hook: a setting that reports each time the agent does something; live watching works through it.',
  'glossary.mcp': 'MCP: the common way to connect extra tools to an agent.',
  'glossary.container':
    'Container: a package that runs an application with everything it needs, isolated from the rest of the computer.',
  'glossary.rowSecurity': 'Row-level security: a database rule that lets each user see only their own rows.',
  'glossary.authentication': 'Authentication: checking that a user really is who they claim to be.',
  'glossary.authorization': 'Authorization: deciding what a known user is allowed to access.',
  'glossary.cors': 'CORS: the rule that decides which websites may send requests to this server from a browser.',
  'glossary.secret': 'Secret: a value such as a password or a key that others must not see.',
  'glossary.vulnerability': 'Dependency vulnerability: a known flaw in a package in use that could be abused.',
  'glossary.rollback': 'Migration rollback: a step that reverses a change made to the database structure.',
  'glossary.formatter': 'Formatter: a tool that rewrites code into one consistent layout.',
  'glossary.typecheck': 'Type check: checking, without running the code, that values are used with the right types.',
  'glossary.linter': 'Linter: a tool that looks for common mistakes and bad patterns in code.',
  'glossary.frontend': 'Frontend: the part the user sees in the browser or on screen.',
  'glossary.backend': 'Backend: the server side the user does not see, which processes and stores data.',
  'glossary.database': 'Database: the system that stores the application data in an organized way.',
  'glossary.schema': 'Schema: the definition of which fields data has and what type each field is.',
  'glossary.deploy': 'Deploy: putting a new version of the app where its users can reach it.',
  'glossary.ci': 'Continuous integration: a setup that runs tests and checks automatically on every change.',
  'glossary.prompt': 'Prompt: the instruction or question you write to the agent.',
  'glossary.model': 'Model: the AI that reads text and produces answers.',
  'glossary.compaction': 'Compaction: shortening the conversation when the context fills up; some details may be lost.',
  'glossary.rateLimit': 'Usage limit: the most model use allowed within a set period.',
  'glossary.permission': 'Permission: the approval the agent asks you for before running a command or changing a file.',
  'glossary.port': 'Port: the numbered door on which a program listens for requests on a computer.',
  'glossary.localhost': 'Local address: an address reachable only from this computer (127.0.0.1).',
  'glossary.git': 'Git: the tool that keeps the history of changes to files.',
  'glossary.telemetry':
    'Usage data: the agent reporting numbers such as tokens and time; here the data stays on this computer.',
  'glossary.exitCode':
    'Exit code: the number a command reports when it ends; 0 means success, any other number an error.',
  'glossary.script': 'Script: a list of steps written in advance and run with one command.',
  'glossary.statusLine':
    "Status line: the line of facts under the agent's window; context use and usage limits are read from it.",
  'glossary.turn': "Turn: a piece of work that starts with your request and ends with the agent's answer.",
  'glossary.sessionToken':
    'Session token: a value the server signs and gives a signed-in user, which shows who they are on later requests.',
  'glossary.systemPrompt':
    'System prompt: the fixed instruction an app gives the model with every request, saying how the model should behave.',
  'glossary.sourceMap':
    'Source map: a file that links the shipped, compressed code back to the readable source; left on in production, it shows the source.',
  'glossary.middleware':
    'Middleware: code that runs before or after each request is handled; limits and checks often live there.',
  'glossary.rootUser': 'Root user: the administrator account that may do anything on a system.',
  'glossary.image':
    'Container image: the package a container runs from, holding the app and all it needs; anything written into it goes to whoever gets it.',
};
