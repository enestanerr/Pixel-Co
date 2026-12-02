# Gerçek yükleri kaydetme

Bu rehber Enes içindir (PLAN A1.10, docs/06 §2.3 "Doğrula"). Amaç: Claude Code'un gerçek kanca yüklerini ve telemetri günlüklerini bir kez kaydetmek, alan adlarını depodaki örnek veriyle (`fixtures/claude-code/2.1.329/`) karşılaştırmak. Kurulum sihirbazı A2'de geleceği için bağlantıyı sen elle ve geçici olarak kurarsın. Ajan senin ayar dosyana yazmaz.

## Ne nereye gider

- Kaydedici yalnız `127.0.0.1` üzerinde dinler. Gelen gövdeleri olduğu gibi `fixtures/private/<ad>.jsonl` dosyasına ekler. Bu klasör depoya girmez (`.gitignore`) ve ajanın okuması kapalıdır. POSIX'te klasör ve dosyalar yalnız sana açıktır (0700 ve 0600).
- Kancalar ve telemetri ayarı yalnız bir **deneme klasörünün** kendi ayar dosyasına (`.claude\settings.local.json`) girer. Böylece yalnız o klasörde açtığın oturumlar kaydedilir. Başka projelerdeki oturumlar, paralel oturumlar ve kullanıcı ayar dosyan (`~\.claude\settings.json`) bu işin dışında kalır.
- Ajan ham kaydı açmaz; yalnız aracın çıktısını görür. `--compare` ve `--shape` alan adlarını ve değer türlerini verir, değerlerin kendisini vermez. Alan adına benzemeyen anahtarlar (bir soru metni, serbest bir harita) `<anahtar>` olarak görünür.
- Her çıktıdan önce kayıt bellekte temizlenir: kullanıcı adın `demo`, proje klasörlerinin adları `proje1`, `proje2`… olur, e-postalar `demo@example.com` olur, sır süzgeci uygulanır. `--scrub` temizlenmiş bir kopya yazar; bu kopyada istem, dosya metni ve araç çıktısı yalnız uzunluk olarak kalır (`<42 karakter>`). Temizlenmiş kopya da depoya girmez.
- İçerik günlükleri (`OTEL_LOG_USER_PROMPTS` ve benzerleri) açılmaz. Ama kanca yükleri istem metnini ve araç girdilerini taşır; bu yüzden deneme klasöründe kişisel içerik ve gerçek sır bulunmasın.

## 1. Kaydediciyi başlat

Seyir klasöründe bir terminal aç:

```powershell
node tools/record.ts --name kayit1
```

Beklenen çıktı: `recording on http://127.0.0.1:47318 -> fixtures\private\kayit1.jsonl`. İlk çalıştırmada kayıt belirteci `fixtures/private/.record-token` dosyasına yazılır. Port doluysa `--port 47319` ekle ve sonraki komutlara da aynı `--port` değerini ver. Bu terminal kayıt bitene kadar açık kalsın. Aynı adla yeniden başlatırsan satırlar aynı dosyanın sonuna eklenir; temiz bir kayıt için yeni bir ad ver.

## 2. Deneme klasörünü hazırla

```powershell
New-Item -ItemType Directory "$HOME\seyir-deneme\.claude" -Force | Out-Null
```

Klasör boş başlar; içinde kişisel dosya ve gerçek anahtar olmasın. Kullanıcı ayar dosyana dokunulmadığı için yedek gerekmez.

## 3. Blokları ekle

İkinci bir terminalde, Seyir klasöründe:

```powershell
node tools/record.ts --settings --with-token | Set-Clipboard
```

Panoya aşağıdaki metin gelir. `<belirtec>` yerinde kayıt belirtecinin kendisi olur; belirteç ekrana basılmaz.

<!-- record-settings -->
```json
{
  "env": {
    "SEYIR_TOKEN": "<belirtec>",
    "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
    "OTEL_LOGS_EXPORTER": "otlp",
    "OTEL_METRICS_EXPORTER": "none",
    "OTEL_EXPORTER_OTLP_PROTOCOL": "http/json",
    "OTEL_EXPORTER_OTLP_ENDPOINT": "http://127.0.0.1:47318/ingest/otlp",
    "OTEL_EXPORTER_OTLP_HEADERS": "Authorization=Bearer <belirtec>",
    "OTEL_LOGS_EXPORT_INTERVAL": "2000"
  },
  "hooks": {
    "SessionStart": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "SessionEnd": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "UserPromptSubmit": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "PreToolUse": [{"matcher":"*","hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "PostToolUse": [{"matcher":"*","hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "PostToolUseFailure": [{"matcher":"*","hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "PermissionRequest": [{"matcher":"*","hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "PermissionDenied": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "Notification": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "SubagentStart": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "SubagentStop": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "TaskCreated": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "TaskCompleted": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "Stop": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "StopFailure": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "PreCompact": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "PostCompact": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}],
    "PostModelSwitch": [{"hooks":[{"type":"http","url":"http://127.0.0.1:47318/ingest/claude-code/hooks","timeout":2,"headers":{"Authorization":"Bearer $SEYIR_TOKEN"},"allowedEnvVars":["SEYIR_TOKEN"]}]}]
  }
}
```

