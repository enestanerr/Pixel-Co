# Bina görsellerinin kaynakları

Kararlar: [[0035-atolye-piksel-bina]] (ilk çizim), [[0039-cizgi-film-hareketi]] (çizgi film üslubu, stil karesi A), [[0040-kat-sakinleri-ve-chibi-kisiler]] (kişiler yeniden, yedi duruş), [[0041-katlar-stil-karesinin-kendisi]] (katlar karenin kendisinden), [[0042-stil-karesinin-kendi-pikselleri]] (karenin pikselleri korunur; çatı, sokak, toprak ve asansör de kareden).

- **Üretim:** GPT image modeli, Codex girişi üzerinden; istemleri Claude yazdı (2026-11-25). Başka bir ürünün karakteri, sanatı ya da logosu istenmedi.
- **Üslup:** Enes'in seçtiği stil karesi A (`.impeccable/mocks/decision/toon-a.png`): her nesnede koyu bir piksellik kontur, canlı renkler, sıcak ışık; iri kafalı (chibi) kişiler.
- **Katlar karenin kendisidir** (0041). A'daki dokuz oda kesildi, modelden yalnız içindeki kişileri ve boş kalan oturakları silmesi istendi. A'da olmayan üç oda (yükleme alanı, alet atölyesi, yarım kat) aynı kesitlerin eşyaları değiştirilerek çizildi.
- **İşleme:** `tools/pixel-art.ts`.
  - Katlar, çatı, sokak, toprak ve asansör karenin piksellerini korur (0042). Bunlar `patch` ve `frame` komutlarıyla yapılır, iki kat çözünürlükte saklanır (744 piksel genişlikte kat), alanla küçültülür ve renk azaltılmaz.
  - Kişiler ve gökyüzü için ham sayfa gerçek piksel ızgarasına indirilir, renk sayısı azaltılır, tek kalan benekler temizlenir.
- **Ham sayfalar:** her biri 1–2 MB olduğu için depoya girmez. Üretildikleri makinede `apps/web/.impeccable/assets/raw/` altında durur.
- **Pakete giren:** bu klasördeki küçük PNG'ler ve boyları (`../art-sizes.ts`).

## İşleme ayarları

| Sayfa | Komut | Ayar | Çıkan |
| --- | --- | --- | --- |
| `fp/<kat>-orig.png` ve `fp/<kat>-edit.png` | `patch` | `--edited fp/<kat>-edit.png --size 744x(2 × boy) --edge 3`; api, ai, docs, lobby, data `--mirror` | dokuz kat |
| aynısı, yeni odalar | `patch` | ek olarak `--fit 1,1,1/0,0,0 --whole --radius 12`; scaffold `--mirror` | external, tooling, scaffold |
| A (`toon-a.png`) | `frame` | `--box 0,5,819,173 --sky --seeds '305,62;768,125;762,115' --clear '809,150,10,23;802,167,17,6' --size 768x162` | çatı (gökyüzü saydam) |
| A | `frame` | `--box 76,778,663,68 --overlap 24 --size 600x64` | sokak |
| A | `frame` | `--box 76,846,663,94 --overlap 24 --size 600x88` | toprak |
| A | `frame` | `--box 808,359,56,140 --size 52x132` | asansör tüpü |
| A | `frame` | `--box 808,341,56,17 --size 52x16` | asansörün kat bandı |
| toon-roof-sky | `sheet` | `--names -,-,sky --cell 4 --colours 96` | gökyüzü |
| chibi-people-a | `sprites` | `--names` hijab, beard, gran, hoodie × stand, walk1, walk2, type, raise, mug, doze; `--cell 3 --colours 48` | yirmi sekiz duruş (`people/`) |
| chibi-people-b | `sprites` | `--names` braids, moustache, punk, wheels × aynı yedi duruş; `--cell 3 --colours 48` | yirmi sekiz duruş (`people/`) |
| — | `manifest` | `--floors` on iki katın adı, `--floor-scale 2 --scaled roof,street,earth,lift,lift-band --out ../art-sizes.ts` | boylar (sanat pikseliyle) ve kişilerin bastığı satır |

### Katlar (0041)

- **Kesim:** A'nın iki kanadı 793 piksel geniştir: sol kanat x 13'ten, sağ kanat x 867'den başlar, iki uçtaki taş sütunlar dahil. Her kat, üstündeki döşemenin altından kendi döşemesinin altına kadar kesildi:

  | Kat | y aralığı |
  | --- | --- |
  | frontend, api | 178–354 |
  | service, ai | 354–502 |
  | test, docs | 502–648 |
  | config | 648–780 |
  | lobby | 648–790 |
  | data | 790–925 |

