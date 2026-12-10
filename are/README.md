# Åre skidspel

3D-skidspel i webbläsaren (three.js 0.160 som ES-moduler) på Åreskutan.

## Data

- **Terräng:** riktig höjddata (AWS Terrain Tiles / Terrarium, zoom 13, ~8,5 m/pixel) över Åreskutan, Åre by och Åresjön, omsamplad till ett 15 m-rutnät i `terrain.png` (höjd = 300 + (R·256+G)/20 m). Sjöarna är plana på sjöns nivå.
- **Omgivande fjäll:** riktig höjddata (zoom 11) för 52 × 52 km runt orten i `outer.png` (höjd = (R·256+G)/10 m).
- **Skog, sjöar, berg och bebyggelse:** ESA WorldCover 2021 (10 m). `land.png`: R = andel skog, G = andel bebyggt, B = kalt berg (255 betyder vatten). Granar och fjällbjörkar placeras där satelliten ser skog, björk dominerar mot trädgränsen. Husen (`are.json` → `buildings`) är placerade i de bebyggda områdena; deras exakta form och storlek är påhittade.
- **Bakat ljus:** `light.png`: R = om solen syns (bergsskuggor från horisontberäkning mot en låg vintersol), G = ambient ocklusion.
- **Backar och liftar:** ungefärliga lägen. Backarnas linjer är framräknade med en vägsökning som följer fallinjen och de riktiga gatorna genom skogen.
- **Snowpark:** påhittad. Läget valdes av ett program som letade efter en jämn sluttning med lagom lutning; parken har tre hopp, en box, två rails och en halfpipe, och en egen lift (Parkliften).

## Fysik och trick

Gravitation längs ytan, carving kontra sladd, snöfriktion (pist/offpist/is), luftmotstånd (hukning), hopp och flygfaser från terrängens krökning, landningar och krockar med granar. I luften kan man göra framåt- och bakåtvolter, spins och grabs; på rails och boxar glider man tills man hoppar av. Snett nedslag, för mycket rotation eller hård landning ger vurpa.

## Grafik

Fysiskt baserat ljus med låg vintersol, realtidsskuggor nära åkaren, bakade bergsskuggor, himmel med moln, dimma mot horisonten, bloom och färgsättning. Tre grafiknivåer (Hög/Mellan/Låg) i menyn; valet sparas i webbläsaren.

## Köra

Kör lokalt med en enkel webbserver i mappen, t.ex. `python3 -m http.server`, och öppna `index.html`.

Styrning: ←/→ svänga, ↑ hukning (staka på flacken), ↓ broms, Space hopp, E lift, R tillbaka, C kamera, M karta. I luften: ↑ framåtvolt, ↓ bakåtvolt, ←/→ spin, håll Space för grab. På mobil: dra med vänster tumme, knappar till höger (HUKA och BROMS gör volter i luften).