Panodaki metni olduğu gibi `$HOME\seyir-deneme\.claude\settings.local.json` dosyasına yapıştır ve kaydet. Dosya yoksa oluştur; başka içerik ekleme. Sonra dosyanın geçerli JSON olduğunu denetle. Şu komut hata vermemeli:

```powershell
Get-Content "$HOME\seyir-deneme\.claude\settings.local.json" -Raw | ConvertFrom-Json | Out-Null
```

İsteğe bağlı olarak durum satırını da kaydedebilirsin. Aynı dosyada en dıştaki `{ }` içine şu satırı ekle (önceki satırın sonuna virgül koy) ve yolu kendi Seyir klasörünle değiştir. Port değiştiyse sonuna `--port 47319` ekle. Kayıt süresince bu klasörün durum satırında yalnız `rec` görünür.

```json
"statusLine": { "type": "command", "command": "node \"C:/yol/Seyir/tools/record.ts\" --statusline" }
```

## 4. Kayıt oturumu

Ayarlar oturum başında okunur. `$HOME\seyir-deneme` klasöründe yeni bir Claude Code oturumu aç: terminalde klasöre geçip `claude` yaz ya da VS Code'da bu klasörü aç. Klasöre güven onayı ver; onay verilmeden kancalar çalışmaz. Kayıt süresince bu klasörde başka oturum ya da otomatik iş (zamanlanmış görev, `claude -p` betiği) çalıştırma.

Her satır en az bir olayı tetikler. Sıra önemli değil.

| Yap | Gelmesi beklenen olay |
| --- | --- |
| Oturumu aç | `SessionStart` |
| Kısa bir istem yaz: "Merhaba, bu klasörde ne var?" | `UserPromptSubmit`, `Stop` |
| "README.md dosyasını oku" (dosya yoksa önce oluşturt) | `PreToolUse`, `PostToolUse` |
| "`node -e "process.exit(3)"` komutunu çalıştır" | `PostToolUseFailure` |
| Onay isteyen bir komut çalıştırt (varsayılan izin kipinde `git status` gibi); onay penceresinde biraz bekle, sonra onayla | `PermissionRequest`, `Notification` |
| "Bir alt ajanla bu klasördeki dosyaları say" | `SubagentStart`, `SubagentStop` |
| "İki maddelik bir görev listesi oluştur ve maddeleri bitir" | `TaskCreated`, `TaskCompleted` |
| `/compact` | `PreCompact`, `PostCompact` |
| `/model` ile başka bir modele geç | `PostModelSwitch` |
| Bir dakika hiçbir şey yazma | `Notification` |
| `/exit` | `SessionEnd` |

`PermissionDenied` yalnız otomatik izin kipinde, `StopFailure` yalnız API hatasında gelir; bunlar gelmezse sorun değil. Telemetri günlükleri iki saniyede bir gönderilir; `/exit` yazmadan önce birkaç saniye bekle.

## 5. Kaydediciyi durdur

Kaydedicinin terminalinde Ctrl+C'ye bas. Kayıt `fixtures/private/kayit1.jsonl` dosyasındadır.

## 6. Geri al

```powershell
Remove-Item "$HOME\seyir-deneme\.claude\settings.local.json"
```

Deneme klasörünün tamamını da silebilirsin. Kayıt sırasında açtığın oturumları kapat; açık bir oturum kancaları bitene kadar tutar. Kaydedici kapalıyken bu kancalar engellemeyen bir hata verir, işini durdurmaz. Kullanıcı ayar dosyana yazılmadığı için orada geri alınacak bir şey yoktur.

## 7. Karşılaştır

Ajana "kayıt hazır: kayit1" demen yeter. Ajan şu komutu çalıştırır ve yalnız çıktısını görür:

```powershell
node tools/record.ts --compare fixtures/private/kayit1.jsonl
```

Çıktıda beş liste vardır:

- `added`: gerçek yükte olup örnek veride olmayan alanlar.
- `missing`: örnek veride olup gerçek yükte gelmeyen alanlar.
- `changed`: iki tarafta türü farklı olan alanlar.
- `groupsOnlyRecorded`, `groupsOnlyFixtures`: yalnız bir tarafta görülen olaylar.

Ajan farkları örnek veriye elle işler; kayıttaki değerleri kopyalamaz.

`groupsOnlyFixtures` listesinde `otlp:` ile başlayan gruplar varsa telemetri bu klasörün ayarından açılmamış demektir; ajan bunu sana söyler. O zaman `env` bölümünü kullanıcı ayarına geçici olarak eklemek gerekir: önce `settings.json` dosyasını yedekle, kayıttan sonra yalnız eklediğin satırları adlarıyla sil. Yedeği körlemesine geri yükleme, çünkü kayıt sırasında başka bir oturumun eklediği ayarlar kaybolur.

## 8. Ham kaydı sil

Ajan karşılaştırmanın bittiğini söyleyince ham kaydı sil:

```powershell
Remove-Item fixtures\private\kayit1.jsonl
```

Kayıt belirteci (`fixtures/private/.record-token`) kalabilir; yalnız kaydediciyi açar.
