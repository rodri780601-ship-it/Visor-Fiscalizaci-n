"""Genera la cartografía nacional del visor desde la capa «División comunal» de la Mapoteca BCN.

Uso:
    py herramientas/generar_cartografia.py datos/comunas.zip --salida js/ [--tolerancia 0.0012] [--paso 0.0001]

Produce un único archivo, js/cartografia_bcn.js, con:
    window.CARTOGRAFIA_BCN  TopoJSON cuantizado (objeto «comunas»; cada borde compartido se guarda una
                            sola vez) y la lista de regiones. Para que pese menos, cada arco va como texto
                            (diferencias en base64url, ver empacar); el visor lo expande al cargar. El visor obtiene las comunas con
                            topojson.feature y las regiones con topojson.merge por codregion (js/estado.js).
    window.COMUNAS_META     clave normalizada → [nombre, sigla, código de región, provincia]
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


def simplificar_cobertura(geoms, tol, hueco):
    """Limpia y simplifica respetando los bordes compartidos (sin huecos ni traslapes).
    La capa BCN no es una cobertura exacta: hay rendijas y traslapes de pocos metros entre comunas vecinas.
    coverage_clean los elimina (rendijas de hasta «hueco» grados) y deja cada límite con vértices idénticos
    en ambas comunas; así el límite queda como un solo arco en la topología y las regiones se unen sin huecos."""
    try:
        g = np.array(geoms, dtype=object)
        if hasattr(shapely, 'coverage_clean'):   # shapely ≥ 2.2 (GEOS ≥ 3.14)
            g = shapely.coverage_clean(g, gap_width=hueco)
        else:
            print('  Aviso: esta versión de shapely no tiene coverage_clean; las regiones pueden quedar con rendijas.')
        return list(shapely.coverage_simplify(g, tol, simplify_boundary=True))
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


def anillos_cuantizados(g, x0, y0, paso):
    """Polígonos → anillos abiertos de enteros (rejilla de «paso» grados), sin puntos repetidos tras redondear."""
    polys = []
    for p in getattr(g, 'geoms', [g]):
        anillos = []
        for ring in [p.exterior] + list(p.interiors):
            c = np.asarray(ring.coords)[:-1]
            q = np.column_stack([np.round((c[:, 0] - x0) / paso), np.round((c[:, 1] - y0) / paso)]).astype(np.int64)
            keep = np.ones(len(q), bool)
            keep[1:] = np.any(q[1:] != q[:-1], axis=1)
            q = q[keep]
            if len(q) > 1 and (q[0] == q[-1]).all():
                q = q[:-1]
            if len(q) >= 3:
                anillos.append([tuple(map(int, v)) for v in q])
        if anillos:
            polys.append(anillos)
    return polys


def topologia(geoms_q):
    """Construye los arcos TopoJSON: cada anillo se corta donde cambia el conjunto de anillos que comparten
    el borde, de modo que un límite entre dos comunas queda como un solo arco (recorrido en un sentido por una
    y en el contrario por la otra). Devuelve (arcos, geometrías con índices de arco)."""
    anillos = [r for polys in geoms_q for p in polys for r in p]
    dueños = {}
    for k, r in enumerate(anillos):
        n = len(r)
        for i in range(n):
            a, b = r[i], r[(i + 1) % n]
            dueños.setdefault((a, b) if a < b else (b, a), []).append(k)
    dueño = lambda a, b: tuple(sorted(dueños[(a, b) if a < b else (b, a)]))
    arcos, indice = [], {}

    def arco(pts):
        t = tuple(pts)
        if t in indice:
            return indice[t]
        rev = t[::-1]
        if rev in indice:
            return ~indice[rev]
        indice[t] = len(arcos)
        arcos.append(pts)
        return indice[t]

    def cortar(r):
        n = len(r)
        dd = [dueño(r[i], r[(i + 1) % n]) for i in range(n)]      # dd[i]: borde r[i] → r[i+1]
        cortes = [i for i in range(n) if dd[i] != dd[i - 1]]
        if not cortes:                                            # anillo sin cambios: inicio canónico
            k = r.index(min(r))
            return [arco(r[k:] + r[:k] + [r[k]])]
        out = []
        for j, c0 in enumerate(cortes):
            c1 = cortes[(j + 1) % len(cortes)]
            idx = list(range(c0, c1 + 1)) if c1 > c0 else list(range(c0, n)) + list(range(0, c1 + 1))
            out.append(arco([r[i % n] for i in idx]))
        return out

    geoms = [[[cortar(r) for r in p] for p in polys] for polys in geoms_q]
    return arcos, geoms


B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'


def empacar(pts):
    """Arco cuantizado → texto: primer punto absoluto y luego diferencias (codificación delta de TopoJSON),
    cada entero en zigzag y en trozos de 5 bits con bit de continuación, uno por carácter base64url.
    Con la simplificación de ~100 m casi todas las diferencias caben en 1 o 2 caracteres."""
    out = []
    px = py = 0
    for x, y in pts:
        for v in (x - px, y - py):
            z = (v << 1) ^ (v >> 63)          # zigzag (enteros de Python: el desplazamiento conserva el signo)
            while z >= 32:
                out.append(B64[32 | (z & 31)])
                z >>= 5
            out.append(B64[z])
        px, py = x, y
    return ''.join(out)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('zip', help='Shapefile comprimido de la Mapoteca BCN (comunas.zip)')
    ap.add_argument('--salida', default='js/', help='Carpeta de salida (por defecto js/)')
    ap.add_argument('--tolerancia', type=float, default=0.0012, help='Tolerancia de simplificación en grados (≈100–130 m)')
    ap.add_argument('--rendija', type=float, default=0.0002, help='Rendijas entre comunas que se cierran al limpiar (grados; ≈20 m)')
    ap.add_argument('--paso', type=float, default=0.0001, help='Rejilla de cuantización en grados (≈11 m; menos de 1 píxel a zoom 12)')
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
    print('Limpiando y simplificando (tolerancia %.5f°)…' % a.tolerancia)
    simp = simplificar_cobertura([c['geom'] for c in com], a.tolerancia, a.rendija)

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

    # Comunas: limpieza, orden (región de norte a sur, luego nombre) y cuantización en una rejilla común
    filas, meta = [], {}
    for c, g in zip(com, simp):
        reg = int(c['codregion'] or 0)
        key = norm(c['Comuna'])
        if key in meta:
            sys.exit('Comuna duplicada en la capa BCN: %s' % key)
        props = dict(com=key, nombre=c['Comuna'], region=REGIONES.get(reg, c['Region']), codregion=reg,
                     provincia=c['Provincia'], cod=int(c['cod_comuna'] or 0), area=round(c['area'], 2), abr=c['abr'])
        filas.append((props, limpiar(g, a.islote_km2)))
        meta[key] = [c['Comuna'], c['abr'], reg, c['Provincia']]
    filas.sort(key=lambda f: (ORDEN_REGIONES.index(f[0]['codregion']) if f[0]['codregion'] in ORDEN_REGIONES else 99, f[0]['nombre']))
    b = shapely.bounds(shapely.union_all([g for _, g in filas]).envelope)
    x0, y0 = float(np.floor(b[0])), float(np.floor(b[1]))
    print('Construyendo la topología (rejilla de %.5f°)…' % a.paso)
    arcos, geoms = topologia([anillos_cuantizados(g, x0, y0, a.paso) for _, g in filas])
    objetos = []
    for (props, _), gm in zip(filas, geoms):
        if not gm:
            sys.exit('La comuna %s quedó sin geometría tras cuantizar.' % props['com'])
        objetos.append(dict(type='Polygon', arcs=gm[0], properties=props) if len(gm) == 1
                       else dict(type='MultiPolygon', arcs=gm, properties=props))
    nvert = sum(len(x) for x in arcos)

    # Regiones: sólo sus atributos; la geometría se obtiene en el visor uniendo las comunas (topojson.merge)
    regs = []
    for cod in ORDEN_REGIONES:
        gs = [g for p, g in filas if p['codregion'] == cod]
        if not gs:
            continue
        bb = shapely.bounds(shapely.union_all([x.envelope for x in gs]).envelope)
        area = sum(c['area'] for c in com if int(c['codregion'] or 0) == cod)
        regs.append({'codregion': cod, 'nombre': REGIONES[cod], 'corto': REGIONES_CORTO[cod],
                     'orden': ORDEN_REGIONES.index(cod), 'area': round(area, 1), 'bbox': [round(float(x), 4) for x in bb]})

    topo = {'type': 'Topology', 'transform': {'scale': [a.paso, a.paso], 'translate': [x0, y0]},
            'objects': {'comunas': {'type': 'GeometryCollection', 'geometries': objetos}},
            'arcs': [empacar(x) for x in arcos], 'regiones': regs}
    os.makedirs(a.salida, exist_ok=True)
    sep = (',', ':')
    ruta = os.path.join(a.salida, 'cartografia_bcn.js')
    with open(ruta, 'w', encoding='utf-8') as f:
        f.write('// Generado por herramientas/generar_cartografia.py desde la capa «División comunal» (Mapoteca BCN). No editar a mano.\n')
        f.write('// TopoJSON cuantizado con arcos empaquetados en texto: js/estado.js los expande y convierte en comunas (topojson.feature) y regiones (topojson.merge).\n')
        f.write('window.CARTOGRAFIA_BCN=' + json.dumps(topo, ensure_ascii=False, separators=sep) + ';\n')
        f.write('window.COMUNAS_META=' + json.dumps(meta, ensure_ascii=False, separators=sep) + ';\n')
    print('  %s: %.2f MB' % (ruta, os.path.getsize(ruta) / 1e6))
    print('Listo: %d comunas, %d arcos (%d vértices), %d regiones.' % (len(objetos), len(arcos), nvert, len(regs)))


if __name__ == '__main__':
    main()
