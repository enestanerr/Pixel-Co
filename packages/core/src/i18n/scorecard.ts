// The scorecard's sentences (docs/11 §4, decision 0025): the category names, each criterion's
// passed, failed and not-applicable sentence, the gap a failed criterion becomes and its task.
// Keys: `score.cat.<C|T|G|B|Y|S|I|D>`, `score.<criterion>.pass`, `.fail`, `.na`, `.title`, `.why`,
// `.task.goal`, `.task.expected`. A criterion's `.fail` is the sentence of its category after a dash
// ("Test: 40 — …"), so it starts in lower case and has no full stop; so do `.pass` and `.na`.
// The product name is never written here, and neither is an agent's name.

export const scorecardTr = {
  'score.cat.C': 'Çalıştırma',
  'score.cat.T': 'Test',
  'score.cat.G': 'Güvenlik',
  'score.cat.B': 'Belgeleme',
  'score.cat.Y': 'Yapı',
  'score.cat.S': 'Sürüm denetimi',
  'score.cat.I': 'İzlenebilirlik',
  'score.cat.D': 'Dağıtım',

  'score.KR-C1.pass': 'README nasıl kurulup çalıştırılacağını anlatıyor',
  'score.KR-C1.fail': "kurulum ve çalıştırma adımları README'de yok",
  'score.KR-C1.na': 'bu proje için geçerli değil',
  'score.KR-C1.title': 'Kurulum ve çalıştırma anlatılmamış',
  'score.KR-C1.why':
    "Projeyi ilk kez açan kişi ya da ajan, nasıl kurup çalıştıracağını README'de arar. Yazmıyorsa tahmin eder ve yanlış komutlarla vakit kaybeder.",
  'score.KR-C1.task.goal':
    "Kökteki README'ye kurulum ve çalıştırma adımlarını ekle: hangi komutla kurulur, hangi komutla çalışır.",
  'score.KR-C1.task.expected':
    "README'de bir Kurulum ya da Çalıştırma başlığı var; altında kopyalanıp çalıştırılabilen komutlar duruyor.",

  'score.KR-C2.pass': 'her bağımlılık listesinin kilit dosyası var',
  'score.KR-C2.fail': '{count} bağımlılık listesinin kilit dosyası yok (ilki {path})',
  'score.KR-C2.na': 'bağımlılık listesi yok',
  'score.KR-C2.title': 'Bağımlılıkların sürümü kilitli değil',
  'score.KR-C2.why':
    'Kilit dosyası her kurulumda aynı sürümlerin gelmesini sağlar. Yoksa yarın kurulan bir paket bugün çalışan kodu bozabilir.',
  'score.KR-C2.task.goal': 'Kilidi olmayan her bağımlılık listesi için kilit dosyası oluştur ve projeye ekle.',
  'score.KR-C2.task.expected':
    'Her bağımlılık listesinin yanında ya da çalışma alanı kökünde güncel bir kilit dosyası var; kurulum o dosyadan yapılıyor.',

  'score.KR-C3.pass': 'uygulamayı başlatan bir komut var',
  'score.KR-C3.fail': 'uygulamayı başlatan bir komut yok',
  'score.KR-C3.na': 'bu bir betik projesi; başlatılacak bir uygulama yok',
  'score.KR-C3.title': 'Uygulamayı başlatan komut yok',
  'score.KR-C3.why':
    'Tek bir başlatma komutu (ör. dev ya da start) uygulamayı herkesin aynı yoldan açmasını sağlar. Yoksa her seferinde doğru komut aranır.',
  'score.KR-C3.task.goal':
    "Uygulamayı yerelde başlatan bir komut ekle (ör. package.json'a dev ya da start betiği, Makefile'a bir hedef).",
  'score.KR-C3.task.expected': "Tek bir komutla uygulama yerelde açılıyor ve bu komut README'de yazıyor.",

  'score.KR-C4.pass': 'örnek ortam dosyası koddaki her değişkeni anlatıyor',
  'score.KR-C4.fail': 'örnek ortam dosyasında olmayan değişkenler: {names} (toplam {count})',
  'score.KR-C4.na': 'kod ortam değişkeni okumuyor',
  'score.KR-C4.title': 'Örnek ortam dosyası eksik',
  'score.KR-C4.why':
    'Örnek ortam dosyası (ör. .env.example) hangi ayarların gerektiğini değerleri olmadan gösterir. Eksikse proje başka bir makinede tanımlanmamış bir ayar yüzünden açılmayabilir.',
  'score.KR-C4.task.goal':
    'Koddaki her ortam değişkenini değersiz olarak örnek ortam dosyasına (ör. .env.example) ekle; gerçek değer yazma.',
  'score.KR-C4.task.expected':
    'Örnek ortam dosyası kodda okunan her değişkeni adıyla listeliyor ve hiçbir gerçek değer ya da anahtar içermiyor.',

  'score.KR-C5.pass': 'çalıştığı dil sürümü yazılı',
  'score.KR-C5.fail': 'hangi dil sürümüyle çalıştığı yazmıyor',
  'score.KR-C5.na': 'bu proje için geçerli değil',
  'score.KR-C5.title': 'Dil sürümü sabit değil',
  'score.KR-C5.why':
    "Node ya da Python'un farklı sürümleri aynı kodu farklı çalıştırabilir. Sürüm bir dosyada yazınca herkes aynı sürümü kullanır.",
  'score.KR-C5.task.goal':
    'Projenin çalıştığı dil sürümünü bir dosyaya yaz (ör. .nvmrc, .python-version ya da package.json içinde engines).',
  'score.KR-C5.task.expected': 'Kökte ya da bağımlılık listesinde dil sürümü yazıyor ve proje bu sürümle çalışıyor.',

  'score.KR-T1.pass': 'bir test aracı kurulu',
  'score.KR-T1.fail': 'kurulu bir test aracı yok',
  'score.KR-T1.na': 'bu proje için geçerli değil',
  'score.KR-T1.title': 'Test aracı yok',
  'score.KR-T1.why':
    'Test aracı (ör. pytest ya da vitest) testleri tek komutla çalıştırır. Yoksa bir değişikliğin bir şeyi bozup bozmadığını görmek zorlaşır.',
  'score.KR-T1.task.goal': 'Projenin diline uygun bir test aracı kur ve testleri çalıştıran komutu ekle.',
  'score.KR-T1.task.expected': 'Test aracı bağımlılıklarda yer alıyor ve tek bir komut testleri çalıştırıyor.',

  'score.KR-T2.pass': '{count} test dosyası var',
  'score.KR-T2.fail': 'hiç test dosyası yok',
  'score.KR-T2.na': 'bu proje için geçerli değil',
  'score.KR-T2.title': 'Hiç test yok',
  'score.KR-T2.why':
    'Testler, kodun işini hâlâ yaptığını her değişiklikten sonra kendiliğinden sınar. Hiç test yoksa bir hata ancak biri fark edince ortaya çıkar.',
  'score.KR-T2.task.goal': 'En önemli akış için ilk testleri yaz ve test komutuyla çalıştır.',
  'score.KR-T2.task.expected': 'Projede en az bir test dosyası var ve testler geçiyor.',

  'score.KR-T3.pass': 'testler son oturumda koştu ve geçti',
  'score.KR-T3.fail': 'testler son oturumda koşmadı ya da geçmedi',
  'score.KR-T3.na': 'projenin henüz oturumu yok',
  'score.KR-T3.title': 'Son oturumda testler koşmadı',
  'score.KR-T3.why':
    'Bir oturumda kod değiştiyse testlerin o oturumda koşup geçmesi, değişikliğin bir şeyi bozmadığını gösterir.',
  'score.KR-T3.task.goal': 'Testleri çalıştır, kalanları düzelt ve sonucu bildir.',
  'score.KR-T3.task.expected': 'Test komutu bu oturumda çalıştı ve bütün testler geçti.',

  'score.KR-T4.pass': '{total} uç noktanın {tested} tanesine bir test dokunuyor',
  'score.KR-T4.fail': '{total} uç noktanın yalnızca {tested} tanesine bir test dokunuyor',
  'score.KR-T4.na': 'projede uç nokta yok',
  'score.KR-T4.title': 'Uç noktaların çoğu test edilmiyor',
  'score.KR-T4.why':
    'Uç noktalar uygulamanın dışarıya açılan kapılarıdır. Yarısından azı test ediliyorsa bozulan bir kapı fark edilmeyebilir.',
  'score.KR-T4.task.goal': 'Testi olmayan uç noktalar için, en çok kullanılanlardan başlayarak test yaz.',
  'score.KR-T4.task.expected': 'Uç noktaların en az yarısına bir test dokunuyor ve testler geçiyor.',

  'score.KR-T5.pass': 'test kapsaması ölçülüyor',
  'score.KR-T5.fail': 'testlerin kodun ne kadarını sınadığı ölçülmüyor',
  'score.KR-T5.na': 'bu proje için geçerli değil',
  'score.KR-T5.title': 'Test kapsaması ölçülmüyor',
  'score.KR-T5.why':
    'Kapsama ölçümü kodun hangi kısmına hiçbir testin dokunmadığını gösterir; eksik testi bulmanın en kısa yoludur.',
  'score.KR-T5.task.goal':
    'Test aracına kapsama ölçümünü ekle (ör. pytest-cov ya da @vitest/coverage-v8) ve komutunu yaz.',
  'score.KR-T5.task.expected': 'Test komutu bir kapsama raporu da üretiyor.',

  'score.KR-G1.pass': 'açık kritik risk yok',
  'score.KR-G1.fail': '{count} açık kritik risk var',
  'score.KR-G1.na': 'bu proje için geçerli değil',
  'score.KR-G1.title': 'Açık kritik risk var',
  'score.KR-G1.why':
    'Kritik risk, kötü niyetli birinin hemen kullanabileceği bir açıktır (ör. koda yazılmış bir anahtar). Önce bunlar kapatılır.',
  'score.KR-G1.task.goal':
    'Kanıttaki her satırda kritik bir güvenlik riski var (ör. koda yazılmış bir anahtar); her birini kapat.',
  'score.KR-G1.task.expected': 'Kanıttaki her satırda risk giderildi ve testler geçiyor.',

  'score.KR-G2.pass': 'açık yüksek risk yok',
  'score.KR-G2.fail': '{count} açık yüksek risk var',
  'score.KR-G2.na': 'bu proje için geçerli değil',
  'score.KR-G2.title': 'Açık yüksek risk var',
  'score.KR-G2.why':
    'Yüksek risk bir saldırının ya da veri sızıntısının yolunu açar. Kritik risklerden sonra ilk bunlar kapatılır.',
  'score.KR-G2.task.goal':
    'Kanıttaki her satırda yüksek önemde bir güvenlik riski var (ör. değerlerle kurulan bir SQL sorgusu); her birini kapat.',
  'score.KR-G2.task.expected': 'Kanıttaki her satırda risk giderildi ve testler geçiyor.',

  'score.KR-G3.pass': 'hassas dosyalar depoya girmiyor',
  'score.KR-G3.fail': 'hassas bir dosya depoda ya da .gitignore .env dosyasını dışarıda tutmuyor',
  'score.KR-G3.na': 'proje bir git deposu değil',
  'score.KR-G3.title': 'Hassas dosyalar depoya girebilir',
  'score.KR-G3.why':
    'Anahtar ve parola taşıyan dosyalar (ör. .env) depoya girerse depoyu gören herkes onları da görür. .gitignore bu dosyaları dışarıda tutar.',
  'score.KR-G3.task.goal':
    "Hassas dosyaları depodan çıkar (dosyanın kendisi diskte kalsın) ve .env dosyalarını .gitignore'a ekle.",
  'score.KR-G3.task.expected':
    'Depoda izlenen hassas dosya yok ve .gitignore .env dosyasını kapsıyor. Sızmış bir anahtar varsa yenisiyle değiştirildi.',

  'score.KR-G4.pass': 'güvenlik denetimi örnek ortam dosyasını tam buldu',
  'score.KR-G4.fail': 'güvenlik denetimi örnek ortam dosyasını eksik buldu',
  'score.KR-G4.na': 'kod ortam değişkeni okumuyor',
  'score.KR-G4.title': 'Örnek ortam dosyası yok ya da eksik',
  'score.KR-G4.why':
    'Örnek dosya, ayarların gerçek değerleri yerine yalnız adlarını paylaşmanın doğru yoludur. Yoksa insanlar gerçek .env dosyasını paylaşmaya yönelir.',
  'score.KR-G4.task.goal': 'Kodda okunan her değişkeni değersiz olarak .env.example dosyasına yaz.',
  'score.KR-G4.task.expected':
    'Kodda okunan her değişken .env.example dosyasında adıyla yazıyor; dosyada gerçek bir değer yok.',

  'score.KR-G5.pass': 'veritabanı tablolarında satır güvenliği açık',
  'score.KR-G5.fail': '{count} tabloda satır güvenliği kapalı ya da politikası yok',
  'score.KR-G5.na': 'denetlenecek veritabanı tablosu yok',
  'score.KR-G5.title': 'Satır güvenliği eksik',
  'score.KR-G5.why':
    'Satır güvenliği (RLS), her kullanıcının yalnız kendi kayıtlarını görmesini veritabanında sağlar. Kapalıysa tek bir hata herkesin verisini açabilir.',
  'score.KR-G5.task.goal':
    'Kapsamdaki her tabloda satır güvenliğini aç ve kimin neyi okuyup yazabileceğini söyleyen politikaları ekle.',
  'score.KR-G5.task.expected':
    'Her tabloda satır güvenliği (RLS) açık ve en az bir politika var; başka bir kullanıcının satırları okunamıyor.',

  'score.KR-B1.pass': 'README projenin ne olduğunu anlatıyor',
  'score.KR-B1.fail': 'README projenin ne işe yaradığını anlatmıyor',
  'score.KR-B1.na': 'bu proje için geçerli değil',
  'score.KR-B1.title': 'Projenin amacı yazmıyor',
  'score.KR-B1.why':
    "README'nin başındaki birkaç cümle, projenin ne işe yaradığını hem insana hem ajana anlatır. Yoksa herkes bunu koddan çıkarmak zorunda kalır.",
  'score.KR-B1.task.goal':
    "README'nin başına projenin ne yaptığını ve kimin için olduğunu anlatan kısa bir paragraf yaz.",
  'score.KR-B1.task.expected': "README'nin ilk satırlarında sade dille yazılmış bir amaç paragrafı var.",

  'score.KR-B2.pass': 'koddaki her ortam değişkeninin adı belgelerde geçiyor',
  'score.KR-B2.fail': 'belgelerde adı geçmeyen değişkenler: {names} (toplam {count})',
  'score.KR-B2.na': 'kod ortam değişkeni okumuyor',
  'score.KR-B2.title': 'Bazı ayarlar belgelenmemiş',
  'score.KR-B2.why':
    "Kodun okuduğu her ayar bir yerde anlatılmalı. Adı README'de ya da örnek dosyada geçmeyen bir ayar ancak hata alınınca öğrenilir.",
  'score.KR-B2.task.goal':
    "Adı geçmeyen her ortam değişkenini, ne işe yaradığıyla birlikte README'ye ya da örnek ortam dosyasına yaz.",
  'score.KR-B2.task.expected': "Kodda okunan her değişkenin adı README'de ya da örnek ortam dosyasında geçiyor.",

  'score.KR-B3.pass': 'projenin yapısı anlatılmış',
  'score.KR-B3.fail': 'projenin klasör yapısı hiçbir yerde anlatılmıyor',
  'score.KR-B3.na': 'bu proje için geçerli değil',
  'score.KR-B3.title': 'Proje yapısı anlatılmamış',
  'score.KR-B3.why':
    'Hangi klasörde ne olduğunu anlatan kısa bir bölüm, bir değişikliğin nereye yapılacağını bulmayı kolaylaştırır.',
  'score.KR-B3.task.goal':
    "README'ye Proje yapısı başlığıyla ana klasörleri ve ne işe yaradıklarını anlatan kısa bir bölüm ekle.",
  'score.KR-B3.task.expected': "README'de yapıyı anlatan bir başlık ya da bir klasör ağacı var.",

  'score.KR-B4.pass': 'ajan talimat dosyası var: {path}',
  'score.KR-B4.fail': 'kökte ajan talimat dosyası yok',
  'score.KR-B4.na': 'bu proje için geçerli değil',
  'score.KR-B4.title': 'Ajan talimat dosyası yok',
  'score.KR-B4.why':
    'Ajan talimat dosyası (ör. AGENTS.md) her oturumda ajana projenin kurallarını ve komutlarını hatırlatır. Yoksa ajan bunları her seferinde baştan keşfeder.',
  'score.KR-B4.task.goal':
    'Kökte bir ajan talimat dosyası (ör. AGENTS.md) oluştur: proje ne, nasıl çalıştırılır ve sınanır, hangi kurallara uyulur.',
  'score.KR-B4.task.expected': 'Kökte kısa ve güncel bir ajan talimat dosyası var.',

  'score.KR-Y1.pass': 'kod biçimlendirici ve denetleyici kurulu',
  'score.KR-Y1.fail': 'kod biçimlendirici ya da denetleyici eksik',
  'score.KR-Y1.na': 'bu proje için geçerli değil',
  'score.KR-Y1.title': 'Biçimlendirici ya da denetleyici yok',
  'score.KR-Y1.why':
    'Biçimlendirici kodu hep aynı düzende tutar, denetleyici sık yapılan hataları yazarken yakalar. İkisi birlikte gözden geçirmeyi kısaltır.',
  'score.KR-Y1.task.goal':
    'Projeye bir biçimlendirici ve bir denetleyici ekle (ör. JS/TS için Biome, Python için Ruff) ve bir kez bütün kodda çalıştır.',
  'score.KR-Y1.task.expected': 'Biçimlendiricinin ve denetleyicinin ayarları projede; ikisi de hatasız geçiyor.',

  'score.KR-Y2.pass': 'tür denetimi açık',
  'score.KR-Y2.fail': 'tür denetimi açık değil',
  'score.KR-Y2.na': 'projede JS/TS ya da Python yok',
  'score.KR-Y2.title': 'Tür denetimi kapalı',
  'score.KR-Y2.why':
    'Tür denetimi, yanlış türde bir değerin kullanıldığı yerleri kod çalışmadan önce gösterir. Küçük hataları erken yakalar.',
  'score.KR-Y2.task.goal':
    'JS/TS için tsconfig.json içinde strict ayarını aç; Python için mypy ya da pyright ayarı ekle. Çıkan hataları düzelt.',
  'score.KR-Y2.task.expected': 'Tür denetimi açık ve hatasız geçiyor.',

  'score.KR-Y3.pass': 'dosyalar arasında içe aktarma döngüsü yok',
  'score.KR-Y3.fail': '{count} içe aktarma döngüsü var',
  'score.KR-Y3.na': 'dosyalar birbirini içe aktarmıyor',
  'score.KR-Y3.title': 'İçe aktarma döngüsü var',
  'score.KR-Y3.why':
    'İki dosya birbirine dayanırsa biri değişince öteki beklenmedik biçimde bozulabilir. Döngüler kodu ayırmayı ve sınamayı zorlaştırır.',
  'score.KR-Y3.task.goal': 'Döngüdeki dosyaların ortak kullandığı parçayı ayrı bir dosyaya taşıyarak döngüleri kır.',
  'score.KR-Y3.task.expected': 'Kanıttaki dosyalar artık bir döngüyle birbirini içe aktarmıyor ve testler geçiyor.',

  'score.KR-Y4.pass': '500 satırı aşan dosya sayısı sınırın içinde ({count}, sınır {limit})',
  'score.KR-Y4.fail': '{count} dosya 500 satırı aşıyor; {total} dosyada sınır {limit}',
  'score.KR-Y4.na': 'kaynak kod dosyası yok',
  'score.KR-Y4.title': 'Çok uzun dosyalar',
  'score.KR-Y4.why':
    '500 satırı aşan bir dosyayı okumak da değiştirmek de zordur; ajanlar böyle dosyalarda daha çok hata yapar.',
  'score.KR-Y4.task.goal':
    'En uzun dosyaları, her biri tek bir iş yapan daha küçük dosyalara böl; yaptıkları işi değiştirme.',
  'score.KR-Y4.task.expected': '500 satırı aşan dosyalar kaynak dosyaların yirmide birini geçmiyor ve testler geçiyor.',

  'score.KR-Y5.pass': 'her içe aktarmanın karşılığı bulunuyor',
  'score.KR-Y5.fail': '{count} içe aktarmanın karşılığı bulunamadı',
  'score.KR-Y5.na': 'izlenecek bir içe aktarma yok',
  'score.KR-Y5.title': 'Karşılığı bulunmayan içe aktarmalar',
  'score.KR-Y5.why':
    'Karşılığı bulunmayan bir içe aktarma eksik bir dosyaya ya da kurulmamış bir pakete işaret edebilir; kod çalışırken hata verebilir.',
  'score.KR-Y5.task.goal':
    'Karşılığı bulunmayan içe aktarmaları bul; eksik paketi bağımlılıklara ekle ya da yanlış yolu düzelt.',
  'score.KR-Y5.task.expected': 'Her içe aktarma bir dosyaya ya da kurulu bir pakete gidiyor ve testler geçiyor.',

  'score.KR-S1.pass': 'proje git ile izleniyor',
  'score.KR-S1.fail': 'proje bir git deposu değil',
  'score.KR-S1.na': 'bu proje için geçerli değil',
  'score.KR-S1.title': 'Sürüm denetimi yok',
  'score.KR-S1.why':
    'Git her değişikliği kaydeder; bir şey bozulursa son çalışan hâle dönülebilir. Ajanlarla çalışırken bu güvenlik ağı çok önemlidir.',
  'score.KR-S1.task.goal': "Proje klasöründe bir git deposu başlat, .gitignore ekle ve ilk commit'i yap.",
  'score.KR-S1.task.expected': 'Kökte .git klasörü var ve en az bir commit yapılmış.',

  'score.KR-S2.pass': '.gitignore paket ve önbellek klasörlerini dışarıda tutuyor',
  'score.KR-S2.fail': '.gitignore yok ya da paket ve önbellek klasörlerini dışarıda tutmuyor',
  'score.KR-S2.na': 'proje bir git deposu değil',
  'score.KR-S2.title': '.gitignore eksik',
  'score.KR-S2.why':
    'node_modules, .venv ya da __pycache__ gibi klasörler kurulumda yeniden oluşur. Depoya girerlerse depo şişer ve her değişiklik kalabalıklaşır.',
  'score.KR-S2.task.goal':
    "Kökteki .gitignore'a projenin dillerine göre node_modules/, .venv/, venv/ ve __pycache__/ satırlarını ekle.",
  'score.KR-S2.task.expected': 'Kökte .gitignore var ve paket ile önbellek klasörleri depoya girmiyor.',

  'score.KR-S3.pass': 'bir günden eski, commit edilmemiş değişiklik yok',
  'score.KR-S3.fail': '{count} dosyanın değişikliği bir günden uzun süredir commit edilmemiş',
  'score.KR-S3.na': 'git deposu ya da commit yok, ya da hesaplanamadı',
  'score.KR-S3.title': 'Commit edilmeden bekleyen değişiklikler',
  'score.KR-S3.why':
    'Uzun süre commit edilmeden bekleyen değişiklikler kolayca kaybolur; neyin neden değiştiğini sonradan anlamak zorlaşır.',
  'score.KR-S3.task.goal':
    'Bekleyen değişiklikleri gözden geçir ve tutulacakları anlamlı başlıklarla commit et; atılacak bir şey varsa önce sor.',
  'score.KR-S3.task.expected': 'Bir günden eski, commit edilmemiş değişiklik kalmıyor.',

  'score.KR-S4.pass': 'commit başlıkları ne yapıldığını söylüyor',
  'score.KR-S4.fail': "son commit'lerden {count} tanesinin başlığı boş ya da tek sözcük",
  'score.KR-S4.na': 'henüz commit yok',
  'score.KR-S4.title': 'Commit başlıkları bilgi vermiyor',
  'score.KR-S4.why':
    "'fix' ya da 'wip' gibi tek sözcüklük başlıklar, geçmişte neyin neden değiştiğini bulmayı zorlaştırır.",
  'score.KR-S4.task.goal': "Bundan sonraki commit'lerde ne yapıldığını birkaç sözcükle anlatan başlıklar yaz.",
  'score.KR-S4.task.expected': "Yeni commit'lerin başlıkları en az iki sözcük ve yapılan işi anlatıyor.",

  'score.KR-I1.pass': 'projenin bir planı var',
  'score.KR-I1.fail': 'projenin bir planı yok',
  'score.KR-I1.na': 'bu proje için geçerli değil',
  'score.KR-I1.title': 'Plan yok',
  'score.KR-I1.why':
    'Bir plan (ör. PLAN.md) işin hangi adımda olduğunu ve sırada ne olduğunu gösterir. Kod okumayan biri de ilerlemeyi plandan izler.',
  'score.KR-I1.task.goal': 'Kökte kısa bir PLAN.md yaz: hedef, adımlar ve her adımın durumu.',
  'score.KR-I1.task.expected': 'Kökte adımları ve durumları olan bir plan dosyası var.',

  'score.KR-I2.pass': 'son oturumda plandaki bir adım ilerledi',
  'score.KR-I2.fail': 'son oturumda plandaki hiçbir adımın durumu değişmedi',
  'score.KR-I2.na': 'plan ya da oturum yok',
  'score.KR-I2.title': 'Plan güncel tutulmuyor',
  'score.KR-I2.why':
    'Oturumda iş yapıldığı hâlde plan değişmiyorsa plan gerçeği göstermez; ilerlemeyi izleyen kişi yanlış bilgi görür.',
  'score.KR-I2.task.goal': 'Planı bu oturumda yapılanlara göre güncelle: biten adımları işaretle, yenilerini ekle.',
  'score.KR-I2.task.expected': 'Plandaki en az bir adımın durumu bu oturumda değişti.',

  'score.KR-I3.pass': 'ajan talimat dosyası izlenebilirlik bölümünü taşıyor',
  'score.KR-I3.fail': 'ajan talimat dosyasında izlenebilirlik bölümü yok',
  'score.KR-I3.na': 'bu proje için geçerli değil',
  'score.KR-I3.title': 'İzlenebilirlik bölümü yok',
  'score.KR-I3.why':
    'Bu bölüm ajandan planını bildirmesini ve adımları işaretlemesini ister. Yoksa ajan ne yaptığını kendiliğinden anlatmaz.',
  'score.KR-I3.task.goal':
    'Bu görevin sonuna yapıştırdığım izlenebilirlik bölümünü kökteki ajan talimat dosyasına olduğu gibi ekle; başlangıç ve bitiş işaretlerini koru.',
  'score.KR-I3.task.expected': 'Kökteki ajan talimat dosyasında izlenebilirlik bölümünün başlangıç işareti var.',

  'score.KR-I4.pass': 'değişiklik geçmişi ya da karar kaydı tutuluyor',
  'score.KR-I4.fail': 'değişiklik geçmişi ya da karar kaydı tutulmuyor',
  'score.KR-I4.na': 'bu proje için geçerli değil',
  'score.KR-I4.title': 'Değişiklik geçmişi yok',
  'score.KR-I4.why':
    'CHANGELOG ya da karar notları neyin ne zaman ve neden değiştiğini anlatır; aylar sonra dönen biri için hafızadır.',
  'score.KR-I4.task.goal': 'Kökte bir CHANGELOG.md başlat ya da docs/decisions altına ilk karar notunu yaz.',
  'score.KR-I4.task.expected': 'Kökte bir CHANGELOG var ya da bir karar klasöründe en az bir not duruyor.',

  'score.KR-D1.pass': 'uygulamayı yayına hazırlayan bir derleme adımı var',
  'score.KR-D1.fail': 'uygulamayı yayına hazırlayan bir derleme adımı yok',
  'score.KR-D1.na': 'bu bir betik projesi',
  'score.KR-D1.title': 'Derleme adımı yok',
  'score.KR-D1.why':
    'Bir derleme komutu ya da Dockerfile, uygulamanın yayına giden hâlini her seferinde aynı biçimde üretir.',
  'score.KR-D1.task.goal': 'Uygulamayı yayına hazırlayan bir derleme komutu ya da Dockerfile ekle.',
  'score.KR-D1.task.expected': 'Tek bir komut uygulamanın yayına hazır hâlini üretiyor.',

  'score.KR-D2.pass': 'uygulamanın nerede çalışacağı tanımlı',
  'score.KR-D2.fail': 'uygulamanın nerede çalışacağı tanımlı değil',
  'score.KR-D2.na': 'bu bir betik projesi',
  'score.KR-D2.title': 'Çalışacağı yer tanımlı değil',
  'score.KR-D2.why':
    'Bir konteyner ya da barındırma ayarı (ör. Dockerfile ya da vercel.json), uygulamanın sunucuda da yereldeki gibi çalışmasını sağlar.',
  'score.KR-D2.task.goal':
    'Uygulamanın nerede çalışacağını tanımla: bir Dockerfile ya da kullandığın barındırma hizmetinin ayar dosyası.',
  'score.KR-D2.task.expected': 'Projede bir konteyner ya da barındırma ayarı var ve uygulama onunla açılıyor.',

  'score.KR-D3.pass': 'değişiklikleri kendiliğinden sınayan bir hat var',
  'score.KR-D3.fail': 'değişiklikleri kendiliğinden sınayan bir hat yok',
  'score.KR-D3.na': 'bu bir betik projesi',
  'score.KR-D3.title': 'Sürekli tümleştirme yok',
  'score.KR-D3.why':
    'Sürekli tümleştirme (CI) her değişiklikte testleri kendiliğinden çalıştırır; bozuk bir değişiklik yayına gitmeden yakalanır.',
  'score.KR-D3.task.goal': 'Her gönderimde testleri çalıştıran bir CI iş akışı ekle (ör. .github/workflows altında).',
  'score.KR-D3.task.expected': 'Depoda testleri çalıştıran bir CI ayarı var.',

  'score.KR-D4.pass': 'geliştirme ve yayın ortamı birbirinden ayrılıyor',
  'score.KR-D4.fail': 'geliştirme ve yayın ortamı birbirinden ayrılmıyor',
  'score.KR-D4.na': 'bu bir betik projesi',
  'score.KR-D4.title': 'Ortamlar ayrılmamış',
  'score.KR-D4.why':
    'Uygulama geliştirmede mi yayında mı olduğunu bilmezse, yayında hata ayıklama çıktısı ya da deneme ayarları açık kalabilir.',
  'score.KR-D4.task.goal':
    'Ortamı bir değişkenle (ör. NODE_ENV ya da APP_ENV) ayır ve yayına özel ayarları bu değişkene bağla.',
  'score.KR-D4.task.expected': 'Kod ortamı adlandıran bir değişkeni okuyor ya da ortama özel bir ayar dosyası var.',
} as const;

