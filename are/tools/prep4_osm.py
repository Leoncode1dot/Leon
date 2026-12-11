import json, re, math, collections, numpy as np, pyarrow.parquet as pq, shapely
from shapely.geometry import LineString, MultiLineString, Point, Polygon
from shapely.ops import linemerge
from scipy.ndimage import map_coordinates
from grid import *
H=np.load('H.npy'); META=json.load(open('meta4.json'))
def hgt(x,z): return map_coordinates(H,[np.atleast_1d(z)/SP,np.atleast_1d(x)/SP],order=1,mode='nearest')
def toxz(g):
    a=np.array(g.coords); x,z=xz(a[:,1],a[:,0]); return np.c_[x,z]
inside=lambda P,m=20: (P[:,0]>m)&(P[:,0]<WX-m)&(P[:,1]>m)&(P[:,1]<WZ-m)
def resample(P,step):
    L=np.r_[0,np.cumsum(np.hypot(*np.diff(P,axis=0).T))]
    if L[-1]<1: return P
    s=np.r_[np.arange(0,L[-1],step),L[-1]]
    return np.c_[np.interp(s,L,P[:,0]),np.interp(s,L,P[:,1])]
r1=lambda v: round(float(v),1)
tags=lambda r: dict(r.get('source_tags') or [])
INF=pq.read_table('ov/infra.parquet').to_pylist(); LU=pq.read_table('ov/landuse.parquet').to_pylist()

# ---------------- liftar ----------------
AREA_ORDER=['Duved','Tegefjäll','Ullådalen','Rödkullen','Åre By','Högzonen','Sadeln','Björnen']
def area_of_ref(ref):
    if not ref: return None
    m=re.match(r'([A-ZÅ]+)R?(\d+)',ref); p,n=m.group(1),int(m.group(2))
    if p=='D': return 'Duved' if n<=7 else 'Tegefjäll'
    if p=='Å': return 'Ullådalen' if n<=15 else 'Rödkullen' if n<=21 else 'Åre By'
    if p=='H': return 'Högzonen'
    if p=='B': return 'Sadeln' if n in (36,37,47,48) else 'Björnen'
TYPE_SV={'cable_car':'Kabinbana','gondola':'Gondol','chair_lift':'Stollift','t-bar':'Ankarlift','platter':'Knapplift','magic_carpet':'Rullband','drag_lift':'Släplift','funicular':'Bergbana'}
pylons=[toxz(shapely.from_wkb(r['geometry']))[0] for r in INF if r['subtype']=='aerialway' and r['class']=='pylon']
lifts=[]
for r in INF:
    if r['subtype']!='aerialway' or r['class'] in ('pylon','aerialway_station','zip_line'): continue
    g=shapely.from_wkb(r['geometry']); P=toxz(g)
    if not inside(P).all(): continue
    t=tags(r); full=(r['names'] or {}).get('primary') or ''
    m=re.match(r'^([A-ZÅ]+\d+)\s*(?:-\s*)?(.*)$',full)
    ref,name=(m.group(1),m.group(2).strip()) if m else (None,full)
    if name.startswith('Rullband'): name='Rullband'
    if not name: name=TYPE_SV.get(r['class'],'Lift')
    h=hgt(P[:,0],P[:,1])
    if h[0]>h[-1]: P=P[::-1]; h=h[::-1]
    line=LineString(P); pyl=[]
    for q in pylons:
        if line.distance(Point(q))<6: pyl.append((line.project(Point(q)),q))
    pyl.sort(key=lambda a:a[0])
    L=float(line.length)
    lifts.append(dict(key='L'+(r['sources'][0]['record_id'].split('@')[0] if r['sources'] else name),name=name,ref=ref,type=r['class'],
        pts=[[r1(x),r1(z)] for x,z in P],pyl=[[r1(q[0]),r1(q[1])] for s,q in pyl if 15<s<L-15],
        len=round(L),ha=round(float(h[0])),hb=round(float(h[-1])),
        occ=int(t['aerialway:occupancy']) if t.get('aerialway:occupancy','').isdigit() else None,
        cap=int(t['aerialway:capacity']) if t.get('aerialway:capacity','').isdigit() else None,
        dur=t.get('aerialway:duration'),detach=t.get('aerialway:detachable'),bubble=t.get('aerialway:bubble'),area=area_of_ref(ref),src='osm'))
