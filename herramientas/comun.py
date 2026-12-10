"""Utilidades compartidas por los scripts de generación de datos y cartografía."""
import io
import re
import unicodedata
import zipfile

# Nombres oficiales de las regiones (para mostrar), por código BCN, y orden de norte a sur.
REGIONES = {
    15: 'Arica y Parinacota',
    1: 'Tarapacá',
    2: 'Antofagasta',
    3: 'Atacama',
    4: 'Coquimbo',
    5: 'Valparaíso',
    13: 'Metropolitana de Santiago',
    6: "Libertador General Bernardo O'Higgins",
    7: 'Maule',
    16: 'Ñuble',
    8: 'Biobío',
    9: 'La Araucanía',
    14: 'Los Ríos',
    10: 'Los Lagos',
    11: 'Aysén del General Carlos Ibáñez del Campo',
    12: 'Magallanes y de la Antártica Chilena',
}
ORDEN_REGIONES = [15, 1, 2, 3, 4, 5, 13, 6, 7, 16, 8, 9, 14, 10, 11, 12]
# Nombre corto (para tablas y gráficos)
REGIONES_CORTO = {
    15: 'Arica y Parinacota', 1: 'Tarapacá', 2: 'Antofagasta', 3: 'Atacama', 4: 'Coquimbo',
    5: 'Valparaíso', 13: 'Metropolitana', 6: "O'Higgins", 7: 'Maule', 16: 'Ñuble', 8: 'Biobío',
    9: 'La Araucanía', 14: 'Los Ríos', 10: 'Los Lagos', 11: 'Aysén', 12: 'Magallanes',
}

# Nombres de región de la planilla SAFF (abreviados) → código BCN
ALIAS_REGIONES = {
    'ARICA Y PARINACOTA': 15,
    'DE TARAPACA': 1,
    'DE ANTOFAGASTA': 2,
    'DE ATACAMA': 3,
    'DE COQUIMBO': 4,
    'DE VALPARAISO': 5,
    'METROPOLITANA DE SANTIAGO': 13,
    'DEL LIB. GRAL. B. OHIGGINS': 6,
    'DEL MAULE': 7,
    'DE ÑUBLE': 16,
    'DEL BIO-BIO': 8,
    'DE LA ARAUCANIA': 9,
    'DE LOS RIOS': 14,
    'DE LOS LAGOS': 10,
    'DE AISEN DEL GRAL. C. IBANEZ DEL C.': 11,
    'DE MAGALLANES Y ANTARTICA CHILENA': 12,
}

# Comunas de la planilla cuyo nombre no coincide con la BCN (nombre normalizado → nombre normalizado BCN)
ALIAS_COMUNAS = {
    'COIHAIQUE': 'COYHAIQUE',
    'MARCHIHUE': 'MARCHIGUE',
    'OHIGGINS': 'OHIGGINS',      # BCN: «O'Higgins»; la normalización quita el apóstrofe
    'NAVARINO': 'CABO DE HORNOS',  # nombre antiguo
}


def norm(s):
    """Mayúsculas, sin tildes ni diéresis (conserva la Ñ), sin apóstrofes ni espacios repetidos."""
    if s is None:
        return ''
    s = str(s).upper().replace('Ñ', '\0')
    s = unicodedata.normalize('NFKD', s)
    s = ''.join(ch for ch in s if not unicodedata.combining(ch)).replace('\0', 'Ñ')
    s = re.sub(r"[’'`´]", '', s)
    return re.sub(r'\s+', ' ', s).strip()


def leer_shapefile_zip(ruta):
    """Lee el primer .shp de un .zip con pyshp. Devuelve (reader, wkt_prj)."""
    import shapefile
    z = zipfile.ZipFile(ruta)
    nombres = z.namelist()
    shp = next(n for n in nombres if n.lower().endswith('.shp'))
    base = shp[:-4]
    pick = lambda ext: next((n for n in nombres if n.lower() == (base + ext).lower()), None)
    cpg = pick('.cpg')
    enc = z.read(cpg).decode('ascii', 'ignore').strip() if cpg else 'utf-8'
    r = shapefile.Reader(shp=io.BytesIO(z.read(shp)), dbf=io.BytesIO(z.read(pick('.dbf'))),
                         shx=io.BytesIO(z.read(pick('.shx'))), encoding=enc or 'utf-8')
    prj = z.read(pick('.prj')).decode('utf-8', 'ignore') if pick('.prj') else None
    return r, prj


def comunas_wgs84(ruta_zip):
    """Lee la capa BCN de comunas y la devuelve en WGS84 como lista de dict(prop..., geom=shapely)."""
    import shapely
    from shapely.geometry import shape
    from pyproj import CRS, Transformer
    r, prj = leer_shapefile_zip(ruta_zip)
    crs = CRS.from_wkt(prj) if prj else CRS.from_epsg(3857)
    tr = Transformer.from_crs(crs, 4326, always_xy=True)
    out = []
    for sr in r.iterShapeRecords():
        rec = sr.record.as_dict()
        g = shape(sr.shape.__geo_interface__)
        g = shapely.transform(g, lambda xy: __import__('numpy').column_stack(tr.transform(xy[:, 0], xy[:, 1])))
        if not g.is_valid:
            g = shapely.make_valid(g)
            g = shapely.union_all([p for p in getattr(g, 'geoms', [g]) if p.geom_type in ('Polygon', 'MultiPolygon')])
        out.append(dict(rec, geom=g))
    return out
