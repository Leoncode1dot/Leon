import os, rasterio, numpy as np
from rasterio.windows import from_bounds
from rasterio.enums import Resampling
os.environ.setdefault('CURL_CA_BUNDLE','/root/.ccr/ca-bundle.crt')
url='/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N63E012_Map.tif'
with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif'):
  with rasterio.open(url) as ds:
    w=from_bounds(12.45,63.15,13.60,63.68,ds.transform)
    a=ds.read(1,window=w,out_shape=(2000,2000),resampling=Resampling.mode)
    np.save('wco_big.npy',a); print(a.shape,rasterio.windows.bounds(w,ds.transform))
