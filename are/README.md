# Åre skidspel

3D-skidspel i webbläsaren (three.js) på Åreskutan.

- **Terräng:** riktig höjddata (AWS Terrain Tiles / Terrarium, zoom 13, ~8,5 m/pixel) över Åreskutan, Åre by och Åresjön, omsamplad till ett 15 m-rutnät i `terrain.png` (höjd = 300 + (R·256+G)/20 m).
- **Backar och liftar:** ungefärliga lägen. Backarnas linjer är framräknade med en vägsökning som följer fallinjen mellan start och mål.
- **Fysik:** gravitation längs ytan, carving kontra sladd, snöfriktion (pist/offpist/is), luftmotstånd (hukning), hopp och flygfaser från terrängens krökning, landningar, krockar med granar.

Kör lokalt med en enkel webbserver i mappen, t.ex. `python3 -m http.server`, och öppna `index.html`.

Styrning: ←/→ svänga, ↑ hukning (staka på flacken), ↓ broms, Space hopp, E lift, R tillbaka, C kamera, M karta. På mobil: dra med vänster tumme, knappar till höger.
