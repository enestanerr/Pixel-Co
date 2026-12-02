# Elle kurulmuş oynatma akışları

docs/19 §6 ve karar 0010. Her satır kaydedicinin biçimindedir: `{ ts, endpoint, contentType?, body }`. Değerlerin hepsi elle seçildi. Yollar `/Users/demo/...`, kimlikler uydurmadır. Ajanın kayıt dosyası yoktur; oturumlar kanca, OTLP günlüğü ve durum satırından kurulur. Saat 2026-11-20 12:00:00 UTC'den (`1795176000000`) başlar.

| Dosya | Oturum | Ne olur | Satır | Elle toplanan |
| --- | --- | --- | --- | --- |
| `ozellik-ekleme.jsonl` | `…0001`, `/Users/demo/shop` | Bir istem; Read, Edit, Write, Bash (testler geçer); tur biter; oturum +40 sn'de kapanır | 16 | 3 istek; girdi 3100, çıktı 1210, önbellek okuma 51 000, yazma 4200; 0,0743 $ |
| `hata-duzeltme.jsonl` | `…0002`, `/Users/demo/notes` | Derleme çıkış kodu 2 ile düşer; dosya okunur ve düzeltilir; derleme geçer; tur biter, oturum açık kalır (sıra kullanıcıda) | 15 | 3 istek; 2500, 750, 39 000, 3400; 0,051 $ |
| `alt-ajan-izin.jsonl` | `…0003`, `/Users/demo/shop` | Explore alt ajanı iki araç çağırır; ana ajan `npm uninstall` için izin ister, 8 sn bekler; oturum +45 sn'de kapanır | 21 | 4 istek; 4700, 960, 44 000, 7400; 0,054 $; kaynak başına ana 6760, alt ajan 6300 |
| `tahmin-gorevler.jsonl` | `…0004`, `/Users/demo/shop` | Ajan sekiz görev açar, dakikada bir araç çağırır ve görevleri 4, 6, 5, 7, 5, 6, 8, 5 dakikada bitirir. Durum satırı beş dakikada bir gelir: beş saatlik pencerede ilk ölçüm %60, +37 dk'daki ölçüm %100; haftalık pencere %30 ile başlayıp yavaşça artar. Oturum +2800 sn'de kapanır | 120 | ALT-TAHMIN: altı adım ve iki sınır tahmini sonuçlanır, biri açık kalır (`expected/tahmin-gorevler.json`, `expected/NOTLAR.md`) |

Oynatmak için motor çalışırken: `seyir replay fixtures/replays/ozellik-ekleme.jsonl --speed 10`.
