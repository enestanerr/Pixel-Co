# 11 · Güvenlik görünümü ve sağlık karnesi

"Uygulamamdaki güvenlik alanları nerede ve nasıl önlem alındı?" ve "ne eksik?" sorularının cevabı (S4, S5). İkisi de haritanın üzerine kurulur ve aynı bulgu modelini kullanır.

## 1. Sınırlar

Bu bölüm ürünün dürüstlüğünün ölçüsüdür (İ-05, İ-12).

- Güvenlik görünümü **erken uyarıdır**, denetim değildir. Kalıp eşleştirir; veri akışı izlemez, çalışan uygulamayı sınamaz.
- Arayüz hiçbir yerde "güvenli" demez. En iyi durum cümlesi: "Baktığım yerlerde sorun görmedim; bakamadıklarım aşağıda."
- Her bulgunun kanıtı (dosya, satır, alıntı), güveni (`certain`, `likely`, `unsure`) ve "neden önemli" cümlesi vardır. Kanıtsız bulgu üretilmez.
- Her kuralın **alınmış önlem** karşılığı da gösterilir: yalnız eksikler değil, yerinde olanlar da ("Parolalar bcrypt ile özetleniyor: `auth/security.py:14`").
- Yanlış pozitif beklenir. Kullanıcı bir bulguyu gerekçeyle kapatabilir (`dismissed`); kapatılan bulgu puanı etkilemez ve listede ayrı durur.

## 2. Bulgu modeli

```ts
interface Finding {
  id: string                 // kural + kanıtın kararlı özeti
  rule: string               // 'G-04' ya da 'KR-C2'
  kind: 'risk' | 'safeguard' | 'gap'
  severity: Severity
  confidence: Confidence
  title: string              // ileti anahtarı
  why: string                // ileti anahtarı: neden önemli (Sade kip cümlesi)
  evidence: Evidence[]
  nodes: string[]            // haritadaki ilgili öğeler
  fix?: { taskTemplate: string; effort: 'small' | 'medium' | 'large' }
  state: 'open' | 'resolved' | 'dismissed'
}
```

Bir bulgu yeniden taramada kanıtı kaybolursa `resolved` olur ve "ne zaman, hangi oturumda kapandı" bilgisiyle saklanır.

Kimliğin biçimi (`<kural>:<16 onaltılık hane>`, satır numarası özete girmez), önem değerleri (`info` önlemler içindir), sınırlar ve yaşam döngüsünün ayrıntıları karar 0025'tedir. Kapatılan bulgu `reopen` ile geri açılır; kapanmış bulgunun kanıtı dönerse kendiliğinden açılır.

## 3. Güvenlik denetimleri

### 3.1 Liste

