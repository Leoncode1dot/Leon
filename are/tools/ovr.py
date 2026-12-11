import io, re, sys, json, requests, pyarrow.parquet as pq, pyarrow as pa, pyarrow.compute
B="https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com"; R="release/2026-11-18.0"
BBOX=(12.84,63.35,13.21,63.48)  # lon0,lat0,lon1,lat1
S=requests.Session()
class RangeFile(io.RawIOBase):
    def __init__(s,url,size): s.url=url; s.size=size; s.pos=0; s.cache={}; s.BS=1<<20; s.nreq=0
    def readable(s): return True
    def seekable(s): return True
    def tell(s): return s.pos
    def seek(s,o,w=0):
        s.pos = o if w==0 else s.pos+o if w==1 else s.size+o; return s.pos
    def _blk(s,i):
        if i not in s.cache:
            a=i*s.BS; b=min(s.size,a+s.BS)-1
            for k in range(5):
                try:
                    r=S.get(s.url,headers={'Range':f'bytes={a}-{b}'},timeout=60); r.raise_for_status(); break
                except Exception as e:
                    if k==4: raise
            s.cache[i]=r.content; s.nreq+=1
        return s.cache[i]
    def read(s,n=-1):
        if n<0: n=s.size-s.pos
        n=min(n,s.size-s.pos); out=bytearray()
        while n>0:
            i=s.pos//s.BS; o=s.pos-i*s.BS; blk=s._blk(i); c=blk[o:o+n]; out+=c; s.pos+=len(c); n-=len(c)
        return bytes(out)
    def readinto(s,b): d=s.read(len(b)); b[:len(d)]=d; return len(d)
def listing(prefix):
    keys=[];tok=None
    while True:
        u=f"{B}/?list-type=2&prefix={prefix}"+(f"&continuation-token={requests.utils.quote(tok)}" if tok else "")
        t=S.get(u,timeout=60).text
        keys+=list(zip(re.findall(r'<Key>([^<]*)</Key>',t),map(int,re.findall(r'<Size>([^<]*)</Size>',t))))
        m=re.search(r'<NextContinuationToken>([^<]*)<',t)
        if not m: break
        tok=m.group(1)
    return keys
def fetch(typ,cols=None,out=None):
    keys=listing(f"{R}/theme={typ[0]}/type={typ[1]}/")
    tables=[]
    for k,size in keys:
        f=RangeFile(f"{B}/{k}",size); pf=pq.ParquetFile(f)
        md=pf.metadata; names=[md.schema.column(i).path for i in range(md.num_columns)]
        ix={n:names.index(n) for n in ('bbox.xmin','bbox.xmax','bbox.ymin','bbox.ymax')}
        rgs=[]
        for g in range(md.num_row_groups):
            rg=md.row_group(g); st={n:rg.column(i).statistics for n,i in ix.items()}
            if any(v is None or not v.has_min_max for v in st.values()): rgs.append(g); continue
            if st['bbox.xmax'].max<BBOX[0] or st['bbox.xmin'].min>BBOX[2] or st['bbox.ymax'].max<BBOX[1] or st['bbox.ymin'].min>BBOX[3]: continue
            rgs.append(g)
        print(k.split('/')[-1][:12],'rowgroups',md.num_row_groups,'hit',len(rgs),flush=True)
        if not rgs: continue
        t=pf.read_row_groups(rgs,columns=cols)
        bb=t.column('bbox').combine_chunks()
        xmin=pa.compute.struct_field(bb,'xmin');xmax=pa.compute.struct_field(bb,'xmax');ymin=pa.compute.struct_field(bb,'ymin');ymax=pa.compute.struct_field(bb,'ymax')
        m=pa.compute.and_(pa.compute.and_(pa.compute.less_equal(xmin,BBOX[2]),pa.compute.greater_equal(xmax,BBOX[0])),pa.compute.and_(pa.compute.less_equal(ymin,BBOX[3]),pa.compute.greater_equal(ymax,BBOX[1])))
        t=t.filter(m); print('  rows',t.num_rows,'req',f.nreq,flush=True)
        if t.num_rows: tables.append(t)
    T=pa.concat_tables(tables) if tables else None
    if T is not None and out: pq.write_table(T,out)
    return T
if __name__=='__main__':
    typ=sys.argv[1].split('/'); out=sys.argv[2]
    T=fetch(typ,None,out); print('TOTAL',None if T is None else T.num_rows)
    if T is not None: print(T.schema)
