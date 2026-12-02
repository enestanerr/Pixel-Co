// The desktop app's words (docs/21 §4, A13.2–A13.4, decision 0033): the tray, the questions it asks
// in its own dialogs, the preview window, and the update card the Connection page shows only inside
// the app. Keys `desktop.*` (the app's main process) and `ui.desktop.*` (the workshop). The product
// name is never written here (use {app}).

export const desktopTr = {
  'desktop.tray.running': '{app} çalışıyor',
  'desktop.tray.waiting': 'Seni bekleyen oturum: {count}',
  'desktop.tray.stopped': '{app} durdu: çıkıp yeniden aç',
  'desktop.tray.sessions': 'Açık oturum: {count}',
  'desktop.tray.session.working': '{project}: çalışıyor',
  'desktop.tray.session.waiting': '{project}: seni bekliyor',
  'desktop.tray.session.more': '{count} oturum daha',
  'desktop.tray.open': 'Atölye’yi aç',
  'desktop.tray.loginItem': 'Oturum açınca başlat',
  'desktop.tray.checkUpdates': 'Güncellemeleri denetle',
  'desktop.tray.quit': 'Çık',

  'desktop.login.question': 'Windows’a giriş yapınca {app} de başlasın mı?',
  'desktop.login.detail': 'Başlarsa ajanı sen bir şey açmadan izler. Bunu sonra tepsi menüsünden değiştirebilirsin.',
  'desktop.login.yes': 'Evet, başlasın',
  'desktop.login.no': 'Hayır',

  'desktop.start.failed': '{app} başlatılamadı.',
  'desktop.start.portInUse':
    '{app} için gereken {port} portunu başka bir program kullanıyor. O programı kapat, sonra {app} uygulamasını yeniden aç.',
  'desktop.start.log': 'Uygulamayı yeniden aç; yine açılmazsa sorun bildirirken bu günlüğü ekle: {log}',
  'desktop.start.broken': '{app} dosyaları eksik ya da bozuk; {app} uygulamasını yeniden kur.',
  'desktop.ok': 'Tamam',

  'desktop.preview.title': 'Önizleme · {origin}',

  'desktop.uninstall.notice':
    '{app} kaldırılacak. Atölye’de Bağlantı sayfasında “Bağlantıyı kaldır” demediysen İptal’e bas ve önce onu yap; uygulama gidince ajanların ayarlarındaki {app} girdilerini kaldırmak için Node.js ya da elle düzenleme gerekir. {home} klasörü kalır: kayıtların, ekran görüntüleri, günlükler ve ajan ayar dosyalarının tam kopyaları. İstemezsen kaldırdıktan sonra bu klasörü sil. Devam edilsin mi?',

  'desktop.update.none': 'Yeni sürüm yok; en son sürüm sende.',
  'desktop.update.found': 'Yeni sürüm var: {version}.',
  'desktop.update.foundNotice': 'Yeni sürüm var: {version}. Tepsi menüsünde Güncellemeleri denetle’den indirebilirsin.',
  'desktop.update.downloading': 'Yeni sürüm iniyor…',
  'desktop.update.ready': 'Yeni sürüm indi; tepsi menüsünden Çık deyince kurulur.',
  'desktop.update.failed': 'Güncelleme denetlenemedi ya da inmedi; sonra yeniden dene.',
  'desktop.update.noFeed': 'Bu sürümde güncelleme adresi yok; yeni sürümü yayın sayfasından indir.',

  'ui.desktop.updates.title': 'Güncellemeler',
  'ui.desktop.updates.what': 'Denetim yayın adresine yalnız uygulamanın adını ve sürümünü gönderir.',
  'ui.desktop.updates.version': 'Bu sürüm: {version}',
  'ui.desktop.updates.auto': 'Açılışta kendiliğinden denetle',
  'ui.desktop.updates.autoOff': 'Kapalı: denetim yalnız düğmeye basınca yapılır.',
  'ui.desktop.updates.check': 'Şimdi denetle',
  'ui.desktop.updates.checking': 'Denetleniyor…',
  'ui.desktop.updates.download': 'İndir, çıkınca kur',
} as const;

export const desktopEn: Record<keyof typeof desktopTr, string> = {
  'desktop.tray.running': '{app} is running',
  'desktop.tray.waiting': 'Sessions waiting for you: {count}',
  'desktop.tray.stopped': '{app} has stopped: quit and open it again',
  'desktop.tray.sessions': 'Open sessions: {count}',
  'desktop.tray.session.working': '{project}: working',
  'desktop.tray.session.waiting': '{project}: waiting for you',
  'desktop.tray.session.more': 'More sessions: {count}',
  'desktop.tray.open': 'Open the workshop',
  'desktop.tray.loginItem': 'Start when I sign in',
  'desktop.tray.checkUpdates': 'Check for updates',
  'desktop.tray.quit': 'Quit',

  'desktop.login.question': 'Start {app} when you sign in to this computer?',
  'desktop.login.detail':
    'If it starts, it watches the agent without you opening anything. You can change this later from the tray menu.',
  'desktop.login.yes': 'Yes, start it',
  'desktop.login.no': 'No',

  'desktop.start.failed': '{app} could not start.',
  'desktop.start.portInUse':
    'Another program is using port {port}, which {app} needs. Close that program, then open {app} again.',
  'desktop.start.log':
    'Open the app again; if it still does not start, attach this log when you report the problem: {log}',
  'desktop.start.broken': 'Some of {app}’s files are missing or damaged; install {app} again.',
  'desktop.ok': 'OK',

  'desktop.preview.title': 'Preview · {origin}',

  'desktop.uninstall.notice':
    '{app} will be removed. If you have not chosen “Remove the connection” on the workshop’s Connection page, press Cancel and do that first; once the app is gone, removing the {app} entries from the agents’ settings takes Node.js or editing by hand. The {home} folder stays: your records, screenshots, logs and full copies of the agents’ settings files. Delete it after removing the app if you do not want it. Go on?',

  'desktop.update.none': 'No new version: you have the latest one.',
  'desktop.update.found': 'A new version is out: {version}.',
  'desktop.update.foundNotice': 'A new version is out: {version}. Download it from Check for updates in the tray menu.',
  'desktop.update.downloading': 'The new version is downloading…',
  'desktop.update.ready': 'The new version is downloaded; it installs when you choose Quit in the tray menu.',
  'desktop.update.failed': 'The update could not be checked or downloaded; try again later.',
  'desktop.update.noFeed': 'This version has no update address; download the new version from the release page.',

  'ui.desktop.updates.title': 'Updates',
  'ui.desktop.updates.what': 'The check sends only the app’s name and version to the release address.',
  'ui.desktop.updates.version': 'This version: {version}',
  'ui.desktop.updates.auto': 'Check when the app opens',
  'ui.desktop.updates.autoOff': 'Off: a check happens only when you press the button.',
  'ui.desktop.updates.check': 'Check now',
  'ui.desktop.updates.checking': 'Checking…',
  'ui.desktop.updates.download': 'Download, install when I quit',
};
