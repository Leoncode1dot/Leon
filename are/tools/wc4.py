import os, rasterio, numpy as np
from rasterio.windows import from_bounds
os.environ.setdefault('CURL_CA_BUNDLE','/root/.ccr/ca-bundle.crt')
url='/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N63E012_Map.tif'
with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif'):
    with rasterio.open(url) as ds:
        w=from_bounds(12.85,63.355,13.20,63.475,ds.transform)
        a=ds.read(1,window=w)
        b=rasterio.windows.bounds(w,ds.transform)
        print(a.shape,b,np.unique(a,return_counts=True))
        np.save('wc_big.npy',a); open('wc_bounds.txt','w').write(repr(b))