# bergbanan (funicular) från transportlagret
TR=pq.read_table('ov/transportation_segment.parquet').to_pylist()
fun=[shapely.from_wkb(r['geometry']) for r in TR if r['subtype']=='rail' and r['class']=='funicular']
fl=linemerge(MultiLineString(fun)) if len(fun)>1 else fun[0]
if fl.geom_type=='MultiLineString': fl=max(fl.geoms,key=lambda g:g.length)
P=toxz(fl); h=hgt(P[:,0],P[:,1])
if h[0]>h[-1]: P=P[::-1]; h=h[::-1]
lifts.append(dict(key='Lbergbanan',name='Bergbanan',ref=None,type='funicular',pts=[[r1(x),r1(z)] for x,z in P],pyl=[],len=round(float(LineString(P).length)),ha=round(float(h[0])),hb=round(float(h[-1])),occ=None,cap=None,dur=None,area='Åre By',src='osm'))
def nearest_area(P):
    best=(1e18,None); ln=LineString(P) if len(P)>1 else Point(P[0])
    for l in lifts:
        if not l['area']: continue
        d=ln.distance(LineString(l['pts']))
        if d<best[0]: best=(d,l['area'])
    return best[1]
for l in lifts:
    if not l['area']: l['area']=nearest_area(np.array(l['pts']))
print('lifts',len(lifts),collections.Counter(l['area'] for l in lifts))

# ---------------- backar ----------------
COL={'novice':'green','easy':'blue','intermediate':'red','advanced':'black','expert':'black','freeride':'free'}
RANK={'green':0,'blue':1,'red':2,'black':3,'free':4}
groups=collections.defaultdict(list); links=[]; areas=[]
for r in LU:
    if r['subtype']!='winter_sports' or r['class'] not in ('downhill',): continue
    g=shapely.from_wkb(r['geometry']); t=tags(r)
    if g.geom_type in ('Polygon','MultiPolygon'):
        for pg in (g.geoms if g.geom_type=='MultiPolygon' else [g]):
            P=toxz(pg.exterior);
            if inside(P,0).any(): areas.append([[r1(x),r1(z)] for x,z in P])
        continue
    P=toxz(g); ok=inside(P,25)
    if not ok.any(): continue
    if not ok.all():  # klipp vid kanten
        idx=np.where(ok)[0]; P=P[idx.min():idx.max()+1]
        if len(P)<2: continue
    name=t.get('piste:name') or t.get('name') or (r['names'] or {}).get('primary')
    diff=t.get('piste:difficulty'); groom=t.get('piste:grooming')
    w=t.get('width'); w=float(re.sub('[^0-9.]','',w)) if w and re.sub('[^0-9.]','',w) else None
    seg=dict(P=P,diff=diff,groom=groom,oneway=t.get('oneway')=='yes' or t.get('piste:oneway')=='yes',width=w,ref=t.get('piste:ref') or t.get('ref'))
    if name: groups[re.sub(r'^\d+\s+','',name).strip()].append(seg)
    else: links.append(seg)
def orient(P,oneway):
    if oneway: return P
    h=hgt(P[:,0],P[:,1]); return P if h[0]>=h[-1] else P[::-1]
runs=[]
for name,segs in groups.items():
    wl=collections.Counter()
    for s in segs:
        L=float(LineString(s['P']).length)
        if s['diff'] in COL: wl[COL[s['diff']]]+=L
    color=wl.most_common(1)[0][0] if wl else 'blue'
    ml=linemerge(MultiLineString([LineString(orient(s['P'],s['oneway'])) for s in segs]))
    parts=list(ml.geoms) if ml.geom_type=='MultiLineString' else [ml]
    parts.sort(key=lambda g:-g.length)
    main=orient(np.array(parts[0].coords),any(s['oneway'] for s in segs))
    if LineString(main).length<60: continue
    main=resample(main,8.0)
    h=hgt(main[:,0],main[:,1])
    groomed=not all(s['groom']=='backcountry' or s['diff']=='freeride' for s in segs)
    ref=next((s['ref'] for s in segs if s['ref']),None)
    widths=[s['width'] for s in segs if s['width']]
    runs.append(dict(key='R'+name+'|'+color,name=name,ref=ref,color=color,pts=[[r1(x),r1(z)] for x,z in main],
        extra=[[[r1(x),r1(z)] for x,z in resample(orient(np.array(p.coords),False),10.0)] for p in parts[1:] if p.length>30],
        len=round(float(LineString(main).length)),drop=round(float(h[0]-h[-1])),top=round(float(h[0])),groomed=groomed,mogul=any(s['groom']=='mogul' for s in segs),
        width=round(float(np.median(widths))) if widths else None,area=nearest_area(main),src='osm'))
