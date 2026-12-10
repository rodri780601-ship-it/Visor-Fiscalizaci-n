/* Utilidades geográficas (válidas para todo Chile): distancias y áreas esféricas, punto en polígono,
   simplificación, UTM con huso según la longitud, carga de capas BCN (shapefile .zip / GeoJSON) y caché local. */
'use strict';
window.GEO = (function () {
  const R = 6371008.8, RAD = Math.PI / 180;
  /** Distancia en metros entre dos puntos [lon, lat] (haversine). */
  function haversine(a, b) {
    const dLat = (b[1] - a[1]) * RAD, dLon = (b[0] - a[0]) * RAD;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  /** Metros por grado de longitud y de latitud a una latitud dada (para distancias cortas). */
  const mPerDeg = lat => [111320 * Math.cos(lat * RAD), 110574];

  // ---------- Punto en polígono ----------
  function pipRing(pt, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  const polysOf = g => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []).filter(p => p && p.length && p[0] && p[0].length >= 4);
  function pipGeom(pt, g) {
    for (const p of polysOf(g)) {
      if (pipRing(pt, p[0])) {
        let hole = false;
        for (let k = 1; k < p.length; k++) if (pipRing(pt, p[k])) { hole = true; break; }
        if (!hole) return true;
      }
    }
    return false;
  }
  function bboxOf(g) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const p of polysOf(g)) for (const pt of p[0]) {
      if (pt[0] < a) a = pt[0]; if (pt[1] < b) b = pt[1]; if (pt[0] > c) c = pt[0]; if (pt[1] > d) d = pt[1];
    }
    return [a, b, c, d];
  }
  const inBox = (pt, b, m = 0) => pt[0] >= b[0] - m && pt[0] <= b[2] + m && pt[1] >= b[1] - m && pt[1] <= b[3] + m;
  /** Área esférica de un anillo [lon, lat] en km² (fórmula de Chamberlain y Duquette). */
  function ringAreaKm2(ring) {
    let s = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      s += (ring[i][0] - ring[j][0]) * RAD * (2 + Math.sin(ring[j][1] * RAD) + Math.sin(ring[i][1] * RAD));
    }
    return Math.abs(s * R * R / 2) / 1e6;
  }
  function areaKm2(g) {
    let t = 0;
    for (const p of polysOf(g)) { t += ringAreaKm2(p[0]); for (let k = 1; k < p.length; k++) t -= ringAreaKm2(p[k]); }
    return t;
  }
  function centroidOf(g) { // centroide aproximado (media ponderada por área de los anillos exteriores)
    let sx = 0, sy = 0, sa = 0;
    for (const p of polysOf(g)) {
      const a = ringAreaKm2(p[0]) || 1e-9; let mx = 0, my = 0;
      for (const pt of p[0]) { mx += pt[0]; my += pt[1]; }
      sx += mx / p[0].length * a; sy += my / p[0].length * a; sa += a;
    }
    return [sx / sa, sy / sa];
  }

  // ---------- Simplificación Douglas-Peucker ----------
  function simplifyRing(pts, tol) {
    if (pts.length < 8) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]], t2 = tol * tol;
    while (stack.length) {
      const [a, b] = stack.pop(); let md = 0, mi = -1;
      const ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1];
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      for (let i = a + 1; i < b; i++) {
        let t = L ? ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
        const ex = ax + t * dx - pts[i][0], ey = ay + t * dy - pts[i][1], d = ex * ex + ey * ey;
        if (d > md) { md = d; mi = i; }
      }
      if (md > t2 && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
    }
    const out = pts.filter((_, i) => keep[i]).map(p => [+p[0].toFixed(5), +p[1].toFixed(5)]);
    return out.length >= 4 ? out : null;
  }
  function simplifyGeom(g, tol) {
    const polys = polysOf(g).map(p => p.map(r => simplifyRing(r, tol)).filter(Boolean)).filter(p => p.length);
    return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
  }

  // ---------- Reproyección de respaldo (si el shapefile no trae .prj) ----------
  function mapCoords(g, fn) {
    const r = c => typeof c[0] === 'number' ? fn(c) : c.map(r);
    return { type: g.type, coordinates: r(g.coordinates) };
  }
  function ensureWGS84(fc) {
    const f = fc.features.find(x => x.geometry);
    if (!f) return fc;
    let c = f.geometry.coordinates; while (typeof c[0] !== 'number') c = c[0];
    let fn = null;
    if (Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90) return fc;
    if (Math.abs(c[0]) > 5e6 && Math.abs(c[1]) > 3e6) { // Web Mercator
      fn = p => [p[0] / 6378137 * 180 / Math.PI, (2 * Math.atan(Math.exp(p[1] / 6378137)) - Math.PI / 2) * 180 / Math.PI];
    } else if (c[0] > 1e5 && c[0] < 1e6 && c[1] > 3e6) { // UTM sur sin .prj: se asume huso 19 (Chile central) salvo que se indique otro
      const zona = +(fc._husoUTM || 19);
      fn = p => proj4(utmDef(zona), 'EPSG:4326', [p[0], p[1]]);
    }
    if (!fn) return fc;
    fc.features.forEach(x => { if (x.geometry) x.geometry = mapCoords(x.geometry, fn); });
    return fc;
  }

  // ---------- Normalización de nombres de comuna ----------
  const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
  function lev(a, b) {
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  function matchName(v, list) { // list: nombres oficiales de la planilla
    const nv = norm(v); if (!nv) return null;
    for (const c of list) { const nc = norm(c); if (nv === nc || nv === 'SANJOSEDELA' + nc) return c; }
    for (const c of list) { const nc = norm(c); if (nc.length > 4 && Math.abs(nc.length - nv.length) <= 1 && lev(nc, nv) <= 1) return c; }
    return null;
  }

  // ---------- Lectura de archivos ----------
  async function readGeoFile(file) {
    const name = file.name.toLowerCase();
    let fc;
    if (name.endsWith('.zip')) {
      if (typeof shp !== 'function') throw new Error('No se pudo cargar el lector de shapefile.');
      const buf = await file.arrayBuffer();
      let r = await shp(buf);
      if (Array.isArray(r)) { // varios shapefiles en el zip: unir los poligonales
        const feats = []; r.forEach(x => (x.features || []).forEach(f => feats.push(f)));
        r = { type: 'FeatureCollection', features: feats };
      }
      fc = r;
    } else {
      fc = JSON.parse(await file.text());
      if (fc.type === 'Feature') fc = { type: 'FeatureCollection', features: [fc] };
    }
    fc.features = (fc.features || []).filter(f => f.geometry && /Polygon/.test(f.geometry.type));
    if (!fc.features.length) throw new Error('El archivo no contiene polígonos.');
    return ensureWGS84(fc);
  }

  /** Reconoce las comunas de una capa comunal (BCN u otra) y les asigna los datos de la cartografía incluida.
      comunaList: claves normalizadas de las comunas conocidas; meta: window.COMUNAS_META. */
  function extractComunas(fc, comunaList, meta) {
    const keys = Object.keys(fc.features[0].properties || {});
    let best = null, bestHits = 0;
    for (const k of keys) {
      const hit = new Set();
      for (const f of fc.features) { const m = matchName(f.properties[k], comunaList); if (m) hit.add(m); }
      if (hit.size > bestHits) { bestHits = hit.size; best = k; }
    }
    if (!best || bestHits < 3) throw new Error('No se reconocieron comunas de Chile en el archivo. Verifique que sea la capa de división comunal.');
    // Agrupar por comuna (pueden venir varias partes)
    const by = {};
    for (const f of fc.features) {
      const m = matchName(f.properties[best], comunaList); if (!m) continue;
      // Control geográfico: la parte debe estar en Chile (continental o insular)
      const bb = bboxOf(f.geometry);
      if (!(bb[0] > -110 && bb[2] < -66 && bb[1] > -57 && bb[3] < -17)) continue;
      (by[m] = by[m] || []).push(f.geometry);
    }
    const feats = Object.entries(by).map(([com, gs]) => {
      const coords = [];
      gs.forEach(g => polysOf(g).forEach(p => coords.push(p)));
      const geom = simplifyGeom({ type: 'MultiPolygon', coordinates: coords }, 0.0004);
      const m = (meta && meta[com]) || [com, com.slice(0, 3), 0, ''];
      return { type: 'Feature', properties: { com, nombre: m[0], abr: m[1], codregion: m[2], provincia: m[3], area: +areaKm2(geom).toFixed(1) }, geometry: geom };
    });
    return { type: 'FeatureCollection', features: feats, _field: best, _found: feats.length };
  }

  /** Prepara una capa de sectores poligonales (p. ej. distritos censales) recortada al área de estudio. */
  function extractSectors(fc, comunasFC, comunaList) {
    const keys = Object.keys(fc.features[0].properties || {});
    const strKeys = keys.filter(k => fc.features.some(f => typeof f.properties[k] === 'string'));
    const nameK = strKeys.find(k => /(nom|name|distr|local|sector|zona)/i.test(k) && !/(reg|prov|com)/i.test(k)) || strKeys[0] || keys[0];
    const comK = strKeys.find(k => /comuna|nom_com|desc_comu/i.test(k));
    const out = [];
    for (const f of fc.features) {
      const g = simplifyGeom(f.geometry, 0.0002);
      if (!polysOf(g).length) continue;
      const c = centroidOf(g);
      let com = comK ? matchName(f.properties[comK], comunaList) : null;
      if (!com && comunasFC) {
        const hit = comunasFC.features.find(x => inBox(c, x._bbox || (x._bbox = bboxOf(x.geometry))) && pipGeom(c, x.geometry));
        com = hit ? hit.properties.com : null;
      }
      if (!com) continue;
      out.push({ type: 'Feature', properties: { name: String(f.properties[nameK] ?? 'Sector'), com, area: +areaKm2(g).toFixed(2) }, geometry: g });
    }
    if (!out.length) throw new Error('Ningún polígono de la capa cae dentro de una comuna reconocida.');
    return { type: 'FeatureCollection', features: out, _field: nameK };
  }

  // ---------- Caché en IndexedDB ----------
  const IDB = {
    db: null,
    open() {
      return new Promise((res, rej) => {
        try {
          const r = indexedDB.open('visor-fiscalizaciones-chile', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('kv');
          r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
        } catch (e) { rej(e); }
      });
    },
    async tx(mode, fn) {
      try {
        this.db = this.db || await this.open();
        return await new Promise((res, rej) => {
          const t = this.db.transaction('kv', mode), st = t.objectStore('kv'); const q = fn(st);
          t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error);
        });
      } catch (e) { console.warn('IndexedDB no disponible', e); return null; }
    },
    get(k) { return this.tx('readonly', s => s.get(k)); },
    set(k, v) { return this.tx('readwrite', s => s.put(v, k)); },
    del(k) { return this.tx('readwrite', s => s.delete(k)); }
  };

  // ---------- UTM con huso según la longitud ----------
  /** Huso UTM: 12 en Isla de Pascua, 17 en Juan Fernández, 18 o 19 en el continente. */
  const utmZone = lon => Math.floor((lon + 180) / 6) + 1;
  const utmDef = z => '+proj=utm +zone=' + z + ' +south +datum=WGS84 +units=m +no_defs';
  /** [este, norte, huso] en UTM WGS84 sur, con el huso que corresponde a la longitud (o el indicado). */
  const toUTM = (lon, lat, zona) => { const z = zona || utmZone(lon); try { const p = proj4('EPSG:4326', utmDef(z), [lon, lat]); return [p[0], p[1], z]; } catch (e) { return null; } };
  /** Texto «E 652.820 · N 5.578.158 (huso 18S)». */
  const fmtUTM = (lon, lat) => { const u = toUTM(lon, lat); return u ? 'E ' + Math.round(u[0]).toLocaleString('es-CL') + ' · N ' + Math.round(u[1]).toLocaleString('es-CL') + ' (huso ' + u[2] + 'S)' : '–'; };

  return { haversine, mPerDeg, pipGeom, bboxOf, inBox, areaKm2, centroidOf, polysOf, simplifyGeom,
    readGeoFile, extractComunas, extractSectors, IDB, utmZone, utmDef, toUTM, fmtUTM, norm, matchName };
})();
