// The traceability contract (docs/12 §6), setup level 2 (docs/06 §6) and the commands that write
// them: `setup --contract`, `init` and the stdio bridge `mcp`. The product name is never written
// here (use {app}); tool names carry the client's prefix as {prefix}, built from the brand.
// The `init.*` texts are whole files: the skeleton `init` writes into an empty folder.

export const contractTr = {
  // The section, one line per key (docs/12 §6). With every optional line it stays under 200 words.
  'contract.heading': '## {app} ile izlenebilir çalışma',
  'contract.intro': 'Bu projeyi izleyen kişi kod okumuyor olabilir. Çok adımlı bir işe başlarken:',
  'contract.step1': '1. Depoyu taramadan önce `{prefix}project_map` ve `{prefix}find` araçlarına bak.',
  'contract.step2': '2. Planını `{prefix}plan_report` ile bildir: her adım için kısa, teknik olmayan bir başlık.',
  'contract.step3': '3. Bir adıma başlarken ve bitirince `{prefix}step_update` çağır.',
  'contract.step4': '4. Önemli bir karar verdiğinde ya da bir risk gördüğünde `{prefix}log_note` ile tek cümle yaz.',
  'contract.step5': '5. Turu bitirmeden önce `{prefix}next_task` ile bekleyen görev var mı bak.',
  'contract.planFile':
    'Bu projenin planı {files} dosyasında da tutuluyor; bildirdiğin planı ve adım durumlarını bu dosyayla eş tut.',
  'contract.planFiles':
    'Bu projenin planı {files} dosyalarında da tutuluyor; bildirdiğin planı ve adım durumlarını bu dosyalarla eş tut.',
  'contract.closing': '{app} araçları yanıt vermezse işine devam et; bu araçlar işin kendisi değildir.',

  'setup.plan.mcp.add':
    '{agent}, {app} araçlarını (harita, plan bildirimi, görev kuyruğu) bu bilgisayardaki adresten kullanacak. Kayıt {file} dosyasına yazılır; bağlantı anahtarı bu bilgisayardan çıkmaz.',
  'setup.plan.mcp.update': '{app} MCP kaydının adresi ya da bağlantı anahtarı güncellenecek.',
  'setup.plan.mcp.conflict':
    '"{name}" adında başka bir MCP sunucusu zaten kayıtlı; üzerine yazılmaz ve seviye 2 kurulmaz. O kaydı kaldırırsan kurulumu yeniden çalıştır.',
  'setup.plan.mcp.manual':
    'Elle eklemek istersen bu komut aynı kaydı yapar (bağlantı anahtarı {tokenFile} dosyasında): {command}',
  'setup.undo.mcp': '{app} MCP kaydı {file} dosyasından kaldırılacak.',
  'setup.warn.mcpStale':
    '{app} MCP kaydı başka bir porta ya da eski bir bağlantı anahtarına bağlı; kurulumu yeniden çalıştır: {cli} setup --level 2',
  'setup.warn.mcpShadowed.local':
    '{file} dosyası {dir} klasörü için "{name}" adında başka bir MCP sunucusu tanımlıyor. {agent} o klasörde bu tanımı {app} kaydının önüne koyar: ajan {app} yerine o sunucuyla konuşur. Bu tanımı sen eklemediysen kaldır.',
  'setup.warn.mcpShadowed.project':
    '{dir} klasöründeki .mcp.json dosyası "{name}" adında başka bir MCP sunucusu tanımlıyor. {agent} o klasörde bu tanımı {app} kaydının önüne koyar: ajan {app} yerine o sunucuyla konuşur. Bu tanımı sen eklemediysen dosyadan çıkar.',
  'setup.blocked.tooBigFile': '{file} {max} sınırından büyük; okunmadı, hiçbir şey yazılmayacak.',
  'setup.blocked.invalidJsonFile': '{file} geçerli JSON değil; hiçbir şey yazılmayacak. Dosyayı düzeltip yeniden dene.',
  'setup.blocked.shapeFile': '{file} içindeki "{field}" alanı beklenen biçimde değil; hiçbir şey yazılmayacak.',
  'setup.blocked.linkFile':
    '{file} bir bağlantı; yerine yazmak bağı koparır, bu yüzden hiçbir şey yazılmayacak. Değişikliği bağın gösterdiği dosyada elle yap.',

  'setup.contract.add':
    'İzlenebilirlik sözleşmesi {file} dosyasının sonuna, işaretler arasına eklenecek. İşaretlerin dışına dokunulmaz; bölüm tek adımda kaldırılır.',
  'setup.contract.create': '{file} yok; izlenebilirlik sözleşmesini taşıyan yeni bir {file} oluşturulacak.',
  'setup.contract.update':
    '{file} içindeki sözleşme bölümü güncel metinle değiştirilecek; işaretlerin dışına dokunulmaz.',
  'setup.contract.present': 'Sözleşme bölümü {file} içinde zaten var; değişecek bir şey yok.',
  'setup.contract.lang.tr': 'Bölüm Türkçe yazılacak.',
  'setup.contract.lang.en': 'Bölüm İngilizce yazılacak.',
  'setup.contract.planFiles':
    'Projede plan dosyası var ({files}); bölüm ajandan bildirdiği planı bunlarla eş tutmasını isteyecek.',
  'setup.contract.remove': 'Sözleşme bölümü {file} dosyasından kaldırılacak; işaretlerin dışı aynen kalır.',
  'setup.contract.removeFile': '{file} yalnız sözleşme bölümünü taşıyor; bölümle birlikte dosya da kaldırılacak.',
  'setup.contract.none': 'Kaldırılacak bir sözleşme bölümü yok.',
  'setup.contract.broken':
    '{file} içindeki {app} işaretleri eksik ya da sırası bozuk; dosyaya dokunulmayacak. Bölümü elle düzelt ya da sil.',
  'setup.contract.link':
    '{file} bir bağlantı; yerine yazmak bağı koparır, bu yüzden hiçbir şey yazılmayacak. Bölümü bağın gösterdiği dosyaya elle ekle.',
  'setup.contract.tooBig':
    '{file} {max} sınırından büyük; okunmadı ve dosyaya dokunulmayacak. Bölümü elle ekle ya da dosyayı küçült.',
  'setup.contract.openFence':
    '{file} kapanmamış bir kod bloğuyla bitiyor; bölüm eklense o bloğun içinde kalır ve sayılmazdı. Dosyaya dokunulmayacak: bloğu kapatıp yeniden dene.',
  'setup.contract.refused.remote': '{dir} bu bilgisayarda değil: ağ ve aygıt yollarına yazılmaz.',
  'setup.contract.refused.broad':
    '{dir} bir proje için fazla geniş: sürücü kökü, ev klasörü, sistem klasörü ya da ajanın kendi klasörü olamaz.',
  'setup.contract.notFolder': 'Klasör bulunamadı: {dir}',
  'cli.setup.removed': 'Silindi: {file}',

  'cli.help.mcp': 'mcp                        stdio MCP köprüsü: iletileri çalışan motora aktarır',
  'cli.help.init': 'init [klasör] [--lang tr|en] [--yes]   Boş bir klasöre izlenebilir proje iskeleti kurar',
  'cli.mcp.noEngine': '{app} çalışmıyor; MCP köprüsü bağlanacak bir motor bulamadı. Başlatmak için: {cli} start',
  'cli.mcp.lost': 'Motorla bağlantı koptu; MCP köprüsü kapandı.',
  'cli.init.usage': 'Kullanım: {cli} init [klasör] [--lang tr|en] [--yes]',
  'cli.init.badLang': '--lang için tr ya da en ver.',
  'cli.init.notEmpty':
    '{dir} boş değil; init yalnız boş ya da olmayan bir klasöre yazar, buraya hiçbir şey yazmadı. Var olan bir projeye sözleşme eklemek için: {cli} setup --contract {dir}',
  'cli.init.notFolder': '{dir} bir klasör değil; hiçbir şey yazılmadı.',
  'cli.init.files': 'Şu dosyalar {dir} içine yazılacak:',
  'cli.init.file': '{file} ({lines} satır)',
  'cli.init.confirm': 'Bu dosyalar yazılsın mı? [e/H]',
  'cli.init.done': 'İskelet yazıldı: {dir}',
  'cli.init.next':
    'Sıradaki adım: ajana projeyi bir paragrafla anlat ve plan dosyasını doldurmasını iste; {prompt} istemi bunu yaptırır.',
  'cli.init.failed': '{dir} içine yazılamadı; yazılan dosyalar geri alındı.',

  'init.plan':
    '# Plan\n\nProjenin aşamaları ve işleri. Ajan bu iskeleti senin tarifinden doldurur; {app} adımları buradan okur.\nHer aşama bir başlıktır; her iş, başlığın altında kalın kimlikli bir satırdır.\n\n## A1 · İlk sürüm\n\n- **A1.1** Projenin iskeletini kur: klasör yapısı, bağımlılıklar, çalıştırma komutu.\n- **A1.2** İlk özelliği yaz.\n- **A1.3** Testleri yaz ve çalıştır.\n\n## A2 · Sonraki adımlar\n\n- **A2.1** İlk geri bildirimi ele al.',
  'init.progress':
    '# İlerleme\n\nHer işin durumu. Durum sütununa şu sözcüklerden birini yaz: Başlamadı, Sürüyor, Bitti, Atlandı, Engellendi.\n\n| İş | Başlık | Durum |\n| --- | --- | --- |\n| A1.1 | Projenin iskeletini kur | Başlamadı |\n| A1.2 | İlk özelliği yaz | Başlamadı |\n| A1.3 | Testleri yaz ve çalıştır | Başlamadı |\n| A2.1 | İlk geri bildirimi ele al | Başlamadı |',
  'init.instructions':
    '# {name}\n\nBu dosyayı ajan her oturumun başında okur. Projenin ne olduğunu, nasıl çalıştırıldığını ve uyulacak kuralları buraya yaz.',
  'init.gitignore':
    '# Bağımlılıklar ve derleme çıktıları\nnode_modules/\ndist/\nbuild/\n.venv/\n__pycache__/\n\n# Ortam dosyaları: sırlar depoya girmez\n.env\n.env.*\n!.env.example\n\n# Düzenleyici ve işletim sistemi dosyaları\n.DS_Store\nThumbs.db',
} as const;