runs=[r for r in runs if r['drop']>8]
print('runs',len(runs),collections.Counter(r['color'] for r in runs),collections.Counter(r['area'] for r in runs))
LINK=[]
for s in links:
    P=resample(orient(s['P'],s['oneway']),10.0)
    if len(P)<2: continue
    LINK.append(dict(color=COL.get(s['diff'],'link'),groomed=s['groom']!='backcountry' and s['diff']!='freeride',pts=[[r1(x),r1(z)] for x,z in P]))
print('links',len(LINK))

# ---------------- snowpark (läget från OSM: SkiStar Snow Park, svart linje) ----------------
sp=[r for r in LU if r['class']=='snow_park' and 'Svart' in ((r['names'] or {}).get('primary') or '')][0]
P=toxz(shapely.from_wkb(sp['geometry'])); P=orient(P,True)
d=P[-1]-P[0]; Lp=float(np.hypot(*d)); d=d/Lp
park=dict(origin=[r1(P[0][0]-d[0]*10),r1(P[0][1]-d[1]*10)],dir=[round(float(d[0]),5),round(float(d[1]),5)],len=int(min(560,Lp)),half=34,src='osm-läge')
park_lines=[]
for r in LU:
    if r['class']=='snow_park':
        Q=toxz(shapely.from_wkb(r['geometry'])); park_lines.append(dict(name=(r['names'] or {}).get('primary'),pts=[[r1(x),r1(z)] for x,z in Q]))
print('park',park)

# ---------------- byggnader: roterad omslutande rektangel med bevarad yta ----------------
BL=pq.read_table('ov/buildings_building.parquet').to_pylist()
SMALL={'house','detached','bungalow','hut','semidetached_house','cabin','garage','garages','shed','farm_auxiliary','barn','roof','outbuilding','service'}
blds=[]; rng=np.random.default_rng(3)
for r in BL:
    g=shapely.from_wkb(r['geometry'])
    if g.geom_type=='MultiPolygon': g=max(g.geoms,key=lambda p:p.area)
    if g.geom_type!='Polygon': continue
    P=toxz(g.exterior); poly=Polygon(P)
    if not inside(P,30).all() or poly.area<14: continue
    rr=poly.minimum_rotated_rectangle; C=np.array(rr.exterior.coords)[:4]
    e1=C[1]-C[0]; e2=C[2]-C[1]; a1=float(np.hypot(*e1)); a2=float(np.hypot(*e2))
    k=math.sqrt(poly.area/(a1*a2)); w=a1*k; dpt=a2*k; ang=math.atan2(e1[0],e1[1])
    if dpt>w: w,dpt=dpt,w; ang=math.atan2(e2[0],e2[1])
    cx,cz=poly.centroid.x,poly.centroid.y
    cls=r.get('class'); area=poly.area
    if cls in SMALL or (cls is None and area<130): kind=0
    elif cls in ('apartments','hotel','commercial','retail','office','civic','school','industrial') and area>350 or area>700: kind=2
    else: kind=1
    fl=r.get('num_floors'); tagged=1 if fl else 0
    if not fl: fl=1 if kind==0 and area<70 else 2 if kind==0 else (2+int(area>250)) if kind==1 else (3+int(area>900)+int(area>1800))
    if not tagged and float(hgt(cx,cz)[0])>800: fl=min(fl,2)  # fjällstationer och restauranger: låga hus när våningsantal saknas
    if cls in ('garage','garages','shed','hut','roof','outbuilding'): fl=1
    blds.append([r1(cx),r1(cz),r1(w),r1(dpt),int(min(fl,8)),kind,round(ang+math.pi/2,3),int(rng.integers(0,1000)),1 if r['sources'][0]['dataset']=='OpenStreetMap' else 0,tagged])
