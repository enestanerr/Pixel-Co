# Gemini CLI 0.70.0 örnek verisi

Hepsi **elle kuruldu**; gerçek oturumdan alınmadı. Alan adları A12.1'deki belge notundan (22 Kasım 2026'da okunan resmî belge ve `google-gemini/gemini-cli` deposu, `docs/kaynak/kaynaklar.md` R-42…R-44) alındı, değerler uydurmadır. Kişi, kullanıcı ve proje adları örnektir (`/home/demo/shop`).

| Dosya | Ne | Kaynak |
| --- | --- | --- |
| `hooks.json` | Kurulan yedi olayın kanca gövdeleri (sırayla bir oturum) | Belge notu G1 [K24] hooks reference, değer kümeleri [K29] `types.ts` |
| `otlp-logs.json` | Bir `ExportLogsServiceRequest` gövdesi: istem, istek, iki cevap, tanınmayan olay, GenAI ayrıntı olayı, adı olmayan kayıt | Belge notu G3 [K39] telemetry.md, kodlama [K40][K41] |
| `chats/session-2026-11-22T10-15-8f2c1a7e.jsonl` | JSONL sohbet dosyası: üst veri, mesajlar, `$set`, `$patch`, `$rewindTo`, bozuk ve eksik satırlar | Belge notu G2 [K33][K34][K35] |
| `chats/session-2026-11-20T09-00-1a2b3c4d.json` | Eski tek belge sohbet dosyası (`ConversationRecord`) | Belge notu G2 [K33][K35] |

Belgede olmayan, bu yüzden tahmin edilen şekiller (karar 0032'ye ek olarak yazılır):

- `run_shell_command`, `read_file`, `write_file`, `replace` girdisinin alanları (`command`, `file_path`) belge notunun örneğinden; doğrulanamadı.
- `tool_response.error` bir nesne olarak yazıldı; yalnız var olup olmadığı okunur.
- `$patch` satırı `{"id": …, <alanlar>}` biçiminde yazıldı; gerçek biçim doğrulanamadı.
- Telemetri kaydında olay adı `event.name` özniteliğinde, gövde düz cümle.

Beklenen değerler testlerde elle hesaplanmıştır (`packages/adapters/src/gemini-cli/*.test.ts`).