| No | Denetim | Nasıl bakar | Risk bulgusu | Önlem bulgusu |
| --- | --- | --- | --- | --- |
| G-01 | Koda gömülü sır | Sır süzgecinin kuralları kaynak dosyalarda (test ve örnek dosyalar düşük güvenle) | Anahtar ya da parola kaynakta (critical) | — |
| G-02 | Sır dosyası depoda | `.env` ailesi ve anahtar dosyaları git'te izleniyor mu (`git ls-files`) | İzleniyor (critical) | `.gitignore` kapsıyor |
| G-03 | Örnek ortam dosyası | `.env.example` var mı; kodda okunan değişkenleri kapsıyor mu | Yok ya da eksik (low) | Var ve tam |
| G-04 | Kimlik denetimsiz uç nokta | D-19: uçta ya da üstünde kimlik izi yok (§3.2) | Yazan uç denetimsiz (high), okuyan uç (medium); güven çoğu zaman `likely` | Denetim görülen uçların sayısı |
| G-05 | SQL birleştirme | Çalıştırma çağrısına (`execute`, `query`, `raw`, `$queryRawUnsafe`) giden dizgide f-dizgisi, `+`, `%`, şablon değişmezi | Var (high; `likely`) | Parametreli sorgu kullanımı |
| G-06 | Satır güvenliği | D-07 ve D-20: tablo var, RLS açılmamış ya da politika yok (Supabase ve PostgreSQL) | Supabase projesinde kapalı (high); Supabase'siz PostgreSQL'de kapalı (low; `unsure`, karar 0025) | Açık ve politika var |
| G-07 | İstemciye açık sır | Adı sır gibi duran değişken istemci önekiyle (`NEXT_PUBLIC_`, `VITE_`) ya da istemci paketinde model anahtarı kullanımı | Var (critical) | — |
| G-08 | Geniş CORS | `allow_origins=["*"]`, `origin: '*'`, `origin: true`; kimlik bilgisiyle birlikteyse daha ağır | Var (medium; kimlik bilgisiyle high) | Kısıtlı liste |
| G-09 | Hata ayıklama kipi | `debug=True`, `DEBUG = True`, `app.run(debug=True)`, üretim yapılandırmasında kaynak haritası | Var (medium) | Ortama bağlı |
| G-10 | Tehlikeli çalıştırma | `eval`, `exec`, `Function(`, `pickle.loads`, `yaml.load` (güvenli yükleyicisiz), `subprocess(..., shell=True)` ile değişken, `child_process.exec` ile şablon | Var (high; `likely`) | — |
| G-11 | Güvensiz HTML | `dangerouslySetInnerHTML`, `innerHTML =`, `v-html`, şablonda `\|safe` | Var (medium) | — |
| G-12 | Parola saklama | Parola alanı var ama özetleme kitaplığı (`bcrypt`, `argon2`, `passlib`, `scrypt`) kullanımı görünmüyor; `md5`/`sha1` ile parola | Var (high; `unsure`) | Özetleme görülüyor |
| G-13 | Belirteç imza sırrı | JWT sırrı dizgi olarak kodda; `verify=False`, `algorithms=['none']` | Var (critical) | Ortamdan okunuyor |
| G-14 | Bağımlılık açığı | OSV sonucu (dış istek açıksa) | Açık var (OSV önemine göre) | "Bilinen açık yok" (sorgu tarihiyle) |
| G-15 | Hız sınırı | Kimlik uçlarında (giriş, kayıt, parola sıfırlama) hız sınırlama kitaplığı ya da ara katman izi yok | Yok (medium; `unsure`) | Var |
| G-16 | Girdi doğrulama | Yazan uçlarda şema doğrulama izi yok (pydantic modeli, zod, joi, class-validator) | Yok (medium; `unsure`) | Var |
| G-17 | Dosya yükleme | Yükleme ucu var; tür ve boyut denetimi izi yok | Yok (medium; `unsure`) | Var |
| G-18 | Güvensiz aktarım ve çerez | `verify=False`, `rejectUnauthorized: false`; çerezde `httpOnly`/`secure` yok | Var (medium) | — |
| G-19 | Model katmanı | Kullanıcı girdisi doğrudan sistem istemine birleştiriliyor; model çıktısı `eval`, SQL ya da kabuğa gidiyor; model anahtarı istemcide | Var (high; `likely`) | Anahtar sunucuda |
| G-20 | Konteyner ve dağıtım | `Dockerfile` kök kullanıcıyla; sır `ENV` ya da `ARG` içinde; `docker-compose` içinde düz parola | Var (medium) | Kök olmayan kullanıcı |

Dilden bağımsız olanlar (G-01, G-02, G-03, G-14, G-20) her projede çalışır; diğerleri Python ve JS/TS içindir. Çalışmayan denetim "bu dil için bakamadım" diye listelenir (docs/10 §10).

### 3.2 Kimlik denetimi izi (D-19)

Bir uç noktanın `auth` değeri:

- `yes`: işleyicide ya da yönlendiricide tanınan bir iz var. İzler: FastAPI `Depends(...)` içinde adı `user`, `auth`, `token`, `current`, `require`, `verify` geçen bağımlılık, `Security(...)`; Flask ve Django `@login_required`, `@permission_required`, DRF `permission_classes`; Express/Hono/Fastify yolunda ya da `use` zincirinde adı `auth`, `protect`, `requireAuth`, `verifyToken`, `passport.authenticate` geçen ara katman; NestJS `@UseGuards`; Next.js işleyicisinde `getServerSession`, `auth()`, `currentUser()`, `cookies()` ile oturum okuma; `middleware.ts` eşleştiricisinin yolu kapsaması.
- `no`: uç noktanın dosyası ve bağlandığı yönlendirici zinciri tam çözümlendi ve hiçbir iz yok.
- `unsure`: zincir çözülemedi ya da genel ara katman olabilir.

