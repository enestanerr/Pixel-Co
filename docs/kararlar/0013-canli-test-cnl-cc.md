# 0013 · Canlı test CNL-CC

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A2 kapısı
- **Durum:** kabul edildi
- **Tür:** doküman boşluğunu doldurma

## Bağlam

docs/19 §7 CNL-CC adımlarını tanımlar ve şunu ister: "Her canlı koşu kanca yüklerini kaydeder ve docs/06 §2.3 tablosuyla karşılaştırır." Kapı aracı, kapıda adı geçen her grup için en az bir test dosyası arar. Yazarken dört soru çıktı:

1. Kanca yüklerini kaydetmek, gerçek oturum verisini diske taşır. Proje kuralına göre bu veri depoya giremez.
2. Testi kim kurar? Proje kuralına göre gerçek ayar dosyasına yalnız Enes yazar, o da `seyir setup` ile.
3. Bazı adımların karşılığı A2'de henüz yok: anlatım satırları A3'te, U-01 uyarısı ve sınır penceresi A4'te gelir.
4. "Geri alınca dosya anlamca aynı" nasıl ölçülür? Dosyayı yazdırmak, `env` içindeki sırları ekrana döker.

## Karar

1. **Dosya ve komut.** Test `tools/live/cnl-cc.test.ts` dosyasıdır. `pnpm test:live [GRUP]` komutu `tools/live/run.ts` üzerinden çalıştırır. Kapı bu testi koşmaz. Dosyanın var olduğunu denetler ve raporda "çalıştırılmadı" yazar. Vitest bu klasörü dışarıda bırakır.
2. **Test hiçbir şey yazmaz, oturum başlatmaz.** Her adımı söyler, Enter bekler, sonra motorun API'sinden okur. Kurulumu `seyir setup` ile, geri almayı `seyir setup --undo` ile Enes yapar. Bağlantı zaten kuruluysa test başlamaz ve önce `--undo` ister. Böylece karşılaştırma kurulumdan önceki dosyayla yapılır.
3. **Karşılaştırma yalnız adlar üzerinden yapılır.** Test kanca yükü kaydetmez. Motorun biçim bekçisi (karar 0011) kanal başına bilinmeyen olay adlarını, eksik zorunlu alanları ve okunamayan gövdeleri sayar. Test bunları sağlık ucundan okur ve listeler. Ham yük kaydı gerekirse A1.10'daki `tools/record.ts` kullanılır. O kayıt `fixtures/private/` dışına çıkmaz.
4. **Geri alma özetle karşılaştırılır.** Ayar dosyasının anahtarları sıralanır ve SHA-256 özeti, kurulumdan önce ve geri almadan sonra alınır. Dosya yoksa `{}` sayılır. Fark varsa yalnız üst düzey anahtar adları yazılır, değerler yazılmaz.
5. **Sonraki aşamaların adımları "henüz yok" diye listelenir.** Bunlar anlatım satırları (A3), U-01 uyarısı (A4) ve sınır penceresi ölçümü (A4). O aşamalarda test genişletilir.
6. **İstemciye üç okuma yöntemi eklendi:** `sessions`, `session`, `events`. `runtime.test.ts` içindeki içe aktarma testi bu yöntemleri de sınar.

## Doğrulama

Test, geçici bir motora karşı koşuldu. Motorun `SEYIR_HOME` ve `CLAUDE_CONFIG_DIR` klasörleri geçiciydi. Bir sürücü, her Enter isteminde kayıtlı `alt-ajan-izin` akışının ilgili parçasını gönderdi ve kurulumla geri almayı CLI ile yaptı. Sonuç: 13 adımın 10'u geçti, 3'ü "henüz yok" çıktı, çıkış kodu 0 oldu. Gerçek Claude Code ile koşu Enes'e kalır ("Bekliyor").

## Seçilmeyen seçenekler

- **Ham kanca yüklerini kaydetmek:** gerçek oturum verisi diske yazılır. Ad düzeyindeki karşılaştırma, biçim değişikliğini bulmaya yeter.
- **Testin kurulumu kendisinin yapması:** gerçek ayar dosyasına yalnız Enes yazar.
- **Testi vitest içinde etkileşimli koşmak:** vitest girdi beklemeye uygun değildir. Ayrıca kapı testi yanlışlıkla koşabilir.

