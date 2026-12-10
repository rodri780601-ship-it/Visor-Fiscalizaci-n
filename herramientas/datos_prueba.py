"""Genera un data.js SINTÉTICO (por defecto 50.000 fiscalizaciones) para pruebas de rendimiento del visor.

Uso:
    py herramientas/datos_prueba.py --comunas datos/comunas.zip [--n 50000] [--base js/data.js] [--salida prueba/]

Luego abra index.html?prueba en el navegador: el visor carga prueba/data.js en lugar de js/data.js.

- Usa el mismo formato columnar que herramientas/generar_datos.py (lo expande js/data_loader.js).
- Los atributos (fecha, tipo, estado, superficies…) se toman al azar de fiscalizaciones reales de la base
  indicada en --base; el 70 % conserva la comuna del registro real y el 30 % se reparte uniformemente
  entre todas las comunas, para cubrir todo el territorio.
- Cada fiscalización tiene de 1 a 3 puntos, sorteados dentro del polígono real de su comuna
  (calidad «ok», huso UTM según la longitud). Un 1 % queda sin coordenadas.
- No contiene datos de personas: los identificadores y números de informe son ficticios.
"""
import argparse
import datetime as dt
import json
import os
import sys
from collections import Counter

import numpy as np
import shapely
from pyproj import Transformer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comun import ORDEN_REGIONES, comunas_wgs84, norm  # noqa: E402


def leer_base(ruta):
    meta = col = None
    with open(ruta, encoding='utf-8') as f:
        for linea in f:
            if linea.startswith('window.FISC_META='):
                meta = json.loads(linea[len('window.FISC_META='):].rstrip().rstrip(';'))
            elif linea.startswith('window.FISC_COL='):
                col = json.loads(linea[len('window.FISC_COL='):].rstrip().rstrip(';'))
    if not meta or not col:
        sys.exit('ERROR: %s no tiene el formato de generar_datos.py' % ruta)
    return meta, col


