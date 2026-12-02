# 0031 · A11 koruma ve kontrol kuralları

- **Tarih:** 2026-11-22
- **Aşama ve iş:** A11 (A11.1–A11.7)
- **Durum:** Kabul edildi
- **Tür:** belgeden farklı davranış; doküman boşluğunu doldurma

## Bağlam

docs/15 araya giren özellikleri tanımlıyor: emniyet kemeri, bütçe freni, kontrol noktaları ve raporlar. Ama bazı noktaları açık bırakıyor:

- ayarların nerede durduğu;
- koruma kancasının nasıl kurulduğu;
- `ask` ve `deny` cevaplarının nasıl kaydedildiği ve hangi dilde yazıldığı;
- "bu oturumda izin ver"in nerede tutulduğu;
- bütçe türlerinin neyle ölçüldüğü;
- `git stash create`'in dizine dokunup dokunmadığı;
- raporun kişiye nasıl ulaştığı;
- uçların adları ve biçimleri.

Bu karar bunları sabitler. Sözleşme `packages/core/src/api/guard.ts`, `api/checkpoints.ts` ve `api/reports.ts` dosyalarında.

## Karar

### Ayarlar

1. **Ayarlar** `GET/PATCH /api/v1/settings`'te üç bölümle büyür:
   - `guard`: kural başına düzey ve E-08'in dalları;
   - `budget`: eşikler;
   - `checkpoints`: kendiliğinden alma.

   Ayarlar motorun `setting` tablosunda durur. Okunamayan değer varsayılan sayılır. `PATCH` her bölümü ayrı kabul eder: düzeyler kural kural birleşir, eşik listesi bütün olarak değişir, boş yama `422` alır. Her değişiklik günlüğe tek satır yazılır (karar 0026): bir düzey kuralıyla, eşik listesi yalnız sayısıyla, dallar yalnız sayısıyla. Eşik değeri ve dal adı günlüğe girmez.
2. **Düzeyler** `off`, `explain`, `ask`, `stop` (Kapalı, Anlat, Sor, Durdur). Varsayılan: hepsi `explain`, E-05 ve E-09 `ask` (docs/15 §2.2).
   - `off` o kuralın U-08 uyarısını da susturur.
   - `explain` yalnız uyarır.
   - `ask` ve `stop` yalnız koruma kancası kuruluysa etki eder. Kurulu değilse Atölye bunu söyler ve kurulumu önerir; o sırada motor yalnız anlatır.

### Koruma kancası

3. **Kurulum ayrı bir plandır:** `POST /api/v1/setup/guard/plan {agent, on}`. Fark, onay, yedek ve geri alma kurulumun var olan yolundan gider (`/setup/apply`). İki girdi kurulur, ikisi de belirteç başlığıyla ve `timeout: 3`:
   - `PreToolUse`: eşleştirici `Bash|PowerShell|Write|Edit`, adres `/guard/claude-code/pre-tool-use`;
   - `UserPromptSubmit`: adres `/guard/claude-code/user-prompt-submit`.

   Girdiler bağlantı seviyesinden bağımsızdır ve seviye 3'te de kullanıcı ayar dosyasında kalır. Eklentinin kancaları kişinin seçimiyle açılıp kapanamadığı için koruma oraya konmaz. Seviye 1–3 planları koruma girdilerine dokunmaz. `SetupChannels.guard` üç değer alır: `on`, `partial`, `off`.
4. **Koruma ucu** alıcılar gibi korunur:
   - belirteç ve `Host` denetimi; `Origin` başlığı olan istek reddedilir; gövde en çok 64 KiB.
   - **Kapalı başarısız olmaz.** Motor `GUARD_ANSWER_MS` (1,5 sn) içinde karar veremezse boş `204` döner. Bozuk gövde, bilinmeyen araç, eşleşmeyen kural ve iç hata da `204` alır.
   - `200` yalnız `ask` ya da `deny` taşır. Hiçbir yol `allow` döndürmez.
   - Eşleşen kuralın düzeyi `off` ya da `explain` ise cevap `204`'tür.