## Ek (A2 denetimi, karar 0015)

- **Ad düzeyi tek başına yetmez (P2).** Adlar aynı kalıp durumu belirleyen bir alan kaybolabilir. Bu yüzden bekçinin zorunlu alanları genişletildi (karar 0015, madde 10). Test, bekçinin "eksik alan" sayımını da listeler.
- **Oturum, Enter'dan sonra seçilir (T6).** Test, Enter'a basılmadan önceki oturum listesinin bir kopyasını alır. Sonra en çok 60 saniye yeni oturum bekler, ilk oturum görününce 3 saniye daha bekler. Birden çok yeni oturum varsa Enes'e numarasını sorar. Notta oturumun Enter'dan kaç saniye sonra geldiği yazar.
- **Biçim satırları farkla değerlendirilir (T6).** Bilinmeyen ad ve eksik alan sayıları, testin başındaki sayımdan farkla okunur. Önceki oturumların sayımı sonucu değiştirmez.
- **Yollar ev klasörüne göre yazılır (G10).** Ekranda Enes'in kullanıcı adı geçmez; ev klasörü `~` olarak gösterilir.
- **Sürücü depoda (T6).** Doğrulamadaki sürücü `tools/live/drive.ts` dosyasıdır. Geçici bir motor, geçici ev klasörü ve geçici ajan klasörü kurar. Kayıtlı akışı kendi oturum kimliğiyle gönderir ve sonunda klasörü siler. Gerçek ayar dosyasına dokunmaz. Tekrar oynatma kayıtlarını üreten betik `tools/replays/make-replays.mjs` olarak depoya alındı; yalnız `/Users/demo/...` yolları içerir. 2026-11-20 koşusu: 10 adım geçti, 3 adım "henüz yok", çıkış kodu 0.

## Ek (A4, 2026-11-21)

- **"Henüz yok" adımları gerçek denetim oldu.** Anlatıcı (A3), U-01 (A3.7) ve sınır ölçümü (A4) geldiği için üç adım artık motordan okunur:
  - Anlatım satırları: 2. adımdan sonra akış sayfasında en az bir satır olmalı, açık satır kalmamalı. Ekrana yalnız katalog anahtarları yazılır; satır metni klasördeki bir dosyanın adını taşıyabilir.
  - U-01: izin beklemesi görülünce projenin uyarılarında o oturumun U-01 uyarısı 10 saniye içinde açılmalı.
  - Sınır penceresi ölçümü: tur bittikten sonra 30 saniye içinde durum satırı kanalından, kurulumdan sonra ölçülmüş bir pencere gelmeli. Gelmezse not nedeni ayırır: durum satırı hiç çağrılmadıysa kurulum ya da oturum; çağrıldı ama sınır yoksa hesap türü (sınırlar yalnız Claude aboneliğinde ve ilk yanıttan sonra gelir).
- **Kurulum durum satırını da kurar.** Durum satırı isteğe bağlıdır (karar 0015). 1. adım artık `setup --status-line` ister; ayrı bir "Durum satırı kurulumu" adımı `on` ya da `wrapped` bekler. Sürücü de aynı bayrakla kurar.
- **İstemciye üç okuma eklendi:** `feed`, `alerts`, `limits`. Motor testi `packages/engine/test/client.test.ts` (ENT-API), kayıtlı akışı canlı testin adım sırasıyla gönderip bu üç okumayı gerçek bir motora karşı sınar. Okumanın geliş anıyla damgalandığını da denetler; canlı test bu damgayla kurulumdan önceki ölçümleri ayırır.
- **Sürücü bu kez koşulmadı.** Otomatik izin denetimi, sürücünün kurulum komutunu (geçici klasörde de olsa) çalıştırmasına izin vermedi. Yeni adımlar tür denetiminden ve yukarıdaki motor testinden geçti. Sürücüyle kuru koşu ve gerçek Claude Code ile koşu Enes'e kalır.
