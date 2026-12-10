import pandas as pd, json, sys
from pyproj import Transformer
T={18:Transformer.from_crs(32718,4326,always_xy=True),19:Transformer.from_crs(32719,4326,always_xy=True)}
src=sys.argv[1]; out=sys.argv[2]
d=pd.read_excel(src,sheet_name='Detalle'); d=d[d['N° informe']!='TOTAL']
c=pd.read_excel(src,sheet_name='Coordenadas')
BB=(-73.9,-71.4,-40.9,-39.1)
inbb=lambda p: p is not None and BB[0]<=p[0]<=BB[1] and BB[2]<=p[1]<=BB[3]
def conv(e,n,h):
    if pd.isna(e) or pd.isna(n) or pd.isna(h): return None
    return T[int(h)].transform(float(e),float(n))
nz=lambda v: None if pd.isna(v) else v
pts={}
for _,r in c.iterrows():
    if pd.isna(r['ID fiscalización']): continue
    h=r['Huso']; p=conv(r['UTM Este (m)'],r['UTM Norte (m)'],h); q='ok'
    if not inbb(p):
        alt=conv(r['UTM Este (m)'],r['UTM Norte (m)'],37-int(h)) if not pd.isna(h) else None
        if inbb(alt): p=alt; q='huso'
        else: p=None; q='fuera'
    key=str(int(float(r['ID fiscalización'])))
    pts.setdefault(key,[]).append([round(p[0],6) if p else None, round(p[1],6) if p else None, str(nz(r['Referencia del punto']) or ''), nz(r['UTM Este (m)']), nz(r['UTM Norte (m)']), nz(h), q])
recs=[]
for _,r in d.iterrows():
    key=str(int(float(r['ID fiscalización'])))
    P=pts.get(key,[])
    first=next((p for p in P if p[0] is not None),None)
    if not P: q='sin'
    elif first is None: q='fuera'
    else: q=first[6]
    f=r['Fecha']
    recs.append(dict(id=key,inf=r['N° informe'],f=None if pd.isna(f) else f.strftime('%Y-%m-%d'),y=int(r['Año']),
      prov=r['Provincia'].title(),com=r['Comuna'],ofi=r['Oficina'].title(),est=r['Estado'].capitalize(),
      tf=r['Tipo de fiscalización'],sub=nz(r['Subtipo']) or 'Sin subtipo',ori=nz(r['Origen']) or 'No informado',
      ti=r['Tipo de infracción'],tb='Plantación' if r['Tipo de bosque']=='Plantacion' else r['Tipo de bosque'],
      sp=float(r['Sup. programada (ha)'] or 0),sf=float(r['Sup. fiscalizada (ha)'] or 0),si=float(r['Sup. infraccionada (ha)'] or 0),
      lon=first[0] if first else None,lat=first[1] if first else None,q=q,pts=P))
from collections import Counter
print(len(recs),Counter(r['q'] for r in recs))
meta=dict(fuente='Base SAFF – CONAF (hoja Detalle)',corte='2026-12-10',archivo='Fiscalizaciones_Los_Rios_2010_2026_infracciones_UTM.xlsx')
open(out,'w').write('// Generado desde la hoja "Detalle" (y "Coordenadas") de la planilla de fiscalizaciones.\nwindow.FISC_META='+json.dumps(meta,ensure_ascii=False)+';\nwindow.FISC_DATA='+json.dumps(recs,ensure_ascii=False,separators=(',',':'))+';\n')
