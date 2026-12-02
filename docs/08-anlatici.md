# 08 · Anlatıcı

Anlatıcı, olayı kod bilmeyen birinin anlayacağı tek cümleye çevirir. Model çağırmaz (İ-02), aynı olaya her zaman aynı cümleyi verir (İ-11) ve Türkçe ile İngilizceyi aynı tablodan üretir (İ-09). Çalışan çekirdeği `packages/core/src/narrator/` ve `packages/core/src/classify/` altındadır.

## 1. Hat

```text
olay → araç sınıfı → (dosya rolü | komut sınıfı) → ileti anahtarı → şablon (dil) → cümle + ayrıntı + ton
```

Çıktı (`Line`): `key`, `text`, `detail?`, `tone` (`info`, `work`, `wait`, `good`, `bad`, `risk`). Sade kipte `text` yalnız cümledir ve `detail` bir dokunuşla açılır; Uzman kipte `text` cümle ve ayrıntıdır.

## 2. Dosya rolü

Yol kalıbından çıkar; ilk eşleşen kazanır (`fileRole`). Roller: `env`, `plan`, `test`, `migration`, `schema`, `deps`, `doc`, `prompt`, `style`, `api`, `page`, `component`, `config`, `code`.

Okuma ve yazma cümleleri role göre seçilir:

| Rol | Okurken | Yazarken |
| --- | --- | --- |
| `test` | Testleri inceliyor | Test yazıyor |
| `migration` | Veritabanı değişikliklerini inceliyor | Veritabanı değişikliği yazıyor |
| `schema` | Veri yapısını inceliyor | Veri yapısını değiştiriyor |
| `deps` | Kullanılan kütüphanelere bakıyor | Kütüphane listesini güncelliyor |
| `env` | Gizli ayar dosyasına bakıyor | Gizli ayar dosyasını değiştiriyor (ton: risk) |
| `plan` | Plana bakıyor | Planı ve ilerlemeyi güncelliyor |
| `doc` | Belgeleri okuyor | Belge yazıyor |
| `prompt` | Kodu okuyor | Yapay zekâ talimatlarını düzenliyor |
| `style` | Kodu okuyor | Görünümü düzenliyor |
| `api` | Kodu okuyor | Sunucu tarafındaki bir işlevi düzenliyor |
| `page` | Kodu okuyor | Bir ekranı düzenliyor |
| `component` | Kodu okuyor | Bir arayüz parçasını düzenliyor |
| `config` | Ayar dosyasına bakıyor | Proje ayarlarını değiştiriyor |
| `code` | Kodu okuyor | Kod yazıyor / Yeni bir dosya oluşturuyor |

Benzer adlı dosyalar o role düşmez (karar 0018):

- `.env.example`, `.env.sample` ve `.env.template` gizli ayar dosyası değil, ayar dosyasıdır (`config`).
- `.sql` dosyası yalnız iki durumda göçtür: göç klasöründe durur ya da göç adı taşır (`0004_ekle.sql`, `V4__ekle.sql`). `schema.sql` veri yapısıdır; öbür `.sql` dosyaları kod sayılır.
- Yolun yalnız son 1024 karakterine bakılır.

Her rol için, o role benzeyip ona düşmemesi gereken bir yol teste girer.

Harita kurulduktan sonra (A6) rol önce haritadan sorulur: haritada `api` katmanındaki bir dosya, yolu kalıba uymasa da "sunucu tarafı" diye anlatılır. Harita yoksa yol kalıbı kullanılır. Katman yalnız kodu düzeltir: yolu zaten ne olduğunu söyleyen dosya (`env`, `plan`, `test`, `migration`, `schema`, `deps`, `doc`, `prompt`, `style`, `config`) rolünü korur. Yol kalıbı `api`, `page`, `component` ya da `code` derse katman şöyle düzeltir:

