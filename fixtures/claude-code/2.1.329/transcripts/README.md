# Elle kurulmuş kayıt dosyaları

Bu klasör `CLAUDE_CONFIG_DIR` gibi kullanılır (`projects/<proje>/<oturum>.jsonl`, alt ajanlar `<oturum>/subagents/agent-<kimlik>.jsonl`). Satırlar Kasım 2026'da gözlenen biçime göre elle yazıldı; gerçek bir oturumdan kopyalanmadı ve kişisel veri içermez.

Bilerek eklenenler (BRM-KAYIT): bozuk JSON satırı, tanınmayan tür (`queue-operation`), zamanı olmayan satır, iki satıra bölünmüş tek API cevabı (`msg_01A`), `<synthetic>` model, `isMeta` kullanıcı satırı, sır içeren komut (`toolu_03`) ve hiçbir zaman okunmaması gereken araç çıktısı (`secret-output`).
