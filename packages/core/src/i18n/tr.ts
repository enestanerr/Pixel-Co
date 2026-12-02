// Turkish message catalog. Every key here must exist in en.ts (compile-time check)
// with the same placeholders (BRM-DIL). The product name is never written here: use {app}.
import { agentsUiTr } from './agents-ui.ts';
import { bandTr } from './band.ts';
import { budgetTr } from './budget.ts';
import { checkpointsTr } from './checkpoints.ts';
import { contractTr } from './contract.ts';
import { desktopTr } from './desktop.ts';
import { findingsTr } from './findings.ts';
import { glossaryTr } from './glossary.ts';
import { guardTr } from './guard.ts';
import { guardUiTr } from './guard-ui.ts';
import { modTr } from './mod.ts';
import { narratorTr } from './narrator.ts';
import { previewTr } from './preview.ts';
import { previewUiTr } from './preview-ui.ts';
import { reportsTr } from './reports.ts';
import { scorecardTr } from './scorecard.ts';
import { shotsTr } from './shots.ts';
import { tasksTr } from './tasks.ts';
import { uiTr } from './ui.ts';

const base = {
  'common.unknown': 'Bilinmiyor',
  'common.measured': 'Ölçüm',
  'common.estimated': 'Tahmin',
  'common.lang.tr': 'Türkçe',
  'common.lang.en': 'İngilizce',
  'common.voice.simple': 'Sade',
  'common.voice.expert': 'Uzman',
  'cli.help.usage': 'Kullanım: {cli} <komut> [seçenekler]',
  'cli.help.commands': 'Komutlar:',
  'cli.error.unknownCommand': 'Bilinmeyen komut: {command}',
  'cli.error.unknownOption': 'Bilinmeyen seçenek: {option}',
  'cli.error.storeMigration':
    'Veri dosyası bu sürüme yükseltilemedi ve önceki hâliyle bırakıldı; önceki {app} sürümü onu açmayı sürdürür. Yükseltmeden önce alınan kopya {dir} klasöründe, adı {file}.bak- ile başlar.',
  'cli.error.storeTooNew': 'Veri dosyası bu sürümden yeni bir sürümle yazılmış; {app} uygulamasını güncelle.',
  'cli.help.import': 'import [--dir <klasör>]   Ajan kayıt dosyalarından geçmişi içe aktarır',
  'cli.import.none': 'Kayıt dosyası bulunamadı: {dir}',
  'cli.import.files': '{files} dosya bakıldı; {unchanged} dosyada yeni satır yok.',
  'cli.import.rate': 'Tanınan satır oranı: %{rate} ({recognized}/{lines}).',
  'cli.import.noLines': 'Okunacak yeni satır yok.',
  'cli.import.agent': '{agent}: {files} dosya; tanınan satır %{rate} ({recognized}/{lines}).',
  'cli.import.agent.none': '{agent}: {files} dosya; yeni satır yok.',
  'cli.import.waiting': '{n} dosya son 30 dakikada değişti; durulunca okunacak.',
  'cli.import.skipped':
    '{n} dosya atlandı: canlı izlenen bir oturum ya da zaten okunmuş bir dosyanın sıkıştırılmış kopyası.',
  'cli.import.unreadable': '{n} dosya okunamadı.',
  'cli.import.result': '{sessions} oturum, {events} olay eklendi.',
  'cli.import.usage':
    '{model}: {requests} istek · girdi {input} · çıktı {output} · önbellek okuma {cacheRead} · önbellek yazma {cacheWrite}',
  'cli.import.estimate': 'Kayıt dosyasından okunan belirteç sayıları tahmindir.',
  'cli.import.lowRate': '{agent} kayıt biçimi değişmiş olabilir; bazı bilgiler eksik kalabilir.',
  'cli.version': '{app} {version}',
  'cli.help.start': "start [--foreground] [--no-open]   Motoru başlatır, Atölye'yi tarayıcıda açar",
  'cli.help.stop': 'stop                       Motoru durdurur',
  'cli.help.status': 'status                     Motorun durumu, açık oturumlar, bağlantı seviyesi',
  'cli.help.setup':
    'setup [--agent <ajan>] [--level 1|2|3] [--contract <klasör>] [--undo] [--status-line] [--yes]   Ajan bağlantısını ya da projenin sözleşme bölümünü kurar, kaldırır',
  'cli.help.doctor':
    'doctor [--rebuild]         Sorun bildirirken yapıştırılacak tanı çıktısı; --rebuild özetleri olaylardan yeniden yazar',
  'cli.help.data': 'data export|delete         Kayıtları bir dosyaya aktarır ya da siler (silme motor durmuşken)',
  'cli.help.statusline': 'statusline [--wrap <komut>]   Durum satırı köprüsü (ajanın ayarından çağrılır)',
  'cli.help.hook':
    'hook <ajan>                   Komut kancalı ajanlar için kanca köprüsü (ajanın kancasından çağrılır)',
  'cli.help.replay':
    'replay <dosya> [--speed N]   Kayıtlı bir olay akışını çalışan motora oynatır; --print-feed tr|en motor olmadan anlatımı yazdırır',
  'cli.start.running': '{app} çalışıyor: {url}',
  'cli.start.link': 'Atölye açılmadıysa bu bağlantıyı kullan (5 dakika geçerli): {link}',
  'cli.start.timeout': 'Motor {seconds} saniyede başlamadı. Günlük: {log}',
  'cli.start.busy': 'Kayıtlar şu an siliniyor ya da yeniden kuruluyor; bitince yeniden dene.',
  'cli.start.portInUse':
    '{port} portu başka bir program tarafından kullanılıyor. Başka bir port için {env} değişkenini ayarla; port değişince kancalar eski portta kalır, kurulumu (setup) yeniden çalıştır.',
  'cli.start.foreground': 'Motor bu pencerede çalışıyor; durdurmak için Ctrl+C.',
  'cli.stop.notRunning': '{app} çalışmıyor.',
  'cli.stop.done': '{app} durduruldu.',
  'cli.stop.noAnswer': 'Motor durdurma isteğine cevap vermedi (pid {pid}, port {port}).',
  'cli.status.notRunning': '{app} çalışmıyor. Başlatmak için: {cli} start',
  'cli.status.running': '{app} çalışıyor · pid {pid} · {url}',
  'cli.status.sessions': 'Açık oturum: {count}',
  'cli.status.agent': '{agent}: seviye {level} · kancalar {hooks}',
  'cli.status.telemetry': 'kullanım ölçümü {state}',
  'cli.status.statusLine': 'durum satırı {state}',
  'cli.channel.on': 'açık',
  'cli.channel.partial': 'yarım',
  'cli.channel.off': 'kapalı',
  'cli.channel.foreign': 'başka hedefte',
  'cli.channel.wrapped': 'sarmalanmış',
  'cli.setup.level': 'Seviye {level} yok; hiçbir şey kurulmadı. --level 1, --level 2 ya da --level 3 ile çalıştır.',
  'cli.setup.agent': '{agent} adında bir ajan yok; hiçbir şey kurulmadı. Şunlardan birini seç: {choices}.',
  'cli.setup.agentLevel':
    '{agent} için yalnız 1. ve 2. seviye var, durum satırı yok; hiçbir şey kurulmadı. --level 1 ya da --level 2 ile çalıştır.',
  'cli.setup.commands': 'Çalıştırılacak komutlar (bu sırayla; ayar dosyaları sonra yazılır):',
  'cli.setup.commandsByPerson': 'Bu komutları kendin çalıştır; {app} hiçbirini çalıştırmaz:',
  'cli.setup.ran': 'Çalıştı: {command}',
  'cli.setup.commandFailed':
    'Bir komut hata verdi: {command}. Öncekiler çalıştı; ayar dosyalarına dokunulmadı. Kurulumu yeniden başlatabilirsin.',
  'cli.setup.commandFailed.backup':
    'Bir komut hata verdi: {command}. Öncekiler çalıştı; ayar dosyalarına dokunulmadı, komutlardan önce yedekleri alındı. Kurulumu yeniden başlatabilirsin.',
  'cli.setup.notRun': 'Çalıştırılmadı: {command}',
  'cli.setup.file': 'Dosya: {file}',
  'cli.setup.confirm': 'Bu değişiklik yazılsın mı? [e/H]',
  'cli.setup.needYes': 'Onay sorulamadı; uygulamak için --yes ekle.',
  'cli.setup.applied': 'Yazıldı: {file}',
  'cli.setup.backup': 'Yedek: {backup}',
  'cli.setup.cancelled': 'Hiçbir şey yazılmadı.',
  'cli.setup.changed': 'Dosya plan gösterildikten sonra değişti; hiçbir şey yazılmadı. Yeniden dene.',
  'cli.setup.expired': 'Planın süresi doldu; hiçbir şey yazılmadı. Yeniden dene.',
  'cli.setup.writeFailed': 'Ayar dosyası yazılamadı; dosya olduğu gibi kaldı.',
  'cli.setup.warning': 'Uyarı: {text}',
  'cli.engine.noAnswer': 'Motor isteğe cevap vermedi.',
  'cli.doctor.version': '{app} {version} · Node {node} · {platform}',
  'cli.doctor.home': 'Veri klasörü: {dir}',
  'cli.doctor.token': 'Bağlantı anahtarı dosyası: {state}',
  'cli.doctor.present': 'var',
  'cli.doctor.missing': 'yok',
  'cli.doctor.port': 'Port: {port} ({source})',
  'cli.doctor.source.env': 'ortam değişkeni',
  'cli.doctor.source.config': 'ayar dosyası',
  'cli.doctor.source.default': 'varsayılan',
  'cli.doctor.engine.running': 'Motor: çalışıyor (pid {pid}, port {port})',
  'cli.doctor.engine.stopped': 'Motor: çalışmıyor',
  'cli.doctor.engine.stale': 'Motor: eski kilit dosyası (pid {pid} çalışmıyor)',
  'cli.doctor.engine.maintenance': 'Motor: kapalı; kayıtlar siliniyor ya da yeniden kuruluyor (pid {pid})',
  'cli.doctor.engine.noAnswer': 'Motor: süreç var ama cevap vermiyor (pid {pid}, port {port})',
  'cli.doctor.store': 'Veritabanı: {size}',
  'cli.doctor.settings': 'Ajan ayar dosyası: {file} ({state})',
  'cli.doctor.settings.missing': 'yok',
  'cli.doctor.settings.invalid': 'geçerli JSON değil',
  'cli.doctor.settings.ok': 'okundu',
  'cli.doctor.uptime': 'Çalışma süresi: {uptime} · kuyrukta {queue} olay · başlangıçtan beri {dropped} olay atıldı',
  'cli.doctor.agentVersion': '{agent} sürümü: {version} ({channel} verisinden)',
  'cli.doctor.agentVersion.unknown': '{agent} sürümü: henüz bilinmiyor (ajan veri gönderince okunur)',
  'cli.doctor.format': '{channel}: son {window} kayıtta %{rate} tanındı (başlangıçtan beri {received} kayıt)',
  'cli.doctor.format.low':
    'Uyarı: {channel} kanalında tanınma oranı düşük; {agent} güncellenmiş olabilir, bazı bilgiler eksik gelebilir.',
  'cli.doctor.format.unknown': 'tanınmayan olaylar: {names}',
  'cli.doctor.format.missing': 'eksik zorunlu alanlar: {names}',
  'cli.doctor.format.invalid': 'okunamayan gövdeler: {names}',
  'cli.doctor.lastEvent': 'Son olay ({channel}): {ago} önce',
  'cli.doctor.rebuild.running': 'Motor çalışıyor; önce `{cli} stop` ile durdur.',
  'cli.doctor.rebuild.empty': 'Veritabanı yok; yeniden yazılacak bir şey yok.',
  'cli.doctor.rebuild.done':
    'Özetler ve kullanım toplamları olaylardan yeniden yazıldı (oturum: {sessions}, olay: {events}).',
  'cli.data.usage':
    'Kullanım: {cli} data export [--project <klasör|kimlik>] --out <dosya> · {cli} data delete [--project <klasör|kimlik>] [--yes]',
  'cli.data.empty': 'Kayıt yok; aktarılacak ya da silinecek bir şey yok.',
  'cli.data.running': 'Motor çalışıyor; silmek için önce `{cli} stop` ile durdur.',
  'cli.data.noProject': 'Bu proje kayıtlarda yok: {project}',
  'cli.data.exists': 'Bu dosya zaten var, üzerine yazılmadı: {file}',
  'cli.data.exported': 'Kayıtlar dosyaya aktarıldı: {file} (proje: {projects}, oturum: {sessions}, olay: {events}).',
  'cli.data.willAll':
    'Bu bilgisayardaki bütün kayıtlar silinecek: {projects} proje, {sessions} oturum; ekran görüntüleri, ayar yedekleri ve günlükler de. {app} ayarların ve kurulum kayıtları kalır; kurulum yine geri alınabilir.',
  'cli.data.willProject': 'Bu projenin kayıtları silinecek: {name} ({root}), {sessions} oturum ve ekran görüntüleri.',
  'cli.data.confirm': 'Silinsin mi? Geri alınamaz. [e/H]',
  'cli.data.needYes': 'Onay sorulamadı; silmek için --yes ekle.',
  'cli.data.cancelled': 'Silinmedi.',
  'cli.data.deleted': 'Silindi: {projects} proje, {sessions} oturum, {events} olay.',
  'cli.data.folders': 'Silinen klasörler: {folders}',
  'cli.data.copies': 'Veri dosyasının yükseltme öncesi kopyaları da silindi: {count}.',
  'cli.data.undoHint': 'Ajan ayarlarındaki girdiler yerinde duruyor; onları kaldırmak için: {cli} setup --undo',
  'cli.doctor.channel.hook': 'kancalar',
  'cli.doctor.channel.otel': 'kullanım ölçümü',
  'cli.doctor.channel.statusline': 'durum satırı',
  'cli.doctor.channel.transcript': 'kayıt dosyaları',
  'cli.statusline.on': '{app} ●',
  'cli.statusline.off': '{app} ○',
  'cli.replay.usage': 'Kullanım: {cli} replay <dosya> [--speed N | --print-feed tr|en]',
  'cli.replay.badLang': '--print-feed için tr ya da en ver.',
  'cli.replay.badSpeed': '--speed için 0 ile 1000 arasında bir sayı ver.',
  'cli.replay.unreadable': 'Dosya okunamadı: {file}',
  'cli.replay.empty': '{file} içinde oynatılacak satır yok.',
  'cli.replay.invalid': '{count} satır biçim dışı, atlandı: {lines}',
  'cli.replay.done': '{sent} gövde oynatıldı; {failed} başarısız, {skipped} atlandı.',
  'cli.help.scan': 'scan <klasör> [--json]     Projeyi tarar, harita özetini yazar; hiçbir şey saklanmaz',
  'cli.scan.usage': 'Kullanım: {cli} scan <klasör> [--json]',
  'cli.scan.notFolder': 'Klasör bulunamadı: {dir}',
  'cli.scan.failed': 'Klasör taranamadı: {dir}',
  'cli.scan.refused.remote': '{dir} bu bilgisayarda değil: ağ ve aygıt yolları hiç okunmaz.',
  'cli.scan.refused.broad':
    '{dir} bir proje için fazla geniş: sürücü kökü, ev klasörü, sistem klasörü ya da ajanın kendi verisi taranmaz.',
  'cli.scan.title': 'Harita: {dir}',
  'cli.scan.files':
    'Dosya: {files} · okunan satır: {lines} · okunmayan dosya: {skipped} · izlenmeyen bağlantı: {links}',
  'cli.scan.stack': 'Yığın: {list}',
  'cli.scan.subprojects': 'Alt projeler: {list}',
  'cli.scan.layers': 'Katmanlar (dosya sayısı): {list}',
  'cli.scan.libraries': 'Kütüphaneler: {count} · belki kullanılmayan: {unused}',
  'cli.scan.env':
    'Ortam değişkenleri: {count} · örnek dosyada olmayan: {missing} · tarayıcıya giden gizli adlı: {exposed}',
  'cli.scan.run': 'Çalıştırma komutları:',
  'cli.scan.runLine': '{kind}: {command} ({source}, {path})',
  'cli.scan.more': '… ve {count} komut daha',
  'cli.scan.coverage': 'Kapsam: {languages} · çözülemeyen içe aktarma: {unresolved} · kısmen okunan dosya: {partial}',
  'cli.scan.full': 'tam',
  'cli.scan.inventory': 'yalnız sayıldı',
  'cli.scan.none': 'yok',
  'cli.scan.root': 'kök',
  'cli.scan.truncated.file-limit': 'Dosya sınırında durdu; ulaşılmayan klasörler: {dirs}',
  'cli.scan.truncated.time-limit': 'Süre sınırında durdu; okunmayan klasörler: {dirs}',
  'cli.scan.time': 'Tarama {ms} ms sürdü; hiçbir şey saklanmadı, hiçbir yere gönderilmedi.',
  'api.error.unauthorized': 'Bağlantı anahtarı yok ya da yanlış.',
  'api.error.forbidden-origin': 'İstek yerel adresten gelmiyor.',
  'api.error.not-found': 'Kayıt bulunamadı.',
  'api.error.invalid-request': 'İstek biçimi geçersiz.',
  'api.error.conflict': 'Bu işlem şu durumda yapılamaz.',
  'api.error.outside-project': 'İstenen yol projenin dışında.',
  'api.error.file-hidden': 'Dosya hassas, ikili ya da çok büyük: içeriği gösterilmez.',
  'api.error.too-large': 'İstek gövdesi çok büyük.',
  'api.error.unavailable': 'Gereken bileşen yok.',
  'setup.blocked.invalidJson':
    'Ayar dosyası geçerli JSON değil; hiçbir şey yazılmayacak. Dosyayı düzeltip yeniden dene.',
  'setup.blocked.shape': 'Ayar dosyasındaki "{field}" alanı beklenen biçimde değil; hiçbir şey yazılmayacak.',
  'setup.blocked.link':
    'Ayar dosyası bir bağlantı; yerine yazmak bağı koparır, bu yüzden hiçbir şey yazılmayacak. Değişikliği bağın gösterdiği dosyada elle yap.',
  'setup.warn.disableAllHooks': 'Ayar dosyasında disableAllHooks açık: kancalar çalışmaz, canlı akış gelmez.',
  'setup.warn.otherPort': 'Kancalar başka bir porta ({port}) bağlı; kurulumu yeniden çalıştır.',
  'setup.warn.otherToken': 'Ayar dosyasındaki bağlantı anahtarı bu motorunkiyle uyuşmuyor; kurulumu yeniden çalıştır.',
  'setup.warn.statusOld':
    'Durum satırı komutu başka bir yolu gösteriyor; o yol artık yoksa satır boş kalır. Kurulumu yeniden çalıştır: {cli} setup --status-line',
  'setup.warn.managedDisableAll': 'Kurum ayarı bütün kancaları kapatıyor: canlı akış gelmez.',
  'setup.warn.managedHooksOnly':
    'Kurum ayarı (allowManagedHooksOnly) yalnız yönetilen kancalara izin veriyor; {app} kancaları çalışmaz.',
  'setup.plan.hooks.add':
    '{agent} her adımda bu bilgisayardaki {app} uygulamasına haber verecek ({events} kanca olayı). İnternete bir şey gitmez.',
  'setup.plan.hooks.update': '{app} kancalarının adresi {port} portuna taşınacak.',
  'setup.plan.token.add': 'Bağlantı anahtarı ayar dosyasının env bölümüne yazılacak; bu bilgisayardan çıkmaz.',
  'setup.plan.token.update': 'Ayar dosyasındaki bağlantı anahtarı yenisiyle değiştirilecek.',
  'setup.plan.telemetry.add':
    '{agent} istek başına kullanımı (belirteç sayıları; ajan veriyorsa maliyet) yalnız bu bilgisayardaki {app} uygulamasına gönderecek. İstem ve dosya içeriği gönderilmez.',
  'setup.plan.telemetry.update': 'Kullanım ölçümünün adresi ve bağlantı anahtarı güncellenecek.',
  'setup.plan.telemetry.conflict':
    'Başka değerle tanımlı, üzerine yazılmaz: {names}. Kullanım ölçümü kurulmayacak; {app} kancalar ve kayıt dosyalarıyla çalışır.',
  'setup.plan.telemetry.own':
    'Ayar dosyasında kendi kullanım ölçümü ayarın var; üzerine yazılmaz. {agent} kullanımı gelmez, canlı akış kancalarla sürer.',
  'setup.plan.statusLine.add':
    'Terminaldeki durum satırına kısa bir {app} satırı eklenecek; sınır yüzdesi buradan gelir.',
  'setup.plan.statusLine.wrap':
    'Durum satırı komutunuz sarmalanacak: çıktısı aynen kalır, sınır yüzdesi {app} uygulamasına da iletilir.',
  'setup.plan.statusLine.update':
    'Durum satırı komutu bu {app} kurulumunun yoluna taşınacak; sarmaladığı komutunuz aynen kalır.',
  'setup.plan.statusLine.unknown': 'Durum satırı tanınmayan bir biçimde; ona dokunulmayacak.',
  'setup.plan.nothing': 'Değişecek bir şey yok; bağlantı zaten kurulu.',
  'setup.plan.restart': 'Açık {agent} oturumları değişikliği yeniden başlatılınca görür.',
  'setup.plan.approveHooks': '{agent} içinde /hooks yaz ve yeni kancaları onayla; onaylayana dek canlı akış gelmez.',
  'setup.plan.hooks.command': '{app} kancaları yeni program yolundan çalışacak.',
  'setup.blocked.inlineHooks':
    '{file} içinde kendi kancaların var; kancalar iki dosyada olunca {agent} uyarı verir. Hiçbir şey yazılmayacak; kancalarını {hooksFile} dosyasına taşırsan kurulumu yeniden başlat.',
  'setup.blocked.hookCommand':
    '{app} programının ya da Node’un yolunda kanca komutuna yazılamayan bir işaret var (satır sonu, % ya da tırnak); hiçbir şey yazılmayacak. {app} uygulamasını bu işaretlerin olmadığı bir klasöre kur.',
  'setup.blocked.temporary':
    '{app} şimdi npx’in geçici klasöründen çalışıyor. Durum satırı ve kanca komutu o klasörü gösterir; npm klasörü silince bozulurlar. Bu yüzden hiçbir şey yazılmayacak. {app} programını kalıcı kurup kurulumu yeniden çalıştır.',
  'setup.blocked.noNode':
    'Bu bağlantı için bilgisayarda Node 24 ya da üstü gerekir; bulunamadı. Hiçbir şey yazılmayacak. Node’u kurup {app} uygulamasını yeniden aç.',
  'setup.warn.hooksOff':
    '{agent} ayarlarında kancalar ya da {app} kancaları kapatılmış; o ayarı kaldırana dek canlı akış gelmez.',
  'setup.warn.shell':
    '{agent} kancaları {shell} kabuğuyla çalıştırır; bu kabukta kanca her seferinde hata yazabilir. Kancalar sh, bash, zsh, dash ya da ksh için yazılır.',
  'setup.blocked.agentHome':
    '{agent} klasörünü gösteren {name} tam bir yol değil; {agent} onu her açıldığı klasöre göre arar. Hiçbir şey yazılmayacak: {name} değerini / ya da sürücü harfiyle başlayan bir yol yapıp kurulumu yeniden başlat.',
  'setup.undo.telemetry': '{app} kullanım verisi ayarı kaldırılacak.',
  'setup.manual.part':
    'Elle eklemek için bu parçayı {file} dosyasına koy; <token> yerine {tokenFile} dosyasındaki anahtarı yaz. Parça: {text}',
  'setup.undo.hooks': '{app} kancaları kaldırılacak ({count} işleyici).',
  'setup.undo.env': 'Şu ortam değişkenleri kaldırılacak: {names}.',
  'setup.undo.statusLine.restore': 'Durum satırı eski komutuna döndürülecek.',
  'setup.undo.statusLine.remove': '{app} durum satırı kaldırılacak.',
  'setup.undo.nothing': 'Kaldırılacak bir {app} bağlantısı yok.',
  'setup.plan.plugin.install':
    '{agent} için {app} eklentisi kurulacak: bant, pano, kancalar ve MCP kaydı tek pakette gelir. Kaynak klasör: {root}',
  'setup.plan.plugin.running':
    '{app} eklentisi çalışıyor: bandı son {minutes} dakikada bilgi istedi. Komut çalıştırılmayacak.',
  'setup.plan.plugin.installed':
    '{app} eklentiyi daha önce kurdu; yalnızca port ve bağlantı anahtarı yeniden verilecek. Kaynak klasör: {root}',
  'setup.plan.plugin.hooks':
    'Ayar dosyasındaki {app} kancaları kaldırılacak ({count} işleyici); aynı kancaları artık eklenti getirir.',
  'setup.plan.plugin.mcp': '{file} içindeki {app} MCP kaydı kaldırılacak; eklenti kendi kaydını getirir.',
  'setup.plan.plugin.keep': 'Kullanım ölçümü ve durum satırı ayar dosyasında kalır.',
  'setup.plan.plugin.stay':
    'Ayar dosyasındaki {app} kancaları ve {file} içindeki MCP kaydı, eklentinin kendi kancaları ve MCP bağlantısı çalışırken görülene dek yerinde kalır; ikisinden birden gelen aynı olay bir kez sayılır. Eklenti çalışınca seviye 3 kurulumunu bir kez daha başlat; ikisi o zaman kaldırılır.',
  'setup.plan.plugin.hooksStay':
    'Ayar dosyasındaki {app} kancaları ({count} işleyici), eklentinin kendi kancalarından haber gelene dek yerinde kalır; aynı olay bir kez sayılır. Eklentinin bandı göründükten sonra seviye 3 kurulumunu bir kez daha başlat.',
  'setup.plan.plugin.mcpStays':
    '{file} içindeki {app} MCP kaydı, eklentinin kendi MCP bağlantısından haber gelene dek yerinde kalır. Yeni bir {agent} oturumu açtıktan sonra seviye 3 kurulumunu bir kez daha başlat.',
  'setup.plan.plugin.byPerson.wrapper':
    '{app}, {agent} komutunu kendisi çalıştıramıyor ({file}). Aşağıdaki komutları kendin çalıştır.',
  'setup.plan.plugin.byPerson.missing':
    '{app}, {agent} komutunu bulamadı. Aşağıdaki komutları {agent} kurulu bir terminalde kendin çalıştır.',
  'setup.plan.plugin.again':
    'Eklenti çalışınca (yeni bir oturumda bant görününce) seviye 3 kurulumunu bir kez daha başlat; kancalar ve MCP kaydı, eklentiden haber geldikten sonra kaldırılır.',
  'setup.blocked.pluginRoot': 'Eklentinin klasörü bulunamadı ({file} yok); seviye 3 kurulamaz.',
  'setup.blocked.pluginRootShell':
    '{app} klasörünün yolunda ({root}) terminallerin farklı okuduğu bir işaret var ($, `, %, tırnak ya da satır sonu). Komutlar kopyalanınca başka türlü çalışacağı için gösterilmiyor. {app} uygulamasını bu işaretlerin olmadığı bir klasöre kur.',
  'setup.command.marketplaceAdd': '{app} klasörünü {agent} eklenti pazarı olarak ekler.',
  'setup.command.install': '{app} eklentisini bütün projeler için kurar.',
  'setup.command.configure':
    'Eklentiye portu ({port}) ve bağlantı anahtarını verir; ikisi de komut satırında görünmeden verilir.',
  'setup.command.configure.byPerson':
    'Port ({port}) ve bağlantı anahtarı istenir: ikisini {agent} içinde /plugin penceresinde, eklentinin ayarlarına gir. Anahtar şu dosyada yazılı: {tokenFile}',
  'setup.command.uninstall': '{app} eklentisini kaldırır.',
  'setup.command.marketplaceRemove': '{app} eklenti pazarını {agent} listesinden çıkarır.',
  'setup.undo.plugin': '{app} eklentisi kaldırılacak.',
  'setup.undo.plugin.manual': 'Eklentiyi {app} kurmadı; {agent} içinde /plugin penceresinden kaldırabilirsin.',
} as const satisfies Record<string, string>;

export const tr = {
  ...base,
  ...narratorTr,
  ...glossaryTr,
  ...uiTr,
  ...findingsTr,
  ...scorecardTr,
  ...tasksTr,
  ...contractTr,
  ...bandTr,
  ...modTr,
  ...previewTr,
  ...shotsTr,
  ...previewUiTr,
  ...guardTr,
  ...budgetTr,
  ...checkpointsTr,
  ...reportsTr,
  ...guardUiTr,
  ...agentsUiTr,
  ...desktopTr,
} as const;