| Katman | Rol |
| --- | --- |
| `api` | `api` |
| `frontend` | `component` (yol `page` diyorsa `page` kalır) |
| `test` | `test` |
| `docs` | `doc` |
| `config` | `config` |
| `service`, `data`, `ai`, `external`, `tooling` | yol kalıbının rolü |

## 3. Komut sınıflandırıcı

Kabuk komutları en bilgi verici ama en dağınık olaylardır. `classifyCommand(line)`:

1. Satırı tırnak dışındaki `&&`, `||`, `;` ve satır sonlarından böl.
2. `cd`, `export`, `source` gibi yön değiştirici parçaları at.
3. Her parçada önce **riskli kuralları** dene: borunun tamamında (`curl … | sh`) ve her aşamasında (`… | xargs rm -rf`).
4. Riskli değilse borunun **ilk** komutunu sınıfla; sarmalayıcıları soy (`sudo`, `timeout 900`, `uv run`, `npx`, `pnpm exec`, `python -m`, `ANAHTAR=değer`).
5. Parçalar arasında: riskli olan kazanır; yoksa en anlamlı olan; eşitlikte sonuncu (`git add -A && git commit` bir commit'tir).

| Anahtar | Örnek | Cümle (Türkçe) | Riskli |
| --- | --- | --- | --- |
| `cmd.test` | `pytest`, `npm test`, `vitest run`, `node --test`, `gotestsum` | Testleri çalıştırıyor | |
| `cmd.lint` | `ruff check`, `eslint`, `tsc --noEmit`, `prettier --check` | Kodu denetliyor | |
| `cmd.format` | `prettier --write`, `ruff format`, `black` | Kodu biçimlendiriyor | |
| `cmd.install` | `npm install x`, `uv add x`, `pip install x` | Kütüphane kuruyor (adı varsa: «Kütüphane kuruyor: x») | |
| `cmd.install-app` | `brew install x`, `winget install x` | Bilgisayara program kuruyor (adı varsa ekler) | |
| `cmd.build` | `npm run build`, `tsc`, `cargo build` | Projeyi derliyor | |
| `cmd.serve` | `npm run dev`, `uvicorn …` | Uygulamayı çalıştırıyor | |
| `cmd.docker` | `docker compose up` | Konteynerlerle çalışıyor | |
| `cmd.db-prepare` | `alembic revision`, `manage.py makemigrations`, `drizzle-kit generate` | Veritabanı değişikliği hazırlıyor | |
| `cmd.db-migrate` | `alembic upgrade head`, `prisma migrate dev` | Veritabanını güncelliyor | |
| `cmd.db-query` | `psql`, `sqlite3` | Veritabanını sorguluyor | |
| `cmd.db-drop` | `DROP TABLE`, `TRUNCATE TABLE` | Veritabanından tablo ya da veri siliyor | ✓ |
| `cmd.db-reset` | `prisma migrate reset`, `supabase db reset`, `manage.py flush` | Veritabanını sıfırlıyor | ✓ |
| `cmd.git-commit` | `git commit` | Değişiklikleri kaydediyor | |
| `cmd.git-push` | `git push` | Değişiklikleri sunucuya gönderiyor | |
| `cmd.git-force-push` | `git push --force` | Sunucudaki geçmişin üzerine yazıyor | ✓ |
| `cmd.git-reset-hard` | `git reset --hard`, `git clean -f`, `git checkout -- a.ts`, `git restore a.ts` | Kaydedilmemiş değişiklikleri siliyor | ✓ |
| `cmd.git-pull` | `git pull`, `git fetch`, `git clone` | Sunucudaki son hali alıyor | |
| `cmd.git-branch` | `git switch`, `git checkout dal`, `git branch` | Başka bir dala geçiyor ya da dal açıyor | |
| `cmd.git-merge` | `git merge`, `git rebase`, `git cherry-pick` | Dalları birleştiriyor | |
| `cmd.git-stash` | `git stash` | Kaydedilmemiş değişiklikleri kenara koyuyor | |
| `cmd.git-inspect` | `git status`, `git diff`, `git log` | Değişikliklere bakıyor | |
| `cmd.git-stage` | `git add`, `git restore --staged` | Kaydedilecek dosyaları seçiyor | |
| `cmd.gh` | `gh pr create` | GitHub ile çalışıyor | |
| `cmd.http` | `curl`, `Invoke-WebRequest` | Bir adrese istek gönderiyor | |
| `cmd.publish` | `npm publish`, `docker push`, `twine upload`, `vercel deploy --prod` | Projeyi herkese açık bir yere gönderiyor | ✓ |
| `cmd.secret-send` | `curl -F "file=@.env" …`, `scp .env.production …`, `cat .env \| nc …` | Gizli ayarları bir adrese gönderiyor olabilir | ✓ |
| `cmd.search` | `rg`, `grep`, `Select-String` | Projede arama yapıyor | |
| `cmd.read` | `cat`, `ls`, `Get-ChildItem` | Dosyalara göz atıyor | |
| `cmd.delete` | `rm a.txt`, `git rm`, `Remove-Item a.txt` | Dosya siliyor | |
| `cmd.delete-recursive` | `rm -rf`, `Remove-Item -Recurse` | Klasör siliyor | ✓ |
| `cmd.files-move` | `cp`, `mv`, `git mv`, `Copy-Item` | Dosyaları taşıyor ya da kopyalıyor | |
| `cmd.files-create` | `mkdir`, `touch`, `New-Item` | Dosya ya da klasör oluşturuyor | |
| `cmd.files-write` | `Set-Content`, `Out-File` | Bir dosyaya yazıyor | |
| `cmd.files-perm` | `chmod`, `icacls` | Dosya izinlerini değiştiriyor | |
| `cmd.pipe-to-shell` | `curl … \| sh`, `iex (iwr …)` | İnternetten indirdiği bir betiği çalıştırıyor | ✓ |
| `cmd.run-script` | `python a.py`, `./kur.ps1` | Bir betik çalıştırıyor | |
| `cmd.run-task` | `npm run x`, `make deploy` | Bir proje görevini çalıştırıyor | |
| `cmd.other` | tanınmayan | Bir komut çalıştırıyor | |

"Yalnız değişiklikler" süzgeci (docs/17 §2) şu satırları tutar: dosya yazma ve oluşturma; kütüphane ve program kurma; biçimlendirme; veritabanını hazırlama, güncelleme, silme ve sıfırlama; commit, gönderme, çekme, dal, birleştirme, kenara koyma ve dosya seçme; dosya silme, taşıma, oluşturma, yazma ve izin değiştirme; tonu `risk` olan her satır. Okuma, arama, derleme, test ve geçmişe bakma süzgeçte kalmaz. Her anahtar iki listeden birine yazılıdır; yeni bir anahtar listeye girmeden test geçmez (karar 0018).

Genişletme kuralı: tanınmayan komut yanlış bir cümleyle anlatılmaz; "Bir komut çalıştırıyor" denir. Yeni kural eklerken hem eşleşmesi hem **eşleşmemesi** gereken örnek teste girer. PowerShell komutları da tabloya girer (Enes'in ortamı Windows).

A3'te eklenenler (karar 0014, 0018):

- **Proje görevinin içi:** `npm run x` için `package.json` betiğine, `make x` için hedefin komutlarına bakılır ve asıl komut sınıflanır. 4096 karakterden uzun bir Makefile satırı okunmaz.
- **Konu çıkarma:** "Kütüphane kuruyor: fastapi, uvicorn".
- **Test sonucu:** koşunun sonucu çıktıdan okunur (docs/10 §8.4).

Test sonucu yalnız `cmd.test`, `cmd.run-script` ve `cmd.run-task` sınıflı kabuk komutlarında, çıktının son 64 KB'ından okunur. Saklanan şey geçen, kalan ve toplam sayıdır; çıktı saklanmaz (karar 0016).

## 4. Diğer olaylar

| Olay | Cümle | Ton |
| --- | --- | --- |
| `tool.finished`, başarısız, çıkış kodu var | Komut hata verdi (çıkış kodu N) | bad |
| `tool.finished`, başarısız, çıkış kodu yok | Bu adım başarısız oldu | bad |
| `tool.finished`, testler başarısız | N test başarısız oldu (M geçti) · atlanan varsa "…, K atlandı"; N = 1 ise tekil biçim | bad |
| `tool.finished`, kesildi | İşlem yarıda kesildi | bad |
| `tool.finished`, başarılı | (cümle yok; başlangıç cümlesinin yanına ✓ ve süre) | — |
| `permission.requested`; izin bildirimi | Devam etmek için iznini bekliyor | wait |
| `permission.denied` | İzin verilmedi | info |
| `turn.completed` | Bu turu bitirdi, sıra sende / Arka planda çalışan işler var, onları bekliyor | good / wait |
| `turn.failed` (`rate_limit`) | Kullanım sınırına takıldı | bad |
| `turn.failed` (`authentication_failed`) | Giriş sorunu yüzünden durdu | bad |
| `turn.failed` (`billing_error`) | Ödeme sorunu yüzünden durdu | bad |
| `turn.failed` (`max_output_tokens`) | Cevap çok uzadığı için kesildi | bad |
| `turn.failed` (`overloaded`, `server_error`) | Hizmet yoğun ya da arızalı olduğu için durdu | bad |
| `turn.failed` (diğer) | Bir hata yüzünden durdu | bad |
| `compact.started` | Konuşmayı özetleyip yer açıyor | info |
| `subagent.started`, `subagent.stopped` | Yardımcı ajan çalışmaya başladı / işini bitirdi | work / good |
| `session.started`, `session.ended` | Oturum başladı / Oturum kapandı | info |
| `prompt.submitted` | Yeni bir istek gönderdin | info |
| `plan.step` (bitti) | Bir adım tamamlandı: «başlık» | good |
| `note.logged` (`decision`) | Bir karar verdi: «metin» | info |
| `note.logged` (`note`) | Bir not düştü: «metin» | info |
| `note.logged` (`risk`) | Bir risk gördü: «metin» | risk |
| `guard.blocked` | Riskli bir adım durduruldu | risk |

## 5. Gruplama ve "şu an" kartı

Akış ham olay listesi değildir.

- **Tur başlığı:** her `prompt.submitted` yeni bir grup açar; başlığı isteğin önizlemesidir. İlk istemden önceki olaylar ayrı bir turdur, başlığı "Oturumun başı" olur (karar 0016).
- **Yardımcı ajan aracı:** Claude Code'un eski sürümlerindeki `Task` aracı da `delegate` sayılır: "Yardımcı ajana iş veriyor".
- **Tekil biçim:** sayı 1 ise katalogdaki `.one` anahtarı kullanılır ("1 tur", "Bir kez iznin beklendi").
- **Birleştirme:** art arda gelen aynı anahtarlı ve aynı tonlu satırlar tek satır olur. Sayılan şey dosyadır; aynı dosyaya birden çok kez dokunulduysa çağrı sayısı da yazılır: "Kodu okuyor (12 dosya)", "Kodu okuyor (2 dosya, 3 kez)". Dosyası olmayan çağrılarda (komutlar) yalnız çağrı sayısı yazılır. Araya başka anahtar girince yeni satır açılır (karar 0018).
- **Eşleme:** `tool.started` satırı, aynı `toolUseId` ile gelen `tool.finished` ile tamamlanır: süre ve ✓. Başarısızlık ise kendi satırıdır: çağrının bittiği yerde akışa eklenir ve birleştirilmez.
- **Aynı sinyal iki kez:** art arda gelen izin isteği ve izin bildirimi tek satırdır.
- **"Şu an" kartı:** bitmemiş en son araç satırı. Araç yoksa oturum durumunun cümlesi ("Düşünüyor", "İznini bekliyor", "Sıra sende"). 2 saniyeden kısa süren adımlar kartta yanıp sönmesin diye kart en az 1,5 saniye aynı cümleyi tutar. Atölye kartı yalnız ajan çalışırken gösterir (çalışıyor, arka planda, özetliyor); izin beklerken ya da sıra kullanıcıdayken evre sözcüğü ("Sınıyor") yanıltır.
- **Etkinlik evresi** (`phaseOf`): son 12 araç başlangıcının karışımından `exploring`, `building`, `testing`, `fixing`, `shipping`, `idle`. Kartın üstünde tek sözcükle görünür: İnceliyor, Yazıyor, Sınıyor, Düzeltiyor, Kaydediyor.

## 6. Sözlükçe

Sade kipte geçen her teknik sözcük için bir cümlelik açıklama; ileti kataloğunda `glossary.<terim>` anahtarıyla. İlk küme (en az 40 terim, iki dilde): bağımlılık, kütüphane, göç, tablo, uç nokta, API, sunucu, istemci, derleme, test, commit, dal, depo, ortam değişkeni, belirteç, bağlam penceresi, önbellek, alt ajan, kanca, MCP, konteyner, satır güvenliği, kimlik doğrulama, yetkilendirme, CORS, sır, bağımlılık açığı, göç geri alma, biçimlendirici, tip denetimi…

Kural: açıklama benzetme değil işlev söyler ve 160 karakteri geçmez. "Göç: veritabanının yapısını değiştiren, sırayla çalışan adım."

## 7. Anlatıcı+ (isteğe bağlı, model kullanır)

Kuralların veremediği iki şey var: bir turun **neden** yapıldığının özeti ve bir dosyanın ne işe yaradığının açıklaması. Bunlar kullanıcı açarsa modelle üretilir.

- Kaynak sırası: (1) eklentinin modu varsa `$.model.complete({ model: 'haiku', … })`; bu çağrı kullanıcının kendi planını ya da anahtarını kullanır (docs/13 §6). (2) Kullanıcının `config.json` içine yazdığı API anahtarı.
- Modele giden: tur içindeki cümleler (zaten süzülmüş), dosya adları, ajanın son mesajının önizlemesi. **Dosya içeriği ve komut çıktısı gitmez.**
- Çıktı arayüzde "yapay zekâ özeti" etiketiyle ve harcadığı belirteçle gösterilir; kurallı cümlenin yerini almaz, altına eklenir.
- Varsayılan kapalıdır; T1–T3'ün hiçbir kapısı buna bağlı değildir. Uygulaması B aşamasındadır (docs/25).

## 8. Yazım kuralları

- Şimdiki zaman, özne yok: "Testleri çalıştırıyor". İngilizcede `-ing`: "Running the tests".
- Kullanıcıya "sen" denir: "iznini bekliyor", "sıra sende".
- Cümlede dosya yolu, komut ya da kimlik olmaz; bunlar `detail` alanındadır.
- En çok 60 karakter.
- Yargı yok: "hata yaptı" değil "komut hata verdi"; "takıldı" değil "X dakikadır yeni bir şey olmadı".
- Aynı anahtarın iki dildeki şablonu aynı yer tutucuları taşır (BRM-DIL).

## 9. Testler

| Kimlik | Kapsam |
| --- | --- |
| BRM-KOMUT | Sınıflandırıcı: her anahtar için en az üç eşleşen ve bir eşleşmeyen örnek; riskli kuralların yanlış pozitifi; tırnak içi ayırıcılar; PowerShell örnekleri |
| BRM-ANLATICI | Her olay türü ve dosya rolü için iki dilde cümle; ton; Sade ve Uzman farkı; gruplama ve birleştirme |
| BRM-DIL | Her anahtar iki dilde dolu; yer tutucular eşit; 60 karakter sınırı; sözlükçe 160 karakter |
| ALT-ANLATICI | Üç kayıtlı oturumun akışı elle yazılmış beklenen satırlarla aynı (iki dil) |