5. **Eşleşme çekirdekte saf bir işlevdir** (`packages/core/src/guard/`):
   - E-01…E-05 sınıflandırıcının riskli sınıflarından gelir.
   - E-01 hedefi proje kökü, kökün üstü ya da ev klasörüyse ağırlaştırılır (`heavy`).
   - E-06: `Write` ya da `Edit`, yol `isSensitivePath`.
   - E-07: `Write` ya da `Edit`, yol proje kökünün dışında. Kök bilinmiyorsa kural susar.
   - E-08: docs/15'teki yayın komutları ve ayarlı dallardan birine giden `git push`. Dal açıkça yazılmışsa (`origin main`, `HEAD:main`), `--all` ya da `--mirror` verilmişse, ya da dal yazılmamışken motorun bildiği o anki dal listedeyse.
   - E-09: aynı satırda `.env` dosyasını okuyan bir komut ile `curl`, `wget`, `nc`, `scp` ya da `Invoke-WebRequest`.

   Birden çok kural eşleşirse en sert düzey kazanır; eşitlikte küçük numara.
6. **Neden metni** motorun kendi dilindedir (bantla aynı kaynak, karar 0029 madde 19). Biçimi: `{app}: <sade açıklama> (<hedef>). <ek>`. Hedef sır süzgecinden geçer ve en çok 300 karakter olur; denetim ve yön karakterleri kaçışlı yazılır. `stop` metni ajana neden durdurulduğunu ve kişinin ne yapabileceğini söyler.
7. **Kayıt:** her `ask` ve `deny`, oturuma bağlı bir `guard.blocked` olayı olur (`decision: ask | deny`, `target` süzülmüş). Bütçe freninin `block` cevabı da `guard.blocked` olayıdır: `rule: budget:<eşik>`, `tool: prompt`.
8. **"Bu komuta bu oturumda izin ver":** `POST /api/v1/guard/allow {sessionId, rule, target}`. Motor bunu bellekte tutar ve yeniden başlayınca unutur.
   - Aynı oturumda, aynı kural ve aynı süzülmüş hedef için kural susar: kanca `204` alır, U-08 yeniden açılmaz.
   - Bu bir izin değildir: Claude Code'un kendi izin akışı aynen işler.
   - `GET /api/v1/guard` düzeyleri, kancanın durumunu ve izinleri verir.

### Mod

9. **Mod (seviye 3, A11.3):**
   - `tool.call`'da `Bash`, `PowerShell`, `Write` ve `Edit` için `POST /api/v1/mod/guard`'a sorar.
   - Cevap `ask` ise `$.ui.ask(metin, [Devam, Vazgeç])` ile kişiye sorar. "Devam" `next(e)` demektir: Claude Code'un kendi izin akışı sürer. "Vazgeç" ya da başka bir yazı `{ deny: metin }` olur.
   - Cevap `stop` ise `{ deny: metin }` döner.
   - Şu durumlarda mod çağrıyı olduğu gibi geçirir (`next(e)`): soru kapatıldı, oturum `-p` ile çalışıyor, motor 1,5 saniyede cevap vermedi, cevap bozuk ya da bir hata oldu.
   - Mod `allow` üretmez. Motorun cevabını elle denetler, çünkü paketinde zod yok (karar 0029 madde 18).

### Bütçe freni