Açık olması beklenen uçlar (`/health`, `/login`, `/register`, `/webhook*`, `/docs`, statik) `no` olsa da risk üretmez; "açık olması beklenir" notuyla listelenir. Bu liste `config.json` ile genişler.

Ek kurallar karar 0025 ve 0026'dadır: FastAPI'de `dependencies=[…]`, NestJS genel koruyucuları, eşleştiricisiz `middleware.ts`; kimlik izi taşımadığı bilinen ara katmanlar (`cors`, `helmet` ve ötekiler) `unsure` vermez; Django REST'in genel `DEFAULT_PERMISSION_CLASSES` ayarı `unsure` verir; tam açık uç listesi.

### 3.3 Görünüm

Güvenlik merceği alanlara ayrılır; her alanda önlemler ve riskler yan yanadır:

| Alan | Denetimler |
| --- | --- |
| Sırlar | G-01, G-02, G-03, G-07, G-13 |
| Kimlik ve yetki | G-04, G-12, G-15 |
| Veri | G-05, G-06 |
| Girdi ve çıktı | G-10, G-11, G-16, G-17 |
| Ağ ve yapılandırma | G-08, G-09, G-18, G-20 |
| Bağımlılıklar | G-14 |
| Yapay zekâ | G-19 |

Haritada riskli öğe küçük bir işaret taşır; işarete tıklamak bulguyu açar. Sade kipte her alanın başında tek cümle: "Sırlar: 1 ciddi sorun, 2 önlem yerinde."

## 4. Sağlık karnesi

Sekiz kategori, her biri 0–100. Her ölçüt ya geçer ya kalır ya da uygulanamaz (`n/a`); puan = geçen ölçütlerin ağırlıklı oranı. Uygulanamayan ölçüt paydadan düşer.

| Kategori | Ölçütler (ağırlık) |
| --- | --- |
| **Ç · Çalıştırma** | KR-C1 README var ve çalıştırma adımı içeriyor (3) · KR-C2 tek komutla kurulum (kilit dosyası var) (2) · KR-C3 çalıştırma komutu tanımlı (2) · KR-C4 örnek ortam dosyası tam (2) · KR-C5 sürüm sabitleme (`.python-version`, `engines`, `packageManager`) (1) |
| **T · Test** | KR-T1 test çatısı kurulu (2) · KR-T2 en az bir test var (3) · KR-T3 testler son oturumda koştu ve geçti (3) · KR-T4 uç noktaların en az yarısına dokunan test var (2) · KR-T5 kapsama ölçülüyor (1) |
| **G · Güvenlik** | KR-G1 açık `critical` yok (5) · KR-G2 açık `high` yok (3) · KR-G3, KR-G4, KR-G5: G-02, G-03, G-06 önlemleri yerinde (her biri 1) |
| **B · Belgeleme** | KR-B1 README'de amaç bölümü (2) · KR-B2 ortam değişkenleri belgelenmiş (1) · KR-B3 mimari ya da klasör yapısı anlatılmış (1) · KR-B4 ajan talimat dosyası var (`CLAUDE.md`, `AGENTS.md`) (2) |
| **Y · Yapı** | KR-Y1 biçimlendirici ve denetleyici yapılandırılmış (2) · KR-Y2 tip denetimi açık (2) · KR-Y3 içe aktarma döngüsü yok (1) · KR-Y4 500 satırı aşan kaynak dosya yok ya da az (1) · KR-Y5 çözülemeyen içe aktarma yok (1) |
| **S · Sürüm denetimi** | KR-S1 git deposu (3) · KR-S2 `.gitignore` var ve bağımlılık klasörlerini kapsıyor (2) · KR-S3 kaydedilmemiş değişiklik 24 saatten eski değil (1) · KR-S4 son 20 commit'in iletisi boş ya da tek sözcük değil (1) |
| **İ · İzlenebilirlik** | KR-I1 plan dosyası ya da bildirilmiş plan var (3) · KR-I2 ilerleme güncel (son oturumda adım durumu değişti) (2) · KR-I3 izlenebilirlik sözleşmesi ekli (1) · KR-I4 karar kaydı ya da değişiklik günlüğü var (1) |
| **D · Dağıtım** | KR-D1 derleme komutu tanımlı (2) · KR-D2 konteyner ya da barındırma yapılandırması var (2) · KR-D3 sürekli tümleştirme yapılandırması var (2) · KR-D4 üretim ile geliştirme ayarı ayrılmış (1) |

