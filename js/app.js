/* Visor nacional de fiscalizaciones forestales con infracción (CONAF, base SAFF) */
'use strict';
(function () {
  const D = window.FISC_DATA || [], META = window.FISC_META || {};
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
  const fmt = (v, d = 0) => (v == null || isNaN(v)) ? '–' : Number(v).toLocaleString('es-CL', { minimumFractionDigits: d, maximumFractionDigits: d });
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  // ---------- Paleta (pasos para fondo oscuro) ----------
  const C = { blue: '#338ced', orange: '#e76624', aqua: '#00a888', yellow: '#d28e05', magenta: '#e24d8b', green: '#0aac23', violet: '#9887ef', red: '#eb6263', neutral: '#7d8ca0' };
  // Color fijo por categoría: el mismo en gráficos, leyenda, puntos e informes
  const CAT = {
    ti: { 'Corta no autorizada': C.blue, 'Incumplimiento del plan': C.orange },
    tb: { 'Bosque nativo': C.aqua, 'Plantación': C.violet, 'Formación xerofítica': C.yellow, 'Sin dato': C.neutral },
    tf: { 'Denuncias de Terceros': C.magenta, 'Actividades Programadas': C.yellow, 'Cumplimiento de Planes de Manejo': C.green }
  };
  const RAMP_PRIO = [[0, '#ffe3b3'], [25, '#ffb45e'], [50, '#f47230'], [75, '#d9381e'], [100, '#9e1a0e']];
  const RAMP_N = [[0, '#1b4f8f'], [0.25, '#2f78cf'], [0.5, '#519ced'], [0.75, '#9dc8f7'], [1, '#e3f0ff']];
  const RAMP_COR = [[0, '#eaf3ff'], [0.25, '#a9cff7'], [0.5, '#5fa3ec'], [0.75, '#2c6fc2'], [1, '#123e78']];   // coropléticos: más oscuro = más
  const RAMP_Y = [[0, '#1b4f8f'], [0.5, '#6aabf1'], [1, '#e3f0ff']];
  const GI = { h99: ['#d9381e', 'Caliente 99 %'], h95: ['#f47230', 'Caliente 95 %'], h90: ['#ffb45e', 'Caliente 90 %'], ns: ['#5d6875', 'No significativo'], c90: ['#9dc8f7', 'Frío 90 %'], c95: ['#519ced', 'Frío 95 %'], c99: ['#1b64be', 'Frío 99 %'] };
  const CLS = [[60, 'Muy alta'], [40, 'Alta'], [20, 'Media'], [0.0001, 'Baja']];

  // ---------- Cartografía: comunas y regiones (generadas por herramientas/generar_cartografia.py) ----------
  const CM = window.COMUNAS_META || {};          // clave normalizada → [nombre, abreviatura, código de región, provincia]
  const REG = {};
  ((window.REGIONES_BCN || {}).features || []).forEach(f => { REG[f.properties.codregion] = f.properties; });
  Object.entries(META.regiones || {}).forEach(([k, v]) => { if (!REG[k]) REG[k] = { codregion: +k, nombre: v.nombre, corto: v.corto, orden: v.orden }; });
  const REG_ORDER = Object.values(REG).sort((a, b) => a.orden - b.orden).map(r => r.codregion);
  const dn = c => (CM[c] && CM[c][0]) || c || 'Sin comuna';
  const rn = (cod, largo) => { const r = REG[cod]; return r ? (largo ? r.nombre : r.corto) : 'Sin región'; };
  /** «Región de Los Ríos», «Región del Maule», «Región Metropolitana de Santiago». */
  const regTitle = cod => { const n = rn(cod, true); return /^Metropolitana/.test(n) ? 'Región ' + n : /^(Maule|Biobío|Libertador)/.test(n) ? 'Región del ' + n : 'Región de ' + n; };
  const abrOf = c => (CM[c] && CM[c][1]) || String(c).slice(0, 3).toUpperCase();
  const regOfCom = c => CM[c] ? CM[c][2] : null;
  const ISLAS = new Set(['ISLA DE PASCUA', 'JUAN FERNANDEZ']);
  const CHILE_BOUNDS = [[-76.2, -56.1], [-66.3, -17.4]];   // Chile continental (las islas van en recuadros)
  const QLAB = { ok: 'En su comuna (huso declarado)', huso: 'Huso corregido', otra_comuna: 'En otra comuna', sinub: 'Sin ubicación válida' };

  function lerpColor(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t), g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t), bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
  }
  function ramp(stops, v) {
    if (v <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) return lerpColor(stops[i - 1][1], stops[i][1], (v - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
    return stops[stops.length - 1][1];
  }
  const prioColor = s => ramp(RAMP_PRIO, s);
  const clsOf = s => { for (const [t, l] of CLS) if (s >= t) return l; return 'Sin registros'; };

  // ---------- Preparación de registros ----------
  D.forEach((r, i) => {
    r._i = i;
    r.m = r.f ? +r.f.slice(5, 7) : null;
    r._has = r.lon != null && r.lat != null;
    r.qg = r._has ? r.q : 'sinub';
    if (r.reg == null) r.reg = regOfCom(r.com);
  });
  const regIdx = c => { const k = REG_ORDER.indexOf(regOfCom(c)); return k < 0 ? 99 : k; };
  // Comunas de la cartografía (sin la «Zona sin demarcar»), de norte a sur por región y luego por nombre
  const COMUNAS = [...new Set(Object.keys(CM).filter(c => regOfCom(c) > 0).concat(D.map(r => r.com).filter(Boolean)))]
    .sort((a, b) => (regIdx(a) - regIdx(b)) || dn(a).localeCompare(dn(b), 'es'));
  const COM_PROV = {}; COMUNAS.forEach(c => { COM_PROV[c] = CM[c] ? CM[c][3] : null; }); D.forEach(r => { if (!COM_PROV[r.com]) COM_PROV[r.com] = r.prov; });
  const PROV_REG = {}; COMUNAS.forEach(c => { if (COM_PROV[c]) PROV_REG[COM_PROV[c]] = regOfCom(c); });
  const OFI_REG = {}; D.forEach(r => { (OFI_REG[r.ofi] = OFI_REG[r.ofi] || new Set()).add(r.reg); });
  const COM_AREA = {}, COM_BBOX = {};
  ((window.COMUNAS_BCN || {}).features || []).forEach(f => { COM_AREA[f.properties.com] = f.properties.area; });
  const YEARS = [...new Set(D.map(r => r.y))].filter(y => y != null).sort((a, b) => a - b);
  const Y_MIN = YEARS[0], Y_MAX = YEARS[YEARS.length - 1];

  const GROUPS = [
    ['reg', 'Región'], ['prov', 'Provincia'], ['com', 'Comuna'],
    ['tb', 'Tipo de bosque'], ['ti', 'Tipo de infracción'], ['tf', 'Tipo de actividad (fiscalización)'],
    ['sub', 'Subtipo de actividad'], ['ori', 'Origen'], ['est', 'Estado'], ['ofi', 'Oficina'],
    ['qg', 'Calidad de las coordenadas']
  ];
  const groupValues = {};
  GROUPS.forEach(([k]) => { groupValues[k] = [...new Set(D.map(r => r[k]))].filter(v => v != null).sort((a, b) => String(a).localeCompare(String(b), 'es')); });
  groupValues.reg = REG_ORDER.slice();
  groupValues.com = COMUNAS.slice();
  groupValues.prov = [...new Set(COMUNAS.map(c => COM_PROV[c]).filter(Boolean))].sort((a, b) => ((REG_ORDER.indexOf(PROV_REG[a]) - REG_ORDER.indexOf(PROV_REG[b])) || a.localeCompare(b, 'es')));
  groupValues.tb = Object.keys(CAT.tb).filter(v => groupValues.tb.includes(v)).concat(groupValues.tb.filter(v => !CAT.tb[v]));
  groupValues.qg = Object.keys(QLAB);
  const labelOf = (k, v) => k === 'reg' ? rn(v) : k === 'com' ? dn(v) : k === 'qg' ? QLAB[v] : v;
  const CASCADE = new Set(['reg', 'prov', 'com']);
  // Filtros siempre visibles; el resto va plegado bajo «Más filtros»
  const BASICOS = new Set(['reg', 'prov', 'com', 'tb', 'ti', 'tf']);
  const CHIP_LAB = { reg: 'Regiones', prov: 'Provincias', com: 'Comunas', tb: 'Tipo de bosque', ti: 'Infracción', tf: 'Actividad', sub: 'Subtipo', ori: 'Origen', est: 'Estado', ofi: 'Oficina', qg: 'Calidad' };

  // ---------- Resolución H3 según el alcance ----------
  // Área media de celda (km²), lado medio (km) y zoom al acercarse a un sector
  const H3_INFO = { 5: { km2: 252.9, lado: 8.5, zoom: 9 }, 6: { km2: 36.1, lado: 3.2, zoom: 10.5 }, 7: { km2: 5.2, lado: 1.2, zoom: 11.9 }, 8: { km2: 0.74, lado: 0.46, zoom: 13.2 } };
  const RES_NIVEL = { nacional: [5], region: [6, 7], comuna: [7, 8] };
  const RES_DEF = { nacional: 5, region: 6, comuna: 7 };
  const NIVEL_TXT = { nacional: 'todo el país', region: 'una o más regiones', comuna: 'una comuna' };
  const MAX_CELDAS = 40000;
  const EMPTY_MINZOOM = { 5: 0, 6: 0, 7: 7, 8: 10 };   // celdas sin registros: sólo desde este zoom

  // ---------- Estado ----------
  const S = {
    y0: Y_MIN, y1: Y_MAX, months: new Set(), siMin: null, siMax: null, q: '',
    excl: Object.fromEntries(GROUPS.map(([k]) => [k, new Set()])),
    secMode: 'hex', h3Res: 5, scope: null, builtKey: null,
    w: { rec: 35, sup: 20, pre: 25, act: 20 },
    hexColor: 'score', hexHeight: 'n', hexScale: 1, ptColor: 'ti', comFill: 'dens', regFill: 'n', tblMode: 'com',
    comunas: window.COMUNAS_BCN || null, sectorFC: null,
    sectors: [], filtered: [], stats: null, comStats: null, regStats: null,
    regShown: 150, comSort: ['n', -1], regSort: ['orden', 1]
  };

  // =====================================================================
  //  ALCANCE (regiones / provincias / comunas filtradas)
  // =====================================================================
  function inScopeCom(com) {
    if (S.excl.com.has(com)) return false;
    if (S.excl.prov.has(COM_PROV[com])) return false;
    if (S.excl.reg.has(regOfCom(com))) return false;
    return true;
  }
  function computeScope() {
    const coms = COMUNAS.filter(inScopeCom);
    const regs = new Set(coms.map(regOfCom));
    const nivel = coms.length === 1 ? 'comuna' : (regs.size < REG_ORDER.length ? 'region' : 'nacional');
    const area = coms.reduce((a, c) => a + (COM_AREA[c] || 0), 0);
    return { coms, comSet: new Set(coms), regs, nivel, area, key: coms.length === COMUNAS.length ? 'TODAS' : coms.join('|') };
  }
  function comBBox(com) {
    if (COM_BBOX[com]) return COM_BBOX[com];
    const f = S.comunas && S.comunas.features.find(f => f.properties.com === com);
    if (f) return (COM_BBOX[com] = f._bbox || (f._bbox = GEO.bboxOf(f.geometry)));
    const pts = D.filter(r => r.com === com && r._has);
    return pts.length ? [Math.min(...pts.map(r => r.lon)), Math.min(...pts.map(r => r.lat)), Math.max(...pts.map(r => r.lon)), Math.max(...pts.map(r => r.lat))] : null;
  }
  const boundsOfComs = coms => {
    const cs = coms.filter(c => !ISLAS.has(c)).length ? coms.filter(c => !ISLAS.has(c)) : coms;
    let b = null; cs.forEach(c => { const x = comBBox(c); if (x) b = b ? [Math.min(b[0], x[0]), Math.min(b[1], x[1]), Math.max(b[2], x[2]), Math.max(b[3], x[3])] : x.slice(); });
    return b ? [[b[0], b[1]], [b[2], b[3]]] : CHILE_BOUNDS;
  };
  const comBounds = com => boundsOfComs([com]);
  const regBounds = cod => boundsOfComs(COMUNAS.filter(c => regOfCom(c) === +cod));
  const scopeBounds = () => !S.scope || S.scope.nivel === 'nacional' ? CHILE_BOUNDS : boundsOfComs(S.scope.coms);
  function scopeTitle(sc) {
    sc = sc || S.scope; if (!sc) return 'Chile';
    if (sc.nivel === 'nacional') return 'Chile';
    if (sc.nivel === 'comuna') return 'Comuna de ' + dn(sc.coms[0]) + ' · ' + rn(regOfCom(sc.coms[0]));
    if (sc.regs.size === 1) { const r = [...sc.regs][0], all = COMUNAS.filter(c => regOfCom(c) === r).length; return regTitle(r) + (sc.coms.length < all ? ` (${sc.coms.length} comunas)` : ''); }
    return `${sc.regs.size} regiones` + (sc.regs.size <= 4 ? ` (${[...sc.regs].sort((a, b) => REG_ORDER.indexOf(a) - REG_ORDER.indexOf(b)).map(r => rn(r)).join(', ')})` : '');
  }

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
      const t0 = performance.now(), res = S.h3Res, cellOf = r => r['_h' + res] || (r['_h' + res] = h3.latLngToCell(r.lat, r.lon, res));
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
      const T = S.tBuild = { cobertura: Math.round(performance.now() - t0) };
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
      T.vecinos = Math.round(performance.now() - t0) - T.cobertura;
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
  //  FILTROS
  // =====================================================================
  /** Filtros que no son de grupo (período, meses, superficie, búsqueda). */
  function passesBase(r) {
    if (r.y < S.y0 || r.y > S.y1) return false;
    if (S.months.size && r.m && S.months.has(r.m)) return false;
    if (S.siMin != null && r.si < S.siMin) return false;
    if (S.siMax != null && r.si > S.siMax) return false;
    if (S.q) {
      const q = S.q.toLowerCase();
      if (!(String(r.inf).toLowerCase().includes(q) || String(r.id).includes(q))) return false;
    }
    return true;
  }
  function passes(r) {
    if (!passesBase(r)) return false;
    for (const [k] of GROUPS) if (S.excl[k].size && S.excl[k].has(r[k])) return false;
    return true;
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

  // =====================================================================
  //  MAPA
  // =====================================================================
  const RASTER = {
    esritopo: { tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'], attribution: 'Mapa © Esri y colaboradores', maxzoom: 19 },
    esristreet: { tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'], attribution: 'Mapa © Esri y colaboradores', maxzoom: 19 },
    sat: { tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics', maxzoom: 19 },
    topo: { tiles: ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://b.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://c.tile.opentopomap.org/{z}/{x}/{y}.png'], attribution: '© OpenStreetMap, SRTM · estilo © OpenTopoMap (CC-BY-SA)', maxzoom: 17 },
    dark: { tiles: ['https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png', 'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png'], attribution: '© OpenStreetMap © CARTO', maxzoom: 19 },
    light: { tiles: ['https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png', 'https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png'], attribution: '© OpenStreetMap © CARTO', maxzoom: 19 },
    osm: { tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], attribution: '© OpenStreetMap contributors', maxzoom: 19 }
  };
  const sources = {};
  Object.entries(RASTER).forEach(([k, v]) => { sources['bm-' + k] = { type: 'raster', tiles: v.tiles, tileSize: 256, attribution: v.attribution, maxzoom: v.maxzoom }; });
  sources.hs = { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], tileSize: 256, encoding: 'terrarium', maxzoom: 14, attribution: 'Relieve: Mapzen/AWS Terrain Tiles' };
  sources.labels = { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, attribution: 'Etiquetas © Esri', maxzoom: 19 };

  const map = new maplibregl.Map({
    container: 'map',
    style: {
      version: 8, sources,
      layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0d1218' } }]
        .concat(Object.keys(RASTER).map(k => ({ id: 'bm-' + k, type: 'raster', source: 'bm-' + k, layout: { visibility: k === 'osm' ? 'visible' : 'none' } })))
        .concat([{ id: 'hillshade', type: 'hillshade', source: 'hs', layout: { visibility: 'none' }, paint: { 'hillshade-exaggeration': 0.4, 'hillshade-shadow-color': '#000', 'hillshade-highlight-color': '#fff' } }])
    },
    bounds: CHILE_BOUNDS, fitBoundsOptions: { padding: 20 }, pitch: 0, bearing: 0, maxPitch: 0, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    preserveDrawingBuffer: true, attributionControl: { compact: true }
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
  map.addControl(new maplibregl.FullscreenControl(), 'top-right');
  const emptyFC = () => ({ type: 'FeatureCollection', features: [] });

  let ready = false;
  const onReady = () => {
    if (ready || !map.isStyleLoaded()) return; ready = true;
    setupLayers();
  };
  map.on('load', onReady); map.on('styledata', () => setTimeout(onReady, 0));
  const readyPoll = setInterval(() => { onReady(); if (ready) clearInterval(readyPoll); }, 250);
  function setupLayers() {
    map.addSource('regiones', { type: 'geojson', data: window.REGIONES_BCN || emptyFC(), promoteId: 'codregion' });   // coroplético nacional por feature-state
    map.addSource('comunas', { type: 'geojson', data: emptyFC(), promoteId: 'com' });   // relleno por feature-state
    map.addSource('sectors', { type: 'geojson', data: emptyFC() });
    // Puntos agrupados en clústeres a zoom bajo; individuales desde zoom 10
    // Dos fuentes de puntos: agrupada (alcance regional: clústeres bajo zoom 10) y sin agrupar (nacional y comunal)
    map.addSource('recs', { type: 'geojson', data: emptyFC(), cluster: true, clusterMaxZoom: 9, clusterRadius: 42 });
    map.addSource('recs-plain', { type: 'geojson', data: emptyFC() });
    map.addSource('recs-heat', { type: 'geojson', data: emptyFC() });
    map.addSource('sel', { type: 'geojson', data: emptyFC() });
    map.addLayer({ id: 'com-fill', type: 'fill', source: 'comunas', paint: { 'fill-color': ['coalesce', ['feature-state', 'col'], '#000'], 'fill-opacity': ['case', ['boolean', ['feature-state', 'has'], false], 0.45, 0] } });
    map.addLayer({ id: 'reg-fill', type: 'fill', source: 'regiones', paint: { 'fill-color': ['coalesce', ['feature-state', 'col'], '#000'], 'fill-opacity': ['case', ['boolean', ['feature-state', 'has'], false], 0.72, 0] } });
    map.addLayer({ id: 'sec-empty', type: 'fill', source: 'sectors', filter: ['==', ['get', 'on'], 0], paint: { 'fill-color': '#8a96a3', 'fill-opacity': 0.10, 'fill-outline-color': 'rgba(160,170,180,0.3)' } });
    map.addLayer({ id: 'sec-flat', type: 'fill', source: 'sectors', filter: ['==', ['get', 'on'], 1], paint: { 'fill-color': ['get', 'col'], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.75, 13, 0.5] } });
    map.addLayer({ id: 'sec-line', type: 'line', source: 'sectors', filter: ['==', ['get', 'on'], 1], paint: { 'line-color': 'rgba(13,18,24,0.55)', 'line-width': 0.6 } });
    map.addLayer({ id: 'com-line', type: 'line', source: 'comunas', minzoom: 7, paint: { 'line-color': '#f3f6f9', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.6, 11, 1.8], 'line-opacity': 0.75 } });
    map.addLayer({ id: 'reg-line', type: 'line', source: 'regiones', paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.2, 8, 2.8], 'line-opacity': 0.9 } });
    map.addLayer({ id: 'sec-gap', type: 'line', source: 'sectors', filter: ['==', ['get', 'gap'], 1], paint: { 'line-color': '#ffd25e', 'line-width': 2, 'line-dasharray': [2, 1.2] } });
    map.addLayer({ id: 'heat', type: 'heatmap', source: 'recs-heat', layout: { visibility: 'none' }, paint: {
      'heatmap-weight': ['interpolate', ['linear'], ['get', 'si'], 0, 0.4, 5, 1],
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 12, 2.5],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 8, 12, 40],
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.2, '#ffe3b380', 0.45, '#ffb45e', 0.7, '#f47230', 1, '#d9381e'],
      'heatmap-opacity': 0.85 } });
    map.addLayer({ id: 'labels', type: 'raster', source: 'labels', layout: { visibility: 'none' } });
    map.addLayer({ id: 'clusters', type: 'circle', source: 'recs', filter: ['has', 'point_count'], paint: {
      'circle-color': ['step', ['get', 'point_count'], '#519ced', 50, '#338ced', 250, '#1b64be'],
      'circle-radius': ['step', ['get', 'point_count'], 12, 50, 17, 250, 23, 1000, 29],
      'circle-stroke-color': '#e3f0ff', 'circle-stroke-width': 1.5, 'circle-opacity': 0.88 } });
    map.addLayer({ id: 'pts', type: 'circle', source: 'recs', filter: ['!', ['has', 'point_count']], paint: {
      'circle-color': ['get', 'col'],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, ['+', 2.5, ['*', 0.6, ['sqrt', ['get', 'si']]]], 12, ['+', 6, ['*', 1.5, ['sqrt', ['get', 'si']]]]],
      'circle-stroke-color': '#0d1218', 'circle-stroke-width': 1, 'circle-pitch-alignment': 'map' } });
    map.addLayer({ id: 'pts-plain', type: 'circle', source: 'recs-plain', paint: {
      'circle-color': ['get', 'col'],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, ['+', 2.5, ['*', 0.6, ['sqrt', ['get', 'si']]]], 12, ['+', 6, ['*', 1.5, ['sqrt', ['get', 'si']]]]],
      'circle-stroke-color': '#0d1218', 'circle-stroke-width': 1, 'circle-pitch-alignment': 'map' } });
    map.addLayer({ id: 'sel-pts', type: 'circle', source: 'sel', paint: { 'circle-color': '#fff', 'circle-radius': 6, 'circle-stroke-color': '#e24d8b', 'circle-stroke-width': 3, 'circle-pitch-alignment': 'map' } });

    bindMapEvents();
    initInsets();
    initGeoFromCache().then(() => {
      rebuild();
      $('#loading').classList.add('hide');
    });
  }
  map.on('error', e => { if (e && e.error && !/fetch|tile|Failed/i.test(e.error.message || '')) console.warn('Mapa:', e.error.message || e.error); });

  // ---------- Conteo de los clústeres (marcadores HTML: el estilo no usa fuentes tipográficas) ----------
  let clusterMk = {};
  function clearClusterMarkers() { Object.values(clusterMk).forEach(m => m.remove()); clusterMk = {}; }
  function updateClusterMarkers() {
    if (!map.getSource('recs') || !$('#lyPts').checked || map.getZoom() > 9.99 || nivelMapa() !== 'region') { clearClusterMarkers(); return; }
    const now = {};
    for (const f of map.querySourceFeatures('recs')) {
      const p = f.properties; if (!p.cluster) continue;
      const id = p.cluster_id + ':' + p.point_count; if (now[id]) continue;
      let mk = clusterMk[id];
      if (!mk) {
        const el = document.createElement('div'); el.className = 'clu-n';
        el.textContent = p.point_count >= 1000 ? (p.point_count / 1000).toFixed(1).replace('.', ',') + ' mil' : p.point_count;
        mk = new maplibregl.Marker({ element: el }).setLngLat(f.geometry.coordinates).addTo(map);
      }
      now[id] = mk;
    }
    for (const id in clusterMk) if (!now[id]) clusterMk[id].remove();
    clusterMk = now;
  }
  map.on('idle', updateClusterMarkers);

  // ---------- Recuadros de Isla de Pascua y Juan Fernández ----------
  const INSETS = [
    { id: 'insetPascua', name: 'Isla de Pascua', com: 'ISLA DE PASCUA', bounds: [[-109.47, -27.21], [-109.2, -27.04]], box: [-109.6, -27.3, -109.1, -26.9] },
    { id: 'insetJF', name: 'Juan Fernández', com: 'JUAN FERNANDEZ', bounds: [[-80.84, -33.8], [-78.75, -33.6]], box: [-81.0, -34.0, -78.6, -33.4] }
  ];
  function initInsets() {
    INSETS.forEach(x => {
      const el = $('#' + x.id); if (!el) return;
      const feat = ((window.COMUNAS_BCN || {}).features || []).filter(f => f.properties.com === x.com);
      try {
        x.map = new maplibregl.Map({ container: el.querySelector('.inset-map'), interactive: false, attributionControl: false, bounds: x.bounds, fitBoundsOptions: { padding: 8 },
          style: { version: 8, sources: { bm: { type: 'raster', tiles: RASTER.sat.tiles, tileSize: 256, maxzoom: 19 }, com: { type: 'geojson', data: { type: 'FeatureCollection', features: feat } }, pts: { type: 'geojson', data: emptyFC() } },
            layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0d1218' } }, { id: 'bm', type: 'raster', source: 'bm' },
              { id: 'com', type: 'line', source: 'com', paint: { 'line-color': '#fff', 'line-width': 1.2 } },
              { id: 'pts', type: 'circle', source: 'pts', paint: { 'circle-color': ['get', 'col'], 'circle-radius': 4, 'circle-stroke-color': '#0d1218', 'circle-stroke-width': 1 } }] } });
      } catch (e) { console.warn('Recuadro ' + x.name, e); }
      el.onclick = () => map.fitBounds(x.bounds, { padding: 40, duration: 1500 });
    });
    map.on('zoomend', togInsets); $('#lyInsets').onchange = togInsets; togInsets();
  }
  /** Muestra los recuadros a escala país (zoom < 6,2) si hay registros en las islas, o siempre si el usuario lo pide. */
  function togInsets() {
    const conReg = nivelMapa() === 'nacional' && S.filtered.some(r => ISLAS.has(r.com));
    const show = map.getZoom() < 6.2 && ($('#lyInsets').checked || conReg), el = $('#insets');
    if (el.hidden === !show) return;
    el.hidden = !show;
    if (show) INSETS.forEach(x => {
      // Los minimapas se crean dentro de #insets oculto (tamaño 0): al mostrarse hay que redimensionar y volver a encuadrar
      if (x.map) { x.map.resize(); x.map.fitBounds(x.bounds, { padding: 6, duration: 0 }); }
    });
  }
  function updateInsets(feats) {
    INSETS.forEach(x => {
      if (!x.map || !x.map.getSource('pts')) return;
      const b = x.box; x.map.getSource('pts').setData({ type: 'FeatureCollection', features: feats.filter(f => { const c = f.geometry.coordinates; return c[0] >= b[0] && c[0] <= b[2] && c[1] >= b[1] && c[1] <= b[3]; }) });
      const n = S.filtered.filter(r => r.com === x.com).length;
      $('#' + x.id + ' .inset-l').textContent = x.name + (n ? ' · ' + n : '');
    });
    togInsets();
  }

  function setBasemap(k) {
    map.getStyle().layers.filter(l => l.id.startsWith('bm-')).forEach(l => map.setLayoutProperty(l.id, 'visibility', l.id === 'bm-' + k ? 'visible' : 'none'));
  }

  /** Nivel del recorrido del mapa: «nacional» (coroplético por región), «region» (comunas + sectores + clústeres) o «comuna». */
  const nivelMapa = () => (S.scope ? S.scope.nivel : 'nacional');
  /** Valor de la métrica regional elegida (N°, densidad por 1.000 km² o prioridad). */
  function regMetric(g) {
    if (S.regFill === 'dens') return g.area ? g.n / g.area * 1000 : null;
    if (S.regFill === 'prio') return g.prio;
    return g.n;
  }
  function updateMap() {
    if (!ready || !map.getSource('recs')) return;
    const recs = S.filtered, st = S.stats, nivel = nivelMapa(), nac = nivel === 'nacional';
    const verSec = $('#lyHex').checked && (!nac || $('#lyNacSec').checked);
    // Puntos
    const yr = Math.max(1, S.y1 - S.y0);
    const pf = [];
    for (const r of recs) if (r._has) pf.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
      properties: { i: r._i, si: r.si, col: S.ptColor === 'y' ? ramp(RAMP_Y, (r.y - S.y0) / yr) : ((CAT[S.ptColor] || {})[r[S.ptColor]] || C.neutral) } });
    clearClusterMarkers();
    const fcPts = { type: 'FeatureCollection', features: pf };
    map.getSource('recs').setData(nivel === 'region' ? fcPts : emptyFC());
    map.getSource('recs-plain').setData(nivel === 'region' ? emptyFC() : fcPts);
    if ($('#lyHeat').checked) map.getSource('recs-heat').setData({ type: 'FeatureCollection', features: pf });   // oculto: no se envía
    updateInsets(pf);
    // Sectores
    let mxN = 1; for (const x of st) if (x.scope && x.n > mxN) mxN = x.n;
    const feats = [], withEmpty = $('#lyEmpty').checked, gapOn = $('#lyGap').checked;
    if (verSec) S.sectors.forEach((sec, i) => {   // ocultos: no se envían al mapa
      const x = st[i]; if (!x.scope) return;
      if (x.n === 0 && !withEmpty && !x.gap) return;
      let col;
      if (S.hexColor === 'score') col = prioColor(x.score);
      else if (S.hexColor === 'n') col = ramp(RAMP_N, Math.log1p(x.n) / Math.log1p(mxN));
      else col = GI[x.gi || 'ns'][0];
      const on = x.n > 0 ? 1 : 0;
      feats.push({ type: 'Feature', id: i, geometry: secGeom(sec), properties: { i, n: x.n, on, col, gap: x.gap && gapOn ? 1 : 0 } });
    });
    map.getSource('sectors').setData({ type: 'FeatureCollection', features: feats });
    // Regiones (coroplético del alcance nacional; escala logarítmica para N° y densidad)
    if (nac && window.REGIONES_BCN) {
      const gs = Object.values(S.regStats), vals = gs.map(regMetric).filter(v => v != null);
      const mx = Math.max(1e-9, ...vals), lg = S.regFill !== 'prio';
      gs.forEach(g => {
        const v = regMetric(g);
        map.setFeatureState({ source: 'regiones', id: g.reg }, { has: v != null, col: v == null ? '#000' : S.regFill === 'prio' ? prioColor(v) : ramp(RAMP_COR, lg ? Math.log1p(v) / Math.log1p(mx) : v / mx) });
      });
    }
    // Comunas
    if (S.comunas) {
      const cs = S.comStats, vals = Object.values(cs).filter(o => o.scope);
      const metric = o => S.comFill === 'dens' ? o.dens : S.comFill === 'n' ? o.n : S.comFill === 'prio' ? o.prio : null;
      const mx = Math.max(1e-9, ...vals.map(o => metric(o) || 0));
      // La geometría (~3 MB) se envía al mapa sólo cuando cambia la capa; el color va por feature-state
      if (S._comEnviadas !== S.comunas) { map.getSource('comunas').setData(S.comunas); S._comEnviadas = S.comunas; }
      S.comunas.features.forEach(f => {
        const o = cs[f.properties.com], v = o && o.scope ? metric(o) : null;
        map.setFeatureState({ source: 'comunas', id: f.properties.com }, { has: S.comFill !== 'none' && v != null, col: v == null ? '#000' : S.comFill === 'prio' ? prioColor(v) : ramp(RAMP_COR, v / mx) });
      });
    }
    const vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    vis('pts', $('#lyPts').checked && nivel === 'region'); vis('clusters', $('#lyPts').checked && nivel === 'region');
    vis('pts-plain', $('#lyPts').checked && nivel !== 'region'); vis('heat', $('#lyHeat').checked);
    if (map.getLayer('pts-plain')) map.setLayerZoomRange('pts-plain', nac ? 10 : 0, 24);   // nacional: puntos sólo desde zoom 10
    vis('sec-flat', verSec); vis('sec-line', verSec);
    vis('reg-fill', nac); $('#lyNacOpts').hidden = !nac; $('#lySecBlock').hidden = nac && !$('#lyNacSec').checked;
    if (map.getLayer('sec-empty')) map.setLayerZoomRange('sec-empty', S.secMode === 'poly' ? 0 : (EMPTY_MINZOOM[S.h3Res] || 0), 24);
    vis('sec-empty', withEmpty && verSec); vis('sec-gap', gapOn && verSec);
    vis('com-line', $('#lyCom').checked); vis('com-fill', $('#lyCom').checked && !nac); vis('reg-line', $('#lyReg').checked);
    renderLegend();
  }

  function renderLegend() {
    const sec = [], nivel = nivelMapa(), nac = nivel === 'nacional';
    if (nac) {
      const t = { n: 'N° de fiscalizaciones', dens: 'Fiscalizaciones por 1.000 km²', prio: 'Prioridad regional' }[S.regFill];
      const g = S.regFill === 'prio' ? RAMP_PRIO.map(s => s[1] + ' ' + s[0] + '%') : RAMP_COR.map(s => s[1] + ' ' + s[0] * 100 + '%');
      sec.push(`<div class="lg-sec"><div class="lg-title">Regiones · ${t}</div><div class="ramp" style="background:linear-gradient(90deg,${g.join(',')})"></div><div class="ramp-l"><span>menor</span><span>${S.regFill === 'prio' ? '' : 'escala log.'}</span><span>mayor</span></div><div class="lg-row" style="color:var(--text-muted)">Pase el mouse para ver cifras; clic para filtrar la región</div></div>`);
    }
    if ($('#lyHex').checked && (!nac || $('#lyNacSec').checked)) {
      if (S.hexColor === 'score') sec.push(`<div class="lg-sec"><div class="lg-title">Índice de prioridad del sector</div><div class="ramp" style="background:linear-gradient(90deg,${RAMP_PRIO.map(s => s[1] + ' ' + s[0] + '%').join(',')})"></div><div class="ramp-l"><span>0 · baja</span><span>20</span><span>40</span><span>60</span><span>100 · muy alta</span></div></div>`);
      else if (S.hexColor === 'n') sec.push(`<div class="lg-sec"><div class="lg-title">N° de fiscalizaciones por sector</div><div class="ramp" style="background:linear-gradient(90deg,${RAMP_N.map(s => s[1] + ' ' + s[0] * 100 + '%').join(',')})"></div><div class="ramp-l"><span>1</span><span>escala log.</span><span>máx.</span></div></div>`);
      else sec.push(`<div class="lg-sec"><div class="lg-title">Puntos calientes (Getis-Ord Gi*)</div>${['h99', 'h95', 'h90', 'ns'].map(k => `<div class="lg-row"><span class="sw" style="background:${GI[k][0]}"></span>${GI[k][1]}</div>`).join('')}</div>`);
      if (S.secMode === 'hex') sec.push(`<div class="lg-row" style="color:var(--text-muted)">Celdas H3 resolución ${S.h3Res} (≈${String(H3_INFO[S.h3Res].km2).replace('.', ',')} km²)</div>`);
      if ($('#lyGap').checked) sec.push(`<div class="lg-row"><span class="sw" style="border:2px dashed #ffd25e"></span>Brecha: sin registros junto a focos</div>`);
      if ($('#lyEmpty').checked) sec.push(`<div class="lg-row"><span class="sw" style="background:rgba(138,150,163,.35)"></span>Sector sin registros${S.secMode === 'hex' && EMPTY_MINZOOM[S.h3Res] ? ` (desde zoom ${EMPTY_MINZOOM[S.h3Res]})` : ''}</div>`);
    }
    if ($('#lyPts').checked) {
      if (S.ptColor === 'y') sec.push(`<div class="lg-sec"><div class="lg-title">Fiscalizaciones · año</div><div class="ramp" style="background:linear-gradient(90deg,${RAMP_Y.map(s => s[1] + ' ' + s[0] * 100 + '%').join(',')})"></div><div class="ramp-l"><span>${S.y0}</span><span>${S.y1}</span></div></div>`);
      else sec.push(`<div class="lg-sec"><div class="lg-title">Fiscalizaciones · ${{ ti: 'tipo de infracción', tb: 'tipo de bosque', tf: 'tipo de actividad' }[S.ptColor]}</div>${Object.entries(CAT[S.ptColor]).map(([k, v]) => `<div class="lg-row"><span class="sw dot" style="background:${v}"></span>${esc(k)}</div>`).join('')}<div class="lg-row" style="color:var(--text-muted)">Tamaño ∝ superficie infraccionada</div></div>`);
      if (nivel === 'region') sec.push(`<div class="lg-row"><span class="sw dot" style="background:#338ced;border:1.5px solid #e3f0ff"></span>Grupo de fiscalizaciones (hasta zoom 9)</div>`);
      if (nac) sec.push(`<div class="lg-row" style="color:var(--text-muted)">Puntos individuales desde zoom 10</div>`);
    }
    if (S.comunas && $('#lyCom').checked && S.comFill !== 'none' && !nac) {
      const t = { dens: 'Fiscalizaciones por 100 km²', n: 'N° de fiscalizaciones', prio: 'Prioridad comunal' }[S.comFill];
      const g = S.comFill === 'prio' ? RAMP_PRIO.map(s => s[1] + ' ' + s[0] + '%') : RAMP_COR.map(s => s[1] + ' ' + s[0] * 100 + '%');
      sec.push(`<div class="lg-sec"><div class="lg-title">Comunas · ${t}</div><div class="ramp" style="background:linear-gradient(90deg,${g.join(',')})"></div><div class="ramp-l"><span>menor</span><span>mayor</span></div></div>`);
    }
    $('#legend').innerHTML = sec.join('') || '<span class="hint">Sin capas activas</span>';
    // Mini-leyenda: sólo la capa principal del nivel actual
    const grad = (r, pct) => `linear-gradient(90deg,${r.map(s => s[1] + ' ' + (pct ? s[0] : s[0] * 100) + '%').join(',')})`;
    const mramp = (t, g, a, b) => `<span class="ml-t">${t}</span><span class="ml-a">${a}</span><i class="ml-r" style="background:${g}"></i><span class="ml-a">${b}</span>`;
    let mini = '';
    if (nac) mini = mramp('Regiones · ' + { n: 'N° fiscalizaciones', dens: 'por 1.000 km²', prio: 'prioridad' }[S.regFill], S.regFill === 'prio' ? grad(RAMP_PRIO, true) : grad(RAMP_COR), 'menos', 'más');
    else if ($('#lyHex').checked && S.hexColor === 'score') mini = mramp('Sectores · prioridad', grad(RAMP_PRIO, true), '0', '100');
    else if ($('#lyHex').checked && S.hexColor === 'n') mini = mramp('Sectores · N°', grad(RAMP_N), '1', 'máx.');
    else if ($('#lyHex').checked) mini = '<span class="ml-t">Sectores · Gi*</span>' + ['h99', 'h95', 'h90'].map(k => `<i class="ml-s" style="background:${GI[k][0]}" title="${GI[k][1]}"></i>`).join('');
    else if ($('#lyPts').checked && S.ptColor !== 'y') mini = '<span class="ml-t">Puntos</span>' + Object.entries(CAT[S.ptColor]).map(([k, v]) => `<i class="ml-s r" style="background:${v}" title="${esc(k)}"></i>`).join('');
    $('#miniLey').innerHTML = mini;
    $('#legend').hidden = false;
  }

  // ---------- Popups ----------
  let popup = null;
  function showPopup(ll, html) {
    if (popup) popup.remove();
    popup = new maplibregl.Popup({ maxWidth: '340px', offset: 8 }).setLngLat(ll).setHTML(html).addTo(map);
    const el = popup.getElement();
    el.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => handleAct(b.dataset.act, b.dataset.v)));
    popup.on('close', () => map.getSource('sel').setData(emptyFC()));
  }
  function qualityNote(r) {
    if (r.q === 'huso') return `<p class="hint">⚠ Huso declarado ${r.hd ?? '–'} inconsistente con la comuna; se usó el huso ${r.hu}.</p>`;
    if (r.q === 'otra_comuna') return `<p class="hint">⚠ Las coordenadas caen en ${dn(r.cq)}, no en la comuna declarada.</p>`;
    if (r.q === 'fuera') return '<p class="hint">⚠ Las coordenadas no caen en Chile con ningún huso.</p>';
    if (r.q === 'sin') return '<p class="hint">Sin coordenadas registradas.</p>';
    return '';
  }
  function recPopup(r) {
    const pts = r.pts.filter(p => p[0] != null);
    map.getSource('sel').setData({ type: 'FeatureCollection', features: pts.map(p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p[0], p[1]] }, properties: {} })) });
    const sec = r._sec >= 0 ? S.sectors[r._sec] : null;
    const huso = p => (p[5] ?? p[7] ?? '') + (p[5] != null && p[7] != null && p[5] !== p[7] ? ` (decl. ${p[7]})` : '');
    return `<div class="pop"><h4>Informe ${esc(r.inf)}</h4>
      <span class="tag" style="background:${CAT.ti[r.ti] || C.neutral}">${esc(r.ti)}</span> <span class="tag" style="background:${CAT.tb[r.tb] || C.neutral}">${esc(r.tb)}</span>
      <dl><dt>Fecha</dt><dd>${r.f ? r.f.split('-').reverse().join('-') : '–'}</dd><dt>Comuna</dt><dd>${dn(r.com)} (${esc(r.prov)} · ${esc(rn(r.reg))})</dd>
      <dt>Oficina</dt><dd>${esc(r.ofi)}</dd><dt>Estado</dt><dd>${esc(r.est)}</dd>
      <dt>Actividad</dt><dd>${esc(r.tf)}${r.sub !== 'Sin subtipo' ? ' · ' + esc(r.sub) : ''}</dd><dt>Origen</dt><dd>${esc(r.ori)}</dd>
      <dt>Sup. programada</dt><dd>${fmt(r.sp, 2)} ha</dd><dt>Sup. fiscalizada</dt><dd>${fmt(r.sf, 2)} ha</dd><dt>Sup. infraccionada</dt><dd><strong>${fmt(r.si, 2)} ha</strong></dd>
      <dt>Sector</dt><dd>${sec ? esc(sec.name) : '–'}</dd>${sec && sec.h3 ? `<dt>ID H3</dt><dd class="mono">${sec.h3}</dd>` : ''}<dt>ID</dt><dd>${esc(r.id)}</dd></dl>
      ${r.pts.length ? `<table><tr><th>Punto</th><th>Este</th><th>Norte</th><th>Huso</th></tr>${r.pts.map(p => `<tr><td>${esc(p[2])}${p[6] === 'huso' ? ' ⚠' : p[6] === 'otra_comuna' ? ' ≠' : p[6] === 'fuera' ? ' ✕' : ''}</td><td>${fmt(p[3])}</td><td>${fmt(p[4])}</td><td>${huso(p)}</td></tr>`).join('')}</table>` : ''}
      ${qualityNote(r)}<div class="acts">${sec ? `<button class="btn" data-act="sector" data-v="${sec.i}">Ver sector</button>` : ''}</div></div>`;
  }
  function secPopup(i) {
    const s = S.sectors[i], x = S.stats[i];
    const tag = x.cls === 'Sin registros' ? '#8a96a3' : prioColor(x.score);
    return `<div class="pop"><h4>Sector ${esc(s.name)} · ${dn(s.com)}</h4>
      <span class="tag" style="background:${tag}">Prioridad ${esc(x.cls.toLowerCase())} · ${fmt(x.score)}</span>
      ${x.gap ? ' <span class="tag" style="background:#ffd25e">Brecha</span>' : ''}${x.old ? ' <span class="tag" style="background:#9dc8f7">Foco sin registros recientes</span>' : ''}
      <dl>${s.h3 ? `<dt>ID H3</dt><dd><span class="mono">${s.h3}</span> <button class="btn" data-act="copyH3" data-v="${s.h3}" title="Copiar ID H3">Copiar</button></dd><dt>Resolución</dt><dd>H3 res. ${S.h3Res}</dd>` : ''}<dt>Región</dt><dd>${esc(rn(regOfCom(s.com)))}</dd><dt>Fiscalizaciones</dt><dd><strong>${x.n}</strong> (${S.y0}–${S.y1})</dd>
      <dt>Últimos 3 años</dt><dd>${x.rec} · 3 años previos: ${x.prev}</dd>
      <dt>Sup. infraccionada</dt><dd>${fmt(x.si, 2)} ha</dd>
      <dt>Presión vecina</dt><dd>${fmt(x.P, 1)} registros en el entorno</dd>
      <dt>Gi*</dt><dd>z = ${fmt(x.z || 0, 2)} · ${GI[x.gi || 'ns'][1]}</dd>
      <dt>Último registro</dt><dd>${x.last ?? '—'}</dd>
      <dt>Superficie sector</dt><dd>${fmt(s.area, 1)} km²</dd>
      <dt>Centro (UTM)</dt><dd>${GEO.fmtUTM(s.c[0], s.c[1])}</dd></dl>
      <div class="acts"><button class="btn accent" data-act="secReport" data-v="${i}">Informe del sector</button><button class="btn" data-act="secRecs" data-v="${i}">Ver registros</button></div></div>`;
  }
  function comPopup(com, ll) {
    const o = S.comStats[com]; if (!o) return;
    showPopup(ll, `<div class="pop"><h4>${dn(com)}</h4><p class="hint">${esc(COM_PROV[com] || '')} · ${esc(rn(regOfCom(com), true))}</p><dl><dt>Fiscalizaciones</dt><dd>${o.n}</dd><dt>Sup. infraccionada</dt><dd>${fmt(o.si, 1)} ha</dd>
      <dt>Densidad</dt><dd>${o.dens != null ? fmt(o.dens, 1) + ' /100 km²' : '–'}</dd><dt>Tendencia</dt><dd>${o.trend != null ? (o.trend >= 0 ? '+' : '') + fmt(o.trend * 100) + ' %' : '–'}</dd>
      <dt>Sectores sin registros</dt><dd>${o.pEmpty != null ? fmt(o.pEmpty * 100) + ' %' : '–'}</dd><dt>Brechas</dt><dd>${o.gaps}</dd></dl>
      <div class="acts"><button class="btn accent" data-act="comReport" data-v="${esc(com)}">Informe comunal</button><button class="btn" data-act="comOnly" data-v="${esc(com)}">Filtrar sólo esta comuna</button><button class="btn" data-act="comZoom" data-v="${esc(com)}">Acercar</button></div></div>`);
  }

  let tip = null;
  function regTip(g) {
    const dens = g.area ? g.n / g.area * 1000 : null;
    return `<b>${esc(regTitle(g.reg))}</b><br>${fmt(g.n)} fiscalizaciones · ${fmt(g.si, 0)} ha infraccionadas<br>${dens != null ? fmt(dens, 1) : '–'} por 1.000 km² · prioridad ${fmt(g.prio)}<br><span class="h">${g.comsW} de ${g.coms} comunas con registros · clic para filtrar</span>`;
  }
  function bindMapEvents() {
    map.on('mousemove', 'reg-fill', e => {
      const f = e.features && e.features[0]; if (!f || !S.regStats) return;
      const g = S.regStats[f.properties.codregion]; if (!g) return;
      map.getCanvas().style.cursor = 'pointer';
      if (!tip) tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'tip', offset: 14, maxWidth: '300px', anchor: 'left' });
      tip.setLngLat(e.lngLat).setHTML(regTip(g)).addTo(map);
    });
    map.on('mouseleave', 'reg-fill', () => { map.getCanvas().style.cursor = ''; if (tip) tip.remove(); });
    ['pts', 'pts-plain', 'clusters', 'sec-flat', 'sec-empty', 'com-fill'].forEach(l => {
      map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; });
    });
    map.on('click', e => {
      const layers = ['clusters', 'pts', 'pts-plain', 'sec-flat', 'sec-empty', 'com-fill', 'reg-fill'].filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none');
      const f = map.queryRenderedFeatures(e.point, { layers });
      if (!f.length) return;
      const byL = l => f.find(x => x.layer.id === l);
      const cl = byL('clusters');
      if (cl) {
        const go = z => map.easeTo({ center: cl.geometry.coordinates, zoom: Math.min(z, 12), duration: 800 });
        const r = map.getSource('recs').getClusterExpansionZoom(cl.properties.cluster_id, (err, z) => { if (!err) go(z); });
        if (r && r.then) r.then(go).catch(() => {});
        return;
      }
      const p = byL('pts') || byL('pts-plain');
      if (p) { const r = D[p.properties.i]; showPopup([r.lon, r.lat], recPopup(r)); return; }
      const s = byL('sec-flat') || byL('sec-empty');
      if (s) { showPopup(e.lngLat, secPopup(s.properties.i)); return; }
      const c = byL('com-fill'); if (c) { comPopup(c.properties.com, e.lngLat); return; }
      const g = byL('reg-fill'); if (g) { if (tip) tip.remove(); selectOnly('reg', +g.properties.codregion); }
    });
  }

  function flyToSector(i) {
    const s = S.sectors[i];
    map.flyTo({ center: s.c, zoom: S.secMode === 'poly' ? 11 : H3_INFO[S.h3Res].zoom, duration: 1600 });
    map.once('moveend', () => showPopup(s.c, secPopup(i)));
  }
  function fitScope() { map.fitBounds(scopeBounds(), { padding: 40, duration: 1400, maxZoom: 11 }); }

  /** Deja en el filtro sólo el valor v del grupo k (región, provincia o comuna) y limpia los niveles inferiores. */
  function selectOnly(k, v) {
    S.excl[k] = new Set(groupValues[k].filter(x => String(x) !== String(v)));
    if (k === 'reg') { S.excl.prov.clear(); S.excl.com.clear(); }
    if (k === 'prov') { S.excl.com.clear(); S.excl.reg.clear(); }
    if (k === 'com') { S.excl.prov.clear(); S.excl.reg.clear(); }
    refresh();
  }
  function handleAct(act, v) {
    if (act === 'sector') flyToSector(+v);
    else if (act === 'copyH3') { const ok = () => { const b = document.querySelector('[data-act="copyH3"]'); if (b) b.textContent = '¡Copiado!'; }; (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(ok, () => { const t = document.createElement('textarea'); t.value = v; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); ok(); } catch (e) { } t.remove(); }); }
    else if (act === 'secReport') REPORT.open({ type: 'sector', i: +v }, ctx());
    else if (act === 'secRecs') { S.regSector = +v; switchTab('registros'); renderRecords(); }
    else if (act === 'comReport') REPORT.open({ type: 'comuna', com: v }, ctx());
    else if (act === 'regReport') REPORT.open({ type: 'region', reg: +v }, ctx());
    else if (act === 'comZoom') map.fitBounds(comBounds(v), { padding: 50, duration: 1500 });
    else if (act === 'regZoom') map.fitBounds(regBounds(v), { padding: 40, duration: 1500 });
    else if (act === 'comOnly') selectOnly('com', v);
    else if (act === 'regOnly') selectOnly('reg', +v);
    else if (act === 'rec') { const r = D[+v]; if (!r._has) return; map.flyTo({ center: [r.lon, r.lat], zoom: 13, duration: 1500 }); map.once('moveend', () => showPopup([r.lon, r.lat], recPopup(r))); }
  }

  // =====================================================================
  //  UI: FILTROS
  // =====================================================================
  function initFilters() {
    const yOpts = YEARS.map(y => `<option value="${y}">${y}</option>`).join('');
    $('#y0').innerHTML = yOpts; $('#y1').innerHTML = yOpts;
    $('#y0').value = S.y0; $('#y1').value = S.y1;
    $('#y0').onchange = () => { S.y0 = +$('#y0').value; if (S.y0 > S.y1) { S.y1 = S.y0; $('#y1').value = S.y1; } refresh(); };
    $('#y1').onchange = () => { S.y1 = +$('#y1').value; if (S.y1 < S.y0) { S.y0 = S.y1; $('#y0').value = S.y0; } refresh(); };
    $$('#yearQuick button').forEach(b => b.onclick = () => { const q = b.dataset.q; S.y1 = Y_MAX; S.y0 = q === 'all' ? Y_MIN : Math.max(Y_MIN, Y_MAX - (+q) + 1); $('#y0').value = S.y0; $('#y1').value = S.y1; refresh(); });
    $('#months').innerHTML = MESES.map((m, i) => `<button data-m="${i + 1}" title="Excluir/incluir ${MESES_L[i]}">${m}</button>`).join('');
    $$('#months button').forEach(b => b.onclick = () => { const m = +b.dataset.m; S.months.has(m) ? S.months.delete(m) : S.months.add(m); b.classList.toggle('off', S.months.has(m)); refresh(); });
    $('#siMin').oninput = debounce(() => { S.siMin = $('#siMin').value === '' ? null : +$('#siMin').value; refresh(); }, 300);
    $('#siMax').oninput = debounce(() => { S.siMax = $('#siMax').value === '' ? null : +$('#siMax').value; refresh(); }, 300);
    $('#q').oninput = debounce(() => { S.q = $('#q').value.trim(); refresh(); }, 300);
    $('#btnReset').onclick = () => {
      S.y0 = Y_MIN; S.y1 = Y_MAX; S.months.clear(); S.siMin = S.siMax = null; S.q = ''; S.regSector = null;
      GROUPS.forEach(([k]) => S.excl[k].clear());
      syncFilterUI();
      refresh();
    };
    renderGroups();
  }
  /** Lleva los controles de filtro al estado S (tras quitar una etiqueta o restablecer). */
  function syncFilterUI() {
    $('#y0').value = S.y0; $('#y1').value = S.y1;
    $('#siMin').value = S.siMin ?? ''; $('#siMax').value = S.siMax ?? ''; $('#q').value = S.q;
    $$('#months button').forEach(b => b.classList.toggle('off', S.months.has(+b.dataset.m)));
    renderGroups();
  }
  /** Filtros activos, cada uno con su texto corto y la acción que lo quita. «mas» = está bajo «Más filtros». */
  function filtrosActivos() {
    const out = [];
    if (S.y0 !== Y_MIN || S.y1 !== Y_MAX) out.push({ txt: S.y0 === S.y1 ? String(S.y0) : `${S.y0}–${S.y1}`, quitar: () => { S.y0 = Y_MIN; S.y1 = Y_MAX; } });
    GROUPS.forEach(([k]) => {
      if (!S.excl[k].size) return;
      const vals = visibleValues(k), inc = vals.filter(v => !S.excl[k].has(v));
      if (inc.length === vals.length) return;
      const txt = !inc.length ? `${CHIP_LAB[k]}: ninguno` : inc.length <= 2 ? inc.map(v => labelOf(k, v)).join(', ') : `${CHIP_LAB[k]}: ${inc.length} de ${vals.length}`;
      out.push({ mas: !BASICOS.has(k), txt, quitar: () => { S.excl[k].clear(); if (k === 'reg') { S.excl.prov.clear(); S.excl.com.clear(); } if (k === 'prov') S.excl.com.clear(); } });
    });
    if (S.months.size) out.push({ mas: true, txt: 'Sin ' + [...S.months].sort((a, b) => a - b).map(m => MESES[m - 1].toLowerCase()).join(', '), quitar: () => S.months.clear() });
    if (S.siMin != null) out.push({ mas: true, txt: `≥ ${fmt(S.siMin, 1)} ha`, quitar: () => { S.siMin = null; } });
    if (S.siMax != null) out.push({ mas: true, txt: `≤ ${fmt(S.siMax, 1)} ha`, quitar: () => { S.siMax = null; } });
    if (S.q) out.push({ mas: true, txt: `Búsqueda «${S.q}»`, quitar: () => { S.q = ''; } });
    return out;
  }
  /** Etiquetas removibles con los filtros activos, «Limpiar todo» y el contador de «Más filtros». */
  function renderActivos() {
    const act = filtrosActivos(), el = $('#activos');
    el.hidden = !act.length;
    el.innerHTML = act.map((a, i) => `<button class="act-chip" data-i="${i}" title="Quitar este filtro">${esc(a.txt)}<span class="x" aria-hidden="true">×</span></button>`).join('') +
      (act.length ? '<button class="link limpiar" id="btnLimpiar">Limpiar todo</button>' : '');
    el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { act[+b.dataset.i].quitar(); syncFilterUI(); refresh(); });
    if (act.length) $('#btnLimpiar').onclick = () => $('#btnReset').click();
    const nm = act.filter(a => a.mas).length;
    $('#nMas').textContent = nm ? `(${nm} activo${nm > 1 ? 's' : ''})` : '';
  }
  const collapsed = new Set(['prov', 'com', 'sub', 'ori', 'est', 'ofi']);
  /** Valores visibles de un grupo según la cascada Región → Provincia → Comuna (y oficina por región). */
  function visibleValues(k) {
    const R = S.excl.reg, P = S.excl.prov;
    if (k === 'prov') return groupValues.prov.filter(p => !R.has(PROV_REG[p]));
    if (k === 'com') return groupValues.com.filter(c => !R.has(regOfCom(c)) && !P.has(COM_PROV[c]));
    if (k === 'ofi') return groupValues.ofi.filter(o => !R.size || [...(OFI_REG[o] || [])].some(g => !R.has(g)));
    return groupValues[k];
  }
  function renderGroups() {
    const html = ([k, label]) => {
      const vals = visibleValues(k), hid = groupValues[k].length - vals.length;
      return `
      <section class="fgroup" data-g="${k}">
        <h3><span>${label}${hid ? ` <small class="muted">(${vals.length} de ${groupValues[k].length})</small>` : ''}</span><span class="tog">${collapsed.has(k) ? 'mostrar' : 'todos · ninguno'}</span></h3>
        <div class="opts" ${collapsed.has(k) ? 'hidden' : ''}>${vals.map(v => `
          <label class="opt"><input type="checkbox" value="${esc(v)}" ${S.excl[k].has(v) ? '' : 'checked'}><span>${esc(labelOf(k, v))}</span>${CASCADE.has(k) ? `<button class="only" data-only="${esc(v)}" title="Dejar sólo este valor">sólo</button>` : ''}<span class="c" data-c="${esc(v)}"></span></label>`).join('')}
        </div>
      </section>`;
    };
    $('#groups').innerHTML = GROUPS.filter(([k]) => BASICOS.has(k)).map(html).join('');
    $('#groupsMas').innerHTML = GROUPS.filter(([k]) => !BASICOS.has(k)).map(html).join('');
    $$('#filters .fgroup[data-g]').forEach(sec => {
      const k = sec.dataset.g;
      sec.querySelector('h3').onclick = e => {
        const opts = sec.querySelector('.opts');
        if (opts.hidden) { opts.hidden = false; collapsed.delete(k); e.currentTarget.querySelector('.tog').textContent = 'todos · ninguno'; return; }
        const vals = visibleValues(k), all = vals.some(v => S.excl[k].has(v));
        vals.forEach(v => all ? S.excl[k].delete(v) : S.excl[k].add(v));
        sec.querySelectorAll('input').forEach(i => { i.checked = all; });
        refresh();
      };
      sec.querySelectorAll('input').forEach(inp => inp.onchange = () => {
        const v = groupValues[k].find(x => String(x) === inp.value);
        inp.checked ? S.excl[k].delete(v) : S.excl[k].add(v);
        refresh();
      });
      sec.querySelectorAll('[data-only]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); selectOnly(k, groupValues[k].find(x => String(x) === b.dataset.only)); });
    });
  }
  /** Conteos por valor de cada grupo, en una sola pasada (cada grupo ignora su propio filtro). */
  function updateGroupCounts() {
    const cnt = {}; GROUPS.forEach(([k]) => { cnt[k] = new Map(); });
    const inc = (k, v) => cnt[k].set(v, (cnt[k].get(v) || 0) + 1);
    for (const r of D) {
      if (!passesBase(r)) continue;
      let fail = null, nf = 0;
      for (const [k] of GROUPS) if (S.excl[k].size && S.excl[k].has(r[k])) { nf++; fail = k; if (nf > 1) break; }
      if (nf === 0) { for (const [k] of GROUPS) inc(k, r[k]); }
      else if (nf === 1) inc(fail, r[fail]);
    }
    GROUPS.forEach(([k]) => {
      const byStr = new Map(); cnt[k].forEach((c, v) => byStr.set(String(v), c));   // búsqueda por texto, sin find() por opción
      $$(`#filters .fgroup[data-g="${k}"] .opt`).forEach(o => {
        const c = byStr.get(o.querySelector('input').value) || 0;
        o.querySelector('.c').textContent = fmt(c); o.classList.toggle('zero', c === 0);
      });
    });
  }
  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  // =====================================================================
  //  UI: PANEL DE ANÁLISIS
  // =====================================================================
  function switchTab(t) {
    $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
    $$('.tabpane').forEach(p => p.classList.toggle('active', p.id === 'tab-' + t));
    if (t === 'comunas') hintTabla();
  }
  /** Aviso «desplace para ver más columnas» cuando la tabla territorial no cabe en el panel. */
  function hintTabla() {
    const w = $('#tblCom') && $('#tblCom').parentElement, h = $('#tblHint');
    if (!$('#tab-comunas').classList.contains('active')) return;   // oculta: medir forzaría un recálculo de diseño
    if (w && h) h.hidden = !(w.scrollWidth > w.clientWidth + 2);
  }
  window.addEventListener('resize', debounce(hintTabla, 200));
  $$('.tab').forEach(b => b.onclick = () => switchTab(b.dataset.tab));

  let chYear, chMonth, chTf;
  Chart.defaults.color = '#9aa7b4'; Chart.defaults.borderColor = '#2d3946';
  Chart.defaults.font.family = getComputedStyle(document.documentElement).fontFamily; Chart.defaults.font.size = 11;
  const TF_CORTO = { 'Cumplimiento de Planes de Manejo': 'Control planes de manejo', 'Denuncias de Terceros': 'Denuncias de terceros', 'Actividades Programadas': 'Act. programadas' };
  function initCharts() {
    const base = { responsive: true, maintainAspectRatio: false, animation: { duration: 250 }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, useBorderRadius: true, borderRadius: 2 } }, tooltip: { mode: 'index', intersect: false } }, scales: { x: { grid: { display: false }, stacked: true }, y: { stacked: true, beginAtZero: true, grid: { color: '#26313d' }, ticks: { precision: 0 } } } };
    const bar = { borderRadius: { topLeft: 3, topRight: 3 }, borderSkipped: 'start', borderWidth: { top: 2 }, borderColor: '#1d2630', maxBarThickness: 22 };
    chYear = new Chart($('#chYear'), { type: 'bar', data: { labels: [], datasets: Object.entries(CAT.ti).map(([k, c]) => ({ label: k, data: [], backgroundColor: c, ...bar })) },
      options: { ...base, onClick: (e, els) => { if (!els.length) return; const y = +chYear.data.labels[els[0].index]; S.y0 = S.y1 = y; $('#y0').value = y; $('#y1').value = y; refresh(); } } });
    chMonth = new Chart($('#chMonth'), { type: 'bar', data: { labels: MESES, datasets: Object.entries(CAT.ti).map(([k, c]) => ({ label: k, data: [], backgroundColor: c, ...bar })) }, options: { ...base, plugins: { ...base.plugins, legend: { display: false } } } });
    chTf = new Chart($('#chTf'), { type: 'bar', data: { labels: [], datasets: Object.entries(CAT.tb).map(([k, c]) => ({ label: k, data: [], backgroundColor: c, borderRadius: 3, borderSkipped: 'start', borderColor: '#1d2630', borderWidth: { right: 2 }, maxBarThickness: 18 })) },
      options: { ...base, indexAxis: 'y', scales: { x: { stacked: true, beginAtZero: true, grid: { color: '#26313d' }, ticks: { precision: 0 } }, y: { stacked: true, grid: { display: false } } } } });
  }
  function renderSummary() {
    const R = S.filtered, n = R.length;
    let si = 0, sf = 0, den = 0, nat = 0, rec = 0, prev = 0;
    const ys = []; for (let y = S.y0; y <= S.y1; y++) ys.push(y);
    const tis = Object.keys(CAT.ti), tfs = Object.keys(CAT.tf), tbs = Object.keys(CAT.tb);
    const byY = tis.map(() => ys.map(() => 0)), byM = tis.map(() => Array(12).fill(0)), byTf = tbs.map(() => tfs.map(() => 0));
    for (const r of R) {
      si += r.si; sf += r.sf; if (r.tf === 'Denuncias de Terceros') den++; if (r.tb === 'Bosque nativo') nat++;
      if (r.y >= S.y1 - 2) rec++; else if (r.y >= S.y1 - 5) prev++;
      const t = tis.indexOf(r.ti); if (t >= 0) { byY[t][r.y - S.y0]++; if (r.m) byM[t][r.m - 1]++; }
      const b = tbs.indexOf(r.tb), f = tfs.indexOf(r.tf); if (b >= 0 && f >= 0) byTf[b][f]++;
    }
    const st = S.stats, sc = st.filter(x => x.scope), withN = sc.filter(x => x.n > 0).length, gaps = sc.filter(x => x.gap).length;
    const years = S.y1 - S.y0 + 1;
    const tr = prev ? (rec - prev) / prev : null;
    $('#kpis').innerHTML = [
      [fmt(n), 'Fiscalizaciones con infracción', `${fmt(n / years, 1)} por año en promedio`],
      [fmt(si, 1) + ' ha', 'Superficie infraccionada', `Fiscalizada: ${fmt(sf, 1)} ha`],
      [n ? fmt(den / n * 100) + ' %' : '–', 'Originadas por denuncia de terceros', `${fmt(n - den)} proactivas`],
      [n ? fmt(nat / n * 100) + ' %' : '–', 'En bosque nativo', `${fmt(n - nat)} en otros tipos de bosque`],
      [fmt(withN), 'Sectores con registros', `${fmt(sc.length ? (1 - withN / sc.length) * 100 : 0)} % de ${fmt(sc.length)} sin registros`],
      [tr == null ? '–' : (tr >= 0 ? '+' : '') + fmt(tr * 100) + ' %', `Últimos 3 años vs. 3 previos`, `${rec} vs. ${prev} · ${gaps} brechas detectadas`]
    ].map(([v, l, d]) => `<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div><div class="d">${d}</div></div>`).join('');
    chYear.data.labels = ys.map(String);
    chYear.data.datasets.forEach((ds, k) => { ds.data = byY[k]; }); chYear.update();
    chMonth.data.datasets.forEach((ds, k) => { ds.data = byM[k]; }); chMonth.update();
    chTf.data.labels = tfs.map(t => TF_CORTO[t] || t);
    chTf.data.datasets.forEach((ds, k) => { ds.data = byTf[k]; }); chTf.update();
    $('#insights').innerHTML = buildInsights(R, S.comStats, st).map(t => `<div class="insight">${t}</div>`).join('');
  }

  function buildInsights(R, cs, st) {
    const out = []; if (!R.length) return ['No hay registros con los filtros actuales.'];
    const regs = Object.values(S.regStats).filter(g => g.scope && g.n);
    const topR = regs.slice().sort((a, b) => b.n - a.n)[0];
    if (topR && regs.length > 1) out.push(`La <strong>${esc(regTitle(topR.reg))}</strong> concentra ${fmt(topR.n / R.length * 100)} % de las fiscalizaciones con infracción del filtro (${fmt(topR.n)} de ${fmt(R.length)}).`);
    const coms = Object.values(cs).filter(o => o.scope && o.n);
    const top = coms.slice().sort((a, b) => b.n - a.n)[0];
    if (top && coms.length > 1) out.push(`<strong>${dn(top.com)}</strong> es la comuna con más registros: ${fmt(top.n / R.length * 100)} % del filtro (${top.n} de ${fmt(R.length)}).`);
    const dens = coms.filter(o => o.dens != null && o.n >= 5).sort((a, b) => b.dens - a.dens)[0];
    if (dens && coms.length > 1) out.push(`Mayor densidad de infracciones: <strong>${dn(dens.com)}</strong>, ${fmt(dens.dens, 1)} por 100 km².`);
    const up = coms.filter(o => o.trend != null && o.prev >= 3).sort((a, b) => b.trend - a.trend)[0];
    if (up && up.trend > 0.2) out.push(`Mayor alza reciente: <strong>${dn(up.com)}</strong> (${up.rec} registros en ${S.y1 - 2}–${S.y1} contra ${up.prev} en los 3 años previos, +${fmt(up.trend * 100)} %).`);
    const mo = Array(12).fill(0); R.forEach(r => { if (r.m) mo[r.m - 1]++; }); const mm = mo.indexOf(Math.max(...mo));
    out.push(`Mes con más registros: <strong>${MESES_L[mm]}</strong> (${mo[mm]}). ${mo.slice(9).concat(mo.slice(0, 3)).reduce((a, b) => a + b, 0) > R.length / 2 ? 'Más de la mitad ocurre entre octubre y marzo.' : ''}`);
    const reac = coms.filter(o => o.n >= 10 && o.pPro != null).sort((a, b) => a.pPro - b.pPro)[0];
    if (reac && reac.pPro < 0.4) out.push(`En <strong>${dn(reac.com)}</strong> sólo ${fmt(reac.pPro * 100)} % de los hallazgos proviene de actividades proactivas; la detección depende de denuncias.`);
    const g = st.filter(x => x.gap).length; if (g) out.push(`${g} sectores sin registros están rodeados de focos de infracción (brechas). Revise la pestaña «Prioridades».`);
    return out;
  }

  function sectorItem(i, right) {
    const s = S.sectors[i], x = S.stats[i];
    return `<div class="pitem" data-sec="${i}"><span class="sc" style="background:${x.n || x.score ? prioColor(x.score) : '#8a96a3'}">${fmt(x.score)}</span>
      <span><div class="nm">${esc(s.name)} · ${dn(s.com)}</div><div class="mt">${x.n} registros · ${fmt(x.si, 1)} ha · vecinos ${fmt(x.P, 1)}</div></span>
      <span class="rt">${right}</span></div>`;
  }
  function renderPriority() {
    const st = S.stats, idx = st.map((_, i) => i).filter(i => st[i].scope);
    const top = idx.filter(i => st[i].n > 0).sort((a, b) => st[b].score - st[a].score).slice(0, 25);
    $('#listTop').innerHTML = top.map(i => sectorItem(i, `${st[i].cls}<br>${st[i].rec} recientes`)).join('') || '<div class="empty">Sin sectores</div>';
    const gaps = idx.filter(i => st[i].gap).sort((a, b) => st[b].P - st[a].P).slice(0, 20);
    $('#listGap').innerHTML = gaps.map(i => sectorItem(i, `${st[i].nbHits} vecinos<br>con registros`)).join('') || '<div class="empty">No se detectan brechas con los filtros actuales.</div>';
    const old = idx.filter(i => st[i].old).sort((a, b) => st[b].n - st[a].n).slice(0, 20);
    $('#listOld').innerHTML = old.map(i => sectorItem(i, `último<br>${st[i].last}`)).join('') || `<div class="empty">${S.y1 - S.y0 + 1 < 6 ? 'Requiere un período de al menos 6 años.' : 'No se detectan.'}</div>`;
    const hot = idx.filter(i => st[i].gi && st[i].gi[0] === 'h' && st[i].n > 0).sort((a, b) => st[b].z - st[a].z).slice(0, 20);
    $('#listHot').innerHTML = hot.map(i => sectorItem(i, `z ${fmt(st[i].z, 2)}<br>${GI[st[i].gi][1]}`)).join('') || '<div class="empty">Sin puntos calientes significativos.</div>';
    $$('#tab-prioridad .pitem').forEach(el => el.onclick = () => flyToSector(+el.dataset.sec));
  }
  function initWeights() {
    const lab = { rec: 'Recurrencia', sup: 'Superficie infraccionada', pre: 'Presión vecina', act: 'Actividad reciente' };
    $('#weights').innerHTML = Object.keys(S.w).map(k => `<div class="wrow"><span>${lab[k]}</span><input type="range" min="0" max="100" step="5" value="${S.w[k]}" data-w="${k}"><output>${S.w[k]}</output></div>`).join('');
    $$('#weights input').forEach(i => i.oninput = debounce(() => { S.w[i.dataset.w] = +i.value; i.nextElementSibling.textContent = i.value; refresh(true); }, 120));
  }

  const trendTd = t => `<td class="${t > 0.1 ? 'up' : t < -0.1 ? 'down' : ''}">${t != null ? (t > 0 ? '▲' : t < 0 ? '▼' : '') + fmt(Math.abs(t * 100)) + '%' : '–'}</td>`;
  const pct = v => v != null ? fmt(v * 100) + '%' : '–';
  function sortRows(rows, [k, dir], nameOf) {
    return rows.sort((a, b) => { const va = k === 'com' || k === 'nombre' ? nameOf(a) : a[k] ?? -1e9, vb = k === 'com' || k === 'nombre' ? nameOf(b) : b[k] ?? -1e9; return (typeof va === 'string' ? va.localeCompare(vb, 'es') : (va > vb ? 1 : va < vb ? -1 : 0)) * dir; });
  }
  function renderComunas() {
    $$('#tblMode button').forEach(b => b.classList.toggle('on', b.dataset.m === S.tblMode));
    if (S.tblMode === 'reg') return renderRegiones();
    const cs = Object.values(S.comStats).filter(o => o.scope && (o.n || o.secs));
    const multi = S.scope && S.scope.regs.size > 1;
    sortRows(cs, S.comSort, o => dn(o.com));
    const [k, dir] = S.comSort;
    const cols = [['com', 'Comuna']].concat(multi ? [['reg', 'Región']] : []).concat([['n', 'N°'], ['si', 'Sup. inf. (ha)'], ['dens', '/100 km²'], ['trend', 'Tend.'], ['pPro', 'Proactiva'], ['pEmpty', 'Sect. sin reg.'], ['gaps', 'Brechas']]).concat([['prio', 'Prioridad']]);
    $('#tblCom').innerHTML = `<thead><tr>${cols.map(([c, l]) => `<th data-k="${c}">${l}${c === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}<th></th></tr></thead><tbody>${cs.map(o => `<tr>
      <td>${dn(o.com)}</td>${multi ? `<td>${esc(rn(o.reg))}</td>` : ''}<td>${o.n}</td><td>${fmt(o.si, 1)}</td><td>${o.dens != null ? fmt(o.dens, 1) : '–'}</td>
      ${trendTd(o.trend)}<td>${pct(o.pPro)}</td><td>${pct(o.pEmpty)}</td><td>${o.gaps}</td>
      <td><span class="dotc" style="background:${prioColor(o.prio)}"></span>${fmt(o.prio)}</td>
      <td class="acts"><button class="link" data-z="${esc(o.com)}">Ver</button><button class="link" data-r="${esc(o.com)}">Informe</button></td></tr>`).join('')}</tbody>`;
    $$('#tblCom th[data-k]').forEach(th => th.onclick = () => { const c = th.dataset.k; S.comSort = [c, S.comSort[0] === c ? -S.comSort[1] : (c === 'com' ? 1 : -1)]; renderComunas(); });
    $$('#tblCom [data-z]').forEach(b => b.onclick = () => handleAct('comZoom', b.dataset.z));
    $$('#tblCom [data-r]').forEach(b => b.onclick = () => handleAct('comReport', b.dataset.r));
    hintTabla();
  }
  function renderRegiones() {
    const rs = Object.values(S.regStats);
    sortRows(rs, S.regSort, g => g.nombre);
    const [k, dir] = S.regSort;
    const cols = [['orden', 'Región'], ['n', 'N°'], ['si', 'Sup. inf. (ha)'], ['dens', '/100 km²'], ['trend', 'Tend.'], ['pPro', 'Proactiva'], ['comsW', 'Comunas c/ reg.'], ['gaps', 'Brechas'], ['hot', 'Pto. caliente']].concat([['prio', 'Prioridad']]);
    $('#tblCom').innerHTML = `<thead><tr>${cols.map(([c, l]) => `<th data-k="${c}">${l}${c === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}<th></th></tr></thead><tbody>${rs.map(g => `<tr class="${g.scope ? '' : 'dim'}">
      <td><button class="link" data-only="${g.reg}" title="Filtrar sólo esta región">${esc(g.nombre)}</button></td><td>${fmt(g.n)}</td><td>${fmt(g.si, 1)}</td><td>${g.dens != null ? fmt(g.dens, 2) : '–'}</td>
      ${trendTd(g.trend)}<td>${pct(g.pPro)}</td><td>${g.comsW} / ${g.coms}</td><td>${g.gaps}</td><td>${g.hot}</td>
      <td>${g.scope ? `<span class="dotc" style="background:${prioColor(g.prio)}"></span>${fmt(g.prio)}` : '–'}</td>
      <td class="acts"><button class="link" data-z="${g.reg}">Ver</button><button class="link" data-r="${g.reg}">Informe</button></td></tr>`).join('')}</tbody>`;
    $$('#tblCom th[data-k]').forEach(th => th.onclick = () => { const c = th.dataset.k; S.regSort = [c, S.regSort[0] === c ? -S.regSort[1] : (c === 'orden' ? 1 : -1)]; renderComunas(); });
    $$('#tblCom [data-only]').forEach(b => b.onclick = () => handleAct('regOnly', b.dataset.only));
    $$('#tblCom [data-z]').forEach(b => b.onclick = () => handleAct('regZoom', b.dataset.z));
    $$('#tblCom [data-r]').forEach(b => b.onclick = () => handleAct('regReport', b.dataset.r));
    hintTabla();
  }
  $$('#tblMode button').forEach(b => b.onclick = () => { S.tblMode = b.dataset.m; renderComunas(); });

  function renderRecords() {
    let R = S.filtered;
    if (S.regSector != null) R = R.filter(r => r._sec === S.regSector);
    R = R.slice().sort((a, b) => (b.f || '').localeCompare(a.f || ''));
    $('#regTitle').innerHTML = S.regSector != null ? `Registros del sector ${esc(S.sectors[S.regSector].name)} (${R.length}) <button class="link" id="regAll">ver todos</button>` : `Registros (${fmt(R.length)})`;
    if ($('#regAll')) $('#regAll').onclick = () => { S.regSector = null; renderRecords(); };
    $('#regList').innerHTML = R.slice(0, S.regShown).map(r => `<div class="reg" data-i="${r._i}"><div class="r1"><strong>${esc(r.inf)}</strong><span>${r.f ? r.f.split('-').reverse().join('-') : ''}</span></div>
      <div class="r2"><span class="dotc" style="background:${CAT.ti[r.ti] || C.neutral}"></span>${esc(r.ti)} · ${esc(r.tb)} · ${dn(r.com)} · ${fmt(r.si, 2)} ha${r._has ? '' : ' · sin ubicación'}</div></div>`).join('') || '<div class="empty">Sin registros</div>';
    $('#regMore').hidden = R.length <= S.regShown;
    $$('#regList .reg').forEach(el => el.onclick = () => handleAct('rec', el.dataset.i));
  }
  $('#regMore').onclick = () => { S.regShown += 150; renderRecords(); };

  // ---------- Calidad de las coordenadas (pestaña «Datos») ----------
  function renderQuality() {
    const q = {}; D.forEach(r => { q[r.q] = (q[r.q] || 0) + 1; });
    const CQ = META.calidad || {};
    const tp = { ok: 0, huso: 0, otra_comuna: 0, fuera: 0 };
    const rows = REG_ORDER.map(cod => {
      const c = CQ[cod] || { puntos: {}, registros: {} }, p = c.puntos || {}, rr = c.registros || {};
      Object.keys(tp).forEach(k => { tp[k] += p[k] || 0; });
      return `<tr><td>${esc(rn(cod))}</td><td>${fmt(p.ok || 0)}</td><td>${fmt(p.huso || 0)}</td><td>${fmt(p.otra_comuna || 0)}</td><td>${fmt(p.fuera || 0)}</td><td>${fmt(rr.sin || 0)}</td></tr>`;
    }).join('');
    $('#quality').innerHTML = `<div class="qrow"><span>Fiscalizaciones en la hoja Detalle</span><strong>${fmt(D.length)}</strong></div>
      <div class="qrow"><span>Con ubicación válida (en su comuna, huso corregido u otra comuna)</span><strong>${fmt((q.ok || 0) + (q.huso || 0) + (q.otra_comuna || 0))}</strong></div>
      <div class="qrow"><span>Ubicadas con huso corregido</span><strong>${fmt(q.huso || 0)}</strong></div>
      <div class="qrow"><span>Ubicadas en otra comuna</span><strong>${fmt(q.otra_comuna || 0)}</strong></div>
      <div class="qrow"><span>Coordenadas fuera de Chile</span><strong>${fmt(q.fuera || 0)}</strong></div>
      <div class="qrow"><span>Sin coordenadas registradas</span><strong>${fmt(q.sin || 0)}</strong></div>
      <h4>Puntos por región</h4>
      <div class="table-wrap"><table class="tbl qtab"><thead><tr><th>Región</th><th title="Puntos en su comuna declarada">En comuna</th><th title="Puntos ubicados con huso corregido">Huso corr.</th><th title="Puntos que caen en otra comuna de Chile">Otra com.</th><th title="Puntos fuera de Chile">Fuera</th><th title="Fiscalizaciones sin coordenadas">Sin coord.</th></tr></thead>
      <tbody>${rows}<tr><td><strong>Total</strong></td><td><strong>${fmt(tp.ok)}</strong></td><td><strong>${fmt(tp.huso)}</strong></td><td><strong>${fmt(tp.otra_comuna)}</strong></td><td><strong>${fmt(tp.fuera)}</strong></td><td><strong>${fmt(q.sin || 0)}</strong></td></tr></tbody></table></div>
      <p><button class="link" id="expQual">Descargar CSV de puntos con huso corregido, en otra comuna o fuera de Chile</button></p>
      <p class="hint">Clasificación hecha con los polígonos comunales completos de la BCN (herramientas/generar_datos.py). «Otra comuna»: el punto cae en Chile, pero no en la comuna declarada; se mantiene su ubicación. Las fiscalizaciones sin ubicación válida se cuentan en los totales y en las tablas, pero no en el mapa ni en los sectores.</p>`;
    $('#expQual').onclick = () => {
      const out = [];
      D.forEach(r => r.pts.forEach(p => { if (p[6] === 'ok') return;
        out.push([r.inf, r.id, rn(r.reg), dn(r.com), p[6] === 'otra_comuna' ? dn(p[8]) : p[6] === 'fuera' ? 'Fuera de Chile' : dn(r.com), { huso: 'Huso corregido', otra_comuna: 'Otra comuna', fuera: 'Fuera de Chile' }[p[6]] || p[6], p[2], p[3], p[4], p[7] ?? '', p[5] ?? '', csvNum(p[0], 5), csvNum(p[1], 5)]); }));
      download('puntos_calidad_coordenadas.csv', '﻿' + [['N° informe', 'ID fiscalización', 'Región', 'Comuna declarada', 'Comuna según coordenadas', 'Calidad', 'Punto', 'Este (m)', 'Norte (m)', 'Huso declarado', 'Huso usado', 'Longitud', 'Latitud']].concat(out).map(r => r.map(csvCell).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
    };
  }
  function renderBCNStatus() {
    $('#bcnStatus').innerHTML = S.comunas
      ? `✔ Límites comunales cargados: ${S.comunas.features.length} comunas${S.comunas._src ? ' · ' + esc(S.comunas._src) : ' (Mapoteca BCN, incluida)'}.`
      : 'No hay límites comunales cargados. Descargue la capa «División comunal» desde la Mapoteca de la BCN y cárguela aquí.';
    if (S.sectorFC) $('#bcnStatus').innerHTML += `<br>✔ Capa de sectores: ${S.sectorFC.features.length} polígonos (${esc(S.sectorFC._src || '')}).`;
    $('#bcnBanner').hidden = !!S.comunas;
    $('#secMode').querySelector('[value=poly]').disabled = !S.sectorFC;
  }
  function renderScopeSelect() {
    const sc = S.scope, cur = $('#repScope').value;
    const regs = REG_ORDER.filter(r => sc.regs.has(r)), coms = sc.coms.filter(c => (S.comStats[c] || {}).n);
    $('#repScope').innerHTML = `<option value="__nacional">Nacional (comparativo regional)</option>` +
      `<optgroup label="Regiones">${regs.map(r => `<option value="__reg:${r}">${esc(regTitle(r))}</option>`).join('')}</optgroup>` +
      `<optgroup label="Comunas con registros">${coms.map(c => `<option value="${esc(c)}">Comuna de ${dn(c)}</option>`).join('')}</optgroup>`;
    const def = sc.nivel === 'comuna' ? sc.coms[0] : sc.nivel === 'region' && regs.length === 1 ? '__reg:' + regs[0] : '__nacional';
    $('#repScope').value = [...$('#repScope').options].some(o => o.value === cur) && S._lastScopeKey === sc.key ? cur : def;
    S._lastScopeKey = sc.key;
  }
  /** Miga de pan «Chile › Región › Comuna»: cada nivel anterior es un botón que vuelve a ese alcance. */
  function renderMigas() {
    const sc = S.scope, el = $('#migas'); if (!el || !sc) return;
    const sep = '<span class="sep">›</span>', btn = (a, t) => `<button data-a="${a}">${esc(t)}</button>`;
    let h;
    if (sc.nivel === 'nacional') h = '<span class="act">Chile</span><span class="nota">· clic en una región para entrar</span>';
    else if (sc.nivel === 'comuna') { const c = sc.coms[0], r = regOfCom(c); h = btn('', 'Chile') + sep + btn('reg:' + r, rn(r)) + sep + `<span class="act">${esc(dn(c))}</span>`; }
    else if (sc.regs.size === 1) {
      const r = [...sc.regs][0], all = COMUNAS.filter(c => regOfCom(c) === r).length;
      h = btn('', 'Chile') + sep + (sc.coms.length < all ? btn('reg:' + r, rn(r)) + sep + `<span class="act">${sc.coms.length} comunas</span>` : `<span class="act">${esc(rn(r))}</span>`);
    } else h = btn('', 'Chile') + sep + `<span class="act">${sc.regs.size} regiones</span>`;
    el.innerHTML = h;
    el.querySelectorAll('button').forEach(b => b.onclick = () => setAlcance(b.dataset.a ? { reg: +b.dataset.a.slice(4) } : null));
  }
  /** Fija el alcance: null = todo Chile; { reg } = una región; { com } = una comuna. */
  function setAlcance(a) {
    if (a && a.com) return selectOnly('com', a.com);
    if (a && a.reg != null) return selectOnly('reg', +a.reg);
    S.excl.reg.clear(); S.excl.prov.clear(); S.excl.com.clear();
    refresh();
  }
  function updateTitle() {
    const t = scopeTitle();
    $('#title').textContent = 'Fiscalizaciones con infracción · ' + t;
    document.title = 'Visor de fiscalizaciones con infracción · ' + t;
  }

  // =====================================================================
  //  CICLO PRINCIPAL
  // =====================================================================
  function refresh(keepPopup) {
    const t0 = performance.now();
    const prev = S.scope, sc = computeScope(), scopeCambio = !prev || prev.key !== sc.key;
    S.scope = sc;
    if (scopeCambio) renderGroups();
    if (S.secMode === 'hex') S.h3Res = pickRes(sc, !prev || prev.nivel !== sc.nivel);
    const want = S.secMode + ':' + S.h3Res + ':' + (S.secMode === 'hex' ? sc.key : '');
    if (want !== S.builtKey) buildSectors();
    S.filtered = D.filter(passes);
    S.stats = computeStats(S.filtered);
    S.comStats = comunaStats(S.filtered, S.stats);
    S.regStats = regionStats(S.comStats);
    $('#nFiltered').textContent = fmt(S.filtered.length); $('#nTotal').textContent = fmt(D.length);
    updateGroupCounts(); renderActivos(); renderSummary(); renderPriority(); renderComunas(); renderRecords(); renderScopeSelect(); updateTitle(); renderMigas(); updateMap();
    if (!keepPopup && popup) popup.remove();
    if (scopeCambio && prev && ready) fitScope();
    S.tRefresh = Math.round(performance.now() - t0);
  }
  function rebuild() { S.builtKey = null; refresh(); renderQuality(); renderBCNStatus(); }

  // ---------- Cartografía BCN ----------
  async function initGeoFromCache() {
    const c = await GEO.IDB.get('comunas');
    S.comunas = (c && c.features) ? c : (window.COMUNAS_BCN || null);
    const s = await GEO.IDB.get('sectores'); if (s && s.features) S.sectorFC = s;
    if (S.comunas) map.getSource('comunas').setData(S.comunas);
    Object.keys(COM_BBOX).forEach(k => delete COM_BBOX[k]);
  }
  let dlgMode = 'comunas';
  function openDlg(mode) {
    dlgMode = mode;
    $('#dlgTitle').textContent = mode === 'comunas' ? 'Límites comunales · Mapoteca BCN' : 'Capa de sectores (polígonos)';
    $('#dlgStep2').innerHTML = mode === 'comunas' ? 'Descargue la capa <strong>División comunal</strong> (archivo .zip con el shapefile).'
      : 'Descargue una capa poligonal con subdivisiones de las comunas (por ejemplo, distritos censales o localidades). Cada polígono se tratará como un sector de análisis.';
    $('#dlgMsg').textContent = mode === 'comunas' ? 'El visor reconoce automáticamente las comunas de Chile y guarda la capa en este navegador para las próximas sesiones.'
      : 'Se conservan sólo los polígonos que caen dentro de una comuna reconocida. Requiere los límites comunales si la capa no trae el nombre de la comuna.';
    $('#dlgBCN').showModal();
  }
  async function handleGeoFile(file) {
    const msg = $('#dlgMsg');
    msg.textContent = 'Leyendo ' + file.name + '…';
    try {
      const fc = await GEO.readGeoFile(file);
      if (dlgMode === 'comunas') {
        const out = GEO.extractComunas(fc, COMUNAS, CM); out._src = file.name;
        S.comunas = out; await GEO.IDB.set('comunas', out);
        Object.keys(COM_BBOX).forEach(k => delete COM_BBOX[k]);
        map.getSource('comunas').setData(out);
        msg.textContent = `✔ ${out.features.length} comunas reconocidas (campo «${out._field}»).`;
        rebuild();
        fitScope();
      } else {
        const out = GEO.extractSectors(fc, S.comunas, COMUNAS); out._src = file.name;
        S.sectorFC = out; await GEO.IDB.set('sectores', out);
        msg.textContent = `✔ ${out.features.length} sectores reconocidos (nombre: campo «${out._field}»). Actívelos en Prioridades › Unidad de análisis.`;
        renderBCNStatus();
      }
      setTimeout(() => $('#dlgBCN').close(), 1600);
    } catch (e) { console.error(e); msg.textContent = '✕ ' + (e.message || e); }
  }
  $('#btnBCN').onclick = () => openDlg('comunas'); $('#btnBCN2').onclick = () => openDlg('comunas'); $('#bannerLoad').onclick = () => openDlg('comunas');
  $('#btnSect').onclick = () => openDlg('sectores');
  $('#btnClearGeo').onclick = async () => { await GEO.IDB.del('comunas'); await GEO.IDB.del('sectores'); S.comunas = window.COMUNAS_BCN || null; S.sectorFC = null; S.secMode = 'hex'; $('#secMode').value = 'hex'; $('#h3Res').disabled = false; Object.keys(COM_BBOX).forEach(k => delete COM_BBOX[k]); map.getSource('comunas').setData(S.comunas || emptyFC()); rebuild(); };
  $('#fileGeo').onchange = e => { if (e.target.files[0]) handleGeoFile(e.target.files[0]); e.target.value = ''; };
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) handleGeoFile(f); });

  // ---------- Controles de capas y vista ----------
  ['lyHex', 'lyPts', 'lyHeat', 'lyCom', 'lyReg', 'lyEmpty', 'lyGap'].forEach(id => $('#' + id).onchange = () => { updateMap(); if (id === 'lyPts') updateClusterMarkers(); });
  $('#hexColor').onchange = e => { S.hexColor = e.target.value; updateMap(); };
  $('#ptColor').onchange = e => { S.ptColor = e.target.value; updateMap(); };
  $('#comFill').onchange = e => { S.comFill = e.target.value; updateMap(); };
  $('#regFill').onchange = e => { S.regFill = e.target.value; updateMap(); };
  $('#lyNacSec').onchange = () => updateMap();
  $('#secMode').onchange = e => { S.secMode = e.target.value; $('#h3Res').disabled = S.secMode === 'poly'; rebuild(); };
  $('#h3Res').onchange = e => { S.h3Res = +e.target.value; rebuild(); };
  $('#basemap').onchange = e => setBasemap(e.target.value);
  $('#btnCapas').onclick = () => { const c = $('#layersCard').classList.toggle('collapsed'); $('#btnCapas').setAttribute('aria-expanded', String(!c)); };
  // «Registros y calidad»: dos sub-secciones
  $$('#regMode button').forEach(b => b.onclick = () => {
    $$('#regMode button').forEach(x => x.classList.toggle('on', x === b));
    $('#subRegistros').hidden = b.dataset.m !== 'reg'; $('#subCalidad').hidden = b.dataset.m !== 'cal';
  });
  $('#btnLabels').onclick = () => { const on = $('#btnLabels').getAttribute('aria-pressed') !== 'true'; $('#btnLabels').setAttribute('aria-pressed', on); $('#btnLabels').textContent = 'Etiquetas: ' + (on ? 'sí' : 'no'); map.setLayoutProperty('labels', 'visibility', on ? 'visible' : 'none'); };
  $('#btnShade').onclick = () => { const on = $('#btnShade').getAttribute('aria-pressed') !== 'true'; $('#btnShade').setAttribute('aria-pressed', on); $('#btnShade').textContent = 'Sombreado: ' + (on ? 'sí' : 'no'); map.setLayoutProperty('hillshade', 'visibility', on ? 'visible' : 'none'); };
  $('#btnToggleFilters').onclick = () => $('#filters').classList.toggle('open');
  $('#btnTogglePanel').onclick = () => $('#panel').classList.toggle('open');
  $('#btnHome').onclick = () => fitScope();

  // ---------- Exportaciones ----------
  function download(name, text, type) {
    const blob = new Blob([text], { type }); const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const csvCell = v => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csvNum = (v, d = 2) => v == null ? '' : Number(v).toFixed(d).replace('.', ',');
  const qTxt = { ok: 'En su comuna', huso: 'Huso corregido', otra_comuna: 'Otra comuna', fuera: 'Fuera de Chile', sin: 'Sin coordenadas' };
  $('#expCSV').onclick = () => {
    const head = ['N° informe', 'ID fiscalización', 'Fecha', 'Año', 'Región', 'Provincia', 'Comuna', 'Oficina', 'Estado', 'Tipo de fiscalización', 'Subtipo', 'Origen', 'Tipo de infracción', 'Tipo de bosque', 'Sup. programada (ha)', 'Sup. fiscalizada (ha)', 'Sup. infraccionada (ha)', 'Longitud', 'Latitud', 'Calidad coord.', 'Comuna según coordenadas', 'Huso declarado', 'Huso usado', 'Sector', 'ID H3 sector', 'Prioridad sector'];
    const rows = S.filtered.map(r => { const s = r._sec >= 0 ? S.sectors[r._sec] : null; return [r.inf, r.id, r.f, r.y, rn(r.reg), r.prov, dn(r.com), r.ofi, r.est, r.tf, r.sub, r.ori, r.ti, r.tb, csvNum(r.sp), csvNum(r.sf), csvNum(r.si), csvNum(r.lon, 5), csvNum(r.lat, 5), qTxt[r.q] || r.q, r.cq ? dn(r.cq) : '', r.hd ?? '', r.hu ?? '', s ? s.name : '', s && s.h3 ? s.h3 : '', s ? csvNum(S.stats[r._sec].score, 1) : '']; });
    download(`fiscalizaciones_filtradas_${S.y0}-${S.y1}.csv`, '﻿' + [head].concat(rows).map(r => r.map(csvCell).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  };
  $('#expGeo').onclick = () => {
    const fc = { type: 'FeatureCollection', features: S.filtered.filter(r => r._has).map(r => { const s = r._sec >= 0 ? S.sectors[r._sec] : null; return { type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] }, properties: { informe: r.inf, id: r.id, fecha: r.f, anio: r.y, region: rn(r.reg, true), comuna: dn(r.com), tipo_fiscalizacion: r.tf, subtipo: r.sub, origen: r.ori, infraccion: r.ti, bosque: r.tb, sup_fiscalizada_ha: r.sf, sup_infraccionada_ha: r.si, estado: r.est, calidad_coord: r.q, sector: s ? s.name : null, id_h3_sector: s && s.h3 ? s.h3 : null } }; }) };
    download(`fiscalizaciones_filtradas_${S.y0}-${S.y1}.geojson`, JSON.stringify(fc), 'application/geo+json');
  };
  const sectorRowsSorted = () => S.sectors.map((s, i) => [s, S.stats[i]]).filter(([, x]) => x.scope).sort((a, b) => b[1].score - a[1].score);
  $('#expSectors').onclick = () => {
    const head = ['Sector', 'ID H3', 'Resolución H3', 'Región', 'Comuna', 'Índice prioridad', 'Clase', 'N° fiscalizaciones', 'Últimos 3 años', '3 años previos', 'Sup. infraccionada (ha)', 'Presión vecina', 'Gi* z', 'Punto caliente', 'Brecha', 'Foco sin registros recientes', 'Último año', 'Longitud centro', 'Latitud centro', 'Este UTM', 'Norte UTM', 'Huso UTM', 'Área (km²)'];
    const rows = sectorRowsSorted().map(([s, x]) => {
      const u = GEO.toUTM(s.c[0], s.c[1]) || [];
      return [s.name, s.h3 || '', s.h3 ? S.h3Res : '', rn(regOfCom(s.com)), dn(s.com), csvNum(x.score, 1), x.cls, x.n, x.rec, x.prev, csvNum(x.si), csvNum(x.P, 1), csvNum(x.z || 0), GI[x.gi || 'ns'][1], x.gap ? 'Sí' : 'No', x.old ? 'Sí' : 'No', x.last ?? '', csvNum(s.c[0], 6), csvNum(s.c[1], 6), u[0] ? Math.round(u[0]) : '', u[1] ? Math.round(u[1]) : '', u[2] || '', csvNum(s.area, 2)];
    });
    download(`sectores_prioridad_${S.y0}-${S.y1}.csv`, '﻿' + [head].concat(rows).map(r => r.map(csvCell).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  };
  $('#expSectorsGeo').onclick = () => {
    const fc = { type: 'FeatureCollection', features: sectorRowsSorted().map(([s, x]) => ({
      type: 'Feature', geometry: secGeom(s), properties: {
        sector: s.name, id_h3: s.h3 || null, resolucion_h3: s.h3 ? S.h3Res : null, region: rn(regOfCom(s.com), true), comuna: dn(s.com), indice_prioridad: +x.score.toFixed(1), clase: x.cls,
        n_fiscalizaciones: x.n, ultimos_3_anios: x.rec, previos_3_anios: x.prev, sup_infraccionada_ha: +x.si.toFixed(2), presion_vecina: +x.P.toFixed(1),
        gi_z: +(x.z || 0).toFixed(2), punto_caliente: GI[x.gi || 'ns'][1], brecha: !!x.gap, foco_sin_registros_recientes: !!x.old, ultimo_anio: x.last ?? null,
        lon_centro: +s.c[0].toFixed(6), lat_centro: +s.c[1].toFixed(6), area_km2: +s.area.toFixed(3) } })) };
    download(`sectores_prioridad_${S.y0}-${S.y1}.geojson`, JSON.stringify(fc), 'application/geo+json');
  };

  // ---------- Informes ----------
  function filterSummary() {
    const parts = [`Período ${S.y0}–${S.y1}`];
    GROUPS.forEach(([k, l]) => {
      if (!S.excl[k].size) return;
      const keep = visibleValues(k).filter(v => !S.excl[k].has(v));
      parts.push(`${l}: ${keep.length > 12 ? keep.length + ' seleccionadas' : keep.map(v => labelOf(k, v)).join(', ') || 'ninguno'}`);
    });
    if (S.months.size) parts.push('Meses excluidos: ' + [...S.months].sort((a, b) => a - b).map(m => MESES_L[m - 1]).join(', '));
    if (S.siMin != null) parts.push(`Sup. infraccionada ≥ ${S.siMin} ha`); if (S.siMax != null) parts.push(`Sup. infraccionada ≤ ${S.siMax} ha`);
    if (S.q) parts.push(`Búsqueda: «${S.q}»`);
    return parts;
  }
  async function captureMap(bounds) {
    if (!$('#repMap').checked) return null;
    const cam = { center: map.getCenter(), zoom: map.getZoom() };
    if (popup) popup.remove();
    map.fitBounds(bounds, { padding: 50, duration: 0 });
    await new Promise(res => { let done = false; const fin = () => { if (!done) { done = true; res(); } }; map.once('idle', fin); setTimeout(fin, 9000); });
    let img = null; try { img = map.getCanvas().toDataURL('image/jpeg', 0.86); } catch (e) { console.warn('No se pudo capturar el mapa', e); }
    map.jumpTo(cam);
    return img;
  }
  const ctx = () => ({ S, D, COMUNAS, CM, REG, REG_ORDER, dn, rn, regTitle, regOfCom, abrOf, fmt, esc, GI, CAT, prioColor, MESES, MESES_L, filterSummary, captureMap, comBounds, regBounds, scopeBounds, CHILE_BOUNDS, scopeTitle, META, GEO, H3_INFO, opts: { sectors: $('#repSectors').checked, detail: $('#repDetail').checked } });
  $('#btnReport').onclick = () => {
    const v = $('#repScope').value;
    REPORT.open(v === '__nacional' ? { type: 'nacional' } : v.startsWith('__reg:') ? { type: 'region', reg: +v.slice(6) } : { type: 'comuna', com: v }, ctx());
  };

  // ---------- Arranque ----------
  $('#subtitle').title = META.fuente || '';   // fuente completa; en la línea va la versión corta
  $('#subtitle').textContent = `${(META.fuente || 'Base SAFF').replace(/\s*\(.*\)\s*$/, '')} · ${fmt(D.length)} fiscalizaciones · ${Y_MIN}–${Y_MAX} · datos al ${(META.corte || '').split('-').reverse().join('-')}`;
  $('#metaInfo').textContent = `Archivo de origen: ${META.archivo || ''}. Fecha de corte: ${META.corte || ''}. Datos generados el ${META.generado || '–'}.`;
  initFilters(); initCharts(); initWeights();
  refresh();
  // Precálculo en segundo plano de la cobertura regional (res 6) y de sus vecindades, para que el primer cambio
  // de región no espere ~0,5 s. Trabaja en tramos cortos cuando el navegador está ocioso.
  (function precalentar() {
    const idle = window.requestIdleCallback || (fn => setTimeout(() => fn({ timeRemaining: () => 8 }), 50));
    const feats = (S.comunas && S.comunas.features) || []; let k = 0;
    const paso = dl => {
      while (k < feats.length && dl.timeRemaining() > 2) {
        for (const c of coverCells(feats[k++], 6)) { const cc = cellInfo(c); if (!cc.r1) { const d1 = h3.gridDisk(c, 1), s1 = new Set(d1); cc.r1 = d1.filter(x => x !== c); cc.r2 = h3.gridDisk(c, 2).filter(x => !s1.has(x)); } }
      }
      if (k < feats.length) idle(paso);
    };
    idle(paso);
  })();
  window.__VISOR = { H3_INFO, secGeom, S, D, CM, REG, REG_ORDER, map, refresh, rebuild, sectorOfLL, flyToSector, showPopup, setAlcance, dn, rn, regTitle, regOfCom, fmt, esc, comBounds, regBounds, scopeBounds, CHILE_BOUNDS, RASTER, setBasemap, switchTab, COMUNAS, updateMap, scopeTitle };
})();