- **Sayfalar:** Üçer kat, 1500 piksel genişliğe büyütülüp 1536×1024'lük bir sayfada magenta ayraçların arasına kondu (`frame-floors-1/2/3.png`). Dördüncü sayfa service, test ve docs katlarıyla kuruldu; eşyaları değiştirilecek kesit olarak kullanıldı (`frame-floors-4-ref.png`).
- **Düzenleme:** İki geçişte yapıldı.
  - Birinci geçiş kişileri, balonları ve Z'leri sildi (`*-empty.png`).
  - İkinci geçiş geride kalan sandalyeleri, boş tekerlekli sandalyeyi ve yere bırakılmış dizüstü ile kupaları sildi (`*-clear.png`).
  - Dördüncü sayfa tek geçişte yeni eşyalarla çizildi (`frame-floors-4-new.png`).
- **Ayna:** Sağ kanadın odaları (api, ai, docs, lobby, data) kesildikten sonra yatayda çevrilip kaydedildi. Depodaki kural, resmin sağ kenarının asansöre baktığı yöndür. Sağ kanat çizilirken yeniden çevrilir ve odalar A'daki yönüne döner.
- **Boylar:** Katların boyu A'nın oranındadır: 82 (en üst kat), 69, 68, 61–67, 63 (bodrum). Kişilerin bastığı satırı `groundLine` bulur. Taş renkli döşemenin üst satırı, eşya ayakları örtse de satırın en az %70'inde görünür.

### Katlar karenin pikselleri (0042)

- **Kesitler:**
  - `fp/<kat>-orig.png` A'dan kesilir: `crop toon-a.png --box 13,<y>,793,<h>` (sol kanat) ya da `--box 867,<y>,793,<h>` (sağ kanat). y aralıkları yukarıdaki tablodadır.
  - Yeni odaların özgünü, eşyası değiştirilen kesittir: external için service, tooling için test, scaffold için docs.
  - `fp/<kat>-edit.png` düzenlenmiş sayfadan kesilir: `crop <sayfa> --box 18,<y>,1500,<h>`. Şeritler (y başlangıç–bitiş, h = fark):

  | Sayfa | Üstten alta |
  | --- | --- |
  | frame-floors-1-clear | frontend 33–366, service 399–679, test 712–988 |
  | frame-floors-2-clear | config 40–290, api 330–663, ai 703–983 |
  | frame-floors-3-clear | docs 56–332, lobby 388–657, data 713–968 |
  | frame-floors-4-new | external 48–328, tooling 376–652, scaffold 700–976 |

- **`patch`:**
  - Düzenleme özgünün boyuna küçültülür ve ikisi 8 × 8 bloklarda karşılaştırılır.
  - Düzenlemenin renk kayması blok ortalamalarına en küçük kareler doğrusuyla ve 8 blok yarıçapındaki yerel ortanca kaymayla giderilir.
  - Kaymadan sonra 40'tan fazla ayrılan bloklar (silinen kişiler) ve bir blok çevreleri, renkleri düzeltilerek düzenlemeden alınır. Kalan her piksel A'nındır.
  - Düzenlemeden alınan pay: frontend %36, service %30, test %30, ai %28, config %23, docs %20, api %19, lobby %18, data %6. Yeni üç oda %100.

### Çatı, sokak, toprak, asansör ve gökyüzü (0042)

- **Çatı:**
  - A'nın sol çatısı 0,5'ten 819 × 173 olarak kesilir. Bu, 384 × 81 sanat pikselidir ve kanadın dışına 6'şar birim taşar.
  - `cutSky` arkasındaki göğü, bulutları, uzak şehri ve ağaçları saydam yapar. Kural: A'da her nesnenin koyu dış çizgisi var, arka planın yok.
  - Vinç kolunun altındaki kapalı cep ve sağ uçtaki ağaç tohum noktalarıyla temizlenir.
  - Sağ alttaki asansör başlığı parçası `--clear` kutularıyla silinir.
- **Sokak ve toprak:**
  - İkisi aynı yatay aralıktan gelir. İki ızgara arası 639 piksel olduğu için 76'dan başlayan 639 piksel kendini tekrar eder; son 24 sütun ilk 24'e karışır (`seamless`).
  - Kesim 778'deki koyu çizgiden başlar: kaldırım, kenar, asfalt. Toprak 846'dan başlar: turuncu üst katman ve taşlı derin toprak.
- **Asansör:** A'nın cam tüpünden (808–864) iki bant arasındaki parça. Kat bantları 341–358 arasından kesildi.
- **Gökyüzü:** Hâlâ `toon-roof-sky` sayfasının üçüncü parçasıdır. Ekrandaki düz gök rengi bu resmin üst satırıdır (`#39a8fc`).

