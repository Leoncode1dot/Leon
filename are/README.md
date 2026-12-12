# Åre skidspel

3D-skidspel i webbläsaren på Åreskutan, i skala 1:1. Byggt med three.js 0.160 som ES-moduler, utan byggsteg.

## Köra

Starta en enkel webbserver i mappen, till exempel `python3 -m http.server`, och öppna `index.html`.
Spelet hämtar bara sina egna filer: three.js från jsDelivr och typsnitt från Google Fonts.

| Fil | Innehåll |
|---|---|
| `index.html` | Sidan, HUD och menyernas utseende |
| `game.js` | Terräng, snö, träd, hus, liftar och fysik; spelloopen |
| `skier.js` | Åkaren: skelett, hud, kläder, utrustning och rörelser |
| `sky.js` | Sol, himmel, väder, dygn och bergsskuggor (räknas på grafikkortet) |
| `crowd.js` | Andra åkare, liftköer och pistmaskiner |
| `ui.js` | Meny, pistkarta, ruttplanering, minikarta och guide |
| `progress.js` | Rekord, utforskade backar, utmaningar och utmärkelser (sparas i webbläsaren) |
| `audio.js` | Ljud, syntetiserat med Web Audio (inga ljudfiler) |
| `are.json` | Liftar, backar, vägar, byggnader och platser |
| `*.png` | Höjddata, marktäcke (`land.png`), trädhöjd (`trad.png`) och ambient ocklusion |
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
- **Skog och trädhöjd:** Meta och WRI:s trädhöjdskarta (High Resolution Canopy Height Maps, 1 m). För varje 10 m-ruta:
  - andelen skog är andelen av ytan med träd på minst 2 m
  - trädens höjd i spelet är rutans 90:e percentil
- **Sjöar, kalfjäll och bebyggelse:** ESA WorldCover 2021 (10 m).
- **Backarnas kanter:** uppmätta i trädhöjdskartan.
  - Längs varje backe läses en profil tvärs över backen, 100 m åt vardera håll. Kanten är där tät skog (träd på minst 3 m) tar vid.
  - Mätningarna glättas längs backen. Korta luckor fylls genom interpolation.
  - 63 av 79 namngivna backar har uppmätta kanter på åtminstone en sträcka.
  - Av de 10 873 punkterna längs backarna har 43,5 % båda kanterna uppmätta och 11,7 % en kant.
  - Där båda kanterna är uppmätta är medianbredden 54 m.
  - Pistmasken, pinnarna längs kanten och var manchestern slutar följer dessa kanter.
- **47 liftar** från OpenStreetMap: namn, nummer, typ och linje. Kapacitet, platser per stol och åktid där de är taggade. 121 stolplägen.
- **79 namngivna nedfarter** från OpenStreetMap: svårighetsgrad, preparering och mittlinje. Dessutom 176 namnlösa förbindelser. Fallhöjd och lutning räknas ur höjddatan längs linjen.
- **4 149 byggnader** med läge, storlek och riktning från OpenStreetMap och Microsofts byggnadsdata (via Overture Maps). Våningsantal där det är taggat (153 byggnader).
- **Vägar och järnvägen** (Mittbanan) från OpenStreetMap. **Toppar** med namn och höjd, **restauranger, caféer, hotell och boenden** från OpenStreetMap och Overture Maps.
- **Snowparkens läge:** SkiStar Snow Park vid Bräckeliften, från OpenStreetMap.
- **Solens bana** är uträknad för Åres latitud i mitten av mars. Bergens skuggor räknas ur höjddatan medan solen rör sig.

### Uppskattat eller påhittat

- **Backarnas bredd där ingen skog kantar dem** (kalfjället och öppna partier): taggad i OpenStreetMap för 4 backar, annars uppskattad efter svårighetsgrad (26–38 m). Den uppmätta kanten är där skogen börjar. Den preparerade ytan kan i verkligheten vara något smalare.
- **Hus:** läget och grundytan är verkliga. Uppskattat är:
  - höjd där våningar saknas (husen ovanför 800 m får högst två våningar)
  - takform, färger och fasadtyp (stående panel, liggande timmer eller puts med trä)
  - stenfot, fönster med spröjs och fönsterluckor, dörrar med lampa
  - balkonger, skorstenar med rök, och vilka fönster som lyser på kvällen
- **Träd:**
  - De enskilda trädens exakta lägen är slumpade inom skogen. Tätheten och höjden följer trädhöjdskartan.
  - Trädslaget (gran, tall eller björk) är uppskattat efter höjd över havet och trädhöjd. Trädhöjdskartan skiljer inte på trädslag.
  - Trädens rörelse i vinden följer spelets simulerade vind.
- **Snöns ytstruktur** är typiska mönster, inte uppmätta:
  - manchesterns räfflor (cirka 2,5 cm)
  - pistmaskinens drag (cirka 6 m)
  - andra åkares spår, som blir fler under dagen
  - vindpackad snö utanför pisten
  - isfläckar i branta, hårt åkta partier, som blir fler under dagen och försvinner efter snöfall. De är simulerade och inte uppmätta. Samma fläckar används i fysiken: skidorna glider fortare och greppar sämre på is.
