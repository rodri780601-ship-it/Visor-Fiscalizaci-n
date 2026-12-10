"""Genera js/data.js (formato columnar compacto) desde la planilla nacional de fiscalizaciones (base SAFF).

Uso:
    py herramientas/generar_datos.py datos/fiscalizaciones_nacional.xlsx --comunas datos/comunas.zip --salida js/

- Lee las hojas «Detalle» (una fila por fiscalización; se descarta la fila TOTAL) y «Coordenadas»
  (puntos UTM WGS84), y las une por «ID fiscalización».
- Cruza regiones y comunas con la cartografía BCN (tablas de alias en herramientas/comun.py).
  Falla con un mensaje claro si aparece una comuna sin cruce.
- Clasifica cada punto con los polígonos comunales completos (índice espacial STRtree):
    ok           cae en su comuna declarada con el huso registrado
    huso         cae en su comuna declarada sólo con otro huso (18, 19, 12 o 17): se usa ese huso
    otra_comuna  cae en Chile, pero en otra comuna: se mantiene la ubicación y se guarda la comuna según coordenadas
    fuera        no cae en Chile con ningún huso
    sin          la fiscalización no tiene coordenadas
- No se exporta la columna «Referencia del punto» (texto libre que puede contener nombres o RUT).
"""
import argparse
import datetime as dt
import json
import os
import re
import sys
from collections import Counter, defaultdict

import numpy as np
import pandas as pd
import shapely
from pyproj import Transformer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comun import ALIAS_COMUNAS, ALIAS_REGIONES, ORDEN_REGIONES, REGIONES, REGIONES_CORTO, comunas_wgs84, norm  # noqa: E402

HUSOS = [18, 19, 12, 17]          # continente, Isla de Pascua (12) y Juan Fernández (17)
EPOCA = dt.date(2010, 1, 1)        # fechas como días desde esta fecha
CALIDADES = ['ok', 'huso', 'otra_comuna', 'fuera', 'sin']
MINUS = {'de', 'del', 'la', 'las', 'los', 'el', 'y', 'e'}
SIGLAS = {'CONAF', 'SAFF', 'GLT'}


def titulo(s):
    """«OFICINA PROVINCIAL BIO BIO» → «Oficina Provincial Bio Bio», con artículos en minúscula."""
    out = []
    for i, w in enumerate(str(s).split()):
        lw = w.lower()
        out.append(w if w in SIGLAS else (lw if i and lw in MINUS else lw[:1].upper() + lw[1:]))
    return ' '.join(out)


def texto(v, defecto):
    return defecto if v is None or (isinstance(v, float) and np.isnan(v)) or str(v).strip() == '' else str(v).strip()