def puntos_en(geom, k, rng):
    """k puntos uniformes dentro de geom (muestreo por rechazo sobre su bbox)."""
    x0, y0, x1, y1 = geom.bounds
    out_x, out_y = [], []
    while len(out_x) < k:
        m = max(64, k * 4)
        x = rng.uniform(x0, x1, m); y = rng.uniform(y0, y1, m)
        dentro = shapely.contains_xy(geom, x, y)
        out_x.extend(x[dentro]); out_y.extend(y[dentro])
    return np.array(out_x[:k]), np.array(out_y[:k])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--comunas', required=True, help='Shapefile comprimido de comunas de la Mapoteca BCN')
    ap.add_argument('--base', default='js/data.js', help='data.js real del que se toman diccionarios y distribuciones')
    ap.add_argument('--n', type=int, default=50000, help='Número de fiscalizaciones sintéticas (por defecto 50.000)')
    ap.add_argument('--salida', default='prueba/', help='Carpeta de salida (por defecto prueba/)')
    ap.add_argument('--semilla', type=int, default=1, help='Semilla aleatoria')
    a = ap.parse_args()
    rng = np.random.default_rng(a.semilla)

    meta, base = leer_base(a.base)
    dic, bc = base['dic'], base['col']
    nb = len(bc['id'])
    print('Base real: %d fiscalizaciones' % nb)

    C = comunas_wgs84(a.comunas)
    claves = [norm(c['Comuna']) for c in C]
    if claves != dic['com'][:len(claves)]:
        sys.exit('ERROR: el orden de comunas de la cartografía no coincide con el de %s; regenere ambos.' % a.base)
    geoms = [c['geom'] for c in C]
    for g in geoms:
        shapely.prepare(g)
    reg_com = [int(c['codregion'] or 0) for c in C]
    validas = [i for i, r in enumerate(reg_com) if r]           # excluye «Zona sin demarcar»
    prov_ix = {v: i for i, v in enumerate(dic['prov'])}
    prov_com = []
    for c in C:
        p = c['Provincia']
        if p not in prov_ix:
            prov_ix[p] = len(dic['prov']); dic['prov'].append(p)
        prov_com.append(prov_ix[p])

    n = a.n
    fuente = rng.integers(0, nb, n)                              # registro real que aporta los atributos
    com = np.array([bc['com'][j] for j in fuente])
    al_azar = rng.random(n) < 0.30
    com[al_azar] = rng.choice(validas, al_azar.sum())
    npts = rng.choice([1, 2, 3], n, p=[0.6, 0.3, 0.1])
    npts[rng.random(n) < 0.01] = 0

    cols = {k: [] for k in bc}
    copiar = ['f', 'y', 'ofi', 'est', 'tf', 'sub', 'ori', 'ti', 'tb', 'sp', 'sf', 'si']
    for k in range(n):
        j = int(fuente[k]); ci = int(com[k])
        cols['id'].append(90000000 + k)
        cols['inf'].append('PRUEBA-%05d' % (k + 1))
        for c in copiar:
            cols[c].append(bc[c][j])
        cols['reg'].append(reg_com[ci]); cols['prov'].append(prov_com[ci]); cols['com'].append(ci)
        cols['np'].append(int(npts[k])); cols['pp'].append(0 if npts[k] else -1)
    for k in list(cols):
        if not cols[k]:
            del cols[k]

    # Puntos: sorteo por comuna (vectorizado) y conversión a UTM
    lon = np.zeros(int(npts.sum())); lat = np.zeros_like(lon); pc = np.repeat(com, npts)
    for ci in np.unique(pc):
        m = pc == ci
        lon[m], lat[m] = puntos_en(geoms[ci], int(m.sum()), rng)
    huso = np.floor((lon + 180) / 6).astype(int) + 1
    E = np.zeros_like(lon); N = np.zeros_like(lon)
    for h in np.unique(huso):
        m = huso == h
        E[m], N[m] = Transformer.from_crs(4326, 32700 + int(h), always_xy=True).transform(lon[m], lat[m])

    P = {'e': [], 'n': [], 'hd': [], 'hu': [], 'lon': [], 'lat': [], 'q': [], 'cq': []}
    k = 0
    for cnt in npts:
        prev = None
        for t in range(cnt):
            v = (int(round(E[k])), int(round(N[k])), int(round(lon[k] * 1e5)), int(round(lat[k] * 1e5)))
            d = v if prev is None else tuple(x - y for x, y in zip(v, prev))
            prev = v
            P['e'].append(d[0]); P['n'].append(d[1]); P['lon'].append(d[2]); P['lat'].append(d[3])
            P['hd'].append(int(huso[k])); P['hu'].append(int(huso[k])); P['q'].append(0); P['cq'].append(int(pc[k]))
            k += 1

    reg = np.array(cols['reg'])
    reg_p = np.repeat(reg, npts)
    calidad = {}
    for cod in ORDEN_REGIONES:
        ok_r = int(((reg == cod) & (npts > 0)).sum()); sin_r = int(((reg == cod) & (npts == 0)).sum())
        calidad[str(cod)] = {'puntos': {'ok': int((reg_p == cod).sum()), 'huso': 0, 'otra_comuna': 0, 'fuera': 0},
                             'registros': {'ok': ok_r, 'huso': 0, 'otra_comuna': 0, 'fuera': 0, 'sin': sin_r}}
    meta.update({'fuente': 'DATOS SINTÉTICOS DE PRUEBA (herramientas/datos_prueba.py)', 'archivo': 'sintético',
                 'generado': dt.date.today().isoformat(), 'n': n, 'puntos': int(npts.sum()), 'calidad': calidad})

    os.makedirs(a.salida, exist_ok=True)
    ruta = os.path.join(a.salida, 'data.js')
    with open(ruta, 'w', encoding='utf-8') as f:
        f.write('// DATOS SINTÉTICOS generados por herramientas/datos_prueba.py, sólo para pruebas de rendimiento.\n')
        f.write('window.FISC_META=' + json.dumps(meta, ensure_ascii=False, separators=(',', ':')) + ';\n')
        f.write('window.FISC_COL=' + json.dumps({'dic': dic, 'col': cols, 'pts': P}, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print('%s: %.2f MB (%d fiscalizaciones, %d puntos; por región: %s)' % (
        ruta, os.path.getsize(ruta) / 1e6, n, int(npts.sum()), dict(sorted(Counter(cols['reg']).items()))))


if __name__ == '__main__':
    main()