- **Åkaren** (kropp, kläder, skidor, pjäxor) är gjord i koden. Inga varumärken.
- **Ljuden** är syntetiserade och inte inspelade i Åre.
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
- **Trädhöjd:** Meta och World Resources Institute (WRI), High Resolution Canopy Height Maps. Tolan m.fl. (2024), *Remote Sensing of Environment*. Licens CC BY 4.0. Hämtad från AWS Open Data (`dataforgood-fb-data`, ruta 120012030) och omsamplad till 1 m och 10 m. Skogsandelen i `land.png`, trädhöjderna i `trad.png` och backkanterna i `are.json` är härledda ur den.
- **Liftar, backar, byggnader, vägar och platser:** © OpenStreetMap contributors, licens ODbL 1.0. Hämtat via Overture Maps Foundation, release 2026-11-18.0. `are.json` är en härledd databas och omfattas därför av ODbL 1.0.
- **Platser:** Overture Maps Foundation, CDLA Permissive 2.0.
- **Byggnader:** dessutom Microsoft ML Building Footprints (ODbL).
- **Program och typsnitt:** three.js (MIT). Typsnitten Barlow och Barlow Condensed (SIL Open Font License).

## Tekniskt

- **Terrängen** delas i rutor om 64 × 64 punkter med fyra detaljnivåer. Den finaste nivån (7,5 m) byggs bara närmast åkaren.
- **Långt bort** används ett grövre yttre rutnät med 163 m upplösning.
- **Träd** är instansierade och läggs ut per ruta runt åkaren, i tre nivåer:
  - Närmast kameran (65–140 m beroende på grafiknivå) är granarna byggda av barrkvistar med hängande grenar. Snön på grenarna ökar med höjden mot trädgränsen. Bara dessa granar och björkarna närmast kastar skuggor.
  - Längre bort (upp till 260–560 m) visas samma detaljgran som bilder från tre håll på korsade plan. Bilderna renderas när spelet startar, och snön läggs på per träd efter höjd över havet.
  - Tätheten följer trädhöjdskartan: så många träd att kronorna täcker ungefär den andel skog som kartan visar, plus unga granar och björkar under de stora. Höga träd står därför glesare än låga.
  - Granarna blir smalare mot trädgränsen. Fjällbjörkarna har kala, rödbruna kvistkronor.
  - Tallarna har krokig stam, grå bark nedtill och rödbrun upptill, och barrtofsar på glesa grenar.
  - Alla barrträd och björkar svajar lätt i vinden. Toppen rör sig mest.
  - Längst bort används enkla koner och kronor.
- **Hus, liftstolpar och liftvagnar** ritas också instansierat.
  - Fasaden ritas i husets shader: panel eller timmer, hörnbrädor, stenfot, fönster med karm, spröjs och fönsterbleck, dörr och lampa. Fönstren lyser varmt när det skymmer.
  - Balkongerna är egna instanser med räcken av spjälor och snö på golvet.
  - Röken från skorstenarna är partiklar som driver med vinden. Den ritas bara nära kameran.
- **Snörök:** när åkaren svänger, bromsar eller landar sprutar snö upp. Mer i lössnö och vid hårda inbromsningar.
- **Kameran** skakar lätt i hög fart och dyker ner vid landning. Med inställningen Kamerarörelse: Lugn stängs skakningen av. Åkaren fjädrar i knäna vid landning och går djupare ner när den bromsar eller åker fort.
- **Snön** ritas i terrängens shader.
  - Varje pistpunkt har koordinater tvärs och längs närmaste backe (`cordTex`, 7 m upplösning). Manchester, pistmaskinens drag och andra åkares spår ritas i de koordinaterna, så de följer backens riktning.
  - Räfflorna är normalstörningar med rundade åsar och V-formade fåror. De tonas ut när de blir mindre än en bildpunkt.
  - Glittret är enstaka snökorn med slumpvis lutade fasetter. Ett korn blänker när det speglar solen mot kameran, och bara i direkt solljus.
- **Åkarens egna spår:** varje skida lämnar en fåra med två väggar och en botten. Den är smal vid carving, bred vid sladd och djup i lössnö.
- **Åkaren** (`skier.js`) är ett skelett med 15 ben och hud.
  - Benen och armarna styrs med invers kinematik: skidorna följer marken, och innerskidan lyfts när åkaren lutar.
  - Stavarna sätts i snön vid svängbyten.
  - Kläderna har tygtexturer med sömmar och veck som ritas i koden.
- **Ljudet** byggs av filtrerat brus och oscillatorer. Ljudet skiljer sig mellan:
  - carving, sladd, is och lössnö
  - manchesterns surr i låg fart
  - fartvind med byar, stavisättningar och landningar
  - vind i träden när det finns skog runt åkaren
- **Texturer** (barr, kvistar, skyltar) ritas i koden när spelet startar. Inga bildfiler från tredje part används.
- **Grafiknivåerna Hög, Mellan och Låg** ändrar:
  - siktavstånd
  - upplösningen på bergsskuggorna
  - antalet andra åkare
- **Sparad data:** inställningar, rekord, spökåk och statistik sparas i webbläsarens `localStorage`. Om lagringen är avstängd fungerar spelet ändå, men inget sparas.
- **Testläge:** `window.__are` exponerar spelets tillstånd och en `step(dt)`-funktion för automatiska tester.