TB = {'BOSQUE NATIVO': 'Bosque nativo', 'PLANTACION': 'Plantación', 'FORMACION XEROFITICA': 'Formación xerofítica', 'SIN DATO': 'Sin dato'}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('planilla', help='Planilla Excel nacional (hojas Detalle y Coordenadas)')
    ap.add_argument('--comunas', required=True, help='Shapefile comprimido de comunas de la Mapoteca BCN')
    ap.add_argument('--salida', default='js/', help='Carpeta de salida (por defecto js/)')
    ap.add_argument('--corte', default=None, help='Fecha de corte de la base (AAAA-MM-DD); por defecto, la fecha máxima')
    a = ap.parse_args()

    # ---------- Cartografía ----------
    print('Leyendo cartografía', a.comunas)
    C = comunas_wgs84(a.comunas)
    claves = [norm(c['Comuna']) for c in C]
    geoms = np.array([c['geom'] for c in C], dtype=object)
    shapely.prepare(geoms)
    idx_com = {k: i for i, k in enumerate(claves)}
    reg_com = [int(c['codregion'] or 0) for c in C]
    tree = shapely.STRtree(geoms)

    # ---------- Planilla ----------
    print('Leyendo planilla', a.planilla)
    d = pd.read_excel(a.planilla, sheet_name='Detalle')
    d = d[d['N° informe'].astype(str).str.strip().str.upper() != 'TOTAL'].reset_index(drop=True)
    c = pd.read_excel(a.planilla, sheet_name='Coordenadas')
    c = c[c['ID fiscalización'].notna()].reset_index(drop=True)
    print('  Detalle: %d fiscalizaciones · Coordenadas: %d puntos' % (len(d), len(c)))

    # Regiones y comunas
    sin_reg = sorted(set(d['Región'].map(norm)) - set(ALIAS_REGIONES))
    if sin_reg:
        sys.exit('ERROR: región(es) sin cruce en ALIAS_REGIONES (herramientas/comun.py): %s' % ', '.join(sin_reg))
    d['_reg'] = d['Región'].map(lambda v: ALIAS_REGIONES[norm(v)])
    d['_com'] = d['Comuna'].map(lambda v: ALIAS_COMUNAS.get(norm(v), norm(v)))
    sin_com = sorted(set(d['_com']) - set(idx_com))
    if sin_com:
        sys.exit('ERROR: comuna(s) de la planilla sin cruce con la capa BCN: %s.\n'
                 'Agréguelas a ALIAS_COMUNAS en herramientas/comun.py.' % ', '.join(sin_com))
    d['_ci'] = d['_com'].map(idx_com)
    distinta = d[d['_reg'] != d['_ci'].map(lambda i: reg_com[i])]
    if len(distinta):
        print('  Aviso: %d fiscalizaciones con región declarada distinta de la región BCN de su comuna (se usa la BCN).' % len(distinta))
    d['_reg'] = d['_ci'].map(lambda i: reg_com[i])
    id2row = {int(v): i for i, v in enumerate(d['ID fiscalización'])}

    # ---------- Clasificación de puntos ----------
    c['_row'] = c['ID fiscalización'].map(lambda v: id2row.get(int(v), -1))
    huerf = int((c['_row'] < 0).sum())
    if huerf:
        print('  Aviso: %d puntos sin fiscalización en Detalle (se omiten).' % huerf)
        c = c[c['_row'] >= 0].reset_index(drop=True)
    E = pd.to_numeric(c['UTM Este (m)'], errors='coerce').to_numpy(float)
    N = pd.to_numeric(c['UTM Norte (m)'], errors='coerce').to_numpy(float)
    H = pd.to_numeric(c['Huso'], errors='coerce').to_numpy(float)
    rows = c['_row'].to_numpy()
    decl = d['_ci'].to_numpy()[rows]                      # comuna declarada (índice BCN) de cada punto
    n = len(c)
    valido = ~(np.isnan(E) | np.isnan(N))

    X, Y, EN = {}, {}, {}
    for h in HUSOS:
        tr = Transformer.from_crs(32700 + h, 4326, always_xy=True)
        x, y = tr.transform(np.where(valido, E, 0), np.where(valido, N, 0))
        x, y = np.asarray(x), np.asarray(y)
        ok = valido & np.isfinite(x) & np.isfinite(y)
        X[h], Y[h] = np.where(ok, x, np.nan), np.where(ok, y, np.nan)
        # ¿cae en su comuna declarada?
        en = np.zeros(n, bool)
        for ci in np.unique(decl):
            m = (decl == ci) & ok
            if m.any():
                en[m] = shapely.contains_xy(geoms[ci], X[h][m], Y[h][m])
        EN[h] = en

    def comuna_en(h, m):
        """Índice de la comuna (o -1) que contiene los puntos m con el huso h."""
        out = np.full(n, -1)
        sel = np.where(m & np.isfinite(X[h]))[0]
        if len(sel):
            pts = shapely.points(X[h][sel], Y[h][sel])
            pi, gi = tree.query(pts, predicate='intersects')
            out[sel[pi]] = gi
        return out

    q = np.array(['fuera'] * n, dtype=object)
    husoU = np.full(n, np.nan)
    cq = np.full(n, -1)
    hdecl = np.where(np.isnan(H), 18, H).astype(int)
    hdecl = np.where(np.isin(hdecl, HUSOS), hdecl, 18)
    lon, lat = np.full(n, np.nan), np.full(n, np.nan)

    def usar(m, h):
        lon[m], lat[m], husoU[m] = X[h][m], Y[h][m], h

    # 1) huso declarado en la comuna declarada
    for h in HUSOS:
        m = (hdecl == h) & EN[h]
        q[m] = 'ok'; usar(m, h)
    # 2) otro huso en la comuna declarada
    for h in HUSOS:
        m = (q == 'fuera') & (hdecl != h) & EN[h]
        q[m] = 'huso'; usar(m, h)
    # 3) en Chile, pero en otra comuna: primero con el huso declarado, luego con los otros
    for paso in ('declarado', 'otros'):
        for h in HUSOS:
            m = (q == 'fuera') & valido & ((hdecl == h) if paso == 'declarado' else (hdecl != h))
            ci = comuna_en(h, m)
            m2 = m & (ci >= 0)
            q[m2] = 'otra_comuna'; cq[m2] = ci[m2]; usar(m2, h)
    q[~valido] = 'fuera'

    # ---------- Registros ----------
    pts_por = defaultdict(list)
    for k in range(n):
        pts_por[rows[k]].append(k)
    rank = {'ok': 0, 'huso': 1, 'otra_comuna': 2, 'fuera': 3}

    corte = a.corte or max(d['Fecha'].dropna()).strftime('%Y-%m-%d')
    dic = defaultdict(list)
    pos = defaultdict(dict)

    def ix(campo, v):
        p = pos[campo]
        if v not in p:
            p[v] = len(dic[campo]); dic[campo].append(v)
        return p[v]

    # El diccionario de comunas sigue el orden de la cartografía (índice BCN)
    for k in claves:
        ix('com', k)

    cols = defaultdict(list)
    P = defaultdict(list)
    rq = []
    for i, r in d.iterrows():
        f = r['Fecha']
        cols['id'].append(int(r['ID fiscalización']))
        cols['inf'].append(str(r['N° informe']).strip())
        cols['f'].append(None if pd.isna(f) else (f.date() - EPOCA).days)
        cols['y'].append(int(r['Año']) if not pd.isna(r['Año']) else (f.year if not pd.isna(f) else None))
        cols['reg'].append(int(r['_reg']))
        cols['prov'].append(ix('prov', C[r['_ci']]['Provincia']))
        cols['com'].append(int(r['_ci']))
        cols['ofi'].append(ix('ofi', titulo(texto(r['Oficina'], 'Sin oficina'))))
        cols['est'].append(ix('est', texto(r['Estado'], 'Sin estado').capitalize()))
        cols['tf'].append(ix('tf', texto(r['Tipo de fiscalización'], 'Sin tipo')))
        cols['sub'].append(ix('sub', texto(r['Subtipo'], 'Sin subtipo')))
        cols['ori'].append(ix('ori', texto(r['Origen'], 'No informado')))
        cols['ti'].append(ix('ti', texto(r['Tipo de infracción'], 'Sin dato')))
        cols['tb'].append(ix('tb', TB.get(norm(texto(r['Tipo de bosque'], 'Sin dato')), 'Sin dato')))
        for k_src, k_dst in (('Sup. programada (ha)', 'sp'), ('Sup. fiscalizada (ha)', 'sf'), ('Sup. infraccionada (ha)', 'si')):
            v = pd.to_numeric(r[k_src], errors='coerce')
            cols[k_dst].append(0 if pd.isna(v) else int(round(float(v) * 100)))
        ks = pts_por.get(i, [])
        cols['np'].append(len(ks))
        # Punto representativo: el primero de mejor calidad
        best = min(ks, key=lambda k: (rank[q[k]], ks.index(k)), default=None)
        cols['pp'].append(-1 if best is None or q[best] == 'fuera' else ks.index(best))
        rq.append('sin' if best is None else q[best])
        for k in ks:
            P['e'].append(None if np.isnan(E[k]) else int(round(E[k])))
            P['n'].append(None if np.isnan(N[k]) else int(round(N[k])))
            P['hd'].append(None if np.isnan(H[k]) else int(H[k]))
            P['hu'].append(None if np.isnan(husoU[k]) else int(husoU[k]))
            P['lon'].append(None if np.isnan(lon[k]) else int(round(lon[k] * 1e5)))
            P['lat'].append(None if np.isnan(lat[k]) else int(round(lat[k] * 1e5)))
            P['q'].append(CALIDADES.index(q[k]))
            P['cq'].append(int(cq[k]))

    # Delta de coordenadas dentro de cada fiscalización (puntos cercanos entre sí → números cortos)
    def delta(arr):
        out, k = [], 0
        for npt in cols['np']:
            prev = None
            for j in range(npt):
                v = arr[k + j]
                out.append(v if (prev is None or v is None) else v - prev)
                if v is not None:
                    prev = v
            k += npt
        return out
    for kk in ('e', 'n', 'lon', 'lat'):
        P[kk] = delta(P[kk])

    # ---------- Resumen de calidad ----------
    reg_p = np.array([cols['reg'][r] for r in rows])
    resumen = {}
    for cod in ORDEN_REGIONES:
        m = reg_p == cod
        rp = Counter(q[m])
        rr = Counter(qq for qq, rg in zip(rq, cols['reg']) if rg == cod)
        resumen[cod] = {'puntos': {k: int(rp.get(k, 0)) for k in CALIDADES[:4]}, 'registros': {k: int(rr.get(k, 0)) for k in CALIDADES}}
    tot_p = Counter(q)
    print('\nCalidad de coordenadas por región (puntos | fiscalizaciones)')
    print('%-24s %7s %6s %7s %6s | %6s %5s %6s %5s %5s' % ('Región', 'ok', 'huso', 'otra c.', 'fuera', 'ok', 'huso', 'otra', 'fuera', 'sin'))
    for cod in ORDEN_REGIONES:
        p, r = resumen[cod]['puntos'], resumen[cod]['registros']
        print('%-24s %7d %6d %7d %6d | %6d %5d %6d %5d %5d' % (REGIONES_CORTO[cod][:24], p['ok'], p['huso'], p['otra_comuna'], p['fuera'],
              r['ok'], r['huso'], r['otra_comuna'], r['fuera'], r['sin']))
    print('%-24s %7d %6d %7d %6d | %s' % ('TOTAL', tot_p['ok'], tot_p['huso'], tot_p['otra_comuna'], tot_p['fuera'], dict(Counter(rq))))
    marc = c['Validación'].astype(str).str.contains('fuera del rango', case=False, na=False).to_numpy()
    print('Puntos marcados en «Validación» como fuera de rango: %d (de ellos, clasificados «fuera»: %d)' % (marc.sum(), int((q[marc] == 'fuera').sum())))

    # ---------- Salida ----------
    meta = {
        'fuente': 'Base SAFF – CONAF (hojas Detalle y Coordenadas)',
        'corte': corte, 'archivo': os.path.basename(a.planilla),
        'generado': dt.date.today().isoformat(), 'epoca': EPOCA.isoformat(),
        'n': len(d), 'puntos': n, 'calidades': CALIDADES,
        'regiones': {str(k): {'nombre': REGIONES[k], 'corto': REGIONES_CORTO[k], 'orden': ORDEN_REGIONES.index(k)} for k in ORDEN_REGIONES},
        'calidad': {str(k): v for k, v in resumen.items()},
    }
    dicts = {k: v for k, v in dic.items()}
    datos = {'dic': dicts, 'col': dict(cols), 'pts': dict(P)}
    os.makedirs(a.salida, exist_ok=True)
    ruta = os.path.join(a.salida, 'data.js')
    with open(ruta, 'w', encoding='utf-8') as f:
        f.write('// Generado por herramientas/generar_datos.py desde la planilla de fiscalizaciones. No editar a mano.\n')
        f.write('// Formato columnar: js/data_loader.js lo expande a window.FISC_DATA.\n')
        f.write('window.FISC_META=' + json.dumps(meta, ensure_ascii=False, separators=(',', ':')) + ';\n')
        f.write('window.FISC_COL=' + json.dumps(datos, ensure_ascii=False, separators=(',', ':')).replace('null', 'null') + ';\n')
    print('\n%s: %.2f MB (%d fiscalizaciones, %d puntos)' % (ruta, os.path.getsize(ruta) / 1e6, len(d), n))


if __name__ == '__main__':
    main()