Gösterim:

- Kategori puanı bir çubuk ve bir cümleyle: "Test: 40 — test var ama son oturumda koşmadı".
- Genel puan yoktur. Tek sayı yanıltır; kullanıcı sekiz çubuğu görür. Sade kipte bunun yerine en zayıf iki kategori öne çıkar.
- Uygulanamayan kategori (örneğin betik deposunda Dağıtım) gri görünür ve "bu proje için geçerli değil" der.
- Karne her taramada yeniden hesaplanır ve kontrol noktalarında saklanır; zaman içindeki değişim küçük bir çizgi grafikle görünür.

Her ölçütün kesin "geçer" ve "uygulanamaz" tanımı karar 0025'teki tablodadır. Uç nokta, sayfa ya da web çatısı olmayan proje `script` sayılır; orada D kategorisi ve KR-C3 uygulanamaz.

Ölçüt kimlikleri `KR-` önekiyle başlar (karne) ve kategori harfiyle sürer; Türkçe harf kullanılmaz: Ç → C, İ → I. Örnek: `KR-T3`. Dedektör (D-), güvenlik denetimi (G-), tehdit (TH-) ve ilke (İ-) numaralarıyla karışmaması için önek zorunludur.

## 5. Eksikten göreve

Her açık bulgu ve kalan ölçüt bir **eksik**tir. Eksik listesi öneme, sonra emeğe göre sıralanır (önce ciddi ve kolay olan).

"Ajana gönder" görev metni üretir. Şablon ileti kataloğundadır ve kanıtları taşır:

```text
Görev: `orders` ve `payments` tablolarında satır güvenliği açık değil.

Kanıt:
- supabase/migrations/20261102_orders.sql:1  CREATE TABLE orders (…)   — ENABLE ROW LEVEL SECURITY yok
- supabase/migrations/20261102_orders.sql:18 CREATE TABLE payments (…) — politika yok

Beklenen: iki tablo için satır güvenliğini açan ve kullanıcının yalnız kendi kayıtlarını
okuyup yazmasını sağlayan yeni bir göç dosyası. Var olan göçleri değiştirme.
Bitince neyi değiştirdiğini ve nasıl sınadığını yaz.
```

Kurallar:

- Görev metni **ne yapılacağını** söyler, nasıl yapılacağını dayatmaz; kanıtı ve kabul ölçütünü verir.
- Metin kullanıcıya gösterilir ve düzenlenebilir; onaysız gönderilmez (docs/03 §7).
- Gönderim yolları: panoya kopyala (A7); VS Code'da istem kutusunu doldur (`vscode://anthropic.claude-code/open?prompt=…`; metin gönderilmez, yalnız kutuya yazılır) (A7); görev kuyruğu (A8); mod ile doğrudan (A9).
- Görev gönderildikten sonraki taramada bulgu kapanırsa eksik "kapandı" olur ve hangi oturumun kapattığı yazılır. Kapanmazsa "gönderildi, hâlâ açık" kalır.
- Birden çok eksik tek göreve toplanabilir ("Güvenlik: 3 ciddi bulguyu kapat"); toplu görevde en çok 5 bulgu.

## 6. Derin inceleme

Seyir'in kalıpları yüzeyseldir. Güvenlik merceğinin altında bir bağlantı: "Daha derin inceleme için ajanın güvenlik taramasını çalıştır." Bu, Claude Code'un kendi güvenlik inceleme komutunu ya da eklentisini öneren hazır bir istektir (R-06); Seyir sonucu yorumlamaz, yalnız oturumu izler.

## 7. Testler

| Kimlik | Kapsam |
| --- | --- |
| BRM-GUVENLIK | Her G- kuralı için risk üreten, önlem üreten ve hiçbir şey üretmeyen parça; güven düzeyi; beklenen açık uç listesi |
| BRM-KARNE | Her ölçüt için geçen, kalan ve uygulanamayan örnek; puan hesabı; uygulanamayan kategorinin paydadan düşmesi |
| ALT-GUVENLIK | "Kötü örnek" projede (docs/19 §5) ekili 20 sorunun her biri bulunur; "temiz örnek" projede `critical` ve `high` risk bulgusu çıkmaz; üretilen görev metinlerinde kanıtlar ve satır numaraları doğru |
