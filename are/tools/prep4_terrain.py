import json, math, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, label, binary_dilation
from grid import *
# Copernicus DEM GLO-30 (höjd över havet, EGM2008), 1" i lat, 2" i lon
COP=np.load('cop.npy').astype(np.float64)
def cop_at(lat,lon,A=COP): return map_coordinates(A,[(64.000138888-np.asarray(lat))*3600-0.5,(np.asarray(lon)-11.999722222)*1800-0.5],order=3,mode='nearest')
GX,GZ=np.meshgrid(np.arange(NX)*SP,np.arange(NZ)*SP); glat,glon=ll(GX,GZ)
H=gaussian_filter(cop_at(glat,glon),0.9)
H2=gaussian_filter(H,2.0); w=np.clip((650-H)/150,0,1)*0.6; H=H*(1-w)+H2*w
WC=np.load('wc_big.npy')  # 12.85..13.20, 63.355..63.475, 12000 px/deg
def wc_at(lat,lon): return map_coordinates(WC,[(63.475-lat)*12000-0.5,(lon-12.85)*12000-0.5],order=0,mode='nearest')
Wg=(wc_at(glat,glon)==80); lab,n=label(Wg); LAKE=None; big_n=0
for i in range(1,n+1):
    m=lab==i
    if m.sum()<3: Wg[m]=False; continue
    lvl=np.percentile(H[m],20)
    if m.sum()>big_n: big_n=m.sum(); LAKE=lvl
    H[m]=lvl-0.4; ring=binary_dilation(m,iterations=2)&~m; H[ring]=np.maximum(H[ring],lvl+0.3)
print('LAKE',LAKE,'max',H.max())
H[~Wg&(H<LAKE+0.3)]=LAKE+0.3
# marktäcke på 10 m
MX,MZ=np.meshgrid((np.arange(LW)+.5)*WX/LW,(np.arange(LH)+.5)*WZ/LH); mlat,mlon=ll(MX,MZ)
acc={k:np.zeros((LH,LW)) for k in (10,50,80,60)}
for dy in (-1/3,0,1/3):
  for dx in (-1/3,0,1/3):
    L=wc_at(mlat+dy*(WZ/LH)/MLAT,mlon+dx*(WX/LW)/MLON)
    for k in acc: acc[k]+=(L==k)/9
forest=gaussian_filter(acc[10],0.6); built=gaussian_filter(acc[50],0.8); water=acc[80]; rock=gaussian_filter(acc[60],0.8)
# yttre ring
OX,OZ=np.meshgrid(OCX-OHALF+np.arange(ON)*OSP,OCZ-OHALF+np.arange(ON)*OSP); olat,olon=ll(OX,OZ)
OH=cop_at(olat,olon,gaussian_filter(COP,(2.5,1.25)))
WCO=np.load('wco_big.npy')
def wco_at(lat,lon): return map_coordinates(WCO,[(63.68-lat)/(0.53)*2000-0.5,(lon-12.45)/1.15*2000-0.5],order=0,mode='nearest')
OW=(wco_at(olat,olon)==80); lab2,n2=label(OW)
for i in range(1,n2+1):
    m=lab2==i
    if m.sum()>=2: OH[m]=np.percentile(OH[m],30)-1
ofor=np.zeros((ON,ON)); obuilt=np.zeros((ON,ON)); orock=np.zeros((ON,ON))
for dy in np.linspace(-.4,.4,5):
  for dx in np.linspace(-.4,.4,5):
    L=wco_at(olat+dy*OSP/MLAT,olon+dx*OSP/MLON); ofor+=(L==10)/25; obuilt+=(L==50)/25; orock+=(L==60)/25
def hin(x,z): return map_coordinates(H,[np.asarray(z)/SP,np.asarray(x)/SP],order=1,mode='nearest')
def hout(x,z): return map_coordinates(OH,[(np.asarray(z)-(OCZ-OHALF))/OSP,(np.asarray(x)-(OCX-OHALF))/OSP],order=1,mode='nearest')
def hcomb(x,z):
    inside=(x>=0)&(x<=WX)&(z>=0)&(z<=WZ)
    return np.where(inside,hin(np.clip(x,0,WX),np.clip(z,0,WZ)),hout(x,z))
def ao_bake(PX,PZ,h0):
    occ=np.zeros(PX.shape); K=12
    for k in range(K):
        a=2*math.pi*k/K; dx,dz=math.cos(a),math.sin(a); m=np.zeros(PX.shape)
        for dd in (8,16,28,45,70,110,170,260,400):
            m=np.maximum(m,(hcomb(PX+dx*dd,PZ+dz*dd)-h0)/dd)
        occ+=np.sin(np.arctan(np.maximum(m,0)))
    return np.clip(1-occ/K,0,1)
AX,AZ=np.meshgrid((np.arange(AW)+.5)*WX/AW,(np.arange(AH)+.5)*WZ/AH)
ao=ao_bake(AX,AZ,hin(AX,AZ)); oao=ao_bake(OX,OZ,OH); print('ao',ao.min(),ao.mean())
import os; OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')+'/'
def enc_h(A,base,scale):
    e=np.clip((A-base)*scale,0,65535).astype(np.uint32); im=np.zeros(A.shape+(3,),np.uint8); im[...,0]=e>>8; im[...,1]=e&255; return im
u8=lambda a: np.clip(a*255+0.5,0,255).astype(np.uint8)
Image.fromarray(enc_h(H,300,20)).save(OUT+'terrain.png',optimize=True)
Image.fromarray(enc_h(OH,0,10)).save(OUT+'outer.png',optimize=True)
B=u8(np.clip(rock,0,1)*0.98); B[water>0.5]=255
Image.fromarray(np.stack([u8(forest),u8(built),B],-1)).save(OUT+'land.png',optimize=True)
Image.fromarray(u8(ao)).save(OUT+'light.png',optimize=True)
OB=u8(np.clip(orock,0,1)*0.98); OB[OW]=255
Image.fromarray(np.stack([u8(ofor),u8(obuilt),OB],-1)).save(OUT+'outer_land.png',optimize=True)
Image.fromarray(u8(oao)).save(OUT+'outer_light.png',optimize=True)
np.save('H.npy',H); np.save('forest.npy',forest); np.save('built.npy',built); np.save('water.npy',water); np.save('OH.npy',OH)
json.dump(dict(nx=NX,nz=NZ,sp=SP,lat0=LAT0,lon0=LON0,mlat=MLAT,mlon=MLON,lake=float(LAKE)-0.4,base=300,scale=20,lw=LW,lh=LH,
  outer=dict(n=ON,sp=OSP,x0=OCX-OHALF,z0=OCZ-OHALF,base=0,scale=10)),open('meta4.json','w'))
print('klart')