print('buildings',len(blds),collections.Counter(b[5] for b in blds))

# ---------------- vägar och järnväg ----------------
RW={'trunk':9,'primary':8,'secondary':7,'tertiary':6.5,'unclassified':5,'residential':5,'living_street':4.5,'service':4,'pedestrian':5}
roads=[]
for r in TR:
    g=shapely.from_wkb(r['geometry'])
    if g.geom_type!='LineString': continue
    P=toxz(g)
    if not inside(P,0).any(): continue
    if r['subtype']=='road' and r['class'] in RW: roads.append(dict(t=r['class'],w=RW[r['class']],pts=[[r1(x),r1(z)] for x,z in P]))
    elif r['subtype']=='rail' and r['class']=='standard_gauge': roads.append(dict(t='rail',w=4,pts=[[r1(x),r1(z)] for x,z in P]))
print('roads',len(roads))

# ---------------- platser ----------------
pois=[]
LAND=pq.read_table('ov/land.parquet').to_pylist()
for r in LAND:
    if r['class'] in ('peak','saddle') and (r['names'] or {}).get('primary'):
        q=toxz(shapely.from_wkb(r['geometry']))[0]
        if inside(np.array([q]),0).all(): pois.append(dict(n=r['names']['primary'],k=r['class'],x=r1(q[0]),z=r1(q[1]),ele=r.get('elevation')))
DIV=pq.read_table('ov/div.parquet').to_pylist()
for r in DIV:
    if r['subtype']=='locality' and (r['names'] or {}).get('primary'):
        q=toxz(shapely.from_wkb(r['geometry']))[0]
        if inside(np.array([q]),100).all(): pois.append(dict(n=r['names']['primary'],k='place',x=r1(q[0]),z=r1(q[1])))
PL=pq.read_table('ov/places_place.parquet').to_pylist()
EAT={'restaurant','cafe','bar','coffee_shop','casual_eatery','fast_food_restaurant'}
seen=[]
for r in PL:
    cat=r['basic_category']; n=(r['names'] or {}).get('primary')
    if not n or r['operating_status']=='permanently_closed': continue
    k='eat' if cat in EAT else 'hotel' if cat in ('hotel','lodging') else 'resort' if (cat=='resort' and n in ('Ullådalen',)) else None
    if not k or r['confidence']<(0.75 if k=='eat' else 0.9 if k=='hotel' else 0.85): continue
    q=toxz(shapely.from_wkb(r['geometry']))[0]
    if not inside(np.array([q]),40).all(): continue
    if any(s[0]==n.lower()[:10] and math.hypot(s[1]-q[0],s[2]-q[1])<120 for s in seen): continue
    seen.append((n.lower()[:10],q[0],q[1]))
    pois.append(dict(n=n,k='place' if k=='resort' else k,x=r1(q[0]),z=r1(q[1])))
WAT=pq.read_table('ov/base_water.parquet').to_pylist()
for r in WAT:
    n=(r['names'] or {}).get('primary')
    if not n or r['class'] not in ('lake','pond','water','reservoir'): continue
    g=shapely.from_wkb(r['geometry'])
    if g.geom_type not in ('Polygon','MultiPolygon'): continue
    gx=shapely.transform(g,lambda c: np.c_[xz(c[:,1],c[:,0])])
    gi=gx.intersection(shapely.box(200,200,WX-200,WZ-200))
    if gi.is_empty or gi.area<3000: continue
    c=gi.representative_point(); pois.append(dict(n=n,k='lake',x=r1(c.x),z=r1(c.y)))
print('pois',len(pois),collections.Counter(p['k'] for p in pois))

for p in pois: p['h']=round(float(hgt(p['x'],p['z'])[0]))
out=dict(meta=dict(META,src={'dem':'Copernicus DEM GLO-30','land':'ESA WorldCover 2021','osm':'OpenStreetMap via Overture Maps 2026-11-18.0'}),
  lifts=lifts,runs=runs,links=LINK,pisteAreas=areas,park=park,parkLines=park_lines,buildings=blds,roads=roads,pois=pois,areas=AREA_ORDER)
import os; OUTF=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','are.json')
json.dump(out,open(OUTF,'w'),separators=(',',':'),ensure_ascii=False)
print('are.json',os.path.getsize(OUTF)//1024,'KB')
