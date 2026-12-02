// The engine's words for the preview bench (docs/14 §2–§3, §6; decision 0030): the server's plain line,
// why a candidate is blocked, the try-out's refusals. The product name is never written here (use {app}).

export const previewTr = {
  'preview.note.starting': 'Uygulama başlatılıyor',
  'preview.note.running': 'Uygulama çalışıyor',
  'preview.note.joined': 'Çalışan uygulamaya bağlanıldı ({port} portu)',
  'preview.note.static': 'Durağan site {app} tarafından sunuluyor',
  'preview.note.failed': 'Uygulama başlarken hata verdi',
  'preview.note.timeout': 'Uygulama {seconds} saniye içinde portunu açmadı ve durduruldu',
  'preview.note.exited': 'Uygulama kapandı',
  'preview.note.stopped': 'Uygulama durduruldu',
  'preview.note.disconnected': 'Bağlantı kesildi; uygulamanın kendisine dokunulmadı',
  'preview.blocked.notFound':
    '{program} bu bilgisayarda bulunamadı. Komutu kendin çalıştırırsan {app} çalışan uygulamaya bağlanır.',
  'preview.blocked.shell':
    '{program} bu biçimde yalnız bir kabukla çalışır; {app} komutları kabuksuz başlatır. Komutu kendin çalıştırırsan {app} çalışan uygulamaya bağlanır.',
  'preview.blocked.outside': 'Komutun klasörü projenin dışında; {app} onu başlatmaz.',
  'preview.blocked.hidden':
    'Komutta gizlenmiş bir değer var; {app} yalnız tamamını okuyabildiğin bir komutu çalıştırır.',
  'preview.blocked.inline':
    '{program} bir kabuk ya da betik çalıştırıcı, ya da komut satırına yazılmış kodu çalıştırıyor; {app} böyle bir komutu başlatmaz. Komutu kendin çalıştırırsan {app} çalışan uygulamaya bağlanır.',
  'preview.blocked.network':
    'Komut uygulamayı yalnız bu bilgisayara değil ağa da açıyor; {app} yalnız bu bilgisayara bağlı bir sunucu başlatır. Komutu kendin çalıştırırsan {app} çalışan uygulamaya bağlanır.',
  'preview.blocked.unreadable':
    'Başlatma dosyasındaki bu girişte metni gizleyen ya da yönünü değiştiren karakterler var; {app} onu başlatmaz.',
  'preview.lastTest.passed': 'Son test koşusu geçti',
  'preview.lastTest.passedCount': 'Son test koşusu geçti: {passed}/{total}',
  'preview.lastTest.failed': 'Son test koşusu geçmedi',
  'preview.lastTest.failedCount': 'Son test koşusunda {total} testten {failed} tanesi geçmedi',
} as const;

export const previewEn: Record<keyof typeof previewTr, string> = {
  'preview.note.starting': 'Starting the app',
  'preview.note.running': 'The app is running',
  'preview.note.joined': 'Connected to the app already running on port {port}',
  'preview.note.static': 'The static site is served by {app}',
  'preview.note.failed': 'The app failed to start',
  'preview.note.timeout': 'The app did not open its port within {seconds} seconds and was stopped',
  'preview.note.exited': 'The app has stopped',
  'preview.note.stopped': 'The app was stopped',
  'preview.note.disconnected': 'Disconnected; the app itself was left running',
  'preview.blocked.notFound':
    '{program} was not found on this computer. Run the command yourself and {app} connects to the running app.',
  'preview.blocked.shell':
    '{program} runs this way only through a shell; {app} starts commands without one. Run the command yourself and {app} connects to the running app.',
  'preview.blocked.outside': "The command's folder is outside the project; {app} does not start it.",
  'preview.blocked.hidden': 'The command holds a hidden value; {app} only runs a command you can read in full.',
  'preview.blocked.inline':
    '{program} is a shell or a script host, or runs code written on its command line; {app} does not start such a command. Run the command yourself and {app} connects to the running app.',
  'preview.blocked.network':
    'The command opens the app to the network, not only to this computer; {app} starts only a server bound to this computer. Run the command yourself and {app} connects to the running app.',
  'preview.blocked.unreadable':
    'This launch file entry holds characters that hide text or change its direction; {app} does not start it.',
  'preview.lastTest.passed': 'The last test run passed',
  'preview.lastTest.passedCount': 'The last test run passed: {passed}/{total}',
  'preview.lastTest.failed': 'The last test run failed',
  'preview.lastTest.failedCount': 'In the last test run {failed} of {total} tests failed',
};
