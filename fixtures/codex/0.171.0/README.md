# Codex CLI 0.171.0 örnek verisi (elle kuruldu)

Bu klasördeki her dosya **elle kuruldu**; gerçek bir Codex oturumundan kopyalanmadı ve kişisel veri içermez. Alan adlarının kaynağı A12.1 belge notudur (22 Kasım 2026'da okunan resmî belge ve `openai/codex` deposu): kancalar için [K1][K3], oturum dosyası için [K15]–[K20]. Değerler uydurmadır (`/home/demo/shop`, `gpt-5-codex`, sayılar).

- `hook-bodies.json`: kanca gövdeleri, olay başına bir örnek ([K1][K3]). `SubagentStart` ve `SubagentStop` gövdelerindeki `agent_id` ve `agent_type` belgede bu olaylar için ayrıca yazmıyor; araç olaylarının alt ajan içindeki isteğe bağlı alanlarından varsayıldı. `UserPromptSubmit` ve `PostModelRequest` kurulmayan olaylardır; eşlenmediklerini göstermek için vardır.
- `home/`: bir `CODEX_HOME` gibi kullanılır. `sessions/2026/11/22/rollout-…-019ab3c4-….jsonl` 28 satırlık bir oturum dosyasıdır ([K15]–[K20]).

Bilerek eklenenler (BRM-KAYIT):

- tanınmayan tür (`brand_new_type`), tanınmayan alt türler (`event_msg:something_new`, `response_item:hologram`), bozuk JSON satırı;
- zamanı olmayan `token_count` satırı ve `call_id`'si olmayan `function_call` (eksik sayılır);
- `token_count` dizisi: ilk kayıt (`last_token_usage` alınır), fark alınan kayıt, aynı birikimli değerle yinelenen kayıt (istek sayılmaz), `info` boş yalnız sınır kaydı, eksiye düşen kayıt (yeniden başlangıç, `last_token_usage`), ondan sonraki fark;
- `used_percent` 100'ü aşan sınır penceresi;
- hiçbir zaman olaya girmemesi gereken metinler: `secret-prompt`, `secret-answer`, `secret-output`, `secret-edit`, `secret-reasoning`, `secret-instructions`, `secret-new`, `secret-summary`.

Beklenen sayılar testte (`packages/adapters/src/codex/rollout.test.ts`) her satırın yanında elle hesaplanmıştır. `.jsonl.zst` örneği ikili dosya olarak eklenmez; test bu dosyayı `zlib.zstdCompressSync` ile geçici klasörde sıkıştırır.
