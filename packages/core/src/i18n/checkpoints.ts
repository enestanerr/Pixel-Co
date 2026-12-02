// The engine's words for checkpoints (docs/15 §4, decision 0031): the labels of the ones it takes by
// itself, and the ready request for going back to one. Keys `checkpoints.*`. The product name is never
// written here (use {app}).

export const checkpointsTr = {
  'checkpoints.label.step': 'Plan adımı bitti: {step}',
  'checkpoints.label.steps': '{count} plan adımı bitti: {steps}',
  'checkpoints.label.sessionEnd': 'Oturum bitti',
  'checkpoints.restore.prompt':
    "Projedeki dosyaları bir kontrol noktasındaki hâline geri getirmek istiyorum. Önce şunları bana göster ve onayımı bekle: son commit'ten beri yapılmış değişiklikler (komut onların üzerine yazar, geri gelmezler) ve git'in izlediği ama o noktada olmayan dosyalar (komut onları siler). Onay verirsem şu komutu çalıştır:\n`{command}`\nGit'e hiç eklenmemiş dosyalara dokunma. Bitince bana `git status` çıktısını göster.",
  'checkpoints.restore.noGit':
    '«{label}» adlı kontrol noktasına ({at}) geri dönmek istiyorum ama o noktanın git kaydı yok, bu yüzden hazır bir komut da yok. O andan bu yana değişen dosyaları listele. Hiçbir şeyi bana sormadan geri alma.',
} as const;

export const checkpointsEn: Record<keyof typeof checkpointsTr, string> = {
  'checkpoints.label.step': 'Plan step done: {step}',
  'checkpoints.label.steps': '{count} plan steps done: {steps}',
  'checkpoints.label.sessionEnd': 'Session ended',
  'checkpoints.restore.prompt':
    "I want to bring the project's files back to how they were at a checkpoint. First show me these and wait for my yes: the changes made since the last commit (the command writes over them and they do not come back) and the files git tracks that were not there at that point (the command deletes them). If I say yes, run this command:\n`{command}`\nDo not touch files never added to git. When done, show me `git status`.",
  'checkpoints.restore.noGit':
    'I want to go back to the checkpoint “{label}” ({at}), but that point has no git record, so there is no ready command. List the files that changed since then. Do not undo anything without asking me.',
};
