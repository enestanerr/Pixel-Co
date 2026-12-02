# 15 · Koruma ve kontrol

Buraya kadar Seyir yalnız izler. Bu doküman, kullanıcı açarsa **araya giren** özellikleri tanımlar: emniyet kemeri, bütçe freni, kontrol noktaları ve raporlar. Hepsi kapalı başlar (İ-03, İ-06).

## 1. İlkeler

- İzleme kancaları ile koruma kancaları ayrıdır. İzleme kancaları hiçbir zaman karar döndürmez; koruma kancaları ayrı adrese gider ve yalnız kullanıcı açtıysa kurulur.
- Koruma **kapalı başarısız olmaz**: Seyir cevap vermezse Claude Code'un kendi izin akışı aynen işler. Seyir, Claude Code'un izin sisteminin yerine geçmez; üstüne bir açıklama ve isteğe bağlı bir durdurma ekler.
- Engelleme kararı her zaman kurala ve kanıta dayanır, kullanıcıya gösterilir ve `guard.blocked` olayı olarak kaydedilir.
- Bir kural yanlış engellerse kullanıcı tek tıkla "bu oturumda bunu bir daha uyarma" diyebilir. Bu bir izin değildir: kural o oturumda o adım için susar; Claude Code kendi izin ayarlarına yine uyar.

## 2. Emniyet kemeri

Riskli bir komut çalışmadan önce kullanıcıya düz dille ne olacağını söyler.

### 2.1 Düzeyler

| Düzey | Davranış | Nasıl |
| --- | --- | --- |
| Kapalı | Hiçbir şey | — |
| **Anlat** (önerilen) | Riskli komutta Atölye'de ve bantta uyarı (U-08); komut engellenmez | İzleme olaylarından; ek kanca yok |
| Sor | Riskli komutta Claude Code'un izin sorusunu zorunlu kılar | `PreToolUse` kancası `permissionDecision: "ask"` ve `permissionDecisionReason` döndürür |
| Durdur | Seçili kurallarda komutu reddeder; neden ajana ve kullanıcıya yazılır | `PreToolUse` kancası `permissionDecision: "deny"` |

"Sor" ve "Durdur" için ayrı bir HTTP kanca kurulur: `POST /guard/claude-code/pre-tool-use`, eşleştirici `Bash|PowerShell|Write|Edit`, zaman aşımı 3 saniye. Cevap gövdesi:

```json
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "ask",
    "permissionDecisionReason": "Seyir: bu komut klasör siliyor (rm -rf dist). Geri alınamaz."
  }
}
```

Kurallar eşleşmezse cevap boş `204` olur ve Claude Code hiçbir şey olmamış gibi devam eder. Kancalar çakışırsa Claude Code'un önceliği: `deny` > `defer` > `ask` > `allow`. Seyir hiçbir zaman `allow` döndürmez: izin vermek Seyir'in işi değildir.

Eklenti kuruluysa (seviye 3) "Sor" düzeyi panoda daha iyi bir açıklama gösterebilir: mod `tool.call` olayında çağrıyı tutar, komutun ne yapacağını ve neye dokunacağını yazar, "Devam" ve "Vazgeç" düğmelerini çizer. Mod izin penceresinin kendisini değiştiremez; açıklamayı ondan önce gösterir.

### 2.2 Kurallar

| No | Kural | Tetik (komut sınıfı ya da yol) | Açıklama (Sade) |
| --- | --- | --- | --- |
| E-01 | Klasör silme | `cmd.delete-recursive`; hedef proje kökü, üst klasör ya da ev klasörüyse ağırlaştırılır | Bir klasörü içindekilerle birlikte siliyor. Geri alınamaz |
| E-02 | Geçmişin üzerine yazma | `cmd.git-force-push` | Sunucudaki kayıtlı geçmişin üzerine yazıyor; başkalarının işi kaybolabilir |
| E-03 | Son git kaydından sonraki işi silme | `cmd.git-reset-hard` | Son git kaydından beri yapılan değişiklikleri ya da git'e hiç eklenmemiş dosyaları siliyor; diske kaydedilmiş olsalar da gider |
| E-04 | Veritabanı silme ve sıfırlama | `cmd.db-drop`, `cmd.db-reset` | Veritabanından tablo ya da veri siliyor |
| E-05 | İndirip çalıştırma | `cmd.pipe-to-shell` | İnternetten indirdiği bir betiği doğrudan çalıştırıyor |
| E-06 | Sır dosyasına yazma | `Write` ya da `Edit` ve yol `isSensitivePath` | Parola ve anahtarların durduğu dosyayı değiştiriyor |
| E-07 | Proje dışına yazma | `Write` ya da `Edit` ve yol proje kökünün dışında | Bu projenin dışındaki bir dosyayı değiştiriyor |
| E-08 | Yayınlama | `npm publish`, `twine upload`, `docker push`, `vercel --prod`, `fly deploy`, `git push` ile `main`/`master` (ayarlanabilir) | İşi canlıya ya da paylaşılan bir yere gönderiyor |
| E-09 | Sır okuma ve dışarı gönderme | `.env` içeriğini okuyan komut ile aynı satırda `curl`, `nc`, `scp` | Gizli ayarları bir adrese gönderiyor olabilir |

Her kuralın düzeyi ayrı ayarlanır (varsayılan: hepsi "Anlat"; E-05 ve E-09 "Sor"). Sınıflandırıcı `packages/core/src/classify/` içindeki riskli kurallardır; E-06…E-09 A11'de eklenir.

Sınırı: bu kurallar kalıptır ve atlatılabilir (betik dosyasına yazıp çalıştırmak gibi). Arayüz emniyet kemerini güvenlik sınırı olarak sunmaz; "dikkatini çeker, garanti vermez" der.

