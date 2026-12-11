import math, json, numpy as np
LAT0=63.460; LON0=12.900; MLAT=111320.0; MLON=49820.21863218376; SP=15.0; NX=975; NZ=641
WX=(NX-1)*SP; WZ=(NZ-1)*SP
LW,LH=1461,960          # marktäcke 10 m/px
AW,AH=730,480           # AO 20 m/px
def ll(X,Z): return LAT0-np.asarray(Z)/MLAT, LON0+np.asarray(X)/MLON
def xz(lat,lon): return (np.asarray(lon)-LON0)*MLON, (LAT0-np.asarray(lat))*MLAT
def merc(lat,lon,Z):
    n=2**Z*256; lat=np.radians(lat)
    return (np.asarray(lon)+180)/360*n, (1-np.log(np.tan(lat)+1/np.cos(lat))/np.pi)/2*n
OCX,OCZ,OHALF,ON=WX/2,WZ/2,26000.0,320
OSP=2*OHALF/(ON-1)
