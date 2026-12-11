/* js/sectores.js · Sectores de análisis: resolución H3 según el alcance, construcción de la grilla (o de los polígonos cargados),
   cobertura y vecindad de celdas, e indicadores por sector (índice de prioridad, Gi*, brechas, focos), por comuna y por región. */
'use strict';
(function () {
  const V = window.VISOR;
  const {
    $, abrOf, clsOf, COM_AREA, COMUNAS, D, fmt, H3_INFO, inScopeCom, MAX_CELDAS, NIVEL_TXT, REG, REG_ORDER,
    regOfCom, RES_DEF, RES_NIVEL, rn, S
  } = V;

  /** Resoluciones permitidas para el alcance, con el N° estimado de celdas; deja elegida la adecuada. */
  function pickRes(sc, nivelCambio) {
    const ch = RES_NIVEL[sc.nivel].map(res => ({ res, est: Math.round(sc.area / h3.getHexagonAreaAvg(res, 'km2') * 1.08) }));
    const okc = ch.filter(c => c.est <= MAX_CELDAS);
    let res = S.h3Res;
    if (nivelCambio || !okc.some(c => c.res === res)) {
      const def = RES_DEF[sc.nivel];
      res = okc.some(c => c.res === def) ? def : (okc.length ? okc[0].res : ch[0].res);
    }
    const km = v => String(v).replace('.', ',');
    // Opción corta («Res 6 · ≈36 km²»); el detalle (lado y N° de celdas) va en la línea de ayuda
    const sup = v => v >= 10 ? fmt(v) : km(v);
    $('#h3Res').innerHTML = ch.map(c => `<option value="${c.res}" ${c.est > MAX_CELDAS ? 'disabled' : ''}>Res ${c.res} · ≈${sup(H3_INFO[c.res].km2)} km²</option>`).join('');
    $('#h3Res').value = res;
    const over = ch.filter(c => c.est > MAX_CELDAS);
    $('#h3Warn').innerHTML = ch.map(c => `Res ${c.res}: lado ≈${km(H3_INFO[c.res].lado)} km, ≈${fmt(c.est)} celdas${c.est > MAX_CELDAS ? ' (demasiadas)' : ''}`).join(' · ') +
      `<br>Alcance actual: ${NIVEL_TXT[sc.nivel]} · resoluciones disponibles: ${RES_NIVEL[sc.nivel].join(' y ')}.` +
      (over.length ? `<br>⚠ La resolución ${over.map(c => c.res).join(' y ')} generaría ≈${fmt(over[0].est)} celdas (máximo ${fmt(MAX_CELDAS)}). Filtre menos regiones o una sola comuna para usarla.` : '') +
      (sc.nivel === 'nacional' ? '<br>Filtre una región para usar resolución 6 o 7, o una comuna para 7 u 8.' : '');
    return res;
  }

  // =====================================================================
  //  SECTORES
  // =====================================================================
  function buildSectors() {
    const secs = [], key = new Map(), sc = S.scope;
    D.forEach(r => { r._sec = -1; });
    if (S.secMode === 'poly' && S.sectorFC) {
      S.sectorFC.features.forEach((f, i) => {
        const bb = f._bbox || (f._bbox = GEO.bboxOf(f.geometry));
        secs.push({ i, kind: 'poly', geom: f.geometry, bbox: bb, com: f.properties.com, label: f.properties.name, area: f.properties.area, c: GEO.centroidOf(f.geometry), nb1: [], nb2: [] });
      });
      // Índice de grilla gruesa (0,1°) para no recorrer todos los polígonos por punto
      const grid = new Map(), gk = (x, y) => x + ',' + y;
      secs.forEach(s => { for (let x = Math.floor(s.bbox[0] * 10); x <= Math.floor(s.bbox[2] * 10); x++) for (let y = Math.floor(s.bbox[1] * 10); y <= Math.floor(s.bbox[3] * 10); y++) { const k = gk(x, y); (grid.get(k) || grid.set(k, []).get(k)).push(s); } });
      S.polyGrid = grid;
      D.forEach(r => { if (r._has) r._sec = sectorOfLL(r.lon, r.lat); });
      // Vecindad: polígonos con cajas que se tocan (tolerancia ~150 m), usando la misma grilla
      const seen = new Set();
      grid.forEach(arr => {
        for (let a = 0; a < arr.length; a++) for (let b = a + 1; b < arr.length; b++) {
          const A = arr[a].bbox, B = arr[b].bbox, m = 0.0015, pk = Math.min(arr[a].i, arr[b].i) + ',' + Math.max(arr[a].i, arr[b].i);
          if (seen.has(pk)) continue; seen.add(pk);
          if (A[0] - m <= B[2] && B[0] - m <= A[2] && A[1] - m <= B[3] && B[1] - m <= A[3]) { arr[a].nb1.push(arr[b].i); arr[b].nb1.push(arr[a].i); }
        }
      });
    } else {
      const res = S.h3Res, cellOf = r => r['_h' + res] || (r['_h' + res] = h3.latLngToCell(r.lat, r.lon, res));
      const add = (cell, com) => {
        let i = key.get(cell); if (i != null) return i;
        i = secs.length; key.set(cell, i);
        const cc = cellInfo(cell);
        secs.push({ i, kind: 'hex', h3: cell, com, c: cc.c, area: cc.area, _geom: cc.geom, nb1: [], nb2: [] });
        return i;
      };
      S.secKey = key;
      if (S.comunas) {
        // Cobertura sólo de las comunas en alcance; si una celda cae en dos comunas, gana la que contiene su centro
        const feats = S.comunas.features.filter(f => sc.comSet.has(f.properties.com));
        const cand = new Map();
        feats.forEach((f, fi) => {
          for (const c of coverCells(f, res)) { const a = cand.get(c); if (a === undefined) cand.set(c, fi); else if (a !== fi) cand.set(c, Array.isArray(a) ? (a.includes(fi) ? a : a.concat(fi)) : [a, fi]); }
        });
        cand.forEach((fis, c) => {
          let fi = fis;
          if (Array.isArray(fis)) {
            const ll = h3.cellToLatLng(c), pt = [ll[1], ll[0]];
            const hit = fis.find(k => GEO.pipGeom(pt, feats[k].geometry)); fi = hit != null ? hit : fis[0];
          }
          add(c, feats[fi].properties.com);
        });
      }
      // Celdas con registros de comunas en alcance (declarada o según coordenadas), incluidas las de borde costero
      // o fuera de los límites: así todo registro con ubicación válida queda en un sector
      D.forEach(r => { if (r._has && (sc.comSet.has(r.com) || (r.cq && sc.comSet.has(r.cq)))) add(cellOf(r), null); });
      if (!S.comunas) { // sin límites: se agrega un contexto de 2 anillos alrededor de los registros
        const base = secs.slice();
        base.forEach(x => h3.gridDisk(x.h3, 2).forEach(c => add(c, null)));
      }
      D.forEach(r => { if (r._has) { const j = key.get(cellOf(r)); r._sec = j == null ? -1 : j; } });
      // Vecindad precalculada una sola vez: anillo 1 y anillo 2 (sólo celdas existentes)
      secs.forEach(x => {
        const cc = cellInfo(x.h3);
        if (!cc.r1) { const d1 = h3.gridDisk(x.h3, 1), s1 = new Set(d1); cc.r1 = d1.filter(c => c !== x.h3); cc.r2 = h3.gridDisk(x.h3, 2).filter(c => !s1.has(c)); }
        for (const c of cc.r1) { const j = key.get(c); if (j != null) x.nb1.push(j); }
        for (const c of cc.r2) { const j = key.get(c); if (j != null) x.nb2.push(j); }
      });
      // Comuna de celdas sin asignar: mayoría de sus registros (comuna según coordenadas), luego de sus vecinos
      const votes = new Map();
      D.forEach(r => { if (r._sec >= 0 && !secs[r._sec].com) { const v = votes.get(r._sec) || {}; const c = r.cq || r.com; v[c] = (v[c] || 0) + 1; votes.set(r._sec, v); } });
      const top = v => { let b = null, n = 0; for (const k in v) if (v[k] > n) { n = v[k]; b = k; } return b; };
      votes.forEach((v, i) => { secs[i].com = top(v); });
      for (let pass = 0; pass < 3; pass++) secs.forEach(x => {
        if (x.com) return; const v = {};
        x.nb1.concat(x.nb2).forEach(j => { const c = secs[j].com; if (c) v[c] = (v[c] || 0) + 1; });
        x.com = top(v);
      });
    }
    // Nombres legibles: <ABR>-<nnn> por comuna, de norte a sur y de oeste a este
    const byCom = {};
    secs.forEach(x => { (byCom[x.com] = byCom[x.com] || []).push(x); });
    Object.entries(byCom).forEach(([com, arr]) => {
      if (S.secMode === 'poly') { arr.forEach(x => { x.name = x.label; }); return; }
      arr.sort((a, b) => (b.c[1] - a.c[1]) || (a.c[0] - b.c[0]));
      arr.forEach((x, k) => { x.name = abrOf(com) + '-' + String(k + 1).padStart(3, '0'); });
    });
    S.sectors = secs;
    S.builtKey = S.secMode + ':' + S.h3Res + ':' + (sc ? sc.key : '');
  }
  /** Celdas H3 cuyo centro cae en la comuna. Se calcula sobre el polígono simplificado a ≈1/8 del lado de la celda
      (no altera la cobertura de forma apreciable y es mucho más rápido en la costa) y se guarda en caché por resolución. */
  const COVER_TOL = { 5: 0.01, 6: 0.004, 7: 0.0015 };
  function coverCells(f, res) {
    const cache = f._cells || (f._cells = {});
    if (cache[res]) return cache[res];
    const g = COVER_TOL[res] ? GEO.simplifyGeom(f.geometry, COVER_TOL[res]) : f.geometry;
    const out = [];
    for (const p of GEO.polysOf(g)) {
      try { for (const c of h3.polygonToCells(p, res, true)) out.push(c); } catch (e) { console.warn('polygonToCells', f.properties.com, e); }
    }
    return (cache[res] = out);
  }
  // Caché por celda H3 (centro, área, geometría y anillos de vecinos): se reutiliza entre reconstrucciones de la grilla
  const CELL = new Map();
  function cellInfo(cell) {
    let o = CELL.get(cell);
    if (!o) {
      const ll = h3.cellToLatLng(cell), b = h3.cellToBoundary(cell, true); b.push(b[0]);
      o = { c: [ll[1], ll[0]], area: h3.cellArea(cell, 'km2'), geom: { type: 'Polygon', coordinates: [b] }, r1: null, r2: null };
      CELL.set(cell, o);
    }
    return o;
  }
  /** Geometría GeoJSON del sector (celda H3 con anillo cerrado, en caché). */
  function secGeom(sec) {
    if (sec.kind !== 'hex') return sec.geom;
    return sec._geom || (sec._geom = cellInfo(sec.h3).geom);
  }
  function sectorOfLL(lon, lat) {
    if (S.secMode === 'poly' && S.sectorFC) {
      const arr = S.polyGrid && S.polyGrid.get(Math.floor(lon * 10) + ',' + Math.floor(lat * 10)); if (!arr) return -1;
      const pt = [lon, lat]; const s = arr.find(s => GEO.inBox(pt, s.bbox) && GEO.pipGeom(pt, s.geom)); return s ? s.i : -1;
    }
    const i = S.secKey && S.secKey.get(h3.latLngToCell(lat, lon, S.h3Res)); return i == null ? -1 : i;
  }

  // =====================================================================
  //  ESTADÍSTICAS
  // =====================================================================
  function computeStats(recs) {
    const y1 = S.y1, span = S.y1 - S.y0 + 1;
    const secs = S.sectors, sc = S.scope;
    const st = secs.map(s => ({ n: 0, si: 0, rec: 0, prev: 0, last: null, first: null, ti: {}, tf: {}, tb: {}, recs: [], scope: S.secMode === 'poly' ? inScopeCom(s.com) : (sc ? sc.comSet.has(s.com) : true) }));
    recs.forEach(r => {
      if (r._sec < 0) return; const x = st[r._sec];
      x.n++; x.si += r.si; x.recs.push(r);
      if (r.y >= y1 - 2) x.rec++; else if (r.y >= y1 - 5) x.prev++;
      x.last = x.last == null ? r.y : Math.max(x.last, r.y); x.first = x.first == null ? r.y : Math.min(x.first, r.y);
      x.ti[r.ti] = (x.ti[r.ti] || 0) + 1; x.tf[r.tf] = (x.tf[r.tf] || 0) + 1; x.tb[r.tb] = (x.tb[r.tb] || 0) + 1;
    });
    // Presión vecina
    st.forEach((x, i) => {
      if (!x.scope) { x.P = 0; x.nbHits = 0; return; }
      let p = 0, h = 0; for (const j of secs[i].nb1) if (st[j].scope) { p += st[j].n; if (st[j].n > 0) h++; }
      for (const j of secs[i].nb2) if (st[j].scope) p += 0.5 * st[j].n;
      x.P = p; x.nbHits = h;
    });
    // Getis-Ord Gi* (vecindad de primer orden + el propio sector), sobre las celdas en alcance
    const idx = []; st.forEach((x, i) => { if (x.scope) idx.push(i); });
    const nS = idx.length;
    let s1 = 0, s2 = 0; for (const i of idx) { s1 += st[i].n; s2 += st[i].n * st[i].n; }
    const mean = s1 / (nS || 1);
    const sd = Math.sqrt(Math.max(0, s2 / (nS || 1) - mean * mean)) || 0;
    for (const i of idx) {
      let W = 1, sum = st[i].n;
      for (const j of secs[i].nb1) if (st[j].scope) { W++; sum += st[j].n; }
      const den = sd * Math.sqrt((nS * W - W * W) / (nS - 1 || 1));
      const z = den > 0 ? (sum - mean * W) / den : 0;
      st[i].z = z;
      st[i].gi = z >= 2.58 ? 'h99' : z >= 1.96 ? 'h95' : z >= 1.65 ? 'h90' : z <= -2.58 ? 'c99' : z <= -1.96 ? 'c95' : z <= -1.65 ? 'c90' : 'ns';
    }
    // Índice de prioridad (normalizado sobre las celdas en alcance)
    const L = v => Math.log1p(v);
    const mx = { n: 0, si: 0, P: 0, rec: 0 };
    for (const i of idx) { const x = st[i]; mx.n = Math.max(mx.n, L(x.n)); mx.si = Math.max(mx.si, L(x.si)); mx.P = Math.max(mx.P, L(x.P)); mx.rec = Math.max(mx.rec, L(x.rec)); }
    const W = S.w, wsum = (W.rec + W.sup + W.pre + W.act) || 1;
    const c = (v, m) => m > 0 ? L(v) / m : 0;
    st.forEach(x => {
      if (!x.scope) { x.score = 0; x.cls = 'Fuera de filtro'; return; }
      x.score = 100 * (W.rec * c(x.n, mx.n) + W.sup * c(x.si, mx.si) + W.pre * c(x.P, mx.P) + W.act * c(x.rec, mx.rec)) / wsum;
      x.cls = x.n === 0 && x.P === 0 ? 'Sin registros' : clsOf(x.score);
      x.gap = x.n === 0 && x.P >= 2 && x.nbHits >= 3;
      x.old = span >= 6 && x.n >= 3 && x.rec === 0;
      x.trend = x.prev > 0 ? (x.rec - x.prev) / x.prev : (x.rec > 0 ? 1 : 0);
    });
    return st;
  }

  function comunaStats(recs, st) {
    const out = {};
    COMUNAS.forEach(c => { out[c] = { com: c, reg: regOfCom(c), n: 0, si: 0, sf: 0, rec: 0, prev: 0, den: 0, pro: 0, nat: 0, cna: 0, secs: 0, secsW: 0, gaps: 0, hot: 0, scores: [], months: Array(12).fill(0), years: {} }; });
    const recSecs = {};   // sectores donde caen los registros de cada comuna (respaldo para comunas sin sectores propios)
    recs.forEach(r => {
      const o = out[r.com]; if (!o) return;
      if (r._sec >= 0 && st[r._sec] && st[r._sec].scope) (recSecs[r.com] || (recSecs[r.com] = new Set())).add(r._sec);
      o.n++; o.si += r.si; o.sf += r.sf;
      if (r.y >= S.y1 - 2) o.rec++; else if (r.y >= S.y1 - 5) o.prev++;
      if (r.tf === 'Denuncias de Terceros') o.den++; else o.pro++;
      if (r.tb === 'Bosque nativo') o.nat++;
      if (r.ti === 'Corta no autorizada') o.cna++;
      if (r.m) o.months[r.m - 1]++;
      o.years[r.y] = (o.years[r.y] || 0) + 1;
    });
    S.sectors.forEach((s, i) => {
      const o = out[s.com]; if (!o || !st[i].scope) return;
      o.secs++; if (st[i].n > 0) o.secsW++; if (st[i].gap) o.gaps++; if (st[i].gi && st[i].gi[0] === 'h') o.hot++;
      o.scores.push(st[i].score);
    });
    const areas = {}; if (S.comunas) S.comunas.features.forEach(f => { areas[f.properties.com] = f.properties.area; });
    Object.values(out).forEach(o => {
      o.area = areas[o.com] || COM_AREA[o.com] || null;
      o.dens = o.area ? o.n / o.area * 100 : null;
      o.trend = o.prev > 0 ? (o.rec - o.prev) / o.prev : null;
      o.pPro = o.n ? o.pro / o.n : null;
      o.pEmpty = o.secs ? 1 - o.secsW / o.secs : null;
      // Comuna pequeña sin celdas propias (el centro de cada celda cae en una vecina): se usan los sectores con sus registros.
      if (!o.scores.length && recSecs[o.com]) { recSecs[o.com].forEach(i => o.scores.push(st[i].score)); o.prestado = true; }
      o.scores.sort((a, b) => b - a);
      o.prio = o.scores.length ? o.scores.slice(0, 3).reduce((a, b) => a + b, 0) / Math.min(3, o.scores.length) : 0;
      o.scope = inScopeCom(o.com);
    });
    return out;
  }

  /** Comparativo regional: agrega las estadísticas comunales. */
  function regionStats(cs) {
    const out = {};
    REG_ORDER.forEach(c => { out[c] = { reg: c, nombre: rn(c), orden: REG[c].orden, area: REG[c].area || 0, n: 0, si: 0, sf: 0, rec: 0, prev: 0, pro: 0, nat: 0, coms: 0, comsW: 0, secs: 0, secsW: 0, gaps: 0, hot: 0, top: [], months: Array(12).fill(0), years: {}, scope: false }; });
    Object.values(cs).forEach(o => {
      const g = out[o.reg]; if (!g) return;
      ['n', 'si', 'sf', 'rec', 'prev', 'pro', 'nat', 'secs', 'secsW', 'gaps', 'hot'].forEach(k => { g[k] += o[k]; });
      o.months.forEach((v, i) => { g.months[i] += v; }); Object.entries(o.years).forEach(([y, v]) => { g.years[y] = (g.years[y] || 0) + v; });
      g.coms++; if (o.n) g.comsW++;
      if (!o.prestado) g.top.push(...o.scores.slice(0, 3));   // no contar dos veces sectores de otra comuna
      if (o.scope) g.scope = true;
    });
    Object.values(out).forEach(g => {
      g.dens = g.area ? g.n / g.area * 100 : null;
      g.trend = g.prev > 0 ? (g.rec - g.prev) / g.prev : null;
      g.pPro = g.n ? g.pro / g.n : null;
      g.pEmpty = g.secs ? 1 - g.secsW / g.secs : null;
      g.top.sort((a, b) => b - a);
      g.prio = g.top.length ? g.top.slice(0, 3).reduce((a, b) => a + b, 0) / Math.min(3, g.top.length) : 0;
    });
    return out;
  }

  Object.assign(V, {
    pickRes, buildSectors, coverCells, cellInfo, secGeom, sectorOfLL, computeStats, comunaStats, regionStats
  });
})();
