"""Genera la cartografía nacional del visor desde la capa «División comunal» de la Mapoteca BCN.

Uso:
    py herramientas/generar_cartografia.py datos/comunas.zip --salida js/ [--tolerancia 0.0012]

Produce:
    js/comunas_bcn.js   window.COMUNAS_BCN (FeatureCollection WGS84 simplificada) y window.COMUNAS_META
    js/regiones_bcn.js  window.REGIONES_BCN (contorno regional: qué tramos de los límites comunales lo forman)
"""
import argparse
import json
import os
import sys

import numpy as np
import shapely
from pyproj import Geod

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comun import REGIONES, REGIONES_CORTO, ORDEN_REGIONES, norm, comunas_wgs84  # noqa: E402

GEOD = Geod(ellps='WGS84')
ARTICULOS = {'DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'Y'}


def area_km2(g):
    return abs(GEOD.geometry_area_perimeter(g)[0]) / 1e6


def candidatos_abr(nombre):
    """Candidatos de abreviatura de 3 letras, del más natural al menos natural."""
    pal = [p for p in norm(nombre).replace('-', ' ').split() if p]
    pal = [p.replace('Ñ', 'N') for p in pal]
    sig = [p for p in pal if p not in ARTICULOS] or pal
    c = []
    if len(pal) == 1:
        c.append(pal[0][:3])
    elif len(pal) == 2:
        c.append(pal[0][0] + pal[1][:2])                       # LA UNION → LUN, RIO BUENO → RBU
    else:
        c.append(''.join(p[0] for p in pal[:3]))
        c.append(sig[0][0] + ''.join(p[0] for p in sig[1:3]).ljust(2, sig[0][-1]))
    junto = ''.join(sig)
    c.append(junto[:3])
    # Primera letra + consonantes siguientes, luego todas las combinaciones ordenadas
    cons = [ch for ch in junto[1:] if ch not in 'AEIOU']
    if len(cons) >= 2:
        c.append(junto[0] + cons[0] + cons[1])
    for i in range(1, len(junto)):
        for j in range(i + 1, len(junto)):
            c.append(junto[0] + junto[i] + junto[j])
    return [x for x in dict.fromkeys(c) if len(x) == 3 and x.isalpha()]


def simplificar_cobertura(geoms, tol):
    """Simplifica respetando los bordes compartidos (sin huecos ni traslapes)."""
    try:
        return list(shapely.coverage_simplify(np.array(geoms, dtype=object), tol, simplify_boundary=True))
    except Exception as e:  # cobertura no válida: se simplifica polígono por polígono
        print('  Aviso: coverage_simplify falló (%s); se usa simplify por polígono.' % e)
        return [g.simplify(tol, preserve_topology=True) for g in geoms]


def limpiar(g, min_km2):
    """Quita partes degeneradas e islotes menores que min_km2 (sólo para el dibujo)."""
    g = shapely.make_valid(g) if not g.is_valid else g
    partes = [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and not p.is_empty]
    grandes = [p for p in partes if area_km2(p) >= min_km2]
    if not grandes and partes:
        grandes = [max(partes, key=lambda p: p.area)]
    return shapely.MultiPolygon(grandes) if len(grandes) > 1 else grandes[0]


def codificar(g, dec=5):
    """Geometría compacta: lista de polígonos; cada polígono, lista de anillos; cada anillo, enteros
    (coordenada × 10^dec) con codificación delta [x0, y0, dx1, dy1, …], sin repetir el punto de cierre.
    js/comunas_bcn.js la decodifica a GeoJSON al cargar. Devuelve (polígonos, n° de vértices)."""
    k = 10 ** dec
    polys, nv = [], 0
    for p in getattr(g, 'geoms', [g]):
        anillos = []
        for ring in [p.exterior] + list(p.interiors):
            c = np.round(np.asarray(ring.coords)[:-1] * k).astype(np.int64)
            keep = np.ones(len(c), bool)
            keep[1:] = np.any(c[1:] != c[:-1], axis=1)   # quita duplicados tras redondear
            c = c[keep]
            if len(c) < 3:
                continue
            d = np.vstack([c[:1], np.diff(c, axis=0)]).ravel().tolist()
            anillos.append(d)
            nv += len(c)
        if anillos:
            polys.append(anillos)
    return polys, nv


def contorno_regional(polys, dec=5):
    """Tramos de los anillos comunales que forman el contorno de una región.

    polys: lista de (índice de comuna, polígonos codificados por codificar()). El contorno se expresa con
    los mismos vértices de las comunas, de modo que ambas líneas coinciden y el archivo queda pequeño.
    Devuelve una lista de [comuna, polígono, anillo, a, b, a, b…] (vértices a..b; sin a, b = anillo completo)
    separada en (principal, detalle): detalle son islas menores, que se dibujan sólo de cerca."""
    k = 10 ** dec
    anillos, geoms = [], []
    for ic, pp in polys:
        partes = []
        for ip, p in enumerate(pp):
            rs = []
            for ir, d in enumerate(p):
                c = np.cumsum(np.array(d, dtype=np.int64).reshape(-1, 2), axis=0) / k
                c = np.vstack([c, c[:1]])
                rs.append(c)
                anillos.append((ic, ip, ir, c))
            partes.append(shapely.Polygon(rs[0], rs[1:]))
        g = shapely.make_valid(shapely.MultiPolygon(partes))
        geoms.append(shapely.MultiPolygon([x for x in shapely.get_parts(shapely.get_parts([g])) if x.geom_type == 'Polygon']))
    # La capa BCN trae rendijas y traslapes entre comunas vecinas: se cierran para que no cuenten como contorno
    limpia = shapely.coverage_clean(np.array(geoms, dtype=object), gap_width=RENDIJA)
    # Los huecos interiores (lagunas, franjas que la BCN no asigna a ninguna comuna) no son límite regional;
    # se conservan sólo los grandes, por si al cerrar rendijas se cerró la boca de un fiordo
    lineas = []
    for p in shapely.get_parts(shapely.union_all(limpia)):
        lineas += [p.exterior] + [h for h in p.interiors if area_km2(shapely.Polygon(h)) >= HUECO_KM2]
    borde = shapely.multilinestrings([shapely.linestrings(np.asarray(x.coords)) for x in lineas])
    shapely.prepare(borde)
    principal, detalle = [], []
    for ic, ip, ir, c in anillos:
        medio = (c[1:] + c[:-1]) / 2
        en = shapely.dwithin(borde, shapely.points(medio), 2e-5)
        if not en.any():
            continue
        if en.all():
            (principal if area_km2(shapely.Polygon(c)) >= DETALLE_KM2 else detalle).append([ic, ip, ir])
            continue
        cambios = np.flatnonzero(np.diff(np.concatenate([[0], en.astype(int), [0]])))
        principal.append([ic, ip, ir] + cambios.tolist())
    return principal, detalle


RENDIJA = 0.0025       # ancho máximo (grados) de las rendijas entre comunas ya simplificadas
DETALLE_KM2 = 10.0     # islas menores: contorno regional sólo desde zoom 7
HUECO_KM2 = 20.0       # huecos interiores menores: no se dibujan como límite regional

DECODIFICADOR_REG = '''(function (E) {
  // El contorno regional reutiliza los vértices de window.COMUNAS_BCN: [comuna, polígono, anillo, a, b, a, b…].
  const C = (window.COMUNAS_BCN || { features: [] }).features;
  const lineas = T => { const o = []; T.forEach(t => {
    const g = C[t[0]].geometry, r = (g.type === 'Polygon' ? g.coordinates : g.coordinates[t[1]])[t[2]];
    if (t.length === 3) o.push(r); else for (let i = 3; i < t.length; i += 2) o.push(r.slice(t[i], t[i + 1] + 1));
  }); return { type: 'MultiLineString', coordinates: o }; };
  const F = [];
  E.forEach(e => { F.push({ type: 'Feature', properties: e[0], geometry: lineas(e[1]) }); if (e[2].length) F.push({ type: 'Feature', properties: Object.assign({ detalle: 1 }, e[0]), geometry: lineas(e[2]) }); });
  return { type: 'FeatureCollection', features: F };
})'''

DECODIFICADOR = '''(function (E, k) {
  // Decodifica la geometría compacta (enteros delta) a GeoJSON WGS84.
  const ring = d => { const o = []; let x = 0, y = 0; for (let i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; o.push([x / k, y / k]); } o.push(o[0]); return o; };
  return { type: 'FeatureCollection', features: E.map(e => { const P = e[1].map(p => p.map(ring)); return { type: 'Feature', properties: e[0], geometry: P.length === 1 ? { type: 'Polygon', coordinates: P[0] } : { type: 'MultiPolygon', coordinates: P } }; }) };
})'''


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('zip', help='Shapefile comprimido de la Mapoteca BCN (comunas.zip)')
    ap.add_argument('--salida', default='js/', help='Carpeta de salida (por defecto js/)')
    ap.add_argument('--tolerancia', type=float, default=0.0012, help='Tolerancia de simplificación en grados (≈100–130 m)')
    ap.add_argument('--islote-km2', type=float, default=1.0, help='Superficie mínima de islotes que se dibujan (km²)')
    a = ap.parse_args()

    print('Leyendo', a.zip)
    com = comunas_wgs84(a.zip)
    antes = len(com)
    com = [c for c in com if 'ANTARTIC' not in norm(c['Comuna']) or 'CABO' in norm(c['Comuna'])]
    com = [c for c in com if norm(c['Comuna']) != 'ANTARTICA']
    if len(com) != antes:
        print('  Se excluyó el Territorio Chileno Antártico.')
    print('  %d comunas' % len(com))

    for c in com:
        c['area'] = area_km2(c['geom'])
    print('Simplificando (tolerancia %.5f°)…' % a.tolerancia)
    simp = simplificar_cobertura([c['geom'] for c in com], a.tolerancia)

    # Abreviaturas únicas por región
    usadas = {}
    for c in sorted(com, key=lambda c: -c['area']):
        reg = int(c['codregion'] or 0)
        u = usadas.setdefault(reg, set())
        abr = next((x for x in candidatos_abr(c['Comuna']) if x not in u), None)
        if abr is None:
            sys.exit('No se pudo generar una abreviatura única para %s' % c['Comuna'])
        u.add(abr)
        c['abr'] = abr

    feats, meta, nvert = [], {}, 0
    for c, g in zip(com, simp):
        reg = int(c['codregion'] or 0)
        key = norm(c['Comuna'])
        if key in meta:
            sys.exit('Comuna duplicada en la capa BCN: %s' % key)
        geom, nv = codificar(limpiar(g, a.islote_km2))
        nvert += nv
        props = dict(com=key, nombre=c['Comuna'], region=REGIONES.get(reg, c['Region']), codregion=reg,
                     provincia=c['Provincia'], cod=int(c['cod_comuna'] or 0), area=round(c['area'], 2), abr=c['abr'])
        feats.append([props, geom])
        meta[key] = [c['Comuna'], c['abr'], reg, c['Provincia']]
    feats.sort(key=lambda f: (ORDEN_REGIONES.index(f[0]['codregion']) if f[0]['codregion'] in ORDEN_REGIONES else 99, f[0]['nombre']))

    # Regiones: contorno formado por tramos de los límites comunales ya simplificados
    regs = []
    for cod in ORDEN_REGIONES:
        ix = [i for i, f in enumerate(feats) if f[0]['codregion'] == cod]
        if not ix:
            continue
        area = sum(c['area'] for c in com if int(c['codregion'] or 0) == cod)
        b = shapely.total_bounds(np.array([g for c, g in zip(com, simp) if int(c['codregion'] or 0) == cod], dtype=object))
        principal, detalle = contorno_regional([(i, feats[i][1]) for i in ix])
        regs.append([{'codregion': cod, 'nombre': REGIONES[cod], 'corto': REGIONES_CORTO[cod],
                     'orden': ORDEN_REGIONES.index(cod), 'area': round(area, 1), 'bbox': [round(float(x), 4) for x in b]},
                     principal, detalle])

    os.makedirs(a.salida, exist_ok=True)
    cab = '// Generado por herramientas/generar_cartografia.py desde la capa «División comunal» (Mapoteca BCN). No editar a mano.\n'
    sep = (',', ':')
    p1 = os.path.join(a.salida, 'comunas_bcn.js')
    with open(p1, 'w', encoding='utf-8') as f:
        f.write(cab)
        f.write('window.COMUNAS_BCN=' + DECODIFICADOR + '(' + json.dumps(feats, ensure_ascii=False, separators=sep) + ',1e5);\n')
        f.write('window.COMUNAS_META=' + json.dumps(meta, ensure_ascii=False, separators=sep) + ';\n')
    p2 = os.path.join(a.salida, 'regiones_bcn.js')
    with open(p2, 'w', encoding='utf-8') as f:
        f.write(cab)
        f.write('window.REGIONES_BCN=' + DECODIFICADOR_REG + '(' + json.dumps(regs, ensure_ascii=False, separators=sep) + ');\n')
    for p in (p1, p2):
        print('  %s: %.2f MB' % (p, os.path.getsize(p) / 1e6))
    print('Listo: %d comunas (%d vértices), %d regiones.' % (len(feats), nvert, len(regs)))


if __name__ == '__main__':
    main()
