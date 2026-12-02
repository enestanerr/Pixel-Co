// The engine's words for screenshots and the visual timeline (docs/14 §4–§5; decision 0030): why a
// checkpoint has no shots. The product name is never written here (use {app}).

export const shotsTr = {
  'shots.label.person': 'Elle alınan kontrol noktası',
  'shots.none.noServer': 'Uygulama çalışmıyordu; ekran görüntüsü alınmadı.',
  'shots.none.noBrowser': 'Bu bilgisayarda Edge ya da Chrome bulunamadı; ekran görüntüsü alınmadı.',
  'shots.none.launch': 'Tarayıcı başlatılamadı; ekran görüntüsü alınmadı.',
  'shots.none.timeout': 'Sayfalar {seconds} saniyede çekilemedi; ekran görüntüsü alınmadı.',
  'shots.none.failed': 'Hiçbir sayfanın ekran görüntüsü alınamadı.',
  'shots.none.disk': 'Ekran görüntüleri diske yazılamadı.',
  'shots.none.evicted': 'Ekran görüntüleri yer açmak için silindi (bütün görüntüler için sınır {limit} MB).',
  'shots.none.stopped': '{app} çekim bitmeden kapandı; ekran görüntüsü yok.',
  'shots.none.superseded': 'Daha yeni bir kontrol noktası çekildi; bunun ekran görüntüsü alınmadı.',
  'shots.none.notTaken': 'Bu kontrol noktası alınırken ekran görüntüsü çekilmedi.',
  'shots.done.missing': '{count} görüntü alınamadı (sayfa açılmadı ya da süre doldu).',
} as const;

export const shotsEn: Record<keyof typeof shotsTr, string> = {
  'shots.label.person': 'Checkpoint taken by hand',
  'shots.none.noServer': 'The app was not running; no screenshots were taken.',
  'shots.none.noBrowser': 'Neither Edge nor Chrome was found on this computer; no screenshots were taken.',
  'shots.none.launch': 'The browser could not be started; no screenshots were taken.',
  'shots.none.timeout': 'The pages could not be shot in {seconds} seconds; no screenshots were taken.',
  'shots.none.failed': 'No page could be shot.',
  'shots.none.disk': 'The screenshots could not be written to the disk.',
  'shots.none.evicted': 'The screenshots were removed to make room (the limit for all screenshots is {limit} MB).',
  'shots.none.stopped': '{app} stopped before the screenshots were done; there are none.',
  'shots.none.superseded': 'A newer checkpoint was shot instead; this one has no screenshots.',
  'shots.none.notTaken': 'No screenshots were taken when this checkpoint was kept.',
  'shots.done.missing': 'Screenshots not taken: {count} (the page did not open or time ran out).',
};
