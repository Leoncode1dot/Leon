# Dataskript

Så skapades spelets datafiler. Skripten körs i en egen arbetsmapp (mellanfilerna hamnar där) och skriver
`terrain.png`, `outer.png`, `land.png`, `light.png`, `outer_land.png`, `outer_light.png` och `are.json` i mappen ovanför.
Kräver Python 3 med numpy, scipy, Pillow, rasterio, requests och pyarrow.

1. `hamta_dem.sh`: Copernicus DEM GLO-30 (två 1°-rutor) → `cop.npy`
2. `wc4.py`, `wco4.py`: ESA WorldCover 2021 för spelområdet och den yttre ringen → `wc_big.npy`, `wco_big.npy`
3. `prep4_terrain.py`: höjdrutnät 15 m, sjöar, marktäcke, ambient ocklusion → PNG-filerna och `meta4.json`, `H.npy`
4. `ovr.py`: Overture Maps (release 2026-11-18.0) inom spelområdet → mappen `ov/`
5. `prep4_osm.py`: liftar, backar, vägar, byggnader och platser → `are.json`

`grid.py` innehåller spelets koordinatsystem (x österut, z söderut, origo 63,46° N 12,90° Ö, 15 m rutor).