10. **Bütçe freni:**
    - **Türler:**
      - `sessionTokens`: oturumun `usage.request` toplamı (Atölye'nin gösterdiği toplam);
      - `dayCost`: yerel takvim günü, liste fiyatı;
      - `windowPct`: son `usage.snapshot`'ın penceresi (`five_hour` ya da `seven_day`);
      - `projectTokens`: projenin toplamı.
    - **Bildirim:** eşik başına ve kapsam başına %80'de ve %100'de birer kez U-12.
    - **Durdurma:** `stop` eşiği %100'e varınca sonraki `UserPromptSubmit`'e `block` döner. Çalışan tur kesilmez.
    - **"Bu kez devam":** `POST /api/v1/budget/continue {sessionId}` o oturumun etkin sınırını her seferinde ilk sınırın %20'si kadar artırır (sınır × (1 + 0,2·n)). Artış bellekte tutulur.
    - **Henüz ölçülmeyen kaynak:** hiç görülmemiş bir sınır penceresi hiçbir şey açmaz ve durdurmaz (`known: false`).

### Kontrol noktaları

11. **Git başvurusu** yalnız `packages/engine/src/map/git.ts` üzerinden alınır.
    - Çalışma ağacı temizse başvuru `HEAD`'i gösterir. Bu da kaydedilir, çünkü yeniden yazılan geçmiş çöp toplanmasın.
    - Ağaç kirliyse `git stash create` dizinin **geçici bir kopyasıyla** (`GIT_INDEX_FILE`) çalışır. Böylece çalışma ağacı ve `.git/index` baytı baytına aynı kalır.
    - Nesne `git update-ref refs/seyir/checkpoints/<kimlik>` ile bağlanır. Bu bir dal değildir ve kullanıcının geçmişinde görünmez.
    - İzlenmeyen dosyaların sayısı not edilir.
    - Depo ya da commit yoksa `kind: none` olur, nedeniyle.
    - A6'nın git güvenlik kuralları aynen geçerlidir: işaret dosyaları, yapılandırma eklemeleri, `--no-lazy-fetch`, kancalar ve `fsmonitor` kapalı, süre sınırı.
12. **Karne, harita özeti ve kullanım:** alındığı andaki değerlerin kopyası tutulur (göç 9: `checkpoint` tablosuna `git`, `scorecard`, `map_summary`, `usage` sütunları). Eksik bölüm `missing`'de yazar; bölümsüz nokta da geçerlidir.
13. **Kendiliğinden alma** (`checkpoints.auto`, varsayılan kapalı):
    - açıkken her plan adımı `done` olduğunda ve her oturum bittiğinde nokta alınır;
    - `by: auto`, etiket katalogdan gelir;
    - aynı projede 60 saniye içindeki ikinci istek birleştirilir;
    - ekran görüntüsü yalnız sunucu çalışıyorsa alınır (A10).
14. **Temizlik:** 200 sınırı aşılınca silinen noktaların başvurusu `git update-ref -d` ile silinir. Seyir'in kendi önekinin dışındaki başvurulara dokunulmaz.
15. **Fark ekranı:** `GET /api/v1/projects/:id/checkpoints/:from/diff/:to`.
    - Liste `git diff --name-status -M` ile çıkar, en çok 500 dosya.
    - `?path=` tek dosyayı A6 biçiminde (`DiffFile`) verir; iki taraf da `git cat-file` ile okunur ve dosya ucunun kurallarından geçer.
    - **Geri dönüş:** Seyir çalıştırmaz. Kişiye iki şey verir:
      - ajan için hazır bir istek;
      - kopyalanacak bir komut: `git restore --source=<nesne> --worktree -- .`.

      Komutun sonradan eklenen dosyaları silmediği yanında yazar. Oturum içi düzenlemeler için Claude Code'un geri sarması önerilir.

### Raporlar

16. **Raporlar** model çağırmadan, olaylardan ve depodan üretilir:
    - **Uçlar:** `POST /api/v1/projects/:id/reports` (oturum, proje) ve `POST /api/v1/reports` (gün).
    - **Süzgeç:** her metin süzgeçten geçer. Uzman ayrıntısı kapalıyken raporda komut metni ve yol yoktur; katmanlar ve sayılar vardır.
    - **HTML:** tek dosyadır. `REPORT_HTML_CSP` meta etiketini taşır, betik içermez, her metni kaçışlıdır, görselleri `data:` olarak gömer.
    - **Teslim:** motor dosyayı cevap olarak verir (`Content-Disposition: attachment`, `nosniff`, `no-store`) ve hiçbir yere yazmaz. Atölye indirir; kişi yeri tarayıcının penceresinde seçer. Komut satırında `seyir report … --out <yol>` dosyayı kişinin verdiği yola yazar ve var olan dosyanın üzerine yazmaz.
    - **Biçim:** proje raporu yalnız HTML'dir (`422 detail: format`).

### Uçlar ve arayüz

17. **Uçlar:** hepsi var olan belirteç, `Host` ve `Origin` denetimleriyle (koruma uçları madde 4'teki gibi).

    | Uç | Ne yapar |
    | --- | --- |
    | `POST /guard/claude-code/pre-tool-use` | Koruma kancası |
    | `POST /guard/claude-code/user-prompt-submit` | Bütçe freni |
    | `GET /api/v1/guard` | Düzeyler, kancanın durumu, izinler |
    | `POST /api/v1/guard/allow` | Bu oturumda izin |
    | `POST /api/v1/setup/guard/plan` | Koruma kancasının kurulum planı |
    | `POST /api/v1/mod/guard` | Modun sorusu |
    | `GET /api/v1/budget` | Bütçe durumu |
    | `POST /api/v1/budget/continue` | "Bu kez devam" |
    | `GET /api/v1/projects/:id/checkpoints/:cid` | Kontrol noktasının ayrıntısı |
    | `GET /api/v1/projects/:id/checkpoints/:from/diff/:to` | İki nokta arasındaki fark |
    | `POST /api/v1/projects/:id/reports` | Oturum ve proje raporu |
    | `POST /api/v1/reports` | Gün raporu |
18. **Arayüzdeki yerler:**
    - Bağlantı sayfası: "Koruma" bölümü (kural başına düzey, kancanın durumu ve kurulumu, dallar) ve "Bütçe" bölümü.
    - Önizleme sayfasının zaman tüneli: noktanın ayrıntısı (git, karne, harita, kullanım) ve iki nokta arasındaki fark ile geri dönüş isteği.
    - Geçmiş sayfası: rapor düğmeleri.
    - Atölye'nin dikkat kartı: U-08'de "Bu komuta bu oturumda izin ver", U-12'de "Bu kez devam".

    Emniyet kemeri bölümü "dikkatini çeker, garanti vermez" der (docs/15 §2.2).

## Gerekçe

- Koruma kancasını izleme kancalarından ayrı bir planla kurmak, docs/15 §1'in "izleme kancası karar döndürmez" ilkesini dosyada da görünür kılar. Kişi korumayı kurmadan izlemeyi kullanabilir.
- Motor geç kalırsa sessiz kalır. Seyir'in yavaşlığı ajanı durdurmamalı; durdurma kararını yalnız kural verir.
- Dizinin geçici kopyası, `git stash create`'in dizin dosyasını yeniden yazmasını önler. "Çalışma ağacına ve dizine dokunmaz" sözü böylece baytı baytına tutar.
- Raporun dosyasını motorun değil kişinin yazması, "yalnız kullanıcının seçtiği yere" kuralını en kısa yoldan sağlar.

## Sonuçlar

- docs/18'e yeni uçlar, docs/05'e göç 9 eklendi.
- `guard.blocked` olayı isteğe bağlı `decision` alanını aldı; eski olaylar geçerli kalır.
- Uyarı listesine U-12 girdi (`attention`).
- Testler: BRM-KORUMA, ENT-ALICI, ENT-DEPO, BRM-KULLANIM, ALT-ANLATICI, GUV-SIR. CNL-CC "Sor" düzeyi yazılır, çalıştırılmaz.

## Ekler (uygulama sırasında, 2026-11-24)

Uygulama bu kararın birkaç yerini netleştirdi. Kararın özü değişmedi.

1. **Dal adı:** Koruma, etkin dalı `.git/HEAD` dosyasından kendisi okur (`guard/branch.ts`). Kanca 1500 ms içinde cevap vermek zorunda; bu yüzden git süreci başlatılmaz. Bu dosya okuması `map/git.ts` kuralının tek istisnasıdır. Çalışma ağacında (`worktree`) `gitdir` satırı izlenir. Ayrık `HEAD` ve okunamayan dosya için dal "bilinmiyor" sayılır; dalsız `git push` o zaman E-08 ile eşleşmez. Okuma bağlantı ve bağlantı noktası (junction) izlemez: her klasör önce `lstat` ile denetlenir. Ağ yolu ve aygıt kökü (UNC), sürücüye göreli yol (`D:x`) ve Windows'ta başka sürücüdeki `gitdir` reddedilir; dal o zaman da "bilinmiyor"dur.
2. **E-07:** Ajanın proje dışındaki kendi çalışma dosyaları kural dışında kalır: planları, yapılacaklar listeleri ve hafızası. Bu yollar bağdaştırıcıda tanımlıdır (`CLAUDE_CODE_WORK_FILES`).
3. **Geri alma:** Tam geri alma koruma kancalarının girdilerini de kaldırır; kurulum kaydında koruma satırı kapanır ve koruma `off` okunur. Yalnız belirteç silinip girdiler kalırsa (elle düzenleme) koruma `partial` okunur ve açık başarısız olur: ajan durmaz.
4. **Kontrol noktasının git kaydı:**
   - Genel ya da sistem git ayarlarındaki süzgeç sürücüleri (`filter.*`) kapatılmaz. Kapatılan yalnız depo ayarıdır.
   - SHA-256 depolar `none/failed` verir.
   - Kayıt arka planda alınır. Kişi noktayı aldıktan hemen sonra dosya değiştirirse, kayıt o değişikliği de tutabilir; aradaki süre git'in birkaç çağrısı kadardır.
   - Arayüz kayıt gelene kadar noktayı yeniden okur (2 s arayla, en çok 60 kez). İki nokta arasındaki farkı ancak ikisinin kaydı oturunca sorar.
5. **Fark:** Fark `diff-tree` ile çıkar. Kopyalanan dosya "eklendi" sayılır.
6. **Raporlar:**
   - Sade kipte yollar ve uç adresleri maskelenir.
   - HTML cevabı CSP üst bilgisini de taşır.
   - 422 cevabı iki durumda döner: türe uymayan biçim (`format`) ve geçersiz gün (`day`).
   - CLI'de `report project` projeyi `--dir` ile seçer. `--out` var olan dosyanın üstüne yazmaz.
7. **Mod:**
   - `-p` koşusunda kişiye soru sorulamaz. Bu yüzden "Sor" düzeyindeki çağrı geçer, "Durdur" düzeyindeki çağrı yine reddedilir.
   - Motorun cevabı 1,5 saniyede gelmezse ya da kişi soruyu kapatırsa çağrı olduğu gibi geçer.
8. **Bütçe:** Bir sıçramada birden çok eşik aşılırsa U-12 yalnız en yüksek eşik için bir kez duyurulur.
9. **Koruma kuralının bilinen sınırları** (A11 kapı raporu, `raporlar/kapi-A11.md`):
   - `MAX_COMMAND` sınırını aşan metin eşleşmez.
   - `$(…)` alt kabukları sınıflanmaz.
   - `iwr` ve `irm` takma adları E-09'da yanlış eşleşme verebilir.

10. **Geç cevap:** Koruma cevabı 1,5 saniyede çıkmazsa kanca ucu 204 döner, mod ucu boş cevap verir. O cevap sonradan çıksa da "soruldu" ya da "durduruldu" diye kaydedilmez.
11. **Mod kancaya bağlı:** Koruma kancası tümüyle kurulu değilken (`partial`, `off`) modun sorusu boş cevap alır. "Sor" ve "Durdur" o zaman yalnız açıklar (madde 2).
12. **E-07 istisnasının çapası:** Ajanın çalışma dosyaları (ek 2) yol çözüldükten sonra ajanın klasörüne göre sınanır. `..` ile dışarı çıkılamaz; başka bir projenin `.claude/tasks` klasörü istisna değildir.
13. **Kayıt tekrarı:** Aynı çağrıya verilen aynı cevap 10 saniye içinde bir kez kaydedilir (`RECORD_REPEAT_MS`). Kanca ve mod aynı çağrıyı birlikte sorabildiği için konmuştur.
14. **U-12 kimliği:** `<oturum>:U-12:<eşik>:<sıra>`. Sıra her yeni uyarıda artar; eşik değişince ya da uyarı kapanınca sonraki uyarı yeni kimlik alır.
15. **E-01'in "ağır" hali:** Silinen hedef proje kökü, onun üstündeki bir klasör, ev klasörü ya da bir sürücü kökü olunca E-01 ağır sayılır. Ağır hal düzeyi değiştirmez; cümle hedefi söyler.
16. **Fiyatı bilinmeyen gün:** Bugünün kullanımında fiyatı bilinmeyen bir satır varsa günün tutarı "bilinmiyor" sayılır. Tutar eşiği o gün ne uyarır ne durdurur; belirteç eşiği çalışmaya devam eder (İ-05).
17. **Kontrol noktasının kullanımı:** `missing` listesi A8 sözleşmesindeki dört bölümü adlandırır (`git`, `scorecard`, `map`, `shots`). Kullanım bu listede yoktur. Bir satırın fiyatı bilinmiyorsa kullanım detayda hiç yer almaz; sayı uydurulmaz. Bu, "eksiğini söyler" kuralının tek istisnasıdır.
18. **İzlenen `.env`:** Git kaydı izlenen dosyaları git'in kendi deposuna nesne olarak alır. İzlenen bir `.env` git'in zaten tuttuğu içeriktir; Seyir onu okumaz, fark ekranı hassas dosyayı vermez (docs/20 §7).
19. **Büyük gövde (madde 4'ten sapma):** 64 KiB'a kadar gövde `JSON.parse` ile okunur. Daha büyüğünü akışlı bir okuyucu JSON dilbilgisine göre izler ve yalnız kuralların baktığı alanları, her birini bayt sınırıyla tutar; en çok 64 MiB okur. Kesilen yol ya da kimlik düşer. Kesilen komut, tutulan kısmı `MAX_COMMAND`'den uzunsa sınanır; sonuç gövdenin tamamı okunmuş gibidir. Böylece 64 KiB'ı aşan bir `.env` yazması da E-06'ya takılır (16 MB'lık gövde 3 saniye içinde cevaplanır) ve 64 KiB'ı aşan istem de bütçe frenine ulaşır.
20. **E-06 yolu:** Çekirdekteki sözlüksel temizleyici (`cleanPath`) `.` ve `..` parçalarını çözer, ayırıcıları birleştirir; sürücü harfli ve POSIX yolları için çalışır. E-06 temizlenmiş ya da ham yol hassassa eşleşir. E-07 temizlenmiş yolu kullanır.
21. **Kesilmiş hedef:** Hedef 4096 karakteri ya da süzülmüş hali 300 karakteri aşarsa eşleşme `clipped` işaretlenir. "Bu oturumda izin ver" kesilmiş hedefe uygulanmaz; uyarı bunu `guardClipped` ile taşır ve Atölye bu uyarıda düğmeyi göstermez.
22. **Günlük:** "Bu oturumda izin ver" günlüğe `guard-allowed` (`setting: guard.<kural>`, oturum), "bu kez devam" `budget-continued` (`setting: budget.<eşik>`, oturum, yeni çarpan 1,2, 1,4…) satırı düşer. Hedef, komut, sınır ve belirteç yazılmaz. Ajanın bu uçları kendisi çağırabilmesi açık sorudur (ILERLEME §3, soru 7).
23. **Ajanın kontrol noktası:** Ajan (`checkpoint` aracı) bir projede 60 saniyede en çok bir git kaydı aldırır. Geri tutulan noktada `git` eksik kalır ve araç cevabı bunu söyler. Elle ve kendiliğinden alınan noktalar bu sınıra girmez.
24. **Geri dönüş isteği:** Git kaydı olmayan noktanın isteği noktayı etiketi ve motorun saatiyle (`2026-11-20 15:00 UTC+03:00`) adlandırır. Etiket tek satıra indirilir, süzülür, 120 karakterde kesilir.