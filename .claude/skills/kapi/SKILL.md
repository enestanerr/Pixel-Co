---
name: kapi
description: Bir aşamanın kapısını koşturur, denetçi alt ajanları çalıştırır ve kapı raporunu tamamlar. Kullanım /kapi A3
disable-model-invocation: true
---
$ARGUMENTS aşamasının kapısını koştur.

1. `PLAN.md` içinde bu aşamanın "Kapı" paragrafını oku; hangi test gruplarının, hangi canlı testlerin ve hangi denetçilerin istendiğini çıkar.
2. `pnpm gate $ARGUMENTS` ve `pnpm test` çalıştır. Önceki aşamaların testleri de yeşil olmalı. Kapıda adı geçen bir grubun hiç testi yoksa bu bir hatadır.
3. Canlı testler (`CNL-`) Enes'in makinesinde gerçek bir oturum ister. Enes hazırsa `pnpm test:live` adımlarını birlikte yürüt; değilse "çalıştırılmadı" olarak not et ve kapıyı "koşullu" yaz. "Geçti" yazma.
4. Kapı paragrafında adı geçen denetçi alt ajanların her birini ayrı çalıştır; "dördü de" yazıyorsa `guvenlik-denetcisi`, `test-denetcisi`, `plan-uyum-denetcisi` ve `sade-dil-denetcisi`. Her birine incelenecek aşamayı, ilgili dokümanları ve bu aşamada değişen dosyaların listesini ver (`git diff --name-only <başlangıç commit'i>..HEAD`; başlangıç commit'i `ILERLEME.md`de yazar).
5. Bulguları ayır: doğruluğu, güvenliği, gizliliği ya da plandaki bir gereksinimi etkileyenleri düzelt ve testle kanıtla; diğerlerini `ILERLEME.md`deki "Ertelenen denetçi bulguları"na yaz.
6. `raporlar/kapi-$ARGUMENTS.md` raporunu docs/19 §8'deki dokuz başlıkla tamamla. "Enes'in deneyeceği şey" bölümünü docs/23 §2'deki satırla uyumlu, üç adımda yaz.
7. Aşama bir teslim düzeyini kapatıyorsa (A4, A7, A11) rapora doğrulama kapısının hazırlığını ekle: docs/22 §4'teki sorular ve `kabul/kullanici-testi-sablonu.md`.
8. `ILERLEME.md`de aşamanın durumunu "Geçti" ya da "Koşullu geçti" yap ve dur. Enes'e raporun özetini ver.
