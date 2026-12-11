#!/bin/sh
# Copernicus DEM GLO-30, två rutor som täcker Åre med omnejd (öppen hink på AWS, ingen inloggning)
set -e
for e in 012 013; do
  curl -fsSL -o cop_E$e.tif "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N63_00_E${e}_00_DEM/Copernicus_DSM_COG_10_N63_00_E${e}_00_DEM.tif"
done
python3 - <<'PY'
import numpy as np, rasterio
a = rasterio.open('cop_E012.tif').read(1); b = rasterio.open('cop_E013.tif').read(1)
np.save('cop.npy', np.concatenate([a, b], axis=1).astype(np.float32))
PY