Eski çatı ve sokak aynı sayfanın birinci ve ikinci parçalarıydı (0039–0041). Çatının son 8 satırı saydamdı ve üst kat ile arasında gök şeridi bırakıyordu.

### Kişiler

Kişiler binanın iki katı çözünürlükte işlenir ve 0,6 boyda çizilir (`PERSON_SCALE`). Ayakta duran biri katın üçte ikisi kadardır, A'daki gibi. Kişi sayfalarında model pikseli yaklaşık 6 px olduğu için hücre 3'tür.

İlk çizgi film kişi sayfaları (`toon-people-*`) A'ya uymadı: eski küçük figürleri içerik referansı alınca model onların oranını korudu. Yerlerine geçen `chibi-people-*` sayfalarına referans olarak yalnızca A karesinden kesilip iki kat büyütülmüş kişiler verildi (`assets/raw/toon-a-people.png`: karenin 70,200 noktasından 720×440, en yakın komşuyla 2×).

Önceki kat sayfaları (`toon-floors-1/2/3`) A'nın üslubunda yeniden çizilmiş odalardı. 0041'de yerlerini karenin kendisinden kesilen odalar aldı; istemleri d189e1c işlemesindeki bu dosyada durur.

## frame-floors-1/2/3-empty.png

Referans: aynı adlı kesit sayfası (`assets/raw/frame-floors-1.png` vb.), tek başına.

```text
Edit this image. It is a sheet of three cut-away floor interiors of a cartoon pixel-art building, separated by flat magenta (#FF00FF) bars. Return the same image with every person removed. Keep the image size, the magenta bars and every strip exactly as they are: the same back walls, ceiling lamps and their warm light, stone columns, floor slab, furniture, screens, boards, plants, props, colours, dark outlines and pixel style, everything in the same place at the same size. Remove all people and animals, and the speech bubbles, question marks, exclamation marks, Z letters and little motion lines around them. Where a person was, continue what is behind them: the wall, the desk, the empty chair, the floor. Keep the laptops, mugs and objects on the desks. No people, no animals, no text, no new objects.
```

## frame-floors-1/2/3-clear.png

Referans: aynı numaralı `*-empty.png`, tek başına.

```text
Edit this image. Remove only the seats that people left behind: every empty chair (the orange chair backs and the dark office chairs), any empty wheelchair, and any laptop or mug that stands on its own on the floor or on a chair rather than on a desk or table. Continue the back wall and the floor slab behind them. Keep everything else exactly as it is: the image size, the magenta bars, all three strips with every wall, ceiling lamp and its light, column, slab, desk, table, shelf, screen, board, pipe, panel, gauge, server, plant and prop in the same place at the same size, the same colours, dark outlines and pixel style. No people, no animals, no text, no new objects.
```

## frame-floors-4-new.png

