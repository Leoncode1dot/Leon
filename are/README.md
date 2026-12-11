# Åre skidspel

3D-skidspel i webbläsaren på Åreskutan, i skala 1:1. Byggt med three.js 0.160 som ES-moduler, utan byggsteg.

## Köra

Starta en enkel webbserver i mappen, till exempel `python3 -m http.server`, och öppna `index.html`.
Spelet hämtar bara sina egna filer: three.js från jsDelivr och typsnitt från Google Fonts.

| Fil | Innehåll |
|---|---|
| `index.html` | Sidan, HUD och menyernas utseende |
| `game.js` | Terräng, träd, hus, liftar, åkare och fysik; spelloopen |
| `sky.js` | Sol, himmel, väder, dygn och bergsskuggor (räknas på grafikkortet) |
| `crowd.js` | Andra åkare, liftköer och pistmaskiner |
| `ui.js` | Meny, pistkarta, ruttplanering, minikarta och guide |
| `progress.js` | Rekord, utforskade backar, utmaningar och utmärkelser (sparas i webbläsaren) |
| `audio.js` | Ljud, syntetiserat med Web Audio |
| `are.json` | Liftar, backar, vägar, byggnader och platser |
| `*.png` | Höjddata, marktäcke och ambient ocklusion |
| `tools/` | Skripten som skapade datafilerna |

## Styrning

| Dator | Gör |
|---|---|
| ← → (A D) | svänga |
| ↑ (W) | hukning, staka på flacken |
| ↓ (S) | broms |
| Space | hopp |
| I luften: ↑ / ↓ | framåt- och bakåtvolt |
| I luften: ← → | spin |
| I luften: håll Space | grab |
| E | åk liften |
| R | tillbaka en bit längs spåret |
| C | byt kamera |
| M | pistkarta |
| Esc | meny |

På mobil och surfplatta drar man med vänster tumme för att svänga. Knapparna till höger är HOPP, HUKA, BROMS och LIFT; i luften gör HUKA och BROMS volter.

Under åket visas inga kontroller. Vid en lift står det "Tryck E för att åka …" (på mobil: LIFT). Hela listan finns i menyn under Inställningar, och där går en kort guide att slå på.

## Vad är verkligt och vad är uppskattat

Spelvärlden är 14,6 × 9,6 km och går från Duved i väster till Björnen och Copperhill i öster. Därutanför syns de omgivande fjällen ut till 26 km. All data lästes in när spelet byggdes; spelet hämtar ingenting i realtid.

### Från verkliga data

- **Terräng:** Copernicus DEM GLO-30 (30 m), omsamplad till ett 15 m rutnät och interpolerad bikubiskt till 7,5 m nära åkaren. Högsta punkt i modellen är 1 417 m (Åreskutan: officiellt 1 420 m). Åresjöns yta ligger på 372 m.
- **Skog, sjöar, kalfjäll och bebyggelse:** ESA WorldCover 2021 (10 m). Träden placeras där satelliten ser skog.
- **47 liftar** från OpenStreetMap: namn, nummer, typ och linje. Kapacitet, platser per stol och åktid där de är taggade. 121 stolplägen.
- **79 namngivna nedfarter** från OpenStreetMap: svårighetsgrad, preparering och mittlinje. Dessutom 176 namnlösa förbindelser. Fallhöjd och lutning räknas ur höjddatan längs linjen.
- **4 149 byggnader** med läge, storlek och riktning från OpenStreetMap och Microsofts byggnadsdata (via Overture Maps). Våningsantal där det är taggat (153 byggnader).
- **Vägar och järnvägen** (Mittbanan) från OpenStreetMap. **Toppar** med namn och höjd, **restauranger, caféer, hotell och boenden** från OpenStreetMap och Overture Maps.
- **Snowparkens läge:** SkiStar Snow Park vid Bräckeliften, från OpenStreetMap.
- **Solens bana** är uträknad för Åres latitud i mitten av mars. Bergens skuggor räknas ur höjddatan medan solen rör sig.

### Uppskattat eller påhittat

- **Backarnas bredd:** taggad i OpenStreetMap för 4 backar. Övriga är uppskattade efter svårighetsgrad (26–38 m).
- **Hus:** höjd där våningar saknas (husen ovanför 800 m får högst två våningar), takform, färger och fönster.
- **Träd:** de enskilda trädens lägen är slumpade inom skogen.
- **Liftar:**
  - stolpar där OpenStreetMap saknar dem och stolparnas höjd
  - stationshusens och vagnarnas utseende
  - hastighet där åktid saknas (typvärden per lifttyp)
- **Simulering, inte verklig status eller prognos:**
  - öppettider 08:30–16:30 och vindstängning av de högsta liftarna
  - väder
  - andra åkare, liftköer och pistmaskiner
- **Snowparken:** hopp, rails och halfpipe är påhittade.
- **Snödjup** visas inte. I spelets snöfall blir lössnön utanför pisten djupare och trögare.

## Källor och licenser

- **Höjddata:** Copernicus DEM GLO-30. © DLR e.V. 2010–2014 och © Airbus Defence and Space GmbH 2014–2018, tillhandahållet under COPERNICUS av Europeiska unionen och ESA.
- **Marktäcke:** © ESA WorldCover project 2021. Innehåller modifierade Copernicus Sentinel-data (2021) bearbetade av ESA WorldCover consortium. Licens CC BY 4.0.
- **Liftar, backar, byggnader, vägar och platser:** © OpenStreetMap contributors, licens ODbL 1.0. Hämtat via Overture Maps Foundation, release 2026-11-18.0. `are.json` är en härledd databas och omfattas därför av ODbL 1.0.
- **Platser:** Overture Maps Foundation, CDLA Permissive 2.0.
- **Byggnader:** dessutom Microsoft ML Building Footprints (ODbL).
- **Program och typsnitt:** three.js (MIT). Typsnitten Barlow och Barlow Condensed (SIL Open Font License).

## Tekniskt

- **Terrängen** delas i rutor om 64 × 64 punkter med fyra detaljnivåer. Den finaste nivån (7,5 m) byggs bara närmast åkaren.
- **Långt bort** används ett grövre yttre rutnät med 163 m upplösning.
- **Träd** är instansierade och läggs ut per ruta runt åkaren, i tre nivåer:
  - Närmast kameran (65–140 m beroende på grafiknivå) är granarna byggda av barrkvistar med hängande grenar. Snön på grenarna ökar med höjden mot trädgränsen. Bara dessa granar och björkarna närmast kastar skuggor.
  - Längre bort används enklare granar i våningar.
  - Längst bort används enkla koner.
- **Hus, liftstolpar och liftvagnar** ritas också instansierat.
- **Texturer** (barr, kvistar, skyltar) ritas i koden när spelet startar. Inga bildfiler från tredje part används.
- **Grafiknivåerna Hög, Mellan och Låg** ändrar:
  - siktavstånd
  - upplösningen på bergsskuggorna
  - antalet andra åkare
- **Sparad data:** inställningar, rekord, spökåk och statistik sparas i webbläsarens `localStorage`. Om lagringen är avstängd fungerar spelet ändå, men inget sparas.
- **Testläge:** `window.__are` exponerar spelets tillstånd och en `step(dt)`-funktion för automatiska tester.