export const scorecardEn: Record<keyof typeof scorecardTr, string> = {
  'score.cat.C': 'Running',
  'score.cat.T': 'Tests',
  'score.cat.G': 'Security',
  'score.cat.B': 'Documentation',
  'score.cat.Y': 'Structure',
  'score.cat.S': 'Version control',
  'score.cat.I': 'Traceability',
  'score.cat.D': 'Deployment',

  'score.KR-C1.pass': 'the README says how to install and run it',
  'score.KR-C1.fail': 'the README has no install and run steps',
  'score.KR-C1.na': 'does not apply to this project',
  'score.KR-C1.title': 'No install and run steps',
  'score.KR-C1.why':
    'Whoever opens the project for the first time, person or agent, looks in the README for how to install and run it. Without it they guess and lose time on wrong commands.',
  'score.KR-C1.task.goal':
    'Add install and run steps to the README at the root: the command that installs it and the command that runs it.',
  'score.KR-C1.task.expected':
    'The README has an Install or a Run heading with commands under it that can be copied and run.',

  'score.KR-C2.pass': 'every dependency list has a lock file',
  'score.KR-C2.fail': 'no lock file for {count} of the dependency lists (the first is {path})',
  'score.KR-C2.na': 'there is no dependency list',
  'score.KR-C2.title': 'Dependency versions are not locked',
  'score.KR-C2.why':
    'A lock file makes every install bring the same versions. Without one, a package installed tomorrow can break code that works today.',
  'score.KR-C2.task.goal': 'Create a lock file for each dependency list that has none, and add it to the project.',
  'score.KR-C2.task.expected':
    'Each dependency list has an up-to-date lock file next to it or at the workspace root, and installs use it.',

  'score.KR-C3.pass': 'there is a command that starts the app',
  'score.KR-C3.fail': 'no command starts the app',
  'score.KR-C3.na': 'this is a script project; there is no app to start',
  'score.KR-C3.title': 'No command starts the app',
  'score.KR-C3.why':
    'One start command (such as dev or start) lets everyone open the app the same way. Without it the right command is hunted for every time.',
  'score.KR-C3.task.goal':
    'Add a command that starts the app locally (for example a dev or start script in package.json, or a Makefile target).',
  'score.KR-C3.task.expected': 'One command opens the app locally, and the README names it.',

  'score.KR-C4.pass': 'the example env file covers every variable the code reads',
  'score.KR-C4.fail': 'variables not in the example env file: {names} ({count} in all)',
  'score.KR-C4.na': 'the code reads no environment variables',
  'score.KR-C4.title': 'The example env file is incomplete',
  'score.KR-C4.why':
    'An example env file (such as .env.example) shows which settings are needed, without their values. When it is incomplete, the project may fail to start on another machine because a setting is missing.',
  'score.KR-C4.task.goal':
    'Add every environment variable the code reads to the example env file (such as .env.example) without values; write no real value.',
  'score.KR-C4.task.expected':
    'The example env file lists every variable the code reads by name and holds no real value or key.',

  'score.KR-C5.pass': 'the language version it runs on is written down',
  'score.KR-C5.fail': 'nothing says which language version it runs on',
  'score.KR-C5.na': 'does not apply to this project',
  'score.KR-C5.title': 'The language version is not pinned',
  'score.KR-C5.why':
    'Different versions of Node or Python can run the same code differently. When a file names the version, everyone uses the same one.',
  'score.KR-C5.task.goal':
    'Write the language version the project runs on into a file (for example .nvmrc, .python-version or engines in package.json).',
  'score.KR-C5.task.expected':
    'The root or the dependency list names the language version, and the project runs on it.',

  'score.KR-T1.pass': 'a test tool is set up',
  'score.KR-T1.fail': 'no test tool is set up',
  'score.KR-T1.na': 'does not apply to this project',
  'score.KR-T1.title': 'No test tool',
  'score.KR-T1.why':
    'A test tool (such as pytest or vitest) runs the tests with one command. Without one it is hard to see whether a change broke something.',
  'score.KR-T1.task.goal':
    "Set up a test tool that fits the project's language and add the command that runs the tests.",
  'score.KR-T1.task.expected': 'The test tool is in the dependencies and one command runs the tests.',

  'score.KR-T2.pass': 'test files: {count}',
  'score.KR-T2.fail': 'there are no test files',
  'score.KR-T2.na': 'does not apply to this project',
  'score.KR-T2.title': 'No tests',
  'score.KR-T2.why':
    'Tests check after every change that the code still does its job. With none, a bug shows only when someone notices it.',
  'score.KR-T2.task.goal': 'Write the first tests for the most important flow and run them with the test command.',
  'score.KR-T2.task.expected': 'The project has at least one test file and the tests pass.',

  'score.KR-T3.pass': 'the tests ran in the last session and passed',
  'score.KR-T3.fail': 'the tests did not run in the last session, or failed',
  'score.KR-T3.na': 'the project has no session yet',
  'score.KR-T3.title': 'Tests did not run in the last session',
  'score.KR-T3.why': 'When a session changed the code, tests that ran and passed in it show the change broke nothing.',
  'score.KR-T3.task.goal': 'Run the tests, fix the failing ones and report the result.',
  'score.KR-T3.task.expected': 'The test command ran in this session and every test passed.',

  'score.KR-T4.pass': 'tests reach {tested} of {total} endpoints',
  'score.KR-T4.fail': 'tests reach only {tested} of {total} endpoints',
  'score.KR-T4.na': 'the project has no endpoints',
  'score.KR-T4.title': 'Most endpoints are not tested',
  'score.KR-T4.why':
    'Endpoints are the doors the app opens to the outside. When fewer than half are tested, a broken door can go unnoticed.',
  'score.KR-T4.task.goal': 'Write tests for the endpoints that have none, starting with the most used ones.',
  'score.KR-T4.task.expected': 'Tests reach at least half of the endpoints, and they pass.',

  'score.KR-T5.pass': 'test coverage is measured',
  'score.KR-T5.fail': 'nothing measures how much of the code the tests cover',
  'score.KR-T5.na': 'does not apply to this project',
  'score.KR-T5.title': 'Test coverage is not measured',
  'score.KR-T5.why':
    'Coverage shows which parts of the code no test touches; it is the shortest way to find missing tests.',
  'score.KR-T5.task.goal':
    'Add coverage to the test tool (for example pytest-cov or @vitest/coverage-v8) and write its command.',
  'score.KR-T5.task.expected': 'The test command also produces a coverage report.',

  'score.KR-G1.pass': 'no open critical risk',
  'score.KR-G1.fail': 'open critical risks: {count}',
  'score.KR-G1.na': 'does not apply to this project',
  'score.KR-G1.title': 'Open critical risks',
  'score.KR-G1.why':
    'A critical risk is a hole someone could use right away (such as a key written in the code). These are closed first.',
  'score.KR-G1.task.goal':
    'Each evidence line holds a critical security risk (such as a key written in the code); close each of them.',
  'score.KR-G1.task.expected': 'The risk on each evidence line is gone, and the tests pass.',

  'score.KR-G2.pass': 'no open high risk',
  'score.KR-G2.fail': 'open high risks: {count}',
  'score.KR-G2.na': 'does not apply to this project',
  'score.KR-G2.title': 'Open high risks',
  'score.KR-G2.why':
    'A high risk opens the way to an attack or a data leak. After the critical ones, these are closed first.',
  'score.KR-G2.task.goal':
    'Each evidence line holds a high security risk (such as a SQL query built from values); close each of them.',
  'score.KR-G2.task.expected': 'The risk on each evidence line is gone, and the tests pass.',

  'score.KR-G3.pass': 'sensitive files stay out of the repository',
  'score.KR-G3.fail': 'a sensitive file is in the repository, or .gitignore does not keep .env out',
  'score.KR-G3.na': 'the project is not a git repository',
  'score.KR-G3.title': 'Sensitive files can reach the repository',
  'score.KR-G3.why':
    'Once files that hold keys and passwords (such as .env) are in the repository, everyone who sees it sees them too. .gitignore keeps them out.',
  'score.KR-G3.task.goal':
    'Take sensitive files out of the repository (the file itself stays on disk) and add .env files to .gitignore.',
  'score.KR-G3.task.expected':
    'No sensitive file is tracked, and .gitignore covers .env. A key that leaked has been replaced with a new one.',

  'score.KR-G4.pass': 'the security check found the example env file complete',
  'score.KR-G4.fail': 'the security check found the example env file missing or incomplete',
  'score.KR-G4.na': 'the code reads no environment variables',
  'score.KR-G4.title': 'The example env file is missing or incomplete',
  'score.KR-G4.why':
    'An example file is the right way to share the names of settings instead of their real values. Without one, people tend to pass the real .env around.',
  'score.KR-G4.task.goal': 'Write every variable the code reads into .env.example without values.',
  'score.KR-G4.task.expected':
    'Every variable the code reads is named in .env.example, and the file holds no real value.',

  'score.KR-G5.pass': 'row security is on for the database tables',
  'score.KR-G5.fail': 'tables with row security off or no policy: {count}',
  'score.KR-G5.na': 'there is no database table to check',
  'score.KR-G5.title': 'Row security is missing',
  'score.KR-G5.why':
    "Row-level security (RLS) makes the database show each user only their own rows. When it is off, one bug can expose everyone's data.",
  'score.KR-G5.task.goal':
    'Turn on row-level security for every table in scope and add policies that say who may read and write what.',
  'score.KR-G5.task.expected':
    "Every table has row-level security (RLS) on and at least one policy; another user's rows cannot be read.",

  'score.KR-B1.pass': 'the README says what the project is',
  'score.KR-B1.fail': 'the README does not say what the project is for',
  'score.KR-B1.na': 'does not apply to this project',
  'score.KR-B1.title': "The project's purpose is not written",
  'score.KR-B1.why':
    'A few sentences at the top of the README tell people and agents what the project is for. Without them everyone has to work it out from the code.',
  'score.KR-B1.task.goal':
    'Write a short paragraph at the top of the README saying what the project does and who it is for.',
  'score.KR-B1.task.expected': 'The first lines of the README hold a purpose paragraph in plain words.',

  'score.KR-B2.pass': 'every environment variable the code reads is named in the docs',
  'score.KR-B2.fail': 'variables the docs never name: {names} ({count} in all)',
  'score.KR-B2.na': 'the code reads no environment variables',
  'score.KR-B2.title': 'Some settings are not documented',
  'score.KR-B2.why':
    'Every setting the code reads should be explained somewhere. A setting named neither in the README nor in the example file is learned only from an error.',
  'score.KR-B2.task.goal':
    'Write each unnamed environment variable into the README or the example env file, with what it is for.',
  'score.KR-B2.task.expected': 'Every variable the code reads is named in the README or in the example env file.',

  'score.KR-B3.pass': "the project's layout is described",
  'score.KR-B3.fail': 'nothing describes how the project is laid out',
  'score.KR-B3.na': 'does not apply to this project',
  'score.KR-B3.title': 'The project layout is not described',
  'score.KR-B3.why': 'A short section on what lives in which folder makes it easy to find where a change belongs.',
  'score.KR-B3.task.goal':
    'Add a short Project structure section to the README that lists the main folders and what they are for.',
  'score.KR-B3.task.expected': 'The README has a heading or a folder tree that shows the layout.',

  'score.KR-B4.pass': 'agent instruction file: {path}',
  'score.KR-B4.fail': 'no agent instruction file at the root',
  'score.KR-B4.na': 'does not apply to this project',
  'score.KR-B4.title': 'No agent instruction file',
  'score.KR-B4.why':
    "An agent instruction file (such as AGENTS.md) reminds the agent of the project's rules and commands in every session. Without it the agent rediscovers them each time.",
  'score.KR-B4.task.goal':
    'Create an agent instruction file at the root (such as AGENTS.md): what the project is, how to run and test it, and the rules to follow.',
  'score.KR-B4.task.expected': 'The root holds a short, up-to-date agent instruction file.',

  'score.KR-Y1.pass': 'a code formatter and a linter are set up',
  'score.KR-Y1.fail': 'a code formatter or a linter is missing',
  'score.KR-Y1.na': 'does not apply to this project',
  'score.KR-Y1.title': 'No formatter or linter',
  'score.KR-Y1.why':
    'A formatter keeps the code in one style, and a linter catches common mistakes as the code is written. Together they make reviews shorter.',
  'score.KR-Y1.task.goal':
    'Add a formatter and a linter to the project (for example Biome for JS/TS, Ruff for Python) and run them once over all the code.',
  'score.KR-Y1.task.expected': "The formatter's and the linter's settings are in the project, and both pass cleanly.",

  'score.KR-Y2.pass': 'type checking is on',
  'score.KR-Y2.fail': 'type checking is not on',
  'score.KR-Y2.na': 'the project has no JS/TS or Python',
  'score.KR-Y2.title': 'Type checking is off',
  'score.KR-Y2.why':
    'Type checking shows where a value of the wrong type is used before the code runs. It catches small mistakes early.',
  'score.KR-Y2.task.goal':
    'Turn on strict in tsconfig.json for JS/TS; add mypy or pyright settings for Python. Fix the errors it finds.',
  'score.KR-Y2.task.expected': 'Type checking is on and passes without errors.',

  'score.KR-Y3.pass': 'no import cycles between files',
  'score.KR-Y3.fail': 'import cycles: {count}',
  'score.KR-Y3.na': 'the files do not import each other',
  'score.KR-Y3.title': 'Import cycles',
  'score.KR-Y3.why':
    'When two files lean on each other, a change in one can break the other in surprising ways. Cycles make code hard to split and test.',
  'score.KR-Y3.task.goal': 'Break the cycles by moving what the files in a cycle share into a separate file.',
  'score.KR-Y3.task.expected':
    'The files on the evidence lines no longer import each other in a cycle, and the tests pass.',

  'score.KR-Y4.pass': 'files over 500 lines stay within the limit ({count}, limit {limit})',
  'score.KR-Y4.fail': 'files over 500 lines: {count}; the limit for {total} files is {limit}',
  'score.KR-Y4.na': 'there are no source code files',
  'score.KR-Y4.title': 'Very long files',
  'score.KR-Y4.why':
    'A file over 500 lines is hard to read and to change; agents make more mistakes in files like that.',
  'score.KR-Y4.task.goal':
    'Split the longest files into smaller ones that each do one job; do not change what they do.',
  'score.KR-Y4.task.expected':
    'Files over 500 lines are no more than one in twenty of the source files, and the tests pass.',

  'score.KR-Y5.pass': 'every import leads somewhere',
  'score.KR-Y5.fail': 'imports that lead nowhere: {count}',
  'score.KR-Y5.na': 'there is no import to follow',
  'score.KR-Y5.title': 'Imports that lead nowhere',
  'score.KR-Y5.why':
    'An import that leads nowhere can point to a missing file or to a package that is not installed; the code may fail when it runs.',
  'score.KR-Y5.task.goal':
    'Find the imports that lead nowhere; add the missing package to the dependencies or fix the wrong path.',
  'score.KR-Y5.task.expected': 'Every import leads to a file or to an installed package, and the tests pass.',

  'score.KR-S1.pass': 'the project is tracked with git',
  'score.KR-S1.fail': 'the project is not a git repository',
  'score.KR-S1.na': 'does not apply to this project',
  'score.KR-S1.title': 'No version control',
  'score.KR-S1.why':
    'Git records every change, so a broken state can be rolled back to the last working one. With agents this safety net matters a lot.',
  'score.KR-S1.task.goal': 'Start a git repository in the project folder, add a .gitignore and make the first commit.',
  'score.KR-S1.task.expected': 'The root has a .git folder and at least one commit.',

  'score.KR-S2.pass': '.gitignore keeps package and cache folders out',
  'score.KR-S2.fail': 'there is no .gitignore, or it does not keep package and cache folders out',
  'score.KR-S2.na': 'the project is not a git repository',
  'score.KR-S2.title': '.gitignore is incomplete',
  'score.KR-S2.why':
    'Folders such as node_modules, .venv or __pycache__ are rebuilt on install. In the repository they bloat it and crowd every change.',
  'score.KR-S2.task.goal':
    "Add node_modules/, .venv/, venv/ and __pycache__/ to the root .gitignore, as the project's languages need.",
  'score.KR-S2.task.expected': 'The root has a .gitignore, and package and cache folders stay out of the repository.',

  'score.KR-S3.pass': 'no change has waited uncommitted for over a day',
  'score.KR-S3.fail': 'files changed but not committed for over a day: {count}',
  'score.KR-S3.na': 'no git repository or commit, or it could not be worked out',
  'score.KR-S3.title': 'Changes left uncommitted',
  'score.KR-S3.why':
    'Changes left uncommitted for long are easy to lose, and later it is hard to tell what changed and why.',
  'score.KR-S3.task.goal':
    'Review the waiting changes and commit the ones to keep with clear subjects; ask before throwing anything away.',
  'score.KR-S3.task.expected': 'No uncommitted change is older than a day.',

  'score.KR-S4.pass': 'commit subjects say what was done',
  'score.KR-S4.fail': 'recent commits with an empty or one-word subject: {count}',
  'score.KR-S4.na': 'there is no commit yet',
  'score.KR-S4.title': 'Commit subjects say nothing',
  'score.KR-S4.why': "One-word subjects such as 'fix' or 'wip' make it hard to find what changed and why.",
  'score.KR-S4.task.goal': 'From now on, write commit subjects that say in a few words what was done.',
  'score.KR-S4.task.expected': 'New commit subjects have at least two words and describe the work.',

  'score.KR-I1.pass': 'the project has a plan',
  'score.KR-I1.fail': 'the project has no plan',
  'score.KR-I1.na': 'does not apply to this project',
  'score.KR-I1.title': 'No plan',
  'score.KR-I1.why':
    'A plan (such as PLAN.md) shows which step the work is at and what comes next. Someone who does not read code follows progress from it.',
  'score.KR-I1.task.goal': "Write a short PLAN.md at the root: the goal, the steps and each step's status.",
  'score.KR-I1.task.expected': 'The root has a plan file with steps and their status.',

  'score.KR-I2.pass': 'a plan step moved in the last session',
  'score.KR-I2.fail': 'no plan step changed in the last session',
  'score.KR-I2.na': 'no plan or no session',
  'score.KR-I2.title': 'The plan is not kept up to date',
  'score.KR-I2.why':
    'When a session does work but the plan does not change, the plan stops showing what is real, and whoever follows it is misled.',
  'score.KR-I2.task.goal': 'Update the plan with what this session did: mark the finished steps and add new ones.',
  'score.KR-I2.task.expected': 'At least one step in the plan changed status in this session.',

  'score.KR-I3.pass': 'the agent instruction file holds the traceability section',
  'score.KR-I3.fail': 'the agent instruction file has no traceability section',
  'score.KR-I3.na': 'does not apply to this project',
  'score.KR-I3.title': 'No traceability section',
  'score.KR-I3.why':
    'This section asks the agent to report its plan and mark its steps. Without it the agent does not say what it is doing on its own.',
  'score.KR-I3.task.goal':
    'Add the traceability section I pasted at the end of this task to the agent instruction file at the root as it is; keep its begin and end markers.',
  'score.KR-I3.task.expected':
    "The agent instruction file at the root carries the traceability section's begin marker.",

  'score.KR-I4.pass': 'a change log or decision records are kept',
  'score.KR-I4.fail': 'no change log or decision records are kept',
  'score.KR-I4.na': 'does not apply to this project',
  'score.KR-I4.title': 'No change history',
  'score.KR-I4.why':
    'A CHANGELOG or decision notes say what changed, when and why; they are the memory for whoever comes back months later.',
  'score.KR-I4.task.goal': 'Start a CHANGELOG.md at the root, or write the first decision note under docs/decisions.',
  'score.KR-I4.task.expected': 'The root has a CHANGELOG, or a decisions folder holds at least one note.',

  'score.KR-D1.pass': 'a build step prepares the app for release',
  'score.KR-D1.fail': 'no build step prepares the app for release',
  'score.KR-D1.na': 'this is a script project',
  'score.KR-D1.title': 'No build step',
  'score.KR-D1.why': 'A build command or a Dockerfile produces the released form of the app the same way every time.',
  'score.KR-D1.task.goal': 'Add a build command or a Dockerfile that prepares the app for release.',
  'score.KR-D1.task.expected': 'One command produces the release-ready app.',

  'score.KR-D2.pass': 'where the app runs is defined',
  'score.KR-D2.fail': 'nothing defines where the app runs',
  'score.KR-D2.na': 'this is a script project',
  'score.KR-D2.title': 'No defined place to run',
  'score.KR-D2.why':
    'A container or hosting setup (such as a Dockerfile or vercel.json) makes the app run on a server the way it runs locally.',
  'score.KR-D2.task.goal':
    'Define where the app runs: a Dockerfile, or the settings file of the hosting service you use.',
  'score.KR-D2.task.expected': 'The project has a container or hosting setup, and the app starts with it.',

  'score.KR-D3.pass': 'a pipeline tests every change on its own',
  'score.KR-D3.fail': 'nothing tests changes on its own',
  'score.KR-D3.na': 'this is a script project',
  'score.KR-D3.title': 'No continuous integration',
  'score.KR-D3.why':
    'Continuous integration (CI) runs the tests on every change, so a broken change is caught before release.',
  'score.KR-D3.task.goal': 'Add a CI workflow that runs the tests on every push (for example under .github/workflows).',
  'score.KR-D3.task.expected': 'The repository has a CI setup that runs the tests.',

  'score.KR-D4.pass': 'development and production are told apart',
  'score.KR-D4.fail': 'development and production are not told apart',
  'score.KR-D4.na': 'this is a script project',
  'score.KR-D4.title': 'Environments are not told apart',
  'score.KR-D4.why':
    'An app that cannot tell development from production may leave debug output or test settings on in production.',
  'score.KR-D4.task.goal':
    'Tell environments apart with a variable (such as NODE_ENV or APP_ENV) and tie the production settings to it.',
  'score.KR-D4.task.expected':
    'The code reads a variable that names the environment, or there is an environment-specific settings file.',
};
