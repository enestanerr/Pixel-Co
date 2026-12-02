# 0001 · pnpm 12.21.0 yerine kurulu 10.5.0 sabitlendi

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A0.2
- **Durum:** kabul edildi
- **Tür:** belgeden farklı davranış

## Bağlam

docs/kaynak/kaynaklar.md §4 pnpm'in son sürümünü 12.21.0 diye yazıyor (npm'de 2026-11-20'de yeniden okundu: aynı). Enes'in makinesinde pnpm 10.5.0 kurulu; Node 26.13 ile `corepack` gelmiyor. `package.json` içine `"packageManager": "pnpm@12.21.0"` yazılınca pnpm 10.5 sürümü kendi araç klasörüne indirdi ama çalıştıramadı: pnpm 12 yerel ikiliyle (`@pnpm/exe.win32-x64`) geliyor ve ikiliyi yerine koyan kurulum betiği bu indirmede koşmuyor (`'...pnpm@12.21.0\node_modules\pnpm\pnpm' is not recognized`).

## Karar

`packageManager` alanı kurulu sürüme, `pnpm@10.5.0` değerine sabitlendi. Sürekli tümleştirme aynı alanı okur.

## Seçilmeyen seçenekler

- `npm i -g pnpm@12.21.0`: Enes'in genel aracını değiştirir; başka projeleri etkileyebilir. Enes isterse yükseltir; o zaman bu alan güncellenir.
- `packageManager` alanını boş bırakmak: sürekli tümleştirmede sürüm belirsiz kalır.

## Etkisi

- docs/kaynak/kaynaklar.md §4'teki pnpm satırı hedef sürüm olarak kalır; kilit dosyası 10.5.0 ile üretilir.
- Değişmez ilkelere dokunmuyor.

## Enes'in onayı

Gerekmiyor. pnpm yükseltilirse bu kayıt "geri alındı" yapılır.