Referans: `assets/raw/frame-floors-4-ref.png` (A'nın service, test ve docs kesitleri), tek başına.

```text
Edit this image. It is a sheet of three cut-away floor interiors of a cartoon pixel-art building, separated by flat magenta (#FF00FF) bars. Keep the image size, the magenta bars, the size and position of every strip, and everything that makes up the building in each strip exactly as it is: the stone columns at both ends, the ceiling with its row of warm lamps and their light, the warm back wall colour, the floor slab, the dark outlines, the palette and the pixel style. Replace only the furniture and props inside each room, and remove every person, animal and speech bubble. Strip 1 becomes a loading dock for deliveries from outside: a big roll-up door, stacked cardboard parcels, a hand truck, a small satellite dish on a shelf, a pinboard of delivery notes and potted plants. Strip 2 becomes a tool workshop: a pegboard wall of hanging tools, a long workbench with a vice, red toolboxes, a small drill and potted plants. Strip 3 becomes an unfinished floor under construction: bare walls, yellow scaffolding poles and planks, a cement bag, a stack of bricks, a striped caution barrier and a hanging work lamp, no furniture and no plants. Draw the new props in exactly the same cartoon pixel style, scale and outline as the original props. No people, no animals, no text, no letters.
```

## toon-roof-sky.png

Referanslar: `mocks/decision/toon-a.png`, `assets/raw/roof-sky.png`.

```text
Pixel-art asset sheet, landscape 3:2, in the cheerful cartoon pixel-art style of the first reference image: a crisp one-pixel dark outline around every object, chunky rounded shapes, a brighter and more saturated palette, warm pools of lamp light. The second reference image shows the content: three parts stacked from top to bottom, separated by solid flat magenta (#FF00FF) bars. Redraw the same three parts with the same composition, in the style of the first reference. Part 1, the tallest: the building's roof as a very wide strip on a plain sky-blue background: a yellow construction crane on the left lifting a floor module, antennas and a satellite dish, a small rooftop garden with round cartoon bushes, and on the right a glass pavilion with a big screen showing a web page; the roof slab at its bottom edge. Part 2: a very wide strip of the building's foundation and the street in front: pavement, kerb, earth layers below. Part 3: a very wide seamless background of bright blue sky with a few puffy outlined cartoon clouds above a distant city skyline of simple buildings and round trees, meant to sit behind the tower. No people, no animals, no text, no letters, no labels. Strict pixel grid, every pixel square and equal, limited flat palette, no anti-aliasing, no gradients, no blur, no glow.
```

## chibi-people-a.png

Referans: `assets/raw/toon-a-people.png` (A karesinin kişileri).

```text
Pixel-art sprite sheet, landscape 3:2, a flat solid light grey background (#B4B4BC) everywhere with nothing else on it. Draw the people exactly in the chibi cartoon pixel style of the people in the reference image: a very big round head that is half of the whole figure's height, big shiny dark eyes with a white highlight pixel, pink blush cheeks, a wide happy smile, expressive eyebrows, a small rounded body with short arms and short legs, a crisp one-pixel dark outline around the whole figure and around the head, bright saturated flat colours with one darker shade for shadow. Four rows, one person per row: row 1 a young woman in a dark red hijab, a cream jacket and a dark skirt; row 2 a man with a full brown beard, curly brown hair and black glasses, in a red plaid shirt and blue jeans; row 3 an older woman with a grey hair bun, round glasses, a white blouse, a green vest and brown trousers; row 4 a young person with messy brown hair, purple headphones over the ears, a purple hoodie and grey trousers. Seven columns, left to right, the same in every row: 1 standing facing the viewer, arms relaxed, smiling; 2 walking to the right, seen from the side, left leg forward; 3 walking to the right, seen from the side, right leg forward; 4 sitting on a black office chair at a small wooden desk with an open laptop, typing, facing right, seen from the side; 5 standing facing the viewer, waving one hand high above the head, mouth open in a cheer; 6 standing turned to the right, holding a steaming white coffee mug in both hands, eyes closed, content smile; 7 asleep at a small wooden desk on a black office chair, head resting on folded arms on the desk, facing right. Every figure about 150 pixels tall in the image (seated figures a little shorter), the same scale, face, hair and clothes all along a row; the figures of a row stand on one baseline; columns evenly spaced with wide empty grey gaps, no two figures touch or overlap. No text, no letters, no Z letters, no speech bubbles, no frames, no grid lines, no ground shadows. Strict pixel grid, every pixel square and equal, limited flat palette, no anti-aliasing, no gradients, no blur, no glow.
```

## chibi-people-b.png

Referans: `assets/raw/toon-a-people.png` (A karesinin kişileri).

```text
Pixel-art sprite sheet, landscape 3:2, a flat solid light grey background (#B4B4BC) everywhere with nothing else on it. Draw the people exactly in the chibi cartoon pixel style of the people in the reference image: a very big round head that is half of the whole figure's height, big shiny dark eyes with a white highlight pixel, pink blush cheeks, a wide happy smile, expressive eyebrows, a small rounded body with short arms and short legs, a crisp one-pixel dark outline around the whole figure and around the head, bright saturated flat colours with one darker shade for shadow. Four rows, one person per row: row 1 a young woman with long dark braids with gold beads, gold hoop earrings and blue overalls over a yellow top; row 2 a bald man with a big black moustache, a green sweater and brown trousers; row 3 a young punk with a tall spiky pink mohawk, a blue denim jacket and ripped black jeans; row 4 a young person with messy brown hair and a red and white raglan shirt who uses a wheelchair. Seven columns, left to right, the same in every row: 1 standing facing the viewer, arms relaxed, smiling; 2 walking to the right, seen from the side, left leg forward; 3 walking to the right, seen from the side, right leg forward; 4 sitting on a black office chair at a small wooden desk with an open laptop, typing, facing right, seen from the side; 5 standing facing the viewer, waving one hand high above the head, mouth open in a cheer; 6 standing turned to the right, holding a steaming white coffee mug in both hands, eyes closed, content smile; 7 asleep at a small wooden desk on a black office chair, head resting on folded arms on the desk, facing right. The person in row 4 sits in a wheelchair in every column: in columns 2 and 3 rolling the wheelchair to the right with the hands on the wheels in two different positions; in columns 4 and 7 the wheelchair is at the desk instead of an office chair. Every figure about 150 pixels tall in the image (seated figures a little shorter), the same scale, face, hair and clothes all along a row; the figures of a row stand on one baseline; columns evenly spaced with wide empty grey gaps, no two figures touch or overlap. No text, no letters, no Z letters, no speech bubbles, no frames, no grid lines, no ground shadows. Strict pixel grid, every pixel square and equal, limited flat palette, no anti-aliasing, no gradients, no blur, no glow.
```
