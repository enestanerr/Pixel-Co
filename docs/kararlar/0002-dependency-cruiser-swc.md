# 0002 · dependency-cruiser TypeScript dosyalarını swc ile ayrıştırır

- **Tarih:** 2026-11-20
- **Aşama ve iş:** A0.3
- **Durum:** kabul edildi
- **Tür:** yeni bağımlılık

## Bağlam

K-12 paket sınırlarını dependency-cruiser 18.8.0 ile denetler. TypeScript 7.0.2 (K-01) Go ile yazılmış yerel derleyicidir ve JavaScript derleyici arayüzü sunmaz. dependency-cruiser'ın kendi bilgi çıktısı desteklediği aralığı `>=2.0.0 <7.0.0 || >=7.1.0 <8.0.0` diye yazıyor; 7.0.x dışarıda. İlk koşuda `.ts` uzantısı tanınmadı ve araç "0 modules, 0 dependencies cruised" diyerek hiçbir şey denetlemeden geçti.

## Karar

`@swc/core` 1.16.22 geliştirme bağımlılığı olarak eklendi ve `.dependency-cruiser.cjs` içinde `parser: 'swc'` seçildi. Ayrıca çözülemeyen her içe aktarma hata sayılır: pnpm'de bildirilmemiş bir çalışma alanı paketi çözülmez, kural bunu da sınır ihlali olarak yakalar. Kurallar kasıtlı ihlal dosyasıyla sınandı: `node:fs`, göreli yolla `engine`, bildirilmemiş `@seyir/mapper` üçü de yakalandı.

## Seçilmeyen seçenekler

- TypeScript'i 6.x'e indirmek: K-01'den sapma; derleme hızı kaybı.
- dependency-cruiser'ı bırakıp yalnız kendi taramamızı kullanmak: K-12'den sapma. Kendi taramamız (`tools/architecture.test.ts`) yine de ikinci bir ağ olarak durur.
- TypeScript 7.1'i beklemek: henüz yayımlanmadı.

## Etkisi

- Yeni geliştirme bağımlılığı: `@swc/core` (yalnız `pnpm check` içinde; ürün paketine girmez).
- TypeScript 7.1 çıkınca `parser` seçeneği kaldırılabilir; `@swc/core` silinir.
- Değişmez ilkelere dokunmuyor.

## Enes'in onayı

Gerekmiyor.
