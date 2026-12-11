/* js/estado.js · Estado compartido del visor: utilidades, paletas, cartografía (comunas y regiones), preparación de los registros,
   grupos de filtro, constantes de la grilla H3, el objeto de estado S y el alcance territorial (región / provincia / comuna).
   Es el primer guion: crea window.VISOR, donde cada archivo deja lo que exporta. */
'use strict';
(function () {
  const V = window.VISOR = window.VISOR || {};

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
  /** Expande js/cartografia_bcn.js (TopoJSON cuantizado con arcos empaquetados en texto) y deja las comunas en
      window.COMUNAS_BCN (topojson.feature) y las regiones en window.REGIONES_BCN (topojson.merge por codregion). */
  (function cartografia() {
    const T = window.CARTOGRAFIA_BCN;
    if (!T || !window.topojson || window.COMUNAS_BCN) return;
    const val = new Int8Array(128);
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.split('').forEach((ch, i) => { val[ch.charCodeAt(0)] = i; });
    // Cada arco: enteros en zigzag, trozos de 5 bits con bit de continuación (ver empacar() en el generador)
    const arco = s => {
      const out = []; let i = 0;
      const num = () => { let r = 0, sh = 0, c; do { c = val[s.charCodeAt(i++)]; r += (c & 31) * 2 ** sh; sh += 5; } while (c & 32); return r % 2 ? -(r + 1) / 2 : r / 2; };
      while (i < s.length) { const x = num(); out.push([x, num()]); }
      return out;
    };
    if (typeof T.arcs[0] === 'string') T.arcs = T.arcs.map(arco);
    const geoms = T.objects.comunas.geometries;
    window.COMUNAS_BCN = topojson.feature(T, T.objects.comunas);
    window.REGIONES_BCN = { type: 'FeatureCollection', features: T.regiones.map(p => ({
      type: 'Feature', properties: p, geometry: topojson.merge(T, geoms.filter(g => g.properties.codregion === p.codregion)) })) };
  })();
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
  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  Object.assign(V, {
    lerpColor, ramp, inScopeCom, computeScope, comBBox, scopeTitle, debounce, D, META, $, $$, fmt, MESES,
    MESES_L, C, CAT, RAMP_PRIO, RAMP_N, RAMP_COR, RAMP_Y, GI, CLS, CM, REG, REG_ORDER, dn, rn, regTitle, abrOf,
    regOfCom, ISLAS, CHILE_BOUNDS, QLAB, prioColor, clsOf, regIdx, COMUNAS, COM_PROV, PROV_REG, OFI_REG,
    COM_AREA, COM_BBOX, YEARS, Y_MIN, Y_MAX, GROUPS, groupValues, labelOf, CASCADE, BASICOS, CHIP_LAB, H3_INFO,
    RES_NIVEL, RES_DEF, NIVEL_TXT, MAX_CELDAS, EMPTY_MINZOOM, S, boundsOfComs, comBounds, regBounds, scopeBounds,
    esc
  });
})();