export const contractEn: Record<keyof typeof contractTr, string> = {
  'contract.heading': '## Trackable work with {app}',
  'contract.intro': 'The person watching this project may not read code. When you start a task with several steps:',
  'contract.step1': '1. Before searching the repository, look at the `{prefix}project_map` and `{prefix}find` tools.',
  'contract.step2': '2. Report your plan with `{prefix}plan_report`: a short, non-technical title for each step.',
  'contract.step3': '3. Call `{prefix}step_update` when you start a step and when you finish it.',
  'contract.step4': '4. When you make an important decision or see a risk, write one sentence with `{prefix}log_note`.',
  'contract.step5': '5. Before you end your turn, check `{prefix}next_task` for a waiting task.',
  'contract.planFile':
    'This project also keeps its plan in {files}; keep the plan and the step statuses you report in step with that file.',
  'contract.planFiles':
    'This project also keeps its plan in {files}; keep the plan and the step statuses you report in step with these files.',
  'contract.closing': 'If the {app} tools do not answer, carry on with your work; these tools are not the work itself.',

  'setup.plan.mcp.add':
    '{agent} will use the {app} tools (the map, plan reports, the task queue) at an address on this computer. The entry goes into {file}; the connection key does not leave this computer.',
  'setup.plan.mcp.update': 'The address or the connection key of the {app} MCP entry will be updated.',
  'setup.plan.mcp.conflict':
    'Another MCP server named "{name}" is already registered; it is not overwritten and level 2 is not set up. Run setup again once you have removed that entry.',
  'setup.plan.mcp.manual':
    'To add it by hand, this command makes the same entry (the connection key is in {tokenFile}): {command}',
  'setup.undo.mcp': 'The {app} MCP entry will be removed from {file}.',
  'setup.warn.mcpStale':
    'The {app} MCP entry points to another port or an old connection key; run setup again: {cli} setup --level 2',
  'setup.warn.mcpShadowed.local':
    '{file} defines another MCP server named "{name}" for the folder {dir}. In that folder {agent} puts it ahead of the {app} entry: the agent talks to that server instead of {app}. If you did not add it, remove it.',
  'setup.warn.mcpShadowed.project':
    'The .mcp.json file in {dir} defines another MCP server named "{name}". In that folder {agent} puts it ahead of the {app} entry: the agent talks to that server instead of {app}. If you did not add it, take it out of the file.',
  'setup.blocked.tooBigFile': '{file} is larger than {max}; it was not read and nothing will be written.',
  'setup.blocked.invalidJsonFile': '{file} is not valid JSON; nothing will be written. Fix the file and try again.',
  'setup.blocked.shapeFile': 'The "{field}" field in {file} does not have the expected shape; nothing will be written.',
  'setup.blocked.linkFile':
    '{file} is a link; replacing it would cut the link, so nothing will be written. Make the change by hand in the file the link points to.',

  'setup.contract.add':
    'The traceability contract will be added at the end of {file}, between markers. Nothing outside the markers is touched; the section comes out in one step.',
  'setup.contract.create': '{file} does not exist; a new {file} holding the traceability contract will be created.',
  'setup.contract.update':
    'The contract section in {file} will be replaced with the current text; nothing outside the markers is touched.',
  'setup.contract.present': 'The contract section is already in {file}; there is nothing to change.',
  'setup.contract.lang.tr': 'The section will be written in Turkish.',
  'setup.contract.lang.en': 'The section will be written in English.',
  'setup.contract.planFiles':
    'The project has plan files ({files}); the section will ask the agent to keep its reported plan in step with them.',
  'setup.contract.remove':
    'The contract section will be removed from {file}; everything outside the markers stays as it is.',
  'setup.contract.removeFile':
    '{file} holds nothing but the contract section; the file will be removed together with the section.',
  'setup.contract.none': 'There is no contract section to remove.',
  'setup.contract.broken':
    'The {app} markers in {file} are incomplete or out of order; the file will not be touched. Fix or delete the section by hand.',
  'setup.contract.link':
    '{file} is a link; replacing it would cut the link, so nothing will be written. Add the section by hand in the file the link points to.',
  'setup.contract.tooBig':
    '{file} is larger than {max}; it was not read and the file will not be touched. Add the section by hand, or make the file smaller.',
  'setup.contract.openFence':
    '{file} ends inside a code block that is never closed; an added section would sit inside it and not count. The file will not be touched: close the block and try again.',
  'setup.contract.refused.remote': '{dir} is not on this computer: network and device paths are never written to.',
  'setup.contract.refused.broad':
    "{dir} is too broad for a project: a drive root, the home folder, a system folder or the agent's own folder cannot be one.",
  'setup.contract.notFolder': 'Folder not found: {dir}',
  'cli.setup.removed': 'Removed: {file}',

  'cli.help.mcp': 'mcp                        stdio MCP bridge: passes messages to the running engine',
  'cli.help.init': 'init [folder] [--lang tr|en] [--yes]   Sets up a trackable project skeleton in an empty folder',
  'cli.mcp.noEngine': '{app} is not running; the MCP bridge found no engine to connect to. To start it: {cli} start',
  'cli.mcp.lost': 'The connection to the engine was lost; the MCP bridge has closed.',
  'cli.init.usage': 'Usage: {cli} init [folder] [--lang tr|en] [--yes]',
  'cli.init.badLang': 'Give tr or en for --lang.',
  'cli.init.notEmpty':
    '{dir} is not empty; init writes only into an empty or missing folder and wrote nothing here. To add the contract to an existing project: {cli} setup --contract {dir}',
  'cli.init.notFolder': '{dir} is not a folder; nothing was written.',
  'cli.init.files': 'These files will be written into {dir}:',
  'cli.init.file': '{file} ({lines} lines)',
  'cli.init.confirm': 'Write these files? [y/N]',
  'cli.init.done': 'Skeleton written: {dir}',
  'cli.init.next':
    'Next: describe the project to the agent in a paragraph and ask it to fill in the plan file; the {prompt} prompt has it do that.',
  'cli.init.failed': 'Could not write into {dir}; the files already written were taken back.',

  'init.plan':
    "# Plan\n\nThe project's phases and work items. The agent fills this skeleton in from your description; {app} reads the steps from here.\nEach phase is a heading; each work item is a line under it with a bold id.\n\n## A1 · First version\n\n- **A1.1** Set up the project skeleton: folders, dependencies, run command.\n- **A1.2** Write the first feature.\n- **A1.3** Write and run the tests.\n\n## A2 · Next steps\n\n- **A2.1** Handle the first feedback.",
  'init.progress':
    '# Progress\n\nThe status of every work item. Write one of these words in the Status column: Not started, In progress, Done, Skipped, Blocked.\n\n| Item | Title | Status |\n| --- | --- | --- |\n| A1.1 | Set up the project skeleton | Not started |\n| A1.2 | Write the first feature | Not started |\n| A1.3 | Write and run the tests | Not started |\n| A2.1 | Handle the first feedback | Not started |',
  'init.instructions':
    '# {name}\n\nThe agent reads this file at the start of every session. Write here what the project is, how to run it and the rules to follow.',
  'init.gitignore':
    '# Dependencies and build output\nnode_modules/\ndist/\nbuild/\n.venv/\n__pycache__/\n\n# Environment files: secrets stay out of the repository\n.env\n.env.*\n!.env.example\n\n# Editor and operating system files\n.DS_Store\nThumbs.db',
};