## 3. Bütçe freni

Kullanıcı bir eşik koyar; Seyir yaklaşınca uyarır, isterse durdurur.

| Eşik türü | Örnek | Kaynak |
| --- | --- | --- |
| Oturum belirteci | Bu oturum 2 milyon belirteci geçmesin | `usage.request` toplamı |
| Günlük tutar (liste fiyatı) | Bugün 20 $ | `usage_rollup` |
| Sınır penceresi | 5 saatlik pencerenin %85'i | `usage.snapshot` |
| Proje belirteci | Bu proje toplam 30 milyon belirteç | `usage_rollup` |

Davranış düzeyleri: **uyar** (U-12; varsayılan) ve **tur sonunda durdur**. Durdurma şöyle çalışır: eşik aşıldıktan sonra gelen `UserPromptSubmit` kancasına `decision: "block"` ve neden döndürülür; çalışan tur kesilmez (yarım iş bırakmak eşiği aşmaktan kötüdür). Kullanıcı "bu kez devam" derse eşik o oturum için %20 yükselir.

Eşik yüzdesi dolduğunda (%80, %100) bir kez bildirim gider.

## 4. Kontrol noktaları

Projenin bir andaki halinin kaydı: git başvurusu, karne, harita özeti, varsa ekran görüntüleri, o ana kadarki kullanım.

Ne zaman alınır: kullanıcı elle; ajan `checkpoint` aracıyla; kendiliğinden (ayar açıksa) her plan adımı bittiğinde ve her oturum sonunda.

Aşamalara dağılım: kontrol noktası kaydı üç aşamada dolar. A8 kaydı ve etiketi getirir (`checkpoint` aracı). A10 elle alma düğmesini ve ekran görüntülerini ekler; görsel zaman tüneli bunlarla çalışır. A11 git başvurusunu, karneyi, harita özetini, kendiliğinden almayı ve iki nokta arasındaki fark ekranını ekler. `checkpoint` tablosu (docs/05 §5) ilk gereken aşamada kurulur; sonraki aşamalar boş kolonları doldurur. Eksik bölümü olan kontrol noktası geçerlidir ve eksiğini söyler ("git kaydı yok").

Git başvurusu:

- Çalışma ağacı temizse o anki commit.
- Değişiklik varsa Seyir **commit atmaz ve dal değiştirmez**. `git stash create` ile bir nesne üretir (çalışma ağacına ve dizine dokunmaz) ve onu `refs/seyir/checkpoints/<kimlik>` başvurusuna bağlar; böylece çöp toplanmaz ve kullanıcının geçmişinde görünmez. İzlenmeyen dosyalar bu yolla yakalanmaz; kontrol noktası bunu not eder.
- Git deposu yoksa kontrol noktası yalnız karne ve görüntü taşır.

Geri dönüş: Seyir **geri almaz**. Kontrol noktası ekranı iki nokta arasındaki farkı (dosya listesi ve fark) gösterir ve geri dönmek isteyen kullanıcıya hazır bir istek ya da komut verir. Claude Code'un kendi geri sarma özelliği oturum içi düzenlemeler için daha doğru araçtır; Seyir oraya yönlendirir. Gerekçe: bir izleme aracının kullanıcının çalışma ağacını değiştirmesi, yanlış gittiğinde telafisi en zor hatadır.

Temizlik: proje başına en çok 200 kontrol noktası; eskilerin başvurusu silinir.

## 5. Raporlar

Model çağırmadan, olaylardan üretilir (docs/07 §6'daki özetin genişletilmişi).

| Rapor | İçerik | Biçim |
| --- | --- | --- |
| Oturum raporu | Özet, turlar, değişen dosyalar (katmana göre), test sonuçları, kullanım, dikkat edilecekler, o oturumda kapanan ve açılan bulgular | Markdown, HTML |
| Gün raporu | O günün oturumları, projelere göre kullanım, biten plan adımları, karne değişimi | Markdown, HTML |
| Proje durumu | Plan ve ilerleme, tahmin, karne, açık eksikler, son kontrol noktasının görüntüleri | HTML (tek dosya, görseller gömülü) |

Kurallar: rapor sır süzgecinden geçmiş veriden üretilir; Uzman ayrıntı (komutlar, yollar) isteğe bağlıdır ve varsayılan kapalıdır, çünkü rapor başkasına gönderilmek içindir; rapor dosyası yalnız kullanıcının seçtiği yere yazılır, hiçbir yere yüklenmez.

## 6. Testler

| Kimlik | Kapsam |
| --- | --- |
| BRM-KORUMA | Her E- kuralı için tetikleyen ve tetiklemeyen girdi; düzeye göre cevap gövdesi; eşleşme yokken boş cevap; `allow` hiçbir koşulda dönmez |
| ENT-ALICI | Koruma ucu 3 saniyeyi aşmaz; motor meşgulken zaman aşımı Claude Code'u engellemez (cevap gelmezse eylem sürer) |
| BRM-KULLANIM | Bütçe eşikleri, bildirim sayısı, "bu kez devam" |
| ENT-DEPO | Kontrol noktası: temiz ağaç, kirli ağaç (çalışma ağacı ve dizin değişmeden kalır), git yok; başvuru temizliği |
| ALT-ANLATICI | Kayıtlı oturumdan üretilen rapor elle yazılmış beklenenle aynı; raporda sır ve komut metni yok |
| CNL-CC | Gerçek oturumda "Sor" düzeyi: `rm -rf` içeren komutta Claude Code izin sorar ve nedeni gösterir |
